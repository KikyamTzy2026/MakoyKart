# MakoyX Kart

Browser kart racer — procedural art, **online rooms up to 10 players**, deployable to Vercel.

## Features

- **10 racers** on the grid
- **Online multiplayer rooms** — each player on their own device + keyboard
- **Local 1P / 2P** keyboard split (WASD vs Arrows)
- No art assets — everything generated in code

## Online multiplayer (rooms)

1. Player A opens the game → **Create Room** → gets a 4-letter code (e.g. `K7MQ`)
2. Players B–J open the same URL → **Join Room** → enter the code
3. Each uses **their own keyboard** (or touch on phone)
4. Host presses **Start race** when everyone is in

Up to **10 players**. Empty seats are AI.

Signaling uses the free PeerJS cloud (WebRTC). No extra game server for you to host.  
Frontend is static → **Vercel-ready**.

> Note: WebRTC depends on network/NAT. Same Wi‑Fi is most reliable. Some mobile networks block P2P.

### Controls (online)

Same as solo on each device:

| Action | Keys |
|--------|------|
| Steer | A / D or ← / → |
| Accel / Brake | W / S or ↑ / ↓ |
| Drift | Shift |
| Item | Space / E |

## Local offline

| Mode | How |
|------|-----|
| 1P | Title → Enter → pick racer → Start |
| 2P same PC | Select screen → **2P** → WASD vs Arrows |

## Run locally

```bash
npm install
npm run dev
npm run build
```

## Deploy to Vercel

```bash
npx vercel
```

Or import the GitHub repo at [vercel.com/new](https://vercel.com/new):

- Framework: **Vite**
- Build: `npm run build`
- Output: `dist`

`vercel.json` is already configured.

## Stack

Vite · TypeScript · Three.js · PeerJS (rooms) · postprocessing · n8ao
