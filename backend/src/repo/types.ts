import {
  CHARACTER_PRESETS,
  JACKET_COLORS,
  type CharacterPresetId,
  type ChatMessage,
  type LobbyMode,
  type RadioSyncState,
  type RoomSnapshotPayload,
  type Seat,
  type SeatId,
} from '../../../shared/protocol.js';

export const DEFAULT_ROOM_ID = 'stall-01' as const;

export function makeRoomPk(roomId: string = DEFAULT_ROOM_ID): `ROOM#${string}` {
  return `ROOM#${roomId}`;
}

export function formatStallLabel(roomId: string, customName?: string): string {
  if (roomId.startsWith('solo-')) {
    return 'Solo Chaiwala Counter';
  }
  if (roomId.startsWith('priv-')) {
    const code = roomId.slice(5);
    if (customName && customName.trim().length > 0) {
      return `${customName.trim()} [${code}]`;
    }
    return `Private • ${code}`;
  }
  const match = /^stall-(\d+)$/.exec(roomId);
  if (match) {
    return `Stall #${Number.parseInt(match[1], 10)}`;
  }
  return roomId;
}

export const ROOM_PK = makeRoomPk(DEFAULT_ROOM_ID);
export const META_SK = 'META' as const;
export const SEAT_IDS: readonly SeatId[] = [1, 2, 3, 4] as const;
export const MAX_CHAT_MESSAGES = 50;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (India Standard Time)

/**
 * Computes the Unix epoch timestamp (in seconds) for the next 6:00 AM IST sunrise.
 * Used as the DynamoDB TTL attribute so late-night tapri sessions sweep cleanly at dawn.
 */
export function computeNext6AmIstEpochSec(nowMs: number = Date.now()): number {
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const day = istNow.getUTCDate();
  const hour = istNow.getUTCHours();

  // If it's before 06:00 IST today, next sunrise is 06:00 IST today; otherwise tomorrow.
  const targetDay = hour < 6 ? day : day + 1;
  const nextSunriseUtcMs = Date.UTC(year, month, targetDay, 6, 0, 0, 0) - IST_OFFSET_MS;
  return Math.floor(nextSunriseUtcMs / 1000);
}

/**
 * Formats a Unix epoch timestamp (ms) into "HH:MM" in IST (UTC+05:30).
 */
export function formatIstTimestamp(nowMs: number = Date.now()): string {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isValidSeatId(value: unknown): value is SeatId {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

export function resolveBeanieColor(presetId: CharacterPresetId): string {
  return (
    CHARACTER_PRESETS.find((preset) => preset.id === presetId)?.defaultBeanieColor ??
    '#E89B3C'
  );
}

export function createEmptySeat(id: SeatId): Seat {
  const preset = CHARACTER_PRESETS[(id - 1) % CHARACTER_PRESETS.length];
  const jacket = JACKET_COLORS[(id - 1) % JACKET_COLORS.length];
  return {
    id,
    isOccupied: false,
    isAmbient: false,
    presetId: preset.id,
    jacketColor: jacket.hex,
    beanieColor: preset.defaultBeanieColor,
  };
}

export function createAmbientKabirSeat(nowMs: number = Date.now()): Seat {
  return {
    id: 1,
    isOccupied: true,
    isAmbient: true,
    clientId: 'ambient-kabir',
    name: 'Kabir',
    presetId: 'beanie_hoodie',
    jacketColor: '#32495E',
    beanieColor: '#E89B3C',
    chaiType: 'Adrak Chai',
    chaiOrderedAtMs: nowMs - 12 * 60_000,
  };
}

export function createInitialSeats(nowMs: number = Date.now()): Seat[] {
  return [
    createAmbientKabirSeat(nowMs),
    createEmptySeat(2),
    createEmptySeat(3),
    createEmptySeat(4),
  ];
}

export function createInitialPrivateSeats(): Seat[] {
  return [
    createEmptySeat(1),
    createEmptySeat(2),
    createEmptySeat(3),
    createEmptySeat(4),
  ];
}

export function createInitialPrivateMessages(
  stallName: string,
  inviteCode: string,
  nowMs: number = Date.now()
): ChatMessage[] {
  const t1 = nowMs - 15_000;
  const t2 = nowMs - 4_000;
  const label = stallName.trim() || 'Private Adda';

  return [
    {
      id: `priv-seed-1-${t1}`,
      senderType: 'system',
      senderName: 'TAPRI.FM',
      text: `${label} [${inviteCode}] — Share your invite link so up to 4 friends can pull up stools.`,
      timestamp: formatIstTimestamp(t1),
      createdAtMs: t1,
    },
    {
      id: `priv-seed-2-${t2}`,
      senderType: 'bhaiya',
      senderName: 'Bhaiya',
      text: `Aapka private adda ready hai boss! Invite link doston ko bhejo, main taaza adrak koot raha hoon.`,
      timestamp: formatIstTimestamp(t2),
      createdAtMs: t2,
    },
  ];
}

export function createInitialSoloSeats(userId: string, nickname: string): Seat[] {
  return [
    createEmptySeat(1),
    createEmptySeat(2),
    createEmptySeat(3),
    {
      id: 4,
      isOccupied: true,
      isAmbient: false,
      clientId: userId,
      name: nickname,
      presetId: 'beanie_hoodie',
      jacketColor: '#E89B3C',
      beanieColor: resolveBeanieColor('beanie_hoodie'),
    },
  ];
}

export function createInitialSoloMessages(
  nickname: string,
  nowMs: number = Date.now()
): ChatMessage[] {
  const t1 = nowMs - 20_000;
  const t2 = nowMs - 5_000;

  return [
    {
      id: `solo-seed-1-${t1}`,
      senderType: 'system',
      senderName: 'TAPRI.FM',
      text: 'Solo Chaiwala Counter — quiet wooden bench, simmering kettle, 108.3 FM.',
      timestamp: formatIstTimestamp(t1),
      createdAtMs: t1,
    },
    {
      id: `solo-seed-2-${t2}`,
      senderType: 'bhaiya',
      senderName: 'Bhaiya',
      text: `Aao ${nickname}, bheed se door ek shaant kulhad peete hain. Kya banaoon aaj?`,
      timestamp: formatIstTimestamp(t2),
      createdAtMs: t2,
    },
  ];
}

export function createInitialAmbientMessages(nowMs: number = Date.now()): ChatMessage[] {
  const t1 = nowMs - 14 * 60_000;
  const t2 = nowMs - 10 * 60_000;
  const t3 = nowMs - 6 * 60_000;
  const t4 = nowMs - 2 * 60_000;

  return [
    {
      id: `seed-1-${t1}`,
      senderType: 'system',
      senderName: 'TAPRI.FM',
      text: 'Kettle simmering at 108.3 FM. Pull up a wooden stool.',
      timestamp: formatIstTimestamp(t1),
      createdAtMs: t1,
    },
    {
      id: `seed-2-${t2}`,
      senderType: 'bhaiya',
      senderName: 'Bhaiya',
      text: 'Aaj kohra kaafi ghana hai boss. Adrak koot raha hoon, garam chai piyoge?',
      timestamp: formatIstTimestamp(t2),
      createdAtMs: t2,
    },
    {
      id: `seed-3-${t3}`,
      senderType: 'user',
      senderName: 'Kabir',
      clientId: 'ambient-kabir',
      seatId: 1,
      text: 'Nothing beats late-night debugging with a hot kulhad and lo-fi static.',
      timestamp: formatIstTimestamp(t3),
      createdAtMs: t3,
    },
    {
      id: `seed-4-${t4}`,
      senderType: 'bhaiya',
      senderName: 'Bhaiya',
      text: 'Radio pe tape laga diya hai. Bolo toh bun maska bhi toast kar doon.',
      timestamp: formatIstTimestamp(t4),
      createdAtMs: t4,
    },
  ];
}

export function countSeatedHumans(seats: Seat[]): number {
  return seats.filter((seat) => seat.isOccupied && !seat.isAmbient).length;
}

// === Single-Table DynamoDB Item Shapes ===

export type TapriEntityType = 'META' | 'SEAT' | 'CONNECTION' | 'MESSAGE';

export type BaseTableItem = {
  PK: `ROOM#${string}`;
  SK: string;
  entityType: TapriEntityType;
  ttl: number;
};

export type RoomMetaItem = BaseTableItem & {
  SK: typeof META_SK;
  entityType: 'META';
  radio: RadioSyncState;
  isBhaiyaTyping: boolean;
  updatedAtMs: number;
};

export type SeatItem = BaseTableItem & {
  SK: `SEAT#${SeatId}`;
  entityType: 'SEAT';
  seatId: SeatId;
  isOccupied: boolean;
  isAmbient: boolean;
  clientId?: string;
  name?: string;
  presetId: CharacterPresetId;
  jacketColor: string;
  beanieColor: string;
  chaiType?: string;
  chaiOrderedAtMs?: number;
  lastBubbleText?: string;
  lastBubbleAtMs?: number;
  updatedAtMs: number;
};

export type ConnectionItem = BaseTableItem & {
  SK: `CONN#${string}`;
  entityType: 'CONNECTION';
  connectionId: string;
  clientId: string;
  connectedAtMs: number;
  lastSeenAtMs: number;
};

export type MessageItem = BaseTableItem & {
  SK: `MSG#${string}`;
  entityType: 'MESSAGE';
  message: ChatMessage;
};

export type TapriTableItem =
  | RoomMetaItem
  | SeatItem
  | ConnectionItem
  | MessageItem;

// === Repository Operation Types ===

export interface ClaimSeatInput {
  connectionId: string;
  clientId: string;
  seatId: SeatId;
  name: string;
  presetId: CharacterPresetId;
  jacketColor: string;
}

export type ClaimSeatResult =
  | {
      ok: true;
      seats: Seat[];
      seat: Seat;
      seatedHumanCount: number;
      onlineCount: number;
      displacedAmbient: boolean;
      movedFromSeatId?: SeatId;
    }
  | {
      ok: false;
      code: 'SEAT_TAKEN' | 'INVALID_SEAT' | 'ALREADY_SEATED';
      message: string;
    };

export interface LeaveSeatResult {
  ok: boolean;
  seats: Seat[];
  freedSeatId?: SeatId;
  seatedHumanCount: number;
  onlineCount: number;
}

export interface UnregisterConnectionResult {
  freedSeat: Seat | null;
  clientId: string | null;
  seats: Seat[];
  onlineCount: number;
  seatedHumanCount: number;
}

export interface RoomCounts {
  onlineCount: number;
  seatedHumanCount: number;
}

export type InitialRoomMode = 'stall' | 'solo' | 'private';

export interface SoloSeedUser {
  userId: string;
  nickname: string;
}

export interface CreateRepoOptions {
  roomId?: string;
  initialMode?: InitialRoomMode;
  soloUser?: SoloSeedUser;
  customName?: string;
  inviteCode?: string;
}

export interface SnapshotContext {
  userId?: string;
  nickname?: string;
  stallId?: string;
  stallLabel?: string;
  mode?: LobbyMode;
  isPrivate?: boolean;
  inviteCode?: string;
  stallName?: string;
  activeStalls?: number;
  maxStalls?: number;
  soloUsers?: number;
  openStallAvailable?: boolean;
}

export interface ITapriRepo {
  readonly roomId: string;
  ensureInitialized(): Promise<void>;
  registerConnection(connectionId: string, clientId?: string): Promise<{ onlineCount: number }>;
  bindClient(connectionId: string, clientId: string): Promise<void>;
  unregisterConnection(connectionId: string): Promise<UnregisterConnectionResult>;
  getSeats(): Promise<Seat[]>;
  getSeatByClientId(clientId: string): Promise<Seat | null>;
  claimSeat(input: ClaimSeatInput): Promise<ClaimSeatResult>;
  leaveSeat(clientId: string, seatId?: SeatId): Promise<LeaveSeatResult>;
  updateSeatChai(
    clientId: string,
    chaiName: string,
    orderedAtMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }>;
  updateSeatBubble(
    clientId: string,
    text: string,
    atMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }>;
  appendMessage(message: ChatMessage): Promise<ChatMessage[]>;
  getRecentMessages(limit?: number): Promise<ChatMessage[]>;
  getCounts(): Promise<RoomCounts>;
  getSnapshot(
    radio: RadioSyncState,
    isBhaiyaTyping: boolean,
    context?: SnapshotContext
  ): Promise<RoomSnapshotPayload>;
  saveRadioState(radio: RadioSyncState): Promise<void>;
  getRadioState(): Promise<RadioSyncState | null>;
}
