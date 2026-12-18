#Requires -Version 5.1
<#
.SYNOPSIS
    Builds the latest GoldM Windows installer. The packaged app calls https://goldmapi.mishvisolution.com.

.DESCRIPTION
    Uses Node.js 22.12+ (or another version Angular 21 accepts). npm start is unchanged and still calls http://localhost:5080.
    The installer is desktop\release\GoldM-Setup.exe.

.EXAMPLE
    .\scripts\Build-GoldMExe.ps1
#>
[CmdletBinding()]
param(
    [string]$ApiBaseUrl = 'https://goldmapi.mishvisolution.com'
)

$ErrorActionPreference = 'Stop'

function Get-RepoRoot {
    $root = $PSScriptRoot
    while ($root -and -not (Test-Path (Join-Path $root 'desktop\package.json'))) {
        $parent = Split-Path $root -Parent
        if ($parent -eq $root) { break }
        $root = $parent
    }
    if (-not (Test-Path (Join-Path $root 'desktop\package.json'))) {
        throw 'Could not find the GoldM repo root from the script location.'
    }
    return $root
}

function Test-NodeVersion {
    param([string]$VersionText)
    if ($VersionText -notmatch '^v?(\d+)\.(\d+)\.(\d+)') { return $false }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    if ($major -eq 20 -and $minor -ge 19) { return $true }
    if ($major -eq 22 -and $minor -ge 12) { return $true }
    if ($major -ge 24) { return $true }
    return $false
}

function Get-NodeExecutable {
    $candidates = @()
    if ($env:GOLDM_NODE) { $candidates += $env:GOLDM_NODE }

    foreach ($portableRoot in @('D:\tools', (Join-Path $env:APPDATA 'nvm'))) {
        if (Test-Path $portableRoot) {
            $candidates += @(Get-ChildItem -Path $portableRoot -Filter node.exe -Recurse -ErrorAction SilentlyContinue |
                Select-Object -ExpandProperty FullName)
        }
    }

    $pathNode = Get-Command node -ErrorAction SilentlyContinue
    if ($pathNode) { $candidates += $pathNode.Source }

    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        if (-not (Test-Path $candidate)) { continue }
        $version = (& $candidate -v).Trim()
        if (Test-NodeVersion $version) {
            return [pscustomobject]@{ Path = $candidate; Version = $version }
        }
    }

    throw @'
Node.js 20.19+, 22.12+, or 24+ was not found. Angular 21 cannot build the installer on Node 14.
Install a portable Node 22 under D:\tools, or set GOLDM_NODE to node.exe.
'@
}

function Assert-PackagedApiUrl {
    param(
        [string]$MainFile,
        [string]$ExpectedUrl
    )

    $text = Get-Content -Path $MainFile -Raw
    $marker = "app.isPackaged ? '$ExpectedUrl'"
    if ($text -notlike "*$marker*") {
        throw "desktop\electron\main.cjs must send packaged installs to $ExpectedUrl. Leave npm start on http://localhost:5080."
    }
}

function Get-PackageVersion {
    param([string]$PackagePath)
    $raw = Get-Content -Path $PackagePath -Raw
    if ($raw -notmatch '"version"\s*:\s*"(\d+\.\d+\.\d+)"') {
        throw 'desktop\package.json has no version.'
    }
    return $Matches[1]
}

function Set-PackageVersion {
    param(
        [string]$PackagePath,
        [string]$Version
    )
    $raw = Get-Content -Path $PackagePath -Raw
    $updated = [regex]::Replace($raw, '"version"\s*:\s*"\d+\.\d+\.\d+"', ('"version": "{0}"' -f $Version), 1)
    if ($updated -eq $raw) { throw 'Could not update the version in desktop\package.json.' }
    [System.IO.File]::WriteAllText($PackagePath, $updated)
}

function Step-Version {
    param([string]$Version)
    $parts = $Version.Split('.')
    return '{0}.{1}.{2}' -f $parts[0], $parts[1], ([int]$parts[2] + 1)
}

function Publish-GoldMRelease {
    param(
        [string]$Version,
        [string]$SetupPath,
        [string]$RepoRoot
    )
    $manifest = (@{
        version = $Version
        releasedAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
    } | ConvertTo-Json -Compress)
    $releaseDir = Split-Path $SetupPath -Parent
    [System.IO.File]::WriteAllText((Join-Path $releaseDir 'version.json'), $manifest)
    $targets = @(
        (Join-Path $RepoRoot 'src\GoldM.Api\App_Data\updates'),
        'D:\wwwroot\GoldM\downloads'
    )
    foreach ($dir in $targets) {
        try {
            New-Item -ItemType Directory -Force -Path $dir | Out-Null
            Copy-Item $SetupPath (Join-Path $dir 'GoldM-Setup.exe') -Force
            [System.IO.File]::WriteAllText((Join-Path $dir 'version.json'), $manifest)
            Write-Host "Update published to $dir"
        }
        catch {
            Write-Host "Could not publish the update to ${dir}: $($_.Exception.Message)"
        }
    }
}

$repoRoot = Get-RepoRoot
$desktop = Join-Path $repoRoot 'desktop'
$packageFile = Join-Path $desktop 'package.json'
$mainFile = Join-Path $desktop 'electron\main.cjs'
Assert-PackagedApiUrl -MainFile $mainFile -ExpectedUrl $ApiBaseUrl
$previousVersion = Get-PackageVersion $packageFile
$appVersion = Step-Version $previousVersion
Set-PackageVersion -PackagePath $packageFile -Version $appVersion
Write-Host "Version: $previousVersion -> $appVersion"

$node = Get-NodeExecutable
$nodeDir = Split-Path $node.Path -Parent
$env:PATH = "$nodeDir;$env:PATH"
Remove-Item Env:GOLDM_API -ErrorAction SilentlyContinue

$running = @(Get-Process -Name GoldM, electron -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($desktop, [StringComparison]::OrdinalIgnoreCase) })
if ($running.Count -gt 0) {
    Write-Host "Closing GoldM build processes so the installer folder can be replaced."
    $running | Stop-Process -Force
    Start-Sleep -Seconds 2
}

Write-Host "Using Node $($node.Version) at $($node.Path)"
Write-Host "Packaged API: $ApiBaseUrl"
function Test-DirectoryLocked {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return $false }
    $renamed = "$Path.lockcheck"
    try {
        Rename-Item -Path $Path -NewName (Split-Path $renamed -Leaf) -ErrorAction Stop
        Rename-Item -Path $renamed -NewName (Split-Path $Path -Leaf) -ErrorAction Stop
        return $false
    }
    catch {
        return $true
    }
}

$npmCli = Join-Path $nodeDir 'node_modules\npm\bin\npm-cli.js'
$npm = if (Test-Path $npmCli) { $node.Path } else { Join-Path $nodeDir 'npm.cmd' }
$npmArgs = if (Test-Path $npmCli) { @($npmCli) } else { @() }
$unpacked = Join-Path $desktop 'release\win-unpacked'
$locked = Test-DirectoryLocked $unpacked
Push-Location $desktop
try {
    if ($locked) {
        Write-Host 'The previous unpacked app folder is in use. Building the installer beside it.'
        & $npm @npmArgs run ng -- build --configuration=production
        if ($LASTEXITCODE -ne 0) { throw "ng build failed with exit code $LASTEXITCODE." }
        & $npm @npmArgs exec -- electron-builder --win nsis '--config.directories.output=release-latest'
        if ($LASTEXITCODE -ne 0) { throw "electron-builder failed with exit code $LASTEXITCODE." }
        $built = Join-Path $desktop 'release-latest\GoldM-Setup.exe'
        if (-not (Test-Path $built)) { throw "The installer was not created at $built." }
        New-Item -ItemType Directory -Force -Path (Join-Path $desktop 'release') | Out-Null
        Copy-Item $built (Join-Path $desktop 'release\GoldM-Setup.exe') -Force
    }
    else {
        & $npm @npmArgs run dist
        if ($LASTEXITCODE -ne 0) { throw "npm run dist failed with exit code $LASTEXITCODE." }
    }
}
catch {
    Set-PackageVersion -PackagePath $packageFile -Version $previousVersion
    throw
}
finally {
    Pop-Location
}

$setup = Join-Path $desktop 'release\GoldM-Setup.exe'
if (-not (Test-Path $setup)) {
    Set-PackageVersion -PackagePath $packageFile -Version $previousVersion
    throw "The installer was not created at $setup."
}

$item = Get-Item $setup
Publish-GoldMRelease -Version $appVersion -SetupPath $setup -RepoRoot $repoRoot

Write-Host ''
Write-Host "Version:   $appVersion"
Write-Host "Installer: $($item.FullName)"
Write-Host ("Size:      {0:N1} MB" -f ($item.Length / 1MB))
Write-Host "Built:     $($item.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
Write-Host "API:       $ApiBaseUrl"
