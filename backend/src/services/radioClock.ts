import {
  DEFAULT_TRACKS,
  type RadioSyncState,
  type Track,
} from '../../../shared/protocol.js';

export class RadioClockService {
  private roomEpochMs: number;
  private trackIndex: number;
  private trackStartedAtMs: number;
  private isPlaying: boolean;
  private pausedAtOffsetMs: number;
  private tracks: Track[];

  constructor(initialState?: Partial<RadioSyncState>) {
    const nowMs = Date.now();
    this.tracks =
      initialState?.tracks && initialState.tracks.length > 0
        ? initialState.tracks.map((track) => ({ ...track }))
        : DEFAULT_TRACKS.map((track) => ({ ...track }));

    this.roomEpochMs = initialState?.roomEpochMs ?? nowMs;
    this.trackIndex =
      typeof initialState?.trackIndex === 'number' &&
      initialState.trackIndex >= 0 &&
      initialState.trackIndex < this.tracks.length
        ? initialState.trackIndex
        : 0;
    this.trackStartedAtMs = initialState?.trackStartedAtMs ?? nowMs;
    this.isPlaying = initialState?.isPlaying ?? true;
    this.pausedAtOffsetMs = 0;
  }

  hydrate(state: RadioSyncState): void {
    if (state.tracks.length > 0) {
      this.tracks = state.tracks.map((track) => ({ ...track }));
    }
    this.roomEpochMs = state.roomEpochMs;
    this.trackIndex =
      state.trackIndex >= 0 && state.trackIndex < this.tracks.length
        ? state.trackIndex
        : 0;
    this.trackStartedAtMs = state.trackStartedAtMs;
    this.isPlaying = state.isPlaying;
    this.pausedAtOffsetMs = 0;
  }

  getState(nowMs: number = Date.now()): RadioSyncState {
    this.advanceIfNeeded(nowMs);
    const currentTrack = this.tracks[this.trackIndex];
    return {
      roomEpochMs: this.roomEpochMs,
      trackIndex: this.trackIndex,
      trackId: currentTrack.id,
      trackStartedAtMs: this.trackStartedAtMs,
      isPlaying: this.isPlaying,
      tracks: this.tracks,
    };
  }

  next(nowMs: number = Date.now()): RadioSyncState {
    this.advanceIfNeeded(nowMs);
    this.trackIndex = (this.trackIndex + 1) % this.tracks.length;
    this.trackStartedAtMs = nowMs;
    this.pausedAtOffsetMs = 0;
    return this.getState(nowMs);
  }

  selectTrack(index: number, nowMs: number = Date.now()): RadioSyncState {
    this.advanceIfNeeded(nowMs);
    if (this.tracks.length > 0 && Number.isInteger(index)) {
      this.trackIndex = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;
      this.trackStartedAtMs = nowMs;
      this.pausedAtOffsetMs = 0;
    }
    return this.getState(nowMs);
  }

  togglePlay(explicitIsPlaying?: boolean, nowMs: number = Date.now()): RadioSyncState {
    this.advanceIfNeeded(nowMs);
    const targetPlaying =
      typeof explicitIsPlaying === 'boolean' ? explicitIsPlaying : !this.isPlaying;

    if (this.isPlaying && !targetPlaying) {
      const durationMs = Math.max(1000, this.tracks[this.trackIndex].durationSec * 1000);
      this.pausedAtOffsetMs = Math.max(
        0,
        Math.min(durationMs - 1, nowMs - this.trackStartedAtMs)
      );
      this.isPlaying = false;
    } else if (!this.isPlaying && targetPlaying) {
      this.trackStartedAtMs = nowMs - this.pausedAtOffsetMs;
      this.isPlaying = true;
    }

    return this.getState(nowMs);
  }

  private advanceIfNeeded(nowMs: number): void {
    if (!this.isPlaying || this.tracks.length === 0) {
      return;
    }

    // Walk forward across track boundaries so trackStartedAtMs stays exact for all clients.
    let guard = 0;
    while (guard < 1000) {
      const durationMs = Math.max(1000, this.tracks[this.trackIndex].durationSec * 1000);
      if (nowMs - this.trackStartedAtMs < durationMs) {
        break;
      }
      this.trackStartedAtMs += durationMs;
      this.trackIndex = (this.trackIndex + 1) % this.tracks.length;
      guard += 1;
    }
  }
}
