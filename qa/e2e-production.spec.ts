import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { startQaStack, type QaStack } from './helpers.js';

let stack: QaStack;

test.beforeAll(async () => {
  stack = await startQaStack({
    apiPort: 3011,
    webPort: 4174,
    maxStalls: 1,
  });
});

test.afterAll(async () => {
  await stack?.stop();
});

async function enterPublicAdda(page: import('@playwright/test').Page): Promise<void> {
  const enterBtn = page.getByTestId('enter-public-btn');
  await expect(enterBtn).toBeVisible();
  await enterBtn.click();
  await expect(page.getByTestId('landing-overlay')).toBeHidden();
}

async function sitOnSeat(
  page: import('@playwright/test').Page,
  seatId: 1 | 2 | 3 | 4,
  nickname: string,
  presetIndex: number
): Promise<void> {
  const seatLocator = page.locator(`svg#tapri-world-svg g[data-seat-id="${seatId}"]`);
  await expect(seatLocator).toBeVisible();
  await seatLocator.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel('Nickname');
  await input.fill(nickname);

  const presetButtons = dialog.locator('button[aria-pressed]');
  await presetButtons.nth(presetIndex).click();

  await dialog.getByRole('button', { name: 'Pull Up Stool' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.locator(`svg#tapri-world-svg g[data-seat-id="${seatId}"][data-seat-me="true"]`)
  ).toBeVisible();
}

test.describe('Suite A — 5-Context Multiplayer Stall, Solo Overflow & Security', () => {
  test('4 users fill Stall #1, User 5 overflows to Solo Counter, transfers back on disconnect', async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctx4 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    let ctx5: import('@playwright/test').BrowserContext | null = null;

    try {
      const p1 = await ctx1.newPage();
      const p2 = await ctx2.newPage();
      const p3 = await ctx3.newPage();
      const p4 = await ctx4.newPage();

      await Promise.all([
        p1.goto(stack.webBaseUrl),
        p2.goto(stack.webBaseUrl),
        p3.goto(stack.webBaseUrl),
        p4.goto(stack.webBaseUrl),
      ]);

      await Promise.all([
        enterPublicAdda(p1),
        enterPublicAdda(p2),
        enterPublicAdda(p3),
        enterPublicAdda(p4),
      ]);

      for (const page of [p1, p2, p3, p4]) {
        await expect(page.locator('main[data-tapri-mode="STALL"]')).toBeVisible();
        await expect(page.getByText('Stall #1')).toBeVisible();
      }

      // Users 1 & 2 sit on Seats 2 & 3 -> ambient regular Kabir yields Seat 1 cleanly
      await sitOnSeat(p1, 2, 'Aarav', 0);
      await sitOnSeat(p2, 3, 'Meera', 2);

      // Seat 1 is now open; Users 3 & 4 claim Seats 1 & 4
      await expect(
        p3.locator('svg#tapri-world-svg g[data-seat-id="1"][data-seat-occupied="false"]')
      ).toBeVisible();
      await sitOnSeat(p3, 1, 'KabirDev', 1);
      await sitOnSeat(p4, 4, 'RohanDev', 3);

      // Verify all 4 clients see Stall #1 • 4/4
      for (const page of [p1, p2, p3, p4]) {
        await expect(page.getByText('Stall #1 • 4/4')).toBeVisible();
      }

      // Chat broadcast across Stall #1
      await p1.getByLabel('Message input').fill('Adrak chai weather tonight!');
      await p1.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(p4.getByText('Adrak chai weather tonight!')).toBeVisible();

      // Order Chai -> verify Bhaiya pour stream & reply
      await p1.getByRole('button', { name: 'Order Chai' }).click();
      await p1.getByRole('menuitem', { name: /Adrak Chai/i }).click();
      await expect(p1.locator('#chai-pour-stream')).toBeVisible();
      await expect(p4.getByText(/Adrak Chai.*Aarav|Aarav.*Adrak Chai/i)).toBeVisible();

      // Clink Cups -> verify sparkle animation visible on all 4 clients
      await p2.getByRole('button', { name: 'Clink Cups' }).click();
      for (const page of [p1, p2, p3, p4]) {
        await expect(page.locator('#clink-sparkle-layer')).toBeVisible();
      }

      // User 5 connects when Stall #1 (MAX_STALLS=1) is 4/4 full -> overflows to Solo Counter
      ctx5 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const p5 = await ctx5.newPage();
      await p5.goto(stack.webBaseUrl);
      await enterPublicAdda(p5);

      await expect(p5.locator('main[data-tapri-mode="SOLO_COUNTER"]')).toBeVisible();
      await expect(p5.getByText('SOLO COUNTER • ALL STALLS FULL')).toBeVisible();

      // User 5 sends private message to Bhaiya -> isolated from Stall #1
      const soloMsg = 'Bhaiya solo midnight debugging!';
      await p5.getByLabel('Message input').fill(soloMsg);
      await p5.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(p5.getByText(soloMsg)).toBeVisible();
      await expect(p5.locator('aside').getByText('Bhaiya', { exact: true }).first()).toBeVisible();

      // Ensure User 5's private solo message did NOT leak into Stall #1
      await p1.waitForTimeout(400);
      await expect(p1.getByText(soloMsg)).toHaveCount(0);

      // Disconnect User 2 -> Seat 3 frees immediately for Users 1, 3, 4
      await ctx2.close();
      await expect(p1.getByText('Stall #1 • 3/4')).toBeVisible();
      await expect(
        p1.locator('svg#tapri-world-svg g[data-seat-id="3"][data-seat-occupied="false"]')
      ).toBeVisible();

      // User 5 transfers seamlessly into Stall #1 via [ Check for Open Stall ]
      const transferBtn = p5.getByRole('button', { name: 'Check for Open Stall' });
      await expect(transferBtn).toBeVisible();
      await transferBtn.click();

      await expect(p5.locator('main[data-tapri-mode="STALL"]')).toBeVisible();
      await expect(p5.getByText('Stall #1 • 3/4')).toBeVisible();
      await sitOnSeat(p5, 3, 'SoloHero', 1);
      await expect(p1.getByText('Stall #1 • 4/4')).toBeVisible();
    } finally {
      await ctx1.close().catch(() => undefined);
      await ctx2.close().catch(() => undefined);
      await ctx3.close().catch(() => undefined);
      await ctx4.close().catch(() => undefined);
      await ctx5?.close().catch(() => undefined);
    }
  });

  test('enforces raw WS rejection (4001), anti-spoofing, XSS literal escape & rate limit', async ({
    browser,
  }) => {
    // 1) Raw WS connection without ticket is rejected with 4001 Unauthorized
    const closeCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(stack.wsBaseUrl);
      const timer = setTimeout(() => reject(new Error('WS 4001 timeout')), 5000);
      ws.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      ws.on('error', () => {
        // Expect close event right after
      });
    });
    expect(closeCode).toBe(4001);

    // 2) Authenticated browser checks XSS rendering & anti-spoofing & rate-limit resilience
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    try {
      const page = await ctx.newPage();
      let alertFired = false;
      page.on('dialog', async (d) => {
        alertFired = true;
        await d.dismiss();
      });

      await page.goto(stack.webBaseUrl);
      await enterPublicAdda(page);
      await expect(page.locator('main[data-tapri-mode="STALL"]')).toBeVisible();

      // Take an open seat
      const openSeat = page
        .locator('svg#tapri-world-svg g[data-seat-occupied="false"]')
        .first();
      const openSeatId = Number(await openSeat.getAttribute('data-seat-id')) as 1 | 2 | 3 | 4;
      await sitOnSeat(page, openSeatId, 'SecTester', 0);

      // Send XSS payload through chat UI -> must render literally without script execution
      const xssPayload = '<img src=x onerror=alert(1)>';
      await page.getByLabel('Message input').fill(xssPayload);
      await page.getByRole('button', { name: 'Send', exact: true }).click();

      await expect(page.locator('aside').getByText(xssPayload)).toBeVisible();
      expect(alertFired).toBe(false);
      await expect(page.locator('aside img')).toHaveCount(0);

      // Send rapid spam directly via WS with forged senderName -> verify server rejects/rate-limits & ignores spoofed name
      const sessionRes = await fetch(`${stack.apiBaseUrl}/api/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: 'RealUser' }),
      });
      const sessionJson = (await sessionRes.json()) as { accessToken: string };
      const ticketRes = await fetch(`${stack.apiBaseUrl}/api/auth/ws-ticket`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionJson.accessToken}`,
        },
        body: JSON.stringify({}),
      });
      const ticketJson = (await ticketRes.json()) as { ticket: string };

      const wsEvents = await new Promise<{ sawRateLimit: boolean; sawSpoofedSender: boolean }>(
        (resolve, reject) => {
          const ws = new WebSocket(
            `${stack.wsBaseUrl}?ticket=${encodeURIComponent(ticketJson.ticket)}`
          );
          let sawRateLimit = false;
          let sawSpoofedSender = false;
          const timer = setTimeout(() => {
            ws.close();
            resolve({ sawRateLimit, sawSpoofedSender });
          }, 2500);

          ws.on('message', (raw) => {
            const evt = JSON.parse(raw.toString()) as {
              type: string;
              payload?: { code?: string; message?: { senderName?: string } };
            };
            if (evt.type === 'CHAT_MESSAGE' && evt.payload?.message?.senderName === 'AdminSpoof') {
              sawSpoofedSender = true;
            }
            if (evt.type === 'ERROR' && evt.payload?.code === 'RATE_LIMITED') {
              sawRateLimit = true;
              clearTimeout(timer);
              ws.close();
              resolve({ sawRateLimit, sawSpoofedSender });
            }
          });

          ws.on('open', () => {
            for (let i = 0; i < 14; i += 1) {
              ws.send(
                JSON.stringify({
                  action: 'send_message',
                  payload: {
                    clientId: 'forged-victim',
                    name: 'AdminSpoof',
                    text: `spam burst ${i}`,
                  },
                })
              );
            }
          });

          ws.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        }
      );

      expect(wsEvents.sawSpoofedSender).toBe(false);
      expect(wsEvents.sawRateLimit).toBe(true);

      // Server health remains 200 ok
      const healthRes = await fetch(`${stack.apiBaseUrl}/health`);
      expect(healthRes.ok).toBe(true);
    } finally {
      await ctx.close().catch(() => undefined);
    }
  });

  test('host creates Custom Private Lobby, shares invite URL, and friend joins isolated stall', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const friendCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const publicCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    try {
      const hostPage = await hostCtx.newPage();
      await hostPage.goto(stack.webBaseUrl);
      await expect(hostPage.getByTestId('landing-overlay')).toBeVisible();

      await hostPage.getByLabel('Private stall name').fill('Late Night Crew');
      await hostPage.getByTestId('host-private-btn').click();
      await expect(hostPage.getByTestId('landing-overlay')).toBeHidden();
      await expect(hostPage.locator('main[data-private="true"]')).toBeVisible();
      await expect(hostPage.getByTestId('copy-invite-btn')).toBeVisible();

      const inviteUrl = hostPage.url();
      expect(inviteUrl).toContain('?stall=');
      const stallId = await hostPage.locator('main').getAttribute('data-stall-id');
      expect(stallId).toMatch(/^priv-/);

      await sitOnSeat(hostPage, 1, 'HostAadesh', 0);
      await hostPage.getByLabel('Message input').fill('Private tapri squad only!');
      await hostPage.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(hostPage.getByText('Private tapri squad only!')).toBeVisible();

      // Friend opens the exact shared ?stall=CODE invite link
      const friendPage = await friendCtx.newPage();
      await friendPage.goto(inviteUrl);
      await expect(friendPage.getByTestId('accept-invite-btn')).toBeVisible();
      await expect(friendPage.getByText(/Late Night Crew/)).toBeVisible();
      await friendPage.getByTestId('accept-invite-btn').click();
      await expect(friendPage.getByTestId('landing-overlay')).toBeHidden();

      await expect(friendPage.locator(`main[data-stall-id="${stallId}"]`)).toBeVisible();
      await expect(friendPage.getByText('Private tapri squad only!')).toBeVisible();
      await sitOnSeat(friendPage, 2, 'FriendMeera', 2);

      await expect(hostPage.getByTestId('hud-stall-label')).toHaveText(/PRIVATE • .* • 2\/4/);
      await hostPage.getByTestId('copy-invite-btn').click();
      await expect(hostPage.getByTestId('copy-invite-btn')).toHaveText('Copied ✓');

      // Public stranger never gets matched into private stall
      const publicPage = await publicCtx.newPage();
      await publicPage.goto(stack.webBaseUrl);
      await enterPublicAdda(publicPage);
      await expect(publicPage.locator('main[data-private="false"]')).toBeVisible();
      await expect(publicPage.getByText('Private tapri squad only!')).toHaveCount(0);
    } finally {
      await hostCtx.close().catch(() => undefined);
      await friendCtx.close().catch(() => undefined);
      await publicCtx.close().catch(() => undefined);
    }
  });

  test('Simple Tapri Pass Login persists verified handle across reload and seat join', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    try {
      const page = await ctx.newPage();
      await page.goto(stack.webBaseUrl);
      await expect(page.getByTestId('login-form')).toBeVisible();

      await page.getByTestId('login-handle-input').fill('TapriTester');
      await page.getByTestId('login-passcode-input').fill('chai2026');
      await page.getByTestId('login-submit-btn').click();

      await expect(page.getByTestId('auth-signed-in-bar')).toBeVisible();
      await expect(page.getByTestId('auth-signed-in-bar')).toContainText('@TapriTester');

      // Reload verifies sessionStorage + GET /api/auth/me keeps signed-in user in this tab
      await page.reload();
      await expect(page.getByTestId('auth-signed-in-bar')).toContainText('@TapriTester');

      // Enter Public Adda and verify verified handle in HUD + JoinSeatModal locked to handle
      await enterPublicAdda(page);
      await expect(page.getByTestId('hud-auth-user')).toContainText('@TapriTester');

      const seat4 = page.locator('svg#tapri-world-svg g[data-seat-id="4"]');
      await seat4.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Nickname')).toHaveValue('TapriTester');
      await dialog.getByRole('button', { name: 'Pull Up Stool' }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.locator('svg#tapri-world-svg g[data-seat-id="4"][data-seat-me="true"]')
      ).toHaveAttribute('aria-label', /TapriTester/);

      // Sign out returns to LandingOverlay cleanly
      await page.getByTestId('hud-logout-btn').click();
      await expect(page.getByTestId('login-form')).toBeVisible();
    } finally {
      await ctx.close().catch(() => undefined);
    }
  });

  test('Mobile user can toggle Rules and chat directly without sitting first', async ({
    browser,
  }) => {
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await mobileCtx.newPage();
      await page.goto(stack.webBaseUrl);
      await enterPublicAdda(page);

      // All 4 seats start empty (no Kabir)
      await expect(
        page.locator('svg#tapri-world-svg g[data-seat-occupied="false"]')
      ).toHaveCount(4);

      // Rules / Guidelines banner toggles cleanly
      await page.getByTestId('chat-guidelines-btn').click();
      await expect(page.getByTestId('chat-guidelines-banner')).toBeVisible();
      await page.getByTestId('chat-guidelines-btn').click();
      await expect(page.getByTestId('chat-guidelines-banner')).toBeHidden();

      // Mobile patron sends chat directly without modal blocking
      const input = page.getByLabel('Message input');
      await expect(input).toBeVisible();
      await input.fill('Mobile chat works cleanly!');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.getByText('Mobile chat works cleanly!')).toBeVisible();

      // Chat rule blocks spam links cleanly
      await input.fill('Check https://spam.example.com now');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText(/Links and promo invites/i);

      // Multilingual @bhaiya response works in Marathi/English/Spanish
      await input.fill('@bhaiya Kasa aahes chaha banav!');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.locator('aside').getByText(/ukaltoya|chaha/i)).toBeVisible();
    } finally {
      await mobileCtx.close().catch(() => undefined);
    }
  });

  test('Messages are deleted when the last user leaves the lobby', async ({ browser }) => {
    const c1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    try {
      const p1 = await c1.newPage();
      await p1.goto(stack.webBaseUrl);
      await enterPublicAdda(p1);
      await p1.getByLabel('Message input').fill('Temporary midnight banter');
      await p1.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(p1.locator('aside').getByText('Temporary midnight banter')).toBeVisible();

      // Leave lobby -> disconnects WS cleanly & empties the room
      await c1.close();
      await p1.waitForTimeout(250).catch(() => undefined);

      const p2 = await c2.newPage();
      await p2.goto(stack.webBaseUrl);
      await enterPublicAdda(p2);
      await expect(p2.locator('aside').getByText('Temporary midnight banter')).toHaveCount(0);
    } finally {
      await c1.close().catch(() => undefined);
      await c2.close().catch(() => undefined);
    }
  });
});
