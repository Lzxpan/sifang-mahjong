# 使用本機帳號保護的上傳金鑰建置簽署版。只在這個 PowerShell 程序提供簽署設定。
$ErrorActionPreference='Stop'
$keyDir=Join-Path $env:LOCALAPPDATA 'LzxpanGames\mahjong'
$oldJava=$env:JAVA_HOME
$oldStore=$env:GAME_STORE
$oldPass=$env:GAME_PASSWORD
Push-Location $PSScriptRoot
try {
    $studio=Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'
    if (Test-Path -LiteralPath "$studio\bin\java.exe") { $env:JAVA_HOME=$studio }
    $env:GAME_STORE=(Resolve-Path -LiteralPath "$keyDir\upload.p12").Path
    $protected=Get-Content -Raw -LiteralPath "$keyDir\password.dpapi" | ConvertTo-SecureString
    $env:GAME_PASSWORD=[Net.NetworkCredential]::new('', $protected).Password
    & .\gradlew.bat :app:assembleDebug :app:compileReleaseKotlin :app:assembleRelease :app:bundleRelease :app:lintRelease :app:testDebugUnitTest --console=plain
    if ($LASTEXITCODE) { throw 'Gradle 建置未通過，請檢查上方紀錄。' }
} finally {
    $env:GAME_PASSWORD=$oldPass
    $env:GAME_STORE=$oldStore
    $env:JAVA_HOME=$oldJava
    Pop-Location
}
