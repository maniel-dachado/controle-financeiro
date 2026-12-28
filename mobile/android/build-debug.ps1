param(
    [string]$Jdk = $env:JAVA_HOME,
    [string]$BuildTools = "$env:ANDROID_HOME\build-tools\35.0.0",
    [string]$Platform = "$env:ANDROID_HOME\platforms\android-35"
)
$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = $Jdk
$env:Path = "$Jdk\bin;$env:Path"
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$main = "$PSScriptRoot\app\src\main"
$out = "$PSScriptRoot\build"
$stage = Join-Path $out ([guid]::NewGuid().ToString('N'))
$jar = "$Platform\android.jar"
$apk = "$out\Controle-Financeiro-debug.apk"
$store = "$env:USERPROFILE\.android\controle-financeiro-debug.jks"

function Invoke-AndroidTool {
    param([string]$Tool)
    & $Tool @args
    if ($LASTEXITCODE -ne 0) { throw "Falha em $Tool ($LASTEXITCODE)" }
}

New-Item -ItemType Directory -Path "$stage\assets","$stage\classes","$stage\gen" -Force | Out-Null
foreach ($relative in Get-Content "$PSScriptRoot\assets.txt") {
    if (!$relative) { continue }
    $target = Join-Path "$stage\assets" $relative
    New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $root $relative) -Destination $target
}
Get-ChildItem "$root\src" -Recurse -File -Include '*.js','*.css' | ForEach-Object {
    $target = Join-Path "$stage\assets" $_.FullName.Substring($root.Length + 1)
    New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $target
}
# O Gradle normalmente injeta o pacote e as versões no manifesto.
[xml]$manifest = Get-Content "$main\AndroidManifest.xml" -Encoding UTF8 -Raw
$manifest.manifest.SetAttribute('package','br.app.saldomensal')
$manifest.Save("$stage\AndroidManifest.xml")
Invoke-AndroidTool "$BuildTools\aapt2.exe" compile --dir "$main\res" -o "$stage\res.zip"
Invoke-AndroidTool "$BuildTools\aapt2.exe" link -o "$stage\base.apk" -I $jar --manifest "$stage\AndroidManifest.xml" --java "$stage\gen" --min-sdk-version 26 --target-sdk-version 35 --version-code 1 --version-name 1.0 --debug-mode "$stage\res.zip"
$sources = (Get-ChildItem "$main\java","$stage\gen" -Filter '*.java' -File -Recurse).FullName
Invoke-AndroidTool "$Jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar;$BuildTools\core-lambda-stubs.jar" -d "$stage\classes" @sources
Invoke-AndroidTool "$Jdk\bin\jar.exe" cf "$stage\classes.jar" -C "$stage\classes" .
Invoke-AndroidTool "$Jdk\bin\java.exe" -cp "$BuildTools\lib\d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $jar --output $stage "$stage\classes.jar"
# jar normaliza os caminhos dos assets para barras mesmo no Windows.
Invoke-AndroidTool "$Jdk\bin\jar.exe" uf "$stage\base.apk" -C $stage classes.dex -C $stage assets
Invoke-AndroidTool "$BuildTools\zipalign.exe" -f 4 "$stage\base.apk" "$stage\aligned.apk"
if (!(Test-Path -LiteralPath $store)) {
    New-Item -ItemType Directory -Path (Split-Path $store) -Force | Out-Null
    Invoke-AndroidTool "$Jdk\bin\keytool.exe" -genkeypair -keystore $store -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug,O=Controle Financeiro,C=BR'
}
Invoke-AndroidTool "$Jdk\bin\java.exe" -jar "$BuildTools\lib\apksigner.jar" sign --ks $store --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out $apk "$stage\aligned.apk"
Invoke-AndroidTool "$BuildTools\zipalign.exe" -c 4 $apk
Invoke-AndroidTool "$Jdk\bin\java.exe" -jar "$BuildTools\lib\apksigner.jar" verify --verbose $apk
Get-Item -LiteralPath $apk | Select-Object FullName,Length
