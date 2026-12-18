---
name: publish-goldm-iis
description: Backs up IIS GoldM-API, then publishes the .NET API and keeps the Cloudflare tunnel route in place. Use when the user asks to publish, deploy, rebuild, or ship the GoldM API to IIS.
disable-model-invocation: true
---

# Publish GoldM API to IIS

Run the repo script from an elevated PowerShell. Do not invent a second publish path, and do not commit connection strings or JWT keys.

## Site

| Site | IIS binding | Public URL |
|---|---|---|
| GoldM-API | port 80, host `goldmapi.mishvisolution.com` | https://goldmapi.mishvisolution.com |

The desktop app is an installable exe, not an IIS site. A packaged exe calls `https://goldmapi.mishvisolution.com`. Local `npm start` keeps `http://localhost:5080`.

Clients open the public URL with no port. Cloudflare Tunnel (`C:\ProgramData\cloudflared\config.yml`) forwards `goldmapi.mishvisolution.com` to IIS on this PC through the existing tunnel named `bac`. Do not add router forwards for ports 80 or 443, and do not point `goldmapi` at a public IP. The script starts `cloudflared` only when it is not already running. It restarts `cloudflared` only when it had to add the GoldM hostname. It does not change the router.

## Run

From the repo root, in an elevated PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Publish-GoldMIis.ps1
```

The script:

1. Creates IIS site `GoldM-API` and its app pool at `D:\wwwroot\GoldM\API` when they are missing. The binding is `*:80:goldmapi.mishvisolution.com`.
2. Copies that folder to `D:\wwwroot\GoldM\backups\<timestamp>\API`.
3. Publishes `src/GoldM.Api/GoldM.Api.csproj` in Release and copies it onto the site.
4. Keeps a live `appsettings.json` and `appsettings.Production.json` when they are already on the server.
5. Sets the app pool to No Managed Code and starts the site.
6. Adds `goldmapi.mishvisolution.com` to the Cloudflare ingress when it is missing, then runs `cloudflared tunnel route dns`.
7. Starts the `bac` tunnel when `cloudflared` is not already running.

## If tools are missing

- .NET 10 SDK: `Microsoft.DotNet.SDK.10`
- IIS hosting bundle for .NET 10 (installing it restarts IIS)
- `cloudflared` at `C:\Program Files (x86)\cloudflared\cloudflared.exe`

Install the missing tool, then run the script again. Do not publish a self-contained workaround unless the hosting bundle cannot be installed.

## Desktop installer

The API publish does not build the exe. From `desktop/`:

```powershell
npm run dist
```

The installer is `desktop/release/GoldM-Setup.exe`.

## After the script

Report the backup folder, the IIS physical path, and the public URL. Confirm `https://goldmapi.mishvisolution.com/api/health` returns status ok. Do not read or print the SQL password.
