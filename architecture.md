# TAPRI.FM — Complete Software & AWS Architecture (`architecture.md`)

> **Reference Context Document:** Designed for **TAPRI.FM — Kadak Adda** (`tapri-fm` monorepo). All diagrams, CloudFormation logical IDs, DynamoDB keys, rate-limit formulas, and module contracts below map directly to the live codebase and AWS production stack in `ap-south-1`.

---

## 1. End-to-End AWS Cloud Architecture

The production system separates static edge delivery (**AWS Amplify Hosting** + **Open-Meteo weather lookup from browser**), TLS termination & static media caching (**Caddy v2** on an Elastic IP with `*.sslip.io` automatic Let's Encrypt certificates), stateful single-process Node.js orchestration (**PM2** on `AL2023 EC2`), serverless persistence (**Amazon DynamoDB**), generative AI (**Amazon Bedrock Converse**), and encrypted object storage (**Amazon S3**).

> **Architectural Note (No CloudFront Required):** `infra/tapri-fm.yaml` uses **Caddy v2** directly on EC2 with an AWS Elastic IP mapped to `<dashed-eip>.sslip.io` for automatic HTTPS/WSS TLS termination and `/audio/*` static file serving (with EC2 EBS local copy synced alongside `MediaBucket` in S3), keeping SSH (`22`) and app port (`3001`) closed to the public internet.

```mermaid
flowchart TB
    User["Patron Browser\nDesktop & Mobile PWA-ready SPA\n(sessionStorage per tab)"]

    subgraph Edge["Frontend & Weather APIs"]
        Amplify["AWS Amplify Hosting\n(TapriAmplifyApp / Branch: main)\nReact 18 + Vite + Tailwind SPA"]
        WeatherAPI["Open-Meteo API\nLive GPS Weather\n(Browser Geolocation fallback 11C Foggy)"]
    end

    subgraph VPC["AWS VPC Public Subnet (ap-south-1)"]
        EIP["Elastic IP (TapriEip)\n<dashed-eip>.sslip.io"]
        SG["EC2 Security Group (Ec2SecurityGroup)\nInbound: TCP 80 & 443 ONLY\nZero SSH (22) / Zero Direct 3001"]

        subgraph EC2["EC2 Instance (TapriInstance - AL2023 t3.micro, IMDSv2 Required, 1GB Swap)"]
            Caddy["Caddy v2.9.1 Reverse Proxy\nAutomatic ACME TLS (HTTPS + WSS)\nInjects X-Tapri-Origin-Secret & X-Forwarded-For"]
            AudioDisk["/opt/tapri-fm/audio\n16 Real CC0/CC Lo-Fi Beat MP3s\n+ ambient/kettle.mp3 & wind.mp3"]
            PM2["PM2 Daemon (tapri-backend)\nNode.js 20 LTS on 127.0.0.1:3001\nMax Heap 480MB / Restart 550MB"]
            IAM["IAM Instance Profile (Ec2Role)\nAmazonSSMManagedInstanceCore\n+ Least-Privilege Inline Policy"]
        end
    end

    subgraph AWSManaged["AWS Managed Services (ap-south-1)"]
        DDB[("Amazon DynamoDB\nTable: tapri-fm-prod-room\nPAY_PER_REQUEST + PITR + SSE\nTTL attr: ttl (6:00 AM IST)")]
        Bedrock["Amazon Bedrock Runtime\nConverseCommand\nModel: apac.amazon.nova-lite-v1:0\n4.5s AbortController + Guardrails"]
        S3Media[("Amazon S3 MediaBucket\ntapri-fm-media-<acct>-ap-south-1\nAES256 Private + Versioned Sync")]
        S3Artifacts[("Amazon S3 ArtifactsBucket\ntapri-fm-artifacts-<acct>-ap-south-1\n14-day Lifecycle Expiry")]
        SSM["AWS Systems Manager (SSM)\nZero-SSH Deploys & Commands"]
    end

    User -->|"1. HTTPS GET SPA Assets"| Amplify
    User -->|"Optional GPS Coords"| WeatherAPI
    User -->|"2. HTTPS REST (/api/*, /health)\n& WSS WebSocket (?ticket=...)"| EIP
    User -->|"3. HTTPS GET /audio/* (MP3 Range Requests)"| EIP
    EIP --> SG --> Caddy

    Caddy -->|"/audio/* static files + CORS *"| AudioDisk
    Caddy -->|"Default + /health\nHTTP -> 127.0.0.1:3001"| PM2

    PM2 -->|"DynamoDBDocumentClient\nRooms, Seats, Messages, Users"| DDB
    PM2 -->|"BedrockRuntimeClient\n@bhaiya Multilingual Replies"| Bedrock
    EC2 -.->|"IMDSv2 Temp Credentials"| IAM
    SSM -->|"RunShellScript Updates"| EC2
    EC2 -->|"Deploy Bundle Fetch"| S3Artifacts
    S3Media -.->|"Synced Audio Archive"| AudioDisk
```

---

## 2. End-to-End Request, Auth & Real-Time WebSocket Flow

TAPRI.FM uses a **two-step ephemeral WebSocket handshake** so HS256 JWTs (`accessToken`) never appear in URLs, reverse-proxy logs, or CloudWatch logs.

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser Tab (sessionStorage)
    participant Caddy as Caddy v2 (:443 TLS)
    participant API as Node.js HTTP (:3001)
    participant Store as DynamoUserStore / AuthProvider
    participant WS as Node.js WebSocketServer (:3001)
    participant Room as StallManager & DynamoTapriRepo
    participant AI as BhaiyaAgent (Bedrock Nova Lite)
    participant DB as DynamoDB (tapri-fm-prod-room)

    Note over Browser,API: Phase 1 — Authentication (Tapri Pass)
    Browser->>Caddy: POST /api/auth/login { handle, passcode }
    Caddy->>API: Forward + X-Tapri-Origin-Secret + X-Forwarded-For
    API->>Store: Validate rate limits, normalize handle, verify/create scrypt hash
    Store->>DB: GetCommand / Conditional PutCommand (PK=USER#<handle>, SK=META)
    Store-->>API: UserAccount (userId, handle, loginCount)
    API-->>Browser: 200 OK { accessToken (HS256, 6h exp), userId, nickname, role: "verified" }

    Note over Browser,WS: Phase 2 — Single-Use 30s WebSocket Ticket Handshake
    Browser->>Caddy: POST /api/auth/ws-ticket (Authorization: Bearer JWT, stallHint)
    Caddy->>API: Forward + Headers
    API->>Store: verifyAccessToken(JWT) -> extract sub, role, exp
    API->>API: WsTicketStore.issueWsTicket(ip, sessionExpiresAtMs) [30s TTL]
    API-->>Browser: 200 OK { ticket, expiresInSec: 30 }

    Browser->>Caddy: WSS Connect /?ticket=<one-time>&stall=...
    Caddy->>WS: Upgrade HTTP -> WS (127.0.0.1:3001)
    WS->>WS: Validate Origin Allowlist + Origin Secret + IP Connect Quota
    WS->>API: consumeWsTicket(ticket, clientIp) [Burned immediately]
    WS->>Room: allocateConnection() -> Stall #1 / Priv / Solo Counter
    Room->>DB: PutCommand CONN#<connId> + Query Seats/Msgs
    WS-->>Browser: ROOM_SNAPSHOT { seats[4], messages[], radio, mode, onlineCount }

    Note over Browser,AI: Phase 3 — Live Interaction & Multilingual @bhaiya
    Browser->>WS: { action: "join_seat", payload: { seatId, name, presetId, jacketColor } }
    WS->>Room: Atomic Conditional PutCommand SEAT#<id> (binds verified handle)
    WS-->>Browser: Broadcast SEAT_UPDATED to room connections

    Browser->>WS: { action: "send_message", payload: { text: "@bhaiya Hola!" } }
    WS->>WS: sanitizeChatText() + duplicate check + message quota
    WS->>DB: PutCommand MSG#<ts>#<id>
    WS-->>Browser: Broadcast CHAT_MESSAGE (senderType: "user")

    WS->>AI: onUserMessage() -> matches /@bhaiya/i -> check lobby AI cap
    WS-->>Browser: Broadcast BHAIYA_TYPING { isTyping: true }
    AI->>AI: Wrap history in <patron_message> XML tags, 4.5s AbortController
    AI->>Bedrock: ConverseCommand (apac.amazon.nova-lite-v1:0)
    AI->>DB: Verify room.connections.size > 0 -> PutCommand Bhaiya CHAT_MESSAGE
    WS-->>Browser: Broadcast CHAT_MESSAGE + BHAIYA_TYPING { isTyping: false }

    Note over Browser,DB: Phase 4 — Leave Lobby & Empty-Room Cleanup
    Browser->>WS: { action: "leave_lobby" } (on pagehide / Switch / Logout)
    WS->>Room: disconnectConnection() -> BhaiyaAgent.cancelPendingReplies()
    Room->>DB: DeleteCommand CONN#<id>, free SEAT#<id>
    alt onlineCount === 0 (Last user left lobby)
        Room->>DB: clearMessages() -> Delete all MSG#* & clear seat bubbles
    end
```

---

## 3. Multi-Stall Allocation, Scaling & Overflow ("Solo Counter") Flow

The backend runs inside one Node.js event loop guarded by `CapacityGuard` (`backend/src/services/capacityGuard.ts`) and serialized room allocation (`StallManager.allocationQueue`) to guarantee race-free seat locking and bounded EC2 memory usage.

```mermaid
flowchart TD
    Connect["Incoming Validated WS Connection"] --> CapCheck{"CapacityGuard Check\ntotalConns < MAX_TOTAL_CONNECTIONS\nAND RSS <= 75% MAX_HEAP_MB?"}
    CapCheck -->|"No"| Shed["Close 1013 + ERROR PACKED\n'Tapri is packed tonight'"]
    CapCheck -->|"Yes"| IpUserCheck{"Per-IP & Per-User Caps\nipConns < MAX_CONNS_PER_IP\nuserConns < MAX_CONNS_PER_USER?"}
    IpUserCheck -->|"Exceeded"| RateClose["Close 4029 RATE_LIMITED"]
    IpUserCheck -->|"Allowed"| HintRoute{"Check Connection Hints"}

    HintRoute -->|"modeHint = solo"| SoloPool["Allocate Solo Counter\nsolo-<userId>\n(if < MAX_SOLO_COUNTERS)"]
    HintRoute -->|"stallHint = priv-<CODE>"| PrivateLookup{"Private Room Exists\nOR < MAX_CUSTOM_STALLS?"}
    PrivateLookup -->|"Full (4/4)"| PrivFull["Close 4009 PRIVATE_STALL_FULL"]
    PrivateLookup -->|"Open / Created"| JoinPriv["Join Isolated priv-<CODE>\n(4 seats max, invite-only)"]

    HintRoute -->|"Default Public Queue"| PublicSearch{"1. Hint match < 4 seated?\n2. Partially filled (1..3 seated)?\n3. Existing empty stall?\n4. Active stalls < MAX_STALLS?"}
    PublicSearch -->|"Match / Created"| JoinStall["Join Public stall-XX\n(Max 4 Humans, O(4) fan-out)"]
    PublicSearch -->|"All MAX_STALLS 4/4 Full"| SoloPool

    SoloPool -->|"Seated on Stool 4 alone"| SoloUI["SOLO COUNTER Mode\nO(1) fan-out, private Bhaiya chat\nPolls LOBBY_STATS for openings"]
    SoloUI -->|"User clicks Check for Open Stall\n(action: request_stall_transfer)"| Realloc{"Any public stall < 4?"}
    Realloc -->|"Yes"| Transfer["STALL_TRANSFER\nLeave solo room, move into stall-XX"]
    Realloc -->|"No"| StaySolo["ERROR NO_OPEN_STALL\nRemain cleanly in Solo"]

    JoinStall --> EmptyCheck{"On last disconnect\nroom.connections.size === 0?"}
    JoinPriv --> EmptyCheck
    SoloUI --> EmptyCheck
    EmptyCheck -->|"Yes"| Wipe["1. BhaiyaAgent.cancelPendingReplies()\n2. repo.clearMessages() (wipe MSG#*)\n3. Clear seat speech bubbles\n4. Delete Solo or start 60s Stall GC"]
```

---

## 4. Software Stack & Modular Clean Boundaries

TAPRI.FM uses an npm workspaces monorepo (`shared`, `backend`, `frontend`, `qa`) designed with AWS-clean adapter interfaces so every stateful or AI boundary swaps between local dev and AWS production purely via environment variables:

```mermaid
flowchart LR
    subgraph Shared["shared/protocol.ts"]
        Contracts["Typed ClientAction / ServerEvent\nSeat, ChatMessage, Track (16 songs)\nChaiMenu (4 items), Presets, Colors"]
    end

    subgraph Frontend["frontend/src/"]
        App["App.tsx + LandingOverlay.tsx\nTopHud.tsx + TapriScene.tsx"]
        Components["pixel/* SVG Scene (crispEdges)\nRadioPlayer.tsx + ChatOverlay.tsx\nJoinSeatModal.tsx + OrderChaiPopover.tsx"]
        Hooks["hooks/useTapriLobby.ts\nhooks/useSyncedRadio.ts\nhooks/useLiveWeather.ts"]
        Services["services/wsClient.ts (reconnect + pagehide)\nservices/authClient.ts (BroadcastChannel tab guard)\nservices/tapriSynth.ts (Web Audio drum/synth fallback)"]
    end

    subgraph Backend["backend/src/"]
        Server["server.ts (HTTP + WS Entrypoint)"]
        Handlers["handlers/* (Lambda-portable pure handlers)\nconnect, disconnect, router, seat,\nchat, chai, clink, dog, radio"]
        Guards["security/guard.ts + capacityGuard.ts\nauth/authProvider.ts + auth/userStore.ts"]
        CoreServices["services/stallManager.ts\nservices/bhaiyaAgent.ts\nservices/radioClock.ts"]
        Repo["repo/tapriRepo.ts (ITapriRepo Factory)\nmemoryRepo.ts <--> dynamoRepo.ts"]
    end

    Contracts --- Frontend
    Contracts --- Backend
    App --> Hooks --> Services
    App --> Components
    Server --> Handlers --> CoreServices --> Repo
    Server --> Guards
    CoreServices --> Guards
```

### AWS-Parity Adapter Matrix

| Boundary | Interface / File | Local Development (`memory`/`mock`) | Production AWS Stack |
| :--- | :--- | :--- | :--- |
| **Database Repository** | `ITapriRepo` (`backend/src/repo/tapriRepo.ts`) | `MemoryTapriRepo` | `DynamoTapriRepo` (`STORAGE_MODE=dynamodb`) |
| **User Accounts Store** | `IUserStore` (`backend/src/auth/userStore.ts`) | `MemoryUserStore` | `DynamoUserStore` (`STORAGE_MODE=dynamodb`) |
| **Session AuthN** | `IAuthProvider` (`backend/src/auth/authProvider.ts`) | `GuestJwtAuthProvider` (`ALLOW_GUEST_AUTH=true`) | `GuestJwtAuthProvider` (`ALLOW_GUEST_AUTH=false`) or `CognitoAuthProvider` (`AUTH_PROVIDER=cognito`) |
| **AI Chaiwala** | `BhaiyaAgent` (`backend/src/services/bhaiyaAgent.ts`) | Contextual Multilingual Mock (`AI_PROVIDER=mock`) | Amazon Bedrock Converse `apac.amazon.nova-lite-v1:0` (`AI_PROVIDER=bedrock`) |
| **Audio Delivery** | `VITE_MEDIA_BASE_URL` (`useSyncedRadio.ts`) | Vite static `/audio` | Caddy `/audio/*` (`https://<eip>.sslip.io/audio`) + `MediaBucket` S3 backup |
| **Transport / Handlers** | `backend/src/handlers/*.ts` | Local `ws` + Node `http` | API Gateway `$request.body.action`-compatible handlers on EC2/Caddy or Lambda |

---

## 5. CloudFormation Resource Inventory (`infra/tapri-fm.yaml`)

| Logical ID | AWS Resource Type | Purpose & Key Configuration |
| :--- | :--- | :--- |
| `TapriTable` | `AWS::DynamoDB::Table` | `tapri-fm-prod-room`, `PAY_PER_REQUEST`, Hash `PK` (S) / Range `SK` (S), TTL attribute `ttl`, PITR enabled, SSE enabled |
| `MediaBucket` | `AWS::S3::Bucket` | `tapri-fm-media-<acct>-ap-south-1`, AES256, `PublicAccessBlockConfiguration` all `true` |
| `ArtifactsBucket` | `AWS::S3::Bucket` | `tapri-fm-artifacts-<acct>-ap-south-1`, AES256, private, 14-day object expiration lifecycle |
| `Ec2Role` | `AWS::IAM::Role` | Trust `ec2.amazonaws.com`, `AmazonSSMManagedInstanceCore` + inline least-privilege Bedrock, DynamoDB (`GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `BatchWriteItem`, `Query`, `DescribeTable`), and S3 Read |
| `Ec2InstanceProfile` | `AWS::IAM::InstanceProfile` | Attached to `TapriInstance` for credential-free AWS SDK v3 auth via IMDSv2 |
| `Ec2SecurityGroup` | `AWS::EC2::SecurityGroup` | Allows ONLY inbound TCP `80` (ACME/redirect) & `443` (HTTPS/WSS). Zero SSH (`22`) and zero direct `3001` |
| `TapriInstance` | `AWS::EC2::Instance` | Amazon Linux 2023 (`LatestAmiId` SSM param), `t3.micro`, 20GB encrypted `gp3`, IMDSv2 `HttpTokens: required`, 1GB `/swapfile`, Node 20, PM2, Caddy v2.9.1 |
| `TapriEip` / `TapriEipAssoc` | `AWS::EC2::EIP` | Static IPv4 exposing `<dashed-eip>.sslip.io` |
| `TapriAmplifyApp` / `TapriAmplifyBranch` | `AWS::Amplify::App` | Hosts production `frontend/dist` SPA on `main` with `200` SPA fallback rewrite excluding static extensions (`.mp3`, `.json`, `.woff2`, etc.) |

---

## 6. DynamoDB Single-Table Schema (`tapri-fm-prod-room`)

```text
Table: tapri-fm-prod-room (PK: String, SK: String, ttl: Number [optional])
```

| Entity | Partition Key (`PK`) | Sort Key (`SK`) | `ttl` Policy | Key Attributes & Consistency |
| :--- | :--- | :--- | :--- | :--- |
| **User Account** | `USER#<normalizedHandle>` | `META` | **None (Permanent)** | `userId` (`usr-<sha256_16>`), `handle`, `passcodeHash` (`salt:scrypt64`), `loginCount`, `createdIp`. Uses `ConsistentRead: true` & `attribute_not_exists(PK)` |
| **Room Metadata** | `ROOM#<stallId>` | `META` | Next `6:00 AM IST` | `radio` (`trackIndex`, `trackId`, `trackStartedAtMs`, `isPlaying`, canonical `tracks`), `isBhaiyaTyping` |
| **Room Seat (`1..4`)** | `ROOM#<stallId>` | `SEAT#<1\|2\|3\|4>` | Next `6:00 AM IST` | `isOccupied`, `isAmbient`, `clientId`, `name`, `presetId`, `jacketColor`, `chaiType`, `lastBubbleText`. Conditional `PutCommand` prevents dual claim races |
| **Active Connection** | `ROOM#<stallId>` | `CONN#<connectionId>` | Next `6:00 AM IST` | `connectionId`, `clientId` (`userId`), `connectedAtMs`, `lastSeenAtMs`. Reaped on leave/disconnect or `reconcileOnBoot()` |
| **Chat Message** | `ROOM#<stallId>` | `MSG#<13digitTs>#<id>` | Next `6:00 AM IST` **or immediate delete** | `message` (`id`, `senderType`, `senderName`, `text`, `timestamp`). Bounded to latest 50 reads; deleted immediately when `connections.size === 0` |

*Room ID prefixes:* Public stalls use `stall-01`..`stall-NN`; private invite tables use `priv-<CODE>`; solo overflow rooms use `solo-<userId>`.

---

## 7. Security, Anti-IP-Explosion & Rate-Limiting Architecture

### Perimeter, Auth & Content Security
- **Origin & Proxy Spoofing Guard (`server.ts`):** Constant-time validation (`crypto.timingSafeEqual`) of `X-Tapri-Origin-Secret` injected by Caddy. `CloudFront-Viewer-Address` and `X-Forwarded-For` are ignored unless `TRUST_PROXY=true` AND direct peer IP is loopback (`127.0.0.1` / `::1`).
- **Strict CORS & Origin Allowlist (`guard.ts`):** Only origins listed in `ALLOWED_ORIGINS` (production Amplify URL + API URL) are accepted; empty Origin can be rejected in production via `ALLOW_EMPTY_ORIGIN=false`.
- **Token & Session Hygiene (`authProvider.ts`, `authClient.ts`):**
  - Production startup **throws fatally** if `JWT_SECRET` is weak, default, or `< 24` chars.
  - Per-tab session isolation via `sessionStorage` + `BroadcastChannel('tapri_tab_guard_v1')` (prevents accidental duplicate-tab token collision).
  - WS connection requires a **30-second, single-use, IP-bound ticket** (`POST /api/auth/ws-ticket`), checked again against `sessionExpiresAtMs` on every incoming message and heartbeat sweep.
- **Transport Hardening:** Max HTTP body `8,192 bytes`; max WS frame payload `4,096 bytes`; 20s ping / 45s stale connection termination; clean `SERVER_RESTARTING` broadcast on `SIGTERM`/`SIGINT`.
- **AI Prompt Injection & Chat Moderation (`guard.ts`, `bhaiyaAgent.ts`):**
  - User content is stripped of control/bidi characters, length-clamped (`240 chars`), escaped for XML (`&`, `<`, `>`), and wrapped in `<patron_message>...</patron_message>`.
  - Strict moderation blocks: URLs/invite domains (`https://`, `www.`, `t.me/`, `discord.gg/`, promo TLDs), phone numbers & emails, English/Hinglish profanity & harassment slurs, character-flood spam (`10+` repeated chars), ALL-CAPS shouting (`>=14` alpha chars & `>85%` uppercase), and duplicate copy-paste messages within `20s`.

### Production Rate Limits & AI Cost Circuit Breakers

| Guard Layer | Production Default (`infra/tapri-fm.yaml`) | Dev Default (`.env.example`) | Enforcement |
| :--- | :--- | :--- | :--- |
| Global HTTP Rate / IP | `90 req / min` | `120 req / min` | HTTP `429` + `Retry-After` |
| WS Handshakes / IP | `25 / min` | `25 / min` | WS close `4029` |
| Concurrent WS / IP | `MAX_CONNS_PER_IP=4` | `12` | WS close `4029` |
| Concurrent WS / User | `MAX_CONNS_PER_USER=3` | `6` | WS close `4029` |
| Signups / IP / Hour | `MAX_SIGNUPS_PER_IP_HOUR=6` | `30` | HTTP `429` |
| Login Failures / IP+Handle | `10 / 15 min` | `10 / 15 min` | HTTP `429` |
| Custom Private Stalls / IP | `3 / hour` | `20 / hour` | HTTP `429` |
| Chat Messages / User | `10 / 15 sec` + 20s dup lock | `10 / 15 sec` | `ERROR RATE_LIMITED` / `CHAT_RESTRICTED` |
| Action Cooldown | `250 ms` (`order_chai`, `clink_cups`, `pet_dog`, `sync_radio`) | `250 ms` | `ERROR RATE_LIMITED` |
| **Lobby-Aware `@bhaiya` Cap** | `SOLO_COUNTER`: `3/min` | `3/min` | Token bucket + room window |
| **Lobby-Aware `@bhaiya` Stall** | `2 + clamp(users, 1..4) * 2` (`4–10/min` + `5/min` user) | `4–10/min` | `ERROR RATE_LIMITED` |
| **Global Bedrock Safety Net** | `35/min`, `2000/day`, `4` in-flight, `4.5s` timeout | `45/min`, `2500/day`, `6` in-flight | Auto-fallback to curated multilingual line |
| **EC2 Capacity & Heap Cap** | `15` stalls, `60` solo, `150` conns, `700MB` (75% RSS shed) | `25` / `150` / `300` / `768MB` | `PACKED` clean connection refusal |

---

## 8. Synchronized 108.3 FM Radio & Audio Delivery Pipeline

```mermaid
flowchart LR
    Clock["Backend RadioClockService\nCanonical DEFAULT_TRACKS (16 real MP3s)\nTracks epoch roomEpochMs & trackStartedAtMs"] -->|"RADIO_SYNC & ROOM_SNAPSHOT\nwith serverTimeMs"| ClientSync["Frontend useSyncedRadio.ts\noffset = ((now + clockSkew - trackStartedAtMs) / 1000) % durationSec"]
    Manifest["/audio/manifest.json\nFetch cache: no-store"] --> ClientSync
    CaddyAudio["Caddy /audio/* (/opt/tapri-fm/audio)\nTracks 1..12: OpenLo-Fi (CC0-1.0)\nTracks 13..16: Jamendo Archive (CC-BY-NC-ND)\n+ ambient/kettle.mp3 & wind.mp3"] -->|"HTTP/2 Range (audio/mpeg)"| AudioEl["HTML5 Audio Elements\nMain Track + Kettle + Wind\nResyncs on visibilitychange"]
    AudioEl -->|"Real media decode failure only\n(Ignores transient AbortError)"| SynthFallback["TapriLofiSynth (Web Audio API)\n16-step beat sequencer + Rhodes + crackle"]
```

---

## 9. Deployment & CI/CD Flow (`deploy/cf-deploy.sh`)

```mermaid
flowchart LR
    Local["Developer Workspace\nTAPRI.FM/"] -->|"1. Validate & Deploy CFN"| CFN["AWS CloudFormation\ntapri-fm-prod\nDynamoDB + S3 + EC2 + Amplify"]
    Local -->|"2. npm --workspace backend build\n+ Package dist & audio/"| S3Art["S3 ArtifactsBucket\nreleases/tapri-backend-*.tar.gz"]
    Local -->|"3. sync-audio-s3.sh"| S3Med["S3 MediaBucket\naudio/tracks/*.mp3 & manifest.json"]
    CFN -->|"Outputs (EC2_ID, URLs, Amplify App)"| SSMCmd["4. AWS SSM RunShellScript\nWait bootstrap -> npm ci --omit=dev\npm2 restart tapri-backend\nWrite Caddyfile -> reload Caddy\nCurl http://127.0.0.1:3001/health"]
    S3Art -->|"s3 cp bundle"| SSMCmd
    Local -->|"5. Build Frontend with live env\nVITE_API_URL, VITE_WS_URL,\nVITE_MEDIA_BASE_URL, VITE_REQUIRE_LOGIN=true"| AmpZip["6. AWS Amplify Zip Deploy\ncreate-deployment -> PUT zip -> start-deployment"]
```

### Live Endpoints (`ap-south-1`, Stack `tapri-fm-prod`)
- **Frontend (Amplify Hosting):** `https://main.d3dl9kim6lxdtj.amplifyapp.com`
- **API & Health (`HTTPS`):** `https://13-207-18-169.sslip.io` (`/health`, `/api/auth/*`, `/api/lobbies/*`)
- **WebSocket (`WSS`):** `wss://13-207-18-169.sslip.io`
- **Audio Base URL:** `https://13-207-18-169.sslip.io/audio`
