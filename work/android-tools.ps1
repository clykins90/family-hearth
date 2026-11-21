function Get-HearthJavaHome {
    $bundled = Get-ChildItem "$PSScriptRoot/jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($bundled) { return $bundled.FullName }
    if ($env:JAVA_HOME) { return $env:JAVA_HOME }
    if ($IsMacOS) {
        $javaHome = & /usr/libexec/java_home -v 17
        if ($LASTEXITCODE -eq 0 -and $javaHome) { return $javaHome }
    }
    throw 'Install JDK 17 and set JAVA_HOME.'
}

function Get-HearthAndroidTools {
    $build = "$PSScriptRoot/sdk/android-14"
    $platform = "$PSScriptRoot/sdk/android-34/android.jar"
    if (!(Test-Path -LiteralPath $platform)) {
        $sdk = $env:ANDROID_HOME
        if (!$sdk -and $IsMacOS) { $sdk = "$HOME/Library/Android/sdk" }
        $build = "$sdk/build-tools/34.0.0"
        $platform = "$sdk/platforms/android-34/android.jar"
    }
    $exe = if ($IsWindows -or $env:OS -eq 'Windows_NT') { '.exe' } else { '' }
    $javaHome = Get-HearthJavaHome
    return @{
        Java = "$javaHome/bin/java$exe"
        Javac = "$javaHome/bin/javac$exe"
        Jar = "$javaHome/bin/jar$exe"
        Aapt = "$build/aapt$exe"
        Zipalign = "$build/zipalign$exe"
        D8 = "$build/lib/d8.jar"
        ApkSigner = "$build/lib/apksigner.jar"
        Platform = $platform
    }
}
