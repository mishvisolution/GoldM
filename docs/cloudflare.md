# Cloudflare for GoldM

The GoldM desktop installer calls the API through Cloudflare Tunnel. The browser and the exe never connect to the office router.

| App | Public URL | IIS site | Host header on this PC |
|---|---|---|---|
| API | https://goldmapi.mishvisolution.com | GoldM-API | `goldmapi.mishvisolution.com` |

The public URL uses port 443 at Cloudflare. Do not add a port to the hostname.

The desktop app is not hosted on IIS. `npm start` calls `http://localhost:5080`. The installed exe calls `https://goldmapi.mishvisolution.com`.

## DNS

The domain `mishvisolution.com` is registered at GoDaddy. DNS is hosted at Cloudflare. `goldmapi` is a proxied CNAME created by the tunnel. It is not an A record. Do not point the name at the office public IP. Do not add the record in GoDaddy.

Do not add router forwards for ports 80 or 443.

## Tunnel

GoldM uses the same connector as BAC. Do not create a second tunnel.

| Item | Value |
|---|---|
| Tunnel name | `bac` |
| Client | `C:\Program Files (x86)\cloudflared\cloudflared.exe` |
| Config | `C:\ProgramData\cloudflared\config.yml` |

The config sends `goldmapi.mishvisolution.com` to IIS on `http://127.0.0.1:80` and sets that host header. The IIS binding is `*:80:goldmapi.mishvisolution.com`.

Do not commit the credentials file or `cert.pem`.

## Keep the tunnel running

`scripts/Publish-GoldMIis.ps1` adds the hostname when it is missing and starts `cloudflared` when it is not already running. It does not change the router.

`scripts/Watch-GoldMCloudflare.ps1` checks `https://goldmapi.mishvisolution.com/api/health`. HTTP 530 or Cloudflare Error 1033 means the connector is down. The script starts the IIS site when the local origin is down, then starts `cloudflared` again. Log: `D:\wwwroot\GoldM\cloudflare-tunnel-watch.log`.

Register the hourly check once:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Watch-GoldMCloudflare.ps1 -Install
```

Task name: `GoldM-Cloudflare-Tunnel`. It runs every 60 minutes while the user is signed in. `-Install` also puts `GoldM-Cloudflare-Tunnel.lnk` in that user's Startup folder.

Installing cloudflared as a Windows service needs an Administrator prompt and keeps the tunnel up across restart:

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" service install
```

## Publish

From an elevated PowerShell at the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Publish-GoldMIis.ps1
```

The installer is separate:

```powershell
cd desktop
npm run dist
```
