import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChaiMenuItem,
  CharacterPresetId,
  ChatMessage,
  CustomLobbySummary,
  DEFAULT_TRACKS,
  DogInteractionKind,
  LobbyMode,
  LobbyOverviewPayload,
  RadioSyncState,
  RoomSnapshotPayload,
  Seat,
  SeatId,
  ServerEvent,
} from '../../../shared/protocol';
import {
  AuthSession,
  createCustomLobbyRequest,
  fetchAuthMe,
  fetchCustomLobbyPreview,
  fetchLobbyOverview,
  getStoredAuthSession,
  loginWithHandlePasscodeRequest,
  logoutAuthSession,
} from '../services/authClient';
import {
  ConnectionStatus,
  extractInviteCodeInput,
  getOrCreateTabClientId,
  readUrlConnectionHints,
  TapriWsClient,
} from '../services/wsClient';

const CLINK_DURATION_MS = 1200;
const POUR_DURATION_MS = 2500;
const DOG_REACTION_DURATION_MS = 2800;
const SPEECH_BUBBLE_TTL_MS = 4200;
const TOAST_TTL_MS = 3600;

export interface DogReactionState {
  kind: DogInteractionKind;
  atMs: number;
}

export interface UseTapriLobbyOptions {
  onVisibilityWake?: () => void;
}

type QueuedAction =
  | { type: 'send_message'; text: string }
  | { type: 'order_chai'; item: ChaiMenuItem }
  | { type: 'clink_cups' };

function createFallbackSeats(): Seat[] {
  return [
    {
      id: 1,
      isOccupied: false,
      isAmbient: false,
      presetId: 'beanie_hoodie',
      jacketColor: '#32495E',
      beanieColor: '#E89B3C',
    },
    {
      id: 2,
      isOccupied: false,
      isAmbient: false,
      presetId: 'muffler_jacket',
      jacketColor: '#A94438',
      beanieColor: '#A94438',
    },
    {
      id: 3,
      isOccupied: false,
      isAmbient: false,
      presetId: 'shawl_beret',
      jacketColor: '#2F6F6D',
      beanieColor: '#1D3549',
    },
    {
      id: 4,
      isOccupied: false,
      isAmbient: false,
      presetId: 'glasses_cap',
      jacketColor: '#E89B3C',
      beanieColor: '#2F6F6D',
    },
  ];
}

function createInitialRadioState(): RadioSyncState {
  const now = Date.now();
  return {
    roomEpochMs: now,
    trackIndex: 0,
    trackId: DEFAULT_TRACKS[0].id,
    trackStartedAtMs: now,
    isPlaying: true,
    tracks: DEFAULT_TRACKS,
  };
}

function findPreferredEmptySeat(seats: Seat[]): SeatId | null {
  const seat4 = seats.find((s) => s.id === 4 && !s.isOccupied);
  if (seat4) return 4;
  const firstOpen = seats.find((s) => !s.isOccupied);
  return firstOpen ? firstOpen.id : null;
}

export function useTapriLobby(options: UseTapriLobbyOptions = {}) {
  const [initialAuthSession] = useState<AuthSession | null>(() => getStoredAuthSession());
  const [authSession, setAuthSession] = useState<AuthSession | null>(initialAuthSession);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [myClientId, setMyClientId] = useState<string>(
    () => initialAuthSession?.userId || getOrCreateTabClientId()
  );
  const [userId, setUserId] = useState<string>(() => myClientId);
  const [nickname, setNickname] = useState<string>(
    () => initialAuthSession?.nickname || 'NightOwl'
  );

  const myClientIdRef = useRef<string>(myClientId);
  const clientRef = useRef<TapriWsClient | null>(null);
  const onVisibilityWakeRef = useRef<(() => void) | undefined>(options.onVisibilityWake);
  onVisibilityWakeRef.current = options.onVisibilityWake;

  const clinkTimerRef = useRef<number | null>(null);
  const pourTimerRef = useRef<number | null>(null);
  const dogTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenChaiOrdersRef = useRef<Map<SeatId, number>>(new Map());
  const hasSnapshotRef = useRef<boolean>(false);
  const serverClockOffsetRef = useRef<number>(0);
  const queuedActionRef = useRef<QueuedAction | null>(null);

  const [hasEnteredLobby, setHasEnteredLobby] = useState<boolean>(false);
  const [targetHints, setTargetHints] = useState<{
    stallHint?: string;
    modeHint?: string;
  }>(() => readUrlConnectionHints());
  const [initialInviteCode] = useState<string | null>(() => {
    const { stallHint } = readUrlConnectionHints();
    return stallHint ? extractInviteCodeInput(stallHint) : null;
  });
  const [lobbyOverview, setLobbyOverview] = useState<LobbyOverviewPayload | null>(null);
  const [invitePreview, setInvitePreview] = useState<CustomLobbySummary | null>(null);
  const [lobbyActionLoading, setLobbyActionLoading] = useState<boolean>(false);
  const [lobbyFatalError, setLobbyFatalError] = useState<string | null>(null);

  const [mode, setMode] = useState<LobbyMode>('STALL');
  const [stallId, setStallId] = useState<string>('stall-01');
  const [stallLabel, setStallLabel] = useState<string>('Stall #1');
  const [isPrivate, setIsPrivate] = useState<boolean>(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [stallName, setStallName] = useState<string | null>(null);
  const [activeStalls, setActiveStalls] = useState<number>(1);
  const [maxStalls, setMaxStalls] = useState<number>(1);
  const [soloUsers, setSoloUsers] = useState<number>(0);
  const [openStallAvailable, setOpenStallAvailable] = useState<boolean>(false);
  const [visibilityWakeCount, setVisibilityWakeCount] = useState<number>(0);

  const [seats, setSeats] = useState<Seat[]>(createFallbackSeats);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [seatedHumanCount, setSeatedHumanCount] = useState<number>(0);
  const [isBhaiyaTyping, setIsBhaiyaTyping] = useState<boolean>(false);
  const [isClinking, setIsClinking] = useState<boolean>(false);
  const [isPouring, setIsPouring] = useState<boolean>(false);
  const [dogReaction, setDogReaction] = useState<DogReactionState | null>(null);
  const [radioState, setRadioState] = useState<RadioSyncState>(createInitialRadioState);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(0);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [toastError, setToastError] = useState<string | null>(null);
  const [pendingSeatId, setPendingSeatId] = useState<SeatId | null>(null);

  const modeRef = useRef<LobbyMode>(mode);
  modeRef.current = mode;

  const showToast = useCallback((message: string) => {
    setToastError(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastError(null);
      toastTimerRef.current = null;
    }, TOAST_TTL_MS);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastError(null);
  }, []);

  const triggerPour = useCallback(() => {
    setIsPouring(true);
    if (pourTimerRef.current !== null) {
      window.clearTimeout(pourTimerRef.current);
    }
    pourTimerRef.current = window.setTimeout(() => {
      setIsPouring(false);
      pourTimerRef.current = null;
    }, POUR_DURATION_MS);
  }, []);

  const triggerClink = useCallback(() => {
    setIsClinking(true);
    if (clinkTimerRef.current !== null) {
      window.clearTimeout(clinkTimerRef.current);
    }
    clinkTimerRef.current = window.setTimeout(() => {
      setIsClinking(false);
      clinkTimerRef.current = null;
    }, CLINK_DURATION_MS);
  }, []);

  const triggerDogReaction = useCallback((kind: DogInteractionKind, atMs: number) => {
    setDogReaction({ kind, atMs });
    if (dogTimerRef.current !== null) {
      window.clearTimeout(dogTimerRef.current);
    }
    dogTimerRef.current = window.setTimeout(() => {
      setDogReaction(null);
      dogTimerRef.current = null;
    }, DOG_REACTION_DURATION_MS);
  }, []);

  const processSeatChaiUpdates = useCallback(
    (incomingSeats: Seat[], serverTimeMs: number, isInitialSnapshot: boolean) => {
      let sawNewOrder = false;

      for (const seat of incomingSeats) {
        if (!seat.chaiOrderedAtMs) continue;
        const prevSeen = seenChaiOrdersRef.current.get(seat.id) ?? 0;

        if (seat.chaiOrderedAtMs > prevSeen) {
          seenChaiOrdersRef.current.set(seat.id, seat.chaiOrderedAtMs);
          if (!isInitialSnapshot || serverTimeMs - seat.chaiOrderedAtMs < 1500) {
            sawNewOrder = true;
          }
        }
      }

      if (sawNewOrder) {
        triggerPour();
      }
    },
    [triggerPour]
  );

  const applyRoomSnapshot = useCallback(
    (snap: RoomSnapshotPayload, serverTimeMs: number, isTransfer: boolean) => {
      const isInitial = !hasSnapshotRef.current || isTransfer;
      hasSnapshotRef.current = true;

      if (isTransfer) {
        seenChaiOrdersRef.current.clear();
        queuedActionRef.current = null;
        setPendingSeatId(null);
      }

      if (typeof snap.userId === 'string' && snap.userId.trim().length > 0) {
        const nextUserId = snap.userId.trim();
        myClientIdRef.current = nextUserId;
        setMyClientId(nextUserId);
        setUserId(nextUserId);
      }

      if (typeof snap.nickname === 'string' && snap.nickname.trim().length > 0) {
        setNickname(snap.nickname.trim());
      }

      setMode(snap.mode);
      setStallId(snap.stallId);
      setStallLabel(snap.stallLabel);
      setIsPrivate(Boolean(snap.isPrivate));
      setInviteCode(snap.inviteCode ?? null);
      setStallName(snap.stallName ?? null);
      setActiveStalls(snap.activeStalls);
      setMaxStalls(snap.maxStalls);
      setSoloUsers(snap.soloUsers);
      setOpenStallAvailable(snap.openStallAvailable);

      processSeatChaiUpdates(snap.seats, serverTimeMs, isInitial);
      setSeats(snap.seats);
      setMessages(snap.messages);
      setOnlineCount(snap.onlineCount);
      setSeatedHumanCount(snap.seatedHumanCount);
      setIsBhaiyaTyping(snap.isBhaiyaTyping);
      setRadioState(snap.radio);

      if (isTransfer) {
        showToast(`Moved into ${snap.stallLabel}!`);
      }
    },
    [processSeatChaiUpdates, showToast]
  );

  const flushQueuedActionIfSeated = useCallback(
    (incomingSeats: Seat[]) => {
      const pending = queuedActionRef.current;
      if (!pending) return;

      const activeClientId = myClientIdRef.current;
      const isNowSeated =
        modeRef.current === 'SOLO_COUNTER' ||
        incomingSeats.some(
          (s) => s.isOccupied && !s.isAmbient && s.clientId === activeClientId
        );
      if (!isNowSeated) return;

      queuedActionRef.current = null;
      const client = clientRef.current;
      if (!client) return;

      switch (pending.type) {
        case 'send_message':
          client.send({
            action: 'send_message',
            payload: { clientId: activeClientId, text: pending.text },
          });
          break;
        case 'order_chai':
          if (
            client.send({
              action: 'order_chai',
              payload: { clientId: activeClientId, itemId: pending.item.id },
            })
          ) {
            triggerPour();
          }
          break;
        case 'clink_cups':
          client.send({
            action: 'clink_cups',
            payload: { clientId: activeClientId },
          });
          break;
      }
    },
    [triggerPour]
  );

  // Sync stored per-tab auth token against GET /api/auth/me on initial mount
  useEffect(() => {
    let active = true;
    void fetchAuthMe().then((verified) => {
      if (!active) return;
      setAuthSession(verified);
      if (verified) {
        myClientIdRef.current = verified.userId;
        setMyClientId(verified.userId);
        setUserId(verified.userId);
        if (verified.nickname) {
          setNickname(verified.nickname);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Live landing telemetry preview before entering WS room
  useEffect(() => {
    if (hasEnteredLobby) return;
    let active = true;

    const refreshPreview = async () => {
      const [overview, preview] = await Promise.all([
        fetchLobbyOverview(),
        initialInviteCode ? fetchCustomLobbyPreview(initialInviteCode) : Promise.resolve(null),
      ]);
      if (!active) return;
      if (overview) {
        setLobbyOverview(overview);
        setOnlineCount(overview.totalOnline);
      }
      if (preview) {
        setInvitePreview(preview);
      }
    };

    void refreshPreview();
    const timer = window.setInterval(() => {
      void refreshPreview();
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasEnteredLobby, initialInviteCode]);

  useEffect(() => {
    if (!hasEnteredLobby) {
      return;
    }

    hasSnapshotRef.current = false;
    seenChaiOrdersRef.current.clear();
    queuedActionRef.current = null;
    setPendingSeatId(null);

    const client = new TapriWsClient({
      onClientIdResolved: (resolvedId) => {
        myClientIdRef.current = resolvedId;
        setMyClientId(resolvedId);
        setUserId(resolvedId);
      },
      onStatusChange: (status) => {
        setConnectionStatus(status);
      },
      onFatalLobbyError: ({ code, message }) => {
        if (code === 'GUEST_AUTH_DISABLED') {
          logoutAuthSession();
          setAuthSession(null);
          setAuthError(message);
        }
        setLobbyFatalError(message);
        setHasEnteredLobby(false);
        showToast(message);
      },
      onEvent: (event: ServerEvent) => {
        if (typeof event.serverTimeMs === 'number') {
          const offset = event.serverTimeMs - Date.now();
          serverClockOffsetRef.current = offset;
          setServerClockOffsetMs(offset);
        }

        switch (event.type) {
          case 'ROOM_SNAPSHOT': {
            applyRoomSnapshot(event.payload, event.serverTimeMs, false);
            break;
          }
          case 'STALL_TRANSFER': {
            applyRoomSnapshot(event.payload, event.serverTimeMs, true);
            break;
          }
          case 'LOBBY_STATS': {
            const stats = event.payload;
            setMode(stats.mode);
            setStallId(stats.stallId);
            setStallLabel(stats.stallLabel);
            setIsPrivate(Boolean(stats.isPrivate));
            if (stats.inviteCode !== undefined) setInviteCode(stats.inviteCode ?? null);
            if (stats.stallName !== undefined) setStallName(stats.stallName ?? null);
            setActiveStalls(stats.activeStalls);
            setMaxStalls(stats.maxStalls);
            setSoloUsers(stats.soloUsers);
            setOnlineCount(stats.totalOnline);
            setSeatedHumanCount(stats.stallSeatedCount);
            setOpenStallAvailable(stats.openStallAvailable);
            break;
          }
          case 'SEAT_UPDATED': {
            const {
              seats: updatedSeats,
              onlineCount: nextOnline,
              seatedHumanCount: nextSeated,
              openStallAvailable: nextOpenStallAvailable,
            } = event.payload;
            processSeatChaiUpdates(updatedSeats, event.serverTimeMs, false);
            setSeats(updatedSeats);
            setOnlineCount(nextOnline);
            setSeatedHumanCount(nextSeated);
            if (typeof nextOpenStallAvailable === 'boolean') {
              setOpenStallAvailable(nextOpenStallAvailable);
            }
            if (modeRef.current === 'STALL') {
              setStallLabel((prev) =>
                /\d+\/4$/.test(prev)
                  ? prev.replace(/\d+\/4$/, `${nextSeated}/4`)
                  : prev
              );
            }
            flushQueuedActionIfSeated(updatedSeats);
            break;
          }
          case 'CHAT_MESSAGE': {
            const { message, seats: maybeSeats } = event.payload;
            setMessages((prev) => {
              if (prev.some((m) => m.id === message.id)) {
                return prev;
              }
              return [...prev, message].slice(-80);
            });
            if (maybeSeats) {
              processSeatChaiUpdates(maybeSeats, event.serverTimeMs, false);
              setSeats(maybeSeats);
            }
            break;
          }
          case 'BHAIYA_TYPING': {
            setIsBhaiyaTyping(event.payload.isTyping);
            break;
          }
          case 'CLINK_EVENT': {
            triggerClink();
            break;
          }
          case 'DOG_EVENT': {
            triggerDogReaction(event.payload.kind, event.payload.atMs);
            break;
          }
          case 'RADIO_SYNC': {
            setRadioState(event.payload);
            break;
          }
          case 'SERVER_RESTARTING': {
            showToast(
              event.payload.message ||
                'Tapri server restarting — reconnecting shortly…'
            );
            break;
          }
          case 'ERROR': {
            queuedActionRef.current = null;
            showToast(event.payload.message || 'Tapri action failed.');
            break;
          }
        }
      },
    });

    clientRef.current = client;
    client.connect(targetHints);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const currentAuth = getStoredAuthSession();
        if (requireVerifiedLogin && !currentAuth) {
          setAuthSession(null);
          setMessages([]);
          setSeats(createFallbackSeats);
          setHasEnteredLobby(false);
          showToast('Your session ended — please sign back in.');
          return;
        }
        if (currentAuth?.role === 'verified') {
          void fetchAuthMe().then((verified) => {
            if (!verified) {
              setAuthSession(null);
              if (requireVerifiedLogin) {
                setMessages([]);
                setSeats(createFallbackSeats);
                setHasEnteredLobby(false);
                showToast('Your Tapri Pass session expired — sign in again.');
              }
            }
          });
        }
        clientRef.current?.send({
          action: 'sync_radio',
          payload: { command: 'status' },
        });
        setVisibilityWakeCount((count) => count + 1);
        onVisibilityWakeRef.current?.();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (clinkTimerRef.current !== null) window.clearTimeout(clinkTimerRef.current);
      if (pourTimerRef.current !== null) window.clearTimeout(pourTimerRef.current);
      if (dogTimerRef.current !== null) window.clearTimeout(dogTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      client.disconnect();
      clientRef.current = null;
    };
  }, [
    applyRoomSnapshot,
    flushQueuedActionIfSeated,
    hasEnteredLobby,
    processSeatChaiUpdates,
    showToast,
    targetHints,
    triggerClink,
    triggerDogReaction,
  ]);

  const hasAnySpeechBubble = seats.some(
    (s) => s.lastBubbleText && s.lastBubbleAtMs !== undefined
  );

  useEffect(() => {
    if (!hasAnySpeechBubble) return;

    const timer = window.setInterval(() => {
      const estimatedServerNow = Date.now() + serverClockOffsetRef.current;
      setSeats((prev) => {
        let changed = false;
        const next = prev.map((seat) => {
          if (
            seat.lastBubbleAtMs !== undefined &&
            estimatedServerNow - seat.lastBubbleAtMs > SPEECH_BUBBLE_TTL_MS
          ) {
            changed = true;
            return {
              ...seat,
              lastBubbleText: undefined,
              lastBubbleAtMs: undefined,
            };
          }
          return seat;
        });
        return changed ? next : prev;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [hasAnySpeechBubble]);

  const mySeat =
    seats.find((s) => s.isOccupied && !s.isAmbient && s.clientId === myClientId) ??
    null;

  const isSeatedOrSolo = Boolean(mySeat) || mode === 'SOLO_COUNTER';

  const promptSeatSelectionForAction = useCallback(
    (queuedAction: QueuedAction) => {
      if (mode === 'SOLO_COUNTER') return;
      if (mode === 'PACKED') {
        showToast('Tapri is packed tonight — try again in a minute.');
        return;
      }
      const emptySeatId = findPreferredEmptySeat(seats);
      if (emptySeatId === null) {
        showToast('All 4 stools are taken right now — hang out by the counter!');
        return;
      }
      queuedActionRef.current = queuedAction;
      setPendingSeatId(emptySeatId);
      showToast('Grab a stool first to join the counter!');
    },
    [mode, seats, showToast]
  );

  const handleSeatClick = useCallback(
    (seat: Seat) => {
      if (mode === 'PACKED') {
        showToast('Tapri is packed tonight — try again in a minute.');
        return;
      }

      if (mode === 'SOLO_COUNTER') {
        showToast(
          openStallAvailable
            ? 'An open stall is ready — click Check for Open Stall above!'
            : "You're already seated at the Solo Counter with Bhaiya!"
        );
        return;
      }

      // 1) Clicking your own seated character stands you up cleanly
      if (seat.isOccupied && !seat.isAmbient && seat.clientId === myClientId) {
        const sent = clientRef.current?.send({
          action: 'leave_seat',
          payload: {
            clientId: myClientId,
            seatId: seat.id,
          },
        });
        if (!sent) {
          showToast('Reconnecting to Kadak Adda…');
        }
        return;
      }

      // 2) Already seated on another stool -> NEVER allow double-sitting or taking someone else's spot
      if (mySeat) {
        showToast(
          `You're on Stool #${mySeat.id} — click your character to stand up first.`
        );
        return;
      }

      // 3) Seat occupied by another human or ambient regular -> do not steal their seat
      if (seat.isOccupied) {
        showToast(`${seat.name || 'Someone'} is sitting there — pick an empty stool!`);
        return;
      }

      // 4) Truly empty stool -> open JoinSeatModal
      queuedActionRef.current = null;
      setPendingSeatId(seat.id);
    },
    [mode, myClientId, mySeat, openStallAvailable, showToast]
  );

  const closeJoinModal = useCallback(() => {
    queuedActionRef.current = null;
    setPendingSeatId(null);
  }, []);

  const confirmSitDown = useCallback(
    (name: string, presetId: CharacterPresetId, jacketColor: string) => {
      if (pendingSeatId === null) return;
      if (mySeat) {
        setPendingSeatId(null);
        showToast(`You're already seated on Stool #${mySeat.id}.`);
        return;
      }
      const cleanName = name.trim().slice(0, 18) || 'NightOwl';
      setNickname(cleanName);
      const sent = clientRef.current?.send({
        action: 'join_seat',
        payload: {
          clientId: myClientId,
          seatId: pendingSeatId,
          name: cleanName,
          presetId,
          jacketColor,
        },
      });
      if (!sent) {
        queuedActionRef.current = null;
        showToast('Still connecting to the tapri server…');
        return;
      }
      setPendingSeatId(null);
    },
    [myClientId, mySeat, pendingSeatId, showToast]
  );

  const sendMessage = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      if (mode === 'PACKED') {
        showToast('Tapri is packed tonight — try again in a minute.');
        return;
      }

      const sent = clientRef.current?.send({
        action: 'send_message',
        payload: {
          clientId: myClientId,
          name: mySeat?.name || nickname,
          text,
        },
      });
      if (!sent) {
        showToast('Connecting to Kadak Adda…');
      }
    },
    [mode, myClientId, mySeat, nickname, showToast]
  );

  const orderChai = useCallback(
    (item: ChaiMenuItem) => {
      if (!isSeatedOrSolo) {
        promptSeatSelectionForAction({ type: 'order_chai', item });
        return;
      }

      const sent = clientRef.current?.send({
        action: 'order_chai',
        payload: {
          clientId: myClientId,
          itemId: item.id,
        },
      });
      if (!sent) {
        showToast('Reconnecting to Kadak Adda…');
        return;
      }
      triggerPour();
    },
    [isSeatedOrSolo, myClientId, promptSeatSelectionForAction, showToast, triggerPour]
  );

  const clinkCups = useCallback(() => {
    if (!isSeatedOrSolo) {
      promptSeatSelectionForAction({ type: 'clink_cups' });
      return;
    }

    const sent = clientRef.current?.send({
      action: 'clink_cups',
      payload: {
        clientId: myClientId,
      },
    });
    if (!sent) {
      showToast('Reconnecting to Kadak Adda…');
    }
  }, [isSeatedOrSolo, myClientId, promptSeatSelectionForAction, showToast]);

  const petDog = useCallback(
    (kind: DogInteractionKind = 'pet') => {
      const sent = clientRef.current?.send({
        action: 'pet_dog',
        payload: {
          clientId: myClientId,
          name: mySeat?.name || nickname || 'Counter Guest',
          kind,
        },
      });
      if (!sent) {
        showToast('Reconnecting to Kadak Adda…');
      }
    },
    [myClientId, mySeat, nickname, showToast]
  );

  const syncRadio = useCallback(
    (
      command: 'status' | 'next' | 'select' | 'toggle_play',
      options?: { isPlaying?: boolean; trackIndex?: number }
    ) => {
      clientRef.current?.send({
        action: 'sync_radio',
        payload: {
          command,
          ...(options?.isPlaying !== undefined ? { isPlaying: options.isPlaying } : {}),
          ...(options?.trackIndex !== undefined ? { trackIndex: options.trackIndex } : {}),
        },
      });
    },
    []
  );

  const requestStallTransfer = useCallback(() => {
    if (mode === 'PACKED') {
      showToast('Tapri is packed tonight — try again in a minute.');
      return;
    }
    const sent = clientRef.current?.send({
      action: 'request_stall_transfer',
      payload: {},
    });
    if (!sent) {
      showToast('Reconnecting to Kadak Adda…');
    }
  }, [mode, showToast]);

  const updateBrowserUrlStallParam = useCallback((nextCode: string | null) => {
    if (typeof window === 'undefined') return;
    try {
      const nextUrl = new URL(window.location.href);
      if (nextCode) {
        nextUrl.searchParams.set('stall', nextCode);
        nextUrl.searchParams.delete('mode');
      } else {
        nextUrl.searchParams.delete('stall');
      }
      window.history.replaceState(null, '', nextUrl.toString());
    } catch {
      // Ignore history API restrictions
    }
  }, []);

  const requireVerifiedLogin = import.meta.env.VITE_REQUIRE_LOGIN === 'true';

  const loginWithHandle = useCallback(
    async (handle: string, passcode: string): Promise<AuthSession | null> => {
      setAuthLoading(true);
      setAuthError(null);
      setLobbyFatalError(null);
      try {
        const session = await loginWithHandlePasscodeRequest({ handle, passcode });
        setAuthSession(session);
        myClientIdRef.current = session.userId;
        setMyClientId(session.userId);
        setUserId(session.userId);
        setNickname(session.nickname);
        const visitSuffix =
          typeof session.loginCount === 'number' && session.loginCount > 1
            ? ` (Visit #${session.loginCount})`
            : session.isNewUser
              ? ' (New Tapri Pass created)'
              : '';
        showToast(`Signed in as @${session.nickname}${visitSuffix}`);
        return session;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sign in failed.';
        setAuthError(msg);
        showToast(msg);
        return null;
      } finally {
        setAuthLoading(false);
      }
    },
    [showToast]
  );

  const logout = useCallback(() => {
    logoutAuthSession();
    setAuthSession(null);
    setAuthError(null);
    setLobbyFatalError(null);
    setMessages([]);
    setSeats(createFallbackSeats);
    setHasEnteredLobby(false);
    const freshTabId = getOrCreateTabClientId();
    myClientIdRef.current = freshTabId;
    setMyClientId(freshTabId);
    setUserId(freshTabId);
    setNickname('NightOwl');
    showToast('Signed out of Tapri Pass.');
  }, [showToast]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const ensureLoginGateSatisfied = useCallback((): boolean => {
    if (!requireVerifiedLogin) return true;
    if (authSession?.role === 'verified') return true;
    const msg = 'Sign in with a handle & 4+ char passcode above to enter.';
    setAuthError(msg);
    showToast(msg);
    return false;
  }, [authSession?.role, requireVerifiedLogin, showToast]);

  const enterPublicLobby = useCallback(() => {
    if (!ensureLoginGateSatisfied()) return;
    setLobbyFatalError(null);
    const { modeHint } = readUrlConnectionHints();
    updateBrowserUrlStallParam(null);
    setTargetHints({ modeHint });
    setHasEnteredLobby(true);
  }, [ensureLoginGateSatisfied, updateBrowserUrlStallParam]);

  const joinPrivateLobby = useCallback(
    (rawCodeOrUrl: string): boolean => {
      if (!ensureLoginGateSatisfied()) return false;
      const code = extractInviteCodeInput(rawCodeOrUrl);
      if (!code) {
        const msg = 'Enter a valid 3-20 character invite code (e.g. CHAI-4821).';
        setLobbyFatalError(msg);
        showToast(msg);
        return false;
      }
      setLobbyFatalError(null);
      updateBrowserUrlStallParam(code);
      setTargetHints({ stallHint: `priv-${code}` });
      setHasEnteredLobby(true);
      return true;
    },
    [ensureLoginGateSatisfied, showToast, updateBrowserUrlStallParam]
  );

  const hostPrivateLobby = useCallback(
    async (customName?: string): Promise<CustomLobbySummary | null> => {
      if (!ensureLoginGateSatisfied()) return null;
      setLobbyActionLoading(true);
      setLobbyFatalError(null);
      try {
        const summary = await createCustomLobbyRequest({
          name: customName?.trim() || undefined,
        });
        updateBrowserUrlStallParam(summary.inviteCode);
        const shareUrl =
          typeof window !== 'undefined'
            ? `${window.location.origin}/?stall=${encodeURIComponent(summary.inviteCode)}`
            : `/?stall=${encodeURIComponent(summary.inviteCode)}`;
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
            showToast(`Private tapri ready! Invite link copied (${summary.inviteCode})`);
          } else {
            showToast(`Private tapri ready! Share code: ${summary.inviteCode}`);
          }
        } catch {
          showToast(`Private tapri ready! Share invite code: ${summary.inviteCode}`);
        }
        setTargetHints({ stallHint: `priv-${summary.inviteCode}` });
        setHasEnteredLobby(true);
        return summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create private tapri.';
        setLobbyFatalError(msg);
        showToast(msg);
        return null;
      } finally {
        setLobbyActionLoading(false);
      }
    },
    [ensureLoginGateSatisfied, showToast, updateBrowserUrlStallParam]
  );

  const returnToLobbyHome = useCallback(() => {
    setLobbyFatalError(null);
    setMessages([]);
    setSeats(createFallbackSeats);
    setHasEnteredLobby(false);
  }, []);

  const inviteUrl =
    inviteCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?stall=${encodeURIComponent(inviteCode)}`
      : null;

  const copyInviteLink = useCallback(async (): Promise<boolean> => {
    if (!inviteUrl) return false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        showToast(`Invite link copied! Share with up to 4 friends`);
        return true;
      }
    } catch {
      // Clipboard blocked in headless/unfocused context; toast full URL
    }
    showToast(`Invite link: ${inviteUrl}`);
    return false;
  }, [inviteUrl, showToast]);

  return {
    hasEnteredLobby,
    authSession,
    authLoading,
    authError,
    requireVerifiedLogin,
    loginWithHandle,
    logout,
    clearAuthError,
    lobbyOverview,
    invitePreview,
    initialInviteCode,
    lobbyActionLoading,
    lobbyFatalError,
    seats,
    messages,
    onlineCount,
    seatedHumanCount,
    mode,
    stallId,
    stallLabel,
    isPrivate,
    inviteCode,
    stallName,
    inviteUrl,
    activeStalls,
    maxStalls,
    soloUsers,
    openStallAvailable,
    userId,
    nickname,
    visibilityWakeCount,
    isBhaiyaTyping,
    isClinking,
    isPouring,
    dogReaction,
    radioState,
    serverClockOffsetMs,
    connectionStatus,
    toastError,
    dismissToast,
    pendingSeatId,
    myClientId,
    mySeat,
    handleSeatClick,
    closeJoinModal,
    confirmSitDown,
    sendMessage,
    orderChai,
    clinkCups,
    petDog,
    syncRadio,
    requestStallTransfer,
    enterPublicLobby,
    joinPrivateLobby,
    hostPrivateLobby,
    returnToLobbyHome,
    copyInviteLink,
  };
}
