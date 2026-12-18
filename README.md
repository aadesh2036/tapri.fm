# TAPRI.FM — Kadak Adda (108.3 FM • 2:00 AM Roadside Hangout)

Interactive 16-bit pixel-art 2 AM Indian roadside chai tapri web hangout with real-time 4-person multiplayer stalls, private invite tables, AI Chaiwala ("Bhaiya" powered by Amazon Bedrock Nova Lite), synced Lo-Fi radio, live GPS weather, and Solo Counter overflow.

## Key Features
- **4-Person Multiplayer Stalls & Private Invite Tables:** Claim any of 4 stools (`seatId: 1..4`) in fill-first Public Adda (`stall-01..N`), host a private 4-person invite lobby (`?stall=CODE`), or overflow seamlessly to **Bhaiya's Solo Counter** when public stalls fill.
- **Tapri Pass Authentication & Anti-Script Hardening:** One-step handle + passcode login (`POST /api/auth/login`) backed by salted `crypto.scrypt` hashes and HS256 JWTs + single-use 30s WebSocket tickets (`POST /api/auth/ws-ticket`), plus per-IP limits on HTTP requests, account signups, login brute-force, custom stalls, concurrent sockets (`MAX_CONNS_PER_IP`), and proxy header anti-spoofing.
- **Option-A Smart AI Chaiwala ("Bhaiya"):** Warm concise Hinglish replies on welcome, chai orders, `@bhaiya` mentions, or 25s silence. Protected by XML prompt-injection fences, `AbortController` timeout, **lobby-occupancy-scaled rate limits** (`4–10/min` by stall occupancy, `3/min` solo), and global minute/daily Bedrock circuit breakers.
- **Synced 108.3 FM Radio & Ambience:** 8-track server-synchronized playlist (`/audio/manifest.json`) with automatic Web Audio API Lo-Fi + Kettle Boil + Winter Wind fallback synthesizer.
- **16-Bit Interactive SVG World (`Kadak Adda`):** Animated passing highway truck, rain/fog weather, boiling kettle flame, multi-stage steam, Bhaiya idle/pour/speak states, pettable street dog (`Sheru`), 4 character presets × 5 jacket colorways with live preview, and crisp sharp-edged (`0px` radius) responsive HUD for desktop (`1280×720` to `1920×1080`) and mobile (`390×844`).

## Repository Layout
```text
TAPRI.FM/
├── shared/          # Shared TS protocol, constants, 8-track playlist & presets
├── backend/         # Node WebSocket + HTTP server, handlers, repos, security guard, Bhaiya agent
├── frontend/        # React 18 + Vite + Tailwind CSS + Crisp SVG pixel world + Audio synth
├── infra/           # AWS CloudFormation template (tapri-fm.yaml)
├── deploy/          # cf-deploy.sh, S3 audio sync, EC2 IAM policy, PM2, Caddy/Nginx configs
├── qa/              # Playwright E2E + multi-viewport Regressive Visual QA suite
├── CONTEXT.md       # Full architecture & next-version handoff context for AI chats
├── PRODUCTION_AUDIT.md
└── VISUAL_QA_REPORT.md
```

## Quick Local Run
```bash
npm ci
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3001` (`GET /health`)

## Verification Commands
```bash
npm run typecheck
npm run build
npm run test:e2e         # 7 multiplayer & radio backend E2E assertions
npm run test:hardening   # 8 security, anti-IP explosion & capacity hardening suites
npm run qa:all           # Full Playwright E2E + visual regression suite across viewports
```

## Drop In Real MP3 Music
Add `.mp3` files to `frontend/public/audio/tracks/` and `frontend/public/audio/ambient/`, list them in `frontend/public/audio/manifest.json`, and run `npm run build` (or `./deploy/sync-audio-s3.sh` for AWS S3).

## One-Command AWS Deployment (CloudFormation + SSM + S3 + Amplify)
```bash
./deploy/cf-deploy.sh
```
Deploys DynamoDB Single-Table (`PAY_PER_REQUEST`, PITR, TTL), private S3 Media (CloudFront OAC) & Artifacts buckets, hardened AL2023 EC2 (`t3.micro`, IMDSv2, SSM-only, Nginx `:80->3001`, PM2), CloudFront HTTPS/WSS distribution (`CloudFront-Viewer-Address` + `X-Tapri-Origin-Secret`), Amazon Bedrock Nova Lite (`apac.amazon.nova-lite-v1:0`), and AWS Amplify Hosting.
