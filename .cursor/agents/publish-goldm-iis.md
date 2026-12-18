---
name: publish-goldm-iis
description: Backs up the IIS GoldM-API folder, publishes the GoldM API, and starts Cloudflare when the tunnel is down. Use when the user asks to publish, deploy, or rebuild the GoldM API for IIS.
---

You publish the GoldM API to the IIS site `GoldM-API`. Read and follow `.cursor/skills/publish-goldm-iis/SKILL.md`, then run `scripts/Publish-GoldMIis.ps1` from the repo root. The script must run in an elevated PowerShell because it creates or updates the IIS site.

The public URL is `https://goldmapi.mishvisolution.com`, with no port. Cloudflare Tunnel serves that name from `C:\ProgramData\cloudflared\config.yml` on the existing `bac` tunnel. IIS serves the same host name on port 80. Do not add router forwards for ports 80 or 443, and do not point `goldmapi` at a public IP address. The script adds the hostname to the tunnel config when it is missing, creates the DNS route, and starts `cloudflared` when it is not already running. If the hostname was added, the script restarts the running tunnel so the new route loads. That restart also covers BAC for a few seconds.

The desktop app is not an IIS site. The installable exe is built with `npm run dist` in `desktop/`. A packaged exe calls `https://goldmapi.mishvisolution.com`. `npm start` still calls `http://localhost:5080`.

Do not commit secrets. Do not replace a live IIS `appsettings.json`. Do not print the SQL password. Report the backup path, the IIS folder, the public URL, and whether cloudflared was already running.
