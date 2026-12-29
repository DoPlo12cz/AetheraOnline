# AETHERA Web

A browser-based port of the original AETHERA. It keeps chat, mood reactions, learned facts, taught responses, memory/history, personality notes, weather, time, calculations, web searches, timers and opt-in habit logging.

## Deploy on Railway
1. Upload this folder to a GitHub repository.
2. Create a Railway project from that repository.
3. Railway detects Node. Start command: `npm start`.
4. Add a persistent volume mounted at `/data` and set `DATA_DIR=/data` so memory survives redeployments.
5. Optional: set `ANTHROPIC_API_KEY` to enable Claude chat. Without it, AETHERA still works in offline/learning mode.

## Local run
Requires Node 20+: `npm start`, then open `http://localhost:3000`.

## Browser-only limits
A normal website cannot index the whole computer, launch or close desktop apps, power off the device, install startup tasks, inspect activity outside the site, or run the original YouTube ad-skipping extension. File search works only on files the user explicitly selects. Timers work while the page is open.
