import type { HandlerDeps } from './types.js';

export async function handleDisconnect(
  connectionId: string,
  _payload: unknown,
  deps: HandlerDeps
): Promise<void> {
  await deps.disconnectConnection(connectionId);
}
