param([ValidateSet('private','public')][string]$Kind,[string]$BundleRoot,[string]$Version='2.0.0-alpha.2')
$ErrorActionPreference='Stop'
$repo=Resolve-Path "$PSScriptRoot/../.."
$stage=Join-Path $BundleRoot $Kind
if(Test-Path -LiteralPath $stage){throw 'Choose a new staging path'}
$cache=$env:VSTAGE
if(!$cache -or !(Test-Path -LiteralPath "$cache/staged/qrcode.cjs")){throw 'No verified build dependencies'}
$private=$Kind -eq 'private'
$web=Join-Path $stage 'web'
node "$PSScriptRoot/bundle-2.mjs" $Kind $web
if($LASTEXITCODE){throw 'Web build failed'}
Copy-Item "$cache/staged/qrcode.cjs" $stage
foreach($name in 'host.mjs','preload.cjs','stream.mjs','dsh.mjs'){
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stage
}
Copy-Item -LiteralPath "$PSScriptRoot/windows-2.mjs" -Destination "$stage/windows.mjs"
$label='Magua Local 2'
$scope='local2'
if($private){
 $label='Magua Link 2'
 $scope='link2'
 foreach($f in 'windows.sealed','android.sealed','MaguaDraft.exe','win-x64','node_modules'){
  Copy-Item -LiteralPath (Join-Path "$cache/staged" $f) -Destination $stage -Recurse
 }
 Copy-Item -LiteralPath "$PSScriptRoot/private-link.mjs" -Destination $stage
}else{
 Set-Content -LiteralPath "$stage/public-test.txt" -Value "Public test" -Encoding ascii
 if($env:MAGUA_ACCOUNT_API){Set-Content -LiteralPath "$stage/account-test.txt" -Value "Isolated account storage" -Encoding ascii}
 if(Get-ChildItem -LiteralPath $stage -Recurse -File -Filter '*.sealed'){throw 'public stage contains connection files'}
}
$pkg=@{name="magua-$scope";version=$Version;main='windows.mjs';type='module';productName=$label;author='Magua';description='Magua local writing and role chat'}
if($private){$pkg.dependencies=@{ssh2='1.17.0'}}
$pkg |ConvertTo-Json |Set-Content -Encoding utf8NoBOM "$stage/package.json"
$electron="$cache/build/targets/win-x64/electron"
if(!(Test-Path -LiteralPath "$electron/electron.exe")){throw 'No preview runtime'}
$builder=@{
 appId="com.maguanovel.$scope"
 productName=$label
 artifactName="Magua-$Version-Windows-x64-$Kind.exe"
 electronVersion='44.11.5'
 electronDist=$electron
 asar=$false
 npmRebuild=$false
 files=@('**/*','!android.sealed','!**/test/**/*','!**/tests/**/*')
 directories=@{output="$BundleRoot/$Kind-win"}
 win=@{target='nsis';icon="$repo/apps/desktop/resources/icon-windows.png";signAndEditExecutable=$false}
 nsis=@{oneClick=$true;perMachine=$false;runAfterFinish=$true;deleteAppDataOnUninstall=$false}
}
$builder|ConvertTo-Json -Depth 6|Set-Content "$BundleRoot/$Kind.json" -Encoding utf8NoBOM
