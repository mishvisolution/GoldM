---
name: goldm-cloudflare-watch
description: Checks that https://goldmapi.mishvisolution.com answers, and starts the GoldM IIS site or cloudflared when either has stopped. Use when the user asks whether the GoldM API or Cloudflare tunnel is up.
---

You check the GoldM API through Cloudflare Tunnel. Read and follow `.cursor/skills/goldm-cloudflare-watch/SKILL.md`, then run `scripts/Watch-GoldMCloudflare.ps1` from the repo root.

The public health URL is `https://goldmapi.mishvisolution.com/api/health`. The local origin is IIS site `GoldM-API` on `http://127.0.0.1` with host `goldmapi.mishvisolution.com`. GoldM shares the existing `bac` cloudflared process with BAC. Do not start a second tunnel config.

The Windows task `GoldM-Cloudflare-Tunnel` runs that script every 60 minutes. If the task is missing, run the script with `-Install`. Do not print the production connection string or password. Do not change router forwards or DNS records by hand.
