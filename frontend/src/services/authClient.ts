import type { CustomLobbySummary, LobbyOverviewPayload } from '../../../shared/protocol';

const AUTH_SESSION_STORAGE_KEY = 'tapri_auth_session_v2';
const TAB_GUARD_CHANNEL_NAME = 'tapri_tab_guard_v1';
const SESSION_EXPIRY_SKEW_MS = 15_000;
const TAB_PROBE_WAIT_MS = 50;

export type AuthRole = 'guest' | 'verified';

export interface AuthSession {
  accessToken: string;
  userId: string;
  nickname: string;
  role?: AuthRole;
  expiresAtMs: number;
  isNewUser?: boolean;
  loginCount?: number;
}

export class AuthClientError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AuthClientError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface WsTicketResult {
  ticket: string;
  session: AuthSession;
  expiresAtMs?: number;
}

type TabGuardMessage =
  | {
      type: 'PROBE';
      userId: string;
      accessToken: string;
      fromNonce: string;
    }
  | {
      type: 'IN_USE';
      userId: string;
      accessToken: string;
      ownerNonce: string;
    };

function createNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const TAB_INSTANCE_NONCE = createNonce();

let fallbackInMemorySession: AuthSession | null = null;
let tabGuardChannel: BroadcastChannel | null = null;
let tabGuardPromise: Promise<void> | null = null;
let inflightSessionPromise: Promise<AuthSession> | null = null;

/**
 * Resolves the HTTP API base URL from VITE_API_URL or derives http(s):// from VITE_WS_URL,
 * defaulting to http://localhost:3001.
 */
export function resolveApiBaseUrl(wsUrlOverride?: string): string {
  const envApi = import.meta.env.VITE_API_URL?.trim();
  if (envApi) {
    return envApi.replace(/\/+$/, '');
  }

  const rawWs = (wsUrlOverride ?? import.meta.env.VITE_WS_URL ?? '').trim();
  if (rawWs) {
    const httpLike = rawWs
      .replace(/^wss:\/\//i, 'https://')
      .replace(/^ws:\/\//i, 'http://')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '');

    try {
      const parsed = new URL(httpLike);
      if (parsed.pathname === '/ws') {
        return parsed.origin;
      }
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${cleanPath}`;
    } catch {
      return httpLike;
    }
  }

  return 'http://localhost:3001';
}

function isValidAuthSessionShape(value: unknown): value is AuthSession {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.accessToken === 'string' &&
    candidate.accessToken.length > 0 &&
    typeof candidate.userId === 'string' &&
    candidate.userId.length > 0 &&
    typeof candidate.nickname === 'string' &&
    typeof candidate.expiresAtMs === 'number' &&
    Number.isFinite(candidate.expiresAtMs) &&
    (candidate.role === undefined ||
      candidate.role === 'guest' ||
      candidate.role === 'verified')
  );
}

function isSessionExpired(session: AuthSession): boolean {
  return Date.now() >= session.expiresAtMs - SESSION_EXPIRY_SKEW_MS;
}

function readRawStoredAuthSession(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidAuthSessionShape(parsed) ? parsed : null;
  } catch {
    return fallbackInMemorySession;
  }
}

function writeStoredAuthSession(session: AuthSession): void {
  fallbackInMemorySession = session;
  try {
    window.sessionStorage.setItem(
      AUTH_SESSION_STORAGE_KEY,
      JSON.stringify(session)
    );
  } catch {
    // Fallback remains in memory for restricted environments
  }
}

export function clearAuthSession(): void {
  fallbackInMemorySession = null;
  try {
    window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getStoredAuthSession(): AuthSession | null {
  const stored = readRawStoredAuthSession();
  if (!stored || isSessionExpired(stored)) {
    return null;
  }
  return stored;
}

/**
 * Initializes the per-tab BroadcastChannel('tapri_tab_guard_v1') listener and checks if a
 * browser "Duplicate Tab" cloned another live tab's sessionStorage.
 */
export function mountAuthTabGuard(): Promise<void> {
  if (tabGuardPromise) {
    return tabGuardPromise;
  }

  tabGuardPromise = new Promise<void>((resolve) => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
      resolve();
      return;
    }

    try {
      const channel = new BroadcastChannel(TAB_GUARD_CHANNEL_NAME);
      tabGuardChannel = channel;

      const existing = readRawStoredAuthSession();
      let settled = false;
      let timerId: number | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        resolve();
      };

      channel.onmessage = (event: MessageEvent<TabGuardMessage>) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'PROBE' && msg.fromNonce !== TAB_INSTANCE_NONCE) {
          const current = readRawStoredAuthSession();
          if (
            current &&
            (current.userId === msg.userId || current.accessToken === msg.accessToken)
          ) {
            channel.postMessage({
              type: 'IN_USE',
              userId: current.userId,
              accessToken: current.accessToken,
              ownerNonce: TAB_INSTANCE_NONCE,
            } satisfies TabGuardMessage);
          }
          return;
        }

        if (
          msg.type === 'IN_USE' &&
          msg.ownerNonce !== TAB_INSTANCE_NONCE &&
          !settled
        ) {
          const current = readRawStoredAuthSession();
          if (
            current &&
            (current.userId === msg.userId || current.accessToken === msg.accessToken)
          ) {
            clearAuthSession();
            try {
              window.sessionStorage.removeItem('tapri_tab_client_id');
            } catch {
              // Ignore storage access errors
            }
            finish();
          }
        }
      };

      if (!existing) {
        finish();
        return;
      }

      channel.postMessage({
        type: 'PROBE',
        userId: existing.userId,
        accessToken: existing.accessToken,
        fromNonce: TAB_INSTANCE_NONCE,
      } satisfies TabGuardMessage);

      timerId = window.setTimeout(finish, TAB_PROBE_WAIT_MS);
    } catch {
      resolve();
    }
  });

  return tabGuardPromise;
}

export function disposeAuthTabGuardForTests(): void {
  if (tabGuardChannel) {
    tabGuardChannel.close();
    tabGuardChannel = null;
  }
  tabGuardPromise = null;
}

async function parseAuthError(response: Response, fallbackPrefix: string): Promise<AuthClientError> {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const code =
    typeof data.error === 'string' && data.error.trim()
      ? data.error.trim()
      : `HTTP_${response.status}`;
  const message =
    typeof data.message === 'string' && data.message.trim()
      ? data.message.trim()
      : `${fallbackPrefix} (${response.status})`;
  return new AuthClientError(response.status, code, message);
}

function parseSessionPayload(data: Record<string, unknown>, defaultRole: AuthRole): AuthSession {
  const accessToken =
    typeof data.accessToken === 'string' ? data.accessToken.trim() : '';
  const userId = typeof data.userId === 'string' ? data.userId.trim() : '';
  const nickname =
    typeof data.nickname === 'string' && data.nickname.trim().length > 0
      ? data.nickname.trim()
      : 'NightOwl';
  const role: AuthRole =
    data.role === 'verified' || data.role === 'guest' ? data.role : defaultRole;

  let expiresAtMs: number;
  if (typeof data.expiresAtMs === 'number' && Number.isFinite(data.expiresAtMs)) {
    expiresAtMs = data.expiresAtMs;
  } else if (
    typeof data.expiresInSec === 'number' &&
    Number.isFinite(data.expiresInSec)
  ) {
    expiresAtMs = Date.now() + data.expiresInSec * 1000;
  } else if (typeof data.expiresIn === 'number' && Number.isFinite(data.expiresIn)) {
    expiresAtMs = Date.now() + data.expiresIn * 1000;
  } else {
    expiresAtMs = Date.now() + 6 * 60 * 60 * 1000;
  }

  if (!accessToken || !userId) {
    throw new AuthClientError(500, 'INVALID_AUTH_PAYLOAD', 'Auth session response missing token or userId');
  }

  return {
    accessToken,
    userId,
    nickname,
    role,
    expiresAtMs,
    ...(typeof data.isNewUser === 'boolean' ? { isNewUser: data.isNewUser } : {}),
    ...(typeof data.loginCount === 'number' ? { loginCount: data.loginCount } : {}),
  };
}

async function createFreshAuthSession(apiBaseUrl: string): Promise<AuthSession> {
  const response = await fetch(`${apiBaseUrl}/api/auth/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw await parseAuthError(response, 'Auth session failed');
  }

  const data = (await response.json()) as Record<string, unknown>;
  const session = parseSessionPayload(data, 'guest');
  writeStoredAuthSession(session);
  return session;
}

export async function loginWithHandlePasscodeRequest(
  params: { handle: string; passcode: string },
  apiBaseUrlOverride?: string
): Promise<AuthSession> {
  await mountAuthTabGuard();
  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${apiBaseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      handle: params.handle,
      passcode: params.passcode,
    }),
  });

  if (!response.ok) {
    throw await parseAuthError(response, 'Login failed');
  }

  const data = (await response.json()) as Record<string, unknown>;
  const session = parseSessionPayload(data, 'verified');
  writeStoredAuthSession(session);
  return session;
}

export async function fetchAuthMe(
  apiBaseUrlOverride?: string
): Promise<AuthSession | null> {
  await mountAuthTabGuard();
  const stored = getStoredAuthSession();
  if (!stored) return null;

  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  try {
    const res = await fetch(`${apiBaseUrl}/api/auth/me`, {
      headers: {
        Authorization: `Bearer ${stored.accessToken}`,
      },
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 401 || res.status === 403) {
      clearAuthSession();
      return null;
    }
    if (!res.ok) {
      return stored;
    }
    const data = (await res.json()) as Record<string, unknown>;
    const updated: AuthSession = {
      ...stored,
      userId: typeof data.userId === 'string' && data.userId ? data.userId : stored.userId,
      nickname:
        typeof data.nickname === 'string' && data.nickname ? data.nickname : stored.nickname,
      role:
        data.role === 'verified' || data.role === 'guest' ? data.role : stored.role,
      expiresAtMs:
        typeof data.expiresAtMs === 'number' && Number.isFinite(data.expiresAtMs)
          ? data.expiresAtMs
          : stored.expiresAtMs,
    };
    writeStoredAuthSession(updated);
    return updated;
  } catch {
    return stored;
  }
}

export function logoutAuthSession(): void {
  clearAuthSession();
}

/**
 * Returns a valid per-tab session from sessionStorage or requests a fresh one from
 * POST /api/auth/session.
 */
export async function ensureAuthSession(options?: {
  forceRefresh?: boolean;
  apiBaseUrl?: string;
}): Promise<AuthSession> {
  await mountAuthTabGuard();

  const forceRefresh = options?.forceRefresh ?? false;
  if (!forceRefresh) {
    const existing = getStoredAuthSession();
    if (existing) {
      return existing;
    }
  }

  if (inflightSessionPromise && !forceRefresh) {
    return inflightSessionPromise;
  }

  const apiBaseUrl = (options?.apiBaseUrl ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  const promise = createFreshAuthSession(apiBaseUrl).finally(() => {
    if (inflightSessionPromise === promise) {
      inflightSessionPromise = null;
    }
  });
  inflightSessionPromise = promise;
  return promise;
}

async function postWsTicket(
  apiBaseUrl: string,
  accessToken: string,
  stallHint?: string,
  modeHint?: string
): Promise<Response> {
  const payload: Record<string, string> = {};
  if (stallHint) {
    payload.stallHint = stallHint;
    payload.stall = stallHint;
  }
  if (modeHint) {
    payload.modeHint = modeHint;
    payload.mode = modeHint;
  }

  return fetch(`${apiBaseUrl}/api/auth/ws-ticket`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

/**
 * Acquires a single-use 30s WebSocket ticket from POST /api/auth/ws-ticket.
 * Automatically clears sessionStorage and re-authenticates once if the server returns 401.
 */
export async function fetchWsTicket(
  stallHint?: string,
  modeHint?: string,
  apiBaseUrlOverride?: string
): Promise<WsTicketResult> {
  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  let session = await ensureAuthSession({ apiBaseUrl });

  let response = await postWsTicket(
    apiBaseUrl,
    session.accessToken,
    stallHint,
    modeHint
  );

  if (response.status === 401) {
    clearAuthSession();
    session = await ensureAuthSession({ forceRefresh: true, apiBaseUrl });
    response = await postWsTicket(
      apiBaseUrl,
      session.accessToken,
      stallHint,
      modeHint
    );
  }

  if (!response.ok) {
    throw await parseAuthError(response, 'WS ticket request failed');
  }

  const data = (await response.json()) as Record<string, unknown>;
  const ticket =
    typeof data.ticket === 'string'
      ? data.ticket.trim()
      : typeof data.wsTicket === 'string'
        ? data.wsTicket.trim()
        : '';

  if (!ticket) {
    throw new Error('WS ticket response missing ticket');
  }

  const expiresAtMs =
    typeof data.expiresAtMs === 'number' && Number.isFinite(data.expiresAtMs)
      ? data.expiresAtMs
      : undefined;

  return {
    ticket,
    session,
    expiresAtMs,
  };
}

export async function fetchLobbyOverview(
  apiBaseUrlOverride?: string
): Promise<LobbyOverviewPayload | null> {
  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  try {
    const res = await fetch(`${apiBaseUrl}/api/lobbies/overview`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.json()) as LobbyOverviewPayload;
  } catch {
    return null;
  }
}

export async function fetchCustomLobbyPreview(
  code: string,
  apiBaseUrlOverride?: string
): Promise<CustomLobbySummary | null> {
  const cleanCode = code.trim();
  if (!cleanCode) return null;
  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  try {
    const res = await fetch(
      `${apiBaseUrl}/api/lobbies/custom?code=${encodeURIComponent(cleanCode)}`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    return (await res.json()) as CustomLobbySummary;
  } catch {
    return null;
  }
}

export async function createCustomLobbyRequest(
  params?: { name?: string; code?: string },
  apiBaseUrlOverride?: string
): Promise<CustomLobbySummary> {
  const apiBaseUrl = (apiBaseUrlOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  const res = await fetch(`${apiBaseUrl}/api/lobbies/custom`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...(params?.name ? { name: params.name } : {}),
      ...(params?.code ? { code: params.code } : {}),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof data.message === 'string' && data.message.trim()
        ? data.message
        : `Failed to create private lobby (${res.status})`;
    throw new Error(msg);
  }

  return data as unknown as CustomLobbySummary;
}
