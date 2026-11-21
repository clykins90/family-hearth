param([string]$AppDirectory='', [string]$OutputApk='')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot/android-tools.ps1"
$tools = Get-HearthAndroidTools
foreach ($tool in $tools.Values) {
    if (!(Test-Path -LiteralPath $tool -PathType Leaf)) { throw "Missing $tool. Install JDK 17, Android Platform 34, and Android Build-Tools 34.0.0." }
}
$app = "$PSScriptRoot/app"
if ($AppDirectory) { $app = (Resolve-Path -LiteralPath $AppDirectory).Path }
if (!$OutputApk) { $OutputApk = "$root/outputs/Family-Hearth.apk" }
$OutputApk = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputApk)
New-Item -ItemType Directory -Force "$app/classes", "$app/dex", (Split-Path $OutputApk -Parent) | Out-Null
function Check { if ($LASTEXITCODE -ne 0) { throw "Build step failed: $LASTEXITCODE" } }
$classpath = $tools.Platform + [IO.Path]::PathSeparator + "$app/lib/nanohttpd.jar"
& $tools.Javac -encoding UTF-8 -source 8 -target 8 -classpath $classpath -d "$app/classes" (Get-ChildItem "$app/src/family/hearth/*.java").FullName
Check
& $tools.Jar cf "$app/classes.jar" -C "$app/classes" .
Check
& $tools.Java -cp $tools.D8 com.android.tools.r8.D8 --lib $tools.Platform --min-api 26 --output "$app/dex" "$app/classes.jar" "$app/lib/nanohttpd.jar"
Check
& $tools.Aapt package -f -M "$app/AndroidManifest.xml" -I $tools.Platform -A "$app/assets" -F "$app/unsigned.apk"
Check
Push-Location "$app/dex"
try { & $tools.Aapt add "$app/unsigned.apk" classes.dex; Check } finally { Pop-Location }
& $tools.Zipalign -f 4 "$app/unsigned.apk" "$app/aligned.apk"
Check
. "$PSScriptRoot/signing.ps1"
Invoke-HearthSigning {
    & $tools.Java -jar $tools.ApkSigner sign --ks $env:HEARTH_SIGNING_KEY --ks-key-alias hearth --ks-pass env:HEARTH_SIGNING_PASSWORD --out $OutputApk "$app/aligned.apk"
    Check
}
& $tools.Java -jar $tools.ApkSigner verify $OutputApk
Check


