# Deploy da API de PRODUCAO do WardYou (Azure Container Apps, Brazil South).
#
#   powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail plantao@wardyou.com
#   powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail x@y -DryRun
#   powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail x@y -RunSchemaPush
#   powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail x@y -BindDomain
#
# ASCII PURO (PowerShell 5.1 le .ps1 como ANSI sem BOM; um travessao quebra o parser).
# Rodar da raiz do repo. Runbook completo: docs/launch/impl/D-producao.md.
#
# O QUE FAZ (idempotente: pode rodar de novo; NAO rotaciona segredos existentes)
#   1. confere a subscription (recusa subscription de desenvolvedor/Visual Studio) e pede confirmacao
#   2. cria o resource group
#   3. FASE 1 (infra/prod/main.bicep, deployApp=false): rede, Postgres privado, Key Vault, ACR,
#      identidade, Log Analytics/App Insights, Container Apps env, alertas do banco
#   4. grava os segredos no Key Vault (senha do banco, DATABASE_URL, JWT_SECRET, FCM, ACS, Google)
#   5. build da imagem no ACR de PRODUCAO (contexto limpo, igual ao deploy-qa.ps1)
#   6. FASE 2 (deployApp=true): Container App (min=max=1), job de esquema, web test e alertas
#   7. espera /health e faz o smoke test
#   8. opcional: -RunSchemaPush (cria o esquema no banco NOVO) e -BindDomain (api.wardyou.com)
#
# NAO coloca segredo em arquivo versionado nem em saida de log. A senha do Postgres e gerada
# aqui, passada ao Bicep como parametro @secure e guardada SO no Key Vault.
param(
  [Parameter(Mandatory = $true)][string]$SubscriptionId,
  [Parameter(Mandatory = $true)][string]$AlertEmail,
  [string]$ResourceGroup = "wardyou-prod",
  [string]$Location = "brazilsouth",
  [string]$Prefix = "wardyou-prod",
  # Imagem pronta (ex.: de um pipeline). Sem isto, o script faz o build no ACR de producao.
  [string]$Image = "",
  [string]$FcmJsonPath = "$env:USERPROFILE\.wardyou\wardyou-fcm.json",
  [string]$MailFrom = "",
  [string]$GoogleOauthClientId = "",
  [string]$ApiDomain = "api.wardyou.com",
  [switch]$RunSchemaPush,
  [switch]$BindDomain,
  [switch]$DryRun,
  [switch]$Yes,
  # Escape consciente: subscription cujo nome sugere beneficio de desenvolvedor.
  [switch]$AllowDevSubscription
)
# Segredos opcionais vem de VARIAVEIS DE AMBIENTE (nunca de parametro, que fica no historico):
#   WARDYOU_ACS_CONNECTION_STRING        Azure Communication Services Email
#   WARDYOU_GOOGLE_OAUTH_CLIENT_SECRET   OAuth do Google (so se o login Google for publicado)

$ErrorActionPreference = "Stop"

$az = "C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd"
if (-not (Test-Path $az)) { $az = (Get-Command az.cmd -ErrorAction Stop).Source }
if (Test-Path "$env:USERPROFILE\.azure\cacert-corp.pem") {
  $env:REQUESTS_CA_BUNDLE = "$env:USERPROFILE\.azure\cacert-corp.pem"
}
$env:PYTHONIOENCODING = "utf-8"

$repoRoot = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$bicep    = Join-Path $repoRoot "apps\api\infra\prod\main.bicep"
$fndName  = "wardyou-prod-foundation"
$appDepl  = "wardyou-prod-app"

function Invoke-AzChecked {
  param([string[]]$AzArgs)
  & $az @AzArgs
  if ($LASTEXITCODE -ne 0) { throw "az falhou ($LASTEXITCODE): az $($AzArgs[0..3] -join ' ')" }
}
function Get-AzText {
  param([string[]]$AzArgs)
  $o = & $az @AzArgs
  if ($LASTEXITCODE -ne 0) { return $null }
  return ($o -join "`n").Trim()
}
function New-RandomAlnum([int]$n) {
  $chars = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789".ToCharArray()
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $buf = New-Object byte[] $n
  $rng.GetBytes($buf)
  $sb = New-Object Text.StringBuilder
  foreach ($b in $buf) { [void]$sb.Append($chars[$b % $chars.Length]) }
  return $sb.ToString()
}
function Test-KvSecret([string]$vault, [string]$name) {
  $r = Get-AzText @("keyvault", "secret", "show", "--vault-name", $vault, "--name", $name, "--query", "id", "-o", "tsv", "--only-show-errors")
  return [bool]$r
}
# Grava via arquivo temporario: o valor nunca aparece na linha de comando nem no log.
function Set-KvSecret([string]$vault, [string]$name, [string]$value) {
  $tmp = Join-Path $env:TEMP ("wy-" + [guid]::NewGuid().ToString("N") + ".sec")
  [IO.File]::WriteAllText($tmp, $value, (New-Object Text.UTF8Encoding($false)))
  try {
    # O papel "Key Vault Secrets Officer" leva alguns minutos para propagar: tenta por ~5 min.
    for ($i = 1; $i -le 20; $i++) {
      & $az keyvault secret set --vault-name $vault --name $name --file $tmp --only-show-errors --output none
      if ($LASTEXITCODE -eq 0) { return }
      Write-Host "    aguardando RBAC do Key Vault propagar ($i/20)..."
      Start-Sleep -Seconds 15
    }
    throw "Nao consegui gravar o segredo '$name' no Key Vault '$vault'."
  } finally {
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  }
}

# ------------------------------------------------------------------ 0. validacao local
Write-Host "==> Validando o Bicep (offline)"
Invoke-AzChecked @("bicep", "build", "--file", $bicep, "--stdout", "--only-show-errors") | Out-Null
if ($DryRun) {
  Write-Host ""
  Write-Host "DRY RUN: o Bicep compila. Nada foi criado."
  Write-Host "Planejado: subscription $SubscriptionId, RG $ResourceGroup ($Location), prefixo $Prefix."
  Write-Host "Fase 1 (fundacao) -> segredos no Key Vault -> build da imagem -> fase 2 (app) -> smoke test."
  return
}

# ------------------------------------------------------------------ 1. subscription
Invoke-AzChecked @("account", "set", "--subscription", $SubscriptionId, "--only-show-errors")
$acct = (& $az account show -o json --only-show-errors) -join "`n" | ConvertFrom-Json
Write-Host "==> Subscription: $($acct.name) ($($acct.id))  tenant $($acct.tenantId)"
if (($acct.name -match "Visual Studio|MSDN|Dev/?Test|Enterprise Dev") -and -not $AllowDevSubscription) {
  throw "A subscription '$($acct.name)' parece de beneficio de desenvolvedor. Producao NAO mora nela (decisao D7: termos de uso e teto de credito). Use a subscription paga da empresa, ou -AllowDevSubscription se tiver certeza."
}
if (-not $Yes) {
  Write-Host ""
  Write-Host "Isto vai CRIAR recursos PAGOS (~US$ 105-180/mes) em '$($acct.name)', RG '$ResourceGroup', $Location."
  $ans = Read-Host "Digite PRODUCAO para continuar"
  if ($ans -ne "PRODUCAO") { throw "Cancelado." }
}

# ------------------------------------------------------------------ 2. resource group
Write-Host "==> Resource group $ResourceGroup"
Invoke-AzChecked @("group", "create", "-n", $ResourceGroup, "-l", $Location, "--tags", "app=wardyou", "env=prod", "--only-show-errors", "--output", "none")

$deployer = Get-AzText @("ad", "signed-in-user", "show", "--query", "id", "-o", "tsv", "--only-show-errors")
if (-not $deployer) {
  Write-Warning "Nao consegui o object id do usuario logado (conta de servico/convidado?). Atribua 'Key Vault Secrets Officer' no Key Vault manualmente se a gravacao de segredos falhar."
  $deployer = ""
}

# ------------------------------------------------------------------ 3. senha do Postgres
# Rerun: reaproveita a senha que ja esta no Key Vault (senao o Bicep REDEFINIRIA a senha do admin).
$pgPassword = $null
$existingKv = Get-AzText @("deployment", "group", "show", "-g", $ResourceGroup, "-n", $fndName, "--query", "properties.outputs.keyVaultName.value", "-o", "tsv", "--only-show-errors")
if ($existingKv) {
  $pgPassword = Get-AzText @("keyvault", "secret", "show", "--vault-name", $existingKv, "--name", "pg-admin-password", "--query", "value", "-o", "tsv", "--only-show-errors")
}
$newPassword = $false
if (-not $pgPassword) {
  $pgPassword = New-RandomAlnum 40
  $newPassword = $true
}

# ------------------------------------------------------------------ 4. fase 1
Write-Host "==> FASE 1: fundacao (rede, Postgres privado, Key Vault, ACR, observabilidade) - leva ~10-15 min"
$p1 = @(
  "deployment", "group", "create", "-g", $ResourceGroup, "-n", $fndName, "-f", $bicep,
  "-p", "deployApp=false", "location=$Location", "prefix=$Prefix", "alertEmail=$AlertEmail",
  "deployerPrincipalId=$deployer", "postgresAdminPassword=$pgPassword", "apiDomain=$ApiDomain",
  "--query", "properties.outputs", "-o", "json", "--only-show-errors"
)
$out1 = (& $az @p1) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "Fase 1 falhou. Se foi a SENHA do Postgres (servidor criado e a senha perdida), redefina com: az postgres flexible-server update -g $ResourceGroup -n <servidor> --admin-password <nova> e grave em pg-admin-password no Key Vault." }
$o1 = $out1 | ConvertFrom-Json
$kv     = $o1.keyVaultName.value
$acrNm  = $o1.acrName.value
$acrSrv = $o1.acrLoginServer.value
$pgFqdn = $o1.postgresFqdn.value
$pgUser = $o1.postgresAdminLogin.value
$pgDb   = $o1.postgresDatabase.value
Write-Host "    Key Vault: $kv | ACR: $acrSrv | Postgres: $pgFqdn"

# ------------------------------------------------------------------ 5. segredos
Write-Host "==> Segredos no Key Vault (existentes NAO sao rotacionados)"
if ($newPassword -or -not (Test-KvSecret $kv "pg-admin-password")) {
  Set-KvSecret $kv "pg-admin-password" $pgPassword
  Write-Host "    pg-admin-password gravada"
}
# DATABASE_URL deriva do servidor da fase 1 (nunca de outro lugar). So e gravada na 1a vez: depois
# de criar o usuario de aplicacao de privilegio minimo (D-producao.md 6.2) ela aponta para ele, e um
# rerun NAO pode devolve-la ao admin.
if ($newPassword -or -not (Test-KvSecret $kv "database-url")) {
  $dbUrl = "postgresql://${pgUser}:${pgPassword}@${pgFqdn}:5432/${pgDb}?schema=public&sslmode=require"
  Set-KvSecret $kv "database-url" $dbUrl
  Write-Host "    database-url gravada (servidor $pgFqdn)"
} else { Write-Host "    database-url ja existe (mantida)" }
if (-not (Test-KvSecret $kv "jwt-secret")) {
  $bytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  Set-KvSecret $kv "jwt-secret" ([Convert]::ToBase64String($bytes))
  Write-Host "    jwt-secret gerado (48 bytes)"
} else { Write-Host "    jwt-secret ja existe (mantido)" }
if (Test-Path $FcmJsonPath) {
  Set-KvSecret $kv "fcm-service-account-json" ([IO.File]::ReadAllText($FcmJsonPath))
  Write-Host "    fcm-service-account-json gravada de $FcmJsonPath"
}
if ($env:WARDYOU_ACS_CONNECTION_STRING) {
  Set-KvSecret $kv "acs-connection-string" $env:WARDYOU_ACS_CONNECTION_STRING
  Write-Host "    acs-connection-string gravada"
}
if ($env:WARDYOU_GOOGLE_OAUTH_CLIENT_SECRET) {
  Set-KvSecret $kv "google-oauth-client-secret" $env:WARDYOU_GOOGLE_OAUTH_CLIENT_SECRET
  Write-Host "    google-oauth-client-secret gravada"
}
$hasFcm    = Test-KvSecret $kv "fcm-service-account-json"
$hasAcs    = Test-KvSecret $kv "acs-connection-string"
$hasGoogle = Test-KvSecret $kv "google-oauth-client-secret"
if (-not $hasFcm) { Write-Warning "Sem FCM: push (SOS, alertas) fica DESLIGADO. /health vai mostrar push=disabled." }
if (-not $hasAcs) { Write-Warning "Sem ACS: e-mail de redefinicao de senha e formulario de contato nao saem (ficam no log)." }

# ------------------------------------------------------------------ 6. imagem
if (-not $Image) {
  Write-Host "==> Montando contexto de build limpo (MAX_PATH do Windows, ver deploy-qa.ps1)"
  $stage = Join-Path $env:TEMP "wardyou-acr-context-prod"
  if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
  New-Item -ItemType Directory -Force -Path (Join-Path $stage "apps") | Out-Null
  foreach ($f in @("package.json", "package-lock.json", ".npmrc", ".dockerignore")) {
    Copy-Item (Join-Path $repoRoot $f) $stage
  }
  $excl = @("node_modules", "dist", ".env", ".env.qa", ".env.local")
  robocopy (Join-Path $repoRoot "apps\api") (Join-Path $stage "apps\api") /E /XD $excl /XF ".env*" /NFL /NDL /NJH /NJS /NP | Out-Null
  $tag = "r" + (Get-Date -Format "yyyyMMddHHmmss")
  $repoTag = "wardyou-api:$tag"
  Write-Host "==> Build da imagem $acrSrv/$repoTag (--no-logs: sem ele o az crasha no console cp1252)"
  Push-Location $stage
  & $az acr build --no-logs -r $acrNm -t $repoTag -f apps/api/Dockerfile . --only-show-errors
  $buildOk = $?
  Pop-Location
  if (-not $buildOk) { throw "ACR build falhou - imagem NAO publicada." }
  # Nao confiar so no exit code: conferir que a tag EXISTE no registro.
  $tags = Get-AzText @("acr", "repository", "show-tags", "-n", $acrNm, "--repository", "wardyou-api", "-o", "tsv", "--only-show-errors")
  if (-not $tags -or ($tags -split "\s+") -notcontains $tag) { throw "A tag $tag nao apareceu no ACR $acrNm - build nao concluiu." }
  $Image = "$acrSrv/$repoTag"
}
Write-Host "    imagem: $Image"

# ------------------------------------------------------------------ 7. fase 2
Write-Host "==> FASE 2: Container App (min=max=1), job de esquema, web test, alertas"
$p2 = @(
  "deployment", "group", "create", "-g", $ResourceGroup, "-n", $appDepl, "-f", $bicep,
  "-p", "deployApp=true", "location=$Location", "prefix=$Prefix", "alertEmail=$AlertEmail",
  "deployerPrincipalId=$deployer", "postgresAdminPassword=$pgPassword", "apiDomain=$ApiDomain",
  "image=$Image", "hasFcm=$($hasFcm.ToString().ToLower())", "hasAcs=$($hasAcs.ToString().ToLower())",
  "hasGoogleOauthSecret=$($hasGoogle.ToString().ToLower())",
  "mailFrom=$MailFrom", "googleOauthClientId=$GoogleOauthClientId",
  "--query", "properties.outputs", "-o", "json", "--only-show-errors"
)
$out2 = (& $az @p2) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "Fase 2 falhou." }
$o2 = $out2 | ConvertFrom-Json
$fqdn    = $o2.appFqdn.value
$appName = $o2.appName.value
$jobName = $o2.dbJobName.value
$base    = "https://$fqdn"
Write-Host "    app: $appName -> $base"

# ------------------------------------------------------------------ 8. esquema (opcional)
if ($RunSchemaPush) {
  Write-Host ""
  Write-Host "==> ESQUEMA: 'prisma db push' no banco $pgFqdn / $pgDb (banco NOVO de producao)"
  if (-not $Yes) {
    $ans = Read-Host "Confirme digitando o nome do banco ($pgDb)"
    if ($ans -ne $pgDb) { throw "Cancelado." }
  }
  Invoke-AzChecked @("containerapp", "job", "start", "-n", $jobName, "-g", $ResourceGroup, "--only-show-errors", "--output", "none")
  $final = $null
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 10
    $st = Get-AzText @("containerapp", "job", "execution", "list", "-n", $jobName, "-g", $ResourceGroup, "--query", "[0].properties.status", "-o", "tsv", "--only-show-errors")
    Write-Host "    job: $st"
    if ($st -in @("Succeeded", "Failed", "Stopped", "Degraded")) { $final = $st; break }
  }
  if ($final -ne "Succeeded") {
    throw "O job de esquema terminou como '$final'. Logs: Log Analytics (ContainerAppConsoleLogs_CL | where ContainerJobName_s == '$jobName'). Nada foi aplicado parcialmente alem do que o Prisma reportou."
  }
  Write-Host "    esquema criado."
}

# ------------------------------------------------------------------ 9. health + smoke
Write-Host "==> Aguardando $base/health"
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $r = Invoke-WebRequest -Uri "$base/health" -TimeoutSec 10 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $ok = $true; Write-Host "    health: 200 $($r.Content)"; break }
  } catch { }
  Start-Sleep -Seconds 5
}
if (-not $ok) { throw "A API nao respondeu 200 em /health. Veja: az containerapp logs show -n $appName -g $ResourceGroup --tail 100" }
Write-Host "==> Smoke test (401 = rota existe e exige auth; 404 = imagem velha)"
try {
  Invoke-WebRequest -Uri "$base/api/v1/profile/me" -TimeoutSec 10 -UseBasicParsing | Out-Null
  Write-Warning "Esperava 401 e veio 2xx - verificar."
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  if ($code -eq 401) { Write-Host "    profile/me: 401 OK" }
  elseif ($code -eq 404) { throw "profile/me: 404 - a imagem no ar esta desatualizada." }
  else { Write-Warning "profile/me: $code (inesperado; se 500, o esquema ainda nao foi criado: use -RunSchemaPush)" }
}

# ------------------------------------------------------------------ 10. dominio (opcional)
$verifId = Get-AzText @("containerapp", "env", "show", "-n", "$Prefix-env", "-g", $ResourceGroup, "--query", "properties.customDomainConfiguration.customDomainVerificationId", "-o", "tsv", "--only-show-errors")
Write-Host ""
Write-Host "DNS necessario para $ApiDomain (no provedor do dominio wardyou.com):"
Write-Host "  CNAME  api            -> $fqdn"
Write-Host "  TXT    asuid.api      -> $verifId"
if ($BindDomain) {
  Write-Host "==> Vinculando $ApiDomain com certificado gerenciado (o DNS acima ja precisa estar propagado)"
  Invoke-AzChecked @("containerapp", "hostname", "add", "-n", $appName, "-g", $ResourceGroup, "--hostname", $ApiDomain, "--only-show-errors", "--output", "none")
  Invoke-AzChecked @("containerapp", "hostname", "bind", "-n", $appName, "-g", $ResourceGroup, "--hostname", $ApiDomain, "--environment", "$Prefix-env", "--validation-method", "CNAME", "--only-show-errors", "--output", "none")
  Write-Host "    ok: https://$ApiDomain/health"
}

Write-Host ""
Write-Host "Deploy de PRODUCAO concluido: $base"
Write-Host "Proximos passos: docs/launch/impl/D-producao.md (esquema, DNS, CORS, build do app apontando para https://$ApiDomain)."
