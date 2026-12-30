# Windows, JDK 17 and Android SDK. No Gradle daemon or external Maven dependencies.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk",
    "$([Environment]::GetFolderPath('ProgramFilesX86'))\Android\android-sdk") |
    Where-Object { $_ -and (Test-Path "$_\build-tools\36.0.0\aapt2.exe") -and (Test-Path "$_\platforms\android-36\android.jar") } |
    Select-Object -First 1
if (!$sdk) { throw "Install SDK platform 36 and build-tools 36.0.0, then set ANDROID_HOME." }
$tools = "$sdk\build-tools\36.0.0"
$platform = "$sdk\platforms\android-36\android.jar"
$work = "$root\dist\android"
$apk = "$root\dist\StarBadminton-StarOpen.apk"

function Invoke-BuildTool([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE." }
}

Push-Location $root
try {
    Invoke-BuildTool npm.cmd @('run','build')
    foreach ($folder in 'assets','classes','dex') {
        [void][IO.Directory]::CreateDirectory("$work\$folder")
    }
    Copy-Item -LiteralPath "$root\index.html" -Destination "$work\assets\index.html"
    Invoke-BuildTool "$tools\aapt2.exe" @('compile','--dir',"$PSScriptRoot\res",'-o',"$work\res.zip")
    Invoke-BuildTool "$tools\aapt2.exe" @('link','-o',"$work\base.apk",'-I',$platform,
        '--manifest',"$PSScriptRoot\AndroidManifest.xml",'-A',"$work\assets","$work\res.zip")
    Invoke-BuildTool javac @('-J-Duser.language=en','-encoding','UTF-8','-source','8','-target','8',
        '-bootclasspath',"$tools\core-lambda-stubs.jar;$platform",
        '-d',"$work\classes","$PSScriptRoot\src\GameActivity.java","$PSScriptRoot\src\LanServer.java")
    Invoke-BuildTool jar @('cf',"$work\classes.jar",'-C',"$work\classes",'.')
    Invoke-BuildTool java @('-cp',"$tools\lib\d8.jar",'com.android.tools.r8.D8','--release',
        '--min-api','26','--lib',$platform,'--output',"$work\dex","$work\classes.jar")
    Invoke-BuildTool jar @('uf',"$work\base.apk",'-C',"$work\dex",'classes.dex')
    Invoke-BuildTool "$tools\zipalign.exe" @('-f','4',"$work\base.apk","$work\aligned.apk")

    # A private, persistent preview identity per Windows user. Keep it outside the checkout.
    $signing = "$env:LOCALAPPDATA\StarBadminton\signing"
    [void][IO.Directory]::CreateDirectory($signing)
    $key = "$signing\preview.p12"
    $credential = "$signing\preview.dpapi"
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
        Invoke-BuildTool keytool @('-genkeypair','-noprompt','-keystore',$key,'-storetype','PKCS12',
            '-storepass:env','STAR_APK_SECRET','-alias','preview','-keyalg','RSA','-keysize','3072',
            '-validity','10000','-dname','CN=Star Badminton Preview')
    }
    Invoke-BuildTool java @('-jar',"$tools\lib\apksigner.jar",'sign','--ks',$key,'--ks-key-alias','preview',
        '--ks-pass','env:STAR_APK_SECRET','--v4-signing-enabled','false','--out',$apk,"$work\aligned.apk")
    Invoke-BuildTool "$tools\zipalign.exe" @('-c','4',$apk)
    Invoke-BuildTool java @('-jar',"$tools\lib\apksigner.jar",'verify','--verbose','--print-certs',$apk)
    Get-FileHash -Algorithm SHA256 -LiteralPath $apk | Format-List Path,Hash
} finally {
    $env:STAR_APK_SECRET = $null
    Pop-Location
}
