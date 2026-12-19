import type { ClientAction } from '../../../shared/protocol.js';
import { handleOrderChai } from './chai.js';
import { handleSendMessage } from './chat.js';
import { handleClinkCups } from './clink.js';
import { handlePetDog } from './dog.js';
import { handleSyncRadio } from './radio.js';
import { handleJoinSeat, handleLeaveSeat } from './seat.js';
import { sendError, type HandlerDeps } from './types.js';

interface RawActionEnvelope {
  action?: unknown;
  payload?: unknown;
}

export async function routeAction(
  connectionId: string,
  rawBody: string | ClientAction,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  if (!session) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Active session required.');
    return;
  }

  if (session.sessionExpiresAtMs !== undefined && Date.now() >= session.sessionExpiresAtMs) {
    await sendError(deps, connectionId, 'SESSION_EXPIRED', 'Your session has expired — please rejoin.');
    await deps.disconnectConnection(connectionId);
    return;
  }

  let parsed: RawActionEnvelope;

  if (typeof rawBody === 'string') {
    try {
      parsed = JSON.parse(rawBody) as RawActionEnvelope;
    } catch {
      await sendError(deps, connectionId, 'INVALID_JSON', 'Malformed JSON payload.');
      return;
    }
  } else {
    parsed = rawBody;
  }

  if (typeof parsed !== 'object' || parsed === null || typeof parsed.action !== 'string') {
    await sendError(deps, connectionId, 'INVALID_PAYLOAD', 'Expected { action, payload }.');
    return;
  }

  const action = parsed.action as ClientAction['action'];
  const payload =
    typeof parsed.payload === 'object' && parsed.payload !== null
      ? (parsed.payload as Record<string, unknown>)
      : undefined;

  switch (action) {
    case 'join_seat':
      await handleJoinSeat(
        connectionId,
        payload as Extract<ClientAction, { action: 'join_seat' }>['payload'],
        deps
      );
      return;

    case 'leave_seat':
      await handleLeaveSeat(
        connectionId,
        payload as Extract<ClientAction, { action: 'leave_seat' }>['payload'],
        deps
      );
      return;

    case 'send_message':
      await handleSendMessage(
        connectionId,
        payload as Extract<ClientAction, { action: 'send_message' }>['payload'],
        deps
      );
      return;

    case 'order_chai':
      await handleOrderChai(
        connectionId,
        payload as Extract<ClientAction, { action: 'order_chai' }>['payload'],
        deps
      );
      return;

    case 'clink_cups':
      await handleClinkCups(
        connectionId,
        payload as Extract<ClientAction, { action: 'clink_cups' }>['payload'],
        deps
      );
      return;

    case 'pet_dog':
      await handlePetDog(
        connectionId,
        payload as Extract<ClientAction, { action: 'pet_dog' }>['payload'],
        deps
      );
      return;

    case 'sync_radio':
      await handleSyncRadio(
        connectionId,
        payload as Extract<ClientAction, { action: 'sync_radio' }>['payload'],
        deps
      );
      return;

    case 'request_stall_transfer':
      await deps.transferSoloToOpenStall(connectionId);
      return;

    case 'leave_lobby':
      await deps.disconnectConnection(connectionId);
      return;

    case 'ping':
      // Identity is permanently bound to the authenticated WS session; no clientId rebinding.
      return;

    default: {
      await sendError(deps, connectionId, 'UNKNOWN_ACTION', `Unsupported action: ${String(action)}`);
    }
  }
}
