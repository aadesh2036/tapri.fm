import {
  createHmac,
  createPublicKey,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
  verify as cryptoVerify,
  type JsonWebKey as CryptoJsonWebKey,
} from 'node:crypto';
import { clearInterval, setInterval } from 'node:timers';
import { NICKNAME_RE, stripControlChars, validateNickname } from '../security/guard.js';

export type AuthRole = 'guest' | 'verified';
export type AuthProviderKind = 'guest_jwt' | 'cognito';

export interface SessionClaims {
  sub: string;
  nickname: string;
  role: AuthRole;
  iat: number;
  exp: number;
}

export interface IssuedSession {
  accessToken: string;
  userId: string;
  nickname: string;
  role: AuthRole;
  expiresAtMs: number;
}

export interface IAuthProvider {
  readonly kind: AuthProviderKind;
  issueGuestSession(nickname?: string): Promise<IssuedSession>;
  issueUserSession?(params: {
    userId: string;
    nickname: string;
    role: AuthRole;
  }): Promise<IssuedSession>;
  verifyAccessToken(token: string): Promise<SessionClaims>;
}

export class AuthError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number = 401) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const SESSION_TTL_SEC = 6 * 60 * 60; // 6 hours
export const WS_TICKET_TTL_MS = 30_000; // 30 seconds
export const MIN_JWT_SECRET_LENGTH = 24;
export const DEFAULT_DEV_JWT_SECRET =
  'dev-only-tapri-secret-change-in-production-min-24-chars';

const KNOWN_WEAK_SECRETS = new Set<string>([
  DEFAULT_DEV_JWT_SECRET,
  'dev-secret',
  'secret',
  'changeme',
  'tapri-secret',
  'tapri-dev-secret',
  'supersecretkey1234567890',
]);

let ephemeralDevSecret: string | null = null;

function getEphemeralDevSecret(): string {
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

export function isWeakOrDefaultJwtSecret(secret: string | undefined): boolean {
  if (!secret) return true;
  const trimmed = secret.trim();
  if (trimmed.length < MIN_JWT_SECRET_LENGTH) return true;
  if (KNOWN_WEAK_SECRETS.has(trimmed)) return true;
  if (/dev[-_]?only|change[-_]?in[-_]?production/i.test(trimmed)) return true;
  return false;
}

/**
 * Resolves and validates JWT_SECRET.
 * In NODE_ENV=production, missing, <24-char, or default dev secrets throw immediately.
 */
export function resolveJwtSecret(explicitSecret?: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const rawSecret = explicitSecret ?? process.env.JWT_SECRET;

  if (isProd) {
    if (isWeakOrDefaultJwtSecret(rawSecret)) {
      throw new Error(
        '[Auth] FATAL: JWT_SECRET must be set to a strong non-default secret (>= 24 chars) when NODE_ENV=production.'
      );
    }
    return rawSecret!.trim();
  }

  if (!rawSecret || rawSecret.trim().length < MIN_JWT_SECRET_LENGTH) {
    return getEphemeralDevSecret();
  }

  return rawSecret.trim();
}

const COZY_GUEST_PREFIXES = [
  'ChaiLover',
  'NightOwl',
  'AdrakFan',
  'KulhadKid',
  'MistWalker',
  'ElaichiDev',
  'KadakSoul',
  'FogRunner',
] as const;

export function generateGuestNickname(): string {
  const prefix = COZY_GUEST_PREFIXES[randomInt(0, COZY_GUEST_PREFIXES.length)];
  const suffix = randomInt(10, 99);
  return `${prefix}${suffix}`;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecodeString(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signHs256(signingInput: string, secret: string): string {
  return createHmac('sha256', secret).update(signingInput).digest('base64url');
}

export class GuestJwtAuthProvider implements IAuthProvider {
  readonly kind: AuthProviderKind = 'guest_jwt';
  private readonly secret: string;
  private readonly ttlSec: number;

  constructor(options?: { secret?: string; ttlSec?: number }) {
    this.secret = resolveJwtSecret(options?.secret);
    this.ttlSec = options?.ttlSec ?? SESSION_TTL_SEC;
  }

  private buildSignedSession(
    sub: string,
    nickname: string,
    role: AuthRole
  ): IssuedSession {
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + this.ttlSec;

    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload: SessionClaims = {
      sub,
      nickname,
      role,
      iat: nowSec,
      exp,
    };
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${header}.${encodedPayload}`;
    const signature = signHs256(signingInput, this.secret);

    return {
      accessToken: `${signingInput}.${signature}`,
      userId: sub,
      nickname,
      role,
      expiresAtMs: exp * 1000,
    };
  }

  async issueUserSession(params: {
    userId: string;
    nickname: string;
    role: AuthRole;
  }): Promise<IssuedSession> {
    return this.buildSignedSession(params.userId, params.nickname, params.role);
  }

  async issueGuestSession(rawNickname?: string): Promise<IssuedSession> {
    let nickname: string;
    if (rawNickname === undefined || rawNickname === '') {
      nickname = generateGuestNickname();
    } else {
      const check = validateNickname(rawNickname);
      if (!check.ok) {
        throw new AuthError('INVALID_NICKNAME', check.message, 400);
      }
      nickname = check.nickname;
    }

    return this.buildSignedSession(`user-${randomUUID()}`, nickname, 'guest');
  }

  async verifyAccessToken(token: string): Promise<SessionClaims> {
    const parts = token.trim().split('.');
    if (parts.length !== 3) {
      throw new AuthError('INVALID_TOKEN', 'Malformed JWT format.', 401);
    }

    const [encodedHeader, encodedPayload, providedSig] = parts;
    if (!encodedHeader || !encodedPayload || !providedSig) {
      throw new AuthError('INVALID_TOKEN', 'Malformed JWT segments.', 401);
    }

    let parsedHeader: { alg?: unknown; typ?: unknown };
    try {
      parsedHeader = JSON.parse(base64UrlDecodeString(encodedHeader)) as {
        alg?: unknown;
        typ?: unknown;
      };
    } catch {
      throw new AuthError('INVALID_TOKEN', 'Invalid JWT header.', 401);
    }

    if (parsedHeader.alg !== 'HS256') {
      throw new AuthError('INVALID_TOKEN', 'Unsupported JWT algorithm.', 401);
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = signHs256(signingInput, this.secret);

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new AuthError('INVALID_SIGNATURE', 'Invalid token signature.', 401);
    }

    let claims: Partial<SessionClaims>;
    try {
      claims = JSON.parse(base64UrlDecodeString(encodedPayload)) as Partial<SessionClaims>;
    } catch {
      throw new AuthError('INVALID_TOKEN', 'Invalid JWT payload.', 401);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof claims.sub !== 'string' ||
      !claims.sub.trim() ||
      typeof claims.nickname !== 'string' ||
      !NICKNAME_RE.test(claims.nickname) ||
      (claims.role !== 'guest' && claims.role !== 'verified') ||
      typeof claims.iat !== 'number' ||
      typeof claims.exp !== 'number'
    ) {
      throw new AuthError('INVALID_CLAIMS', 'Incomplete or invalid JWT claims.', 401);
    }

    if (claims.exp <= nowSec) {
      throw new AuthError('TOKEN_EXPIRED', 'Session token expired.', 401);
    }

    return {
      sub: claims.sub,
      nickname: claims.nickname,
      role: claims.role,
      iat: claims.iat,
      exp: claims.exp,
    };
  }
}

interface JwkWithKid extends CryptoJsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface CognitoJwtPayload {
  sub?: unknown;
  iss?: unknown;
  aud?: unknown;
  client_id?: unknown;
  token_use?: unknown;
  exp?: unknown;
  iat?: unknown;
  nbf?: unknown;
  preferred_username?: unknown;
  'cognito:username'?: unknown;
  name?: unknown;
}

export class CognitoAuthProvider implements IAuthProvider {
  readonly kind: AuthProviderKind = 'cognito';
  private readonly userPoolId: string;
  private readonly region: string;
  private readonly clientId: string;
  private readonly expectedIssuer: string;
  private readonly jwksUrl: string;
  private cachedJwks: { keys: JwkWithKid[]; fetchedAtMs: number } | null = null;

  constructor(options?: { userPoolId?: string; region?: string; clientId?: string }) {
    // Enforce JWT_SECRET safety rule in production even if Cognito adapter is active.
    if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET !== undefined) {
      resolveJwtSecret(process.env.JWT_SECRET);
    }

    this.userPoolId = (options?.userPoolId ?? process.env.COGNITO_USER_POOL_ID ?? '').trim();
    this.region = (options?.region ?? process.env.COGNITO_REGION ?? process.env.AWS_REGION ?? 'ap-south-1').trim();
    this.clientId = (options?.clientId ?? process.env.COGNITO_CLIENT_ID ?? '').trim();

    if (!this.userPoolId) {
      throw new Error(
        '[Auth] COGNITO_USER_POOL_ID is required when AUTH_PROVIDER=cognito.'
      );
    }

    this.expectedIssuer = `https://cognito-idp.${this.region}.amazonaws.com/${this.userPoolId}`;
    this.jwksUrl = `${this.expectedIssuer}/.well-known/jwks.json`;
  }

  async issueGuestSession(_nickname?: string): Promise<IssuedSession> {
    throw new AuthError(
      'GUEST_AUTH_DISABLED',
      'Guest session issuance is disabled when AUTH_PROVIDER=cognito.',
      403
    );
  }

  async verifyAccessToken(token: string): Promise<SessionClaims> {
    const parts = token.trim().split('.');
    if (parts.length !== 3) {
      throw new AuthError('INVALID_TOKEN', 'Malformed Cognito JWT.', 401);
    }

    const [encodedHeader, encodedPayload, encodedSig] = parts;
    let header: { alg?: unknown; kid?: unknown };
    let payload: CognitoJwtPayload;

    try {
      header = JSON.parse(base64UrlDecodeString(encodedHeader)) as {
        alg?: unknown;
        kid?: unknown;
      };
      payload = JSON.parse(base64UrlDecodeString(encodedPayload)) as CognitoJwtPayload;
    } catch {
      throw new AuthError('INVALID_TOKEN', 'Failed to parse Cognito JWT.', 401);
    }

    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      throw new AuthError('INVALID_TOKEN', 'Cognito JWT must use RS256 with kid.', 401);
    }

    const jwk = await this.findJwk(header.kid);
    if (!jwk) {
      throw new AuthError('INVALID_TOKEN', 'Signing key not found in Cognito JWKS.', 401);
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8');
    const signature = Buffer.from(encodedSig, 'base64url');
    const isValidSig = cryptoVerify('RSA-SHA256', signingInput, publicKey, signature);

    if (!isValidSig) {
      throw new AuthError('INVALID_SIGNATURE', 'Cognito JWT signature verification failed.', 401);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== this.expectedIssuer) {
      throw new AuthError('INVALID_ISSUER', 'Cognito token issuer mismatch.', 401);
    }
    if (payload.token_use !== 'id' && payload.token_use !== 'access') {
      throw new AuthError('INVALID_CLAIMS', 'Unsupported Cognito token_use.', 401);
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      throw new AuthError('TOKEN_EXPIRED', 'Cognito token expired.', 401);
    }
    if (typeof payload.nbf === 'number' && payload.nbf > nowSec) {
      throw new AuthError('INVALID_CLAIMS', 'Cognito token not active yet.', 401);
    }

    if (this.clientId) {
      const audOrClient = payload.token_use === 'id' ? payload.aud : payload.client_id;
      if (audOrClient !== this.clientId) {
        throw new AuthError('INVALID_AUDIENCE', 'Cognito client_id/aud mismatch.', 401);
      }
    }

    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      throw new AuthError('INVALID_CLAIMS', 'Cognito token missing sub.', 401);
    }

    const rawNick =
      typeof payload.preferred_username === 'string'
        ? payload.preferred_username
        : typeof payload['cognito:username'] === 'string'
          ? payload['cognito:username']
          : typeof payload.name === 'string'
            ? payload.name
            : 'ChaiPatron';

    const sanitized = stripControlChars(rawNick)
      .replace(/[^a-zA-Z0-9 _-]/g, '')
      .trim()
      .slice(0, 18)
      .trim();
    const nickname = NICKNAME_RE.test(sanitized) ? sanitized : 'ChaiPatron';

    return {
      sub: payload.sub,
      nickname,
      role: 'verified',
      iat: typeof payload.iat === 'number' ? payload.iat : nowSec,
      exp: payload.exp,
    };
  }

  private async findJwk(kid: string): Promise<JwkWithKid | null> {
    const nowMs = Date.now();
    const cacheValid = this.cachedJwks && nowMs - this.cachedJwks.fetchedAtMs < 5 * 60_000;
    if (cacheValid) {
      const hit = this.cachedJwks!.keys.find((k) => k.kid === kid);
      if (hit) return hit;
    }

    const response = await fetch(this.jwksUrl, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) {
      throw new AuthError('JWKS_FETCH_FAILED', 'Unable to fetch Cognito JWKS.', 503);
    }
    const body = (await response.json()) as { keys?: JwkWithKid[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    this.cachedJwks = { keys, fetchedAtMs: nowMs };
    return keys.find((k) => k.kid === kid) ?? null;
  }
}

export function getAuthProviderKind(): AuthProviderKind {
  return process.env.AUTH_PROVIDER === 'cognito' ? 'cognito' : 'guest_jwt';
}

export function createAuthProvider(): IAuthProvider {
  if (process.env.NODE_ENV === 'production') {
    resolveJwtSecret();
  }

  const kind = getAuthProviderKind();
  if (kind === 'cognito') {
    return new CognitoAuthProvider();
  }
  return new GuestJwtAuthProvider();
}

// === Single-Use 30s WebSocket Ticket Store ===

export type WsModeHint = 'stall' | 'solo';

export interface WsTicketInput {
  userId: string;
  nickname: string;
  role: AuthRole;
  ip: string;
  sessionExpiresAtMs?: number;
  stallHint?: string;
  modeHint?: WsModeHint;
}

export interface WsTicketRecord extends WsTicketInput {
  ticket: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

export function normalizeIp(rawIp: string | undefined): string {
  if (!rawIp) return 'unknown';
  const trimmed = rawIp.trim();
  const v4 = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  if (v4 === '::1' || v4 === '127.0.0.1') {
    return '127.0.0.1';
  }
  return v4;
}

export class WsTicketStore {
  private readonly tickets = new Map<string, WsTicketRecord>();
  private readonly ttlMs: number;
  private readonly maxActiveTickets: number;
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor(options?: { ttlMs?: number; maxActiveTickets?: number }) {
    this.ttlMs = options?.ttlMs ?? WS_TICKET_TTL_MS;
    this.maxActiveTickets = options?.maxActiveTickets ?? 10_000;
    this.sweepTimer = setInterval(() => {
      this.sweepExpired();
    }, 30_000);
    this.sweepTimer.unref();
  }

  issueWsTicket(input: WsTicketInput, nowMs: number = Date.now()): WsTicketRecord {
    this.sweepExpired(nowMs);
    if (this.tickets.size >= this.maxActiveTickets) {
      // Evict oldest ticket to bound memory under heavy issuance bursts.
      const oldestKey = this.tickets.keys().next().value;
      if (oldestKey !== undefined) {
        this.tickets.delete(oldestKey);
      }
    }

    const ticket = randomBytes(24).toString('base64url');
    const record: WsTicketRecord = {
      ...input,
      ip: normalizeIp(input.ip),
      ticket,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
    };
    this.tickets.set(ticket, record);
    return record;
  }

  consumeWsTicket(
    ticket: string,
    requestIp?: string,
    nowMs: number = Date.now()
  ): WsTicketRecord | null {
    const cleanTicket = ticket.trim();
    if (!cleanTicket) return null;

    const record = this.tickets.get(cleanTicket);
    if (!record) return null;

    // Single-use: burn immediately on lookup so replay or brute-force attempts fail.
    this.tickets.delete(cleanTicket);

    if (nowMs >= record.expiresAtMs) {
      return null;
    }

    if (requestIp !== undefined && normalizeIp(requestIp) !== record.ip) {
      return null;
    }

    return record;
  }

  sweepExpired(nowMs: number = Date.now()): void {
    for (const [key, record] of this.tickets.entries()) {
      if (nowMs >= record.expiresAtMs) {
        this.tickets.delete(key);
      }
    }
  }

  dispose(): void {
    clearInterval(this.sweepTimer);
    this.tickets.clear();
  }
}

const defaultTicketStore = new WsTicketStore();

export function issueWsTicket(input: WsTicketInput, nowMs?: number): WsTicketRecord {
  return defaultTicketStore.issueWsTicket(input, nowMs);
}

export function consumeWsTicket(
  ticket: string,
  requestIp?: string,
  nowMs?: number
): WsTicketRecord | null {
  return defaultTicketStore.consumeWsTicket(ticket, requestIp, nowMs);
}
