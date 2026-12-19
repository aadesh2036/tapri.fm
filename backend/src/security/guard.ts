import { clearInterval, setInterval } from 'node:timers';
import type { LobbyMode } from '../../../shared/protocol.js';

export const NICKNAME_RE = /^[a-zA-Z0-9 _-]{2,18}$/;
export const MAX_CHAT_TEXT_LENGTH = 240;

export const WS_CONNECTS_PER_MIN_IP = 25;
export const WS_CONNECT_WINDOW_MS = 60_000;

export const HTTP_REQS_PER_MIN_IP = 120;
export const HTTP_REQ_WINDOW_MS = 60_000;

export const LOGIN_FAILS_PER_15M_KEY = 10;
export const LOGIN_FAIL_WINDOW_MS = 15 * 60_000;

export const CHAT_MSGS_PER_WINDOW_USER = 10;
export const CHAT_MSG_WINDOW_MS = 15_000;

export const AI_TRIGGERS_PER_MIN_USER = 5;
export const AI_SOLO_TRIGGERS_PER_MIN_USER = 3;
export const AI_TRIGGER_WINDOW_MS = 60_000;

export const ACTION_COOLDOWN_MS = 250;

function readPositiveEnvInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface AiLobbyContext {
  stallId: string;
  lobbyUserCount: number;
}

export interface AiTelemetrySnapshot {
  callsLastMin: number;
  callsToday: number;
  fallbacksToday: number;
  globalMinCap: number;
  globalDailyCap: number;
  inFlightBedrock: number;
}

export type DebouncedAction = 'order_chai' | 'clink_cups' | 'pet_dog' | 'sync_radio';

/**
 * Strips C0/C1 control characters, bidi overrides, and zero-width characters.
 * Line breaks and tabs are collapsed to single spaces before stripping.
 */
export function stripControlChars(input: string): string {
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '');
}

/**
 * Escapes XML special characters so user content cannot break out of XML prompt tags.
 */
export function escapeXmlContent(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function validateNickname(
  raw: unknown
):
  | { ok: true; nickname: string }
  | { ok: false; code: 'INVALID_NICKNAME'; message: string } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      code: 'INVALID_NICKNAME',
      message: 'Nickname must be 2-18 characters (letters, numbers, spaces, _ or -).',
    };
  }

  const trimmed = raw.trim();
  if (!NICKNAME_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'INVALID_NICKNAME',
      message: 'Nickname must be 2-18 characters (letters, numbers, spaces, _ or -).',
    };
  }

  return { ok: true, nickname: trimmed };
}

const SPAM_LINK_RE =
  /(?:https?:\/\/|www\.|t\.me\/|discord\.gg\/|discord\.com\/invite|wa\.me\/|youtu\.be\/|bit\.ly\/|\b[a-z0-9-]{2,}\.(?:com|net|org|xyz|ru|tk|top|club|online)\b)/i;
const PERSONAL_INFO_RE =
  /(?:\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|(?<!\d)(?:\+?\d[\s-]?){10,13}\d(?!\d))/;
const ABUSIVE_CONTENT_RE =
  /\b(?:fuck(?:ing|er|ed)?|motherfucker|bhenchod|madarchod|chutiya|bhosdike|bsdk|harami|randi|gandu|lodu|laude|bastard|bitch|asshole|cunt|slut|whore|kill\s*yourself|kys|nigger|nigga|faggot|retard|rape)\b/i;
const REPEAT_CHAR_FLOOD_RE = /(.)\1{9,}/u;

function isAllCapsShouting(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 14) return false;
  const upperCount = letters.replace(/[^A-Z]/g, '').length;
  return upperCount / letters.length > 0.85;
}

export function sanitizeChatText(
  raw: unknown
):
  | { ok: true; text: string }
  | {
      ok: false;
      code: 'EMPTY_MESSAGE' | 'CHAT_RESTRICTED' | 'GUIDELINE_VIOLATION';
      message: string;
    } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      code: 'EMPTY_MESSAGE',
      message: 'Message cannot be empty.',
    };
  }

  const cleaned = stripControlChars(raw).trim().slice(0, MAX_CHAT_TEXT_LENGTH).trim();
  if (!cleaned) {
    return {
      ok: false,
      code: 'EMPTY_MESSAGE',
      message: 'Message cannot be empty.',
    };
  }

  if (SPAM_LINK_RE.test(cleaned)) {
    return {
      ok: false,
      code: 'CHAT_RESTRICTED',
      message: 'Links and promo invites are not allowed in Kadak Adda chat.',
    };
  }

  if (PERSONAL_INFO_RE.test(cleaned)) {
    return {
      ok: false,
      code: 'CHAT_RESTRICTED',
      message: 'Do not share phone numbers or email addresses in public chat.',
    };
  }

  if (ABUSIVE_CONTENT_RE.test(cleaned)) {
    return {
      ok: false,
      code: 'GUIDELINE_VIOLATION',
      message: 'Keep Kadak Adda respectful — abusive language violates tapri guidelines.',
    };
  }

  if (REPEAT_CHAR_FLOOD_RE.test(cleaned)) {
    return {
      ok: false,
      code: 'CHAT_RESTRICTED',
      message: 'Avoid repeated character spam — keep messages clean.',
    };
  }

  if (isAllCapsShouting(cleaned)) {
    return {
      ok: false,
      code: 'CHAT_RESTRICTED',
      message: 'Easy on ALL CAPS — keep the 2 AM tapri vibe chill.',
    };
  }

  return { ok: true, text: cleaned };
}

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(rawEnv: string | undefined = process.env.ALLOWED_ORIGINS): string[] {
  if (!rawEnv) return [];
  const results: string[] = [];
  for (const part of rawEnv.split(',')) {
    const normalized = normalizeOrigin(part);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

/**
 * Validates HTTP/WS Origin against ALLOWED_ORIGINS or local dev loopback origins.
 * Empty Origin is allowed for non-browser clients / local test runners unless
 * ALLOW_EMPTY_ORIGIN=false is explicitly configured in production.
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  const isProd = process.env.NODE_ENV === 'production';
  const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

  if (!origin || !origin.trim()) {
    if (isProd && process.env.ALLOW_EMPTY_ORIGIN === 'false') {
      return false;
    }
    return true;
  }

  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }

  if (allowedOrigins.length > 0) {
    return allowedOrigins.includes(normalized);
  }

  if (isProd) {
    return false;
  }

  try {
    const hostname = new URL(normalized).hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

export interface RateCheckResult {
  allowed: boolean;
  retryAfterMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  consume(key: string, nowMs: number = Date.now()): RateCheckResult {
    const cutoff = nowMs - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterMs: Math.max(1, oldest + this.windowMs - nowMs),
      };
    }

    recent.push(nowMs);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  }

  sweep(nowMs: number = Date.now()): void {
    const cutoff = nowMs - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, recent);
      }
    }
  }
}

interface TokenBucketState {
  tokens: number;
  lastRefillMs: number;
}

export class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, TokenBucketState>();
  private readonly capacity: number;
  private readonly refillPerMs: number;
  private readonly windowMs: number;

  constructor(capacity: number, windowMs: number) {
    this.capacity = capacity;
    this.windowMs = windowMs;
    this.refillPerMs = capacity / windowMs;
  }

  consume(key: string, cost: number = 1, nowMs: number = Date.now()): RateCheckResult {
    const state = this.buckets.get(key) ?? {
      tokens: this.capacity,
      lastRefillMs: nowMs,
    };

    const elapsedMs = Math.max(0, nowMs - state.lastRefillMs);
    const replenished = Math.min(this.capacity, state.tokens + elapsedMs * this.refillPerMs);

    if (replenished < cost) {
      state.tokens = replenished;
      state.lastRefillMs = nowMs;
      this.buckets.set(key, state);
      const deficit = cost - replenished;
      return {
        allowed: false,
        retryAfterMs: Math.max(1, Math.ceil(deficit / this.refillPerMs)),
      };
    }

    state.tokens = replenished - cost;
    state.lastRefillMs = nowMs;
    this.buckets.set(key, state);
    return { allowed: true, retryAfterMs: 0 };
  }

  sweep(nowMs: number = Date.now()): void {
    for (const [key, state] of this.buckets.entries()) {
      if (nowMs - state.lastRefillMs >= this.windowMs * 2) {
        this.buckets.delete(key);
      }
    }
  }
}

export class SecurityGuard {
  private readonly wsConnectLimiter = new SlidingWindowRateLimiter(
    WS_CONNECTS_PER_MIN_IP,
    WS_CONNECT_WINDOW_MS
  );
  private readonly httpLimiter: SlidingWindowRateLimiter;
  private readonly signupLimiter: SlidingWindowRateLimiter;
  private readonly guestSessionLimiter: SlidingWindowRateLimiter;
  private readonly customLobbyLimiter: SlidingWindowRateLimiter;
  private readonly loginFailureLimiter = new SlidingWindowRateLimiter(
    LOGIN_FAILS_PER_15M_KEY,
    LOGIN_FAIL_WINDOW_MS
  );
  private readonly chatMsgLimiter = new SlidingWindowRateLimiter(
    CHAT_MSGS_PER_WINDOW_USER,
    CHAT_MSG_WINDOW_MS
  );
  private readonly aiGlobalBucket = new TokenBucketRateLimiter(
    AI_TRIGGERS_PER_MIN_USER,
    AI_TRIGGER_WINDOW_MS
  );
  private readonly aiSoloBucket = new TokenBucketRateLimiter(
    AI_SOLO_TRIGGERS_PER_MIN_USER,
    AI_TRIGGER_WINDOW_MS
  );
  private readonly aiRoomHits = new Map<string, number[]>();
  private readonly globalBedrockMinHits: number[] = [];
  private readonly globalBedrockDayHits: number[] = [];
  private readonly globalAiMinCap: number;
  private readonly globalAiDailyCap: number;
  private readonly maxConcurrentBedrock: number;
  private inFlightBedrock = 0;
  private fallbacksToday = 0;
  private fallbackDayStartedMs = Date.now();
  private readonly actionCooldowns = new Map<string, number>();
  private readonly lastChatByUser = new Map<string, { text: string; atMs: number }>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.httpLimiter = new SlidingWindowRateLimiter(
      readPositiveEnvInt('HTTP_REQS_PER_MIN_IP', HTTP_REQS_PER_MIN_IP),
      HTTP_REQ_WINDOW_MS
    );
    this.signupLimiter = new SlidingWindowRateLimiter(
      readPositiveEnvInt('MAX_SIGNUPS_PER_IP_HOUR', 30),
      60 * 60_000
    );
    this.guestSessionLimiter = new SlidingWindowRateLimiter(
      readPositiveEnvInt('MAX_GUEST_SESSIONS_PER_MIN_IP', 25),
      60_000
    );
    this.customLobbyLimiter = new SlidingWindowRateLimiter(
      readPositiveEnvInt('MAX_CUSTOM_STALLS_PER_IP_HOUR', 20),
      60 * 60_000
    );
    this.globalAiMinCap = readPositiveEnvInt('GLOBAL_AI_MAX_PER_MIN', 45);
    this.globalAiDailyCap = readPositiveEnvInt('GLOBAL_AI_DAILY_CAP', 2500);
    this.maxConcurrentBedrock = readPositiveEnvInt('MAX_CONCURRENT_BEDROCK', 6);

    this.sweepTimer = setInterval(() => {
      this.sweep();
    }, 60_000);
    this.sweepTimer.unref();
  }

  checkHttpRequest(ip: string, nowMs: number = Date.now()): RateCheckResult {
    return this.httpLimiter.consume(ip || 'unknown', nowMs);
  }

  checkSignupQuota(ip: string, nowMs: number = Date.now()): RateCheckResult {
    return this.signupLimiter.consume(ip || 'unknown', nowMs);
  }

  checkGuestSessionQuota(ip: string, nowMs: number = Date.now()): RateCheckResult {
    return this.guestSessionLimiter.consume(ip || 'unknown', nowMs);
  }

  checkCustomLobbyQuota(ip: string, nowMs: number = Date.now()): RateCheckResult {
    return this.customLobbyLimiter.consume(ip || 'unknown', nowMs);
  }

  checkLoginAttempt(ip: string, handleKey: string, nowMs: number = Date.now()): RateCheckResult {
    const key = `${ip || 'unknown'}:${handleKey.trim().toLowerCase()}`;
    return this.loginFailureLimiter.consume(key, nowMs);
  }

  checkWsConnect(ip: string, nowMs: number = Date.now()): RateCheckResult {
    return this.wsConnectLimiter.consume(ip || 'unknown', nowMs);
  }

  checkChatMessage(userId: string, nowMs: number = Date.now()): RateCheckResult {
    return this.chatMsgLimiter.consume(userId, nowMs);
  }

  checkDuplicateMessage(
    userId: string,
    text: string,
    nowMs: number = Date.now()
  ): RateCheckResult {
    const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const prev = this.lastChatByUser.get(userId);
    const DUPLICATE_WINDOW_MS = 20_000;
    if (prev && prev.text === normalized && nowMs - prev.atMs < DUPLICATE_WINDOW_MS) {
      return {
        allowed: false,
        retryAfterMs: DUPLICATE_WINDOW_MS - (nowMs - prev.atMs),
      };
    }
    this.lastChatByUser.set(userId, { text: normalized, atMs: nowMs });
    return { allowed: true, retryAfterMs: 0 };
  }

  /**
   * Computes lobby-occupancy-scaled AI replies per minute:
   * - SOLO_COUNTER: 3 replies/min
   * - STALL: 2 + clamp(lobbyUserCount, 1..4) * 2 (4/min at 1 user -> 10/min at 4 users)
   */
  getLobbyAiCapPerMin(mode: LobbyMode, lobbyUserCount: number): number {
    if (mode === 'SOLO_COUNTER') {
      return AI_SOLO_TRIGGERS_PER_MIN_USER;
    }
    const clampedUsers = Math.max(1, Math.min(4, Math.floor(lobbyUserCount) || 1));
    return 2 + clampedUsers * 2;
  }

  /**
   * Enforces per-user fairness, dynamic lobby-occupancy-aware stall budget,
   * and Solo Counter isolation so neither a single patron nor a noisy room
   * exhausts Bhaiya / Bedrock budgets.
   */
  consumeAiTrigger(
    userId: string,
    mode: LobbyMode,
    lobby?: AiLobbyContext,
    nowMs: number = Date.now()
  ): RateCheckResult {
    const userCheck = this.aiGlobalBucket.consume(userId, 1, nowMs);
    if (!userCheck.allowed) {
      return userCheck;
    }

    if (mode === 'SOLO_COUNTER') {
      const soloCheck = this.aiSoloBucket.consume(userId, 1, nowMs);
      if (!soloCheck.allowed) {
        return soloCheck;
      }
    }

    if (lobby?.stallId) {
      const roomCap = this.getLobbyAiCapPerMin(mode, lobby.lobbyUserCount);
      const cutoff = nowMs - AI_TRIGGER_WINDOW_MS;
      const existing = this.aiRoomHits.get(lobby.stallId) ?? [];
      const recent = existing.filter((ts) => ts > cutoff);

      if (recent.length >= roomCap) {
        this.aiRoomHits.set(lobby.stallId, recent);
        const oldest = recent[0] ?? nowMs;
        return {
          allowed: false,
          retryAfterMs: Math.max(1, oldest + AI_TRIGGER_WINDOW_MS - nowMs),
        };
      }

      recent.push(nowMs);
      this.aiRoomHits.set(lobby.stallId, recent);
    }

    return { allowed: true, retryAfterMs: 0 };
  }

  tryAcquireBedrockSlot(nowMs: number = Date.now()): boolean {
    this.pruneGlobalBedrockWindows(nowMs);
    if (this.inFlightBedrock >= this.maxConcurrentBedrock) {
      this.fallbacksToday += 1;
      return false;
    }
    if (
      this.globalBedrockMinHits.length >= this.globalAiMinCap ||
      this.globalBedrockDayHits.length >= this.globalAiDailyCap
    ) {
      this.fallbacksToday += 1;
      return false;
    }

    this.globalBedrockMinHits.push(nowMs);
    this.globalBedrockDayHits.push(nowMs);
    this.inFlightBedrock += 1;
    return true;
  }

  releaseBedrockSlot(): void {
    this.inFlightBedrock = Math.max(0, this.inFlightBedrock - 1);
  }

  recordBedrockFallback(nowMs: number = Date.now()): void {
    this.pruneGlobalBedrockWindows(nowMs);
    this.fallbacksToday += 1;
  }

  getAiTelemetry(nowMs: number = Date.now()): AiTelemetrySnapshot {
    this.pruneGlobalBedrockWindows(nowMs);
    return {
      callsLastMin: this.globalBedrockMinHits.length,
      callsToday: this.globalBedrockDayHits.length,
      fallbacksToday: this.fallbacksToday,
      globalMinCap: this.globalAiMinCap,
      globalDailyCap: this.globalAiDailyCap,
      inFlightBedrock: this.inFlightBedrock,
    };
  }

  private pruneGlobalBedrockWindows(nowMs: number): void {
    const minCutoff = nowMs - 60_000;
    const dayCutoff = nowMs - 24 * 60 * 60_000;
    while (this.globalBedrockMinHits.length > 0 && this.globalBedrockMinHits[0] <= minCutoff) {
      this.globalBedrockMinHits.shift();
    }
    while (this.globalBedrockDayHits.length > 0 && this.globalBedrockDayHits[0] <= dayCutoff) {
      this.globalBedrockDayHits.shift();
    }
    if (nowMs - this.fallbackDayStartedMs >= 24 * 60 * 60_000) {
      this.fallbacksToday = 0;
      this.fallbackDayStartedMs = nowMs;
    }
  }

  checkActionCooldown(
    userId: string,
    action: DebouncedAction,
    nowMs: number = Date.now()
  ): RateCheckResult {
    const key = `${userId}:${action}`;
    const lastMs = this.actionCooldowns.get(key);
    if (lastMs !== undefined && nowMs - lastMs < ACTION_COOLDOWN_MS) {
      return {
        allowed: false,
        retryAfterMs: ACTION_COOLDOWN_MS - (nowMs - lastMs),
      };
    }
    this.actionCooldowns.set(key, nowMs);
    return { allowed: true, retryAfterMs: 0 };
  }

  sweep(nowMs: number = Date.now()): void {
    this.wsConnectLimiter.sweep(nowMs);
    this.httpLimiter.sweep(nowMs);
    this.signupLimiter.sweep(nowMs);
    this.guestSessionLimiter.sweep(nowMs);
    this.customLobbyLimiter.sweep(nowMs);
    this.loginFailureLimiter.sweep(nowMs);
    this.chatMsgLimiter.sweep(nowMs);
    this.aiGlobalBucket.sweep(nowMs);
    this.aiSoloBucket.sweep(nowMs);
    this.pruneGlobalBedrockWindows(nowMs);

    const aiCutoff = nowMs - AI_TRIGGER_WINDOW_MS;
    for (const [stallId, timestamps] of this.aiRoomHits.entries()) {
      const recent = timestamps.filter((ts) => ts > aiCutoff);
      if (recent.length === 0) {
        this.aiRoomHits.delete(stallId);
      } else {
        this.aiRoomHits.set(stallId, recent);
      }
    }

    for (const [key, lastMs] of this.actionCooldowns.entries()) {
      if (nowMs - lastMs > 60_000) {
        this.actionCooldowns.delete(key);
      }
    }

    for (const [userId, entry] of this.lastChatByUser.entries()) {
      if (nowMs - entry.atMs > 60_000) {
        this.lastChatByUser.delete(userId);
      }
    }
  }

  dispose(): void {
    clearInterval(this.sweepTimer);
    this.actionCooldowns.clear();
    this.lastChatByUser.clear();
    this.aiRoomHits.clear();
  }
}
