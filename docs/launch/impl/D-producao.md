# Runbook de producao (WardYou) - Azure Brazil South

Decisao D7 adotada: producao em **Brazil South**, Container App **min=max=1** (estado em memoria e SOS sem
cold start, ver B-3), Postgres Flexible com backup/PITR e **sem acesso publico**, segredos em Key Vault,
Application Insights com alertas, dominio `api.wardyou.com`, **fora da subscription Visual Studio**.

Tudo abaixo e **acao do fundador** (login e dinheiro). Os scripts foram escritos e validados offline; **nenhum
foi executado** ate aqui. Codigo: `apps/api/infra/prod/main.bicep`, `apps/api/scripts/deploy-prod.ps1`,
`apps/website/scripts/deploy.ps1`. Visao geral e release Android: [D.md](D.md).

> **Regra de ouro (nunca apontar para o banco errado):** o `deploy-prod.ps1` deriva a `DATABASE_URL` **so** do
> servidor que ele mesmo criou no resource group informado e a grava **so** no Key Vault de producao. O job de
> esquema le essa mesma URL. Nao existe caminho do script para o banco de QA ou para o legado `mvp-sf`.
> O `apps/api/.env` de desenvolvimento **nunca** pode apontar para producao (nem o contrario).

## 0. Custo mensal estimado (de 05 secao 6.5; [I] valores de tabela, confirmar no Pricing Calculator; Brazil South custa 15-30% a mais que EUA)

| Componente (o que o Bicep cria) | US$/mes |
|---|---|
| Container App 0,5 vCPU / 1 GiB, 1 replica sempre ativa | 20-40 |
| PostgreSQL Flexible Burstable B2ms + 64 GB, backup 35 dias | 70-90 |
| ACR Basic | 5 |
| Key Vault | 1-3 |
| Log Analytics + App Insights (5 GB/mes gratis; retencao 30 dias) | 5-25 |
| VNet + DNS privado | 1-3 |
| Web test de disponibilidade (3 regioes, 5 min) | ~2-6 [I] |
| ACS Email | ~1 por 10 mil e-mails |
| Static Web Apps Free | 0 |
| **Total (sem HA, sem Front Door)** | **~US$ 105-180** |
| Opcionais: GeneralPurpose D2ds_v5 (+70-90), HA zona-redundante (+70-140), Front Door+WAF (+35-60) | ate ~US$ 280-450 |

FCM e gratuito. Os recursos Azure sao cobrados desde a criacao; para parar a cobranca do banco sem apagar,
`az postgres flexible-server stop` (so ate 7 dias).

## 1. O que o fundador decide / providencia ANTES de rodar

| # | Item | Observacao |
|---|---|---|
| 1 | **Subscription de producao** (paga, da empresa; nao Visual Studio) | O script pede o GUID e **recusa** nomes com "Visual Studio/MSDN/Dev-Test". Papel necessario: **Owner** na subscription/RG (cria role assignments) |
| 2 | **E-mail dos alertas** | `-AlertEmail`. Idealmente uma caixa/canal monitorado; adicione SMS/Teams no action group depois |
| 3 | **`az login`** na maquina de build | `az login --tenant <tenant>`; conferir `az account show`. O Norton ja nao intercepta TLS (CLAUDE.md) |
| 4 | **Registrar providers** (1a vez na subscription) | `az provider register -n Microsoft.App -n Microsoft.DBforPostgreSQL -n Microsoft.KeyVault -n Microsoft.ContainerRegistry -n Microsoft.OperationalInsights -n Microsoft.Insights -n Microsoft.Network` (um por vez se o CLI reclamar) |
| 5 | **Quota/SKU em Brazil South** [I] | Burstable B2ms no PostgreSQL Flexible e Container Apps nem sempre estao liberados em toda subscription nova. Se o Postgres falhar com `SkuNotAvailable`/`LocationIsOfferRestricted`: pedir quota no portal ou usar `-p postgresSku=... postgresTier=...` (ver secao 8) ou outra zona |
| 6 | **Chave FCM** | `~/.wardyou/wardyou-fcm.json` (service account do projeto Firebase `wardyou`). Sem ela o app sobe com push **desligado** (`/health` mostra `push: disabled`) |
| 7 | **E-mail transacional (ACS)** | Criar o Azure Communication Services Email + dominio verificado, e exportar `WARDYOU_ACS_CONNECTION_STRING` (e `-MailFrom`) antes de rodar. Sem isso, reset de senha e formulario de contato **perdem a mensagem** (ficam so no log) |
| 8 | **DNS de `wardyou.com`** | Quem controla o dominio (registro.br/Cloudflare/Azure DNS). Voce vai criar CNAME/TXT nas secoes 4 e 7 |
| 9 | Google OAuth | Login Google fica **desligado** no lancamento (D14). Se ligar: `WARDYOU_GOOGLE_OAUTH_CLIENT_SECRET`, `-GoogleOauthClientId`, e cadastrar `https://api.wardyou.com/api/v1/auth/external/google/complete` (conferir a rota no codigo) como redirect |

## 2. Subir a infraestrutura (dry-run primeiro)

Da raiz do repo, em PowerShell:

```powershell
# 0) Sem tocar na nuvem: compila o Bicep e mostra o plano.
powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail plantao@wardyou.com -DryRun

# (opcional, com login) pre-visualizacao do Azure sobre um RG ja existente:
az deployment group what-if -g wardyou-prod -f apps/api/infra/prod/main.bicep -p deployApp=false alertEmail=plantao@wardyou.com postgresAdminPassword=placeholder1234

# 1) Deploy real. Pede para digitar PRODUCAO.
$env:WARDYOU_ACS_CONNECTION_STRING = "<connection string do ACS>"   # opcional; so nesta sessao
powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail plantao@wardyou.com `
  -MailFrom "DoNotReply@<dominio-do-acs>" -RunSchemaPush
```

O que acontece, em ordem (o script imprime cada passo):

1. Confere a subscription e o RG `wardyou-prod`.
2. **Fase 1** (~10-15 min; o Postgres e o mais lento): rede, Postgres privado, Key Vault, ACR, identidade, Log
   Analytics/App Insights, Container Apps env, alertas do banco. Gera a senha do Postgres (40 caracteres
   alfanumericos) **em memoria**.
3. Grava no Key Vault: `pg-admin-password`, `database-url`, `jwt-secret` (48 bytes novos), e, se existirem,
   `fcm-service-account-json`, `acs-connection-string`, `google-oauth-client-secret`. **Segredo ja existente nao
   e rotacionado** em nova execucao. (O papel "Secrets Officer" leva minutos para propagar; o script tenta por
   ~5 min.)
4. Build da imagem no **ACR de producao** com contexto limpo (como o `deploy-qa.ps1`, evita MAX_PATH) e confere
   que a tag **existe** no registro antes de seguir (o `az acr build` pode mascarar o exit code).
5. **Fase 2**: Container App `min=max=1`, job `wardyou-prod-dbpush`, web test e alertas de 5xx/disponibilidade.
   Cada deploy usa **tag de imagem nova** (`rYYYYMMDDHHMMSS`), o que cria revisao nova (a armadilha do
   `--image` com a mesma tag, registrada no `deploy-qa.ps1`, nao se aplica).
6. `-RunSchemaPush`: roda o job de esquema (secao 6). 7. Espera `/health` 200 e o smoke test (`profile/me` deve
   dar **401**; 404 = imagem velha; 500 = esquema ainda nao criado).

Se o script quebrar no meio: **rode de novo**. Ele reaproveita a senha do Postgres que ja esta no Key Vault
(senao o Bicep a redefiniria) e nao rotaciona segredos. Excecao: se a fase 1 criou o servidor mas o script caiu
**antes** de gravar `pg-admin-password`, a senha se perdeu: redefina com
`az postgres flexible-server update -g wardyou-prod -n <servidor> --admin-password <nova-40-alnum>`, grave em
`pg-admin-password` e apague/regrave `database-url` no Key Vault.

**Nao ha segredo em arquivo versionado**: o Bicep so recebe a senha do admin (`@secure`, nao fica no historico
de deployments); todos os outros segredos entram no Key Vault via arquivo temporario apagado em seguida. O script
nunca imprime senha nem URL de conexao.

## 3. Verificar

```powershell
$app = "https://<fqdn impresso no fim do script>"          # ou https://api.wardyou.com depois da secao 4
curl.exe -s $app/health                                       # {"status":"ok","service":"wardyou-api","push":"configured"}
curl.exe -s -o NUL -w "%{http_code}" $app/api/v1/profile/me   # 401 (404 = imagem velha)
curl.exe -sI -H "Origin: https://wardyou.com" $app/health     # access-control-allow-origin presente (CORS do site)
az containerapp revision list -n wardyou-prod-api -g wardyou-prod -o table   # 1 revisao ativa, replicas 1
az containerapp show -n wardyou-prod-api -g wardyou-prod --query "properties.template.scale"   # min 1 / max 1
az postgres flexible-server show -g wardyou-prod -n <servidor> --query "{rede:network.publicNetworkAccess,backup:backup.backupRetentionDays,geo:backup.geoRedundantBackup}"
#   esperado: Disabled / 35 / Disabled
```

Conferir tambem no portal: **Key Vault -> Segredos** (6 itens), **Alertas** (5xx, availability, restarts,
memory, pg-cpu, pg-storage), **Application Insights -> Disponibilidade** (web test verde nas 3 regioes apos
~10 min) e o e-mail de confirmacao do action group.

**Exercicio de restore (obrigatorio antes do lancamento, 05 6.4 passo 10):**
`az postgres flexible-server restore -g wardyou-prod -n teste-restore --source-server <servidor> --restore-time <UTC>`
(o restore PITR cria servidor NOVO; leva de minutos a ~1 h), conferir contagens de tabelas-chave
(`users`, `families`, `location_events`), apagar o servidor de teste. Registre RPO (minutos) e RTO (horas) reais.

## 4. DNS e dominio da API (`api.wardyou.com`)

O script imprime os registros no fim. No provedor de `wardyou.com`:

| Tipo | Nome | Valor |
|---|---|---|
| CNAME | `api` | FQDN do Container App (`wardyou-prod-api.<hash>.brazilsouth.azurecontainerapps.io`) |
| TXT | `asuid.api` | `customDomainVerificationId` do Container Apps env (impresso pelo script) |

Depois que propagar (confira com `nslookup -type=CNAME api.wardyou.com`):

```powershell
powershell -File apps/api/scripts/deploy-prod.ps1 -SubscriptionId <GUID> -AlertEmail plantao@wardyou.com -BindDomain
```

(Roda de novo sem rotacionar nada e finaliza com `hostname add` + `hostname bind --validation-method CNAME`,
que emite o **certificado gerenciado gratuito**.) `PUBLIC_API_URL` ja sai como `https://api.wardyou.com`.
Conferir `curl -s https://api.wardyou.com/health`. **Calibrar `trustProxy`** com um request real (05 A-6 / M-x):
`request.ip` atras do ingress deve ser o IP do cliente, nao o do proxy, para o consentimento LGPD e o rate limit.

## 5. Variaveis de ambiente (o que o Bicep define)

| Variavel | Valor / origem |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Key Vault `database-url` |
| `JWT_SECRET` | Key Vault `jwt-secret` (novo; **nao** reaproveitar o de QA) |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `WardYou` / `WardYou.App` |
| `CORS_ORIGIN` | `https://wardyou.com,https://www.wardyou.com,https://app.wardyou.com` (sem `*`, sem localhost; acrescente a URL `*.azurestaticapps.net` so se for testar o site por ela) |
| `PUBLIC_API_URL` | `https://api.wardyou.com` |
| `INVITE_BASE_URL` | `https://app.wardyou.com/join` (precisa do `assetlinks.json` la) |
| `OAUTH_REDIRECT_ALLOWLIST` | `wardyou://auth/callback` (o default da API inclui localhost; aqui nao) |
| `CONTACT_TO` | `contato@wardyou.com` (a caixa precisa existir) |
| `FCM_SERVICE_ACCOUNT_JSON` | Key Vault `fcm-service-account-json` (se existir) |
| `ACS_CONNECTION_STRING` / `MAIL_FROM` | Key Vault / parametro (se existirem) |
| `GOOGLE_OAUTH_CLIENT_ID/SECRET` | so se informados |
| `ELDER_TZ` | `America/Sao_Paulo` |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | do App Insights criado |

Mudar uma variavel nao secreta: edite o parametro e **rode o script de novo** (ele reaplica o Bicep, que e a
fonte da verdade). Nao use `az containerapp update --set-env-vars` em producao: o proximo deploy desfaz.

## 6. Esquema do banco novo

O QA foi criado com `prisma db push` a partir do `apps/api/prisma/schema.prisma` (introspectado do legado,
mais as tabelas novas). **Producao usa a mesma ferramenta so na criacao (banco vazio)**; depois, mudancas
passam por DDL revisado (05 6.1: "nunca `db push` em producao" com dados). A API **nao roda migrations**.

### 6.1 Criacao inicial (banco vazio)

1. **Antes**, no seu PC (offline, **nao toca banco algum**), gere o DDL que sera criado e revise:
   ```powershell
   cd apps/api
   npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > ddl-prod-inicial.sql
   ```
   Confira tabelas novas do pre-lancamento (consentimento, exclusao de conta/retencao). Guarde o arquivo
   revisado em `apps/api/prisma/prod-sql/001-inicial.sql` e faca commit (DDL versionado, 05 6.4 passo 2).
2. **A imagem contem o `schema.prisma` do commit que voce buildou** - garanta que e o commit certo
   (`git log -1`) antes do `deploy-prod.ps1`. O job nao baixa nada do repo.
3. Rode com `-RunSchemaPush` (ou depois, so isso:
   `az containerapp job start -n wardyou-prod-dbpush -g wardyou-prod`). O job executa
   `prisma db push --skip-generate` **dentro da VNet** com a `database-url` do Key Vault de producao. Em banco
   vazio nao ha perda de dados; o Prisma **recusa** mudanca destrutiva sem `--accept-data-loss` (que o job nao usa).
4. Ver o resultado: o script espera a execucao e imprime o status; logs no Log Analytics:
   `ContainerAppConsoleLogs_CL | where ContainerJobName_s == "wardyou-prod-dbpush" | order by TimeGenerated desc`.
5. Conferir: `smoke test` -> `profile/me` 401 e o cadastro de um usuario de teste (`POST /auth/register`), que
   depois voce exclui.

> Se o Prisma precisar baixar o engine de schema e o egress falhar, o log do job mostra. A imagem ja traz os
> binarios do `npm install`; se nao trouxer, o egress padrao do Container Apps para a internet resolve.

### 6.2 Usuario de aplicacao com privilegio minimo (recomendado antes do lancamento)

Hoje `database-url` usa o admin do servidor. Para cumprir o "privilegio minimo" de 05:

1. Abra um shell no app: `az containerapp exec -n wardyou-prod-api -g wardyou-prod --command sh`.
2. No shell (a senha so existe aqui; gere 40 alfanumericos), execute
   `cd /app/apps/api && npx prisma db execute --stdin` e cole:
   ```sql
   CREATE ROLE wardyou_app LOGIN PASSWORD '<SENHA-NOVA>';
   GRANT CONNECT ON DATABASE wardyou TO wardyou_app;
   GRANT USAGE ON SCHEMA public TO wardyou_app;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO wardyou_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO wardyou_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO wardyou_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO wardyou_app;
   ```
3. Grave a nova URL no Key Vault (`database-url` =
   `postgresql://wardyou_app:<SENHA-NOVA>@<fqdn>:5432/wardyou?schema=public&sslmode=require`) e reinicie a
   revisao (`az containerapp revision restart ...`). **O `deploy-prod.ps1` nao sobrescreve `database-url`
   existente**, entao reruns mantem esta. O job de esquema tambem passa a usar o `wardyou_app`, que **nao tem
   DDL**: para mudar esquema, rode o job com o admin (veja 6.3).

### 6.3 Mudancas de esquema depois do lancamento

Nunca `db push` com dados. Gere o diff **offline** entre o schema do ultimo release e o novo, revise e
versione:
```powershell
git show <tag-anterior>:apps/api/prisma/schema.prisma > $env:TEMP\old.prisma
npx prisma migrate diff --from-schema-datamodel $env:TEMP\old.prisma --to-schema-datamodel apps/api/prisma/schema.prisma --script > apps/api/prisma/prod-sql/002-<assunto>.sql
```
Commite o `.sql`, faca o deploy da imagem e aplique com o job sobrescrevendo o comando [I - validar a sintaxe do
`--args` na sua versao do CLI]:
`az containerapp job start -n wardyou-prod-dbpush -g wardyou-prod --image <imagem> --command "sh" "-c" --args "cd /app/apps/api && npx prisma db execute --file prisma/prod-sql/002-assunto.sql"`.
Faca **backup/ponto de restauracao** antes (anote o horario UTC para PITR). Migracao de esquema **fora** do
deploy da imagem (05 passo 8).

### 6.4 Cuidado: nao confundir ambientes

| Ambiente | Banco | Onde mora a URL |
|---|---|---|
| dev | seu Postgres local / QA | `apps/api/.env` |
| QA | `wardyou-qa-psql` / `wardyou_qa` (westus3) | `apps/api/.env.qa`, Container App `wardyou-qa-api` |
| **producao** | `wardyou-prod-psql-xxxxx` / `wardyou` (brazilsouth, privado) | **somente** Key Vault `wyprod-kv-*` |
| legado `mvp-sf` | fora do ar | **decidir apagar** (dados de teste reais) |

`prisma db push` rodado do seu PC **nao alcanca** producao (banco privado) - isso e proposital. O
`deploy-qa.ps1` e o `deploy-prod.ps1` usam nomes de RG, ACR e app **diferentes**; nao ha parametro comum.

## 7. Site (wardyou.com, www, app)

```powershell
# build + check, sem tocar na nuvem:
powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID> -DryRun
# publicar (cria o Static Web App wardyou-site, Free, eastus2; envia dist/):
powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID>
# com o app ja na Play (selo clicavel):  -PlayLive
```

O build usa `API_BASE=https://api.wardyou.com` (entra no formulario e na CSP). **Leia os `WARNING` do build**:
paginas legais com `[PREENCHER]` saem `noindex` e com a faixa "rascunho" - o site sobe assim mesmo; e decisao
do fundador publicar antes da revisao juridica (01).

DNS (todos apontam para o **mesmo** Static Web App; o script imprime o `<nome>.azurestaticapps.net`):

| Tipo | Nome | Valor |
|---|---|---|
| CNAME | `www` | `<nome>.azurestaticapps.net` |
| CNAME | `app` | `<nome>.azurestaticapps.net` (serve `/.well-known/assetlinks.json` e a pagina `/join/`) |
| ALIAS/ANAME | `@` (raiz) | `<nome>.azurestaticapps.net` (sem ALIAS: zona no Azure DNS) |
| TXT | `@` | token de validacao do apex (impresso por `-BindDomains`) |

Depois: `deploy.ps1 ... -BindDomains` (www e app por CNAME, apex por token TXT; rode de novo apos criar o TXT).
Certificado HTTPS gerenciado e automatico. Conferir:

```powershell
curl.exe -sI https://wardyou.com/                                        # CSP + HSTS
curl.exe -s  https://app.wardyou.com/.well-known/assetlinks.json         # com o fingerprint da Play (D.md secao 4)
curl.exe -sI https://app.wardyou.com/.well-known/apple-app-site-association   # 200, application/json, sem redirect
curl.exe -sI https://wardyou.com/nao-existe                              # 404 com pagina propria
```

Mande uma mensagem pelo formulario do site e confirme que chegou em `CONTACT_TO` (ou, sem ACS, no log do
Container App - **em producao a mensagem se perde**, entao ACS e pre-requisito). Submeta `sitemap.xml` ao Google
Search Console.

## 8. Ajustes comuns (parametros do Bicep)

Passe pelo `deploy-prod.ps1`? Hoje o script expoe os parametros acima; os demais sao parametros do Bicep com
default. Para mudar, edite o default em `main.bicep` (ou acrescente `-p chave=valor` ao `$p1/$p2` do script):

| Quero | Parametro |
|---|---|
| Postgres maior | `postgresSku=Standard_D2ds_v5 postgresTier=GeneralPurpose` |
| Mais disco | `postgresStorageGb=128` (so aumenta) |
| HA zona-redundante | editar `highAvailability.mode` para `ZoneRedundant` (dobra a computacao) |
| Retencao de logs | `logRetentionDays` |
| Sem trava `CanNotDelete` (ambiente de teste) | `enableLocks=false` |

## 9. Depois do deploy: o app aponta para producao

`EXPO_PUBLIC_API_BASE_URL` e **gravada no bundle** no momento do build. O `build-aab.ps1` **recusa** gerar o AAB
se a URL nao for `https://api.wardyou.com` (`-AllowNonProdApi` para um teste interno deliberado). Ajuste
`apps/mobile/.env` e gere o AAB (D.md secao 2). O APK de teste (`ship.ps1`) continua apontando para o QA.

## 10. Pendencias para fechar a producao (nao cobertas por este template)

- **CI/CD** (05 6.4 passo 8): GitHub Actions com OIDC, build por digest, aprovacao manual do ambiente
  `production`, rollback para a revisao anterior. Hoje o deploy e manual pelo script.
- **Front Door/WAF** e limite por IP (05 B-3/A-x); se usar, recalibrar `trustProxy`.
- **Key Vault so por VNet/IP** (hoje publico + RBAC) e **Private Endpoint** do ACR (Basic nao suporta; exigiria
  Premium - nao vale a pena agora).
- **Retencao/expurgo** (05 B-5): Container Apps Job diario com SQL idempotente (o ambiente ja esta pronto).
- **Exercicio de restore, teste de carga (k6) e de falha** (05 6.4 passo 10-11) antes de abrir ao publico.
- **HA/Redis**: so ao tirar o estado da memoria (B-3). Ate la `max-replicas` fica em **1**; trocar a revisao
  tem janela breve com duas replicas (o scheduler de idosos pode disparar duplicado nesses segundos).
- Desligar/apagar o servidor legado `mvp-sf` e a regra `AllowAzureServices-QA-ONLY` do QA.
- Atualizar o `CLAUDE.md` (secao de deploy) com o ambiente de producao e o pin do CMake agora vindo do plugin.
