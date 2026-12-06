# D - Release Android (Play) + infraestrutura de producao: o que foi entregue

Escopo: itens E12 e E13 do plano (`00-PLANO-DE-LANCAMENTO.md`), GP-01/02/03/04 (`02-lojas.md`) e a
secao 6 de `05-backend-seguranca.md`. **Nada foi executado**: nenhum recurso Azure criado, nenhum
`prebuild`/gradle, nenhum aparelho tocado, nada publicado. O que foi validado offline esta no fim.

Runbook de producao (ordem, custo, esquema): [D-producao.md](D-producao.md).

## 1. Arquivos

| Arquivo | Para que serve |
|---|---|
| `apps/mobile/plugins/withReleaseSigning.js` (novo) | Config plugin: assinatura de release, override de `versionCode`, pin do CMake 3.30.5 |
| `apps/mobile/app.config.ts` | `version` 1.0.0, `android.versionCode` automatico, registra o plugin |
| `apps/mobile/scripts/create-upload-key.ps1` (novo) | Gera a upload key (PEDE a senha; **nao foi executado**) |
| `apps/mobile/scripts/build-aab.ps1` (novo) | `:app:bundleRelease`, confere assinatura, ABIs, frescor e API de producao |
| `apps/mobile/android-signing/` (novo, gitignored) | Onde ficam o `.jks` e o `keystore.properties` |
| `apps/mobile/.env.example`, `.gitignore` | Documentam as variaveis; ignoram chaves e `release-out/` |
| `apps/api/infra/prod/main.bicep` (novo) | Toda a infra de producao como codigo |
| `apps/api/scripts/deploy-prod.ps1` (novo) | Orquestra o Bicep em 2 fases + segredos + imagem + smoke test |
| `apps/website/scripts/deploy.ps1` (novo) | Build e envio do site ao Static Web Apps |

`ship.ps1` e o ciclo de APK de teste **nao mudaram**. (O `build-apk.ps1` citado no briefing nao existe no
repo; o ciclo de APK e o `ship.ps1`.)

## 2. Assinatura de release (E12 / GP-01, GP-02)

`apps/mobile/android/` e gerado e esta no `.gitignore`; qualquer edicao direta no `build.gradle` se perde
no `prebuild`. Por isso tudo entra por `plugins/withReleaseSigning.js`, que reescreve
`android/app/build.gradle` de forma **idempotente** (roda por cima de um build.gradle ja processado; testado
3 vezes seguidas e com CRLF, sobre uma copia do arquivo atual).

Comportamento (decidido no Gradle, em tempo de configuracao):

| Situacao | `assembleRelease` (APK de teste, `ship.ps1`) | `bundleRelease` (AAB da Play) |
|---|---|---|
| Sem `keystore.properties` nem variaveis | assina com o **debug keystore** + `WARNING` alto no log | **FALHA** (`GradleException`) |
| Com a upload key | **continua no debug keystore** (ver abaixo) | assina com a **upload key** |

**Por que o APK de teste continua no debug mesmo com a upload key presente** (desvio consciente do pedido):
trocar a assinatura faz o Android recusar a atualizacao por cima do app ja instalado
(`INSTALL_FAILED_UPDATE_INCOMPATIBLE`); desinstalar apaga as permissoes especiais, e **a acessibilidade do
Redmi so o fundador religa** (CLAUDE.md). Para assinar um APK com a upload key de proposito:
`WARDYOU_SIGN_APK_WITH_RELEASE_KEY=1`. Para forcar falha em qualquer release sem a chave (CI):
`WARDYOU_REQUIRE_RELEASE_KEY=1` (o `build-aab.ps1` ja define).

Fontes da chave, em ordem: variaveis `WARDYOU_KEYSTORE_FILE`, `WARDYOU_KEYSTORE_PASSWORD`,
`WARDYOU_KEY_ALIAS`, `WARDYOU_KEY_PASSWORD`; depois `apps/mobile/android-signing/keystore.properties`
(`storeFile`, `storePassword`, `keyAlias`, `keyPassword`; `storeFile` relativo e resolvido na pasta
`android-signing/`). Se `storeFile` esta declarado mas o arquivo nao existe, o build falha (nunca cai
em silencio no debug).

O `build-aab.ps1` ainda verifica, depois do build, com `keytool -printcert -jarfile`: o SHA-256 do AAB e o da
upload key, e **recusa** se for igual ao do debug keystore. Uma segunda barreira, independente do Gradle.

### Passo a passo do fundador (1a vez)

1. `powershell -File apps/mobile/scripts/create-upload-key.ps1`. Pede a senha (12+ caracteres) duas vezes.
   Cria em `apps/mobile/android-signing/`: `wardyou-upload.jks` (PKCS12, RSA 2048, ~27 anos de validade, bem
   alem de 22/10/2033), `keystore.properties`, `upload-certificate.pem`, `upload-fingerprints.txt`. Com
   `-NoSavePassword` a senha nao vai para o disco e o `build-aab.ps1` a pergunta a cada build. A senha viaja
   para o `keytool` por variavel de ambiente (`-storepass:env`), nunca na linha de comando.
2. **Backup da chave** (feito na hora, antes de qualquer upload):
   - `wardyou-upload.jks` + senha + alias no cofre de senhas (anexo), e uma copia offline em outro lugar fisico;
   - nunca por e-mail/WhatsApp/repositorio;
   - se perder: com Play App Signing a upload key e **substituivel** (Play Console -> Configuracao ->
     Integridade do app -> Assinatura de apps -> "Solicitar redefinicao da chave de upload", enviando o
     `upload-certificate.pem` de uma nova chave; leva ~dias). A chave que realmente assina o app fica no
     Google e **nunca** e perdida por voce. Perder a conta de desenvolvedor e o risco real.
3. Play Console: criar o app, ativar **Play App Signing** com chave gerada pelo Google (padrao para app novo).
4. `powershell -File apps/mobile/scripts/build-aab.ps1` (primeira vez roda `expo prebuild` sozinho, porque o
   `android/` atual ainda nao tem o plugin; depois so o Gradle).
5. Enviar `apps/mobile/release-out/wardyou-<versao>-<versionCode>.aab` em Teste interno.

### ABIs (GP-02)

A Play **exige 64-bit** para app com codigo nativo; 32-bit e opcional. Decisao: `-Abis` padrao =
`arm64-v8a,armeabi-v7a`. 32-bit fica porque ainda ha aparelho barato 32-bit no Brasil; `x86`/`x86_64`
(emulador/Chromebook) ficam fora: dobram o CMake da New Architecture (MAX_PATH) sem publico aqui. O script
exige `arm64-v8a` e confere os `.so` dentro do AAB. Diferente do APK de teste (so arm64), o AAB da loja leva
as duas ABIs; a Play entrega so a do aparelho. Build mais rapido para teste: `-Abis arm64-v8a`.
Tamanho: o AAB base tem limite de 200 MB (comprimido); nao e risco (APK arm64 ~55 MB).

## 3. Versao (GP-04)

- `version` (versionName) = `1.0.0` (`WARDYOU_VERSION_NAME` sobrepoe). **[DECISAO DO FUNDADOR]** se o numero
  publico deve ser 1.0.0 no primeiro upload.
- `android.versionCode` = **minutos UTC desde 2026-01-01** (hoje ~489 mil; so estoura o teto de
  2.100.000.000 da Play em milenios). Monotonico por construcao, sem arquivo de estado nem mao humana.
  `WARDYOU_VERSION_CODE` forca um valor (validado como inteiro 1..2.100.000.000).
- No `prebuild` o valor entra no `build.gradle`; no `build-aab.ps1` o mesmo calculo (PowerShell) e passado ao
  Gradle por `-PwardyouVersionCode`, que **sobrepoe** o gravado - entao **nao precisa de prebuild a cada
  upload**. Dois builds no mesmo minuto repetem o codigo (a Play recusa o segundo): espere um minuto.
- Efeito colateral para o ciclo de teste: o APK de `ship.ps1` passa a ter versionCode grande depois do
  proximo prebuild; instala por cima do `versionCode 1` atual sem problema. O inverso (voltar a numero
  menor) nao instala; nao ha motivo para isso.

## 4. Fingerprints depois do 1o upload (GP-03)

Tres fingerprints existem, e confundi-las e o erro classico:

| Chave | Quem assina | Onde usar |
|---|---|---|
| **debug keystore** | APKs de teste (`ship.ps1`) | manter enquanto houver APK de teste |
| **upload key** | so o upload do AAB | **nao** vai em assetlinks/Maps; so identifica voce perante a Play |
| **app signing key** (Google) | **o app instalado da loja** (teste interno, fechado, producao) | **e esta** que precisa ir em todos os lugares abaixo |

Copiar do Play Console -> **Configuracao -> Integridade do app -> Assinatura de apps -> "Certificado da chave
de assinatura do app"** (SHA-1 e SHA-256). Se usar tambem o link de download pelo Play Console, ha uma terceira
entrada (a "chave de distribuicao") - nao se aplica a este app.

1. **Firebase** (projeto `wardyou`, numero 983714620760): Configuracoes do projeto -> Seus apps -> app Android
   `com.wardyou.app` -> **Adicionar impressao digital** -> colar o **SHA-1 e o SHA-256 do app signing key**
   (manter o SHA-1 do debug keystore ja cadastrado). Baixar o `google-services.json` novo **so se** o
   console oferecer mudanca de `oauth_client`; sem Google Sign-In ativo nao muda. Arquivo fica em
   `apps/mobile/` (gitignored).
2. **`assetlinks.json`**: arquivo unico em `docs/deeplinks/.well-known/assetlinks.json` (o `build.mjs` do
   site o copia para `dist/.well-known/`). Acrescentar o **SHA-256 do app signing key** na lista
   `sha256_cert_fingerprints` (mantendo o do debug enquanto houver APK de teste):
   ```json
   "sha256_cert_fingerprints": [
     "FA:C6:17:45:...:3B:9C",          // debug (teste)
     "<SHA-256 do app signing key>"     // Play
   ]
   ```
   Depois `powershell -File apps/website/scripts/deploy.ps1 ...` (o arquivo e servido em
   `https://app.wardyou.com/.well-known/assetlinks.json`, ver D-producao.md). Verificar no aparelho com o app
   instalado da loja: `adb shell pm verify-app-links --re-verify com.wardyou.app` e
   `adb shell pm get-app-links com.wardyou.app` -> `verified`.
3. **Chave do Google Maps** (Cloud Console -> Credenciais -> chave Android): em "Restricoes de aplicativo" ->
   Apps Android, adicionar `com.wardyou.app` + **SHA-1 do app signing key** (manter o do debug). Sem isto o
   **mapa fica cinza** no app baixado da loja. A chave de Maps legada (citada em 05) deve ser rotacionada.
4. Se um dia o Google Sign-In for ligado (D14): cliente OAuth Android no Google Cloud com o SHA-1 do app
   signing key, alem do cliente web.

## 5. Producao como codigo (E13)

Ver `apps/api/infra/prod/main.bicep` e [D-producao.md](D-producao.md). Resumo do que o template cria, em
**Brazil South**, resource group proprio, subscription **informada por parametro obrigatorio** (o script
recusa subscription cujo nome sugira Visual Studio/MSDN/Dev-Test):

- VNet (`10.40.0.0/16`) com sub-rede delegada ao Container Apps e outra ao Postgres.
- **Postgres Flexible 16, Burstable B2ms, 64 GB (auto-grow), backup/PITR 35 dias, sem geo-redundancia** (o
  backup geo copiaria dados de criancas para fora do Brasil), **acesso privado: sem IP publico, sem regra
  `AllowAzureServices` 0.0.0.0**, trava `CanNotDelete`.
- **Key Vault** (RBAC, soft-delete 90 dias, purge protection, trava) com `database-url`, `jwt-secret`,
  `fcm-service-account-json`, `acs-connection-string`, `google-oauth-client-secret`, `pg-admin-password`;
  o Container App le por **referencia** com identidade gerenciada (`keyVaultUrl`), sem segredo no template.
- **ACR Basic proprio** (nao reusa o do `cloudorin-qa`) e identidade gerenciada (AcrPull + Secrets User).
- **Container Apps env** (workload profile Consumption, na VNet) + **app `min=max=1`**, 0,5 vCPU/1 GiB,
  ingress HTTPS (`allowInsecure=false`), sondas startup/liveness/readiness em `/health`, `activeRevisionsMode
  Single`.
- Variaveis: `NODE_ENV=production`, `JWT_ISSUER/AUDIENCE`, `CORS_ORIGIN=https://wardyou.com,https://www.wardyou.com,https://app.wardyou.com`,
  `PUBLIC_API_URL=https://api.wardyou.com`, `INVITE_BASE_URL=https://app.wardyou.com/join`,
  `OAUTH_REDIRECT_ALLOWLIST=wardyou://auth/callback` (**sem** o `localhost` do default), `CONTACT_TO`,
  `ELDER_TZ`, `APPLICATIONINSIGHTS_CONNECTION_STRING`, e os segredos via `secretRef`.
- **Job manual `wardyou-prod-dbpush`**: roda `prisma db push` **dentro da VNet** (o banco e privado; a maquina
  do fundador nao o alcanca). Mesma imagem, mesmo `DATABASE_URL` do Key Vault.
- Log Analytics (retencao 30 dias) + Application Insights; action group por e-mail; alertas: **5xx > 10 em
  5 min**, **disponibilidade** (web test em `/health`, 3 regioes incl. Sao Paulo, alerta se 2+ falham),
  reinicios de replica, memoria > ~820 MB, CPU e armazenamento do Postgres > 80%.

O que **nao** esta no template (de proposito, ver pendencias): Front Door/WAF, HA do Postgres, Redis,
CI/CD, usuario de aplicacao de privilegio minimo, restricao de rede do Key Vault.

## 6. Site (E13 parcial)

`apps/website/scripts/deploy.ps1`: build com `API_BASE=https://api.wardyou.com`, `check-links`, cria o Static
Web App (Free, `eastus2` - o servico nao existe no Brasil; o site nao guarda dado pessoal), envia o `dist/`
pelo SWA CLI com o token em variavel de ambiente, e lista/aplica o DNS (`www`, `app`, raiz). `-DryRun` so faz
build e checagem (nao toca a nuvem).

## 7. O que foi validado (offline) e o que NAO foi

Validado: `npx expo config --type public` e `--type introspect` carregam o plugin sem erro e mostram
`version 1.0.0` e `versionCode` (489239 na hora do teste); `patchAppBuildGradle` aplicado ao `build.gradle`
atual: idempotente, preserva CRLF, nao duplica o pin do CMake; `az bicep build` sem erros nem avisos;
`deploy-prod.ps1 -DryRun` compila o Bicep e sai; os 4 `.ps1` passam no parser do PowerShell 5.1 e sao ASCII puro;
`git check-ignore` confirma que `keystore.properties`, `*.jks` e `release-out/` estao ignorados.

**NAO validado** (precisa de execucao real): o Groovy gerado dentro de um `assembleRelease`/`bundleRelease`
(o arquiteto vai ver no build final; se falhar, a mensagem aponta `build.gradle` da linha do bloco
`wardyou-release-signing`); a ordem de execucao do mod no `prebuild` (o patch aceita as duas ordens, mas
confira o `versionCode` no `build.gradle` resultante); o deploy Azure inteiro (nomes de regiao de web test,
disponibilidade de SKU Burstable B2ms em Brazil South, quotas do Container Apps - o `what-if` exige login);
`staticwebapp hostname set` para o apex.

## 8. Pendencias e riscos para o arquiteto / fundador

1. **Decisoes do fundador**: subscription de producao (D7); numero publico `1.0.0`; conta Play pessoal vs.
   organizacao (D1); e-mail de alertas/plantao; Front Door/WAF (US$ 35-60/mes).
2. **Arquiteto**: depois que os agentes terminarem, rodar `build-aab.ps1` (o `prebuild` da primeira vez pega
   o trabalho do agente C/nativo); conferir `aapt dump badging` do APK/AAB (`versionCode`, `targetSdk`) contra
   o requisito de `targetSdk` da Play vigente [I - confirmar em
   developer.android.com/google/play/requirements/target-sdk].
3. **Backend (outro agente)**: `/ready` (SELECT 1) para a readiness (hoje a readiness usa `/health`);
   instrumentar `@azure/monitor-opentelemetry` (a variavel de conexao ja esta no app, mas sem SDK nao ha
   telemetria alem de logs e metricas de plataforma); `requiredClaims` no JWT; calibrar `trustProxy`;
   **mover estado em memoria (B-3)** antes de qualquer `max-replicas > 1`.
4. **Usuario de aplicacao com privilegio minimo**: hoje o `DATABASE_URL` usa o admin do servidor
   (`wardyouadmin`). Procedimento no runbook (secao 6.2).
5. **Key Vault com rede aberta ao internet** (protegido por RBAC + soft-delete + purge protection); fechar para
   a VNet/IP do fundador depois do primeiro deploy e uma melhoria de hardening, nao bloqueador.
6. O `build.gradle` gerado agora depende deste plugin: nao reintroduzir o pin do CMake "a mao" (o plugin ja
   o faz) e atualizar o CLAUDE.md quando o arquiteto consolidar (secao "Windows MAX_PATH gotcha").
7. Rotacionar: `JWT_SECRET` de producao e **novo** (o script gera); o segredo de QA nao pode ser reaproveitado.
