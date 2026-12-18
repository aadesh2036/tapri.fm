import type { HandlerDeps } from './types.js';

export async function handleConnect(
  connectionId: string,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    return;
  }

  const snapshot = await deps.buildSnapshot(connectionId);
  if (!snapshot) {
    return;
  }

  const nowMs = Date.now();
  await deps.sendToConnection(connectionId, {
    type: 'ROOM_SNAPSHOT',
    payload: snapshot,
    serverTimeMs: nowMs,
  });

  if (room.mode === 'STALL') {
    await deps.broadcastToRoom(
      room,
      {
        type: 'SEAT_UPDATED',
        payload: {
          seats: snapshot.seats,
          onlineCount: snapshot.onlineCount,
          seatedHumanCount: snapshot.seatedHumanCount,
          openStallAvailable: deps.hasOpenStall(),
        },
        serverTimeMs: nowMs,
      },
      connectionId
    );
  }

  await deps.onStallTopologyChanged(room.stallId, snapshot.seatedHumanCount);
}
