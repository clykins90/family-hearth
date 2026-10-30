$ErrorActionPreference='Stop'
$jdk=(Get-ChildItem "$PSScriptRoot\jdk" -Directory | Select-Object -First 1).FullName
$env:JAVA_HOME=$jdk
$env:Path="$jdk\bin;"+$env:Path
$build="$PSScriptRoot\sdk\android-14"
$platform="$PSScriptRoot\sdk\android-34\android.jar"
$app="$PSScriptRoot\guardian"
New-Item -ItemType Directory -Force "$app\classes","$app\dex" | Out-Null
function Check {if($LASTEXITCODE -ne 0){throw 'Guardian build failed'}}
& "$jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath $platform -d "$app\classes" (Get-ChildItem "$app\src\family\hearth\guardian\*.java").FullName
Check
& "$jdk\bin\jar.exe" cf "$app\classes.jar" -C "$app\classes" .
Check
& "$build\d8.bat" --lib $platform --min-api 26 --output "$app\dex" "$app\classes.jar"
Check
& "$build\aapt.exe" package -f -M "$app\AndroidManifest.xml" -I $platform -F "$app\unsigned.apk"
Check
Push-Location "$app\dex"
try { & "$build\aapt.exe" add "$app\unsigned.apk" classes.dex;Check }finally{Pop-Location}
& "$build\zipalign.exe" -f 4 "$app\unsigned.apk" "$app\aligned.apk"
Check
. "$PSScriptRoot\signing.ps1"
Invoke-HearthSigning { & "$build\apksigner.bat" sign --ks $env:HEARTH_SIGNING_KEY --ks-pass env:HEARTH_SIGNING_PASSWORD --out "$PSScriptRoot\..\outputs\Hearth-Recovery.apk" "$app\aligned.apk"; Check }
& "$build\apksigner.bat" verify "$PSScriptRoot\..\outputs\Hearth-Recovery.apk"
Check
