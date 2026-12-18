# Publish GoldM API to IIS

Read and follow `.cursor/skills/publish-goldm-iis/SKILL.md`.

Run `scripts/Publish-GoldMIis.ps1` from the repo root in an elevated PowerShell. Use IIS site `GoldM-API` (`goldmapi.mishvisolution.com`). Back up the site folder first. The public URL has no port. Leave router forwards unchanged. The script adds the Cloudflare hostname when it is missing and starts the tunnel when it is not already running.

When the script finishes, report the backup folder, the physical path, the public URL `https://goldmapi.mishvisolution.com`, and the health check result. Do not print the SQL password.
