import { randomUUID } from 'node:crypto';
import type { ChatMessage, ClientAction } from '../../../shared/protocol.js';
import { formatIstTimestamp } from '../repo/types.js';
import { sanitizeChatText } from '../security/guard.js';
import { sendError, type HandlerDeps } from './types.js';

type SendMessagePayload = Extract<ClientAction, { action: 'send_message' }>['payload'];

export async function handleSendMessage(
  connectionId: string,
  payload: Partial<SendMessagePayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const chatLimit = deps.guard.checkChatMessage(session.userId);
  if (!chatLimit.allowed) {
    await sendError(
      deps,
      connectionId,
      'RATE_LIMITED',
      'Easy on the chatter — wait a few seconds before sending more messages.'
    );
    return;
  }

  const textCheck = sanitizeChatText(payload?.text);
  if (!textCheck.ok) {
    await sendError(deps, connectionId, textCheck.code, textCheck.message);
    return;
  }

  const dupCheck = deps.guard.checkDuplicateMessage(session.userId, textCheck.text);
  if (!dupCheck.allowed) {
    await sendError(
      deps,
      connectionId,
      'CHAT_RESTRICTED',
      'Duplicate message blocked — please avoid copy-paste spam.'
    );
    return;
  }

  const isBhaiyaMention = room.bhaiya.shouldRespondToMessage(textCheck.text);
  if (isBhaiyaMention) {
    const lobbyUserCount = Math.max(1, room.seatedHumanCount || room.connections.size || 1);
    const aiCheck = deps.guard.consumeAiTrigger(session.userId, room.mode, {
      stallId: room.stallId,
      lobbyUserCount,
    });
    if (!aiCheck.allowed) {
      await sendError(
        deps,
        connectionId,
        'RATE_LIMITED',
        'Bhaiya is catching his breath — try @Bhaiya again in a few seconds.'
      );
      return;
    }
  }

  const seat = await room.repo.getSeatByClientId(session.userId);
  const senderName = seat?.name || session.nickname;

  const nowMs = Date.now();
  const message: ChatMessage = {
    id: `msg-${nowMs}-${randomUUID().slice(0, 8)}`,
    senderType: 'user',
    senderName,
    clientId: session.userId,
    seatId: seat?.id,
    text: textCheck.text,
    timestamp: formatIstTimestamp(nowMs),
    createdAtMs: nowMs,
  };

  await room.repo.appendMessage(message);

  let updatedSeats;
  if (seat) {
    const bubbleResult = await room.repo.updateSeatBubble(session.userId, textCheck.text, nowMs);
    updatedSeats = bubbleResult.seats;
  }

  await deps.broadcastToRoom(room, {
    type: 'CHAT_MESSAGE',
    payload: {
      message,
      ...(updatedSeats ? { seats: updatedSeats } : {}),
    },
    serverTimeMs: nowMs,
  });

  const { seatedHumanCount } = await room.repo.getCounts();
  room.bhaiya.onUserMessage({
    senderName,
    text: textCheck.text,
    seatedHumanCount,
  });
}
