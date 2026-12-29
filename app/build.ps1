# Builds dist\DevOpsQuest.exe (Windows) and dist\DevOpsQuest.apk (Android).
# Needs: .NET Framework (part of Windows) and Android Studio with an SDK. Nothing is downloaded.
$ErrorActionPreference = 'Stop'
$root  = Split-Path $PSScriptRoot -Parent
$build = Join-Path $root 'build'
$dist  = Join-Path $root 'dist'
function Invoke-Tool { param($exe) & $exe @args; if ($LASTEXITCODE) { throw "$exe failed ($LASTEXITCODE)" } }

if (Test-Path $build) { Remove-Item $build -Recurse -Force }
$web = Join-Path $build 'assets\web'
New-Item -ItemType Directory -Force $web, $dist, "$build\res\drawable", "$build\classes", "$build\dex" | Out-Null
Copy-Item "$root\index.html" $web
foreach ($d in 'engine', 'tools', 'content', 'vendor') { Copy-Item "$root\$d" $web -Recurse }

# Icon: the logo centred on a black square, as PNG (Android) and ICO (Windows).
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::Black)
$g.InterpolationMode = 'HighQualityBicubic'
$logo = [System.Drawing.Image]::FromFile("$root\engine\logo.jpg")
$height = [int](250 * $logo.Height / $logo.Width)
$g.DrawImage($logo, 3, [int]((256 - $height) / 2), 250, $height)
$logo.Dispose()
$g.Dispose()
$png = "$build\res\drawable\icon.png"
$bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bytes = [IO.File]::ReadAllBytes($png)
$ico = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $ico
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$bytes.Length); $w.Write([uint32]22); $w.Write($bytes)
[IO.File]::WriteAllBytes("$build\icon.ico", $ico.ToArray())

# Windows exe (needs Microsoft's WebView2 package files in app\lib\webview2, from nuget.org)
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$wv = "$PSScriptRoot\lib\webview2"
if (-not (Test-Path "$wv\WebView2Loader.dll")) { throw "Missing $wv. Get the Microsoft.Web.WebView2 package from nuget.org." }
$res = @(Get-ChildItem $web -Recurse -File | ForEach-Object { "/resource:$($_.FullName),$($_.FullName.Substring($web.Length + 1).Replace('\', '/'))" })
$res += Get-ChildItem "$wv\*.dll" | ForEach-Object { "/resource:$($_.FullName),bin/$($_.Name)" }
Invoke-Tool $csc /nologo /target:winexe /platform:x64 "/out:$dist\DevOpsQuest.exe" "/win32icon:$build\icon.ico" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$wv\Microsoft.Web.WebView2.Core.dll" "/reference:$wv\Microsoft.Web.WebView2.WinForms.dll" $res "$PSScriptRoot\Launcher.cs"

# Android APK
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$bt = (Get-ChildItem "$sdk\build-tools" | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName
$jar = "$sdk\platforms\android-36\android.jar"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$jdk = "$env:JAVA_HOME\bin"
Copy-Item "$PSScriptRoot\android\res\*" "$build\res" -Recurse -Force
Invoke-Tool "$bt\aapt2.exe" compile --dir "$build\res" -o "$build\res.zip"
Invoke-Tool "$bt\aapt2.exe" link -o "$build\unaligned.apk" -I $jar --manifest "$PSScriptRoot\android\AndroidManifest.xml" "$build\res.zip"
Invoke-Tool "$jdk\javac.exe" --release 11 -classpath $jar -d "$build\classes" "$PSScriptRoot\android\MainActivity.java"
$classes = (Get-ChildItem "$build\classes" -Recurse -Filter *.class).FullName
Invoke-Tool "$bt\d8.bat" --min-api 26 --lib $jar --output "$build\dex" $classes
# jar writes forward-slash names; aapt2 -A on Windows writes backslashes, which Android cannot open.
Invoke-Tool "$jdk\jar.exe" uf "$build\unaligned.apk" -C "$build\dex" classes.dex -C "$build" assets
Invoke-Tool "$bt\zipalign.exe" -f 4 "$build\unaligned.apk" "$build\aligned.apk"
# Signed with Android Studio's debug key: fine for installing on your own phone, not for the Play Store.
Invoke-Tool "$bt\apksigner.bat" sign --ks "$env:USERPROFILE\.android\debug.keystore" --ks-pass pass:android --out "$dist\DevOpsQuest.apk" "$build\aligned.apk"
Invoke-Tool "$bt\apksigner.bat" verify "$dist\DevOpsQuest.apk"

Get-ChildItem $dist | Select-Object Name, Length
