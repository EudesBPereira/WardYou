# Gera a UPLOAD KEY do WardYou (a chave com que voce assina o AAB enviado a Play).
#
#   powershell -File apps/mobile/scripts/create-upload-key.ps1
#
# ASCII PURO (PowerShell 5.1 le .ps1 como ANSI sem BOM; um travessao quebra o parser).
#
# QUEM RODA: o FUNDADOR, uma vez, numa maquina de confianca. O script PEDE a senha
# no console (nao existe senha no script, no repo, nem em argumento de linha de
# comando visivel em `ps`). Nada e enviado a lugar nenhum.
#
# O QUE CRIA (tudo em apps/mobile/android-signing/, que e gitignored):
#   wardyou-upload.jks            keystore PKCS12 (RSA 2048, validade ~27 anos > 22/10/2033)
#   keystore.properties           storeFile/keyAlias (+ senhas, a nao ser com -NoSavePassword)
#   upload-certificate.pem        certificado PUBLICO (a Play pede se um dia for preciso trocar a upload key)
#   upload-fingerprints.txt       SHA-1 / SHA-256 da upload key (nao e segredo)
#
# DEPOIS DE RODAR, FACA BACKUP (ver docs/launch/impl/D.md secao "Backup da chave"):
#   1. wardyou-upload.jks + a senha  -> cofre de senhas (1Password/Bitwarden) COMO ANEXO
#   2. uma copia offline (pendrive criptografado) em outro lugar fisico
#   Com Play App Signing a upload key e SUBSTITUIVEL (suporte da Play, ~1-2 dias), mas
#   so se voce ainda controla a conta de desenvolvedor. A chave de ASSINATURA do app
#   fica com o Google; esta aqui so prova que o upload veio de voce.
param(
  [string]$Alias = "wardyou-upload",
  [string]$Dname = "CN=WardYou, OU=Mobile, O=WardYou, C=BR",
  [int]$ValidityDays = 10000,
  [switch]$NoSavePassword
)

$ErrorActionPreference = "Stop"
$mobile = (Resolve-Path "$PSScriptRoot\..").Path
$dir    = Join-Path $mobile "android-signing"
$jks    = Join-Path $dir "wardyou-upload.jks"
$props  = Join-Path $dir "keystore.properties"

$jdk = $env:JAVA_HOME
if (-not $jdk -or -not (Test-Path "$jdk\bin\keytool.exe")) {
  $jdk = (Get-ChildItem "C:\Program Files\Microsoft\jdk-17*" -Directory | Select-Object -First 1).FullName
}
$keytool = Join-Path $jdk "bin\keytool.exe"
if (-not (Test-Path $keytool)) { throw "keytool nao encontrado (JAVA_HOME=$env:JAVA_HOME)." }

New-Item -ItemType Directory -Force -Path $dir | Out-Null
if (Test-Path $jks) {
  throw "Ja existe $jks. NAO sobrescrevo uma upload key. Se quer mesmo recriar, mova o arquivo antes (e lembre: a Play so aceita a chave cadastrada)."
}

function ConvertTo-PlainText([System.Security.SecureString]$s) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

Write-Host "Criando a upload key do WardYou."
Write-Host "Escolha uma senha FORTE (12+ caracteres) e GUARDE no cofre de senhas agora."
Write-Host "Sem ela (e sem o .jks) voce precisa pedir a troca da upload key a Play."
$p1 = ConvertTo-PlainText (Read-Host "Senha do keystore" -AsSecureString)
$p2 = ConvertTo-PlainText (Read-Host "Repita a senha" -AsSecureString)
if ($p1 -ne $p2) { throw "As senhas nao conferem." }
if ($p1.Length -lt 12) { throw "Senha curta demais (minimo 12 caracteres)." }
if ($p1 -match "[`"'\r\n]") { throw "Evite aspas e quebras de linha na senha (quebram o keystore.properties)." }

# A senha viaja para o keytool por VARIAVEL DE AMBIENTE do processo (-storepass:env),
# nunca na linha de comando (que aparece em `ps`/Gerenciador de Tarefas).
$env:WARDYOU_TMP_STOREPASS = $p1
try {
  & $keytool -genkeypair -v -keystore $jks -storetype PKCS12 `
    -alias $Alias -keyalg RSA -keysize 2048 -validity $ValidityDays `
    -dname $Dname "-storepass:env" WARDYOU_TMP_STOREPASS "-keypass:env" WARDYOU_TMP_STOREPASS
  if (-not $? -or -not (Test-Path $jks)) { throw "keytool falhou; nada foi gravado." }

  # Certificado publico + impressoes digitais.
  $pem = Join-Path $dir "upload-certificate.pem"
  & $keytool -exportcert -rfc -keystore $jks -alias $Alias "-storepass:env" WARDYOU_TMP_STOREPASS -file $pem
  $fp = & $keytool -list -v -keystore $jks -alias $Alias "-storepass:env" WARDYOU_TMP_STOREPASS |
    Select-String -Pattern "SHA1:|SHA256:|Valid from"
  $fpText = ($fp | ForEach-Object { $_.Line.Trim() }) -join [Environment]::NewLine
  Set-Content -Path (Join-Path $dir "upload-fingerprints.txt") -Value $fpText -Encoding ASCII

  $lines = @("storeFile=wardyou-upload.jks", "keyAlias=$Alias")
  if (-not $NoSavePassword) {
    $lines += "storePassword=$p1"
    $lines += "keyPassword=$p1"
  }
  Set-Content -Path $props -Value $lines -Encoding ASCII
}
finally {
  Remove-Item Env:\WARDYOU_TMP_STOREPASS -ErrorAction SilentlyContinue
  $p1 = $null; $p2 = $null
}

# So o usuario atual le a pasta (remove heranca).
& icacls $dir /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" | Out-Null

Write-Host ""
Write-Host "Upload key criada em $dir"
Write-Host $fpText
if ($NoSavePassword) {
  Write-Host "Senha NAO gravada: build-aab.ps1 vai pedi-la a cada build (ou use WARDYOU_KEYSTORE_PASSWORD)."
} else {
  Write-Host "Senha gravada em keystore.properties (gitignored, ACL so do seu usuario)."
}
Write-Host ""
Write-Host "PROXIMOS PASSOS:"
Write-Host " 1. FACA BACKUP agora: wardyou-upload.jks + senha no cofre; copia offline."
Write-Host " 2. Play Console -> Criar app -> ativar Play App Signing (chave gerada pelo Google)."
Write-Host " 3. Gerar o AAB: powershell -File apps/mobile/scripts/build-aab.ps1"
Write-Host " 4. Depois do 1o upload, atualizar SHA-1/SHA-256 no Firebase, no assetlinks e na chave do Maps"
Write-Host "    (docs/launch/impl/D.md secao 'Fingerprints')."
