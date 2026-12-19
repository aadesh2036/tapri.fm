import { randomBytes } from 'node:crypto';
import { clearInterval, setInterval } from 'node:timers';
import type {
  CustomLobbySummary,
  LobbyMode,
  LobbyStatsPayload,
  RoomSnapshotPayload,
  ServerEvent,
} from '../../../shared/protocol.js';
import type { AuthRole, WsModeHint } from '../auth/authProvider.js';
import { createTapriRepo } from '../repo/tapriRepo.js';
import {
  DEFAULT_ROOM_ID,
  formatStallLabel,
  type ITapriRepo,
} from '../repo/types.js';
import { SecurityGuard, stripControlChars } from '../security/guard.js';
import { BhaiyaAgent } from './bhaiyaAgent.js';
import { PACKED_MESSAGE, type CapacityGuard } from './capacityGuard.js';
import { RadioClockService } from './radioClock.js';

export const DEFAULT_EMPTY_STALL_GC_MS = 60_000;
export const DEFAULT_MAX_CUSTOM_STALLS = 50;
const CUSTOM_CODE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,19}$/;
const PUBLIC_STALL_ID_RE = /^stall-\d{2}$/i;
const INVITE_PREFIXES = ['CHAI', 'ADDA', 'LOFI', 'KAWA', 'DESI'] as const;
const INVITE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function normalizeCustomInviteCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (/^priv-/i.test(candidate)) {
    candidate = candidate.slice(5);
  }
  if (!CUSTOM_CODE_RE.test(candidate)) return null;
  if (PUBLIC_STALL_ID_RE.test(candidate) || /^solo-/i.test(candidate)) return null;
  return candidate.toUpperCase();
}

export function sanitizeCustomStallName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Private Adda';
  const cleaned = stripControlChars(raw).replace(/\s+/g, ' ').trim().slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'Private Adda';
}

function generateCustomInviteCode(existingCheck: (code: string) => boolean): string {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const prefix = INVITE_PREFIXES[attempt % INVITE_PREFIXES.length];
    const bytes = randomBytes(4);
    let suffix = '';
    for (let i = 0; i < 4; i += 1) {
      suffix += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
    }
    const candidate = `${prefix}-${suffix}`;
    if (!existingCheck(candidate)) {
      return candidate;
    }
  }
  return `TAPRI-${randomBytes(2).toString('hex').toUpperCase()}`;
}

export interface ConnectionSession {
  connectionId: string;
  userId: string;
  nickname: string;
  role: AuthRole;
  stallId: string;
  mode: LobbyMode;
  ip: string;
  connectedAtMs: number;
  sessionExpiresAtMs?: number;
}

export interface ManagedRoom {
  stallId: string;
  stallLabel: string;
  mode: Extract<LobbyMode, 'STALL' | 'SOLO_COUNTER'>;
  isPrivate?: boolean;
  inviteCode?: string;
  stallName?: string;
  repo: ITapriRepo;
  radio: RadioClockService;
  bhaiya: BhaiyaAgent;
  connections: Set<string>;
  seatedHumanCount: number;
  emptySinceMs: number | null;
  ownerUserId?: string;
}

export interface StallManagerOptions {
  capacityGuard: CapacityGuard;
  sendToConnection: (connectionId: string, event: ServerEvent) => Promise<void> | void;
  securityGuard?: SecurityGuard;
  emptyStallGcMs?: number;
  maxCustomStalls?: number;
  maxConnsPerIp?: number;
  maxConnsPerUser?: number;
}

export type AllocateResult =
  | { ok: true; session: ConnectionSession; room: ManagedRoom }
  | {
      ok: false;
      code:
        | 'PACKED'
        | 'PRIVATE_STALL_FULL'
        | 'INVALID_CUSTOM_CODE'
        | 'IP_CONN_LIMIT'
        | 'USER_CONN_LIMIT';
      message: string;
      reason: string;
    };

export type CreateCustomLobbyResult =
  | { ok: true; summary: CustomLobbySummary }
  | { ok: false; code: 'PACKED' | 'INVALID_CUSTOM_CODE'; message: string };

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export class StallManager {
  private readonly capacityGuard: CapacityGuard;
  private readonly sendToConnection: StallManagerOptions['sendToConnection'];
  private readonly securityGuard?: SecurityGuard;
  private readonly maxStalls: number;
  private readonly maxSoloCounters: number;
  private readonly maxCustomStalls: number;
  private readonly maxConnsPerIp: number;
  private readonly maxConnsPerUser: number;
  private readonly emptyStallGcMs: number;

  private readonly stalls = new Map<string, ManagedRoom>();
  private readonly privateStalls = new Map<string, ManagedRoom>();
  private readonly soloCounters = new Map<string, ManagedRoom>();
  private readonly sessions = new Map<string, ConnectionSession>();
  private allocationQueue: Promise<void> = Promise.resolve();
  private readonly gcTimer: ReturnType<typeof setInterval>;
  private disposed = false;

  constructor(options: StallManagerOptions) {
    this.capacityGuard = options.capacityGuard;
    this.sendToConnection = options.sendToConnection;
    this.securityGuard = options.securityGuard;
    const cfg = this.capacityGuard.getConfig();
    this.maxStalls = cfg.maxStalls;
    this.maxSoloCounters = cfg.maxSoloCounters;
    this.maxCustomStalls =
      options.maxCustomStalls ??
      parsePositiveInt(process.env.MAX_CUSTOM_STALLS, DEFAULT_MAX_CUSTOM_STALLS);
    this.maxConnsPerIp =
      options.maxConnsPerIp ?? parsePositiveInt(process.env.MAX_CONNS_PER_IP, 12);
    this.maxConnsPerUser =
      options.maxConnsPerUser ?? parsePositiveInt(process.env.MAX_CONNS_PER_USER, 6);
    this.emptyStallGcMs =
      options.emptyStallGcMs ??
      parsePositiveInt(process.env.EMPTY_STALL_GC_MS, DEFAULT_EMPTY_STALL_GC_MS);

    const sweepEveryMs = Math.max(50, Math.min(10_000, Math.floor(this.emptyStallGcMs / 3)));
    this.gcTimer = setInterval(() => {
      this.sweepEmptyStalls();
    }, sweepEveryMs);
    this.gcTimer.unref();
  }

  async ensureInitialized(): Promise<void> {
    if (!this.stalls.has(DEFAULT_ROOM_ID)) {
      await this.createStall(DEFAULT_ROOM_ID);
    }
  }

  getSession(connectionId: string): ConnectionSession | undefined {
    return this.sessions.get(connectionId);
  }

  getRoomForConnection(connectionId: string): ManagedRoom | undefined {
    const session = this.sessions.get(connectionId);
    if (!session) return undefined;
    return (
      this.stalls.get(session.stallId) ??
      this.privateStalls.get(session.stallId) ??
      this.soloCounters.get(session.stallId)
    );
  }

  getPublicStall(stallId: string = DEFAULT_ROOM_ID): ManagedRoom | undefined {
    const cleanId = stallId.trim() || DEFAULT_ROOM_ID;
    if (cleanId.startsWith('solo-')) {
      return undefined;
    }
    const maybeCode = normalizeCustomInviteCode(cleanId);
    if (cleanId.startsWith('priv-') && maybeCode) {
      return this.privateStalls.get(`priv-${maybeCode}`);
    }
    return this.stalls.get(cleanId) ?? (maybeCode ? this.privateStalls.get(`priv-${maybeCode}`) : undefined);
  }

  getCustomLobbySummary(rawCode: string): CustomLobbySummary | null {
    const code = normalizeCustomInviteCode(rawCode);
    if (!code) return null;
    const room = this.privateStalls.get(`priv-${code}`);
    if (!room) return null;
    return {
      inviteCode: code,
      stallId: room.stallId,
      stallName: room.stallName || 'Private Adda',
      seatedHumanCount: room.seatedHumanCount,
      onlineCount: room.connections.size,
      maxSeats: 4,
      isFull: room.seatedHumanCount >= 4,
    };
  }

  async createCustomLobby(input?: {
    name?: string;
    code?: string;
  }): Promise<CreateCustomLobbyResult> {
    return this.runLocked(async () => {
      if (this.disposed) {
        return { ok: false, code: 'PACKED', message: PACKED_MESSAGE };
      }

      let code: string;
      if (input?.code !== undefined && input.code.trim().length > 0) {
        const normalized = normalizeCustomInviteCode(input.code);
        if (!normalized) {
          return {
            ok: false,
            code: 'INVALID_CUSTOM_CODE',
            message: 'Invite code must be 3-20 letters, numbers, underscores or hyphens.',
          };
        }
        code = normalized;
      } else {
        code = generateCustomInviteCode((candidate) =>
          this.privateStalls.has(`priv-${candidate}`)
        );
      }

      const stallId = `priv-${code}`;
      const existing = this.privateStalls.get(stallId);
      if (existing) {
        return {
          ok: true,
          summary: {
            inviteCode: code,
            stallId: existing.stallId,
            stallName: existing.stallName || 'Private Adda',
            seatedHumanCount: existing.seatedHumanCount,
            onlineCount: existing.connections.size,
            maxSeats: 4,
            isFull: existing.seatedHumanCount >= 4,
          },
        };
      }

      if (this.privateStalls.size >= this.maxCustomStalls) {
        return {
          ok: false,
          code: 'PACKED',
          message: 'Private tapri tables are full right now — try joining Public Adda!',
        };
      }

      const stallName = sanitizeCustomStallName(input?.name);
      const room = await this.createPrivateStall(code, stallName);
      return {
        ok: true,
        summary: {
          inviteCode: code,
          stallId: room.stallId,
          stallName,
          seatedHumanCount: room.seatedHumanCount,
          onlineCount: room.connections.size,
          maxSeats: 4,
          isFull: room.seatedHumanCount >= 4,
        },
      };
    });
  }

  hasOpenStall(): boolean {
    for (const stall of this.stalls.values()) {
      if (stall.seatedHumanCount < 4) {
        return true;
      }
    }
    return this.stalls.size < this.maxStalls;
  }

  getLobbySummary(): {
    activeStalls: number;
    maxStalls: number;
    soloUsers: number;
    seatedUsers: number;
    totalOnline: number;
    uniqueActiveUsers: number;
    uniqueActiveIps: number;
    openStallAvailable: boolean;
  } {
    let seatedUsers = 0;
    for (const stall of this.stalls.values()) {
      seatedUsers += stall.seatedHumanCount;
    }
    for (const priv of this.privateStalls.values()) {
      seatedUsers += priv.seatedHumanCount;
    }
    for (const solo of this.soloCounters.values()) {
      seatedUsers += solo.seatedHumanCount;
    }
    const activeUsers = new Set<string>();
    const activeIps = new Set<string>();
    for (const session of this.sessions.values()) {
      activeUsers.add(session.userId);
      activeIps.add(session.ip);
    }
    return {
      activeStalls: this.stalls.size,
      maxStalls: this.maxStalls,
      soloUsers: this.soloCounters.size,
      seatedUsers,
      totalOnline: this.sessions.size,
      uniqueActiveUsers: activeUsers.size,
      uniqueActiveIps: activeIps.size,
      openStallAvailable: this.hasOpenStall(),
    };
  }

  async allocateConnection(params: {
    connectionId: string;
    userId: string;
    nickname: string;
    role: AuthRole;
    ip: string;
    sessionExpiresAtMs?: number;
    stallHint?: string;
    modeHint?: WsModeHint;
  }): Promise<AllocateResult> {
    return this.runLocked(async () => {
      if (this.disposed) {
        return {
          ok: false,
          code: 'PACKED',
          message: PACKED_MESSAGE,
          reason: 'Server is shutting down.',
        };
      }

      const capCheck = this.capacityGuard.canAcceptConnection({
        totalConnections: this.sessions.size,
        activeStalls: this.stalls.size,
        soloCounters: this.soloCounters.size,
      });
      if (!capCheck.allowed) {
        return {
          ok: false,
          code: capCheck.code,
          message: capCheck.message,
          reason: capCheck.reason,
        };
      }

      let ipConnections = 0;
      let userConnections = 0;
      for (const existing of this.sessions.values()) {
        if (existing.ip === params.ip) ipConnections += 1;
        if (existing.userId === params.userId) userConnections += 1;
      }

      if (ipConnections >= this.maxConnsPerIp) {
        return {
          ok: false,
          code: 'IP_CONN_LIMIT',
          message: 'Too many active tapri tabs from your IP — close an extra tab and retry.',
          reason: `IP ${params.ip} reached MAX_CONNS_PER_IP (${this.maxConnsPerIp}).`,
        };
      }

      if (userConnections >= this.maxConnsPerUser) {
        return {
          ok: false,
          code: 'USER_CONN_LIMIT',
          message: 'Too many concurrent windows on this account.',
          reason: `User ${params.userId} reached MAX_CONNS_PER_USER (${this.maxConnsPerUser}).`,
        };
      }

      await this.ensureInitialized();

      let targetRoom: ManagedRoom | null = null;

      if (params.modeHint === 'solo') {
        targetRoom = await this.getOrCreateSoloCounter(params.userId, params.nickname);
        if (!targetRoom) {
          return {
            ok: false,
            code: 'PACKED',
            message: PACKED_MESSAGE,
            reason: `Solo counter capacity reached (${this.maxSoloCounters}).`,
          };
        }
      } else if (params.stallHint && params.stallHint.startsWith('priv-')) {
        const inviteCode = normalizeCustomInviteCode(params.stallHint);
        if (!inviteCode) {
          return {
            ok: false,
            code: 'INVALID_CUSTOM_CODE',
            message: 'That private tapri invite link looks invalid.',
            reason: 'Invalid custom stall invite code.',
          };
        }
        const privId = `priv-${inviteCode}`;
        let privateRoom = this.privateStalls.get(privId);
        if (!privateRoom) {
          if (this.privateStalls.size >= this.maxCustomStalls) {
            return {
              ok: false,
              code: 'PACKED',
              message: PACKED_MESSAGE,
              reason: `Private stall capacity reached (${this.maxCustomStalls}).`,
            };
          }
          privateRoom = await this.createPrivateStall(inviteCode, `Adda ${inviteCode}`);
        }
        if (privateRoom.seatedHumanCount >= 4) {
          return {
            ok: false,
            code: 'PRIVATE_STALL_FULL',
            message: `Private tapri [${inviteCode}] is full (4/4 friends seated). Join Public Adda instead!`,
            reason: `Private stall ${privId} is full.`,
          };
        }
        targetRoom = privateRoom;
      } else {
        targetRoom = await this.findOrCreateStallForJoin(params.stallHint);
        if (!targetRoom) {
          // All MAX_STALLS are full (4 seated humans each) -> overflow to Solo Counter.
          targetRoom = await this.getOrCreateSoloCounter(params.userId, params.nickname);
          if (!targetRoom) {
            return {
              ok: false,
              code: 'PACKED',
              message: PACKED_MESSAGE,
              reason: 'All stalls and solo counters are full.',
            };
          }
        }
      }

      targetRoom.emptySinceMs = null;
      targetRoom.connections.add(params.connectionId);
      await targetRoom.repo.registerConnection(params.connectionId, params.userId);
      const counts = await targetRoom.repo.getCounts();
      targetRoom.seatedHumanCount = counts.seatedHumanCount;

      const session: ConnectionSession = {
        connectionId: params.connectionId,
        userId: params.userId,
        nickname: params.nickname,
        role: params.role,
        stallId: targetRoom.stallId,
        mode: targetRoom.mode,
        ip: params.ip,
        connectedAtMs: Date.now(),
        ...(params.sessionExpiresAtMs !== undefined
          ? { sessionExpiresAtMs: params.sessionExpiresAtMs }
          : {}),
      };
      this.sessions.set(params.connectionId, session);

      return { ok: true, session, room: targetRoom };
    });
  }

  async buildSnapshotForConnection(connectionId: string): Promise<RoomSnapshotPayload | null> {
    const session = this.sessions.get(connectionId);
    const room = this.getRoomForConnection(connectionId);
    if (!session || !room) return null;

    const summary = this.getLobbySummary();
    return room.repo.getSnapshot(room.radio.getState(), room.bhaiya.getIsTyping(), {
      userId: session.userId,
      nickname: session.nickname,
      stallId: room.stallId,
      stallLabel: room.stallLabel,
      mode: room.mode,
      isPrivate: room.isPrivate,
      inviteCode: room.inviteCode,
      stallName: room.stallName,
      activeStalls: summary.activeStalls,
      maxStalls: summary.maxStalls,
      soloUsers: summary.soloUsers,
      openStallAvailable: summary.openStallAvailable,
    });
  }

  async onStallTopologyChanged(stallId: string, seatedHumanCount: number): Promise<void> {
    const room =
      this.stalls.get(stallId) ??
      this.privateStalls.get(stallId) ??
      this.soloCounters.get(stallId);
    if (room) {
      room.seatedHumanCount = seatedHumanCount;
    }
    await this.broadcastLobbyStatsToSoloUsers();
  }

  async transferSoloToOpenStall(connectionId: string): Promise<void> {
    await this.runLocked(async () => {
      const session = this.sessions.get(connectionId);
      if (!session) return;

      if (session.mode !== 'SOLO_COUNTER') {
        await this.sendToConnection(connectionId, {
          type: 'ERROR',
          payload: {
            code: 'ALREADY_IN_STALL',
            message: 'You are already in a live chai stall.',
          },
          serverTimeMs: Date.now(),
        });
        return;
      }

      const targetStall = await this.findOrCreateStallForJoin();
      if (!targetStall) {
        await this.sendToConnection(connectionId, {
          type: 'ERROR',
          payload: {
            code: 'NO_OPEN_STALL',
            message: 'All stalls are full right now — hang tight at the Solo Counter!',
          },
          serverTimeMs: Date.now(),
        });
        return;
      }

      const soloRoom = this.soloCounters.get(session.stallId);
      if (soloRoom) {
        soloRoom.connections.delete(connectionId);
        await soloRoom.repo.unregisterConnection(connectionId);
        if (soloRoom.connections.size === 0) {
          soloRoom.bhaiya.dispose();
          this.soloCounters.delete(soloRoom.stallId);
        }
      }

      targetStall.emptySinceMs = null;
      targetStall.connections.add(connectionId);
      await targetStall.repo.registerConnection(connectionId, session.userId);
      const counts = await targetStall.repo.getCounts();
      targetStall.seatedHumanCount = counts.seatedHumanCount;

      session.stallId = targetStall.stallId;
      session.mode = 'STALL';

      const snapshot = await this.buildSnapshotForConnection(connectionId);
      const nowMs = Date.now();
      if (snapshot) {
        await this.sendToConnection(connectionId, {
          type: 'STALL_TRANSFER',
          payload: snapshot,
          serverTimeMs: nowMs,
        });

        await this.broadcastToRoom(
          targetStall,
          {
            type: 'SEAT_UPDATED',
            payload: {
              seats: snapshot.seats,
              onlineCount: snapshot.onlineCount,
              seatedHumanCount: snapshot.seatedHumanCount,
              openStallAvailable: this.hasOpenStall(),
            },
            serverTimeMs: nowMs,
          },
          connectionId
        );
      }

      await this.broadcastLobbyStatsToSoloUsers();
    });
  }

  async disconnectConnection(connectionId: string): Promise<void> {
    const session = this.sessions.get(connectionId);
    if (!session) return;
    this.sessions.delete(connectionId);

    const room =
      this.stalls.get(session.stallId) ??
      this.privateStalls.get(session.stallId) ??
      this.soloCounters.get(session.stallId);
    if (!room) {
      await this.broadcastLobbyStatsToSoloUsers();
      return;
    }

    room.connections.delete(connectionId);
    if (room.connections.size === 0) {
      room.bhaiya.cancelPendingReplies();
    }
    const result = await room.repo.unregisterConnection(connectionId);
    room.seatedHumanCount = result.seatedHumanCount;
    room.bhaiya.onSeatCountChanged(result.seatedHumanCount);

    if (room.mode === 'SOLO_COUNTER') {
      if (room.connections.size === 0) {
        await room.repo.clearMessages();
        room.bhaiya.dispose();
        this.soloCounters.delete(room.stallId);
      }
    } else {
      if (room.connections.size === 0) {
        await room.repo.clearMessages();
        room.seatedHumanCount = 0;
        if (room.stallId !== DEFAULT_ROOM_ID) {
          room.emptySinceMs = Date.now();
        }
      }

      await this.broadcastToRoom(room, {
        type: 'SEAT_UPDATED',
        payload: {
          seats: result.seats,
          onlineCount: result.onlineCount,
          seatedHumanCount: result.seatedHumanCount,
          openStallAvailable: this.hasOpenStall(),
        },
        serverTimeMs: Date.now(),
      });
    }

    await this.broadcastLobbyStatsToSoloUsers();
  }

  isSessionActiveAndValid(connectionId: string, nowMs: number = Date.now()): boolean {
    const session = this.sessions.get(connectionId);
    if (!session) return false;
    if (session.sessionExpiresAtMs !== undefined && nowMs >= session.sessionExpiresAtMs) {
      return false;
    }
    const room = this.getRoomForConnection(connectionId);
    return Boolean(room && room.connections.has(connectionId));
  }

  getExpiredSessionConnectionIds(nowMs: number = Date.now()): string[] {
    const expired: string[] = [];
    for (const [connId, session] of this.sessions.entries()) {
      if (session.sessionExpiresAtMs !== undefined && nowMs >= session.sessionExpiresAtMs) {
        expired.push(connId);
      }
    }
    return expired;
  }

  async broadcastLobbyStatsToSoloUsers(): Promise<void> {
    if (this.soloCounters.size === 0) return;
    const summary = this.getLobbySummary();
    const nowMs = Date.now();

    for (const soloRoom of this.soloCounters.values()) {
      const payload: LobbyStatsPayload = {
        stallId: soloRoom.stallId,
        stallLabel: soloRoom.stallLabel,
        mode: 'SOLO_COUNTER',
        stallSeatedCount: soloRoom.seatedHumanCount,
        activeStalls: summary.activeStalls,
        maxStalls: summary.maxStalls,
        soloUsers: summary.soloUsers,
        totalOnline: summary.totalOnline,
        openStallAvailable: summary.openStallAvailable,
      };
      await this.broadcastToRoom(soloRoom, {
        type: 'LOBBY_STATS',
        payload,
        serverTimeMs: nowMs,
      });
    }
  }

  async broadcastToRoom(
    room: ManagedRoom,
    event: ServerEvent,
    excludeConnectionId?: string
  ): Promise<void> {
    for (const connId of room.connections) {
      if (excludeConnectionId && connId === excludeConnectionId) continue;
      await this.sendToConnection(connId, event);
    }
  }

  sweepEmptyStalls(nowMs: number = Date.now()): string[] {
    const reclaimed: string[] = [];
    for (const [stallId, stall] of this.stalls.entries()) {
      if (stallId === DEFAULT_ROOM_ID) continue;
      if (
        stall.connections.size === 0 &&
        stall.seatedHumanCount === 0 &&
        stall.emptySinceMs !== null &&
        nowMs - stall.emptySinceMs >= this.emptyStallGcMs
      ) {
        stall.bhaiya.dispose();
        this.stalls.delete(stallId);
        reclaimed.push(stallId);
      }
    }
    for (const [stallId, stall] of this.privateStalls.entries()) {
      if (
        stall.connections.size === 0 &&
        stall.seatedHumanCount === 0 &&
        stall.emptySinceMs !== null &&
        nowMs - stall.emptySinceMs >= this.emptyStallGcMs
      ) {
        stall.bhaiya.dispose();
        this.privateStalls.delete(stallId);
        reclaimed.push(stallId);
      }
    }
    return reclaimed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.gcTimer);

    for (const stall of this.stalls.values()) {
      stall.bhaiya.dispose();
    }
    for (const priv of this.privateStalls.values()) {
      priv.bhaiya.dispose();
    }
    for (const solo of this.soloCounters.values()) {
      solo.bhaiya.dispose();
    }
    this.stalls.clear();
    this.privateStalls.clear();
    this.soloCounters.clear();
    this.sessions.clear();
  }

  private runLocked<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.allocationQueue.then(fn, fn);
    this.allocationQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async findOrCreateStallForJoin(stallHint?: string): Promise<ManagedRoom | null> {
    // 1) Explicit ?stall=<code> match if < 4 seated humans
    if (stallHint) {
      const hinted = this.stalls.get(stallHint);
      if (hinted && hinted.seatedHumanCount < 4) {
        return hinted;
      }
    }

    const active = Array.from(this.stalls.values());

    // 2) Fill-first: stalls with 1..3 seated humans (highest seated count first, then stallId)
    const partiallyFilled = active
      .filter((s) => s.seatedHumanCount >= 1 && s.seatedHumanCount <= 3)
      .sort(
        (a, b) =>
          b.seatedHumanCount - a.seatedHumanCount || a.stallId.localeCompare(b.stallId)
      );
    if (partiallyFilled.length > 0) {
      return partiallyFilled[0];
    }

    // 3) Empty existing stalls (0 seated humans, e.g. stall-01)
    const emptyStalls = active
      .filter((s) => s.seatedHumanCount === 0)
      .sort((a, b) => a.stallId.localeCompare(b.stallId));
    if (emptyStalls.length > 0) {
      return emptyStalls[0];
    }

    // 4) Create next stall-XX if under MAX_STALLS
    if (this.stalls.size < this.maxStalls) {
      const nextStallId = this.allocateNextStallId();
      if (nextStallId) {
        return this.createStall(nextStallId);
      }
    }

    return null;
  }

  private allocateNextStallId(): string | null {
    for (let idx = 1; idx <= this.maxStalls; idx += 1) {
      const candidate = `stall-${String(idx).padStart(2, '0')}`;
      if (!this.stalls.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private async createStall(stallId: string): Promise<ManagedRoom> {
    const repo = createTapriRepo({ roomId: stallId, initialMode: 'stall' });
    await repo.ensureInitialized();
    await repo.reconcileOnBoot();
    const persistedRadio = await repo.getRadioState();
    const radio = new RadioClockService(persistedRadio ?? undefined);
    const counts = await repo.getCounts();

    const room: ManagedRoom = {
      stallId,
      stallLabel: formatStallLabel(stallId),
      mode: 'STALL',
      repo,
      radio,
      bhaiya: null as unknown as BhaiyaAgent,
      connections: new Set<string>(),
      seatedHumanCount: counts.seatedHumanCount,
      emptySinceMs: stallId === DEFAULT_ROOM_ID ? null : Date.now(),
    };

    room.bhaiya = new BhaiyaAgent({
      repo,
      securityGuard: this.securityGuard,
      hasActiveUsers: () => room.connections.size > 0,
      broadcast: (event, excludeConnectionId) =>
        this.broadcastToRoom(room, event, excludeConnectionId),
    });

    this.stalls.set(stallId, room);
    return room;
  }

  private async createPrivateStall(inviteCode: string, stallName: string): Promise<ManagedRoom> {
    const stallId = `priv-${inviteCode}`;
    const repo = createTapriRepo({
      roomId: stallId,
      initialMode: 'private',
      customName: stallName,
      inviteCode,
    });
    await repo.ensureInitialized();
    await repo.reconcileOnBoot();
    const radio = new RadioClockService();
    const counts = await repo.getCounts();

    const room: ManagedRoom = {
      stallId,
      stallLabel: formatStallLabel(stallId, stallName),
      mode: 'STALL',
      isPrivate: true,
      inviteCode,
      stallName,
      repo,
      radio,
      bhaiya: null as unknown as BhaiyaAgent,
      connections: new Set<string>(),
      seatedHumanCount: counts.seatedHumanCount,
      emptySinceMs: Date.now(),
    };

    room.bhaiya = new BhaiyaAgent({
      repo,
      securityGuard: this.securityGuard,
      hasActiveUsers: () => room.connections.size > 0,
      broadcast: (event, excludeConnectionId) =>
        this.broadcastToRoom(room, event, excludeConnectionId),
    });

    this.privateStalls.set(stallId, room);
    return room;
  }

  private async getOrCreateSoloCounter(
    userId: string,
    nickname: string
  ): Promise<ManagedRoom | null> {
    const soloId = `solo-${userId}`;
    const existing = this.soloCounters.get(soloId);
    if (existing) {
      return existing;
    }

    if (this.soloCounters.size >= this.maxSoloCounters) {
      return null;
    }

    const repo = createTapriRepo({
      roomId: soloId,
      initialMode: 'solo',
      soloUser: { userId, nickname },
    });
    await repo.ensureInitialized();
    const radio = new RadioClockService();
    const counts = await repo.getCounts();

    const room: ManagedRoom = {
      stallId: soloId,
      stallLabel: formatStallLabel(soloId),
      mode: 'SOLO_COUNTER',
      repo,
      radio,
      bhaiya: null as unknown as BhaiyaAgent,
      connections: new Set<string>(),
      seatedHumanCount: counts.seatedHumanCount,
      emptySinceMs: null,
      ownerUserId: userId,
    };

    room.bhaiya = new BhaiyaAgent({
      repo,
      securityGuard: this.securityGuard,
      hasActiveUsers: () => room.connections.size > 0,
      broadcast: (event, excludeConnectionId) =>
        this.broadcastToRoom(room, event, excludeConnectionId),
    });

    this.soloCounters.set(soloId, room);
    return room;
  }
}
