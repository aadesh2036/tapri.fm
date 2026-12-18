# TAPRI.FM v2 — Production Anomaly & Security Audit (`PRODUCTION_AUDIT.md`)

## 1. Real-World Anomalies Identified & Eliminated

### A. WebSocket, Concurrency & Network Anomalies
1. **Half-Open / Zombie TCP Sockets**
   - *Anomaly:* Clients disconnecting without TCP FIN (network drop / laptop lid closed) left stale `connectionId`s holding seats indefinitely.
   - *Fix:* Enforced 20s WebSocket `ping`/`pong` heartbeat + 45s `lastPongAtMs` stale-socket reaper in `backend/src/server.ts` (`handleDisconnect` immediately frees any held seat and notifies Solo Counter listeners).
2. **Reconnect Storms on Server Restart**
   - *Anomaly:* Fixed reconnect intervals caused simultaneous client bursts against `POST /api/auth/ws-ticket` and WS upgrade.
   - *Fix:* Added exponential backoff with random jitter (`1s → 2s → 4s → 8s → max 15s + 0..750ms` jitter) in `frontend/src/services/wsClient.ts` plus `SERVER_RESTARTING` graceful shutdown notifications on `SIGTERM`/`SIGINT`.
3. **Seat Race Conditions & Double-Sitting**
   - *Anomaly:* Two tabs clicking the same stool simultaneously, duplicated tabs cloning `sessionStorage`, or one seated patron clicking another stool caused seat theft or ghost occupancy.
   - *Fix:*
     - `MemoryTapriRepo` + `DynamoTapriRepo` enforce atomic seat locking (`ConditionExpression` in DynamoDB) and strict `ALREADY_SEATED` rejection when a `userId` already occupies a stool.
     - `authClient.ts` uses `BroadcastChannel('tapri_tab_guard_v1')` so duplicated browser tabs rotate to an independent session token before connecting.
     - `TapriScene.tsx` + `useTapriLobby.ts` hide empty-seat sit prompts once seated and block double-sit clicks client-side.
4. **Action Double-Click Bursts**
   - *Anomaly:* Rapid clicks on `Order Chai` or `Clink Cups` triggered duplicate broadcasts and AI queues.
   - *Fix:* Added `250ms` per-action cooldown debounce + sliding-window rate limits in `backend/src/security/guard.ts`.
5. **Background Tab Timer Drift**
   - *Anomaly:* Browser throttling paused 1s radio clocks when a tab moved to the background, drifting out of sync with the room.
   - *Fix:* Added `visibilitychange` wake-up resync in `useTapriLobby.ts` + `useSyncedRadio.ts` (`resyncToServer()` + `sync_radio` `status`).

### B. Authentication, Authorization & Input Hardening
1. **Unauthenticated WS Connections, Account Login & Identity Spoofing**
   - *Anomaly:* Previously any client could connect raw over WS and pass arbitrary `clientId` or `senderName` in action payloads.
   - *Fix:*
     - Added `POST /api/auth/login` (`MemoryUserStore` + `DynamoUserStore` with `crypto.scrypt` salted hashes, `timingSafeEqual`, conditional create, permanent `USER#<handle>` partition keys without dawn TTL) and `GET /api/auth/me` for verified user tracking (`role: 'verified'`). Verified users also bind seat names strictly to their signed-in handle in `handlers/seat.ts`.
     - Kept `POST /api/auth/session` (disabled in production via `ALLOW_GUEST_AUTH=false`) + single-use 30s IP-bound WS tickets (`POST /api/auth/ws-ticket` -> `?ticket=...` so JWTs never appear in proxy/CloudWatch logs). Raw/reused/expired WS connections close immediately with `4001 Unauthorized`.
2. **Script-Proof Single-IP Explosion, Origin Secret & Proxy Anti-Spoofing**
   - *Fix:*
     - Enforced `X-Tapri-Origin-Secret` constant-time verification when `ORIGIN_VERIFY_SECRET` is configured (CloudFront origin injects header; direct `:80`/`:3001` origin hits fail `403`, except loopback `/health`).
     - Added `isTrustedProxyPeer` guard so client-supplied `X-Forwarded-For` / `CloudFront-Viewer-Address` headers are ignored unless `TRUST_PROXY=true` AND direct peer is loopback.
     - Enforced strict per-IP limits: HTTP requests (`HTTP_REQS_PER_MIN_IP`), new handle signups (`MAX_SIGNUPS_PER_IP_HOUR`), login brute-force (`10/15m` per `ip:handle`), custom stalls (`MAX_CUSTOM_STALLS_PER_IP_HOUR`), WS connects (`25/min/IP`), and max simultaneous sockets per IP (`MAX_CONNS_PER_IP`, closing excess with `4029 IP_CONN_LIMIT`).
3. **XSS & Nickname Injection**
   - *Fix:* Server enforces `^[a-zA-Z0-9 _-]{2,18}$` on nicknames (`INVALID_NICKNAME`), strips ASCII control characters from chat text, and React renders all user text strictly as escaped text nodes (zero `dangerouslySetInnerHTML`).
4. **AI / Bedrock Prompt Injection, Lobby-Aware Rate Limits & Global Cost Guard**
   - *Fix:* Wrapped user chat inputs in XML-escaped `<patron_message>` tags in `bhaiyaAgent.ts`, enforced anti-injection system boundaries, clamped inputs (`240 chars`) & outputs (`220 chars`), added `AbortController` (`4500ms` timeout) + `bedrockInFlight` lock + `ThrottlingException` Hinglish fallback, lobby-occupancy-scaled AI limits (`SOLO_COUNTER=3/min`, `STALL=2 + clamp(users,1..4)*2` = `4..10/min`), and global minute/daily/concurrency Bedrock caps (`GLOBAL_AI_MAX_PER_MIN`, `GLOBAL_AI_DAILY_CAP`, `MAX_CONCURRENT_BEDROCK`).

### C. Multi-Stall Scaling, Single-EC2 Capacity & Solo Overflow
1. **Unbounded Fan-Out & EC2 Memory Exhaustion**
   - *Fix:* Implemented `StallManager` (`MAX_STALLS=25`, `MAX_SOLO_COUNTERS=150`, `MAX_TOTAL_CONNECTIONS=300`) and `CapacityGuard` (`MAX_HEAP_MB=768` RSS guard + `monitorEventLoopDelay()`), routing users into fill-first 4-seat stalls, overflowing cleanly into **Bhaiya's Late-Night Solo Counter** (`SOLO_COUNTER`) with `[ Check for Open Stall ]` transfer (`request_stall_transfer`), and shedding excess connections cleanly with themed `PACKED` status.
   - Empty non-primary stalls are garbage-collected after 60s, clearing all `BhaiyaAgent` timers.

### D. Frontend Media & Chat UX
1. **Chat Auto-Scroll Yank**
   - *Fix:* Added 48px bottom-threshold scroll lock in `ChatOverlay.tsx` with a `[ ↓ New messages ]` jump button when scrolled up.
2. **Audio State Resilience**
   - *Fix:* Formalized `AudioState` (`IDLE | LOADING | PLAYING | PAUSED | FALLBACK_SYNTH`) in `useSyncedRadio.ts` with seamless Web Audio API fallback synthesis when MP3 files are missing.
