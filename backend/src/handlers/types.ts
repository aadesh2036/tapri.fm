import type { RoomSnapshotPayload, ServerEvent } from '../../../shared/protocol.js';
import type { SecurityGuard } from '../security/guard.js';
import type { ConnectionSession, ManagedRoom } from '../services/stallManager.js';

export interface HandlerDeps {
  getSession: (connectionId: string) => ConnectionSession | undefined;
  getRoomContext: (connectionId: string) => ManagedRoom | undefined;
  buildSnapshot: (connectionId: string) => Promise<RoomSnapshotPayload | null>;
  broadcastToRoom: (
    room: ManagedRoom,
    event: ServerEvent,
    excludeConnectionId?: string
  ) => Promise<void> | void;
  hasOpenStall: () => boolean;
  onStallTopologyChanged: (stallId: string, seatedHumanCount: number) => Promise<void> | void;
  transferSoloToOpenStall: (connectionId: string) => Promise<void>;
  disconnectConnection: (connectionId: string) => Promise<void>;
  sendToConnection: (connectionId: string, event: ServerEvent) => Promise<void> | void;
  guard: SecurityGuard;
}

export async function sendError(
  deps: HandlerDeps,
  connectionId: string,
  code: string,
  message: string
): Promise<void> {
  await deps.sendToConnection(connectionId, {
    type: 'ERROR',
    payload: { code, message },
    serverTimeMs: Date.now(),
  });
}
