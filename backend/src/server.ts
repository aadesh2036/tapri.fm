import { randomUUID, timingSafeEqual } from 'node:crypto';
import { realpathSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { clearInterval, setInterval, setTimeout } from 'node:timers';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { ServerEvent } from '../../shared/protocol.js';
import {
  AuthError,
  WsTicketStore,
  createAuthProvider,
  normalizeIp,
  type WsModeHint,
} from './auth/authProvider.js';
import { createUserStore } from './auth/userStore.js';
import { handleConnect } from './handlers/connect.js';
import { handleDisconnect } from './handlers/disconnect.js';
import { routeAction } from './handlers/router.js';
import type { HandlerDeps } from './handlers/types.js';
import { getStorageMode } from './repo/tapriRepo.js';
import { DEFAULT_ROOM_ID } from './repo/types.js';
import { SecurityGuard, isOriginAllowed } from './security/guard.js';
import { getAiProvider } from './services/bhaiyaAgent.js';
import { CapacityGuard, type CapacityConfig } from './services/capacityGuard.js';
import { StallManager, normalizeCustomInviteCode } from './services/stallManager.js';

const HEARTBEAT_INTERVAL_MS = 20_000;
const STALE_CONNECTION_MS = 45_000;
const MAX_HTTP_BODY_BYTES = 8_192;
const MAX_WS_PAYLOAD_BYTES = 4_096;
const STALL_CODE_RE = /^stall-\d{2}$/i;

export interface StartTapriServerOptions {
  capacityOverrides?: Partial<CapacityConfig>;
  emptyStallGcMs?: number;
  heartbeatIntervalMs?: number;
  staleConnectionMs?: number;
}

function setCorsHeaders(res: ServerResponse, origin: string | undefined): void {
  if (origin && origin.trim() && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  origin?: string
): void {
  setCorsHeaders(res, origin);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function rawDataToString(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function hasValidOriginSecret(req: IncomingMessage, allowLocalBypass = false): boolean {
  const expected = process.env.ORIGIN_VERIFY_SECRET?.trim();
  if (!expected) return true;
  if (allowLocalBypass) {
    const remote = normalizeIp(req.socket.remoteAddress);
    if (remote === '127.0.0.1' || remote === '::1') {
      return true;
    }
  }
  const rawHeader = req.headers['x-tapri-origin-secret'];
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof provided !== 'string' || !provided) return false;
  return constantTimeStringEqual(provided, expected);
}

function parseCloudFrontViewerIp(headerValue: string | string[] | undefined): string | null {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx > 1) {
      return normalizeIp(trimmed.slice(1, closeIdx));
    }
  }
  const firstColon = trimmed.indexOf(':');
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon > 0 && firstColon === lastColon) {
    return normalizeIp(trimmed.slice(0, lastColon));
  }
  return normalizeIp(trimmed);
}

function isTrustedProxyPeer(remoteAddress: string | undefined): boolean {
  const normalized = normalizeIp(remoteAddress);
  return normalized === '127.0.0.1' || normalized === '::1';
}

function getClientIp(req: IncomingMessage): string {
  if (process.env.TRUST_PROXY === 'true' && isTrustedProxyPeer(req.socket.remoteAddress)) {
    const cfIp = parseCloudFrontViewerIp(req.headers['cloudfront-viewer-address']);
    if (cfIp && cfIp !== 'unknown') {
      return cfIp;
    }
    const forwarded = req.headers['x-forwarded-for'];
    const first =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0]
        : Array.isArray(forwarded)
          ? forwarded[0]?.split(',')[0]
          : undefined;
    if (first && first.trim()) {
      return normalizeIp(first);
    }
  }
  return normalizeIp(req.socket.remoteAddress);
}

function sanitizeStallHint(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (STALL_CODE_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const customCode = normalizeCustomInviteCode(trimmed);
  return customCode ? `priv-${customCode}` : undefined;
}

function sanitizeModeHint(raw: unknown): WsModeHint | undefined {
  if (raw === 'solo') return 'solo';
  if (raw === 'stall') return 'stall';
  return undefined;
}

async function readJsonBody(
  req: IncomingMessage
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; statusCode: number; code: string; message: string }
> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_HTTP_BODY_BYTES) {
        settled = true;
        resolve({
          ok: false,
          statusCode: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body exceeds 8 KB limit.',
        });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({ ok: true, data: {} });
        return;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          resolve({
            ok: false,
            statusCode: 400,
            code: 'INVALID_PAYLOAD',
            message: 'JSON body must be an object.',
          });
          return;
        }
        resolve({ ok: true, data: parsed as Record<string, unknown> });
      } catch {
        resolve({
          ok: false,
          statusCode: 400,
          code: 'INVALID_JSON',
          message: 'Malformed JSON body.',
        });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        statusCode: 400,
        code: 'BODY_READ_ERROR',
        message: 'Failed to read request body.',
      });
    });
  });
}

function sendWsErrorAndClose(
  ws: WebSocket,
  closeCode: number,
  reason: string,
  errorCode: string,
  message: string
): void {
  try {
    if (ws.readyState === WebSocket.OPEN) {
      const event: ServerEvent = {
        type: 'ERROR',
        payload: { code: errorCode, message },
        serverTimeMs: Date.now(),
      };
      ws.send(JSON.stringify(event));
    }
  } catch {
    // Ignore send failures on closing socket
  }
  try {
    ws.close(closeCode, reason);
  } catch {
    ws.terminate();
  }
}

export async function startTapriServer(
  port: number = Number(process.env.PORT || 3001),
  options?: StartTapriServerOptions
) {
  const storageMode = getStorageMode();
  const aiProvider = getAiProvider();
  const authProvider = createAuthProvider();
  const userStore = createUserStore();
  const capacityGuard = new CapacityGuard(options?.capacityOverrides);
  const securityGuard = new SecurityGuard();
  const ticketStore = new WsTicketStore();

  const heartbeatIntervalMs = options?.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
  const staleConnectionMs = options?.staleConnectionMs ?? STALE_CONNECTION_MS;

  const connections = new Map<string, WebSocket>();
  const lastPongAtMs = new Map<string, number>();
  const disconnectHandlers = new Map<string, () => Promise<void>>();

  const sendToConnection = (connectionId: string, event: ServerEvent): void => {
    const socket = connections.get(connectionId);
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify(event));
  };

  const stallManager = new StallManager({
    capacityGuard,
    sendToConnection,
    securityGuard,
    emptyStallGcMs: options?.emptyStallGcMs,
  });
  await stallManager.ensureInitialized();

  const deps: HandlerDeps = {
    getSession: (connectionId) => stallManager.getSession(connectionId),
    getRoomContext: (connectionId) => stallManager.getRoomForConnection(connectionId),
    buildSnapshot: (connectionId) => stallManager.buildSnapshotForConnection(connectionId),
    broadcastToRoom: (room, event, excludeConnectionId) =>
      stallManager.broadcastToRoom(room, event, excludeConnectionId),
    hasOpenStall: () => stallManager.hasOpenStall(),
    onStallTopologyChanged: (stallId, seatedHumanCount) =>
      stallManager.onStallTopologyChanged(stallId, seatedHumanCount),
    transferSoloToOpenStall: (connectionId) =>
      stallManager.transferSoloToOpenStall(connectionId),
    disconnectConnection: async (connectionId) => {
      const disconnect = disconnectHandlers.get(connectionId);
      const socket = connections.get(connectionId);
      if (disconnect) {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'Left lobby');
        }
        await disconnect();
        return;
      }
      await stallManager.disconnectConnection(connectionId);
    },
    sendToConnection,
    guard: securityGuard,
  };

  const httpServer = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const origin = req.headers.origin;
      const url = new URL(req.url || '/', `http://${req.headers.host || 'tapri.local'}`);
      const remoteIp = normalizeIp(req.socket.remoteAddress);
      const isLocalLoopback = remoteIp === '127.0.0.1' || remoteIp === '::1';

      if (!hasValidOriginSecret(req, isLocalLoopback && url.pathname === '/health')) {
        sendJson(
          res,
          403,
          { error: 'ORIGIN_SECRET_INVALID', message: 'Direct origin access blocked.' },
          origin
        );
        return;
      }

      if (!isOriginAllowed(origin)) {
        sendJson(
          res,
          403,
          { error: 'ORIGIN_FORBIDDEN', message: 'Cross-origin request rejected.' },
          origin
        );
        return;
      }

      if (req.method === 'OPTIONS') {
        setCorsHeaders(res, origin);
        res.writeHead(204);
        res.end();
        return;
      }

      const clientIp = getClientIp(req);
      if (!(url.pathname === '/health' && isLocalLoopback)) {
        const httpRate = securityGuard.checkHttpRequest(clientIp);
        if (!httpRate.allowed) {
          res.setHeader('Retry-After', String(Math.ceil(httpRate.retryAfterMs / 1000)));
          sendJson(
            res,
            429,
            { error: 'RATE_LIMITED', message: 'Too many requests from this IP — slow down.' },
            origin
          );
          return;
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(
            res,
            bodyRes.statusCode,
            { error: bodyRes.code, message: bodyRes.message },
            origin
          );
          return;
        }

        const rawHandle = typeof bodyRes.data.handle === 'string' ? bodyRes.data.handle : '';
        const loginAttemptRate = securityGuard.checkLoginAttempt(clientIp, rawHandle || '_empty');
        if (!loginAttemptRate.allowed) {
          res.setHeader('Retry-After', String(Math.ceil(loginAttemptRate.retryAfterMs / 1000)));
          sendJson(
            res,
            429,
            {
              error: 'RATE_LIMITED',
              message: 'Too many login attempts for this handle — wait a few minutes.',
            },
            origin
          );
          return;
        }

        const authResult = await userStore.loginOrRegister({
          handle: bodyRes.data.handle,
          passcode: bodyRes.data.passcode,
          ip: clientIp,
          checkRegisterQuota: () => {
            const quota = securityGuard.checkSignupQuota(clientIp);
            return quota.allowed
              ? { ok: true }
              : { ok: false, message: 'Too many accounts created from this IP — wait an hour.' };
          },
        });

        if (!authResult.ok) {
          sendJson(
            res,
            authResult.statusCode,
            { error: authResult.code, message: authResult.message },
            origin
          );
          return;
        }

        if (!authProvider.issueUserSession) {
          sendJson(
            res,
            501,
            {
              error: 'UNSUPPORTED_AUTH_MODE',
              message: 'Handle login is disabled when Cognito auth is active.',
            },
            origin
          );
          return;
        }

        const session = await authProvider.issueUserSession({
          userId: authResult.user.userId,
          nickname: authResult.user.handle,
          role: 'verified',
        });

        sendJson(
          res,
          200,
          {
            ...session,
            isNewUser: authResult.user.isNewUser,
            loginCount: authResult.user.loginCount,
          },
          origin
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/auth/me') {
        const authHeader = req.headers.authorization;
        const match = typeof authHeader === 'string' ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
        if (!match || !match[1]) {
          sendJson(
            res,
            401,
            { error: 'UNAUTHORIZED', message: 'Bearer access token required.' },
            origin
          );
          return;
        }

        try {
          const claims = await authProvider.verifyAccessToken(match[1]);
          sendJson(
            res,
            200,
            {
              userId: claims.sub,
              nickname: claims.nickname,
              role: claims.role,
              expiresAtMs: claims.exp * 1000,
            },
            origin
          );
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(
              res,
              err.statusCode,
              { error: err.code, message: err.message },
              origin
            );
            return;
          }
          throw err;
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/session') {
        if (process.env.ALLOW_GUEST_AUTH === 'false') {
          sendJson(
            res,
            403,
            {
              error: 'GUEST_AUTH_DISABLED',
              message: 'Please sign in with your Tapri handle and passcode.',
            },
            origin
          );
          return;
        }

        const guestRate = securityGuard.checkGuestSessionQuota(clientIp);
        if (!guestRate.allowed) {
          res.setHeader('Retry-After', String(Math.ceil(guestRate.retryAfterMs / 1000)));
          sendJson(
            res,
            429,
            {
              error: 'RATE_LIMITED',
              message: 'Too many guest sessions from this IP — wait a minute.',
            },
            origin
          );
          return;
        }

        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(
            res,
            bodyRes.statusCode,
            { error: bodyRes.code, message: bodyRes.message },
            origin
          );
          return;
        }

        const rawNickname = bodyRes.data.nickname;
        let requestedNickname: string | undefined;
        if (rawNickname !== undefined && rawNickname !== null && rawNickname !== '') {
          if (typeof rawNickname !== 'string') {
            sendJson(
              res,
              400,
              {
                error: 'INVALID_NICKNAME',
                message: 'Nickname must be 2-18 characters (letters, numbers, spaces, _ or -).',
              },
              origin
            );
            return;
          }
          requestedNickname = rawNickname;
        }

        try {
          const session = await authProvider.issueGuestSession(requestedNickname);
          sendJson(res, 200, session, origin);
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(
              res,
              err.statusCode,
              { error: err.code, message: err.message },
              origin
            );
            return;
          }
          throw err;
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/ws-ticket') {
        const authHeader = req.headers.authorization;
        const match = typeof authHeader === 'string' ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
        if (!match || !match[1]) {
          sendJson(
            res,
            401,
            { error: 'UNAUTHORIZED', message: 'Bearer access token required.' },
            origin
          );
          return;
        }

        let claims;
        try {
          claims = await authProvider.verifyAccessToken(match[1]);
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(
              res,
              err.statusCode,
              { error: err.code, message: err.message },
              origin
            );
            return;
          }
          throw err;
        }

        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(
            res,
            bodyRes.statusCode,
            { error: bodyRes.code, message: bodyRes.message },
            origin
          );
          return;
        }

        const stallHint = sanitizeStallHint(
          bodyRes.data.stallHint ?? bodyRes.data.stall ?? url.searchParams.get('stall')
        );
        const modeHint = sanitizeModeHint(
          bodyRes.data.modeHint ?? bodyRes.data.mode ?? url.searchParams.get('mode')
        );

        const issued = ticketStore.issueWsTicket({
          userId: claims.sub,
          nickname: claims.nickname,
          role: claims.role,
          ip: clientIp,
          sessionExpiresAtMs: claims.exp * 1000,
          stallHint,
          modeHint,
        });

        sendJson(
          res,
          200,
          {
            ticket: issued.ticket,
            expiresInSec: 30,
          },
          origin
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/lobbies/overview') {
        const summary = stallManager.getLobbySummary();
        sendJson(
          res,
          200,
          {
            activeStalls: summary.activeStalls,
            maxStalls: summary.maxStalls,
            seatedUsers: summary.seatedUsers,
            soloUsers: summary.soloUsers,
            totalOnline: summary.totalOnline,
            openStallAvailable: summary.openStallAvailable,
          },
          origin
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/lobbies/custom') {
        const code = url.searchParams.get('code') || '';
        const summary = stallManager.getCustomLobbySummary(code);
        if (!summary) {
          sendJson(
            res,
            404,
            { error: 'STALL_NOT_FOUND', message: 'Invite code not found or expired.' },
            origin
          );
          return;
        }
        sendJson(res, 200, summary, origin);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/lobbies/custom') {
        const rate = securityGuard.checkCustomLobbyQuota(clientIp);
        if (!rate.allowed) {
          res.setHeader('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
          sendJson(
            res,
            429,
            { error: 'RATE_LIMITED', message: 'Too many custom lobbies created — wait a while.' },
            origin
          );
          return;
        }

        const bodyRes = await readJsonBody(req);
        if (!bodyRes.ok) {
          sendJson(
            res,
            bodyRes.statusCode,
            { error: bodyRes.code, message: bodyRes.message },
            origin
          );
          return;
        }

        const name = typeof bodyRes.data.name === 'string' ? bodyRes.data.name : undefined;
        const code = typeof bodyRes.data.code === 'string' ? bodyRes.data.code : undefined;
        const created = await stallManager.createCustomLobby({ name, code });

        if (!created.ok) {
          sendJson(
            res,
            created.code === 'PACKED' ? 503 : 400,
            { error: created.code, message: created.message },
            origin
          );
          return;
        }

        sendJson(res, 201, created.summary, origin);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/health') {
        const summary = stallManager.getLobbySummary();
        const metrics = capacityGuard.getHealthMetrics();
        sendJson(
          res,
          200,
          {
            status: 'ok',
            uptimeSec: capacityGuard.getUptimeSec(),
            activeStalls: summary.activeStalls,
            seatedUsers: summary.seatedUsers,
            soloUsers: summary.soloUsers,
            totalConnections: summary.totalOnline,
            uniqueActiveUsers: summary.uniqueActiveUsers,
            uniqueActiveIps: summary.uniqueActiveIps,
            registeredUsers: userStore.getRegisteredCount(),
            ai: securityGuard.getAiTelemetry(),
            memoryRssMb: metrics.memoryRssMb,
            eventLoopLagMs: metrics.eventLoopLagMs,
            aiProvider,
            storageMode,
          },
          origin
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/snapshot') {
        const stallId = url.searchParams.get('stallId')?.trim() || DEFAULT_ROOM_ID;
        const stall = stallManager.getPublicStall(stallId);
        if (!stall) {
          sendJson(
            res,
            404,
            { error: 'STALL_NOT_FOUND', message: 'Stall not found.' },
            origin
          );
          return;
        }

        const summary = stallManager.getLobbySummary();
        const snapshot = await stall.repo.getSnapshot(
          stall.radio.getState(),
          stall.bhaiya.getIsTyping(),
          {
            stallId: stall.stallId,
            stallLabel: stall.stallLabel,
            mode: stall.mode,
            activeStalls: summary.activeStalls,
            maxStalls: summary.maxStalls,
            soloUsers: summary.soloUsers,
            openStallAvailable: summary.openStallAvailable,
          }
        );
        sendJson(res, 200, snapshot, origin);
        return;
      }

      sendJson(res, 404, { error: 'Not found' }, origin);
    })().catch((err) => {
      console.error('[HTTP] Request error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' }, req.headers.origin);
      }
    });
  });

  const wss = new WebSocketServer({
    server: httpServer,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
    verifyClient: (info, done) => {
      if (!hasValidOriginSecret(info.req, false)) {
        done(false, 403, 'Forbidden');
        return;
      }
      const origin = info.req.headers.origin;
      if (!isOriginAllowed(origin)) {
        done(false, 403, 'Forbidden');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const clientIp = getClientIp(req);

    // Attach error listener immediately to handle maxPayload (1009) or socket resets safely.
    ws.on('error', (err: Error) => {
      console.error(`[WS] Socket error (${clientIp}):`, err.message);
    });

    const wsRateCheck = securityGuard.checkWsConnect(clientIp);
    if (!wsRateCheck.allowed) {
      sendWsErrorAndClose(
        ws,
        4029,
        'Too Many Requests',
        'RATE_LIMITED',
        'Too many WebSocket connections — please wait a minute.'
      );
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'tapri.local'}`);
    const rawTicket = reqUrl.searchParams.get('ticket') || '';
    const ticketRecord = ticketStore.consumeWsTicket(rawTicket, clientIp);

    if (!ticketRecord) {
      sendWsErrorAndClose(
        ws,
        4001,
        'Unauthorized',
        'UNAUTHORIZED',
        'Valid WS ticket required.'
      );
      return;
    }

    const connectionId = randomUUID();
    const stallHint = ticketRecord.stallHint ?? sanitizeStallHint(reqUrl.searchParams.get('stall'));
    const modeHint = ticketRecord.modeHint ?? sanitizeModeHint(reqUrl.searchParams.get('mode'));

    let closed = false;
    let allocated = false;

    const readyPromise = (async () => {
      const alloc = await stallManager.allocateConnection({
        connectionId,
        userId: ticketRecord.userId,
        nickname: ticketRecord.nickname,
        role: ticketRecord.role,
        ip: clientIp,
        sessionExpiresAtMs: ticketRecord.sessionExpiresAtMs,
        stallHint,
        modeHint,
      });

      if (!alloc.ok) {
        const closeCode =
          alloc.code === 'PRIVATE_STALL_FULL'
            ? 4009
            : alloc.code === 'INVALID_CUSTOM_CODE'
              ? 4008
              : alloc.code === 'IP_CONN_LIMIT' || alloc.code === 'USER_CONN_LIMIT'
                ? 4029
                : 1013;
        sendWsErrorAndClose(ws, closeCode, alloc.message, alloc.code, alloc.message);
        return;
      }

      if (closed || ws.readyState !== WebSocket.OPEN) {
        await stallManager.disconnectConnection(connectionId);
        return;
      }

      allocated = true;
      connections.set(connectionId, ws);
      lastPongAtMs.set(connectionId, Date.now());
      await handleConnect(connectionId, deps);
    })().catch((err) => {
      console.error('[WS] Connect error:', err);
      if (!closed) {
        sendWsErrorAndClose(
          ws,
          1011,
          'Internal error',
          'INTERNAL_ERROR',
          'Failed to initialize tapri session.'
        );
      }
    });

    const finalizeDisconnect = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      connections.delete(connectionId);
      lastPongAtMs.delete(connectionId);
      disconnectHandlers.delete(connectionId);
      await readyPromise;
      if (allocated) {
        await handleDisconnect(connectionId, undefined, deps);
      }
    };

    disconnectHandlers.set(connectionId, finalizeDisconnect);

    ws.on('pong', () => {
      lastPongAtMs.set(connectionId, Date.now());
    });

    ws.on('message', (data: RawData) => {
      void (async () => {
        await readyPromise;
        if (closed || !allocated) return;
        if (!stallManager.isSessionActiveAndValid(connectionId)) {
          sendWsErrorAndClose(
            ws,
            4001,
            'Session ended or expired',
            'SESSION_EXPIRED',
            'Your session has ended or expired — please reconnect.'
          );
          await finalizeDisconnect();
          return;
        }
        await routeAction(connectionId, rawDataToString(data), deps);
      })().catch((err) => {
        console.error('[WS] Message error:', err);
      });
    });

    ws.on('close', () => {
      void finalizeDisconnect().catch((err) => {
        console.error('[WS] Disconnect error:', err);
      });
    });
  });

  const heartbeatInterval = setInterval(() => {
    const nowMs = Date.now();
    for (const expiredConnId of stallManager.getExpiredSessionConnectionIds(nowMs)) {
      const socket = connections.get(expiredConnId);
      if (socket && socket.readyState === WebSocket.OPEN) {
        sendWsErrorAndClose(
          socket,
          4001,
          'Session expired',
          'SESSION_EXPIRED',
          'Your 6-hour session expired — sign in again to continue.'
        );
      }
      const disconnect = disconnectHandlers.get(expiredConnId);
      if (disconnect) {
        void disconnect().catch((err) => {
          console.error('[WS] Expired session cleanup error:', err);
        });
      }
    }

    for (const [connId, socket] of connections.entries()) {
      const lastPong = lastPongAtMs.get(connId) ?? 0;
      if (nowMs - lastPong > staleConnectionMs || socket.readyState === WebSocket.CLOSED) {
        const disconnect = disconnectHandlers.get(connId);
        if (socket.readyState !== WebSocket.CLOSED) {
          socket.terminate();
        }
        if (disconnect) {
          void disconnect().catch((err) => {
            console.error('[WS] Stale cleanup error:', err);
          });
        } else {
          connections.delete(connId);
          lastPongAtMs.delete(connId);
        }
        continue;
      }

      if (socket.readyState === WebSocket.OPEN) {
        socket.ping();
      }
    }
  }, heartbeatIntervalMs);
  heartbeatInterval.unref();

  await new Promise<void>((resolve) => {
    httpServer.listen(port, resolve);
  });

  const address = httpServer.address();
  const listeningPort = typeof address === 'object' && address ? address.port : port;
  console.log(
    `[TAPRI.FM] Listening on port ${listeningPort} (storageMode=${storageMode}, aiProvider=${aiProvider}, authProvider=${authProvider.kind})`
  );

  let closingPromise: Promise<void> | null = null;
  const close = async (): Promise<void> => {
    if (closingPromise) return closingPromise;
    closingPromise = (async () => {
      clearInterval(heartbeatInterval);

      const restartEvent: ServerEvent = {
        type: 'SERVER_RESTARTING',
        payload: {
          message: 'Tapri kettle is restarting — reconnecting shortly!',
          retryAfterMs: 2_500,
        },
        serverTimeMs: Date.now(),
      };
      const encoded = JSON.stringify(restartEvent);

      for (const socket of connections.values()) {
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(encoded);
            socket.close(1001, 'Server restarting');
          } catch {
            socket.terminate();
          }
        }
      }

      if (connections.size > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 60));
      }

      for (const socket of connections.values()) {
        if (socket.readyState !== WebSocket.CLOSED) {
          socket.terminate();
        }
      }

      connections.clear();
      lastPongAtMs.clear();
      disconnectHandlers.clear();

      stallManager.dispose();
      capacityGuard.dispose();
      securityGuard.dispose();
      ticketStore.dispose();

      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    })();
    return closingPromise;
  };

  return {
    httpServer,
    wss,
    port: listeningPort,
    stallManager,
    capacityGuard,
    securityGuard,
    ticketStore,
    close,
  };
}

const isEntrypoint = (() => {
  if (process.env.pm_id !== undefined) {
    return true;
  }
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(path.resolve(process.argv[1])) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
})();

if (isEntrypoint) {
  let activeServer: Awaited<ReturnType<typeof startTapriServer>> | null = null;
  let shuttingDown = false;

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[TAPRI.FM] Received ${signal}, closing gracefully...`);
    if (activeServer) {
      void activeServer.close().finally(() => process.exit(0));
    } else {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  startTapriServer().then(
    (srv) => {
      activeServer = srv;
    },
    (err) => {
      console.error('[TAPRI.FM] Failed to start server:', err);
      process.exit(1);
    }
  );
}
