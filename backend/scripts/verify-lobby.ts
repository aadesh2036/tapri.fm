import assert from 'node:assert/strict';
import { clearTimeout, setTimeout } from 'node:timers';
import { WebSocket, type RawData } from 'ws';
import type { ClientAction, Seat, ServerEvent } from '../../shared/protocol.js';
import { startTapriServer } from '../src/server.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rawDataToString(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function findSeat(seats: Seat[], seatId: number): Seat | undefined {
  return seats.find((seat) => seat.id === seatId);
}

function toHttpBase(wsUrl: string): string {
  const parsed = new URL(wsUrl);
  parsed.protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:';
  return parsed.toString().replace(/\/$/, '');
}

class TestWsClient {
  readonly name: string;
  readonly clientId: string;
  private readonly ws: WebSocket;
  private readonly events: ServerEvent[] = [];
  private readonly waiters: Array<() => void> = [];
  latestOnlineCount = 0;

  private constructor(name: string, clientId: string, ws: WebSocket) {
    this.name = name;
    this.clientId = clientId;
    this.ws = ws;

    this.ws.on('message', (raw: RawData) => {
      const event = JSON.parse(rawDataToString(raw)) as ServerEvent;
      if (event.type === 'ROOM_SNAPSHOT') {
        this.latestOnlineCount = event.payload.onlineCount;
      } else if (event.type === 'SEAT_UPDATED') {
        this.latestOnlineCount = event.payload.onlineCount;
      }
      this.events.push(event);
      for (const notify of this.waiters.splice(0)) {
        notify();
      }
    });
  }

  static async connect(wsUrl: string, name: string, _legacyClientId?: string): Promise<TestWsClient> {
    const httpBase = toHttpBase(wsUrl);
    const sessionRes = await fetch(`${httpBase}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: name }),
    });
    if (!sessionRes.ok) {
      throw new Error(`[${name}] Failed to create auth session: HTTP ${sessionRes.status}`);
    }
    const session = (await sessionRes.json()) as {
      accessToken: string;
      userId: string;
      nickname: string;
    };

    const ticketRes = await fetch(`${httpBase}/api/auth/ws-ticket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({}),
    });
    if (!ticketRes.ok) {
      throw new Error(`[${name}] Failed to obtain WS ticket: HTTP ${ticketRes.status}`);
    }
    const ticketPayload = (await ticketRes.json()) as { ticket: string };

    const separator = wsUrl.includes('?') ? '&' : '?';
    const fullUrl = `${wsUrl}${separator}ticket=${encodeURIComponent(ticketPayload.ticket)}`;
    const ws = new WebSocket(fullUrl);
    const client = new TestWsClient(name, session.userId, ws);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`[${name}] WebSocket connection timeout to ${fullUrl}`));
      }, 5000);

      ws.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.once('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    return client;
  }

  mark(): number {
    return this.events.length;
  }

  eventsSince(index: number): ServerEvent[] {
    return this.events.slice(index);
  }

  send(action: ClientAction): void {
    this.ws.send(JSON.stringify(action));
  }

  async waitFor<T extends ServerEvent = ServerEvent>(
    predicate: (event: ServerEvent) => event is T,
    options: { fromIndex?: number; timeoutMs?: number; label: string }
  ): Promise<T>;
  async waitFor(
    predicate: (event: ServerEvent) => boolean,
    options: { fromIndex?: number; timeoutMs?: number; label: string }
  ): Promise<ServerEvent>;
  async waitFor(
    predicate: (event: ServerEvent) => boolean,
    options: { fromIndex?: number; timeoutMs?: number; label: string }
  ): Promise<ServerEvent> {
    const fromIndex = options.fromIndex ?? 0;
    const timeoutMs = options.timeoutMs ?? 6000;
    const deadline = Date.now() + timeoutMs;

    while (true) {
      for (let i = fromIndex; i < this.events.length; i += 1) {
        const candidate = this.events[i];
        if (predicate(candidate)) {
          return candidate;
        }
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(
          `[${this.name}] Timed out after ${timeoutMs}ms waiting for: ${options.label}`
        );
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, remaining);
        this.waiters.push(finish);
      });
    }
  }

  async close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
      setTimeout(resolve, 1000).unref();
    });
  }
}

async function isServerReachable(baseHttpUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseHttpUrl}/health`, {
      signal: AbortSignal.timeout(800),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function runVerification(): Promise<void> {
  const explicitPort = process.env.TARGET_PORT ? Number(process.env.TARGET_PORT) : undefined;

  let managedServer: Awaited<ReturnType<typeof startTapriServer>> | null = null;
  let clientA: TestWsClient | null = null;
  let clientB: TestWsClient | null = null;

  try {
    let port: number;
    if (explicitPort && (await isServerReachable(`http://localhost:${explicitPort}`))) {
      port = explicitPort;
      console.log(`[0/7] Using live TAPRI.FM server on port ${port}`);
    } else {
      managedServer = await startTapriServer(explicitPort ?? 0);
      port = managedServer.port;
      console.log(`[0/7] Booted isolated TAPRI.FM verification server on port ${port}`);
    }
    const wsBase = `ws://localhost:${port}`;

    // 1) Spawn ClientA & ClientB via authenticated session + single-use WS ticket
    console.log('[1/7] Authenticating and connecting ClientA and ClientB...');
    clientA = await TestWsClient.connect(wsBase, 'ClientA');
    clientB = await TestWsClient.connect(wsBase, 'ClientB');
    const clientAId = clientA.clientId;
    const clientBId = clientB.clientId;
    console.log(`      Authenticated sessions: ClientA=${clientAId}, ClientB=${clientBId}`);

    // 2) Both receive ROOM_SNAPSHOT and see onlineCount >= 2
    console.log('[2/7] Verifying ROOM_SNAPSHOT and onlineCount >= 2 for both clients...');
    const snapA = await clientA.waitFor(
      (e): e is Extract<ServerEvent, { type: 'ROOM_SNAPSHOT' }> => e.type === 'ROOM_SNAPSHOT',
      { label: 'ClientA ROOM_SNAPSHOT' }
    );
    const snapB = await clientB.waitFor(
      (e): e is Extract<ServerEvent, { type: 'ROOM_SNAPSHOT' }> => e.type === 'ROOM_SNAPSHOT',
      { label: 'ClientB ROOM_SNAPSHOT' }
    );
    assert.ok(snapA.payload.seats.length === 4, 'Snapshot should contain 4 seats');
    assert.ok(snapB.payload.onlineCount >= 2, 'ClientB ROOM_SNAPSHOT should show onlineCount >= 2');

    if (clientA.latestOnlineCount < 2) {
      await clientA.waitFor(
        (e) => e.type === 'SEAT_UPDATED' && e.payload.onlineCount >= 2,
        { label: 'ClientA onlineCount >= 2 via SEAT_UPDATED' }
      );
    }
    assert.ok(clientA.latestOnlineCount >= 2, 'ClientA should observe onlineCount >= 2');
    console.log(`      PASS: Both clients received ROOM_SNAPSHOT (onlineCount=${clientB.latestOnlineCount})`);

    // 3) ClientA sits on Seat 1 -> succeeds; ClientB attempts Seat 1 -> ERROR (SEAT_TAKEN);
    //    ClientB sits on Seat 2 -> both see seatedHumanCount === 2
    console.log('[3/7] Testing Seat 1 claim, SEAT_TAKEN collision, and Seat 2 claim...');
    const mark3A = clientA.mark();
    const mark3B = clientB.mark();

    clientA.send({
      action: 'join_seat',
      payload: {
        clientId: clientAId,
        seatId: 1,
        name: 'Aarav',
        presetId: 'beanie_hoodie',
        jacketColor: '#E89B3C',
      },
    });

    await Promise.all([
      clientA.waitFor(
        (e) =>
          e.type === 'SEAT_UPDATED' &&
          findSeat(e.payload.seats, 1)?.isOccupied === true &&
          findSeat(e.payload.seats, 1)?.isAmbient === false &&
          findSeat(e.payload.seats, 1)?.clientId === clientAId,
        { fromIndex: mark3A, label: 'ClientA seated on Seat 1' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'SEAT_UPDATED' &&
          findSeat(e.payload.seats, 1)?.clientId === clientAId,
        { fromIndex: mark3B, label: 'ClientB sees ClientA on Seat 1' }
      ),
    ]);

    const markCollisionB = clientB.mark();
    clientB.send({
      action: 'join_seat',
      payload: {
        clientId: clientBId,
        seatId: 1,
        name: 'Meera',
        presetId: 'shawl_beret',
        jacketColor: '#2F6F6D',
      },
    });

    const errEvent = await clientB.waitFor(
      (e): e is Extract<ServerEvent, { type: 'ERROR' }> => e.type === 'ERROR',
      { fromIndex: markCollisionB, label: 'ClientB SEAT_TAKEN error on Seat 1' }
    );
    assert.equal(errEvent.payload.code, 'SEAT_TAKEN');

    const errAlreadySeatedA = clientA.mark();
    clientA.send({
      action: 'join_seat',
      payload: {
        clientId: clientAId,
        seatId: 3,
        name: 'Aarav',
        presetId: 'beanie_hoodie',
        jacketColor: '#E89B3C',
      },
    });
    const alreadySeatedErr = await clientA.waitFor(
      (e): e is Extract<ServerEvent, { type: 'ERROR' }> => e.type === 'ERROR',
      { fromIndex: errAlreadySeatedA, label: 'ClientA ALREADY_SEATED error when trying Seat 3' }
    );
    assert.equal(alreadySeatedErr.payload.code, 'ALREADY_SEATED');

    const markSeat2A = clientA.mark();
    const markSeat2B = clientB.mark();
    clientB.send({
      action: 'join_seat',
      payload: {
        clientId: clientBId,
        seatId: 2,
        name: 'Meera',
        presetId: 'shawl_beret',
        jacketColor: '#2F6F6D',
      },
    });

    const [seat2UpdateA, seat2UpdateB] = await Promise.all([
      clientA.waitFor(
        (e): e is Extract<ServerEvent, { type: 'SEAT_UPDATED' }> =>
          e.type === 'SEAT_UPDATED' &&
          e.payload.seatedHumanCount === 2 &&
          findSeat(e.payload.seats, 2)?.clientId === clientBId,
        { fromIndex: markSeat2A, label: 'ClientA sees 2 seated humans' }
      ),
      clientB.waitFor(
        (e): e is Extract<ServerEvent, { type: 'SEAT_UPDATED' }> =>
          e.type === 'SEAT_UPDATED' &&
          e.payload.seatedHumanCount === 2 &&
          findSeat(e.payload.seats, 2)?.clientId === clientBId,
        { fromIndex: markSeat2B, label: 'ClientB sees 2 seated humans' }
      ),
    ]);

    assert.equal(seat2UpdateA.payload.seatedHumanCount, 2);
    assert.equal(seat2UpdateB.payload.seatedHumanCount, 2);

    // Wait for both seat-join Bhaiya greetings to reach both clients so they don't overlap Step 4.
    await Promise.all([
      clientA.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Aarav'),
        { fromIndex: mark3A, label: 'ClientA sees Bhaiya welcome for Aarav' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Aarav'),
        { fromIndex: mark3B, label: 'ClientB sees Bhaiya welcome for Aarav' }
      ),
    ]);

    const [welcomeMeeraA] = await Promise.all([
      clientA.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Meera'),
        { fromIndex: markSeat2A, label: 'ClientA sees Bhaiya welcome for Meera' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Meera'),
        { fromIndex: markSeat2B, label: 'ClientB sees Bhaiya welcome for Meera' }
      ),
    ]);
    assert.ok(welcomeMeeraA.serverTimeMs > 0);
    await Promise.all([
      clientA.waitFor(
        (e) => e.type === 'BHAIYA_TYPING' && e.payload.isTyping === false,
        { fromIndex: clientA.mark() - 1, label: 'ClientA sees Bhaiya finished typing welcome' }
      ),
      clientB.waitFor(
        (e) => e.type === 'BHAIYA_TYPING' && e.payload.isTyping === false,
        { fromIndex: clientB.mark() - 1, label: 'ClientB sees Bhaiya finished typing welcome' }
      ),
    ]);
    console.log('      PASS: Seat 1 claimed, collision rejected (SEAT_TAKEN), Seat 2 claimed (seatedHumanCount=2)');

    // 4) ClientA sends "Bhaiya ek adrak chai!" -> ClientB receives CHAT_MESSAGE AND both receive Bhaiya's AI reply
    console.log('[4/7] Testing Bhaiya mention chat + AI reply broadcast...');
    const mark4A = clientA.mark();
    const mark4B = clientB.mark();
    const mentionText = 'Bhaiya ek adrak chai!';

    clientA.send({
      action: 'send_message',
      payload: {
        clientId: clientAId,
        text: mentionText,
      },
    });

    const userMsgOnB = await clientB.waitFor(
      (e): e is Extract<ServerEvent, { type: 'CHAT_MESSAGE' }> =>
        e.type === 'CHAT_MESSAGE' &&
        e.payload.message.senderType === 'user' &&
        e.payload.message.text === mentionText,
      { fromIndex: mark4B, label: 'ClientB receives ClientA mention message' }
    );
    assert.equal(userMsgOnB.payload.message.senderName, 'Aarav');

    const [bhaiyaReplyA, bhaiyaReplyB] = await Promise.all([
      clientA.waitFor(
        (e): e is Extract<ServerEvent, { type: 'CHAT_MESSAGE' }> =>
          e.type === 'CHAT_MESSAGE' && e.payload.message.senderType === 'bhaiya',
        { fromIndex: mark4A, label: 'ClientA receives Bhaiya AI reply' }
      ),
      clientB.waitFor(
        (e): e is Extract<ServerEvent, { type: 'CHAT_MESSAGE' }> =>
          e.type === 'CHAT_MESSAGE' && e.payload.message.senderType === 'bhaiya',
        { fromIndex: mark4B, label: 'ClientB receives Bhaiya AI reply' }
      ),
    ]);
    assert.ok(bhaiyaReplyA.payload.message.text.length > 0);
    assert.equal(bhaiyaReplyA.payload.message.id, bhaiyaReplyB.payload.message.id);
    await clientA.waitFor(
      (e) => e.type === 'BHAIYA_TYPING' && e.payload.isTyping === false,
      { fromIndex: mark4A, label: 'Bhaiya finished typing mention reply' }
    );
    console.log(`      PASS: Bhaiya replied: "${bhaiyaReplyA.payload.message.text}"`);

    // 5) ClientB triggers order_chai (masala) and clink_cups -> both receive CLINK_EVENT and updated seat chaiType
    console.log('[5/7] Testing order_chai (masala) and clink_cups...');
    const mark5A = clientA.mark();
    const mark5B = clientB.mark();

    clientB.send({
      action: 'order_chai',
      payload: {
        clientId: clientBId,
        itemId: 'masala',
      },
    });
    clientB.send({
      action: 'clink_cups',
      payload: {
        clientId: clientBId,
      },
    });

    await Promise.all([
      clientA.waitFor(
        (e) =>
          e.type === 'SEAT_UPDATED' &&
          findSeat(e.payload.seats, 2)?.chaiType === 'Masala Chai',
        { fromIndex: mark5A, label: 'ClientA sees Masala Chai on Seat 2' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'SEAT_UPDATED' &&
          findSeat(e.payload.seats, 2)?.chaiType === 'Masala Chai',
        { fromIndex: mark5B, label: 'ClientB sees Masala Chai on Seat 2' }
      ),
      clientA.waitFor(
        (e) =>
          e.type === 'CLINK_EVENT' && e.payload.byClientId === clientBId,
        { fromIndex: mark5A, label: 'ClientA receives CLINK_EVENT' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'CLINK_EVENT' && e.payload.byClientId === clientBId,
        { fromIndex: mark5B, label: 'ClientB receives CLINK_EVENT' }
      ),
    ]);

    // Wait for Bhaiya's chai order reply to finish on both clients before testing silence in Step 6.
    await Promise.all([
      clientA.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Masala Chai'),
        { fromIndex: mark5A, label: 'ClientA sees Bhaiya reply to masala chai order' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'bhaiya' &&
          e.payload.message.text.includes('Masala Chai'),
        { fromIndex: mark5B, label: 'ClientB sees Bhaiya reply to masala chai order' }
      ),
    ]);
    await Promise.all([
      clientA.waitFor(
        (e) => e.type === 'BHAIYA_TYPING' && e.payload.isTyping === false,
        { fromIndex: clientA.mark() - 1, label: 'ClientA sees Bhaiya finished typing chai order reply' }
      ),
      clientB.waitFor(
        (e) => e.type === 'BHAIYA_TYPING' && e.payload.isTyping === false,
        { fromIndex: clientB.mark() - 1, label: 'ClientB sees Bhaiya finished typing chai order reply' }
      ),
    ]);
    console.log('      PASS: Both clients received updated Masala Chai on Seat 2 and CLINK_EVENT');

    // 6) ClientA sends normal message without mentioning Bhaiya -> ClientB receives it, wait 1.8s, assert Bhaiya stays silent
    console.log('[6/7] Testing human-to-human chat without Bhaiya interruption (waiting 1.8s)...');
    const mark6A = clientA.mark();
    const mark6B = clientB.mark();
    const humanChatText = 'Hey, debugging Lambda cold starts tonight?';

    clientA.send({
      action: 'send_message',
      payload: {
        clientId: clientAId,
        text: humanChatText,
      },
    });

    await clientB.waitFor(
      (e) =>
        e.type === 'CHAT_MESSAGE' &&
        e.payload.message.senderType === 'user' &&
        e.payload.message.text === humanChatText,
      { fromIndex: mark6B, label: 'ClientB receives human chat message' }
    );

    await delay(1800);

    const unwantedBhaiyaEvents = clientA
      .eventsSince(mark6A)
      .concat(clientB.eventsSince(mark6B))
      .filter(
        (e) =>
          (e.type === 'CHAT_MESSAGE' && e.payload.message.senderType === 'bhaiya') ||
          (e.type === 'BHAIYA_TYPING' && e.payload.isTyping)
      );
    assert.equal(
      unwantedBhaiyaEvents.length,
      0,
      `Expected Bhaiya to stay silent during human chat, got ${unwantedBhaiyaEvents.length} events`
    );
    console.log('      PASS: ClientB received message and Bhaiya stayed silent for 1.8s');

    // 6.5) Petting Sheru the dog broadcasts DOG_EVENT + system chat message
    console.log('[6.5/7] Testing pet_dog broadcasts DOG_EVENT to both clients...');
    const markDogA = clientA.mark();
    const markDogB = clientB.mark();
    clientA.send({
      action: 'pet_dog',
      payload: {
        clientId: clientAId,
        kind: 'pet',
      },
    });
    await Promise.all([
      clientA.waitFor(
        (e) => e.type === 'DOG_EVENT' && e.payload.byClientId === clientAId,
        { fromIndex: markDogA, label: 'ClientA receives DOG_EVENT' }
      ),
      clientB.waitFor(
        (e) => e.type === 'DOG_EVENT' && e.payload.byClientId === clientAId,
        { fromIndex: markDogB, label: 'ClientB receives DOG_EVENT' }
      ),
      clientB.waitFor(
        (e) =>
          e.type === 'CHAT_MESSAGE' &&
          e.payload.message.senderType === 'system' &&
          e.payload.message.text.includes('Sheru'),
        { fromIndex: markDogB, label: 'ClientB receives Sheru pet system message' }
      ),
    ]);
    console.log('      PASS: Both clients saw DOG_EVENT and Sheru pet chat message');

    // 6.8) Selecting a song from the 8-track playlist syncs across all clients
    console.log('[6.8/7] Testing sync_radio select across 8-track playlist...');
    const markRadioA = clientA.mark();
    const markRadioB = clientB.mark();
    clientA.send({
      action: 'sync_radio',
      payload: {
        command: 'select',
        trackIndex: 5,
      },
    });
    const [radioA, radioB] = await Promise.all([
      clientA.waitFor(
        (e): e is Extract<ServerEvent, { type: 'RADIO_SYNC' }> =>
          e.type === 'RADIO_SYNC' && e.payload.trackIndex === 5,
        { fromIndex: markRadioA, label: 'ClientA receives synced track 5' }
      ),
      clientB.waitFor(
        (e): e is Extract<ServerEvent, { type: 'RADIO_SYNC' }> =>
          e.type === 'RADIO_SYNC' && e.payload.trackIndex === 5,
        { fromIndex: markRadioB, label: 'ClientB receives synced track 5' }
      ),
    ]);
    assert.equal(radioA.payload.tracks.length, 8);
    assert.equal(radioB.payload.trackId, 'track-6');
    console.log('      PASS: Both clients synced to track #6 across 8-song playlist');

    // 7) ClientB disconnects -> ClientA receives SEAT_UPDATED freeing Seat 2 and decrementing onlineCount
    console.log('[7/7] Testing ClientB disconnect frees Seat 2 and decrements onlineCount...');
    const onlineBeforeDisconnect = clientA.latestOnlineCount;
    const mark7A = clientA.mark();

    await clientB.close();
    clientB = null;

    const disconnectUpdate = await clientA.waitFor(
      (e): e is Extract<ServerEvent, { type: 'SEAT_UPDATED' }> =>
        e.type === 'SEAT_UPDATED' &&
        findSeat(e.payload.seats, 2)?.isOccupied === false &&
        e.payload.onlineCount < onlineBeforeDisconnect,
      { fromIndex: mark7A, label: 'ClientA sees Seat 2 freed and onlineCount decremented' }
    );

    assert.equal(disconnectUpdate.payload.seatedHumanCount, 1);
    assert.equal(disconnectUpdate.payload.onlineCount, onlineBeforeDisconnect - 1);
    console.log(
      `      PASS: Seat 2 freed on disconnect (onlineCount ${onlineBeforeDisconnect} -> ${disconnectUpdate.payload.onlineCount})`
    );
    console.log('ALL 7 E2E LOBBY ASSERTIONS PASSED!');
  } finally {
    await clientB?.close().catch(() => undefined);
    await clientA?.close().catch(() => undefined);
    await managedServer?.close().catch(() => undefined);
  }
}

runVerification()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('[VERIFY FAILED]', err);
    process.exit(1);
  });
