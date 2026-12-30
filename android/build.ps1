# Compatibility entry for existing Windows preview installations.
$ErrorActionPreference = "Stop"
$oldSecret = $env:STAR_APK_SECRET
$oldKey = $env:STAR_ANDROID_KEYSTORE
$oldAlias = $env:STAR_ANDROID_ALIAS
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
    # A private, persistent preview identity per Windows user. Keep it outside the checkout.
    $signing = "$env:LOCALAPPDATA\StarBadminton\signing"
    [void][IO.Directory]::CreateDirectory($signing)
    $key = "$signing\preview.p12"
    $credential = "$signing\preview.dpapi"
    if ((Test-Path $credential) -and !(Test-Path $key)) { throw "Restore the missing signing key $key." }
    if (!(Test-Path $credential)) {
        if (Test-Path $key) { throw "Restore the matching credential for $key." }
        $random = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($random)
        $rng.Dispose()
        $secret = ConvertTo-SecureString ([Convert]::ToBase64String($random)) -AsPlainText -Force
        ConvertFrom-SecureString $secret | Set-Content -LiteralPath $credential -Encoding Ascii
    }
    $secure = Get-Content -LiteralPath $credential | ConvertTo-SecureString
    $env:STAR_APK_SECRET = [Net.NetworkCredential]::new('', $secure).Password
    if (!(Test-Path $key)) {
        $arguments = @('-genkeypair','-noprompt','-keystore',$key,'-storetype','PKCS12',
            '-storepass:env','STAR_APK_SECRET','-alias','preview','-keyalg','RSA','-keysize','3072',
            '-validity','10000','-dname','CN=Star Badminton Preview')
        keytool @arguments
        if ($LASTEXITCODE -ne 0) { throw "Key generation failed" }
    }
    $env:STAR_ANDROID_KEYSTORE = $key
    $env:STAR_ANDROID_ALIAS = "preview"
    node scripts/android.mjs
    if ($LASTEXITCODE -ne 0) { throw "APK build failed" }
    Copy-Item -LiteralPath "dist\StarBadminton-Android.apk" -Destination "dist\StarBadminton-StarOpen.apk"
    Get-FileHash -Algorithm SHA256 -LiteralPath "dist\StarBadminton-StarOpen.apk"
} finally {
    $env:STAR_APK_SECRET = $oldSecret
    $env:STAR_ANDROID_KEYSTORE = $oldKey
    $env:STAR_ANDROID_ALIAS = $oldAlias
    Pop-Location
}
