param([string]$AppDirectory='', [string]$OutputApk='')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$jdk = (Get-ChildItem "$PSScriptRoot\jdk" -Directory | Select-Object -First 1).FullName
$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;" + $env:Path
$build = "$PSScriptRoot\sdk\android-14"
$platform = "$PSScriptRoot\sdk\android-34\android.jar"
$app = "$PSScriptRoot\app"
if($AppDirectory){$app=(Resolve-Path $AppDirectory).Path}
if(!$OutputApk){$OutputApk="$root\outputs\Family-Hearth.apk"}
New-Item -ItemType Directory -Force "$app\classes" | Out-Null
function Check { if ($LASTEXITCODE -ne 0) { throw "Build step failed: $LASTEXITCODE" } }
& "$jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath "$platform;$app\lib\nanohttpd.jar" -d "$app\classes" (Get-ChildItem "$app\src\family\hearth\*.java").FullName
Check
& "$jdk\bin\jar.exe" cf "$app\classes.jar" -C "$app\classes" .
Check
New-Item -ItemType Directory -Force "$app\dex" | Out-Null
& "$build\d8.bat" --lib $platform --min-api 26 --output "$app\dex" "$app\classes.jar" "$app\lib\nanohttpd.jar"
Check
& "$build\aapt.exe" package -f -M "$app\AndroidManifest.xml" -I $platform -A "$app\assets" -F "$app\unsigned.apk"
Check
Push-Location "$app\dex"
try { & "$build\aapt.exe" add "$app\unsigned.apk" classes.dex; Check } finally { Pop-Location }
& "$build\zipalign.exe" -f 4 "$app\unsigned.apk" "$app\aligned.apk"
Check
. "$PSScriptRoot\signing.ps1"
Invoke-HearthSigning {
 & "$build\apksigner.bat" sign --ks $env:HEARTH_SIGNING_KEY --ks-pass env:HEARTH_SIGNING_PASSWORD --out $OutputApk "$app\aligned.apk"
 Check
}
& "$build\apksigner.bat" verify $OutputApk
Check


