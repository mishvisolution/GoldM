# Build the latest GoldM exe

Read and follow `.cursor/skills/build-goldm-exe/SKILL.md`.

Run `scripts/Build-GoldMExe.ps1` from the repo root. The packaged app must call `https://goldmapi.mishvisolution.com`. Leave `npm start` on `http://localhost:5080`.

When the script finishes, report the installer path `desktop/release/GoldM-Setup.exe`, its size, the build time, and the API URL. Do not commit the installer.
