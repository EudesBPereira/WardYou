// WardYou - infraestrutura de PRODUCAO (Azure, Brazil South).
//
// NAO e executado por humanos diretamente: use apps/api/scripts/deploy-prod.ps1, que
// roda este template em DUAS FASES e cuida dos segredos. Escopo: resource group
// (o script cria o RG). Runbook: docs/launch/impl/D-producao.md.
//
//   Fase 1  deployApp=false : rede, Postgres privado, Key Vault, ACR, identidade,
//                             Log Analytics + App Insights, Container Apps env,
//                             action group e alertas do banco.
//           (script)        : build da imagem no ACR, grava os segredos no Key Vault.
//   Fase 2  deployApp=true  : Container App (min=max=1), job de schema, web test e
//                             alertas de 5xx/disponibilidade.
//
// Por que duas fases: o Container App referencia segredos do Key Vault e precisa do
// papel "Key Vault Secrets User" JA propagado; e a imagem so existe depois do build.
//
// ESTE TEMPLATE NAO CONTEM SEGREDO. A unica senha que passa por aqui e a do admin do
// Postgres (@secure; nao e gravada no historico de deployments), gerada pelo script.

targetScope = 'resourceGroup'

// ---------------------------------------------------------------- parametros
@description('Regiao. Brazil South: dados de localizacao de criancas ficam no Brasil (LGPD).')
param location string = 'brazilsouth'

@description('Prefixo dos nomes dos recursos.')
@minLength(3)
@maxLength(16)
param prefix string = 'wardyou-prod'

@description('false = fase 1 (fundacao). true = fase 2 (aplicacao). O script alterna.')
param deployApp bool = false

@description('Imagem completa no ACR, ex.: wardyouprodxxxxxx.azurecr.io/wardyou-api:r0612. Obrigatorio na fase 2.')
param image string = ''

@description('Senha do admin do Postgres. Gerada pelo script (alfanumerica); nunca versione.')
@secure()
param postgresAdminPassword string

@description('Login do admin do Postgres.')
param postgresAdminLogin string = 'wardyouadmin'

@description('Object ID de quem roda o deploy: recebe Key Vault Secrets Officer para gravar segredos. Vazio = nao atribui.')
param deployerPrincipalId string = ''

@description('E-mail que recebe os alertas (e o canal de plantao do fundador).')
param alertEmail string

@description('Dominio publico da API (CNAME para o FQDN do app). Informativo ate o bind: o script faz o bind.')
param apiDomain string = 'api.wardyou.com'

@description('CORS_ORIGIN: site institucional e dominio do app. NAO inclua localhost em producao.')
param corsOrigin string = 'https://wardyou.com,https://www.wardyou.com,https://app.wardyou.com'

@description('Base do link de convite (precisa de assetlinks.json em app.wardyou.com).')
param inviteBaseUrl string = 'https://app.wardyou.com/join'

@description('Quem recebe as mensagens do formulario de contato do site (CONTACT_TO).')
param contactTo string = 'contato@wardyou.com'

@description('Remetente do ACS Email (MAIL_FROM). Vazio = nao define.')
param mailFrom string = ''

@description('Client ID (nao secreto) do OAuth do Google. Vazio = login Google desligado no servidor.')
param googleOauthClientId string = ''

@description('Fuso do scheduler de idosos.')
param elderTz string = 'America/Sao_Paulo'

// Quais segredos OPCIONAIS ja existem no Key Vault (o script confere e passa). Referenciar um
// segredo inexistente derruba o deploy do Container App.
param hasFcm bool = true
param hasAcs bool = false
param hasGoogleOauthSecret bool = false

@description('Sku do Postgres. Burstable B2ms para comecar; subir para Standard_D2ds_v5 (GeneralPurpose) com carga.')
param postgresSku string = 'Standard_B2ms'
@allowed([ 'Burstable', 'GeneralPurpose', 'MemoryOptimized' ])
param postgresTier string = 'Burstable'
param postgresStorageGb int = 64

@description('Retencao de logs (dias). Logs podem conter dado pessoal: manter curto.')
param logRetentionDays int = 30

@description('Trava CanNotDelete no Postgres e no Key Vault.')
param enableLocks bool = true

param tags object = {
  app: 'wardyou'
  env: 'prod'
}

// ---------------------------------------------------------------- nomes
var uniq = uniqueString(resourceGroup().id)
var kvName = take('wyprod-kv-${uniq}', 24)
var acrName = take('wardyouprod${uniq}', 50)
var pgName = '${prefix}-psql-${take(uniq, 5)}'
var pgZoneName = '${prefix}.private.postgres.database.azure.com'
var dbName = 'wardyou'
var appName = '${prefix}-api'

// ---------------------------------------------------------------- observabilidade
resource law 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-law'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: logRetentionDays
    features: { enableLogAccessUsingOnlyResourcePermissions: true }
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${prefix}-ai'
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: law.id
    IngestionMode: 'LogAnalytics'
    DisableIpMasking: false
  }
}

// ---------------------------------------------------------------- rede
resource vnet 'Microsoft.Network/virtualNetworks@2024-01-01' = {
  name: '${prefix}-vnet'
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: [ '10.40.0.0/16' ] }
    subnets: [
      {
        name: 'snet-aca'
        properties: {
          addressPrefix: '10.40.0.0/26'
          delegations: [
            {
              name: 'aca'
              properties: { serviceName: 'Microsoft.App/environments' }
            }
          ]
        }
      }
      {
        name: 'snet-pg'
        properties: {
          addressPrefix: '10.40.1.0/24'
          delegations: [
            {
              name: 'pg'
              properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' }
            }
          ]
        }
      }
    ]
  }
}

resource pgZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: pgZoneName
  location: 'global'
  tags: tags
}

resource pgZoneLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: pgZone
  name: '${prefix}-pg-link'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: vnet.id }
  }
}

// ---------------------------------------------------------------- Postgres (privado)
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: pgName
  location: location
  tags: tags
  sku: {
    name: postgresSku
    tier: postgresTier
  }
  properties: {
    version: '16'
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: postgresStorageGb
      autoGrow: 'Enabled'
    }
    backup: {
      backupRetentionDays: 35 // PITR de 35 dias (maximo)
      geoRedundantBackup: 'Disabled' // backup geo copiaria dados de criancas para fora do Brasil
    }
    // Acesso privado (VNet): sem IP publico, sem AllowAzureServices (0.0.0.0).
    network: {
      delegatedSubnetResourceId: '${vnet.id}/subnets/snet-pg'
      privateDnsZoneArmResourceId: pgZone.id
      publicNetworkAccess: 'Disabled'
    }
    highAvailability: { mode: 'Disabled' } // ver D-producao.md para ligar HA (dobra a computacao)
    authConfig: {
      activeDirectoryAuth: 'Disabled'
      passwordAuth: 'Enabled'
    }
  }
  dependsOn: [ pgZoneLink ]
}

resource db 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: dbName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

resource pgLock 'Microsoft.Authorization/locks@2020-05-01' = if (enableLocks) {
  scope: pg
  name: 'no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'Banco de producao (dados de criancas). Remova a trava conscientemente para excluir.'
  }
}

// ---------------------------------------------------------------- Key Vault
resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: kvName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Enabled' // o deploy roda da maquina do fundador; restringir depois (D-producao.md)
    networkAcls: {
      defaultAction: 'Allow'
      bypass: 'AzureServices'
    }
  }
}

resource kvLock 'Microsoft.Authorization/locks@2020-05-01' = if (enableLocks) {
  scope: kv
  name: 'no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'Segredos de producao.'
  }
}

// ---------------------------------------------------------------- ACR + identidade
resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
  }
}

resource uami 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-id'
  location: location
  tags: tags
}

var roleAcrPull = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var roleKvSecretsUser = '4633458b-17de-4789-b3e2-9d9a1d4bd2d6'
var roleKvSecretsOfficer = 'b86a8fe4-44ce-4948-aee5-eccb2cadb2f5'

resource uamiAcrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: acr
  name: guid(acr.id, uami.id, roleAcrPull)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleAcrPull)
    principalId: uami.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource uamiKvUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: kv
  name: guid(kv.id, uami.id, roleKvSecretsUser)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleKvSecretsUser)
    principalId: uami.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource deployerKvOfficer 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(deployerPrincipalId)) {
  scope: kv
  name: guid(kv.id, deployerPrincipalId, roleKvSecretsOfficer)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleKvSecretsOfficer)
    principalId: deployerPrincipalId
    principalType: 'User'
  }
}

// ---------------------------------------------------------------- Container Apps environment
resource acaEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${prefix}-env'
  location: location
  tags: tags
  properties: {
    vnetConfiguration: {
      infrastructureSubnetId: '${vnet.id}/subnets/snet-aca'
      internal: false
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: law.properties.customerId
        sharedKey: law.listKeys().primarySharedKey
      }
    }
  }
}

// ---------------------------------------------------------------- alertas (fundacao)
resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${prefix}-ag'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: 'wyprod'
    enabled: true
    emailReceivers: [
      {
        name: 'plantao'
        emailAddress: alertEmail
        useCommonAlertSchema: true
      }
    ]
  }
}

resource pgCpuAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: '${prefix}-pg-cpu'
  location: 'global'
  tags: tags
  properties: {
    description: 'CPU do PostgreSQL acima de 80% por 15 min.'
    severity: 2
    enabled: true
    scopes: [ pg.id ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'cpu'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'cpu_percent'
          metricNamespace: 'Microsoft.DBforPostgreSQL/flexibleServers'
          operator: 'GreaterThan'
          threshold: 80
          timeAggregation: 'Average'
        }
      ]
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

resource pgStorageAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: '${prefix}-pg-storage'
  location: 'global'
  tags: tags
  properties: {
    description: 'Armazenamento do PostgreSQL acima de 80%.'
    severity: 2
    enabled: true
    scopes: [ pg.id ]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'storage'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'storage_percent'
          metricNamespace: 'Microsoft.DBforPostgreSQL/flexibleServers'
          operator: 'GreaterThan'
          threshold: 80
          timeAggregation: 'Average'
        }
      ]
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

// ---------------------------------------------------------------- aplicacao (fase 2)
var kvBase = '${kv.properties.vaultUri}secrets/'

var secretsRequired = [
  { name: 'database-url', keyVaultUrl: '${kvBase}database-url', identity: uami.id }
  { name: 'jwt-secret', keyVaultUrl: '${kvBase}jwt-secret', identity: uami.id }
]
var secretsFcm = hasFcm ? [
  { name: 'fcm-service-account-json', keyVaultUrl: '${kvBase}fcm-service-account-json', identity: uami.id }
] : []
var secretsAcs = hasAcs ? [
  { name: 'acs-connection-string', keyVaultUrl: '${kvBase}acs-connection-string', identity: uami.id }
] : []
var secretsGoogle = hasGoogleOauthSecret ? [
  { name: 'google-oauth-client-secret', keyVaultUrl: '${kvBase}google-oauth-client-secret', identity: uami.id }
] : []
var appSecrets = concat(secretsRequired, secretsFcm, secretsAcs, secretsGoogle)

var envRequired = [
  { name: 'NODE_ENV', value: 'production' }
  { name: 'PORT', value: '3000' }
  { name: 'DATABASE_URL', secretRef: 'database-url' }
  { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
  { name: 'JWT_ISSUER', value: 'WardYou' }
  { name: 'JWT_AUDIENCE', value: 'WardYou.App' }
  { name: 'CORS_ORIGIN', value: corsOrigin }
  { name: 'PUBLIC_API_URL', value: 'https://${apiDomain}' }
  { name: 'INVITE_BASE_URL', value: inviteBaseUrl }
  // Sem localhost: o redirect so pode voltar para o deep link do app.
  { name: 'OAUTH_REDIRECT_ALLOWLIST', value: 'wardyou://auth/callback' }
  { name: 'CONTACT_TO', value: contactTo }
  { name: 'ELDER_TZ', value: elderTz }
  { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: appInsights.properties.ConnectionString }
]
var envFcm = hasFcm ? [ { name: 'FCM_SERVICE_ACCOUNT_JSON', secretRef: 'fcm-service-account-json' } ] : []
var envAcs = hasAcs ? [ { name: 'ACS_CONNECTION_STRING', secretRef: 'acs-connection-string' } ] : []
var envMail = !empty(mailFrom) ? [ { name: 'MAIL_FROM', value: mailFrom } ] : []
var envGoogleId = !empty(googleOauthClientId) ? [ { name: 'GOOGLE_OAUTH_CLIENT_ID', value: googleOauthClientId } ] : []
var envGoogleSecret = hasGoogleOauthSecret ? [ { name: 'GOOGLE_OAUTH_CLIENT_SECRET', secretRef: 'google-oauth-client-secret' } ] : []
var appEnv = concat(envRequired, envFcm, envAcs, envMail, envGoogleId, envGoogleSecret)

var healthGet = {
  path: '/health'
  port: 3000
  scheme: 'HTTP'
}
// Readiness: 200 so com o banco respondendo (SELECT 1, prazo de 3 s). Liveness
// segue em /health: banco fora tira a replica do balanceador, nao a reinicia.
var readyGet = {
  path: '/ready'
  port: 3000
  scheme: 'HTTP'
}

resource app 'Microsoft.App/containerApps@2024-03-01' = if (deployApp) {
  name: appName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${uami.id}': {} }
  }
  properties: {
    managedEnvironmentId: acaEnv.id
    workloadProfileName: 'Consumption'
    configuration: {
      // Single: a troca de revisao sobe a nova antes de derrubar a antiga (janela curta
      // com 2 replicas - ver B-3 em docs/launch/05-backend-seguranca.md).
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false // HTTP redireciona para HTTPS
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: uami.id
        }
      ]
      secrets: appSecrets
    }
    template: {
      containers: [
        {
          name: 'api'
          image: image
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: appEnv
          probes: [
            {
              type: 'Startup'
              httpGet: healthGet
              initialDelaySeconds: 3
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 24 // ate ~2 min de folga para o boot do Node + Prisma
            }
            {
              type: 'Liveness'
              httpGet: healthGet
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: readyGet
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 3
            }
          ]
        }
      ]
      // Estado em memoria (Socket.IO, reset de senha, scheduler) => UMA replica (B-3).
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
    }
  }
  dependsOn: [ uamiAcrPull, uamiKvUser, db ]
}

// Job manual de esquema: roda `prisma db push` DENTRO da VNet (o banco e privado, a
// maquina do fundador nao o alcanca). Mesma imagem e mesmo DATABASE_URL do app.
// Iniciar: az containerapp job start -n <prefix>-dbpush -g <rg>
resource dbJob 'Microsoft.App/jobs@2024-03-01' = if (deployApp) {
  name: '${prefix}-dbpush'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${uami.id}': {} }
  }
  properties: {
    environmentId: acaEnv.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 900
      replicaRetryLimit: 0
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: uami.id
        }
      ]
      secrets: [
        { name: 'database-url', keyVaultUrl: '${kvBase}database-url', identity: uami.id }
      ]
    }
    template: {
      containers: [
        {
          name: 'dbpush'
          image: image
          command: [ 'sh', '-c' ]
          args: [ 'cd /app/apps/api && npx prisma db push --skip-generate' ]
          env: [
            { name: 'DATABASE_URL', secretRef: 'database-url' }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
    }
  }
  dependsOn: [ uamiAcrPull, uamiKvUser, db ]
}

// ---------------------------------------------------------------- monitoramento da API (fase 2)
var appFqdn = deployApp ? app!.properties.configuration.ingress.fqdn : ''
var healthUrl = 'https://${appFqdn}/health'

resource webTest 'Microsoft.Insights/webtests@2022-06-15' = if (deployApp) {
  name: '${prefix}-health'
  location: location
  kind: 'standard'
  tags: union(tags, {
    'hidden-link:${appInsights.id}': 'Resource'
  })
  properties: {
    SyntheticMonitorId: '${prefix}-health'
    Name: 'WardYou API /health'
    Enabled: true
    Frequency: 300
    Timeout: 30
    Kind: 'standard'
    RetryEnabled: true
    Locations: [
      { Id: 'latam-br-gru-edge' }
      { Id: 'us-va-ash-azr' }
      { Id: 'emea-nl-ams-azr' }
    ]
    Request: {
      RequestUrl: healthUrl
      HttpVerb: 'GET'
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
    }
  }
}

resource availabilityAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployApp) {
  name: '${prefix}-availability'
  location: 'global'
  tags: union(tags, {
    'hidden-link:${appInsights.id}': 'Resource'
    'hidden-link:${webTest.id}': 'Resource'
  })
  properties: {
    description: 'A API nao responde 200 em /health (2+ regioes falhando).'
    severity: 0
    enabled: true
    scopes: [ webTest.id, appInsights.id ]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: webTest.id
      componentId: appInsights.id
      failedLocationCount: 2
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

resource http5xxAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployApp) {
  name: '${prefix}-5xx'
  location: 'global'
  tags: tags
  properties: {
    description: 'Mais de 10 respostas 5xx em 5 minutos.'
    severity: 1
    enabled: true
    scopes: [ app.id ]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: '5xx'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'Requests'
          metricNamespace: 'microsoft.app/containerapps'
          dimensions: [
            {
              name: 'statusCodeCategory'
              operator: 'Include'
              values: [ '5xx' ]
            }
          ]
          operator: 'GreaterThan'
          threshold: 10
          timeAggregation: 'Total'
        }
      ]
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

resource restartAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployApp) {
  name: '${prefix}-restarts'
  location: 'global'
  tags: tags
  properties: {
    description: 'A replica reiniciou mais de 2 vezes em 15 minutos (crash loop / OOM).'
    severity: 1
    enabled: true
    scopes: [ app.id ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'restarts'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'RestartCount'
          metricNamespace: 'microsoft.app/containerapps'
          operator: 'GreaterThan'
          threshold: 2
          timeAggregation: 'Total'
        }
      ]
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

resource memoryAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployApp) {
  name: '${prefix}-memory'
  location: 'global'
  tags: tags
  properties: {
    description: 'Memoria do container acima de 80% (WorkingSetBytes > ~820 MB de 1 GiB).'
    severity: 2
    enabled: true
    scopes: [ app.id ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'memory'
          criterionType: 'StaticThresholdCriterion'
          metricName: 'WorkingSetBytes'
          metricNamespace: 'microsoft.app/containerapps'
          operator: 'GreaterThan'
          threshold: 859832320
          timeAggregation: 'Average'
        }
      ]
    }
    actions: [ { actionGroupId: actionGroup.id } ]
  }
}

// ---------------------------------------------------------------- saidas
output resourceGroupName string = resourceGroup().name
output keyVaultName string = kv.name
output acrName string = acr.name
output acrLoginServer string = acr.properties.loginServer
output postgresServerName string = pg.name
output postgresFqdn string = pg.properties.fullyQualifiedDomainName
output postgresDatabase string = dbName
output postgresAdminLogin string = postgresAdminLogin
output appName string = appName
output appFqdn string = appFqdn
output dbJobName string = '${prefix}-dbpush'
output identityName string = uami.name
