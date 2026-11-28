[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('setup', 'start', 'stop', 'reset', 'test')]
    [string]$Action,
    [switch]$OpenBrowser
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $projectRoot 'data'
$runFile = Join-Path $dataDir 'runner.json'
$stopFile = Join-Path $dataDir 'runner.stop'
$databasePath = Join-Path $dataDir 'banking.sqlite'
$stdoutFile = Join-Path $dataDir 'server.out.log'
$stderrFile = Join-Path $dataDir 'server.err.log'
$port = 4173
$url = "http://127.0.0.1:$port"
$projectLock = $null

function Find-Node {
    $candidates = foreach ($command in (Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue)) {
        try {
            $value = & $command.Source -p 'process.versions.node' 2>$null
            if ($LASTEXITCODE -eq 0) {
                [pscustomobject]@{ Path = $command.Source; Version = [version]$value }
            }
        } catch {
            continue
        }
    }
    foreach ($major in @(24, 22, 25)) {
        $match = $candidates | Where-Object { $_.Version.Major -eq $major -and $_.Version -ge [version]'22.13.0' } | Sort-Object Version -Descending | Select-Object -First 1
        if ($match) { return $match }
    }
    throw 'Install Node.js 24 LTS (or 22.13+) and make node.exe available on PATH.'
}

function Invoke-ProjectNpm {
    $npmCommand = Get-Command npm.cmd -ErrorAction Stop
    $npmCli = Join-Path (Split-Path $npmCommand.Source) 'node_modules/npm/bin/npm-cli.js'
    if (Test-Path -LiteralPath $npmCli -PathType Leaf) {
        & $node.Path $npmCli @args
    } else {
        & $npmCommand.Source @args
    }
    if ($LASTEXITCODE -ne 0) { throw "npm $($args -join ' ') exited with code $LASTEXITCODE." }
}

function Assert-PortFree {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
    $listener.ExclusiveAddressUse = $true
    try {
        $listener.Start()
    } catch [System.Net.Sockets.SocketException] {
        throw "Cannot reserve $url. Check for an existing server or a system restriction. No process was stopped."
    } finally {
        $listener.Stop()
    }
}

function Get-DemoProcess {
    param($Run)
    if (!$Run) { return }
    $process = Get-Process -Id $Run.pid -ErrorAction SilentlyContinue
    if ($process -and $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $Run.startedAt) {
        return $process
    }
}

function Get-RunState {
    if (Test-Path -LiteralPath $runFile -PathType Leaf) {
        return Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
    }
}

function Clear-RunState {
    foreach ($file in @($runFile, $stopFile)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file }
    }
}

function Invoke-DemoReset {
    Invoke-ProjectNpm run db:reset
}

Push-Location -LiteralPath $projectRoot
try {
    if ($Action -in @('start', 'stop', 'reset')) {
        New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
        $projectLock = [System.IO.File]::Open((Join-Path $dataDir 'runner.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    }

    if ($Action -ne 'stop') {
        $node = Find-Node
        $env:Path = (Split-Path $node.Path) + [System.IO.Path]::PathSeparator + $env:Path
        $env:npm_config_cache = Join-Path $projectRoot '.npm-cache'
        Write-Host "Node.js $($node.Version)"
        if ($Action -ne 'setup' -and !(Test-Path -LiteralPath 'node_modules/tsx' -PathType Container)) {
            throw 'Run SETUP.bat before this action.'
        }
    }

    switch ($Action) {
        'setup' {
            Invoke-ProjectNpm ci --no-audit --no-fund
            Invoke-ProjectNpm run build
            Write-Host 'Setup complete. Run START.bat to open the lab.'
        }
        'start' {
            $existing = Get-DemoProcess (Get-RunState)
            if ($existing) {
                Write-Host "The demo is already running at $url (PID $($existing.Id))."
            } else {
                Clear-RunState
                Assert-PortFree
                if (!(Test-Path -LiteralPath 'dist/index.html' -PathType Leaf)) { Invoke-ProjectNpm run build }
                $env:BANKLAB_PORT = [string]$port
                $env:BANKLAB_DB_PATH = $databasePath
                $env:BANKLAB_STOP_FILE = $stopFile
                $env:BANKLAB_RUN_ID = [guid]::NewGuid().ToString('N')
                $env:BANKLAB_HTTPS_KEY = $null
                $env:BANKLAB_HTTPS_CERT = $null
                $process = Start-Process -FilePath $node.Path -ArgumentList @('--import', 'tsx', 'server/index.ts') `
                    -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru `
                    -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile
                @{ pid = $process.Id; startedAt = $process.StartTime.ToUniversalTime().Ticks.ToString(); runId = $env:BANKLAB_RUN_ID } |
                    ConvertTo-Json -Compress | Set-Content -LiteralPath $runFile -Encoding Ascii
                $deadline = [DateTime]::UtcNow.AddSeconds(15)
                $ready = $false
                do {
                    if ($process.HasExited) { break }
                    try {
                        $health = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/health" -TimeoutSec 1
                        $ready = $health.StatusCode -eq 200
                    } catch {
                        Start-Sleep -Milliseconds 250
                    }
                } until ($ready -or [DateTime]::UtcNow -ge $deadline)
                if (!$ready) {
                    if (!$process.HasExited) { Set-Content -LiteralPath $stopFile -Value $env:BANKLAB_RUN_ID -Encoding Ascii }
                    throw "The demo did not start. Details: $stderrFile"
                }
                Write-Host "Demo running at $url (PID $($process.Id))."
            }
            if ($OpenBrowser) { Start-Process $url }
        }
        'stop' {
            $run = Get-RunState
            $process = Get-DemoProcess $run
            if ($process) {
                Set-Content -LiteralPath $stopFile -Value $run.runId -Encoding Ascii
                if (!$process.WaitForExit(7000)) { throw "The demo did not confirm shutdown. Details: $stderrFile" }
                Write-Host 'Demo stopped.'
            } else {
                Write-Host 'No demo process started by START.bat is running.'
            }
            Clear-RunState
        }
        'reset' {
            if (Get-DemoProcess (Get-RunState)) { throw 'Stop the demo first or reset from its Security Center.' }
            Assert-PortFree
            $confirmation = Read-Host 'This resets all demo accounts, transactions, sessions and logs. Enter RESET to continue'
            if ($confirmation -ceq 'RESET') { Invoke-DemoReset } else { Write-Host 'Reset cancelled.' }
        }
        'test' {
            Invoke-ProjectNpm run test
        }
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($projectLock) { $projectLock.Dispose() }
    Pop-Location
}
