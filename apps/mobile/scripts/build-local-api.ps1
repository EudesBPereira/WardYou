# APK de TESTE apontando para a API LOCAL (http://localhost:3000), para testar
# no aparelho quando o QA esta fora do ar.
#
#   powershell -File apps/mobile/scripts/build-local-api.ps1
#   powershell -File apps/mobile/scripts/build-local-api.ps1 -Instalar eb2b48c0,1166437c
#
# ASCII PURO (PowerShell 5.1 le .ps1 como ANSI sem BOM).
#
# Pre-requisitos: Postgres local + API rodando em :3000 (ver SUMMARY.md, "Stack
# local"). O aparelho alcanca a API pelo `adb reverse tcp:3000 tcp:3000`, que
# este script aplica em cada aparelho de -Instalar. O reverse cai quando o cabo
# sai ou o adb reinicia: refazer com `adb -s <serial> reverse tcp:3000 tcp:3000`.
#
# NAO DISTRIBUA ESTE APK. Ele fala HTTP em claro com localhost e nao funciona
# fora desta maquina. Push nao chega (API local sem credencial FCM).
#
# Ao terminar, o android/ fica com a liberacao de cleartext. ship.ps1 e
# build-aab.ps1 RECUSAM rodar assim; para voltar ao build normal:
#   npx expo prebuild --platform android --no-install   (sem WARDYOU_LOCAL_API)
param(
  [string[]]$Instalar = @(),
  [string]$ApiUrl = "http://localhost:3000"
)

$ErrorActionPreference = "Stop"
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$mobile = Join-Path $repo "apps\mobile"
$apk  = Join-Path $mobile "android\app\build\outputs\apk\release\app-release.apk"
$adb  = "C:\Android\platform-tools\adb.exe"

$jdk = (Get-ChildItem "C:\Program Files\Microsoft\jdk-17*" -Directory | Select-Object -First 1).FullName
$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = "C:\Android"
$env:ANDROID_SDK_ROOT = "C:\Android"
$env:PATH = "$jdk\bin;" + $env:PATH
$tls = "-Djavax.net.ssl.trustStoreType=Windows-ROOT -Djdk.tls.client.protocols=TLSv1.2"
$env:JAVA_OPTS = $tls
$env:GRADLE_OPTS = $tls

# Variaveis de processo vencem o .env (o carregador do Expo nao sobrescreve o
# que ja esta no ambiente). Valem para o prebuild E para o bundle do JS, que o
# Gradle gera dentro do assembleRelease.
$env:WARDYOU_LOCAL_API = "1"
$env:EXPO_PUBLIC_API_BASE_URL = $ApiUrl
$env:EXPO_PUBLIC_USE_MOCKS = "false"

Write-Host "==> 1/3 prebuild (cleartext so para localhost)"
Push-Location $mobile
$ErrorActionPreference = "Continue"
& npx expo prebuild --platform android --no-install | Select-Object -Last 3
$ErrorActionPreference = "Stop"
Pop-Location
if (-not (Test-Path (Join-Path $mobile "android\app\src\main\res\xml\wardyou_local_api_network.xml"))) {
  throw "O prebuild nao gerou o network_security_config local. Abortando."
}

Write-Host "==> 2/3 assembleRelease (arm64-v8a) -> API $ApiUrl"
$antes = if (Test-Path $apk) { (Get-Item $apk).LastWriteTimeUtc } else { [datetime]::MinValue }
Push-Location (Join-Path $mobile "android")
if (Test-Path "app\.cxx") { Remove-Item -Recurse -Force "app\.cxx" }
$ErrorActionPreference = "Continue"
& .\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2 `
  "-Djavax.net.ssl.trustStoreType=Windows-ROOT" "-Djdk.tls.client.protocols=TLSv1.2" |
  Select-String "BUILD SUCCESSFUL|BUILD FAILED|error:" | Select-Object -Last 5
$ErrorActionPreference = "Stop"
Pop-Location
if (-not (Test-Path $apk)) { throw "APK nao foi gerado." }
$depois = (Get-Item $apk).LastWriteTimeUtc
if ($depois -le $antes) { throw "O build FALHOU: o APK em disco e o anterior ($depois UTC)." }
Write-Host "    OK ($([math]::Round((Get-Item $apk).Length/1MB,2)) MB, gerado agora)"

if ($Instalar.Count -gt 0) {
  Write-Host "==> 3/3 Instalando"
  foreach ($s in $Instalar) {
    & $adb -s $s install -r $apk | Select-Object -Last 1
    & $adb -s $s reverse tcp:3000 tcp:3000 | Out-Null
    # Depois de CADA instalacao (CLAUDE.md): o overlay cai.
    & $adb -s $s shell appops set com.wardyou.app SYSTEM_ALERT_WINDOW allow
    $acc = & $adb -s $s shell settings get secure accessibility_enabled
    Write-Host "    $s instalado; reverse :3000 ativo; accessibility_enabled=$acc"
  }
} else {
  Write-Host "==> 3/3 (sem -Instalar) APK em $apk"
}
