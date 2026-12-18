# Check the GoldM Cloudflare tunnel

Read and follow `.cursor/skills/goldm-cloudflare-watch/SKILL.md`.

Run `scripts/Watch-GoldMCloudflare.ps1` from the repo root. Report whether `https://goldmapi.mishvisolution.com/api/health` is working. If the local API or the tunnel is down, the script starts IIS site `GoldM-API` or `cloudflared`.

If the Windows task `GoldM-Cloudflare-Tunnel` is missing, run the script with `-Install` so the same check repeats every 60 minutes. Do not print the production database password.
