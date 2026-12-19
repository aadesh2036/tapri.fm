import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { REPO_ROOT, startQaStack, type QaStack } from './helpers.js';

const SCREENSHOTS_DIR = path.join(REPO_ROOT, 'qa', 'screenshots');
const COMPONENTS_DIR = path.join(SCREENSHOTS_DIR, 'components');

const VIEWPORTS = [
  { width: 1280, height: 720, label: '1280x720' },
  { width: 1440, height: 900, label: '1440x900' },
  { width: 1920, height: 1080, label: '1920x1080' },
] as const;

let stack: QaStack;

test.beforeAll(async () => {
  mkdirSync(COMPONENTS_DIR, { recursive: true });
  stack = await startQaStack({
    apiPort: 3012,
    webPort: 4175,
    maxStalls: 2,
  });
});

test.afterAll(async () => {
  await stack?.stop();
});

async function assertViewportLayout(page: import('@playwright/test').Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const header = document.querySelector('main > header')?.getBoundingClientRect();
    const radio = document
      .querySelector('section[aria-label="108.3 FM Radio Player"]')
      ?.getBoundingClientRect();
    const chat = document.querySelector('aside')?.getBoundingClientRect();
    const seats = Array.from(
      document.querySelectorAll('svg#tapri-world-svg g[data-seat-id]')
    ).map((el) => ({
      id: el.getAttribute('data-seat-id'),
      rect: el.getBoundingClientRect(),
    }));

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: doc.scrollWidth,
      scrollHeight: doc.scrollHeight,
      header,
      radio,
      chat,
      seats,
    };
  });

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);

  const boxes = [
    { name: 'header', rect: metrics.header },
    { name: 'radio', rect: metrics.radio },
    { name: 'chat', rect: metrics.chat },
  ];

  for (const box of boxes) {
    expect(box.rect, `${box.name} should be mounted`).toBeTruthy();
    if (!box.rect) continue;
    expect(box.rect.left, `${box.name} left >= 0`).toBeGreaterThanOrEqual(0);
    expect(box.rect.top, `${box.name} top >= 0`).toBeGreaterThanOrEqual(0);
    expect(box.rect.right, `${box.name} right <= innerWidth`).toBeLessThanOrEqual(
      metrics.innerWidth + 1
    );
    expect(box.rect.bottom, `${box.name} bottom <= innerHeight`).toBeLessThanOrEqual(
      metrics.innerHeight + 1
    );
  }

  // Verify header, radio, and chat never collide with each other
  const overlaps = (
    a?: { left: number; top: number; right: number; bottom: number },
    b?: { left: number; top: number; right: number; bottom: number }
  ) => {
    if (!a || !b) return false;
    return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  };

  expect(overlaps(metrics.header, metrics.radio)).toBe(false);
  expect(overlaps(metrics.header, metrics.chat)).toBe(false);
  expect(overlaps(metrics.radio, metrics.chat)).toBe(false);

  // Verify all 4 stools stay inside visible viewport and don't collide with chat
  expect(metrics.seats.length).toBe(4);
  for (const seat of metrics.seats) {
    expect(seat.rect.left).toBeGreaterThanOrEqual(0);
    expect(seat.rect.right).toBeLessThanOrEqual(metrics.innerWidth);
    expect(overlaps(seat.rect, metrics.chat)).toBe(false);
  }
}

async function sitUser(
  page: import('@playwright/test').Page,
  seatId: 1 | 2 | 3 | 4,
  nickname: string,
  presetIndex: number,
  colorIndex: number
): Promise<void> {
  await page.locator(`svg#tapri-world-svg g[data-seat-id="${seatId}"]`).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nickname').fill(nickname);

  const buttons = dialog.locator('button[aria-pressed]');
  // First 4 aria-pressed buttons are presets; next 5 are jacket colors
  await buttons.nth(presetIndex).click();
  await buttons.nth(4 + colorIndex).click();
  await dialog.getByRole('button', { name: 'Pull Up Stool' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('Suite B — Visual Screening, Component Crops & Animation Liveness', () => {
  test('captures 6 UI states across 3 viewports, component crops, and animation liveness', async ({
    browser,
  }) => {
    const errors: string[] = [];

    // Spin up 3 helper seated contexts for a lively 4-character full stall!
    const helper1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const helper2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const helper3 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const mainCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const soloCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    try {
      const mainPage = await mainCtx.newPage();
      mainPage.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      mainPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          errors.push(`console.error: ${msg.text()}`);
        }
      });

      // 0) Animated Landing Hero across all 3 viewports
      await mainPage.goto(stack.webBaseUrl);
      await expect(mainPage.getByTestId('landing-overlay')).toBeVisible();

      const landingAnimState = await mainPage.evaluate(() => {
        return ['.anim-ember-a', '.anim-hero-in', '.anim-sign-pulse', '.anim-steam'].map((sel) => {
          const el = document.querySelector(sel);
          const style = el ? getComputedStyle(el) : null;
          return { sel, found: Boolean(el), animationName: style?.animationName ?? 'missing' };
        });
      });
      for (const item of landingAnimState) {
        expect(item.found, `landing ${item.sel} should exist`).toBe(true);
        expect(item.animationName, `landing ${item.sel} should animate`).not.toBe('none');
      }

      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await mainPage.waitForTimeout(450);
        const overflow = await mainPage.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
          sh: document.documentElement.scrollHeight,
          ih: window.innerHeight,
        }));
        expect(overflow.sw).toBeLessThanOrEqual(overflow.iw);
        expect(overflow.sh).toBeLessThanOrEqual(overflow.ih);
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `00-landing-page-${vp.label}.png`),
        });
      }

      await mainPage.getByTestId('enter-public-btn').click();
      await expect(mainPage.getByTestId('landing-overlay')).toBeHidden();

      // 1) Initial load screenshots across all 3 viewports
      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await expect(mainPage.locator('main[data-tapri-mode="STALL"]')).toBeVisible();
        await mainPage.waitForTimeout(450);
        await assertViewportLayout(mainPage);
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `01-initial-load-${vp.label}.png`),
        });
      }

      // 2) Join modal + Live Character Preview screenshots across all 3 viewports
      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await mainPage.locator('svg#tapri-world-svg g[data-seat-id="4"]').click();
        const dialog = mainPage.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const preview = dialog.getByTestId('character-live-preview');
        await expect(preview).toBeVisible();
        if (vp.label === '1280x720') {
          const beforeBuf = await preview.locator('svg').screenshot();
          await dialog.locator('button[aria-pressed]').nth(2).click();
          await dialog.locator('button[aria-pressed]').nth(6).click();
          const afterBuf = await preview.locator('svg').screenshot();
          expect(Buffer.compare(beforeBuf, afterBuf)).not.toBe(0);
        }
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `02-join-modal-${vp.label}.png`),
        });
        await mainPage.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }

      // Populate full 4-character stall across 4 distinct presets & colors
      const h1 = await helper1.newPage();
      const h2 = await helper2.newPage();
      const h3 = await helper3.newPage();
      await Promise.all([
        h1.goto(stack.webBaseUrl),
        h2.goto(stack.webBaseUrl),
        h3.goto(stack.webBaseUrl),
      ]);
      await Promise.all([
        h1.getByTestId('enter-public-btn').click(),
        h2.getByTestId('enter-public-btn').click(),
        h3.getByTestId('enter-public-btn').click(),
      ]);

      await sitUser(h1, 2, 'Meera', 2, 3);
      await sitUser(h2, 3, 'Rohan', 3, 2);
      await sitUser(h3, 1, 'Kabir', 0, 1);
      await sitUser(mainPage, 4, 'Aadesh', 1, 0);

      // Give users chai cups + a speech bubble + pet Sheru for rich visual scene
      await h3.getByRole('button', { name: 'Order Chai' }).click();
      await h3.getByRole('menuitem', { name: /Adrak Chai/i }).click();
      await h1.getByRole('button', { name: 'Order Chai' }).click();
      await h1.getByRole('menuitem', { name: /Masala Chai/i }).click();
      await h2.getByRole('button', { name: 'Order Chai' }).click();
      await h2.getByRole('menuitem', { name: /Bun Maska/i }).click();
      await mainPage.getByRole('button', { name: 'Order Chai' }).click();
      await mainPage.getByRole('menuitem', { name: /Kadak Cutting/i }).click();

      // Send a message so a speech bubble renders above seat 4
      await mainPage.getByLabel('Message input').fill('2 AM Kadak Adda vibes!');
      await mainPage.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(mainPage.getByText('2 AM Kadak Adda vibes!')).toBeVisible();

      // Ensure radio equalizer is playing for component & animation checks
      const playBtn = mainPage.getByRole('button', { name: /Play 108\.3 FM/i });
      if (await playBtn.isVisible().catch(() => false)) {
        await playBtn.click();
      }

      // 3) Full seated stall across all 3 viewports
      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await mainPage.waitForTimeout(250);
        await assertViewportLayout(mainPage);
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `03-seated-full-stall-${vp.label}.png`),
        });
      }

      // 4) Order Chai popover open across all 3 viewports
      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await mainPage.getByRole('button', { name: 'Order Chai' }).click();
        await expect(mainPage.getByRole('menu')).toBeVisible();
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `04-order-popover-${vp.label}.png`),
        });
        await mainPage.keyboard.press('Escape');
      }

      // 5) Clink action mid-sparkle across all 3 viewports
      for (const vp of VIEWPORTS) {
        await mainPage.setViewportSize({ width: vp.width, height: vp.height });
        await mainPage.getByRole('button', { name: 'Clink Cups' }).click();
        await expect(mainPage.locator('#clink-sparkle-layer')).toBeVisible();
        await mainPage.waitForTimeout(180);
        await mainPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `05-clink-action-${vp.label}.png`),
        });
        await mainPage.waitForTimeout(1150);
      }

      // Component-level element crops at 1440x900
      await mainPage.setViewportSize({ width: 1440, height: 900 });
      await mainPage.locator('main > header').screenshot({
        path: path.join(COMPONENTS_DIR, 'logo-header.png'),
      });
      await mainPage
        .locator('section[aria-label="108.3 FM Radio Player"]')
        .screenshot({
          path: path.join(COMPONENTS_DIR, 'radio-player.png'),
        });
      await mainPage.locator('aside').screenshot({
        path: path.join(COMPONENTS_DIR, 'chat-panel.png'),
      });
      // Capture hover + focus-visible states on action buttons
      await mainPage.getByRole('button', { name: 'Clink Cups' }).focus();
      await mainPage.getByRole('button', { name: 'Order Chai' }).hover();
      await mainPage.locator('aside form ~ div').screenshot({
        path: path.join(COMPONENTS_DIR, 'buttons-states.png'),
      });

      // Crop around the pixel tapri stall & characters
      const svgBox = await mainPage.locator('#tapri-world-svg').boundingBox();
      if (svgBox) {
        await mainPage.screenshot({
          path: path.join(COMPONENTS_DIR, 'tapri-characters.png'),
          clip: {
            x: Math.round(svgBox.width * 0.12),
            y: Math.round(svgBox.height * 0.28),
            width: Math.round(svgBox.width * 0.5),
            height: Math.round(svgBox.height * 0.62),
          },
        });
      }

      // Animation liveness verification (CSS computed animationName + 600ms frame delta)
      const animState = await mainPage.evaluate(() => {
        const selectors = [
          '.anim-steam',
          '.anim-truck',
          '.anim-stove',
          '.anim-bulb',
          '.eq-bar-1',
        ];
        return selectors.map((sel) => {
          const el = document.querySelector(sel);
          const style = el ? getComputedStyle(el) : null;
          return {
            selector: sel,
            found: Boolean(el),
            animationName: style?.animationName ?? 'missing',
          };
        });
      });

      for (const item of animState) {
        expect(item.found, `${item.selector} should exist`).toBe(true);
        expect(item.animationName, `${item.selector} should animate`).not.toBe('none');
      }

      const frame1 = await mainPage.locator('#tapri-world-svg').screenshot();
      await mainPage.waitForTimeout(650);
      const frame2 = await mainPage.locator('#tapri-world-svg').screenshot();
      expect(Buffer.compare(frame1, frame2)).not.toBe(0);

      // 6) Solo Overflow screenshots across all 3 viewports
      const soloPage = await soloCtx.newPage();
      soloPage.on('pageerror', (err) => errors.push(`solo pageerror: ${err.message}`));
      await soloPage.goto(`${stack.webBaseUrl}?mode=solo`);
      await soloPage.getByTestId('enter-public-btn').click();
      await expect(soloPage.locator('main[data-tapri-mode="SOLO_COUNTER"]')).toBeVisible();
      await expect(soloPage.getByText('SOLO COUNTER • ALL STALLS FULL')).toBeVisible();

      for (const vp of VIEWPORTS) {
        await soloPage.setViewportSize({ width: vp.width, height: vp.height });
        await soloPage.waitForTimeout(250);
        await assertViewportLayout(soloPage);
        await soloPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `06-solo-overflow-${vp.label}.png`),
        });
      }

      // 7) Private Invite Lobby screenshot at 1280x720
      const privPage = await soloCtx.newPage();
      await privPage.setViewportSize({ width: 1280, height: 720 });
      await privPage.goto(stack.webBaseUrl);
      await privPage.getByLabel('Private stall name').fill('2AM Squad');
      await privPage.getByTestId('host-private-btn').click();
      await expect(privPage.locator('main[data-private="true"]')).toBeVisible();
      await expect(privPage.getByTestId('copy-invite-btn')).toBeVisible();
      await sitUser(privPage, 1, 'Host', 0, 0);
      await privPage.waitForTimeout(250);
      await assertViewportLayout(privPage);
      await privPage.screenshot({
        path: path.join(SCREENSHOTS_DIR, '07-private-invite-lobby-1280x720.png'),
      });

      // 8) 16-Track Bollywood + Lo-Fi Beats Playlist Popover test & screenshot at 1280x720
      const playlistBtn = privPage.getByTestId('radio-playlist-btn');
      await expect(playlistBtn).toHaveText(/\/16\s*▾$/);
      await playlistBtn.click();
      const playlistMenu = privPage.getByRole('menu', { name: '108.3 FM Playlist' });
      await expect(playlistMenu).toBeVisible();
      await expect(playlistMenu.getByRole('menuitem')).toHaveCount(16);
      await privPage.screenshot({
        path: path.join(SCREENSHOTS_DIR, '10-playlist-menu-1280x720.png'),
      });
      await playlistMenu.getByRole('menuitem', { name: /Candlelit at 70 BPM/i }).click();
      await expect(privPage.getByText('Candlelit at 70 BPM')).toBeVisible();
      const maybePlayBtn = privPage.getByRole('button', { name: 'Play 108.3 FM' });
      if (await maybePlayBtn.isVisible().catch(() => false)) {
        await maybePlayBtn.click();
      }
      await expect(privPage.getByText('LIVE', { exact: true })).toBeVisible();
      await privPage.close();

      // 9) Mobile Portrait Responsive Screening (390x844)
      const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        const mobilePage = await mobileCtx.newPage();
        mobilePage.on('pageerror', (err) => errors.push(`mobile pageerror: ${err.message}`));
        await mobilePage.goto(stack.webBaseUrl);
        await expect(mobilePage.getByTestId('landing-overlay')).toBeVisible();
        await mobilePage.waitForTimeout(300);
        const mobileLandingOverflow = await mobilePage.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
        }));
        expect(mobileLandingOverflow.sw).toBeLessThanOrEqual(mobileLandingOverflow.iw);
        await mobilePage.screenshot({
          path: path.join(SCREENSHOTS_DIR, '08-mobile-landing-390x844.png'),
        });

        await mobilePage.getByTestId('enter-public-btn').click();
        await expect(mobilePage.locator('main[data-tapri-mode="STALL"]')).toBeVisible();
        await mobilePage.waitForTimeout(450);

        const mobileMetrics = await mobilePage.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
          sh: document.documentElement.scrollHeight,
          ih: window.innerHeight,
          header: document.querySelector('main > header')?.getBoundingClientRect(),
          radio: document
            .querySelector('section[aria-label="108.3 FM Radio Player"]')
            ?.getBoundingClientRect(),
          chat: document.querySelector('aside')?.getBoundingClientRect(),
          seat4: document
            .querySelector('svg#tapri-world-svg g[data-seat-id="4"]')
            ?.getBoundingClientRect(),
        }));
        expect(mobileMetrics.sw).toBeLessThanOrEqual(mobileMetrics.iw);
        expect(mobileMetrics.sh).toBeLessThanOrEqual(mobileMetrics.ih);
        expect(mobileMetrics.header?.bottom ?? 999).toBeLessThanOrEqual(
          (mobileMetrics.radio?.top ?? 0) + 4
        );
        expect(mobileMetrics.seat4?.left ?? -1).toBeGreaterThanOrEqual(0);
        expect(mobileMetrics.seat4?.right ?? 999).toBeLessThanOrEqual(mobileMetrics.iw);

        await mobilePage.screenshot({
          path: path.join(SCREENSHOTS_DIR, '08-mobile-portrait-390x844.png'),
        });

        await mobilePage.locator('svg#tapri-world-svg g[data-seat-id="4"]').click();
        await expect(mobilePage.getByRole('dialog')).toBeVisible();
        await expect(mobilePage.getByTestId('character-live-preview')).toBeVisible();
        await mobilePage.screenshot({
          path: path.join(SCREENSHOTS_DIR, '09-mobile-join-modal-390x844.png'),
        });
        await mobilePage.keyboard.press('Escape');
      } finally {
        await mobileCtx.close().catch(() => undefined);
      }

      expect(errors).toEqual([]);
    } finally {
      await helper1.close().catch(() => undefined);
      await helper2.close().catch(() => undefined);
      await helper3.close().catch(() => undefined);
      await mainCtx.close().catch(() => undefined);
      await soloCtx.close().catch(() => undefined);
    }
  });
});
