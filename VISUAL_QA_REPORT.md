# TAPRI.FM — Visual QA & Regressive Design Screening Report

**Suite:** `qa/visual-screening.spec.ts` (`npm run qa:visual` / `npm run qa:all`)  
**Viewports Screened:** `1280×720`, `1440×900`, `1920×1080`, `390×844` (mobile)  
**Latest Verified Run:** `5 passed` (`e2e-production.spec.ts` + `visual-screening.spec.ts`)  
**UI States Captured (full-page desktop + mobile + landing + playlist + component crops):**
0. `00-landing-page-{viewport}.png` — Black-tinted blurred boxless arrival screen with Tapri Pass sign-in bar, Public Adda & Host Private Lobby controls
1. `01-initial-load-{viewport}.png` — Unseated Kadak Adda landing state (`1/4` or `0/4` human stall)
2. `02-join-modal-{viewport}.png` — `SIT ON STOOL #4` modal open with animated live pixel preview (nickname, preset, jacket color)
3. `03-seated-full-stall-{viewport}.png` — Full 4/4 human stall with chai cups, Bun Maska, pouring stream, and speech bubbles
4. `04-order-popover-{viewport}.png` — `KADAK ADDA MENU` popover anchored above chat controls
5. `05-clink-action-{viewport}.png` — Mid-clink animation with pixel cup raise and spark bursts
6. `06-solo-overflow-{viewport}.png` — Solo Chaiwala Counter overflow mode (`SOLO COUNTER • ALL STALLS FULL` + `Check for Open Stall`)
7. `07-private-invite-lobby-1280x720.png`, `08-mobile-landing-390x844.png`, `08-mobile-portrait-390x844.png`, `09-mobile-join-modal-390x844.png`, `10-playlist-menu-1280x720.png`
8. Component crops (`qa/screenshots/components/`): `logo-header.png`, `radio-player.png`, `chat-panel.png`, `buttons-states.png`, `tapri-characters.png`

---

## Automated Layout, Console & Animation Gate Results

All automated DOM/CSS/pixel assertions in `qa/visual-screening.spec.ts` passed (`1 passed (17.7s)`):
- **Zero Viewport Overflow:** `scrollHeight <= innerHeight` and `scrollWidth <= innerWidth` verified at `1280×720`, `1440×900`, and `1920×1080`.
- **Zero UI Collisions:** Bounding-box intersection checks verified zero overlap between `TopHud`, `RadioPlayer`, `ChatOverlay`, and SVG stool hitboxes across all three viewports.
- **Pixel-Locked SVG Stools:** Empty/occupied `[data-seat-id]` triggers live strictly inside the SVG coordinate space (`viewBox="-84 -86 560 340"`), eliminating aspect-ratio drift.
- **Live Pixel & EQ Animations:** Verified non-`none` CSS animations on `anim-steam-1`, `anim-truck`, `anim-flame`, `anim-bulb-a`, and `eq-bar-1` plus visual buffer delta across a `650ms` interval.
- **Zero Console/Page Errors:** Replaced external Google Fonts network requests with locally bundled `@fontsource/inter` and `@fontsource/jetbrains-mono` so offline/sandboxed Chromium renders with zero `ERR_INTERNET_DISCONNECTED` console errors.

---

## Before vs. After Regressive Critique Scorecard

| Component | Baseline Score | Defects Identified in Initial Capture | Refinements Applied | Final Score |
|---|---:|---|---|---:|
| **Logo & TopHud** (`components/logo-header.png`) | 8.0 / 10 | GPS-denied fallback showed raw `'11°C Foggy (GPS off)'` suffix; ambient stall name showed verbose `Kadak Adda #01`; external font CDN caused offline console errors. | Cleaned fallback weather label to `'11°C Foggy'`; standardized stall badge to `'Stall #1 • X/4'`; bundled `@fontsource/inter` & `@fontsource/jetbrains-mono`. Zero line-wrapping at `1280×720`. | **9.5 / 10** |
| **Radio Player HUD** (`components/radio-player.png`) | 9.0 / 10 | Strong `108.3 FM` strip, crisp `SYNTH` badge, centered rectangular slider thumb, 12-bar stepped EQ, clean `Kettle` / `Wind` toggles, zero layout shift on active toggles. | Verified bundled font metrics & tight icon baseline alignment across all 3 viewports. | **9.5 / 10** |
| **Every Interactive Button & Modal** (`components/buttons-states.png`, `02-join-modal-*.png`) | 7.5 / 10 | In `02-join-modal-1280x720.png`, `"Midnight"` color swatch truncated to `"Midnig..."` inside narrow 5-column grid and `"Knit pom-pom beanie + neck..."` clipped; translucent modal/popover allowed chat bleed-through. | Widened `JoinSeatModal` to `max-w-lg`, removed `line-clamp-1` on preset descriptions and `truncate` on color labels, switched backdrop surfaces to opaque `#140D0A`. Zero rounded corners preserved. | **9.5 / 10** |
| **Tapri Scene, Stools & Characters** (`components/tapri-characters.png`, `05-clink-action-*.png`) | 7.5 / 10 | Adjacent Stool 2 & Stool 3 `SIT HERE` SVG plaques touched edge-to-edge; chalkboard `"MASALA"` touched `"₹12"`; green `isMe` dot crowded `"AADESH"`; `sparkFlash` keyframe began at `opacity: 0` so early clink frames missed peak sparkles. | Narrowed `EmptySeatTrigger` plaque width to `32px` with clean horizontal air gap; widened chalkboard slate (`width="52"`, prices shifted to `x=216`); padded nametags; updated `sparkFlash` to flash `opacity: 1` immediately at `0%`. | **9.5 / 10** |
| **Chat Panel & Popovers** (`components/chat-panel.png`, `04-order-popover-*.png`) | 7.5 / 10 | `OrderChaiPopover` at `bg-surface-inset/95` bled underlying chat text through menu items; panel readability needed cleaner separation over night scene. | Upgraded `OrderChaiPopover` to opaque `bg-[#140D0A] w-[276px]` with sharp borders, clear price alignment, `Bhaiya` amber accent strip, and smart scroll lock. | **9.5 / 10** |

---

## Screenshot Verification Paths
- Full-viewport matrix (18 files): `qa/screenshots/0{1..6}-*-{1280x720,1440x900,1920x1080}.png`
- Component crops (5 files):
  - `qa/screenshots/components/logo-header.png`
  - `qa/screenshots/components/radio-player.png`
  - `qa/screenshots/components/chat-panel.png`
  - `qa/screenshots/components/buttons-states.png`
  - `qa/screenshots/components/tapri-characters.png`
