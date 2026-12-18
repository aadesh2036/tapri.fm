import {
  CHARACTER_PRESETS,
  JACKET_COLORS,
  type CharacterPresetId,
  type ClientAction,
} from '../../../shared/protocol.js';
import { isValidSeatId } from '../repo/types.js';
import { validateNickname } from '../security/guard.js';
import { sendError, type HandlerDeps } from './types.js';

type JoinSeatPayload = Extract<ClientAction, { action: 'join_seat' }>['payload'];
type LeaveSeatPayload = Extract<ClientAction, { action: 'leave_seat' }>['payload'];

const VALID_PRESETS = new Set<CharacterPresetId>(CHARACTER_PRESETS.map((p) => p.id));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizePresetId(value: unknown): CharacterPresetId {
  if (typeof value === 'string' && VALID_PRESETS.has(value as CharacterPresetId)) {
    return value as CharacterPresetId;
  }
  return 'beanie_hoodie';
}

function sanitizeJacketColor(value: unknown): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
    return value.trim();
  }
  return JACKET_COLORS[0].hex;
}

export async function handleJoinSeat(
  connectionId: string,
  payload: Partial<JoinSeatPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  if (!isValidSeatId(payload?.seatId)) {
    await sendError(deps, connectionId, 'INVALID_SEAT', 'Choose a valid stool from 1 to 4.');
    return;
  }

  let chosenName = session.nickname;
  if (session.role !== 'verified') {
    const nickCheck = validateNickname(payload?.name);
    if (!nickCheck.ok) {
      await sendError(deps, connectionId, nickCheck.code, nickCheck.message);
      return;
    }
    chosenName = nickCheck.nickname;
  }

  const presetId = sanitizePresetId(payload?.presetId);
  const jacketColor = sanitizeJacketColor(payload?.jacketColor);

  const result = await room.repo.claimSeat({
    connectionId,
    clientId: session.userId,
    seatId: payload.seatId,
    name: chosenName,
    presetId,
    jacketColor,
  });

  if (!result.ok) {
    await sendError(deps, connectionId, result.code, result.message);
    return;
  }

  await deps.onStallTopologyChanged(room.stallId, result.seatedHumanCount);

  await deps.broadcastToRoom(room, {
    type: 'SEAT_UPDATED',
    payload: {
      seats: result.seats,
      onlineCount: result.onlineCount,
      seatedHumanCount: result.seatedHumanCount,
      openStallAvailable: deps.hasOpenStall(),
    },
    serverTimeMs: Date.now(),
  });

  const aiQuota = deps.guard.consumeAiTrigger(session.userId, room.mode, {
    stallId: room.stallId,
    lobbyUserCount: Math.max(1, result.seatedHumanCount || room.connections.size || 1),
  });
  if (aiQuota.allowed) {
    room.bhaiya.onHumanJoinedSeat({
      name: chosenName,
      seatId: payload.seatId,
      movedFromSeatId: result.movedFromSeatId,
      seatedHumanCount: result.seatedHumanCount,
    });
  } else {
    room.bhaiya.recordHumanActivity(result.seatedHumanCount);
  }
}

export async function handleLeaveSeat(
  connectionId: string,
  payload: Partial<LeaveSeatPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const seatId = isValidSeatId(payload?.seatId) ? payload.seatId : undefined;
  const result = await room.repo.leaveSeat(session.userId, seatId);
  room.bhaiya.onSeatCountChanged(result.seatedHumanCount);

  if (result.ok) {
    await deps.onStallTopologyChanged(room.stallId, result.seatedHumanCount);
    await deps.broadcastToRoom(room, {
      type: 'SEAT_UPDATED',
      payload: {
        seats: result.seats,
        onlineCount: result.onlineCount,
        seatedHumanCount: result.seatedHumanCount,
        openStallAvailable: deps.hasOpenStall(),
      },
      serverTimeMs: Date.now(),
    });
  }
}
