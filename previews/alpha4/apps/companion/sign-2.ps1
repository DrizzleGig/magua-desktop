# Run from repo root in PowerShell 7. The signing identity stays in the operator's private directory.
param([switch]$PublicTest,[ValidateSet('2.0.0-alpha.3','2.0.0-alpha.4')][string]$Version='2.0.0-alpha.3')
$ErrorActionPreference='Stop'
$secure=$env:V2_PRIVATE
if(!$secure -or !$env:STAGE -or !$env:MAGUA_V2OUT -or !$env:VSTAGE){throw 'Missing alpha build folders'}
if((Get-FileHash "$env:VSTAGE/jsch.jar").Hash -ne 'E479997D1369CE0FB3BABE158140DA9A4E450B1865AE4E0B7A8562C7FDCAD48F'){throw 'Check jsch-2.27.3'}
if((Get-FileHash "$env:DEMO/zxing.jar").Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'){throw 'Check zxing'}
$work=Join-Path (Split-Path $env:STAGE) ('android-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$tools='D:\Android\Sdk\build-tools\36.0.0'
$jar='D:\Android\Sdk\platforms\android-36\android.jar'
foreach($dir in 'classes','dex','res/xml','res/drawable-nodpi'){[void][IO.Directory]::CreateDirectory((Join-Path $work $dir))}
Set-Content -Encoding Ascii "$work/res/xml/preview_network.xml" '<network-security-config><base-config cleartextTrafficPermitted="false"/></network-security-config>'
$manifest='apps/mobile/android/AndroidManifest.preview2.xml'
$source=@()
if($PublicTest){
 if(!(Test-Path "$env:STAGE/public-test.txt") -or (Get-ChildItem $env:STAGE -Recurse -Filter '*.sealed')){throw 'Expected isolated public stage'}
 $xml=(Get-Content $manifest -Raw).Replace('package="com.maguanovel.mobile.companion"','package="com.maguanovel.mobile.preview2"').Replace('".MainActivity"','"com.maguanovel.mobile.companion.MainActivity"').Replace('Magua 联动测试','Magua 公开测试')
 if($Version -eq '2.0.0-alpha.4'){
  if((Get-Content "$env:STAGE/package.json" -Raw | ConvertFrom-Json).version -ne $Version){throw 'Version mismatch'}
  $xml=$xml.Replace('android:versionCode="20003"','android:versionCode="20004"').Replace('2.0.0-alpha.3',$Version).Replace('Magua 公开测试','麻瓜')
 }
 $manifest="$work/AndroidManifest.xml"
 Set-Content -Encoding utf8 $manifest $xml
 Set-Content -Encoding Ascii "$work/PreviewConfig.java" 'package com.maguanovel.mobile.companion; final class PreviewConfig { static final String URL="magua:public"; }'
}else{
$source+= 'apps/mobile/android/AlphaLink.java'
Push-Location $work
try {
 jar xf "$env:VSTAGE/jsch.jar" META-INF/LICENSE.txt META-INF/LICENSE.jBCrypt.txt META-INF/LICENSE.JZlib.txt
 foreach($file in Get-ChildItem ./META-INF/LICENSE*.txt){Copy-Item $file.FullName "$env:STAGE/web/jsch-$($file.Name)"}
}finally{Pop-Location}
Set-Content -Encoding Ascii -LiteralPath "$work/PreviewConfig.java" -Value ('package com.maguanovel.mobile.companion; final class PreviewConfig { static final String URL="magua:alpha"; } final class AlphaEnvelope { static final String DATA="'+(Get-Content "$env:STAGE/android.sealed" -Raw)+'"; }')
}
Copy-Item apps/desktop/resources/icon-windows.png "$work/res/drawable-nodpi/magua.png"
& "$tools\aapt2.exe" compile --dir "$work/res" -o "$work/resources.zip"
if ($LASTEXITCODE){throw 'compile'}
& "$tools\aapt2.exe" link -o "$work/web.apk" -I $jar --manifest $manifest -A "$env:STAGE/web" "$work/resources.zip"
if ($LASTEXITCODE){throw 'link'}
javac -encoding UTF-8 --release 8 -classpath "$jar;$env:DEMO\zxing.jar;$env:VSTAGE/jsch.jar" -d "$work\classes" apps/mobile/android/MainActivity.java apps/mobile/android/Companion.java @source "$work\PreviewConfig.java"
if ($LASTEXITCODE){throw 'javac'}
jar cf "$work/code.jar" -C "$work/classes" .
& "$tools\d8.bat" --min-api 26 --lib $jar --output "$work\dex" "$work\code.jar" "$env:DEMO\zxing.jar"
if ($LASTEXITCODE){throw 'd8'}
jar uf "$work/web.apk" -C "$work/dex" classes.dex
& "$tools\zipalign.exe" -f 4 "$work/web.apk" "$work/unsigned.apk"
if ($LASTEXITCODE){throw 'align'}
& "$tools\zipalign.exe" -c 4 "$work/unsigned.apk"
if ($LASTEXITCODE){throw 'verify'}

$ks=Join-Path $secure 'magua-alpha.p12'
$dp=Join-Path $secure 'magua-alpha.dpapi'
$apk=Join-Path $env:MAGUA_V2OUT 'Magua-2.0.0-alpha.2-Android.apk'
if($PublicTest){$apk=Join-Path $env:MAGUA_V2OUT "Magua-$Version-Android-public.apk"}
if(Test-Path -LiteralPath $apk){throw "Choose a new output directory"}
if(!(Test-Path $ks) -or !(Test-Path $dp) -or !(Test-Path "$secure/signing-cert.sha256")){throw 'Restore the original signing pair before continuing'}
try {
  $env:MAGUA_SIGN=[Net.NetworkCredential]::new('',((Get-Content $dp -Raw).Trim()|ConvertTo-SecureString)).Password
 & "$tools\apksigner.bat" sign --ks $ks --ks-key-alias magua-alpha --ks-pass env:MAGUA_SIGN --key-pass env:MAGUA_SIGN --out "$work/signed.apk" "$work/unsigned.apk"
 if($LASTEXITCODE){throw 'Sign failed'}
}finally{ Remove-Item Env:MAGUA_SIGN -ErrorAction SilentlyContinue }
$v=& "$tools\apksigner.bat" verify --verbose --print-certs "$work/signed.apk"
if($LASTEXITCODE){throw 'Android signature'}
$digest=($v|Select-String 'certificate SHA-256 digest: ([0-9a-f]{64})$').Matches[0].Groups[1].Value
if((Test-Path "$secure/signing-cert.sha256") -and ((Get-Content "$secure/signing-cert.sha256" -Raw).Trim() -ne $digest)){throw 'Signing identity changed'}

$v|Select-Object -First 6
& "$tools\aapt.exe" dump badging "$work/signed.apk" | Select-Object -First 3
Copy-Item "$work/signed.apk" $apk
Write-Output $work
