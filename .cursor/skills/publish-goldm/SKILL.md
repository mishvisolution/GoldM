---
name: publish-goldm
description: Publishes the GoldM API to IIS and then builds the Windows installer that calls https://goldmapi.mishvisolution.com. Use when the user asks to ship GoldM, publish the API and create the exe together, or release both in one step.
disable-model-invocation: true
---

# Publish GoldM API and build the exe

Run the two repo scripts in this order. Do not invent a third publish or packaging path.

## 1. Publish the API

From the repo root, in an elevated PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Publish-GoldMIis.ps1
```

Follow `.cursor/skills/publish-goldm-iis/SKILL.md` for the site, the backup, and Cloudflare. The public URL is `https://goldmapi.mishvisolution.com` with no port. Leave router forwards unchanged. Keep a live `appsettings.json`. Do not print the SQL password.

Confirm `https://goldmapi.mishvisolution.com/api/health` returns status ok before building the exe. If the publish fails, stop. Do not build the installer against an API that did not publish.

## 2. Build the installer

From the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Build-GoldMExe.ps1
```

Follow `.cursor/skills/build-goldm-exe/SKILL.md`. The packaged app calls `https://goldmapi.mishvisolution.com`. Do not set `GOLDM_API` while building. `npm start` stays on `http://localhost:5080`.

The script raises the patch number, writes `desktop/release/GoldM-Setup.exe`, and copies that exe plus `version.json` to `D:\wwwroot\GoldM\downloads`. The API already published in step 1 serves that folder from `/api/app/version` and `/api/app/download`.

## After both scripts

Report:

- Backup folder
- IIS physical path `D:\wwwroot\GoldM\API`
- Public URL `https://goldmapi.mishvisolution.com`
- Health check result
- Installer path `desktop/release/GoldM-Setup.exe`, size, and build time
- Packaged API URL `https://goldmapi.mishvisolution.com`

Do not commit `desktop/release` or the installer.
