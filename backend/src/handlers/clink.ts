import type { ClientAction } from '../../../shared/protocol.js';
import { sendError, type HandlerDeps } from './types.js';

type ClinkCupsPayload = Extract<ClientAction, { action: 'clink_cups' }>['payload'];

export async function handleClinkCups(
  connectionId: string,
  _payload: Partial<ClinkCupsPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const cooldown = deps.guard.checkActionCooldown(session.userId, 'clink_cups');
  if (!cooldown.allowed) {
    await sendError(
      deps,
      connectionId,
      'RATE_LIMITED',
      'Easy on the kulhad clinks — give it a split second!'
    );
    return;
  }

  const seat = await room.repo.getSeatByClientId(session.userId);
  const byName = seat?.name || session.nickname;
  const nowMs = Date.now();

  await deps.broadcastToRoom(room, {
    type: 'CLINK_EVENT',
    payload: {
      byClientId: session.userId,
      byName,
      atMs: nowMs,
    },
    serverTimeMs: nowMs,
  });

  const { seatedHumanCount } = await room.repo.getCounts();
  room.bhaiya.onClinkCups(seatedHumanCount);
}
