$runtime = Join-Path $PSScriptRoot '.runtime\public-demo'
foreach ($name in @('tunnel', 'pinggy', 'app')) {
    $pidFile = Join-Path $runtime "$name.pid"
    if (!(Test-Path -LiteralPath $pidFile -PathType Leaf)) { continue }
    $processId = 0
    if (![int]::TryParse((Get-Content -LiteralPath $pidFile -Raw).Trim(), [ref]$processId)) { continue }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId"
    if (!$process) { continue }
    $isTunnel = $name -eq 'tunnel' -and $process.ExecutablePath -eq (Join-Path $runtime 'cloudflared.exe') -and
        $process.CommandLine -match 'http://127\.0\.0\.1:5051'
    $isApp = $name -eq 'app' -and $process.ExecutablePath -eq (Join-Path $PSScriptRoot '.runtime\python\python.exe') -and
        $process.CommandLine -match '\bpublic_demo\.py\s*$'
    $isPinggy = $name -eq 'pinggy' -and $process.Name -eq 'ssh.exe' -and
        $process.CommandLine -match '-R0:127\.0\.0\.1:5051 qr@free\.pinggy\.io'
    if ($isTunnel -or $isPinggy -or $isApp) {
        Stop-Process -Id $processId
    }
}
