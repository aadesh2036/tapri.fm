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
    title: 'Lag Ja Gale (Midnight Guitar)',
    artist: 'Retro Bollywood Instrumental',
    durationSec: 370,
    file: 'https://archive.org/download/arrhins/LagJaGale.mp3',
  },
  {
    id: 'track-2',
    title: '2 AM Full Moon Lo-Fi',
    artist: 'Slxt Sync • Chill Beats',
    durationSec: 270,
    file: 'https://archive.org/download/jamendo-612992/03-2274652-Slxt%20Sync-full%20moon.mp3',
  },
  {
    id: 'track-3',
    title: 'Dekha Ek Khwab (Instrumental)',
    artist: 'Retro Bollywood Strings',
    durationSec: 355,
    file: 'https://archive.org/download/arrhins/DekhaEkKhwab.mp3',
  },
  {
    id: 'track-4',
    title: 'Mellow Haze (108.3 FM)',
    artist: 'BFCmusic • Midnight Lo-Fi',
    durationSec: 222,
    file: 'https://archive.org/download/jamendo-502334/01-1985549-BFCmusic-Mellow%20Haze.mp3',
  },
  {
    id: 'track-5',
    title: 'Kya Hua Tera Wada (Guitar)',
    artist: 'Retro Bollywood Classic',
    durationSec: 269,
    file: 'https://archive.org/download/arrhins/KyaHuaTeraWada.mp3',
  },
  {
    id: 'track-6',
    title: 'Gaata Rahe Mera Dil',
    artist: 'Retro Bollywood Evergreen',
    durationSec: 231,
    file: 'https://archive.org/download/arrhins/GAATA_RAHE_MERA_DIL_.mp3',
  },
  {
    id: 'track-7',
    title: 'Winter Fog & Lo-Fi Chill',
    artist: 'Brentin Davis • Chill Tape',
    durationSec: 186,
    file: 'https://archive.org/download/jamendo-630727/01-2310953-Brentin%20Davis-Lofi%20And%20Nature.mp3',
  },
  {
    id: 'track-8',
    title: 'Awaara Hoon (Vintage Accordion)',
    artist: 'Old Delhi Cinema Tape',
    durationSec: 248,
    file: 'https://archive.org/download/arrhins/AwaaraHoon.mp3',
  },
  {
    id: 'track-9',
    title: 'Shuttle (NH-48 Highway Lo-Fi)',
    artist: 'Slxt Sync • Late Night',
    durationSec: 283,
    file: 'https://archive.org/download/jamendo-612992/01-2274653-Slxt%20Sync-Shuttle.mp3',
  },
  {
    id: 'track-10',
    title: 'Aaja Sanam Madhur Chandni',
    artist: 'Moonlit Bollywood Strings',
    durationSec: 278,
    file: 'https://archive.org/download/arrhins/AAJA_SANAM_MADHUR_CHAND.mp3',
  },
  {
    id: 'track-11',
    title: 'Modern Love (2 AM Keys)',
    artist: 'Brentin Davis • Lo-Fi Beats',
    durationSec: 208,
    file: 'https://archive.org/download/jamendo-630741/01-2311046-Brentin%20Davis-Modern%20Love.mp3',
  },
  {
    id: 'track-12',
    title: 'Chura Liya Hai Tumne (Acoustic)',
    artist: 'Retro Bollywood Guitar',
    durationSec: 351,
    file: 'https://archive.org/download/arrhins/Chura_Liya_Hai_Tumne_Jo_Dil_Ko_Instrumental_Hawaiian_Guitar_Accordion%5BBestVideoConverter.net%5D.mp3',
  },
];
