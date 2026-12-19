export type SeatId = 1 | 2 | 3 | 4;

export type LobbyMode = 'STALL' | 'SOLO_COUNTER' | 'PACKED';

export type CharacterPresetId =
  | 'beanie_hoodie'
  | 'muffler_jacket'
  | 'shawl_beret'
  | 'glasses_cap';

export interface CharacterPreset {
  id: CharacterPresetId;
  label: string;
  description: string;
  defaultBeanieColor: string;
}

export interface JacketColorOption {
  id: string;
  label: string;
  hex: string;
}

export interface Seat {
  id: SeatId;
  isOccupied: boolean;
  isAmbient?: boolean;
  clientId?: string;
  name?: string;
  presetId: CharacterPresetId;
  jacketColor: string;
  beanieColor: string;
  chaiType?: string;
  chaiOrderedAtMs?: number;
  lastBubbleText?: string;
  lastBubbleAtMs?: number;
}

export type ChatSenderType = 'bhaiya' | 'user' | 'system';

export interface ChatMessage {
  id: string;
  senderType: ChatSenderType;
  senderName: string;
  clientId?: string;
  seatId?: SeatId;
  text: string;
  timestamp: string; // HH:MM IST
  createdAtMs: number;
}

export type ChaiMenuId = 'adrak' | 'masala' | 'kadak' | 'bun-maska';

export interface ChaiMenuItem {
  id: ChaiMenuId;
  name: string;
  priceInr: number;
  tagline: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  file: string;
}

export interface AudioManifest {
  stationName: string;
  frequency: string;
  tracks: Track[];
  ambient: {
    kettle: string;
    wind: string;
  };
}

export interface RadioSyncState {
  roomEpochMs: number;
  trackIndex: number;
  trackId: string;
  trackStartedAtMs: number;
  isPlaying: boolean;
  tracks: Track[];
}

export interface ClinkEventPayload {
  byClientId: string;
  byName: string;
  atMs: number;
}

export type DogInteractionKind = 'pet' | 'biscuit';

export interface DogEventPayload {
  byClientId: string;
  byName: string;
  kind: DogInteractionKind;
  atMs: number;
}

export interface CustomLobbySummary {
  inviteCode: string;
  stallId: string;
  stallName: string;
  seatedHumanCount: number;
  onlineCount: number;
  maxSeats: 4;
  isFull: boolean;
}

export interface LobbyOverviewPayload {
  activeStalls: number;
  maxStalls: number;
  seatedUsers: number;
  soloUsers: number;
  totalOnline: number;
  openStallAvailable: boolean;
}

export interface LobbyStatsPayload {
  stallId: string;
  stallLabel: string;
  mode: LobbyMode;
  isPrivate?: boolean;
  inviteCode?: string;
  stallName?: string;
  stallSeatedCount: number;
  activeStalls: number;
  maxStalls: number;
  soloUsers: number;
  totalOnline: number;
  openStallAvailable: boolean;
}

export interface RoomSnapshotPayload {
  userId: string;
  nickname: string;
  stallId: string;
  stallLabel: string;
  mode: LobbyMode;
  isPrivate?: boolean;
  inviteCode?: string;
  stallName?: string;
  activeStalls: number;
  maxStalls: number;
  soloUsers: number;
  openStallAvailable: boolean;
  seats: Seat[];
  messages: ChatMessage[];
  onlineCount: number;
  seatedHumanCount: number;
  isBhaiyaTyping: boolean;
  radio: RadioSyncState;
}

// === AWS API GATEWAY WEBSOCKET ($request.body.action) CLIENT -> SERVER ===
export type ClientAction =
  | {
      action: 'join_seat';
      payload: {
        clientId?: string;
        seatId: SeatId;
        name: string;
        presetId: CharacterPresetId;
        jacketColor: string;
      };
    }
  | {
      action: 'leave_seat';
      payload: {
        clientId?: string;
        seatId?: SeatId;
      };
    }
  | {
      action: 'send_message';
      payload: {
        clientId?: string;
        name?: string;
        text: string;
      };
    }
  | {
      action: 'order_chai';
      payload: {
        clientId?: string;
        itemId: ChaiMenuId;
      };
    }
  | {
      action: 'clink_cups';
      payload: {
        clientId?: string;
      };
    }
  | {
      action: 'pet_dog';
      payload: {
        clientId?: string;
        name?: string;
        kind?: DogInteractionKind;
      };
    }
  | {
      action: 'sync_radio';
      payload: {
        command: 'status' | 'next' | 'select' | 'toggle_play';
        trackIndex?: number;
        isPlaying?: boolean;
      };
    }
  | {
      action: 'request_stall_transfer';
      payload: Record<string, never>;
    }
  | {
      action: 'leave_lobby';
      payload: {
        clientId?: string;
      };
    }
  | {
      action: 'ping';
      payload: {
        clientId?: string;
      };
    };

// === SERVER -> CLIENT EVENTS ===
export type ServerEvent =
  | {
      type: 'ROOM_SNAPSHOT';
      payload: RoomSnapshotPayload;
      serverTimeMs: number;
    }
  | {
      type: 'STALL_TRANSFER';
      payload: RoomSnapshotPayload;
      serverTimeMs: number;
    }
  | {
      type: 'LOBBY_STATS';
      payload: LobbyStatsPayload;
      serverTimeMs: number;
    }
  | {
      type: 'SEAT_UPDATED';
      payload: {
        seats: Seat[];
        onlineCount: number;
        seatedHumanCount: number;
        openStallAvailable?: boolean;
      };
      serverTimeMs: number;
    }
  | {
      type: 'CHAT_MESSAGE';
      payload: {
        message: ChatMessage;
        seats?: Seat[];
      };
      serverTimeMs: number;
    }
  | {
      type: 'BHAIYA_TYPING';
      payload: {
        isTyping: boolean;
      };
      serverTimeMs: number;
    }
  | {
      type: 'CLINK_EVENT';
      payload: ClinkEventPayload;
      serverTimeMs: number;
    }
  | {
      type: 'DOG_EVENT';
      payload: DogEventPayload;
      serverTimeMs: number;
    }
  | {
      type: 'RADIO_SYNC';
      payload: RadioSyncState;
      serverTimeMs: number;
    }
  | {
      type: 'SERVER_RESTARTING';
      payload: {
        message: string;
        retryAfterMs: number;
      };
      serverTimeMs: number;
    }
  | {
      type: 'ERROR';
      payload: {
        code: string;
        message: string;
      };
      serverTimeMs: number;
    };

export const CHAI_MENU: ChaiMenuItem[] = [
  {
    id: 'adrak',
    name: 'Adrak Chai',
    priceInr: 10,
    tagline: 'Crushed ginger, heavy fog killer',
  },
  {
    id: 'masala',
    name: 'Masala Chai',
    priceInr: 12,
    tagline: 'Cardamom, clove & midnight warmth',
  },
  {
    id: 'kadak',
    name: 'Kadak Cutting',
    priceInr: 10,
    tagline: 'Double boiled for 2 AM deploys',
  },
  {
    id: 'bun-maska',
    name: 'Bun Maska',
    priceInr: 15,
    tagline: 'Toasted bun + generous Amul butter',
  },
];

export const CHARACTER_PRESETS: CharacterPreset[] = [
  {
    id: 'beanie_hoodie',
    label: 'Beanie Hoodie',
    description: 'Knit pom-pom beanie + neck headphones',
    defaultBeanieColor: '#E89B3C',
  },
  {
    id: 'muffler_jacket',
    label: 'Muffler Jacket',
    description: 'Warm knit scarf + rugged puffer',
    defaultBeanieColor: '#A94438',
  },
  {
    id: 'shawl_beret',
    label: 'Shawl & Beret',
    description: 'Wool beret + cozy knit shawl',
    defaultBeanieColor: '#1D3549',
  },
  {
    id: 'glasses_cap',
    label: 'Glasses & Cap',
    description: 'Backwards winter cap + wire-rims',
    defaultBeanieColor: '#2F6F6D',
  },
];

export const JACKET_COLORS: JacketColorOption[] = [
  { id: 'amber', label: 'Saffron', hex: '#E89B3C' },
  { id: 'slate', label: 'Midnight', hex: '#32495E' },
  { id: 'pine', label: 'Pine', hex: '#2F6F6D' },
  { id: 'rust', label: 'Brick', hex: '#A94438' },
  { id: 'plum', label: 'Jamun', hex: '#7A496B' },
];

export const DEFAULT_TRACKS: Track[] = [
  {
    id: 'track-1',
    title: 'Lag Ja Gale (Midnight Boom-Bap)',
    artist: 'Kadak Tapes • Retro Bollywood Lo-Fi',
    durationSec: 38,
    file: 'tracks/track-1.mp3',
  },
  {
    id: 'track-2',
    title: '2 AM Full Moon Beats',
    artist: 'NH-48 Vinyl • Chillhop',
    durationSec: 34,
    file: 'tracks/track-2.mp3',
  },
  {
    id: 'track-3',
    title: 'Dekha Ek Khwab (Raag Yaman Beat)',
    artist: 'Retro Bollywood Strings & Drums',
    durationSec: 35,
    file: 'tracks/track-3.mp3',
  },
  {
    id: 'track-4',
    title: 'Kullad Mellow Haze (108.3 FM)',
    artist: 'Tapri Beat Collective',
    durationSec: 33,
    file: 'tracks/track-4.mp3',
  },
  {
    id: 'track-5',
    title: 'Kya Hua Tera Wada (Lo-Fi Flip)',
    artist: 'Bombay Cassette Drums',
    durationSec: 37,
    file: 'tracks/track-5.mp3',
  },
  {
    id: 'track-6',
    title: 'Gaata Rahe Mera Dil (Vinyl Hop)',
    artist: 'Evergreen Tapri Beats',
    durationSec: 31,
    file: 'tracks/track-6.mp3',
  },
  {
    id: 'track-7',
    title: 'Winter Fog & Boom-Bap Chai',
    artist: 'Kadak Adda • Midnight Chill',
    durationSec: 36,
    file: 'tracks/track-7.mp3',
  },
  {
    id: 'track-8',
    title: 'Awaara Hoon (Accordion Beat Flip)',
    artist: 'Old Delhi Tape Machine',
    durationSec: 31,
    file: 'tracks/track-8.mp3',
  },
  {
    id: 'track-9',
    title: 'Shuttle NH-48 (Highway Drums)',
    artist: 'Midnight Expressway Lo-Fi',
    durationSec: 32,
    file: 'tracks/track-9.mp3',
  },
  {
    id: 'track-10',
    title: 'Aaja Sanam (Moonlit Tabla Beat)',
    artist: 'Moonlit Cinema Chill',
    durationSec: 39,
    file: 'tracks/track-10.mp3',
  },
  {
    id: 'track-11',
    title: 'Chandni Chowk Rain (Deep Beats)',
    artist: 'Yamuna Fog • Chillhop',
    durationSec: 33,
    file: 'tracks/track-11.mp3',
  },
  {
    id: 'track-12',
    title: 'Chura Liya Hai (Acoustic Drum Cut)',
    artist: 'Retro Bollywood Acoustic Lo-Fi',
    durationSec: 35,
    file: 'tracks/track-12.mp3',
  },
  {
    id: 'track-13',
    title: 'Gulabi Aankhen (Tapri Groove)',
    artist: 'Juhu Midnight Beats',
    durationSec: 30,
    file: 'tracks/track-13.mp3',
  },
  {
    id: 'track-14',
    title: 'Monsoon Chai & Rimshots',
    artist: 'Bandra Marine Drive Lo-Fi',
    durationSec: 36,
    file: 'tracks/track-14.mp3',
  },
  {
    id: 'track-15',
    title: 'Pal Pal Dil Ke Paas (808 Dust)',
    artist: 'Classic Tape • Late Night',
    durationSec: 38,
    file: 'tracks/track-15.mp3',
  },
  {
    id: 'track-16',
    title: '6 AM Sunrise Highway Static',
    artist: 'NH-48 Dawn Session',
    durationSec: 34,
    file: 'tracks/track-16.mp3',
  },
];
