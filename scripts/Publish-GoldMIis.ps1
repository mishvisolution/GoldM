#Requires -Version 5.1
<#
.SYNOPSIS
    Backs up the IIS GoldM API site, publishes GoldM.Api, and keeps the Cloudflare tunnel up.

.DESCRIPTION
    IIS site GoldM-API serves https://goldmapi.mishvisolution.com on port 80 with that host name.
    Cloudflare Tunnel (the existing bac tunnel) publishes the name. Clients do not use a port.
    A live appsettings.json that is already on the server is left in place.
    The script creates the site and app pool when they are missing. That step needs an elevated prompt.

.EXAMPLE
    .\scripts\Publish-GoldMIis.ps1
#>
[CmdletBinding()]
param(
    [string]$ApiSiteName = 'GoldM-API',
    [string]$ApiBaseUrl = 'https://goldmapi.mishvisolution.com',
    [string]$PhysicalPath = 'D:\wwwroot\GoldM\API',
    [string]$BackupRoot = 'D:\wwwroot\GoldM\backups',
    [string]$CloudflaredPath = 'C:\Program Files (x86)\cloudflared\cloudflared.exe',
    [string]$CloudflaredConfig = 'C:\ProgramData\cloudflared\config.yml',
    [string]$TunnelName = 'bac'
)

$ErrorActionPreference = 'Stop'

function Get-RepoRoot {
    $root = $PSScriptRoot
    while ($root -and -not (Test-Path (Join-Path $root 'src\GoldM.Api\GoldM.Api.csproj'))) {
        $parent = Split-Path $root -Parent
        if ($parent -eq $root) { break }
        $root = $parent
    }
    if (-not (Test-Path (Join-Path $root 'src\GoldM.Api\GoldM.Api.csproj'))) {
        throw 'Could not find the GoldM repo root from the script location.'
    }
    return $root
}

function Get-AppCmd {
    $appcmd = Join-Path $env:windir 'system32\inetsrv\appcmd.exe'
    if (-not (Test-Path $appcmd)) {
        throw 'IIS was not found. Install IIS and the ASP.NET Core Hosting Bundle, then run this script from an elevated PowerShell.'
    }
    return $appcmd
}

function Get-IisSite {
    param([Parameter(Mandatory = $true)][string]$SiteName)

    $configPath = Join-Path $env:windir 'system32\inetsrv\config\applicationHost.config'
    if (-not (Test-Path $configPath)) {
        throw "IIS config was not found at $configPath."
    }

    [xml]$xml = Get-Content -Path $configPath -Raw
    $site = @($xml.configuration.'system.applicationHost'.sites.site) |
        Where-Object { $_.name -eq $SiteName } |
        Select-Object -First 1

    if (-not $site) {
        throw "IIS site '$SiteName' was not found."
    }

    $physicalPath = $site.application.virtualDirectory.physicalPath
    if ($physicalPath -is [System.Array]) {
        $physicalPath = @($site.application.virtualDirectory |
            Where-Object { $_.path -eq '/' } |
            Select-Object -First 1).physicalPath
    }

    $bindings = @($site.bindings.binding | ForEach-Object { $_.bindingInformation })
    [pscustomobject]@{
        Name         = $SiteName
        PhysicalPath = [string]$physicalPath
        Bindings     = $bindings
        AppPool      = [string]$site.application.applicationPool
    }
}

function Assert-SiteHost {
    param($Site, [string]$HostName)
    $match = $false
    foreach ($binding in $Site.Bindings) {
        if ($binding -like ('*:' + $HostName)) { $match = $true }
    }
    if (-not $match) {
        throw "IIS site '$($Site.Name)' has no binding for $HostName. Bindings: $($Site.Bindings -join ', ')"
    }
}

function Invoke-Robocopy {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination
    )

    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    & robocopy $Source $Destination /E /R:2 /W:2 /NFL /NDL /NJH /NJS /nc /ns /np | Out-Null
    if ($LASTEXITCODE -ge 8) {
        throw "robocopy failed with exit code $LASTEXITCODE ($Source -> $Destination)."
    }
}

function Test-IisSiteExists {
    param([string]$AppCmd, [string]$SiteName)
    & $AppCmd list site $SiteName 2>&1 | Out-Null
    return $LASTEXITCODE -eq 0
}

function Ensure-GoldMSite {
    param(
        [string]$AppCmd,
        [string]$SiteName,
        [string]$Path,
        [string]$HostName
    )

    New-Item -ItemType Directory -Force -Path $Path | Out-Null
    if (Test-IisSiteExists -AppCmd $AppCmd -SiteName $SiteName) {
        return
    }

    Write-Host "Creating IIS site $SiteName at $Path"
    & $AppCmd add apppool /name:$SiteName '/managedRuntimeVersion:' | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create app pool '$SiteName'. Run this script from an elevated PowerShell."
    }

    & $AppCmd add site /name:$SiteName "/bindings:http/*:80:${HostName}" /physicalPath:$Path | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create IIS site '$SiteName'. Run this script from an elevated PowerShell."
    }

    & $AppCmd set app "$SiteName/" /applicationPool:$SiteName | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Could not assign app pool '$SiteName'."
    }
}

function Assert-DotNetSdk10 {
    $sdks = & dotnet --list-sdks
    $match = @($sdks | Where-Object { $_ -match '^10\.' })
    if ($match.Count -eq 0) {
        throw @'
The .NET 10 SDK is not installed, so GoldM.Api cannot be published.
Install Microsoft.DotNet.SDK.10 and the IIS hosting bundle, then run this script again.
'@
    }
}

function Publish-Api {
    param(
        [Parameter(Mandatory = $true)][string]$RepoRoot,
        [Parameter(Mandatory = $true)][string]$Destination
    )

    $project = Join-Path $RepoRoot 'src\GoldM.Api\GoldM.Api.csproj'
    $staging = Join-Path $env:TEMP ("goldm-api-publish-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $staging | Out-Null

    Write-Host "Publishing API to $staging"
    & dotnet publish $project -c Release -o $staging
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet publish failed with exit code $LASTEXITCODE."
    }

    $liveSettings = Join-Path $Destination 'appsettings.json'
    if (Test-Path $liveSettings) {
        Write-Host 'Keeping the existing IIS appsettings.json.'
        Remove-Item (Join-Path $staging 'appsettings.json') -Force -ErrorAction SilentlyContinue
    }

    foreach ($extraName in @('appsettings.Production.json', 'appsettings.Development.json')) {
        $liveExtra = Join-Path $Destination $extraName
        if (Test-Path $liveExtra) {
            Remove-Item (Join-Path $staging $extraName) -Force -ErrorAction SilentlyContinue
            Write-Host "Keeping existing $extraName"
        }
    }

    $offlineFile = Join-Path $Destination 'app_offline.htm'
    Set-Content -Path $offlineFile -Value '<html><body>GoldM API is updating.</body></html>' -Encoding ASCII
    Write-Host 'API site set offline so locked files can be replaced.'
    Start-Sleep -Seconds 3
    try {
        Write-Host "Copying API publish output to $Destination"
        Invoke-Robocopy -Source $staging -Destination $Destination
        New-Item -ItemType Directory -Force -Path (Join-Path $Destination 'logs') | Out-Null
    }
    finally {
        Remove-Item $offlineFile -Force -ErrorAction SilentlyContinue
        Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Set-AppPoolNoManagedCode {
    param([string]$AppCmd, [string]$AppPoolName)
    if ([string]::IsNullOrWhiteSpace($AppPoolName)) { return }
    & $AppCmd set apppool $AppPoolName '/managedRuntimeVersion:' | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Could not set app pool '$AppPoolName' to No Managed Code."
    }
    else {
        Write-Host "App pool '$AppPoolName' set to No Managed Code."
    }
}

function Stop-IisSite {
    param([string]$AppCmd, [string]$SiteName)
    & $AppCmd stop site $SiteName | Out-Null
    return ($LASTEXITCODE -eq 0)
}

function Start-IisSite {
    param([string]$AppCmd, [string]$SiteName)
    & $AppCmd start site $SiteName | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Could not start IIS site '$SiteName'. Start it from IIS Manager."
    }
}

function Ensure-TunnelIngress {
    param([string]$ConfigPath, [string]$HostName)

    if (-not (Test-Path $ConfigPath)) {
        Write-Warning "Cloudflare config was not found at $ConfigPath. $ApiBaseUrl stays down until the tunnel config includes $HostName."
        return $false
    }

    $text = Get-Content -Path $ConfigPath -Raw
    if ($text -match [regex]::Escape("hostname: $HostName")) {
        Write-Host "Cloudflare ingress already includes $HostName."
        return $false
    }

    $block = @"
  - hostname: $HostName
    service: http://127.0.0.1:80
    originRequest:
      httpHostHeader: $HostName

"@
    $marker = '  - service: http_status:404'
    $index = $text.LastIndexOf($marker)
    if ($index -lt 0) {
        throw "Could not find the Cloudflare catch-all ingress in $ConfigPath."
    }

    $updated = $text.Insert($index, $block)
    $backup = "$ConfigPath.bak-goldm"
    Copy-Item -Path $ConfigPath -Destination $backup -Force
    Set-Content -Path $ConfigPath -Value $updated -Encoding ascii -NoNewline
    Write-Host "Added $HostName to $ConfigPath (backup $backup)."
    return $true
}

function Register-TunnelDns {
    param([string]$Exe, [string]$Name, [string]$HostName)
    if (-not (Test-Path $Exe)) {
        Write-Warning "cloudflared was not found at $Exe. Create the DNS route for $HostName in Cloudflare."
        return
    }

    Write-Host "Routing DNS $HostName through tunnel $Name"
    $proc = Start-Process -FilePath $Exe -ArgumentList @('tunnel', 'route', 'dns', '--overwrite-dns', $Name, $HostName) -PassThru -WindowStyle Hidden
    if (-not $proc.WaitForExit(45000)) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        Write-Warning "cloudflared did not finish the DNS route for $HostName within 45 seconds. Create that CNAME in Cloudflare if the public name does not answer."
        return
    }
    if ($proc.ExitCode -ne 0) {
        Write-Warning "cloudflared could not create the DNS route for $HostName (exit $($proc.ExitCode)). The public name stays down until that CNAME exists in Cloudflare."
    }
}

function Restart-Cloudflared {
    param(
        [string]$Exe,
        [string]$ConfigPath,
        [string]$Name,
        [bool]$IngressChanged
    )

    if (-not (Test-Path $Exe) -or -not (Test-Path $ConfigPath)) {
        Write-Warning "Cloudflare tunnel client or config was not found. $ApiBaseUrl stays down until cloudflared is running."
        return
    }

    $running = @(Get-Process -Name cloudflared -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0 -and -not $IngressChanged) {
        Write-Host "Cloudflare tunnel already running (PID $($running.Id -join ', '))."
        return
    }

    if ($running.Count -gt 0) {
        $running | Stop-Process -Force
        Start-Sleep -Seconds 2
        Write-Host "Restarted cloudflared so the new GoldM hostname is loaded."
    }

    Start-Process -FilePath $Exe -ArgumentList @('tunnel', '--config', $ConfigPath, 'run', $Name) -WindowStyle Hidden
    Write-Host "Started Cloudflare tunnel '$Name' from $ConfigPath"
}

$repoRoot = Get-RepoRoot
$apiHost = ([uri]$ApiBaseUrl).Host
$appcmd = Get-AppCmd
Ensure-GoldMSite -AppCmd $appcmd -SiteName $ApiSiteName -Path $PhysicalPath -HostName $apiHost

$apiSite = Get-IisSite -SiteName $ApiSiteName
Assert-SiteHost -Site $apiSite -HostName $apiHost
Write-Host "IIS $($apiSite.Name): $($apiSite.PhysicalPath)  [$($apiSite.Bindings -join ', ')]"

Assert-DotNetSdk10

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $BackupRoot $stamp
if (-not (Test-Path $apiSite.PhysicalPath)) {
    New-Item -ItemType Directory -Force -Path $apiSite.PhysicalPath | Out-Null
}
Write-Host "Backup $($apiSite.PhysicalPath) -> $(Join-Path $backupDir 'API')"
Invoke-Robocopy -Source $apiSite.PhysicalPath -Destination (Join-Path $backupDir 'API')

$apiStopped = Stop-IisSite -AppCmd $appcmd -SiteName $apiSite.Name
try {
    Publish-Api -RepoRoot $repoRoot -Destination $apiSite.PhysicalPath
}
finally {
    if ($apiStopped) { Start-IisSite -AppCmd $appcmd -SiteName $apiSite.Name }
}

Set-AppPoolNoManagedCode -AppCmd $appcmd -AppPoolName $apiSite.AppPool
if (-not $apiStopped) { Start-IisSite -AppCmd $appcmd -SiteName $apiSite.Name }

$ingressChanged = Ensure-TunnelIngress -ConfigPath $CloudflaredConfig -HostName $apiHost
Register-TunnelDns -Exe $CloudflaredPath -Name $TunnelName -HostName $apiHost
Restart-Cloudflared -Exe $CloudflaredPath -ConfigPath $CloudflaredConfig -Name $TunnelName -IngressChanged $ingressChanged

Write-Host ''
Write-Host "Backup: $backupDir"
Write-Host "API:    $($apiSite.PhysicalPath)"
Write-Host "URL:    $ApiBaseUrl"
Write-Host 'Health: /api/health'
