import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');

export interface QaStack {
  apiPort: number;
  webPort: number;
  apiBaseUrl: string;
  wsBaseUrl: string;
  webBaseUrl: string;
  stop: () => Promise<void>;
}

async function waitForUrl(url: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown = null;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for ${url}: ${String(lastErr)}`);
}

async function terminateProcess(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore
      }
      resolve();
    }, 3000);

    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

export async function startQaStack(options: {
  apiPort: number;
  webPort: number;
  maxStalls?: number;
  usePreview?: boolean;
  extraBackendEnv?: Record<string, string>;
}): Promise<QaStack> {
  const { apiPort, webPort, maxStalls = 1, usePreview = false, extraBackendEnv = {} } = options;
  const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
  const wsBaseUrl = `ws://127.0.0.1:${apiPort}`;
  const webBaseUrl = `http://127.0.0.1:${webPort}`;

  const backendEntry = path.join(REPO_ROOT, 'backend', 'src', 'server.ts');
  const tsxBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
  const viteBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'vite');

  const backendLogs: string[] = [];
  const backendProc = spawn(tsxBin, [backendEntry], {
    cwd: path.join(REPO_ROOT, 'backend'),
    env: {
      ...process.env,
      PORT: String(apiPort),
      MAX_STALLS: String(maxStalls),
      STORAGE_MODE: 'memory',
      AI_PROVIDER: 'mock',
      AUTH_PROVIDER: 'guest_jwt',
      ALLOWED_ORIGINS: `${webBaseUrl},http://localhost:${webPort}`,
      ...extraBackendEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProc.stdout?.on('data', (d) => backendLogs.push(d.toString()));
  backendProc.stderr?.on('data', (d) => backendLogs.push(d.toString()));

  try {
    await waitForUrl(`${apiBaseUrl}/health`, 20_000);
  } catch (err) {
    await terminateProcess(backendProc);
    throw new Error(`Backend failed to start:\n${backendLogs.join('')}\n${String(err)}`);
  }

  const viteArgs = usePreview
    ? ['preview', '--port', String(webPort), '--host', '127.0.0.1', '--strictPort']
    : ['--port', String(webPort), '--host', '127.0.0.1', '--strictPort'];

  const frontendLogs: string[] = [];
  const frontendProc = spawn(viteBin, viteArgs, {
    cwd: path.join(REPO_ROOT, 'frontend'),
    env: {
      ...process.env,
      VITE_API_URL: apiBaseUrl,
      VITE_WS_URL: wsBaseUrl,
      VITE_MEDIA_BASE_URL: '/audio',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  frontendProc.stdout?.on('data', (d) => frontendLogs.push(d.toString()));
  frontendProc.stderr?.on('data', (d) => frontendLogs.push(d.toString()));

  try {
    await waitForUrl(webBaseUrl, 20_000);
  } catch (err) {
    await terminateProcess(frontendProc);
    await terminateProcess(backendProc);
    throw new Error(`Frontend failed to start:\n${frontendLogs.join('')}\n${String(err)}`);
  }

  return {
    apiPort,
    webPort,
    apiBaseUrl,
    wsBaseUrl,
    webBaseUrl,
    stop: async () => {
      await terminateProcess(frontendProc);
      await terminateProcess(backendProc);
    },
  };
}
