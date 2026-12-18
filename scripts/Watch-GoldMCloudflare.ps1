#Requires -Version 5.1
<#
.SYNOPSIS
    Checks the GoldM API through Cloudflare Tunnel and starts IIS or cloudflared when either is down.

.DESCRIPTION
    https://goldmapi.mishvisolution.com is served by the existing cloudflared tunnel on this PC.
    Error 1033 (HTTP 530) means the connector is not running.
    This script starts IIS site GoldM-API when the local origin is down, then starts cloudflared
    when the public health URL still does not answer through the tunnel.
    -Install registers the Windows task GoldM-Cloudflare-Tunnel to run every 60 minutes,
    and a Startup shortcut that runs the same check at sign-in.

.EXAMPLE
    .\scripts\Watch-GoldMCloudflare.ps1
    .\scripts\Watch-GoldMCloudflare.ps1 -Install
#>
[CmdletBinding()]
param(
    [string]$CloudflaredPath = 'C:\Program Files (x86)\cloudflared\cloudflared.exe',
    [string]$CloudflaredConfig = 'C:\ProgramData\cloudflared\config.yml',
    [string]$LogPath = 'D:\wwwroot\GoldM\cloudflare-tunnel-watch.log',
    [string]$ApiOrigin = 'https://goldmapi.mishvisolution.com/api/health',
    [string]$ApiHost = 'goldmapi.mishvisolution.com',
    [string]$ApiSiteName = 'GoldM-API',
    [string]$TunnelName = 'bac',
    [switch]$Install
)

$ErrorActionPreference = 'Stop'

function Write-TunnelLog {
    param([string]$Message)
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    Write-Host $line
    $dir = Split-Path $LogPath -Parent
    if ($dir -and -not (Test-Path $dir)) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    Add-Content -Path $LogPath -Value $line
}

function Get-WebProbe {
    param(
        [string]$Uri,
        [hashtable]$Headers
    )

    try {
        $params = @{
            Uri                = $Uri
            UseBasicParsing    = $true
            TimeoutSec         = 25
            MaximumRedirection = 5
            ErrorAction        = 'Stop'
        }
        if ($Headers) { $params.Headers = $Headers }
        $response = Invoke-WebRequest @params
        $body = [string]$response.Content
        $tunnelError = ($body -match 'Error 1033') -or ($body -match 'Cloudflare Tunnel error')
        $healthy = ($body -match '"status"\s*:\s*"ok"') -or ($response.StatusCode -eq 200 -and $body -match 'GoldM')
        return [pscustomobject]@{
            Reachable   = (-not $tunnelError) -and $healthy
            Status      = [int]$response.StatusCode
            TunnelError = [bool]$tunnelError
        }
    }
    catch {
        $status = 0
        $body = ''
        $response = $_.Exception.Response
        if ($response) {
            try { $status = [int]$response.StatusCode } catch { $status = 0 }
            try {
                $stream = $response.GetResponseStream()
                if ($stream) {
                    $reader = New-Object System.IO.StreamReader($stream)
                    $body = $reader.ReadToEnd()
                    $reader.Dispose()
                }
            }
            catch { }
        }

        $tunnelError = ($status -eq 530) -or ($body -match 'Error 1033') -or ($body -match 'Cloudflare Tunnel error')
        return [pscustomobject]@{
            Reachable   = $false
            Status      = $status
            TunnelError = [bool]$tunnelError
        }
    }
}

function Test-LocalOrigin {
    Get-WebProbe -Uri 'http://127.0.0.1/api/health' -Headers @{ Host = $ApiHost }
}

function Start-IisOrigin {
    $appcmd = Join-Path $env:windir 'system32\inetsrv\appcmd.exe'
    if (-not (Test-Path $appcmd)) {
        Write-TunnelLog 'IIS origin could not be started. appcmd.exe was not found.'
        return
    }

    & $appcmd start apppool $ApiSiteName 2>&1 | Out-Null
    & $appcmd start site $ApiSiteName 2>&1 | Out-Null
    Write-TunnelLog "Started IIS app pool and site $ApiSiteName."
}

function Ensure-TunnelIngress {
    if (-not (Test-Path $CloudflaredConfig)) { return $false }
    $text = Get-Content -Path $CloudflaredConfig -Raw
    if ($text -match [regex]::Escape("hostname: $ApiHost")) { return $false }

    $block = @"
  - hostname: $ApiHost
    service: http://127.0.0.1:80
    originRequest:
      httpHostHeader: $ApiHost

"@
    $marker = '  - service: http_status:404'
    $index = $text.LastIndexOf($marker)
    if ($index -lt 0) {
        Write-TunnelLog "Cloudflare config has no catch-all ingress. Add $ApiHost by hand."
        return $false
    }

    try {
        $backup = "$CloudflaredConfig.bak-goldm"
        Copy-Item -Path $CloudflaredConfig -Destination $backup -Force
        Set-Content -Path $CloudflaredConfig -Value $text.Insert($index, $block) -Encoding ascii -NoNewline
    }
    catch {
        Write-TunnelLog "Could not update the Cloudflare config. Run scripts/Publish-GoldMIis.ps1 from an elevated PowerShell."
        return $false
    }

    Write-TunnelLog "Added $ApiHost to the Cloudflare tunnel config."
    return $true
}

function Stop-Cloudflared {
    $running = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue)
    if ($running.Count -eq 0) { return }
    $running | Stop-Process -Force
    Start-Sleep -Seconds 2
    Write-TunnelLog ("Stopped cloudflared (PID {0})." -f ($running.Id -join ', '))
}

function Start-Cloudflared {
    if (-not (Test-Path $CloudflaredPath) -or -not (Test-Path $CloudflaredConfig)) {
        Write-TunnelLog "Cloudflare tunnel client or config was not found. $ApiOrigin stays down until cloudflared is running."
        return $false
    }

    Start-Process -FilePath $CloudflaredPath -ArgumentList @(
        'tunnel', '--config', $CloudflaredConfig, 'run', $TunnelName
    ) -WindowStyle Hidden | Out-Null
    Write-TunnelLog "Started Cloudflare tunnel '$TunnelName' from $CloudflaredConfig"
    return $true
}

function Install-TunnelTask {
    $scriptPath = $PSCommandPath
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`""
    $hourly = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 60) -RepetitionDuration (New-TimeSpan -Days 9999)
    Register-ScheduledTask -TaskName 'GoldM-Cloudflare-Tunnel' -Action $action -Trigger $hourly -RunLevel Limited -Force | Out-Null
    Write-TunnelLog 'Registered Windows task GoldM-Cloudflare-Tunnel to run every 60 minutes.'

    $startup = [Environment]::GetFolderPath('Startup')
    $shortcutPath = Join-Path $startup 'GoldM-Cloudflare-Tunnel.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = 'powershell.exe'
    $shortcut.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$scriptPath`""
    $shortcut.WorkingDirectory = Split-Path $scriptPath -Parent
    $shortcut.WindowStyle = 7
    $shortcut.Description = 'Check the GoldM Cloudflare Tunnel at sign-in.'
    $shortcut.Save()
    Write-TunnelLog "Registered sign-in check at $shortcutPath"
}

if ($Install) {
    Install-TunnelTask
    return
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\GoldM-Cloudflare-Tunnel')
if (-not $mutex.WaitOne(0)) {
    Write-TunnelLog 'Another GoldM tunnel check is already running.'
    return
}

try {
    $local = Test-LocalOrigin
    if (-not $local.Reachable) {
        Write-TunnelLog ("Local GoldM API is down (status {0})." -f $local.Status)
        Start-IisOrigin
        Start-Sleep -Seconds 5
        $local = Test-LocalOrigin
        if ($local.Reachable) {
            Write-TunnelLog 'Local GoldM API is responding.'
        }
        else {
            Write-TunnelLog ("Local GoldM API is still down (status {0}). Publish with scripts/Publish-GoldMIis.ps1 from an elevated prompt." -f $local.Status)
        }
    }

    $public = Get-WebProbe -Uri $ApiOrigin
    if ($public.Reachable) {
        $pids = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
        Write-TunnelLog ("Cloudflare tunnel is working for GoldM (status {0}, PID {1})." -f $public.Status, ($(if ($pids.Count) { $pids -join ', ' } else { 'none' })))
        return
    }

    $ingressChanged = $false
    if (-not $public.TunnelError) {
        $ingressChanged = Ensure-TunnelIngress
    }

    $running = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue)
    $needsStart = $public.TunnelError -or $ingressChanged -or ($running.Count -eq 0)
    if (-not $needsStart) {
        Write-TunnelLog ("cloudflared is already running, but GoldM health failed (status {0}). The shared tunnel was left running." -f $public.Status)
        exit 1
    }

    Write-TunnelLog ("Cloudflare tunnel is down for GoldM (status {0}, tunnelError {1})." -f $public.Status, $public.TunnelError)
    if ($running.Count -gt 0) {
        Stop-Cloudflared
    }

    $started = Start-Cloudflared
    if (-not $started) { exit 1 }

    $public = $null
    for ($try = 1; $try -le 6; $try++) {
        Start-Sleep -Seconds 5
        $public = Get-WebProbe -Uri $ApiOrigin
        if ($public.Reachable) { break }
    }

    if ($public.Reachable) {
        $pids = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
        Write-TunnelLog ("GoldM Cloudflare tunnel is working (status {0}, PID {1})." -f $public.Status, ($pids -join ', '))
        return
    }

    $stillThere = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue)
    if ($stillThere.Count -eq 0) {
        Write-TunnelLog "cloudflared exited after start. Run it in a window to see the error: cloudflared tunnel --config `"$CloudflaredConfig`" run $TunnelName"
    }
    else {
        Write-TunnelLog ("GoldM is still unreachable through Cloudflare (status {0}). Confirm the DNS CNAME and the IIS host binding." -f $public.Status)
    }
    exit 1
}
finally {
    $mutex.ReleaseMutex() | Out-Null
    $mutex.Dispose()
}
