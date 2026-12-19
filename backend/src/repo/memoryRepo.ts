import type {
  ChatMessage,
  RadioSyncState,
  RoomSnapshotPayload,
  Seat,
  SeatId,
} from '../../../shared/protocol.js';
import {
  DEFAULT_ROOM_ID,
  MAX_CHAT_MESSAGES,
  META_SK,
  SEAT_IDS,
  computeNext6AmIstEpochSec,
  countSeatedHumans,
  createEmptySeat,
  createInitialAmbientMessages,
  createInitialPrivateMessages,
  createInitialPrivateSeats,
  createInitialSeats,
  createInitialSoloMessages,
  createInitialSoloSeats,
  formatStallLabel,
  isValidSeatId,
  makeRoomPk,
  resolveBeanieColor,
  type ClaimSeatInput,
  type ClaimSeatResult,
  type ConnectionItem,
  type CreateRepoOptions,
  type InitialRoomMode,
  type ITapriRepo,
  type LeaveSeatResult,
  type MessageItem,
  type RoomCounts,
  type RoomMetaItem,
  type SeatItem,
  type SnapshotContext,
  type SoloSeedUser,
  type UnregisterConnectionResult,
} from './types.js';

export class MemoryTapriRepo implements ITapriRepo {
  readonly roomId: string;
  private readonly roomPk: `ROOM#${string}`;
  private readonly initialMode: InitialRoomMode;
  private readonly soloUser?: SoloSeedUser;
  private readonly customName?: string;
  private readonly inviteCode?: string;
  private readonly seats = new Map<SeatId, SeatItem>();
  private readonly connections = new Map<string, ConnectionItem>();
  private messages: MessageItem[] = [];
  private roomMeta: RoomMetaItem | null = null;
  private initialized = false;

  constructor(options?: CreateRepoOptions) {
    this.roomId = options?.roomId?.trim() || DEFAULT_ROOM_ID;
    this.roomPk = makeRoomPk(this.roomId);
    this.initialMode = options?.initialMode ?? 'stall';
    this.soloUser = options?.soloUser;
    this.customName = options?.customName;
    this.inviteCode = options?.inviteCode;
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      this.sweepExpired();
      return;
    }

    const nowMs = Date.now();
    const seedSeats =
      this.initialMode === 'solo' && this.soloUser
        ? createInitialSoloSeats(this.soloUser.userId, this.soloUser.nickname)
        : this.initialMode === 'private'
          ? createInitialPrivateSeats()
          : createInitialSeats();
    for (const seat of seedSeats) {
      this.seats.set(seat.id, this.toSeatItem(seat, nowMs));
    }

    const seedMessages =
      this.initialMode === 'solo' && this.soloUser
        ? createInitialSoloMessages(this.soloUser.nickname, nowMs)
        : this.initialMode === 'private'
          ? createInitialPrivateMessages(
              this.customName || 'Private Adda',
              this.inviteCode || this.roomId.replace(/^priv-/, ''),
              nowMs
            )
          : createInitialAmbientMessages(nowMs);
    this.messages = seedMessages.map((msg) => this.toMessageItem(msg, nowMs));
    this.initialized = true;
  }

  async registerConnection(
    connectionId: string,
    clientId?: string
  ): Promise<{ onlineCount: number }> {
    await this.ensureInitialized();
    const nowMs = Date.now();
    const existing = this.connections.get(connectionId);
    const resolvedClientId = clientId?.trim() || existing?.clientId || `conn:${connectionId}`;

    this.connections.set(connectionId, {
      PK: this.roomPk,
      SK: `CONN#${connectionId}`,
      entityType: 'CONNECTION',
      connectionId,
      clientId: resolvedClientId,
      connectedAtMs: existing?.connectedAtMs ?? nowMs,
      lastSeenAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    });

    return { onlineCount: this.connections.size };
  }

  async bindClient(connectionId: string, clientId: string): Promise<void> {
    await this.ensureInitialized();
    const cleanClientId = clientId.trim();
    if (!cleanClientId) return;

    const nowMs = Date.now();
    const existing = this.connections.get(connectionId);
    if (existing) {
      existing.clientId = cleanClientId;
      existing.lastSeenAtMs = nowMs;
      existing.ttl = computeNext6AmIstEpochSec(nowMs);
    } else {
      await this.registerConnection(connectionId, cleanClientId);
    }
  }

  async unregisterConnection(connectionId: string): Promise<UnregisterConnectionResult> {
    await this.ensureInitialized();
    const conn = this.connections.get(connectionId) ?? null;
    this.connections.delete(connectionId);

    let freedSeat: Seat | null = null;
    if (conn) {
      const stillConnected = Array.from(this.connections.values()).some(
        (other) => other.clientId === conn.clientId
      );
      if (!stillConnected) {
        const heldSeat = this.findHumanSeatItemByClientId(conn.clientId);
        if (heldSeat) {
          freedSeat = this.fromSeatItem(heldSeat);
          const nowMs = Date.now();
          this.seats.set(heldSeat.seatId, this.toSeatItem(createEmptySeat(heldSeat.seatId), nowMs));
        }
      }
    }

    if (this.connections.size === 0) {
      await this.clearMessages();
    }

    const seats = this.toSeatArray();
    return {
      freedSeat,
      clientId: conn?.clientId ?? null,
      seats,
      onlineCount: this.connections.size,
      seatedHumanCount: countSeatedHumans(seats),
    };
  }

  async getSeats(): Promise<Seat[]> {
    await this.ensureInitialized();
    return this.toSeatArray();
  }

  async getSeatByClientId(clientId: string): Promise<Seat | null> {
    await this.ensureInitialized();
    const item = this.findHumanSeatItemByClientId(clientId);
    return item ? this.fromSeatItem(item) : null;
  }

  async claimSeat(input: ClaimSeatInput): Promise<ClaimSeatResult> {
    await this.ensureInitialized();
    if (!isValidSeatId(input.seatId)) {
      return {
        ok: false,
        code: 'INVALID_SEAT',
        message: 'Choose a valid stool from 1 to 4.',
      };
    }

    const target = this.seats.get(input.seatId);
    if (target && target.isOccupied && !target.isAmbient) {
      if (target.clientId === input.clientId) {
        return {
          ok: false,
          code: 'ALREADY_SEATED',
          message: `You are already seated on Stool #${input.seatId}.`,
        };
      }
      return {
        ok: false,
        code: 'SEAT_TAKEN',
        message: 'Stool just taken! Pick another spot.',
      };
    }

    const previousConnClientId = this.connections.get(input.connectionId)?.clientId;
    const seatHeldByClient = this.findHumanSeatItemByClientId(input.clientId);
    const seatHeldByConn =
      previousConnClientId && previousConnClientId !== input.clientId
        ? this.findHumanSeatItemByClientId(previousConnClientId)
        : null;
    const existingHumanSeat = seatHeldByClient ?? seatHeldByConn;

    if (existingHumanSeat) {
      return {
        ok: false,
        code: 'ALREADY_SEATED',
        message: `You're already sitting on Stool #${existingHumanSeat.seatId}. Stand up first to switch!`,
      };
    }

    await this.bindClient(input.connectionId, input.clientId);

    const nowMs = Date.now();
    let displacedAmbient = Boolean(target?.isOccupied && target.isAmbient);

    const claimedSeat: Seat = {
      id: input.seatId,
      isOccupied: true,
      isAmbient: false,
      clientId: input.clientId,
      name: input.name,
      presetId: input.presetId,
      jacketColor: input.jacketColor,
      beanieColor: resolveBeanieColor(input.presetId),
    };

    this.seats.set(input.seatId, this.toSeatItem(claimedSeat, nowMs));

    // Strict Ambient Regular Rule: once >= 2 humans are seated, clear ambient Kabir from Stool 1.
    let seats = this.toSeatArray();
    const seatedHumanCount = countSeatedHumans(seats);
    const seat1 = this.seats.get(1);
    if (seatedHumanCount >= 2 && seat1?.isOccupied && seat1.isAmbient) {
      this.seats.set(1, this.toSeatItem(createEmptySeat(1), nowMs));
      displacedAmbient = true;
      seats = this.toSeatArray();
    }

    return {
      ok: true,
      seats,
      seat: claimedSeat,
      seatedHumanCount,
      onlineCount: this.connections.size,
      displacedAmbient,
    };
  }

  async leaveSeat(clientId: string, seatId?: SeatId): Promise<LeaveSeatResult> {
    await this.ensureInitialized();
    const held = this.findHumanSeatItemByClientId(clientId);
    let freedSeatId: SeatId | undefined;

    if (held && (seatId === undefined || held.seatId === seatId)) {
      const nowMs = Date.now();
      this.seats.set(held.seatId, this.toSeatItem(createEmptySeat(held.seatId), nowMs));
      freedSeatId = held.seatId;
    }

    const seats = this.toSeatArray();
    return {
      ok: freedSeatId !== undefined,
      seats,
      freedSeatId,
      seatedHumanCount: countSeatedHumans(seats),
      onlineCount: this.connections.size,
    };
  }

  async updateSeatChai(
    clientId: string,
    chaiName: string,
    orderedAtMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }> {
    await this.ensureInitialized();
    const held = this.findHumanSeatItemByClientId(clientId);
    if (!held) {
      return { seat: null, seats: this.toSeatArray() };
    }

    held.chaiType = chaiName;
    held.chaiOrderedAtMs = orderedAtMs;
    held.updatedAtMs = orderedAtMs;
    held.ttl = computeNext6AmIstEpochSec(orderedAtMs);

    return {
      seat: this.fromSeatItem(held),
      seats: this.toSeatArray(),
    };
  }

  async updateSeatBubble(
    clientId: string,
    text: string,
    atMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }> {
    await this.ensureInitialized();
    const held = this.findHumanSeatItemByClientId(clientId);
    if (!held) {
      return { seat: null, seats: this.toSeatArray() };
    }

    held.lastBubbleText = text;
    held.lastBubbleAtMs = atMs;
    held.updatedAtMs = atMs;
    held.ttl = computeNext6AmIstEpochSec(atMs);

    return {
      seat: this.fromSeatItem(held),
      seats: this.toSeatArray(),
    };
  }

  async appendMessage(message: ChatMessage): Promise<ChatMessage[]> {
    await this.ensureInitialized();
    this.messages.push(this.toMessageItem(message, message.createdAtMs));
    if (this.messages.length > MAX_CHAT_MESSAGES) {
      this.messages = this.messages.slice(-MAX_CHAT_MESSAGES);
    }
    return this.getRecentMessages();
  }

  async getRecentMessages(limit: number = MAX_CHAT_MESSAGES): Promise<ChatMessage[]> {
    await this.ensureInitialized();
    const bounded = Math.max(1, Math.min(limit, MAX_CHAT_MESSAGES));
    return this.messages.slice(-bounded).map((item) => ({ ...item.message }));
  }

  async clearMessages(): Promise<void> {
    await this.ensureInitialized();
    this.messages = [];
    const nowMs = Date.now();
    for (const seatId of SEAT_IDS) {
      const item = this.seats.get(seatId);
      if (item && (item.lastBubbleText !== undefined || item.lastBubbleAtMs !== undefined)) {
        delete item.lastBubbleText;
        delete item.lastBubbleAtMs;
        item.updatedAtMs = nowMs;
      }
    }
  }

  async reconcileOnBoot(): Promise<void> {
    await this.ensureInitialized();
    this.connections.clear();
    const nowMs = Date.now();
    for (const seatId of SEAT_IDS) {
      const item = this.seats.get(seatId);
      if (item && item.isOccupied) {
        this.seats.set(seatId, this.toSeatItem(createEmptySeat(seatId), nowMs));
      }
    }
    this.messages = [];
  }

  async getCounts(): Promise<RoomCounts> {
    await this.ensureInitialized();
    const seats = this.toSeatArray();
    return {
      onlineCount: this.connections.size,
      seatedHumanCount: countSeatedHumans(seats),
    };
  }

  async getSnapshot(
    radio: RadioSyncState,
    isBhaiyaTyping: boolean,
    context?: SnapshotContext
  ): Promise<RoomSnapshotPayload> {
    await this.ensureInitialized();
    const seats = this.toSeatArray();
    const stallId = context?.stallId ?? this.roomId;
    return {
      userId: context?.userId ?? '',
      nickname: context?.nickname ?? 'Guest',
      stallId,
      stallLabel: context?.stallLabel ?? formatStallLabel(stallId, this.customName),
      mode: context?.mode ?? (this.initialMode === 'solo' ? 'SOLO_COUNTER' : 'STALL'),
      ...(context?.isPrivate !== undefined
        ? { isPrivate: context.isPrivate }
        : this.initialMode === 'private'
          ? { isPrivate: true }
          : {}),
      ...(context?.inviteCode ? { inviteCode: context.inviteCode } : this.inviteCode ? { inviteCode: this.inviteCode } : {}),
      ...(context?.stallName ? { stallName: context.stallName } : this.customName ? { stallName: this.customName } : {}),
      activeStalls: context?.activeStalls ?? 1,
      maxStalls: context?.maxStalls ?? 25,
      soloUsers: context?.soloUsers ?? 0,
      openStallAvailable: context?.openStallAvailable ?? true,
      seats,
      messages: await this.getRecentMessages(),
      onlineCount: this.connections.size,
      seatedHumanCount: countSeatedHumans(seats),
      isBhaiyaTyping,
      radio,
    };
  }

  async saveRadioState(radio: RadioSyncState): Promise<void> {
    await this.ensureInitialized();
    const nowMs = Date.now();
    this.roomMeta = {
      PK: this.roomPk,
      SK: META_SK,
      entityType: 'META',
      radio: { ...radio, tracks: [...radio.tracks] },
      isBhaiyaTyping: this.roomMeta?.isBhaiyaTyping ?? false,
      updatedAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    };
  }

  async getRadioState(): Promise<RadioSyncState | null> {
    await this.ensureInitialized();
    return this.roomMeta ? { ...this.roomMeta.radio } : null;
  }

  private sweepExpired(): void {
    const nowSec = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();

    for (const [connId, conn] of this.connections.entries()) {
      if (conn.ttl <= nowSec) {
        this.connections.delete(connId);
      }
    }

    this.messages = this.messages.filter((item) => item.ttl > nowSec);

    let resetAnySeat = false;
    for (const seatId of SEAT_IDS) {
      const seat = this.seats.get(seatId);
      if (seat && seat.ttl <= nowSec) {
        resetAnySeat = true;
        break;
      }
    }

    if (resetAnySeat) {
      const seedSeats =
        this.initialMode === 'solo' && this.soloUser
          ? createInitialSoloSeats(this.soloUser.userId, this.soloUser.nickname)
          : createInitialSeats();
      for (const seat of seedSeats) {
        this.seats.set(seat.id, this.toSeatItem(seat, nowMs));
      }
      if (this.messages.length === 0) {
        const seedMessages =
          this.initialMode === 'solo' && this.soloUser
            ? createInitialSoloMessages(this.soloUser.nickname, nowMs)
            : createInitialAmbientMessages(nowMs);
        this.messages = seedMessages.map((msg) => this.toMessageItem(msg, nowMs));
      }
    }

    if (this.roomMeta && this.roomMeta.ttl <= nowSec) {
      this.roomMeta = null;
    }
  }

  private findHumanSeatItemByClientId(clientId: string): SeatItem | null {
    for (const seatId of SEAT_IDS) {
      const item = this.seats.get(seatId);
      if (item && item.isOccupied && !item.isAmbient && item.clientId === clientId) {
        return item;
      }
    }
    return null;
  }

  private toSeatArray(): Seat[] {
    return SEAT_IDS.map((id) => {
      const item = this.seats.get(id);
      return item ? this.fromSeatItem(item) : createEmptySeat(id);
    });
  }

  private toSeatItem(seat: Seat, nowMs: number): SeatItem {
    return {
      PK: this.roomPk,
      SK: `SEAT#${seat.id}`,
      entityType: 'SEAT',
      seatId: seat.id,
      isOccupied: seat.isOccupied,
      isAmbient: Boolean(seat.isAmbient),
      clientId: seat.clientId,
      name: seat.name,
      presetId: seat.presetId,
      jacketColor: seat.jacketColor,
      beanieColor: seat.beanieColor,
      chaiType: seat.chaiType,
      chaiOrderedAtMs: seat.chaiOrderedAtMs,
      lastBubbleText: seat.lastBubbleText,
      lastBubbleAtMs: seat.lastBubbleAtMs,
      updatedAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    };
  }

  private fromSeatItem(item: SeatItem): Seat {
    const seat: Seat = {
      id: item.seatId,
      isOccupied: item.isOccupied,
      isAmbient: item.isAmbient,
      presetId: item.presetId,
      jacketColor: item.jacketColor,
      beanieColor: item.beanieColor,
    };

    if (item.clientId !== undefined) seat.clientId = item.clientId;
    if (item.name !== undefined) seat.name = item.name;
    if (item.chaiType !== undefined) seat.chaiType = item.chaiType;
    if (item.chaiOrderedAtMs !== undefined) seat.chaiOrderedAtMs = item.chaiOrderedAtMs;
    if (item.lastBubbleText !== undefined) seat.lastBubbleText = item.lastBubbleText;
    if (item.lastBubbleAtMs !== undefined) seat.lastBubbleAtMs = item.lastBubbleAtMs;

    return seat;
  }

  private toMessageItem(message: ChatMessage, nowMs: number): MessageItem {
    const paddedTs = String(message.createdAtMs).padStart(13, '0');
    return {
      PK: this.roomPk,
      SK: `MSG#${paddedTs}#${message.id}`,
      entityType: 'MESSAGE',
      message: { ...message },
      ttl: computeNext6AmIstEpochSec(nowMs),
    };
  }
}
