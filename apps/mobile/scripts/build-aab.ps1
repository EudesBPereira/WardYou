# Gera o AAB de LOJA (Google Play), assinado com a upload key.
#
#   powershell -File apps/mobile/scripts/build-aab.ps1
#   powershell -File apps/mobile/scripts/build-aab.ps1 -Prebuild        # regenera android/ antes
#   powershell -File apps/mobile/scripts/build-aab.ps1 -Abis "arm64-v8a" # so 64-bit (build mais rapido)
#
# ASCII PURO (PowerShell 5.1 le .ps1 como ANSI sem BOM; um travessao quebra o parser).
#
# NAO PUBLICA nada: so gera o arquivo. O upload na Play Console e manual (ou passo
# futuro de CI). Para APK de teste nos aparelhos continue usando ship.ps1.
#
# ABIs (decisao documentada em docs/launch/impl/D.md):
#   - A Play EXIGE 64-bit para apps com codigo nativo -> arm64-v8a sempre.
#   - armeabi-v7a (32-bit) e OPCIONAL, mas ainda ha muito aparelho barato 32-bit no
#     Brasil -> incluido por padrao. x86/x86_64 (emulador/Chromebook) ficam FORA: dobram
#     o tempo de compilacao do CMake (New Arch) e nao ha publico para eles aqui.
#   - Diferente do APK de teste (-PreactNativeArchitectures=arm64-v8a so), o AAB da loja
#     leva as ABIs acima: a Play entrega so a ABI do aparelho (o download nao engorda).
#
# versionCode: minutos UTC desde 2026-01-01 (mesma regra do app.config.ts). Sempre maior
# que o do upload anterior. Passado ao Gradle por -PwardyouVersionCode, entao NAO precisa
# de prebuild a cada upload.
param(
  [string]$Abis = "arm64-v8a,armeabi-v7a",
  [switch]$Prebuild,
  # Sem isto, o build RECUSA sair apontando para QA/localhost (a URL da API e gravada no bundle).
  [switch]$AllowNonProdApi,
  [string]$ProdApiUrl = "https://api.wardyou.com",
  [switch]$LimparCxx
)

$ErrorActionPreference = "Stop"
$repo   = (Resolve-Path "$PSScriptRoot\..\..\..").Path
# Recusa android/ preparado para a API LOCAL (build-local-api.ps1): ele libera
# HTTP em claro para localhost e nao pode chegar a testadores nem a loja.
if (Test-Path (Join-Path $repo "apps\mobile\android\app\src\main\res\xml\wardyou_local_api_network.xml")) {
  throw "android/ esta configurado para a API LOCAL (cleartext). Rode 'npx expo prebuild --platform android --no-install' SEM WARDYOU_LOCAL_API antes."
}
$mobile = Join-Path $repo "apps\mobile"
$droid  = Join-Path $mobile "android"
$signDir = Join-Path $mobile "android-signing"
$aab    = Join-Path $droid "app\build\outputs\bundle\release\app-release.aab"
$outDir = Join-Path $mobile "release-out"

if ($Abis -notmatch "arm64-v8a") { throw "A Play exige 64-bit: -Abis precisa incluir arm64-v8a." }

$jdk = (Get-ChildItem "C:\Program Files\Microsoft\jdk-17*" -Directory | Select-Object -First 1).FullName
$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = "C:\Android"
$env:ANDROID_SDK_ROOT = "C:\Android"
$env:PATH = "$jdk\bin;" + $env:PATH
# Mantidos por seguranca: se o SSL scanning do Norton for religado, o Gradle volta a
# falhar sem eles. Ver CLAUDE.md.
$tls = "-Djavax.net.ssl.trustStoreType=Windows-ROOT -Djdk.tls.client.protocols=TLSv1.2"
$env:JAVA_OPTS = $tls
$env:GRADLE_OPTS = $tls
$keytool = Join-Path $jdk "bin\keytool.exe"

# ---- 1. Upload key presente? (falha ANTES de gastar 15 minutos de build) ----
$props = Join-Path $signDir "keystore.properties"
$haveEnv = $env:WARDYOU_KEYSTORE_FILE -and $env:WARDYOU_KEY_ALIAS
if (-not (Test-Path $props) -and -not $haveEnv) {
  throw "Sem upload key. Rode 'powershell -File apps/mobile/scripts/create-upload-key.ps1' (ou defina WARDYOU_KEYSTORE_FILE/WARDYOU_KEYSTORE_PASSWORD/WARDYOU_KEY_ALIAS). O AAB nao e gerado com o debug keystore."
}
$kv = @{}
if (Test-Path $props) {
  Get-Content $props | ForEach-Object {
    if ($_ -match "^\s*([A-Za-z]+)\s*=\s*(.*)$") { $kv[$Matches[1]] = $Matches[2].Trim() }
  }
}
# Senha: env > properties > pergunta (quando criada com -NoSavePassword).
if (-not $env:WARDYOU_KEYSTORE_PASSWORD -and -not $kv.ContainsKey("storePassword")) {
  $sec = Read-Host "Senha da upload key" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { $env:WARDYOU_KEYSTORE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
$storeRaw = if ($env:WARDYOU_KEYSTORE_FILE) { $env:WARDYOU_KEYSTORE_FILE } else { $kv["storeFile"] }
$storeFile = if ([IO.Path]::IsPathRooted($storeRaw)) { $storeRaw } else { Join-Path $signDir $storeRaw }
if (-not (Test-Path $storeFile)) { throw "Keystore nao encontrado: $storeFile" }
$alias = if ($env:WARDYOU_KEY_ALIAS) { $env:WARDYOU_KEY_ALIAS } else { $kv["keyAlias"] }
$spass = if ($env:WARDYOU_KEYSTORE_PASSWORD) { $env:WARDYOU_KEYSTORE_PASSWORD } else { $kv["storePassword"] }

# ---- 1b. API de producao? EXPO_PUBLIC_API_BASE_URL e gravada no bundle JS no build ----
$apiUrl = $env:EXPO_PUBLIC_API_BASE_URL
if (-not $apiUrl -and (Test-Path (Join-Path $mobile ".env"))) {
  $m = Select-String -Path (Join-Path $mobile ".env") -Pattern '^\s*EXPO_PUBLIC_API_BASE_URL\s*=\s*(.+?)\s*$' | Select-Object -First 1
  if ($m) { $apiUrl = $m.Matches[0].Groups[1].Value }
}
Write-Host "==> API embutida no app: $apiUrl"
if ($apiUrl -ne $ProdApiUrl -and -not $AllowNonProdApi) {
  throw "EXPO_PUBLIC_API_BASE_URL e '$apiUrl', nao '$ProdApiUrl'. Um AAB de loja nao pode apontar para QA/localhost. Ajuste apps/mobile/.env (ou use -AllowNonProdApi para um teste interno deliberado)."
}

# ---- 2. versionCode (mesma regra do app.config.ts) ----
$epoch = New-Object DateTime 2026, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
$versionCode = [int][math]::Floor(((Get-Date).ToUniversalTime() - $epoch).TotalMinutes)
$env:WARDYOU_VERSION_CODE = "$versionCode"
$env:WARDYOU_REQUIRE_RELEASE_KEY = "1"
Write-Host "==> versionCode deste build: $versionCode"

# ---- 3. android/ gerado com o plugin? ----
$gradleFile = Join-Path $droid "app\build.gradle"
$hasPlugin = (Test-Path $gradleFile) -and (Select-String -Path $gradleFile -Pattern "wardyou-release-signing:helpers" -Quiet)
if ($Prebuild -or -not $hasPlugin) {
  if (-not $Prebuild) {
    Write-Host "==> android/ ainda nao tem o plugin de assinatura; rodando prebuild (uma vez)."
  } else {
    Write-Host "==> expo prebuild (a pedido)"
  }
  Push-Location $mobile
  $ErrorActionPreference = "Continue"
  & npx expo prebuild --platform android --no-install | Select-Object -Last 5
  $ErrorActionPreference = "Stop"
  Pop-Location
  if (Test-Path (Join-Path $droid "app\.cxx")) { Remove-Item -Recurse -Force (Join-Path $droid "app\.cxx") }
  $hasPlugin = Select-String -Path $gradleFile -Pattern "wardyou-release-signing:helpers" -Quiet
  if (-not $hasPlugin) { throw "Prebuild nao aplicou plugins/withReleaseSigning.js - verifique app.config.ts." }
}

# ---- 4. Gradle ----
# Patch local do expo-task-manager (entrega do JS das tarefas em 2o plano): ver
# apps/mobile/patches/expo-task-manager/README.md. Idempotente; falha se a versao instalada mudou.
& node (Join-Path $mobile "scripts\patch-expo-task-manager.js")
if ($LASTEXITCODE -ne 0) { throw "patch do expo-task-manager nao aplicado (ver mensagem acima)" }
Write-Host "==> bundleRelease (ABIs: $Abis)"
$antes = if (Test-Path $aab) { (Get-Item $aab).LastWriteTimeUtc } else { [datetime]::MinValue }
if ($LimparCxx -and (Test-Path (Join-Path $droid "app\.cxx"))) { Remove-Item -Recurse -Force (Join-Path $droid "app\.cxx") }
$log = Join-Path $env:TEMP "wardyou-bundleRelease.log"
Push-Location $droid
# Sem `2>&1`: no PS 5.1 cada linha de stderr vira ErrorRecord e o script aborta num AVISO.
$ErrorActionPreference = "Continue"
& .\gradlew.bat :app:bundleRelease "-PreactNativeArchitectures=$Abis" "-PwardyouVersionCode=$versionCode" --no-daemon --max-workers=2 `
  "-Djavax.net.ssl.trustStoreType=Windows-ROOT" "-Djdk.tls.client.protocols=TLSv1.2" |
  Tee-Object -FilePath $log | Select-String "BUILD SUCCESSFUL|BUILD FAILED|error:|WardYou:|WARNING" | Select-Object -Last 8
$ErrorActionPreference = "Stop"
Pop-Location

# ---- 5. Frescor: existir no disco nao e o mesmo que ter sido gerado AGORA ----
if (-not (Test-Path $aab)) { throw "AAB nao foi gerado. Log completo: $log" }
$depois = (Get-Item $aab).LastWriteTimeUtc
if ($depois -le $antes) {
  throw "O build FALHOU: o AAB em disco e o anterior ($depois UTC), nao foi regerado agora. Veja $log. NADA foi copiado."
}

# ---- 6. Assinatura: precisa ser a upload key, JAMAIS o debug keystore ----
function Get-Fp([string[]]$lines, [string]$label) {
  $l = $lines | Where-Object { $_ -match "^\s*$label" } | Select-Object -First 1
  if ($l) { return ($l -replace "^\s*$label\s*:?\s*", "").Trim() } else { return $null }
}
$env:WARDYOU_TMP_STOREPASS = $spass
try {
  $upl = & $keytool -list -v -keystore $storeFile -alias $alias "-storepass:env" WARDYOU_TMP_STOREPASS
} finally { Remove-Item Env:\WARDYOU_TMP_STOREPASS -ErrorAction SilentlyContinue }
$uplSha256 = Get-Fp $upl "SHA256"
$uplSha1   = Get-Fp $upl "SHA1"
$dbg = & $keytool -list -v -keystore (Join-Path $droid "app\debug.keystore") -alias androiddebugkey -storepass android
$dbgSha256 = Get-Fp $dbg "SHA256"
$sig = & $keytool -printcert -jarfile $aab
$sigSha256 = Get-Fp $sig "SHA256"
if (-not $sigSha256) { throw "O AAB nao esta assinado (keytool -printcert nao achou certificado)." }
if ($sigSha256 -eq $dbgSha256) { throw "O AAB foi assinado com o DEBUG KEYSTORE. A Play recusa. NAO use este arquivo." }
if ($sigSha256 -ne $uplSha256) { throw "O AAB foi assinado por uma chave diferente da upload key ($sigSha256 != $uplSha256)." }
Write-Host "    assinatura OK (upload key). SHA-256: $sigSha256"

# ---- 7. ABIs dentro do AAB (64-bit e obrigatorio) ----
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($aab)
try {
  $abis = $zip.Entries | Where-Object { $_.FullName -like "base/lib/*/*.so" } |
    ForEach-Object { ($_.FullName -split "/")[2] } | Sort-Object -Unique
} finally { $zip.Dispose() }
if ($abis -notcontains "arm64-v8a") { throw "AAB sem arm64-v8a (ABIs: $($abis -join ', ')). A Play recusa." }
Write-Host "    ABIs no AAB: $($abis -join ', ')"

# ---- 8. Copia versionada ----
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$ver = if ($env:WARDYOU_VERSION_NAME) { $env:WARDYOU_VERSION_NAME } else { "1.0.0" }
$dest = Join-Path $outDir ("wardyou-{0}-{1}.aab" -f $ver, $versionCode)
Copy-Item $aab $dest -Force
Write-Host ""
Write-Host ("AAB pronto: {0} ({1} MB)" -f $dest, [math]::Round((Get-Item $dest).Length / 1MB, 2))
Write-Host "versionName $ver / versionCode $versionCode"
Write-Host "Upload key SHA-1  : $uplSha1"
Write-Host "Upload key SHA-256: $uplSha256"
Write-Host "Proximo: Play Console -> Teste interno -> Criar versao -> enviar este .aab."
