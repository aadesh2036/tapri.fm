# TAPRI.FM — Next-Version Chat & Architecture Context (`CONTEXT.md`)

> **How to use this file:** When starting a fresh AI coding chat or building **TAPRI.FM v2 / v3+**, attach or reference `@CONTEXT.md`. It captures all product invariants, UI/visual rules, AWS CloudFormation architecture, DynamoDB keys, rate-limit formulas, and live extension points so you never have to re-explain the codebase.

---

## 1. Visual & UI Design Invariants (Strictly Preserve)
- **Aesthetic:** Crisp sharp rectangles (`border-radius: 0px` everywhere — NO rounded boxes or pills), warm roadside amber accents (`#E89B3C`, highlight `#FFB868`, shadow `#885200`) over deep midnight indigo/espresso (`#0B1622`, `#140D0A`, `#1A110C`, `#261912`).
- **Fonts (bundled locally via `@fontsource` so offline/sandboxed renders have zero errors):**
  - UI & Headers: `Inter` (`font-modern`)
  - Chat / Timestamps / Technical accents: `JetBrains Mono` (`font-body`)
- **Landing Screen (`LandingOverlay.tsx`):**
  - Heavily blurred (`backdrop-blur-[16px]`) + dark black-tinted vignette (`bg-black/72`) with boxless open typography directly over the blurred animated pixel scene (`text-spread-shadow-lg`). Keep forms/CTAs unboxed with thin `border-b` underlines and underlined links — **no heavy outer card containers on the landing screen**.
  - Includes live rotating typewriter tagline, floating embers, **Tapri Pass Sign In / Register bar** (`handle` + `4+ char passcode`), **Join Public Adda**, **Host Personal Lobby** (creates `?stall=CODE` invite link), and **Join Friend's Link or Code**.
- **16-Bit Tapri World (`TapriScene.tsx` & `components/pixel/*`):**
  - Master `<svg id="tapri-world-svg" viewBox="-84 -86 560 340" shapeRendering="crispEdges">`.
  - Signboard reads **KADAK ADDA**.
  - Contains pixel-locked clickable seats (`g[data-seat-id="1..4"]`) directly inside SVG coordinate space (never percentage HTML overlays that drift across aspect ratios), Bhaiya behind counter (with face, glasses, turban/gamcha, kurta, `idle`/`brewing`/`speaking` states), kettle/flame steam, chalkboard menu, passing NH-48 cargo truck, live weather effects (`PixelBackdrop.tsx` reacts to `useLiveWeather.ts` GPS geolocation + Open-Meteo), and clickable pettable street dog **Sheru** (`onPetDog`).
  - Mobile portrait (`< 768px`) switches seamlessly to a vertical flex stack (`main`: `flex flex-col`, Scene shrink-0 top, HUD/Radio/Chat stacked without overlapping) — desktop (`md+`) keeps full-bleed `h-screen w-screen overflow-hidden` floating HUD.

---

## 2. Core System Architecture

```text
Browser (AWS Amplify Hosting - HTTPS SPA)
   ├── HTTPS REST (/api/auth/login, /api/auth/me, /api/auth/session,
   │               /api/auth/ws-ticket, /api/lobbies/*, /health)
   ├── WSS WebSocket (/?ticket=...&stall=...&mode=...)
   └── Audio Assets (/audio/manifest.json, /audio/tracks/*.mp3)
           │
           ▼
Amazon CloudFront (TLS Termination + Edge Routing)
   ├── /audio/* ──(OAC SigV4)──► Private S3 MediaBucket
   └── Default  ──(X-Tapri-Origin-Secret + CloudFront-Viewer-Address)──►
                    EC2 Origin (SecurityGroup: pl-9aa247f3 :80 ONLY, Zero SSH)
                      └── Nginx (:80) ─► Node.js Server (:3001, TRUST_PROXY=true)
                                           ├── DynamoDB Single-Table (tapri-fm-prod-room)
                                           └── Amazon Bedrock (apac.amazon.nova-lite-v1:0)
```

---

## 3. Codebase Map

### Shared (`shared/`)
- `shared/protocol.ts`: Single source of truth for `ClientAction`, `ServerEvent`, `Seat`, `ChatMessage`, `ChaiMenuItem`, `Track` (`DEFAULT_TRACKS`: 8 lo-fi tracks), `CHARACTER_PRESETS` (4 presets), `JACKET_COLORS` (5 colorways), `CustomLobbySummary`, `LobbyOverviewPayload`, `RadioSyncState`.

### Backend (`backend/src/`)
- `server.ts`: HTTP + WS entrypoint:
  - Constant-time `X-Tapri-Origin-Secret` origin validation (`ORIGIN_VERIFY_SECRET`; loopback `/health` exempted for local systemd/SSM checks).
  - Proxy IP anti-spoofing: ignores `CloudFront-Viewer-Address` and `X-Forwarded-For` unless `TRUST_PROXY=true` AND direct peer is loopback (`127.0.0.1`/`::1`).
  - Routes:
    - `POST /api/auth/login` — Handle + Passcode login/auto-registration, salted `scrypt`, issues signed HS256 JWT (`role: 'verified'`).
    - `GET /api/auth/me` — Verifies Bearer token and returns active patron profile.
    - `POST /api/auth/session` — Guest JWT (disabled in prod via `ALLOW_GUEST_AUTH=false`).
    - `POST /api/auth/ws-ticket` — Exchanges Bearer JWT for single-use 30s IP-bound WS ticket.
    - `GET /api/lobbies/overview`, `GET/POST /api/lobbies/custom` — Lobby stats & private invite table creation (`priv-<CODE>`).
    - `GET /health` — Server uptime, active stalls, online/registered users, RSS MB, event loop lag, AI telemetry (`callsLastMin`, `callsToday`, `fallbacksToday`, `inFlightBedrock`).
  - 20s WebSocket `ping`/`pong` heartbeat, 45s stale connection reaper, graceful `SERVER_RESTARTING` shutdown on `SIGTERM`/`SIGINT`.
- `auth/userStore.ts`:
  - `MemoryUserStore` & `DynamoUserStore`: permanent user accounts (`PK=USER#<normalizedHandle>`, `SK=META`, NO TTL so logins survive nightly 6 AM IST sweeps). Uses conditional `PutCommand` (`attribute_not_exists(PK)`) + `crypto.scrypt` + `timingSafeEqual`.
- `auth/authProvider.ts`:
  - `GuestJwtAuthProvider` (HS256 JWT, refuses weak/default `JWT_SECRET` in `NODE_ENV=production`), `CognitoAuthProvider` hook (`AUTH_PROVIDER=cognito`), and `WsTicketStore`.
- `security/guard.ts`:
  - Anti-IP-explosion limiters:
    - `HTTP_REQS_PER_MIN_IP` (dev `120`, prod `90`)
    - `WS_CONNECTS_PER_MIN_IP` (`25/min`)
    - `MAX_SIGNUPS_PER_IP_HOUR` (dev `30`, prod `6`)
    - `MAX_GUEST_SESSIONS_PER_MIN_IP` (dev `25`, prod `4`)
    - `MAX_CUSTOM_STALLS_PER_IP_HOUR` (dev `20`, prod `3`)
    - `LOGIN_FAILS_PER_15M_KEY` (`10` per `ip:handle`)
    - `CHAT_MSGS_PER_WINDOW_USER` (`10` / `15s`)
    - `ACTION_COOLDOWN_MS` (`250ms` for order/clink/pet/radio)
  - Lobby-occupancy-aware AI limits (`getLobbyAiCapPerMin`):
    - `SOLO_COUNTER`: capped strictly at `3` replies/min per user.
    - `STALL`: `2 + clamp(lobbyUserCount, 1..4) * 2` (`4/min` for 1 patron, `6/min` for 2, `8/min` for 3, `10/min` for 4 patrons), plus `5/min` per-user fairness.
    - Global circuit breaker: `GLOBAL_AI_MAX_PER_MIN` (`45` dev / `35` prod), `GLOBAL_AI_DAILY_CAP` (`2500` dev / `2000` prod), `MAX_CONCURRENT_BEDROCK` (`6` dev / `4` prod) -> automatically falls back cleanly without erroring out users.
- `services/stallManager.ts`:
  - Fill-first 4-seat stall routing (`stall-01..N`), isolated private invite tables (`priv-CODE`), automatic Solo Counter overflow when full (`request_stall_transfer` checks back in), `MAX_CONNS_PER_IP` (`12` dev / `4` prod) & `MAX_CONNS_PER_USER` (`6` dev / `3` prod), 60s empty stall GC.
- `services/bhaiyaAgent.ts`:
  - Amazon Bedrock Converse (`apac.amazon.nova-lite-v1:0`) + Hinglish mock/timeout/throttle fallback, XML-escaped `<patron_message>` prompt injection boundary, 25s idle chime watcher.
- `services/capacityGuard.ts`: RSS memory ceiling (`MAX_HEAP_MB`), `MAX_TOTAL_CONNECTIONS`, `monitorEventLoopDelay()`, `PACKED` shedding.
- `services/radioClock.ts`: Authoritative track index & epoch timestamp for synchronized playback across clients.
- `repo/dynamoRepo.ts` & `repo/memoryRepo.ts`:
  - Room/Seat/Msg items (`PK=STALL#<id>`, `SK=META` / `SEAT#<1..4>` / `MSG#<ts>#<id>`) stamped with DynamoDB `ttl` set to **next 6:00 AM IST**.
  - Verified user accounts (`session.role === 'verified'`) bind seat display name strictly to verified handle in `handlers/seat.ts`.

### Frontend (`frontend/src/`)
- `services/authClient.ts`: Per-tab `sessionStorage` auth (`tapri_auth_session_v2`), `BroadcastChannel('tapri_tab_guard_v1')` duplicate-tab protection, `loginWithHandlePasscodeRequest`, `fetchAuthMe`, `fetchWsTicket`.
- `services/wsClient.ts`: Reconnecting WebSocket client (exponential backoff + jitter, stops retry cleanly on `4001`/`4008`/`4009`/`4029` or `GUEST_AUTH_DISABLED`).
- `services/tapriSynth.ts`: Web Audio synthesizer generating warm lo-fi chord progressions, kettle hiss, and winter wind when `.mp3` files are absent.
- `hooks/useTapriLobby.ts`: Manages `authSession`, `loginWithHandle`, `logout`, `VITE_REQUIRE_LOGIN`, seats, chat, clinks, dog reactions, solo transfer, private invite URL `?stall=CODE` param sync.
- `hooks/useSyncedRadio.ts`: Computes `(Date.now() + serverClockOffsetMs - trackStartedAtMs) / 1000 % durationSec` + resyncs on `visibilitychange`.
- `hooks/useLiveWeather.ts`: Browser Geolocation + Open-Meteo API with crisp fallback `'11°C Foggy'`.

### Infrastructure & Deploy (`infra/`, `deploy/`)
- `infra/tapri-fm.yaml`: Self-contained CloudFormation stack (DynamoDB, S3 OAC MediaBucket, ArtifactsBucket, Least-Privilege EC2 Role + SSM, SecurityGroup `pl-9aa247f3 :80`, AL2023 `t3.micro` + IMDSv2 + swap + Nginx + PM2, EIP, CloudFront Distribution, Amplify App & `main` Branch).
- `deploy/cf-deploy.sh`: End-to-end idempotent deploy script using AWS CLI + SSM + S3 + Amplify Hosting zip upload (requires zero GitHub OAuth tokens inside CloudFormation).

---

## 4. Known Next-Version Extensions (Backlog for Future Chats)
1. **Amazon Cognito User Pool / Google OAuth Sign-In:** Wire `AUTH_PROVIDER=cognito` (`CognitoAuthProvider` in `backend/src/auth/authProvider.ts` is already built and verified for JWKS).
2. **Custom Domain + Route53 + ACM:** Add Route53 DNS + `us-east-1` ACM cert for CloudFront (`api.tapri.fm`) and custom Amplify domain (`tapri.fm`).
3. **Real CC0 Lo-Fi Audio Tracks in S3:** Drop royalty-free `.mp3` loops into `frontend/public/audio/tracks/` + `ambient/` and re-run `./deploy/sync-audio-s3.sh`.
4. **CloudWatch Alarms & Billing Alerts:** Add AWS Budgets alert ($5/month threshold) + CloudWatch Alarms on `MemoryUtilization` / HTTP 5xx / Bedrock `fallbacksToday`.
5. **Social Gameplay Upgrades:** Patron tea-cup toasts/reactions above heads, persistent "Chai Tab" (glasses drunk lifetime stored on `USER#<handle>` in DynamoDB), shared synchronized YouTube/Audio jukebox queue voting.
