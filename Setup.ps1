$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$runtime = Join-Path $PSScriptRoot '.runtime'
$download = Join-Path $runtime 'downloads'
$pythonHome = Join-Path $runtime 'python'
$env:TEMP = Join-Path $runtime 'temp'
$env:TMP = $env:TEMP
$env:PIP_CACHE_DIR = Join-Path $runtime 'pip-cache'
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $runtime 'browsers'
New-Item -ItemType Directory -Force -Path $download, $pythonHome, $env:TEMP, 'static/vendor/three' | Out-Null
$python = Join-Path $pythonHome 'python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    $zip = Join-Path $download 'python-3.12.10-embed-amd64.zip'
    Invoke-WebRequest -UseBasicParsing 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath $pythonHome -Force
}
$paths = Join-Path $pythonHome 'python312._pth'
@('python312.zip', '.', '..\..', 'Lib\site-packages', 'import site') | Set-Content -LiteralPath $paths -Encoding Ascii
if (-not (Test-Path -LiteralPath (Join-Path $pythonHome 'Lib/site-packages/pip'))) {
    $bootstrap = Join-Path $download 'get-pip.py'
    Invoke-WebRequest -UseBasicParsing 'https://bootstrap.pypa.io/get-pip.py' -OutFile $bootstrap
    & $python $bootstrap --no-warn-script-location
    if ($LASTEXITCODE -ne 0) { throw 'Could not install pip.' }
}
& $python -m pip install --no-warn-script-location -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Could not install Python dependencies.' }
if (-not (Test-Path -LiteralPath 'static/vendor/three/examples/jsm/exporters/GLTFExporter.js')) {
    $three = Join-Path $download 'three-0.180.0.tgz'
    Invoke-WebRequest -UseBasicParsing 'https://registry.npmjs.org/three/-/three-0.180.0.tgz' -OutFile $three
    $vendor = Join-Path $PSScriptRoot 'static/vendor/three'
    & tar.exe -xzf $three -C $vendor --strip-components=1 package/build package/examples/jsm/controls package/examples/jsm/exporters/GLTFExporter.js package/examples/jsm/utils package/LICENSE
    if ($LASTEXITCODE -ne 0) { throw 'Could not unpack Three.js.' }
}
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
Write-Host 'ArchAI 3D setup complete. Open Start ArchAI 3D.cmd to launch.'
