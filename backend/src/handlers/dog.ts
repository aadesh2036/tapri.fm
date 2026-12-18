import { randomUUID } from 'node:crypto';
import type { ChatMessage, ClientAction, DogInteractionKind } from '../../../shared/protocol.js';
import { formatIstTimestamp } from '../repo/types.js';
import { sendError, type HandlerDeps } from './types.js';

type PetDogPayload = Extract<ClientAction, { action: 'pet_dog' }>['payload'];

export async function handlePetDog(
  connectionId: string,
  payload: Partial<PetDogPayload> | undefined,
  deps: HandlerDeps
): Promise<void> {
  const session = deps.getSession(connectionId);
  const room = deps.getRoomContext(connectionId);
  if (!session || !room) {
    await sendError(deps, connectionId, 'UNAUTHORIZED', 'Session not found.');
    return;
  }

  const cooldown = deps.guard.checkActionCooldown(session.userId, 'pet_dog');
  if (!cooldown.allowed) {
    await sendError(
      deps,
      connectionId,
      'RATE_LIMITED',
      'Give Sheru a moment to enjoy that scratch!'
    );
    return;
  }

  const seat = await room.repo.getSeatByClientId(session.userId);
  const byName = seat?.name || session.nickname;
  const kind: DogInteractionKind = payload?.kind === 'biscuit' ? 'biscuit' : 'pet';
  const nowMs = Date.now();

  await deps.broadcastToRoom(room, {
    type: 'DOG_EVENT',
    payload: {
      byClientId: session.userId,
      byName,
      kind,
      atMs: nowMs,
    },
    serverTimeMs: nowMs,
  });

  const systemText =
    kind === 'biscuit'
      ? `*${byName} slipped Sheru a warm Parle-G biscuit! Happy tail wags.*`
      : `*${byName} scratched Sheru behind the ears. Happy tail wags!*`;

  const message: ChatMessage = {
    id: `sys-${nowMs}-${randomUUID().slice(0, 8)}`,
    senderType: 'system',
    senderName: 'TAPRI',
    text: systemText,
    timestamp: formatIstTimestamp(nowMs),
    createdAtMs: nowMs,
  };

  await room.repo.appendMessage(message);
  await deps.broadcastToRoom(room, {
    type: 'CHAT_MESSAGE',
    payload: { message },
    serverTimeMs: nowMs,
  });

  const { seatedHumanCount } = await room.repo.getCounts();
  room.bhaiya.onClinkCups(seatedHumanCount);
}
