import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioManifest,
  DEFAULT_TRACKS,
  RadioSyncState,
  Track,
} from '../../../shared/protocol';
import { TapriLofiSynth } from '../services/tapriSynth';

export type RadioAudioState =
  | 'IDLE'
  | 'LOADING'
  | 'PLAYING'
  | 'PAUSED'
  | 'FALLBACK_SYNTH';

export interface UseSyncedRadioOptions {
  radioState?: RadioSyncState;
  serverClockOffsetMs?: number;
  isConnected?: boolean;
  onNextTrack?: () => void;
  onSelectTrack?: (index: number) => void;
}

const DEFAULT_AMBIENT_FILES = {
  kettle: 'ambient/kettle.mp3',
  wind: 'ambient/wind.mp3',
};

const FALLBACK_RADIO_STATE: RadioSyncState = {
  roomEpochMs: Date.now(),
  trackIndex: 0,
  trackId: DEFAULT_TRACKS[0].id,
  trackStartedAtMs: Date.now(),
  isPlaying: true,
  tracks: DEFAULT_TRACKS,
};

export function computeSyncedOffsetSec(
  radioState: RadioSyncState,
  durationSec: number,
  serverClockOffsetMs = 0
): number {
  if (durationSec <= 0) return 0;
  const serverNowMs = Date.now() + serverClockOffsetMs;
  const elapsed = Math.max(0, (serverNowMs - radioState.trackStartedAtMs) / 1000);
  return elapsed % durationSec;
}

function joinMediaUrl(baseUrl: string, relativePath: string): string {
  if (/^https?:\/\//i.test(relativePath) || relativePath.startsWith('/')) {
    return relativePath;
  }
  const cleanBase = baseUrl.replace(/\/$/, '');
  const cleanRel = relativePath.replace(/^\//, '');
  return `${cleanBase}/${cleanRel}`;
}

export function useSyncedRadio(options: UseSyncedRadioOptions = {}) {
  const {
    radioState = FALLBACK_RADIO_STATE,
    serverClockOffsetMs = 0,
    isConnected = false,
    onNextTrack,
    onSelectTrack,
  } = options;

  const mediaBaseUrl = useMemo(() => {
    const envBase = import.meta.env.VITE_MEDIA_BASE_URL;
    return (envBase && envBase.trim()) || '/audio';
  }, []);

  const [manifestTracks, setManifestTracks] = useState<Track[] | null>(null);
  const [manifestAmbient, setManifestAmbient] = useState<{
    kettle: string;
    wind: string;
  }>(DEFAULT_AMBIENT_FILES);

  const [localTrackIndex, setLocalTrackIndex] = useState<number>(
    radioState.trackIndex
  );
  const [localStartedAtMs, setLocalStartedAtMs] = useState<number>(
    radioState.trackStartedAtMs
  );

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);
  const [isTrackLoading, setIsTrackLoading] = useState<boolean>(false);
  const [needsUserGesture, setNeedsUserGesture] = useState<boolean>(true);
  const [volume, setVolumeState] = useState<number>(70);
  const [isLoop, setIsLoop] = useState<boolean>(true);
  const [kettleMuted, setKettleMuted] = useState<boolean>(false);
  const [windMuted, setWindMuted] = useState<boolean>(true);

  const [musicUseSynth, setMusicUseSynth] = useState<boolean>(false);
  const [kettleUseSynth, setKettleUseSynth] = useState<boolean>(false);
  const [windUseSynth, setWindUseSynth] = useState<boolean>(false);

  const mainAudioRef = useRef<HTMLAudioElement | null>(null);
  const kettleAudioRef = useRef<HTMLAudioElement | null>(null);
  const windAudioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<TapriLofiSynth | null>(null);
  const urlAvailabilityCacheRef = useRef<Map<string, boolean>>(new Map());
  const prevElapsedRef = useRef<number>(0);

  // Sync local mirror whenever authoritative server radioState changes
  useEffect(() => {
    setLocalTrackIndex(radioState.trackIndex);
    setLocalStartedAtMs(radioState.trackStartedAtMs);
  }, [radioState.trackIndex, radioState.trackId, radioState.trackStartedAtMs]);

  // Fetch audio manifest.json on mount, falling back gracefully to DEFAULT_TRACKS
  useEffect(() => {
    let cancelled = false;
    const manifestUrl = joinMediaUrl(mediaBaseUrl, 'manifest.json');

    fetch(manifestUrl, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('text/html')) return null;
        return (await res.json()) as Partial<AudioManifest>;
      })
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          setManifestTracks(data.tracks);
        }
        if (data.ambient?.kettle && data.ambient?.wind) {
          setManifestAmbient({
            kettle: data.ambient.kettle,
            wind: data.ambient.wind,
          });
        }
      })
      .catch(() => {
        // Fallback to DEFAULT_TRACKS silently
      });

    return () => {
      cancelled = true;
    };
  }, [mediaBaseUrl]);

  const tracks = useMemo<Track[]>(() => {
    if (manifestTracks && manifestTracks.length > 0) return manifestTracks;
    if (radioState.tracks && radioState.tracks.length > 0) return radioState.tracks;
    return DEFAULT_TRACKS;
  }, [manifestTracks, radioState.tracks]);

  const resolvedTrackIndex = useMemo(() => {
    if (isConnected) {
      const byId = tracks.findIndex((t) => t.id === radioState.trackId);
      if (byId >= 0) return byId;
      return Math.abs(radioState.trackIndex) % tracks.length;
    }
    return Math.abs(localTrackIndex) % tracks.length;
  }, [isConnected, localTrackIndex, radioState.trackId, radioState.trackIndex, tracks]);

  const currentTrack = tracks[resolvedTrackIndex] ?? DEFAULT_TRACKS[0];

  const effectiveSyncState = useMemo<RadioSyncState>(
    () => ({
      ...radioState,
      trackIndex: resolvedTrackIndex,
      trackId: currentTrack.id,
      trackStartedAtMs: isConnected ? radioState.trackStartedAtMs : localStartedAtMs,
    }),
    [
      currentTrack.id,
      isConnected,
      localStartedAtMs,
      radioState,
      resolvedTrackIndex,
    ]
  );

  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.floor(
      computeSyncedOffsetSec(
        effectiveSyncState,
        currentTrack.durationSec,
        serverClockOffsetMs
      )
    )
  );

  const checkUrlPlayable = useCallback(async (url: string): Promise<boolean> => {
    const cached = urlAvailabilityCacheRef.current.get(url);
    if (cached !== undefined) return cached;

    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // Vite SPA fallback serves index.html (text/html) for missing files in public/
      if (!res.ok || ct.includes('text/html') || ct.includes('application/json')) {
        if (res.status === 405) {
          urlAvailabilityCacheRef.current.set(url, true);
          return true;
        }
        urlAvailabilityCacheRef.current.set(url, false);
        return false;
      }
      urlAvailabilityCacheRef.current.set(url, true);
      return true;
    } catch {
      urlAvailabilityCacheRef.current.set(url, false);
      return false;
    }
  }, []);

  // Create HTML5 audio elements & Web Audio fallback synth once
  useEffect(() => {
    const main = new Audio();
    main.preload = 'metadata';
    mainAudioRef.current = main;

    const kettle = new Audio();
    kettle.loop = true;
    kettle.preload = 'none';
    kettleAudioRef.current = kettle;

    const wind = new Audio();
    wind.loop = true;
    wind.preload = 'none';
    windAudioRef.current = wind;

    const synth = new TapriLofiSynth();
    synthRef.current = synth;

    const handleMainError = () => {
      if (main.src) {
        urlAvailabilityCacheRef.current.set(main.src, false);
      }
      setIsTrackLoading(false);
      setMusicUseSynth(true);
    };
    const handleMainWaiting = () => {
      if (isPlayingRef.current && !musicUseSynthRef.current) {
        setIsTrackLoading(true);
      }
    };
    const handleMainPlaying = () => {
      setIsTrackLoading(false);
      setMusicUseSynth(false);
    };
    const handleKettleError = () => {
      if (kettle.src) {
        urlAvailabilityCacheRef.current.set(kettle.src, false);
      }
      setKettleUseSynth(true);
    };
    const handleWindError = () => {
      if (wind.src) {
        urlAvailabilityCacheRef.current.set(wind.src, false);
      }
      setWindUseSynth(true);
    };

    main.addEventListener('error', handleMainError);
    main.addEventListener('waiting', handleMainWaiting);
    main.addEventListener('playing', handleMainPlaying);
    main.addEventListener('canplay', handleMainPlaying);
    kettle.addEventListener('error', handleKettleError);
    wind.addEventListener('error', handleWindError);

    return () => {
      main.removeEventListener('error', handleMainError);
      main.removeEventListener('waiting', handleMainWaiting);
      main.removeEventListener('playing', handleMainPlaying);
      main.removeEventListener('canplay', handleMainPlaying);
      kettle.removeEventListener('error', handleKettleError);
      wind.removeEventListener('error', handleWindError);
      main.pause();
      kettle.pause();
      wind.pause();
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  const nextTrack = useCallback(() => {
    if (isConnected && onNextTrack) {
      onNextTrack();
      return;
    }
    setLocalTrackIndex((prev) => (prev + 1) % tracks.length);
    setLocalStartedAtMs(Date.now() + serverClockOffsetMs);
  }, [isConnected, onNextTrack, serverClockOffsetMs, tracks.length]);

  const selectTrack = useCallback(
    (index: number) => {
      const normalized = ((index % tracks.length) + tracks.length) % tracks.length;
      if (isConnected && onSelectTrack) {
        onSelectTrack(normalized);
        return;
      }
      setLocalTrackIndex(normalized);
      setLocalStartedAtMs(Date.now() + serverClockOffsetMs);
    },
    [isConnected, onSelectTrack, serverClockOffsetMs, tracks.length]
  );

  const isPlayingRef = useRef<boolean>(isPlaying);
  const isLoopRef = useRef<boolean>(isLoop);
  const musicUseSynthRef = useRef<boolean>(musicUseSynth);
  const effectiveSyncStateRef = useRef<RadioSyncState>(effectiveSyncState);
  const serverClockOffsetRef = useRef<number>(serverClockOffsetMs);
  const currentTrackRef = useRef<Track>(currentTrack);
  const volumeRef = useRef<number>(volume);
  const kettleMutedRef = useRef<boolean>(kettleMuted);
  const windMutedRef = useRef<boolean>(windMuted);
  const kettleUseSynthRef = useRef<boolean>(kettleUseSynth);
  const windUseSynthRef = useRef<boolean>(windUseSynth);
  const resolvedTrackIndexRef = useRef<number>(resolvedTrackIndex);

  isPlayingRef.current = isPlaying;
  isLoopRef.current = isLoop;
  musicUseSynthRef.current = musicUseSynth;
  effectiveSyncStateRef.current = effectiveSyncState;
  serverClockOffsetRef.current = serverClockOffsetMs;
  currentTrackRef.current = currentTrack;
  volumeRef.current = volume;
  kettleMutedRef.current = kettleMuted;
  windMutedRef.current = windMuted;
  kettleUseSynthRef.current = kettleUseSynth;
  windUseSynthRef.current = windUseSynth;
  resolvedTrackIndexRef.current = resolvedTrackIndex;

  const resyncToServer = useCallback(() => {
    const track = currentTrackRef.current;
    const syncedOffset = computeSyncedOffsetSec(
      effectiveSyncStateRef.current,
      track.durationSec,
      serverClockOffsetRef.current
    );
    const floored = Math.floor(syncedOffset);
    prevElapsedRef.current = floored;
    setElapsedSec(floored);

    const main = mainAudioRef.current;
    if (main && !musicUseSynthRef.current && main.src) {
      try {
        if (Math.abs(main.currentTime - syncedOffset) > 0.75) {
          main.currentTime = syncedOffset;
        }
      } catch {
        // Ignore seek before metadata ready
      }
      if (isPlayingRef.current && main.paused) {
        main.play().catch((err: unknown) => {
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError') {
            return;
          }
          if (name === 'NotAllowedError') {
            setIsPlaying(false);
            setNeedsUserGesture(true);
          } else {
            setMusicUseSynth(true);
          }
        });
      }
    }

    const synth = synthRef.current;
    if (synth && isPlayingRef.current) {
      synth.unlock().catch(() => {});
      const normalized = Math.max(0, Math.min(1, volumeRef.current / 100));
      synth.update({
        musicActive: isPlayingRef.current && musicUseSynthRef.current,
        kettleActive:
          isPlayingRef.current && !kettleMutedRef.current && kettleUseSynthRef.current,
        windActive:
          isPlayingRef.current && !windMutedRef.current && windUseSynthRef.current,
        volume: normalized,
        trackIndex: resolvedTrackIndexRef.current,
      });
    }
  }, []);

  // Automatically resync when the tab returns from background throttling
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resyncToServer();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [resyncToServer]);

  // Resync whenever server pushes a fresh authoritative radioState or clock offset
  useEffect(() => {
    resyncToServer();
  }, [
    radioState.trackId,
    radioState.trackIndex,
    radioState.trackStartedAtMs,
    serverClockOffsetMs,
    resyncToServer,
  ]);

  // Load current track URL or activate synth fallback only when track changes
  useEffect(() => {
    const main = mainAudioRef.current;
    if (!main || !currentTrack) return;

    let cancelled = false;
    let onMetadataHandler: (() => void) | null = null;

    const trackUrl = joinMediaUrl(mediaBaseUrl, currentTrack.file);
    const syncedOffset = computeSyncedOffsetSec(
      effectiveSyncStateRef.current,
      currentTrack.durationSec,
      serverClockOffsetRef.current
    );
    setElapsedSec(Math.floor(syncedOffset));
    prevElapsedRef.current = Math.floor(syncedOffset);
    setIsTrackLoading(true);

    checkUrlPlayable(trackUrl).then((playable) => {
      if (cancelled) return;
      if (!playable) {
        main.pause();
        main.removeAttribute('src');
        setMusicUseSynth(true);
        setIsTrackLoading(false);
        return;
      }

      setMusicUseSynth(false);
      main.src = trackUrl;
      main.loop = isLoopRef.current;

      onMetadataHandler = () => {
        if (cancelled) return;
        setIsTrackLoading(false);
        try {
          main.currentTime = computeSyncedOffsetSec(
            effectiveSyncStateRef.current,
            currentTrack.durationSec,
            serverClockOffsetRef.current
          );
        } catch {
          // Ignore seek before buffer ready
        }
        if (isPlayingRef.current) {
          main.play().catch((err: unknown) => {
            const name = err instanceof Error ? err.name : '';
            if (name === 'AbortError') {
              return;
            }
            if (name === 'NotAllowedError') {
              setIsPlaying(false);
              setNeedsUserGesture(true);
            } else {
              setMusicUseSynth(true);
            }
          });
        }
      };

      main.addEventListener('loadedmetadata', onMetadataHandler, { once: true });
    });

    return () => {
      cancelled = true;
      if (onMetadataHandler) {
        main.removeEventListener('loadedmetadata', onMetadataHandler);
      }
    };
  }, [checkUrlPlayable, currentTrack, mediaBaseUrl]);

  // Handle HTML5 track ended when not looping
  useEffect(() => {
    const main = mainAudioRef.current;
    if (!main) return;

    const handleEnded = () => {
      if (!isLoop) {
        nextTrack();
      }
    };

    main.addEventListener('ended', handleEnded);
    return () => main.removeEventListener('ended', handleEnded);
  }, [isLoop, nextTrack]);

  // Probe & load ambient MP3s (Kettle & Winter Wind) with automatic Web Audio synth fallback
  useEffect(() => {
    let cancelled = false;
    const kettleUrl = joinMediaUrl(mediaBaseUrl, manifestAmbient.kettle);
    const windUrl = joinMediaUrl(mediaBaseUrl, manifestAmbient.wind);

    checkUrlPlayable(kettleUrl).then((playable) => {
      if (cancelled) return;
      const kettle = kettleAudioRef.current;
      if (!playable || !kettle) {
        setKettleUseSynth(true);
        return;
      }
      setKettleUseSynth(false);
      kettle.src = kettleUrl;
    });

    checkUrlPlayable(windUrl).then((playable) => {
      if (cancelled) return;
      const wind = windAudioRef.current;
      if (!playable || !wind) {
        setWindUseSynth(true);
        return;
      }
      setWindUseSynth(false);
      wind.src = windUrl;
    });

    return () => {
      cancelled = true;
    };
  }, [checkUrlPlayable, manifestAmbient.kettle, manifestAmbient.wind, mediaBaseUrl]);

  // Synchronize volume & play/pause state across HTML5 Audio and Web Audio Synth
  useEffect(() => {
    const normalized = Math.max(0, Math.min(1, volume / 100));
    const main = mainAudioRef.current;
    const kettle = kettleAudioRef.current;
    const wind = windAudioRef.current;
    const synth = synthRef.current;

    if (main) {
      main.volume = normalized;
      main.loop = isLoop;
    }
    if (kettle) kettle.volume = normalized * 0.35;
    if (wind) wind.volume = normalized * 0.32;

    if (isPlaying) {
      if (!musicUseSynth && main && main.src) {
        const offset = computeSyncedOffsetSec(
          effectiveSyncState,
          currentTrack.durationSec,
          serverClockOffsetMs
        );
        try {
          if (Math.abs(main.currentTime - offset) > 2) {
            main.currentTime = offset;
          }
        } catch {
          // Ignore seek errors
        }
        main.play().catch((err: unknown) => {
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError') {
            return;
          }
          if (name === 'NotAllowedError') {
            setIsPlaying(false);
            setNeedsUserGesture(true);
          } else {
            setMusicUseSynth(true);
          }
        });
      } else {
        main?.pause();
      }

      if (!kettleUseSynth && !kettleMuted && kettle && kettle.src) {
        kettle.play().catch(() => {
          setKettleUseSynth(true);
        });
      } else {
        kettle?.pause();
      }

      if (!windUseSynth && !windMuted && wind && wind.src) {
        wind.play().catch(() => {
          setWindUseSynth(true);
        });
      } else {
        wind?.pause();
      }
    } else {
      main?.pause();
      kettle?.pause();
      wind?.pause();
    }

    synth?.update({
      musicActive: isPlaying && musicUseSynth,
      kettleActive: isPlaying && !kettleMuted && kettleUseSynth,
      windActive: isPlaying && !windMuted && windUseSynth,
      volume: normalized,
      trackIndex: resolvedTrackIndex,
    });
  }, [
    currentTrack.durationSec,
    effectiveSyncState,
    isLoop,
    isPlaying,
    kettleMuted,
    kettleUseSynth,
    musicUseSynth,
    resolvedTrackIndex,
    serverClockOffsetMs,
    volume,
    windMuted,
    windUseSynth,
  ]);

  // Continuous authoritative synced clock tick (updates elapsedSec cleanly)
  useEffect(() => {
    const syncClock = () => {
      const next = Math.floor(
        computeSyncedOffsetSec(
          effectiveSyncState,
          currentTrack.durationSec,
          serverClockOffsetMs
        )
      );
      if (
        isPlaying &&
        !isLoop &&
        prevElapsedRef.current >= currentTrack.durationSec - 2 &&
        next < 2
      ) {
        nextTrack();
      }
      prevElapsedRef.current = next;
      setElapsedSec(next);
    };

    syncClock();
    const timer = window.setInterval(syncClock, 500);
    return () => window.clearInterval(timer);
  }, [
    currentTrack.durationSec,
    effectiveSyncState,
    isLoop,
    isPlaying,
    nextTrack,
    serverClockOffsetMs,
  ]);

  const audioState: RadioAudioState = useMemo(() => {
    if (isPlaying) {
      if (isTrackLoading && !musicUseSynth) return 'LOADING';
      if (musicUseSynth) return 'FALLBACK_SYNTH';
      return 'PLAYING';
    }
    if (hasInteracted) {
      return 'PAUSED';
    }
    return 'IDLE';
  }, [hasInteracted, isPlaying, isTrackLoading, musicUseSynth]);

  const startFromGesture = useCallback(() => {
    setNeedsUserGesture(false);
    setHasInteracted(true);
    synthRef.current?.unlock().catch(() => {});
    setIsPlaying((prev) => {
      if (prev) return prev;
      const synced = Math.floor(
        computeSyncedOffsetSec(
          effectiveSyncState,
          currentTrack.durationSec,
          serverClockOffsetMs
        )
      );
      setElapsedSec(synced);
      prevElapsedRef.current = synced;
      return true;
    });
  }, [currentTrack.durationSec, effectiveSyncState, serverClockOffsetMs]);

  const togglePlay = useCallback(() => {
    setNeedsUserGesture(false);
    setHasInteracted(true);
    synthRef.current?.unlock().catch(() => {});

    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        const synced = Math.floor(
          computeSyncedOffsetSec(
            effectiveSyncState,
            currentTrack.durationSec,
            serverClockOffsetMs
          )
        );
        setElapsedSec(synced);
        prevElapsedRef.current = synced;
      }
      return next;
    });
  }, [currentTrack.durationSec, effectiveSyncState, serverClockOffsetMs]);

  const setVolume = useCallback((val: number) => {
    setVolumeState(Math.max(0, Math.min(100, val)));
  }, []);

  const toggleLoop = useCallback(() => {
    setIsLoop((prev) => !prev);
  }, []);

  const toggleKettle = useCallback(() => {
    synthRef.current?.unlock().catch(() => {});
    setKettleMuted((prev) => !prev);
  }, []);

  const toggleWind = useCallback(() => {
    synthRef.current?.unlock().catch(() => {});
    setWindMuted((prev) => !prev);
  }, []);

  return {
    audioState,
    isPlaying,
    needsUserGesture,
    currentTrack,
    tracks,
    currentTrackIndex: resolvedTrackIndex,
    elapsedSec,
    volume,
    isLoop,
    kettleMuted,
    windMuted,
    togglePlay,
    startFromGesture,
    nextTrack,
    selectTrack,
    resyncToServer,
    setVolume,
    toggleLoop,
    toggleKettle,
    toggleWind,
  };
}
