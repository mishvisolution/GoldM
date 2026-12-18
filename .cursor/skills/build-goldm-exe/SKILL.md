---
name: build-goldm-exe
description: Builds the latest GoldM Windows installer so the packaged app calls https://goldmapi.mishvisolution.com. Use when the user asks to create, rebuild, or package the GoldM exe.
disable-model-invocation: true
---

# Build the GoldM installer

Run the repo script. Do not invent a second packaging command, and do not change the packaged API URL.

## API

| Launch | API |
|---|---|
| Installed exe | https://goldmapi.mishvisolution.com |
| `npm start` | http://localhost:5080 |

`desktop/electron/main.cjs` chooses the public URL when `app.isPackaged` is true. The script stops if that line is missing. Do not set `GOLDM_API` while building. A user can still set `GOLDM_API` later to point one launch at another server.

## Run

From the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Build-GoldMExe.ps1
```

The script:

1. Finds Node.js 20.19+, 22.12+, or 24+. The Windows `node` on PATH may be Node 14, which cannot build Angular 21. A portable Node 22 under `D:\tools` is preferred. `GOLDM_NODE` can point at `node.exe`.
2. Confirms the packaged app calls `https://goldmapi.mishvisolution.com`.
3. Closes a GoldM or Electron process started from `desktop\release` so the installer folder can be replaced.
4. Runs `npm run dist` in `desktop/`. That builds the Angular production app and the NSIS installer.

## Installer

`desktop/release/GoldM-Setup.exe`

Installing it creates a desktop shortcut named GoldM. Close an older GoldM window before installing the new setup.

## After the script

Report the installer path, file size, build time, and the API URL `https://goldmapi.mishvisolution.com`. Do not commit `desktop/release`.
