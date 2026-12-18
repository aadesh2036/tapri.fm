import { CHAI_MENU, type ClientAction } from '../../../shared/protocol.js';
import { sendError, type HandlerDeps } from './types.js';

type OrderChaiPayload = Extract<ClientAction, { action: 'order_chai' }>['payload'];

export async function handleOrderChai(
  connectionId: string,
  payload: Partial<OrderChaiPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const cooldown = deps.guard.checkActionCooldown(session.userId, 'order_chai');
  if (!cooldown.allowed) {
    await sendError(
      deps,
      connectionId,
      'RATE_LIMITED',
      'Hold on — your chai order is already pouring!'
    );
    return;
  }

  const item = CHAI_MENU.find((entry) => entry.id === payload?.itemId);
  if (!item) {
    await sendError(deps, connectionId, 'INVALID_ORDER', 'Unknown chai menu item.');
    return;
  }

  const seat = await room.repo.getSeatByClientId(session.userId);
  if (!seat) {
    await sendError(
      deps,
      connectionId,
      'NOT_SEATED',
      'Grab a stool first before ordering chai!'
    );
    return;
  }

  const nowMs = Date.now();
  const { seats } = await room.repo.updateSeatChai(session.userId, item.name, nowMs);
  const { onlineCount, seatedHumanCount } = await room.repo.getCounts();

  await deps.broadcastToRoom(room, {
    type: 'SEAT_UPDATED',
    payload: {
      seats,
      onlineCount,
      seatedHumanCount,
      openStallAvailable: deps.hasOpenStall(),
    },
    serverTimeMs: nowMs,
  });

  const aiQuota = deps.guard.consumeAiTrigger(session.userId, room.mode, {
    stallId: room.stallId,
    lobbyUserCount: Math.max(1, seatedHumanCount || room.connections.size || 1),
  });
  if (aiQuota.allowed) {
    room.bhaiya.onChaiOrdered({
      customerName: seat.name || session.nickname,
      item,
      seatedHumanCount,
    });
  } else {
    room.bhaiya.recordHumanActivity(seatedHumanCount);
  }
}
