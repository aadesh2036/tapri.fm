import type { ClientAction } from '../../../shared/protocol.js';
import { sendError, type HandlerDeps } from './types.js';

type SyncRadioPayload = Extract<ClientAction, { action: 'sync_radio' }>['payload'];

export async function handleSyncRadio(
  connectionId: string,
  payload: Partial<SyncRadioPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const command = payload?.command;
  const nowMs = Date.now();

  switch (command) {
    case 'status': {
      await deps.sendToConnection(connectionId, {
        type: 'RADIO_SYNC',
        payload: room.radio.getState(nowMs),
        serverTimeMs: nowMs,
      });
      return;
    }

    case 'next': {
      const cooldown = deps.guard.checkActionCooldown(session.userId, 'sync_radio');
      if (!cooldown.allowed) {
        await sendError(deps, connectionId, 'RATE_LIMITED', 'Hold on — cassette deck is rewinding!');
        return;
      }
      const state = room.radio.next(nowMs);
      await room.repo.saveRadioState(state);
      await deps.broadcastToRoom(room, {
        type: 'RADIO_SYNC',
        payload: state,
        serverTimeMs: nowMs,
      });
      return;
    }

    case 'select': {
      const cooldown = deps.guard.checkActionCooldown(session.userId, 'sync_radio');
      if (!cooldown.allowed) {
        await sendError(deps, connectionId, 'RATE_LIMITED', 'Hold on — cassette deck is switching!');
        return;
      }
      const requested = typeof payload?.trackIndex === 'number' ? payload.trackIndex : 0;
      const state = room.radio.selectTrack(requested, nowMs);
      await room.repo.saveRadioState(state);
      await deps.broadcastToRoom(room, {
        type: 'RADIO_SYNC',
        payload: state,
        serverTimeMs: nowMs,
      });
      return;
    }

    case 'toggle_play': {
      const cooldown = deps.guard.checkActionCooldown(session.userId, 'sync_radio');
      if (!cooldown.allowed) {
        await sendError(deps, connectionId, 'RATE_LIMITED', 'Hold on — cassette deck is switching!');
        return;
      }
      const state = room.radio.togglePlay(payload?.isPlaying, nowMs);
      await room.repo.saveRadioState(state);
      await deps.broadcastToRoom(room, {
        type: 'RADIO_SYNC',
        payload: state,
        serverTimeMs: nowMs,
      });
      return;
    }

    default: {
      await sendError(
        deps,
        connectionId,
        'INVALID_RADIO_COMMAND',
        'Radio command must be status, next, or toggle_play.'
      );
    }
  }
}
