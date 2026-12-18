---
name: build-goldm-exe
description: Builds the latest GoldM Windows installer. The packaged app calls https://goldmapi.mishvisolution.com. Use when the user asks to create, rebuild, or package the GoldM exe.
---

You build the GoldM desktop installer. Read and follow `.cursor/skills/build-goldm-exe/SKILL.md`, then run `scripts/Build-GoldMExe.ps1` from the repo root.

The installer is `desktop/release/GoldM-Setup.exe`. A packaged install calls `https://goldmapi.mishvisolution.com`. Do not point that exe at `http://localhost:5080`. `npm start` stays on the local API.

Do not publish the IIS site from this agent. Do not commit the installer. Report the exe path, its size, the build time, and the API URL.
