import {
  ConditionalCheckFailedException,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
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

function isConditionalCheckError(err: unknown): boolean {
  return (
    err instanceof ConditionalCheckFailedException ||
    (typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: string }).name === 'ConditionalCheckFailedException')
  );
}

export interface DynamoRepoOptions extends CreateRepoOptions {
  tableName?: string;
  region?: string;
  endpoint?: string;
}

export class DynamoTapriRepo implements ITapriRepo {
  readonly roomId: string;
  private readonly roomPk: `ROOM#${string}`;
  private readonly initialMode: InitialRoomMode;
  private readonly soloUser?: SoloSeedUser;
  private readonly customName?: string;
  private readonly inviteCode?: string;
  private readonly doc: DynamoDBDocumentClient;
  private readonly tableName: string;
  private initialized = false;

  constructor(options?: DynamoRepoOptions) {
    this.roomId = options?.roomId?.trim() || DEFAULT_ROOM_ID;
    this.roomPk = makeRoomPk(this.roomId);
    this.initialMode = options?.initialMode ?? 'stall';
    this.soloUser = options?.soloUser;
    this.customName = options?.customName;
    this.inviteCode = options?.inviteCode;

    const region = options?.region || process.env.AWS_REGION || 'ap-south-1';
    const endpoint = options?.endpoint || process.env.DYNAMODB_ENDPOINT;
    this.tableName = options?.tableName || process.env.DYNAMODB_TABLE_NAME || 'tapri-fm-room';

    const client = new DynamoDBClient({
      region,
      ...(endpoint ? { endpoint } : {}),
    });

    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    });
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;

    const nowMs = Date.now();
    const existingSeats = await this.querySeatItems();
    if (existingSeats.length === 0) {
      const initialSeats =
        this.initialMode === 'solo' && this.soloUser
          ? createInitialSoloSeats(this.soloUser.userId, this.soloUser.nickname)
          : this.initialMode === 'private'
            ? createInitialPrivateSeats()
            : createInitialSeats();
      await Promise.all(
        initialSeats.map((seat) => this.putSeatIfAbsent(this.toSeatItem(seat, nowMs)))
      );
    } else if (this.initialMode === 'solo' && this.soloUser) {
      const seat4 = existingSeats.find((s) => s.seatId === 4);
      if (!seat4 || !seat4.isOccupied) {
        const soloSeat4 = createInitialSoloSeats(
          this.soloUser.userId,
          this.soloUser.nickname
        ).find((s) => s.id === 4)!;
        await this.putSeat(this.toSeatItem(soloSeat4, nowMs));
      }
    }

    const existingMsgs = await this.queryMessageItems(1);
    if (existingMsgs.length === 0) {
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
      await Promise.all(
        seedMessages.map(async (msg) => {
          const item = this.toMessageItem(msg, nowMs);
          try {
            await this.doc.send(
              new PutCommand({
                TableName: this.tableName,
                Item: item,
                ConditionExpression: 'attribute_not_exists(PK)',
              })
            );
          } catch (err) {
            if (!isConditionalCheckError(err)) throw err;
          }
        })
      );
    }

    this.initialized = true;
  }

  async registerConnection(
    connectionId: string,
    clientId?: string
  ): Promise<{ onlineCount: number }> {
    await this.ensureInitialized();
    const nowMs = Date.now();
    const existing = await this.getConnectionItem(connectionId);
    const resolvedClientId = clientId?.trim() || existing?.clientId || `conn:${connectionId}`;

    const item: ConnectionItem = {
      PK: this.roomPk,
      SK: `CONN#${connectionId}`,
      entityType: 'CONNECTION',
      connectionId,
      clientId: resolvedClientId,
      connectedAtMs: existing?.connectedAtMs ?? nowMs,
      lastSeenAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    };

    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
      })
    );

    const conns = await this.queryActiveConnections();
    return { onlineCount: conns.length };
  }

  async bindClient(connectionId: string, clientId: string): Promise<void> {
    await this.ensureInitialized();
    const cleanClientId = clientId.trim();
    if (!cleanClientId) return;

    const nowMs = Date.now();
    const existing = await this.getConnectionItem(connectionId);
    const item: ConnectionItem = {
      PK: this.roomPk,
      SK: `CONN#${connectionId}`,
      entityType: 'CONNECTION',
      connectionId,
      clientId: cleanClientId,
      connectedAtMs: existing?.connectedAtMs ?? nowMs,
      lastSeenAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    };

    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
      })
    );
  }

  async unregisterConnection(connectionId: string): Promise<UnregisterConnectionResult> {
    await this.ensureInitialized();
    const conn = await this.getConnectionItem(connectionId);

    await this.doc.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: {
          PK: this.roomPk,
          SK: `CONN#${connectionId}`,
        },
      })
    );

    const activeConns = await this.queryActiveConnections();
    let freedSeat: Seat | null = null;

    if (conn) {
      const stillConnected = activeConns.some((c) => c.clientId === conn.clientId);
      if (!stillConnected) {
        const seatItems = await this.querySeatItems();
        const held = seatItems.find(
          (item) => item.isOccupied && !item.isAmbient && item.clientId === conn.clientId
        );
        if (held) {
          freedSeat = this.fromSeatItem(held);
          await this.putSeat(this.toSeatItem(createEmptySeat(held.seatId), Date.now()));
        }
      }
    }

    if (activeConns.length === 0) {
      const seatItems = await this.querySeatItems();
      const nowMs = Date.now();
      for (const item of seatItems) {
        if (item.isOccupied || item.lastBubbleText !== undefined) {
          await this.putSeat(this.toSeatItem(createEmptySeat(item.seatId), nowMs));
        }
      }
      await this.clearMessages();
    }

    const seats = await this.getSeats();
    return {
      freedSeat,
      clientId: conn?.clientId ?? null,
      seats,
      onlineCount: activeConns.length,
      seatedHumanCount: countSeatedHumans(seats),
    };
  }

  async getSeats(): Promise<Seat[]> {
    await this.ensureInitialized();
    const items = await this.querySeatItems();
    const byId = new Map<SeatId, SeatItem>(items.map((item) => [item.seatId, item]));
    return SEAT_IDS.map((id) => {
      const item = byId.get(id);
      return item ? this.fromSeatItem(item) : createEmptySeat(id);
    });
  }

  async getSeatByClientId(clientId: string): Promise<Seat | null> {
    const seats = await this.getSeats();
    return (
      seats.find((seat) => seat.isOccupied && !seat.isAmbient && seat.clientId === clientId) ??
      null
    );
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

    const existingSeats = await this.getSeats();
    const target = existingSeats.find((s) => s.id === input.seatId);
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

    const currentSeat = existingSeats.find(
      (s) => s.isOccupied && !s.isAmbient && s.clientId === input.clientId
    );
    if (currentSeat) {
      return {
        ok: false,
        code: 'ALREADY_SEATED',
        message: `You're already sitting on Stool #${currentSeat.id}. Stand up first to switch!`,
      };
    }

    await this.bindClient(input.connectionId, input.clientId);

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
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

    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: this.toSeatItem(claimedSeat, nowMs),
          ConditionExpression:
            'attribute_not_exists(PK) OR isOccupied = :false OR isAmbient = :true OR #ttl <= :nowSec',
          ExpressionAttributeNames: {
            '#ttl': 'ttl',
          },
          ExpressionAttributeValues: {
            ':false': false,
            ':true': true,
            ':nowSec': nowSec,
          },
        })
      );
    } catch (err) {
      if (isConditionalCheckError(err)) {
        return {
          ok: false,
          code: 'SEAT_TAKEN',
          message: 'Stool just taken! Pick another spot.',
        };
      }
      throw err;
    }

    let seats = await this.getSeats();
    const seatedHumanCount = countSeatedHumans(seats);
    const seat1 = seats.find((s) => s.id === 1);
    if (seatedHumanCount >= 2 && seat1?.isOccupied && seat1.isAmbient) {
      try {
        await this.doc.send(
          new PutCommand({
            TableName: this.tableName,
            Item: this.toSeatItem(createEmptySeat(1), nowMs),
            ConditionExpression: 'isAmbient = :true',
            ExpressionAttributeValues: {
              ':true': true,
            },
          })
        );
        displacedAmbient = true;
        seats = await this.getSeats();
      } catch (err) {
        if (!isConditionalCheckError(err)) throw err;
      }
    }

    const activeConns = await this.queryActiveConnections();
    return {
      ok: true,
      seats,
      seat: claimedSeat,
      seatedHumanCount,
      onlineCount: activeConns.length,
      displacedAmbient,
    };
  }

  async leaveSeat(clientId: string, seatId?: SeatId): Promise<LeaveSeatResult> {
    await this.ensureInitialized();
    const seatsBefore = await this.getSeats();
    const held = seatsBefore.find(
      (s) => s.isOccupied && !s.isAmbient && s.clientId === clientId
    );
    let freedSeatId: SeatId | undefined;

    if (held && (seatId === undefined || held.id === seatId)) {
      await this.putSeat(this.toSeatItem(createEmptySeat(held.id), Date.now()));
      freedSeatId = held.id;
    }

    const seats = await this.getSeats();
    const activeConns = await this.queryActiveConnections();
    return {
      ok: freedSeatId !== undefined,
      seats,
      freedSeatId,
      seatedHumanCount: countSeatedHumans(seats),
      onlineCount: activeConns.length,
    };
  }

  async updateSeatChai(
    clientId: string,
    chaiName: string,
    orderedAtMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }> {
    await this.ensureInitialized();
    const held = await this.getSeatByClientId(clientId);
    if (!held) {
      return { seat: null, seats: await this.getSeats() };
    }

    const updated: Seat = {
      ...held,
      chaiType: chaiName,
      chaiOrderedAtMs: orderedAtMs,
    };

    await this.putSeat(this.toSeatItem(updated, orderedAtMs));
    return { seat: updated, seats: await this.getSeats() };
  }

  async updateSeatBubble(
    clientId: string,
    text: string,
    atMs: number
  ): Promise<{ seat: Seat | null; seats: Seat[] }> {
    await this.ensureInitialized();
    const held = await this.getSeatByClientId(clientId);
    if (!held) {
      return { seat: null, seats: await this.getSeats() };
    }

    const updated: Seat = {
      ...held,
      lastBubbleText: text,
      lastBubbleAtMs: atMs,
    };

    await this.putSeat(this.toSeatItem(updated, atMs));
    return { seat: updated, seats: await this.getSeats() };
  }

  async appendMessage(message: ChatMessage): Promise<ChatMessage[]> {
    await this.ensureInitialized();
    const item = this.toMessageItem(message, message.createdAtMs);
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
      })
    );
    return this.getRecentMessages();
  }

  async getRecentMessages(limit: number = MAX_CHAT_MESSAGES): Promise<ChatMessage[]> {
    await this.ensureInitialized();
    const bounded = Math.max(1, Math.min(limit, MAX_CHAT_MESSAGES));
    const items = await this.queryMessageItems(bounded);
    return items.reverse().map((item) => ({ ...item.message }));
  }

  async clearMessages(): Promise<void> {
    await this.ensureInitialized();
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :prefix)',
          ExpressionAttributeNames: {
            '#pk': 'PK',
            '#sk': 'SK',
          },
          ExpressionAttributeValues: {
            ':pk': this.roomPk,
            ':prefix': 'MSG#',
          },
          ProjectionExpression: '#pk, #sk',
          Limit: 100,
          ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
        })
      );

      const items = res.Items ?? [];
      for (let i = 0; i < items.length; i += 25) {
        const chunk = items.slice(i, i + 25);
        await this.doc.send(
          new BatchWriteCommand({
            RequestItems: {
              [this.tableName]: chunk.map((item) => ({
                DeleteRequest: {
                  Key: { PK: item.PK, SK: item.SK },
                },
              })),
            },
          })
        );
      }
      exclusiveStartKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);

    const seatItems = await this.querySeatItems();
    const nowMs = Date.now();
    for (const item of seatItems) {
      if (item.lastBubbleText !== undefined || item.lastBubbleAtMs !== undefined) {
        const seat = this.fromSeatItem(item);
        delete seat.lastBubbleText;
        delete seat.lastBubbleAtMs;
        await this.putSeat(this.toSeatItem(seat, nowMs));
      }
    }
  }

  async reconcileOnBoot(): Promise<void> {
    await this.ensureInitialized();
    const staleConns = await this.queryActiveConnections();
    for (let i = 0; i < staleConns.length; i += 25) {
      const chunk = staleConns.slice(i, i + 25);
      await this.doc.send(
        new BatchWriteCommand({
          RequestItems: {
            [this.tableName]: chunk.map((conn) => ({
              DeleteRequest: {
                Key: { PK: conn.PK, SK: conn.SK },
              },
            })),
          },
        })
      );
    }

    const seatItems = await this.querySeatItems();
    const nowMs = Date.now();
    for (const item of seatItems) {
      if (item.isOccupied || item.lastBubbleText !== undefined) {
        await this.putSeat(this.toSeatItem(createEmptySeat(item.seatId), nowMs));
      }
    }
    await this.clearMessages();
  }

  async getCounts(): Promise<RoomCounts> {
    await this.ensureInitialized();
    const [seats, activeConns] = await Promise.all([
      this.getSeats(),
      this.queryActiveConnections(),
    ]);
    return {
      onlineCount: activeConns.length,
      seatedHumanCount: countSeatedHumans(seats),
    };
  }

  async getSnapshot(
    radio: RadioSyncState,
    isBhaiyaTyping: boolean,
    context?: SnapshotContext
  ): Promise<RoomSnapshotPayload> {
    await this.ensureInitialized();
    const [seats, messages, activeConns] = await Promise.all([
      this.getSeats(),
      this.getRecentMessages(),
      this.queryActiveConnections(),
    ]);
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
      messages,
      onlineCount: activeConns.length,
      seatedHumanCount: countSeatedHumans(seats),
      isBhaiyaTyping,
      radio,
    };
  }

  async saveRadioState(radio: RadioSyncState): Promise<void> {
    const nowMs = Date.now();
    const existing = await this.getMetaItem();
    const item: RoomMetaItem = {
      PK: this.roomPk,
      SK: META_SK,
      entityType: 'META',
      radio: { ...radio, tracks: [...radio.tracks] },
      isBhaiyaTyping: existing?.isBhaiyaTyping ?? false,
      updatedAtMs: nowMs,
      ttl: computeNext6AmIstEpochSec(nowMs),
    };

    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
      })
    );
  }

  async getRadioState(): Promise<RadioSyncState | null> {
    const meta = await this.getMetaItem();
    return meta ? { ...meta.radio } : null;
  }

  private async getMetaItem(): Promise<RoomMetaItem | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: this.roomPk, SK: META_SK },
      })
    );
    const item = res.Item as RoomMetaItem | undefined;
    if (!item || item.ttl <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return item;
  }

  private async getConnectionItem(connectionId: string): Promise<ConnectionItem | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: this.roomPk, SK: `CONN#${connectionId}` },
      })
    );
    const item = res.Item as ConnectionItem | undefined;
    if (!item || item.ttl <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return item;
  }

  private async queryActiveConnections(): Promise<ConnectionItem[]> {
    const nowSec = Math.floor(Date.now() / 1000);
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :prefix)',
        ExpressionAttributeNames: {
          '#pk': 'PK',
          '#sk': 'SK',
        },
        ExpressionAttributeValues: {
          ':pk': this.roomPk,
          ':prefix': 'CONN#',
        },
      })
    );
    const items = (res.Items ?? []) as ConnectionItem[];
    return items.filter((item) => item.ttl > nowSec);
  }

  private async querySeatItems(): Promise<SeatItem[]> {
    const nowSec = Math.floor(Date.now() / 1000);
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :prefix)',
        ExpressionAttributeNames: {
          '#pk': 'PK',
          '#sk': 'SK',
        },
        ExpressionAttributeValues: {
          ':pk': this.roomPk,
          ':prefix': 'SEAT#',
        },
      })
    );
    const items = (res.Items ?? []) as SeatItem[];
    return items.filter((item) => item.ttl > nowSec);
  }

  private async queryMessageItems(limit: number): Promise<MessageItem[]> {
    const nowSec = Math.floor(Date.now() / 1000);
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :prefix)',
        ExpressionAttributeNames: {
          '#pk': 'PK',
          '#sk': 'SK',
        },
        ExpressionAttributeValues: {
          ':pk': this.roomPk,
          ':prefix': 'MSG#',
        },
        ScanIndexForward: false,
        Limit: limit,
      })
    );
    const items = (res.Items ?? []) as MessageItem[];
    return items.filter((item) => item.ttl > nowSec);
  }

  private async putSeat(item: SeatItem): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: item,
      })
    );
  }

  private async putSeatIfAbsent(item: SeatItem): Promise<void> {
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: item,
          ConditionExpression: 'attribute_not_exists(PK)',
        })
      );
    } catch (err) {
      if (!isConditionalCheckError(err)) throw err;
    }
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
