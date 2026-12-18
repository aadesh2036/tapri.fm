# TAPRI.FM — Engineering Loop Progress

## Architecture & Invariants
- Monorepo: `shared/` + `backend/` (Node WS + Lambda-portable handlers + DynamoDB-shaped repo + Bedrock Converse `apac.amazon.nova-lite-v1:0`) + `frontend/` (React 18 + Vite + Tailwind + crisp `560x340` 16-bit SVG + sharp `0px` UI).
- Per-tab `sessionStorage` identity + `BroadcastChannel` duplicate-tab guard (`tapri_tab_guard_v1`) so normal/private windows and duplicated tabs stay independent.
- Tapri Pass (`POST /api/auth/login` + `GET /api/auth/me`) backed by salted `crypto.scrypt` hashes in `USER#` items (no TTL), alongside 30s single-use IP-bound WS tickets.
- Script-proof per-IP limits on HTTP, signups, logins, custom lobbies, WS connections, and concurrent sockets, plus proxy IP anti-spoofing and `X-Tapri-Origin-Secret`.
- Lobby-occupancy-aware AI rate limits (`4–10/min` in stalls, `3/min` solo) and global minute/daily Bedrock circuit breakers.
- Full AWS CloudFormation stack (`infra/tapri-fm.yaml`) + automated SSM/S3/Amplify deployer (`deploy/cf-deploy.sh`).

## Loop Status
- [x] Loop 1 — Monorepo scaffolding, backend WS + handlers + repos + radio + initial UI
- [x] Loop 2 — Deep pixel refinement (`KADAK ADDA`, Bhaiya face, 4 presets × 5 jacket colors, Sheru dog petting, live GPS weather, 8-track playlist + live preview)
- [x] Loop 3 — Hardening, CapacityGuard, Solo Counter overflow, Custom Private Invite Lobbies, Black-tinted blurred boxless `LandingOverlay`, mobile/desktop responsive refinement
- [x] Loop 4 — Tapri Pass simple login, anti-IP-explosion limits, proxy anti-spoofing, lobby-aware AI rate limits, AWS CloudFormation (`infra/tapri-fm.yaml`), `deploy/cf-deploy.sh`, and `CONTEXT.md` handoff docs
- [x] Final Verification Gates — `npm run typecheck`, `npm run build`, `npm run test:e2e` (7/7), `npm run test:hardening` (8/8), and `npm run qa:all` (5/5) all passed in `TAPRI.FM`.
