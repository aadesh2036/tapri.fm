import type { ClientAction, ServerEvent } from '../../../shared/protocol';
import {
  AuthClientError,
  clearAuthSession,
  fetchWsTicket,
  getStoredAuthSession,
  mountAuthTabGuard,
  resolveApiBaseUrl,
} from './authClient';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

const TAB_CLIENT_ID_KEY = 'tapri_tab_client_id';
const HEARTBEAT_INTERVAL_MS = 25000;
const MAX_BACKOFF_MS = 15000;
const BACKOFF_JITTER_MS = 750;
const TICKET_INVALID_CLOSE_CODE = 4001;
const CUSTOM_CODE_INVALID_CLOSE_CODE = 4008;
const PRIVATE_STALL_FULL_CLOSE_CODE = 4009;
const CONN_LIMIT_CLOSE_CODE = 4029;

let fallbackInMemoryClientId: string | null = null;

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tab-${crypto.randomUUID()}`;
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readStoredClientId(): string {
  const authSession = getStoredAuthSession();
  if (authSession?.userId) {
    return authSession.userId;
  }
  try {
    const existing = window.sessionStorage.getItem(TAB_CLIENT_ID_KEY);
    if (existing && existing.trim().length > 0) {
      return existing;
    }
    const created = generateClientId();
    window.sessionStorage.setItem(TAB_CLIENT_ID_KEY, created);
    return created;
  } catch {
    if (!fallbackInMemoryClientId) {
      fallbackInMemoryClientId = generateClientId();
    }
    return fallbackInMemoryClientId;
  }
}

/**
 * Returns a per-tab clientId stored in window.sessionStorage (never localStorage).
 */
export function getOrCreateTabClientId(): string {
  return readStoredClientId();
}

export function readUrlConnectionHints(): { stallHint?: string; modeHint?: string } {
  if (typeof window === 'undefined') return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const stallHint = params.get('stall')?.trim() || undefined;
    const modeHint = params.get('mode')?.trim() || undefined;
    return { stallHint, modeHint };
  } catch {
    return {};
  }
}

export function extractInviteCodeInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let extracted = trimmed;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?stall=')) {
    try {
      const parsed = new URL(trimmed, window.location.origin);
      const param = parsed.searchParams.get('stall')?.trim();
      if (param) {
        extracted = param;
      }
    } catch {
      const match = /[?&]stall=([^&]+)/i.exec(trimmed);
      if (match?.[1]) {
        extracted = decodeURIComponent(match[1]).trim();
      }
    }
  }
  if (/^priv-/i.test(extracted)) {
    extracted = extracted.slice(5);
  }
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,19}$/.test(extracted)
    ? extracted.toUpperCase()
    : null;
}

export interface WsClientHandlers {
  onEvent: (event: ServerEvent) => void;
  onStatusChange: (status: ConnectionStatus) => void;
  onClientIdResolved?: (clientId: string) => void;
  onFatalLobbyError?: (payload: { code: string; message: string }) => void;
}

function isServerEvent(value: unknown): value is ServerEvent {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.type === 'string' && 'payload' in candidate;
}

export class TapriWsClient {
  private clientId: string;
  private readonly wsUrl: string;
  private readonly apiBaseUrl: string;
  private readonly handlers: WsClientHandlers;
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempt = 0;
  private consecutiveTicketRejects = 0;
  private pendingRetryAfterMs: number | null = null;
  private connectSeq = 0;
  private disposed = false;
  private status: ConnectionStatus = 'connecting';
  private overrideHints: { stallHint?: string; modeHint?: string } | null = null;
  private pageHideHandler: (() => void) | null = null;

  constructor(handlers: WsClientHandlers, wsUrl?: string) {
    this.clientId = readStoredClientId();
    const envUrl = import.meta.env.VITE_WS_URL;
    this.wsUrl = (wsUrl ?? (envUrl && envUrl.trim()) ?? 'ws://localhost:3001').trim();
    this.apiBaseUrl = resolveApiBaseUrl(this.wsUrl);
    this.handlers = handlers;
  }

  getClientId(): string {
    return this.clientId;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  connect(hints?: { stallHint?: string; modeHint?: string }): void {
    this.disposed = false;
    if (hints !== undefined) {
      this.overrideHints = hints;
    }
    this.mountPageLeaveGuard();
    this.setStatus('connecting');
    void mountAuthTabGuard();
    void this.openSocket();
  }

  reconnectWithHints(hints: { stallHint?: string; modeHint?: string }): void {
    this.disconnect();
    this.reconnectAttempt = 0;
    this.consecutiveTicketRejects = 0;
    this.pendingRetryAfterMs = null;
    this.overrideHints = hints;
    this.connect(hints);
  }

  disconnect(): void {
    this.disposed = true;
    this.connectSeq += 1;
    this.unmountPageLeaveGuard();
    this.clearTimers();
    if (this.socket) {
      if (this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(
            JSON.stringify({ action: 'leave_lobby', payload: { clientId: this.clientId } })
          );
        } catch {
          // Ignore send failure during teardown
        }
      }
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      if (
        this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING
      ) {
        this.socket.close(1000, 'client_disconnect');
      }
      this.socket = null;
    }
  }

  private mountPageLeaveGuard(): void {
    if (typeof window === 'undefined' || this.pageHideHandler) return;
    this.pageHideHandler = () => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(
            JSON.stringify({ action: 'leave_lobby', payload: { clientId: this.clientId } })
          );
        } catch {
          // Ignore unload send failures
        }
        try {
          this.socket.close(1000, 'page_leave');
        } catch {
          // Ignore unload close errors
        }
      }
    };
    window.addEventListener('pagehide', this.pageHideHandler);
  }

  private unmountPageLeaveGuard(): void {
    if (typeof window !== 'undefined' && this.pageHideHandler) {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
  }

  send(action: ClientAction): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.socket.send(JSON.stringify(action));
    return true;
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onStatusChange(next);
  }

  private buildSocketUrl(
    ticket: string,
    stallHint?: string,
    modeHint?: string
  ): string {
    const sep = this.wsUrl.includes('?') ? '&' : '?';
    let url = `${this.wsUrl}${sep}ticket=${encodeURIComponent(ticket)}`;
    if (stallHint) {
      url += `&stall=${encodeURIComponent(stallHint)}`;
    }
    if (modeHint) {
      url += `&mode=${encodeURIComponent(modeHint)}`;
    }
    return url;
  }

  private async openSocket(): Promise<void> {
    if (this.disposed) return;
    const seq = ++this.connectSeq;
    const urlHints = readUrlConnectionHints();
    const stallHint =
      this.overrideHints !== null ? this.overrideHints.stallHint : urlHints.stallHint;
    const modeHint =
      this.overrideHints !== null ? this.overrideHints.modeHint : urlHints.modeHint;

    try {
      const ticketResult = await fetchWsTicket(
        stallHint,
        modeHint,
        this.apiBaseUrl
      );

      if (this.disposed || seq !== this.connectSeq) return;

      this.clientId = ticketResult.session.userId;
      this.handlers.onClientIdResolved?.(this.clientId);

      const socketUrl = this.buildSocketUrl(
        ticketResult.ticket,
        stallHint,
        modeHint
      );
      const ws = new WebSocket(socketUrl);
      this.socket = ws;

      ws.onopen = () => {
        if (this.disposed || this.socket !== ws) return;
        this.reconnectAttempt = 0;
        this.consecutiveTicketRejects = 0;
        this.pendingRetryAfterMs = null;
        this.setStatus('connected');
        this.send({ action: 'ping', payload: { clientId: this.clientId } });
        this.startHeartbeat();
      };

      ws.onmessage = (msg) => {
        if (this.disposed || typeof msg.data !== 'string') return;
        try {
          const parsed: unknown = JSON.parse(msg.data);
          if (isServerEvent(parsed)) {
            if (parsed.type === 'SERVER_RESTARTING') {
              const retryMs = Number(parsed.payload?.retryAfterMs);
              this.pendingRetryAfterMs = Number.isFinite(retryMs)
                ? Math.max(500, Math.min(30_000, retryMs))
                : 2000;
              this.reconnectAttempt = 0;
            }
            this.handlers.onEvent(parsed);
          }
        } catch {
          // Ignore malformed server frames softly
        }
      };

      ws.onerror = () => {
        // Error leads to onclose where backoff reconnect runs
      };

      ws.onclose = (closeEvent) => {
        if (this.socket === ws) {
          this.socket = null;
        }
        this.stopHeartbeat();
        if (this.disposed) return;

        if (
          closeEvent.code === PRIVATE_STALL_FULL_CLOSE_CODE ||
          closeEvent.code === CUSTOM_CODE_INVALID_CLOSE_CODE ||
          closeEvent.code === CONN_LIMIT_CLOSE_CODE
        ) {
          this.disposed = true;
          this.handlers.onFatalLobbyError?.({
            code:
              closeEvent.code === PRIVATE_STALL_FULL_CLOSE_CODE
                ? 'PRIVATE_STALL_FULL'
                : closeEvent.code === CONN_LIMIT_CLOSE_CODE
                  ? 'RATE_LIMITED'
                  : 'INVALID_CUSTOM_CODE',
            message:
              closeEvent.reason ||
              (closeEvent.code === PRIVATE_STALL_FULL_CLOSE_CODE
                ? 'This private tapri is full (4/4 friends seated).'
                : closeEvent.code === CONN_LIMIT_CLOSE_CODE
                  ? 'Too many simultaneous connections from your IP/account.'
                  : 'Invalid invite code.'),
          });
          return;
        }

        if (closeEvent.code === TICKET_INVALID_CLOSE_CODE) {
          this.consecutiveTicketRejects += 1;
          if (this.consecutiveTicketRejects >= 2) {
            clearAuthSession();
          }
        }
        this.scheduleReconnect();
      };
    } catch (err) {
      if (this.disposed || seq !== this.connectSeq) return;
      if (
        err instanceof AuthClientError &&
        (err.code === 'GUEST_AUTH_DISABLED' ||
          err.statusCode === 401 ||
          err.statusCode === 403)
      ) {
        this.disposed = true;
        this.handlers.onFatalLobbyError?.({
          code: err.code,
          message: err.message,
        });
        return;
      }
      if (err instanceof AuthClientError && err.statusCode === 429) {
        this.pendingRetryAfterMs = 10_000;
      }
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    this.setStatus('reconnecting');

    let baseDelayMs: number;
    if (this.pendingRetryAfterMs !== null) {
      baseDelayMs = this.pendingRetryAfterMs;
      this.pendingRetryAfterMs = null;
    } else {
      baseDelayMs = Math.min(
        MAX_BACKOFF_MS,
        1000 * Math.pow(2, this.reconnectAttempt)
      );
      this.reconnectAttempt += 1;
    }

    const jitterMs = Math.floor(Math.random() * (BACKOFF_JITTER_MS + 1));
    const delayMs = baseDelayMs + jitterMs;

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.disposed) {
        void this.openSocket();
      }
    }, delayMs);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      this.send({ action: 'ping', payload: { clientId: this.clientId } });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
