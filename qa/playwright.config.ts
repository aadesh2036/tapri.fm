import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const cachedHeadlessShell = path.join(
  os.homedir(),
  '.cache',
  'ms-playwright',
  'chromium_headless_shell-1234',
  'chrome-headless-shell-linux64',
  'chrome-headless-shell'
);

export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  expect: {
    timeout: 12_000,
  },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    headless: true,
    launchOptions: {
      executablePath: existsSync(cachedHeadlessShell) ? cachedHeadlessShell : undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-crash-reporter',
      ],
    },
  },
});
