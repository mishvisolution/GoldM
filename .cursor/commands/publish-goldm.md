# Publish GoldM API and build the exe

Read and follow `.cursor/skills/publish-goldm/SKILL.md`.

From the repo root, publish the API first, then build the installer.

1. Run `scripts/Publish-GoldMIis.ps1` in an elevated PowerShell. Use IIS site `GoldM-API` (`goldmapi.mishvisolution.com`). Back up the site folder first. The public URL has no port. Leave router forwards unchanged. Confirm `https://goldmapi.mishvisolution.com/api/health` returns status ok before the exe build.
2. Run `scripts/Build-GoldMExe.ps1`. The packaged app must call `https://goldmapi.mishvisolution.com`. Leave `npm start` on `http://localhost:5080`.

When both finish, report the backup folder, the IIS path, the public URL, the health check, and the installer path `desktop/release/GoldM-Setup.exe` with its size, build time, and API URL. Do not print the SQL password. Do not commit the installer.
