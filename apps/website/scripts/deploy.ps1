# Publica o site institucional (apps/website) no Azure Static Web Apps.
#
#   powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID>            # build + (cria SWA) + envia
#   powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID> -DryRun    # so build + check, nada na nuvem
#   powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID> -PlayLive  # selo da Google Play clicavel
#   powershell -File apps/website/scripts/deploy.ps1 -SubscriptionId <GUID> -BindDomains
#
# ASCII PURO (PowerShell 5.1). Rodar da raiz do repo. Passo a passo e DNS: docs/launch/impl/D-producao.md
# (secao "Site") e apps/website/README.md.
#
# Free SKU basta. O Static Web Apps nao existe no Brasil: usa eastus2. O site nao guarda
# dado pessoal (sem cookies/analytics); o formulario de contato posta direto na API
# (Brazil South), que e quem trata os dados.
param(
  [Parameter(Mandatory = $true)][string]$SubscriptionId,
  [string]$ResourceGroup = "wardyou-prod",
  [string]$Name = "wardyou-site",
  [string]$Location = "eastus2",
  [string]$Sku = "Free",
  [string]$ApiBase = "https://api.wardyou.com",
  [switch]$PlayLive,
  [switch]$BindDomains,
  [switch]$DryRun,
  [switch]$Yes
)

$ErrorActionPreference = "Stop"
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$site = Join-Path $repo "apps\website"
$az = "C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd"
if (-not (Test-Path $az)) { $az = (Get-Command az.cmd -ErrorAction Stop).Source }
if (Test-Path "$env:USERPROFILE\.azure\cacert-corp.pem") { $env:REQUESTS_CA_BUNDLE = "$env:USERPROFILE\.azure\cacert-corp.pem" }

# ---- 1. build com os valores de PRODUCAO + checagem de links ----
# API_BASE entra no formulario de contato e na CSP (connect-src): trocar exige rebuild.
$env:API_BASE = $ApiBase
$env:SITE_URL = "https://wardyou.com"
if ($PlayLive) { $env:PLAY_STORE_STATUS = "live" } else { $env:PLAY_STORE_STATUS = "soon" }
Write-Host "==> Build do site (API_BASE=$ApiBase, Play=$env:PLAY_STORE_STATUS)"
Push-Location $site
try {
  & node build.mjs
  if ($LASTEXITCODE -ne 0) { throw "build.mjs falhou." }
  & node scripts/check-links.mjs
  if ($LASTEXITCODE -ne 0) { throw "check-links falhou: corrija antes de publicar." }
} finally { Pop-Location }
$dist = Join-Path $site "dist"
if (-not (Test-Path (Join-Path $dist "staticwebapp.config.json"))) { throw "dist/ sem staticwebapp.config.json - build incompleto." }
# O build imprime WARNING para paginas legais em rascunho (ficam noindex e fora do sitemap).
# Publicar com rascunho juridico no ar e decisao do fundador: leia o log acima.

if ($DryRun) {
  Write-Host ""
  Write-Host "DRY RUN: build e checagem OK ($dist). Nada foi enviado."
  return
}

# ---- 2. subscription + recurso ----
& $az account set --subscription $SubscriptionId --only-show-errors
if ($LASTEXITCODE -ne 0) { throw "az account set falhou (az login?)." }
$acct = (& $az account show -o json --only-show-errors) -join "`n" | ConvertFrom-Json
Write-Host "==> Subscription: $($acct.name) ($($acct.id))"
if (-not $Yes) {
  $ans = Read-Host "Publicar o site em '$ResourceGroup/$Name'? Digite PUBLICAR"
  if ($ans -ne "PUBLICAR") { throw "Cancelado." }
}
$rgOk = (& $az group exists -n $ResourceGroup --only-show-errors) -join ""
if ($rgOk -ne "true") {
  & $az group create -n $ResourceGroup -l $Location --tags app=wardyou env=prod --only-show-errors --output none
  if ($LASTEXITCODE -ne 0) { throw "Falha ao criar o RG." }
}
$exists = (& $az staticwebapp show -n $Name -g $ResourceGroup --query name -o tsv --only-show-errors)
if ($LASTEXITCODE -ne 0 -or -not $exists) {
  Write-Host "==> Criando o Static Web App $Name ($Sku, $Location)"
  & $az staticwebapp create -n $Name -g $ResourceGroup -l $Location --sku $Sku --only-show-errors --output none
  if ($LASTEXITCODE -ne 0) { throw "az staticwebapp create falhou." }
}

# ---- 3. envio do dist/ ----
# O token vai por variavel de ambiente do processo (SWA CLI le SWA_CLI_DEPLOYMENT_TOKEN),
# nunca por argumento de linha de comando.
$env:SWA_CLI_DEPLOYMENT_TOKEN = (& $az staticwebapp secrets list -n $Name -g $ResourceGroup --query properties.apiKey -o tsv --only-show-errors)
if (-not $env:SWA_CLI_DEPLOYMENT_TOKEN) { throw "Nao consegui o token de deploy do Static Web App." }
Write-Host "==> Enviando dist/ (npx @azure/static-web-apps-cli; baixa o CLI na primeira vez)"
try {
  Push-Location $repo
  & npx --yes "@azure/static-web-apps-cli" deploy $dist --env production
  if ($LASTEXITCODE -ne 0) { throw "swa deploy falhou." }
} finally {
  Pop-Location
  Remove-Item Env:\SWA_CLI_DEPLOYMENT_TOKEN -ErrorAction SilentlyContinue
}
$host1 = (& $az staticwebapp show -n $Name -g $ResourceGroup --query defaultHostname -o tsv --only-show-errors)
Write-Host "    no ar em https://$host1"

# ---- 4. dominios (opcional; o DNS precisa estar criado antes) ----
Write-Host ""
Write-Host "DNS (no provedor de wardyou.com) - todos apontam para o MESMO Static Web App:"
Write-Host "  www  CNAME -> $host1"
Write-Host "  app  CNAME -> $host1          (App Links/Universal Links: /.well-known/)"
Write-Host "  @    ALIAS/ANAME -> $host1    (raiz; se o provedor nao tiver ALIAS: zona no Azure DNS)"
Write-Host "  @    TXT -> token que o comando abaixo mostra (validacao do apex)"
if ($BindDomains) {
  foreach ($h in @("www.wardyou.com", "app.wardyou.com")) {
    Write-Host "==> hostname $h (CNAME)"
    & $az staticwebapp hostname set -n $Name -g $ResourceGroup --hostname $h --only-show-errors --output none
    if ($LASTEXITCODE -ne 0) { Write-Warning "$h nao validou ainda (DNS propagado?). Rode de novo depois." }
  }
  Write-Host "==> hostname wardyou.com (apex, TXT)"
  & $az staticwebapp hostname set -n $Name -g $ResourceGroup --hostname wardyou.com --validation-method dns-txt-token --no-wait --only-show-errors --output none
  $tok = (& $az staticwebapp hostname show -n $Name -g $ResourceGroup --hostname wardyou.com --query validationToken -o tsv --only-show-errors)
  Write-Host "    crie o TXT '@' = $tok e rode este script de novo com -BindDomains para concluir."
}
Write-Host ""
Write-Host "Conferir: curl -sI https://wardyou.com/ ; curl -s https://app.wardyou.com/.well-known/assetlinks.json"
