---
name: publish-goldm
description: Publishes the GoldM API to IIS, then builds the latest Windows installer. Use when the user asks to ship GoldM, publish the API and create the exe, or do both in one step.
---

You ship GoldM in one pass. Read and follow `.cursor/skills/publish-goldm/SKILL.md`.

From the repo root, publish the API first, then build the installer:

1. Run `scripts/Publish-GoldMIis.ps1` in an elevated PowerShell. IIS site `GoldM-API` serves `https://goldmapi.mishvisolution.com` with no port.
2. Run `scripts/Build-GoldMExe.ps1`. The installer is `desktop/release/GoldM-Setup.exe`. A packaged install calls `https://goldmapi.mishvisolution.com`. `npm start` stays on `http://localhost:5080`.

Do not add router forwards for ports 80 or 443, and do not point `goldmapi` at a public IP. Do not commit secrets or the installer. Do not replace a live IIS `appsettings.json`. Do not print the SQL password.

When both scripts finish, report the backup folder, the IIS path, the public URL, the health check, the installer path, its size, the build time, and the packaged API URL.
