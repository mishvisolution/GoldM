---
name: goldm-cloudflare-watch
description: Checks whether the GoldM API is reachable through Cloudflare Tunnel, and starts IIS or cloudflared when it has stopped. Use when the user asks to check or restart the GoldM public API.
disable-model-invocation: true
---

# GoldM Cloudflare watch

`https://goldmapi.mishvisolution.com` is the GoldM API. IIS site `GoldM-API` is the origin. Cloudflare Tunnel on this PC, the same `bac` connector used by BAC, publishes the name. There is no separate GoldM cloudflared process.

## Check and start

From the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Watch-GoldMCloudflare.ps1
```

The script does not print the SQL connection string or password.

It reports:

- **working** — `https://goldmapi.mishvisolution.com/api/health` returns the GoldM health payload.
- **local down** — the origin on this PC did not answer. The script starts app pool and site `GoldM-API`.
- **tunnel down** — the public URL returns HTTP 530 or Cloudflare Error 1033. The script starts `cloudflared` with `C:\ProgramData\cloudflared\config.yml`.
- **hostname missing** — the public URL fails without a tunnel error and the config has no `goldmapi.mishvisolution.com` ingress. The script adds that ingress and restarts `cloudflared`.

Do not insert a second tunnel, and do not change router forwards.

## Every 60 minutes

Register the Windows task once:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Watch-GoldMCloudflare.ps1 -Install
```

Task name: `GoldM-Cloudflare-Tunnel`. It runs the same script every 60 minutes. A Startup shortcut runs it at sign-in. Log: `D:\wwwroot\GoldM\cloudflare-tunnel-watch.log`.

Sign-out stops a user-launched `cloudflared` until the next sign-in. Installing `cloudflared` as a Windows service needs an Administrator prompt and keeps the tunnel up across restart. Do not run that unless the user asks. The service account must be able to read `C:\ProgramData\cloudflared\config.yml` and the credentials file.
