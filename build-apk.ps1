$ErrorActionPreference = 'Stop'

$jdkDir = "$env:LOCALAPPDATA\Android\jdk-17"
$sdkDir = "$env:LOCALAPPDATA\Android\Sdk"

if (-not (Test-Path "$jdkDir\bin\java.exe")) {
    throw "JDK 17 not found at $jdkDir"
}
if (-not (Test-Path "$sdkDir\platforms\android-34")) {
    throw "Android SDK 34 not found at $sdkDir"
}

$env:JAVA_HOME = $jdkDir
$env:ANDROID_HOME = $sdkDir
$env:ANDROID_SDK_ROOT = $sdkDir
$env:PATH = "$jdkDir\bin;$sdkDir\platform-tools;$env:PATH"

$nodeExe = "C:\Program Files\nodejs\node.exe"
if (-not (Test-Path $nodeExe)) { $nodeExe = "node" }

Write-Host "=== 1. Building mobile web bundle (www/) ===" -ForegroundColor Cyan
& $nodeExe buildMobileWeb.js
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }

Write-Host "=== 2. Syncing Capacitor Android project ===" -ForegroundColor Cyan
& $nodeExe .\node_modules\@capacitor\cli\bin\capacitor sync android
if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }

# Ensure local.properties points to SDK
$escapedSdk = $sdkDir.Replace('\', '\\')
Set-Content -Path "android\local.properties" -Value "sdk.dir=$escapedSdk" -Encoding ASCII

Write-Host "=== 3. Building Debug APK via Gradle ===" -ForegroundColor Cyan
Push-Location android
try {
    & .\gradlew.bat assembleDebug --no-daemon
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed" }
} finally {
    Pop-Location
}

$apkSrc = "android\app\build\outputs\apk\debug\app-debug.apk"
$apkDst = "Evolve-Mobile.apk"
Copy-Item -Path $apkSrc -Destination $apkDst -Force

$sizeMB = [Math]::Round((Get-Item $apkDst).Length / 1MB, 2)
Write-Host "=== SUCCESS! Built $apkDst ($sizeMB MB) ===" -ForegroundColor Green
