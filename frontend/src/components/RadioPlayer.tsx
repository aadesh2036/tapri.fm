import React, { useEffect, useRef, useState } from 'react';
import { Track } from '../../../shared/protocol';
import type { RadioAudioState } from '../hooks/useSyncedRadio';

interface RadioPlayerProps {
  audioState: RadioAudioState;
  isPlaying: boolean;
  needsUserGesture: boolean;
  currentTrack: Track;
  tracks: Track[];
  currentTrackIndex: number;
  elapsedSec: number;
  volume: number;
  isLoop: boolean;
  kettleMuted: boolean;
  windMuted: boolean;
  onTogglePlay: () => void;
  onNextTrack: () => void;
  onSelectTrack: (index: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleLoop: () => void;
  onToggleKettle: () => void;
  onToggleWind: () => void;
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const RadioPlayer: React.FC<RadioPlayerProps> = ({
  audioState,
  isPlaying,
  needsUserGesture,
  currentTrack,
  tracks,
  currentTrackIndex,
  elapsedSec,
  volume,
  isLoop,
  kettleMuted,
  windMuted,
  onTogglePlay,
  onNextTrack,
  onSelectTrack,
  onVolumeChange,
  onToggleLoop,
  onToggleKettle,
  onToggleWind,
}) => {
  const eqActive = isPlaying && volume > 0;
  const [playlistOpen, setPlaylistOpen] = useState<boolean>(false);
  const playlistRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!playlistOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (playlistRef.current && !playlistRef.current.contains(e.target as Node)) {
        setPlaylistOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPlaylistOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [playlistOpen]);

  return (
    <section
      aria-label="108.3 FM Radio Player"
      className="relative shrink-0 px-3 pb-1 md:px-0 md:pb-0 md:absolute md:top-12 md:left-5 md:max-w-[calc(100vw-340px)] z-20 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 sm:gap-gutter-md text-spread-shadow"
    >
      {/* Sharp Compact Play / Pause & Next Controls (0px radius) */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause 108.3 FM' : 'Play 108.3 FM'}
          className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-xl bg-primary text-on-primary hover:bg-primary-highlight transition-colors active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
        >
          {isPlaying ? (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="6 4 20 12 6 20 6 4" />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={onNextTrack}
          aria-label="Next track"
          title="Next Track"
          className="shrink-0 inline-flex items-center justify-center w-6 h-8 text-muted-gold hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="4 5 14 12 4 19 4 5" />
            <rect x="16" y="5" width="3" height="14" />
          </svg>
        </button>
      </div>

      {/* Station, Audio State, Synced Time & Playlist Trigger */}
      <div
        ref={playlistRef}
        className="relative flex flex-col gap-0 min-w-0 max-w-[calc(100vw-96px)] sm:max-w-[265px] mr-1"
      >
        <div className="flex items-center gap-1.5">
          <span className="font-modern font-medium text-[11px] text-primary uppercase tracking-wider whitespace-nowrap">
            108.3 FM
          </span>
          {audioState === 'FALLBACK_SYNTH' && (
            <span
              title="Web Audio lo-fi synthesizer active"
              className="font-body text-[9px] font-semibold uppercase tracking-wider rounded-md px-1.5 border border-primary/60 bg-primary/15 text-primary whitespace-nowrap"
            >
              SYNTH
            </span>
          )}
          {audioState === 'PLAYING' && (
            <span className="font-body text-[9px] font-semibold uppercase tracking-wider text-live whitespace-nowrap">
              LIVE
            </span>
          )}
          {audioState === 'LOADING' && (
            <span className="font-body text-[9px] font-medium uppercase tracking-wider text-primary/90 animate-pulse whitespace-nowrap">
              SYNCING
            </span>
          )}
          {audioState === 'PAUSED' && (
            <span className="font-body text-[9px] font-medium uppercase tracking-wider text-muted-gold/75 whitespace-nowrap">
              PAUSED
            </span>
          )}
          <span className="text-muted-gold text-[10px]" aria-hidden="true">
            •
          </span>
          <span className="font-body font-medium text-[11px] text-muted-gold tabular-nums whitespace-nowrap">
            {formatDuration(elapsedSec)} / {formatDuration(currentTrack.durationSec)}
          </span>
          <button
            type="button"
            data-testid="radio-playlist-btn"
            aria-expanded={playlistOpen}
            aria-label={`Open station playlist (${currentTrackIndex + 1} of ${tracks.length})`}
            onClick={() => setPlaylistOpen((prev) => !prev)}
            className="font-body text-[10px] text-muted-gold hover:text-primary rounded-md border border-outline/40 hover:border-outline-bright px-1.5 leading-tight tabular-nums whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            {currentTrackIndex + 1}/{tracks.length} ▾
          </button>
        </div>
        <span
          className="font-modern font-semibold text-[12px] sm:text-[13px] leading-snug text-on-surface truncate"
          title={`${currentTrack.title} — ${currentTrack.artist}`}
        >
          {currentTrack.title}
        </span>
        {needsUserGesture && !isPlaying && (
          <span className="font-modern text-[10px] font-medium text-primary animate-pulse whitespace-nowrap">
            Click ▶ to tune into 108.3 FM
          </span>
        )}

        {playlistOpen && (
          <div
            role="menu"
            aria-label="108.3 FM Playlist"
            className="absolute top-full left-0 mt-2 w-[min(280px,calc(100vw-24px))] max-h-[260px] overflow-y-auto modern-scroll rounded-xl bg-[#140D0A] border border-outline-bright/75 shadow-[0_14px_38px_rgba(0,0,0,0.92)] p-gutter-sm z-40"
          >
            <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-outline/30">
              <span className="font-modern text-[11px] font-semibold uppercase tracking-wider text-primary">
                108.3 FM Playlist ({tracks.length})
              </span>
              <button
                type="button"
                onClick={() => setPlaylistOpen(false)}
                aria-label="Close playlist"
                className="font-modern text-[11px] text-muted-gold hover:text-primary px-1"
              >
                ✕
              </button>
            </div>
            <div className="flex flex-col divide-y divide-outline/15">
              {tracks.map((track, idx) => {
                const isActive = idx === currentTrackIndex;
                return (
                  <button
                    key={track.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectTrack(idx);
                      setPlaylistOpen(false);
                    }}
                    className={`w-full text-left px-1.5 py-1.5 flex items-center justify-between gap-2 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
                      isActive ? 'bg-surface-container text-primary' : 'hover:bg-surface-container/60 text-on-surface'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-modern text-[12px] font-medium truncate">
                        {isActive ? '▶ ' : `${idx + 1}. `}
                        {track.title}
                      </p>
                      <p className="font-modern text-[10px] text-muted-gold truncate">
                        {track.artist}
                      </p>
                    </div>
                    <span className="font-body text-[10px] text-muted-gold tabular-nums shrink-0">
                      {formatDuration(track.durationSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 12-bar Slim Unrounded Rectangular Equalizer (6 bars on narrow phones) */}
      <div
        className={`flex items-end gap-[3px] h-5 sm:h-6 px-0.5 shrink-0 ${eqActive ? 'eq-playing' : ''}`}
        aria-hidden="true"
      >
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((bar) => (
          <span
            key={bar}
            className={`eq-bar-${bar} w-[2px] h-full origin-bottom transition-transform ${
              bar > 6 ? 'hidden sm:inline-block' : ''
            } ${bar % 2 === 1 ? 'bg-primary' : 'bg-primary-highlight'} ${eqActive ? '' : 'scale-y-[0.2]'}`}
          />
        ))}
      </div>

      {/* Volume + Loop + Ambient Kettle / Winter Wind Toggles */}
      <div className="flex items-center gap-1.5 shrink-0">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="square"
          className="text-muted-gold shrink-0"
          aria-hidden="true"
        >
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        </svg>
        <input
          type="range"
          min={0}
          max={100}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          aria-label="Radio volume"
          className="modern-slider w-12 sm:w-14"
        />

        <button
          type="button"
          onClick={onToggleLoop}
          aria-label="Toggle track loop"
          aria-pressed={isLoop}
          title={isLoop ? 'Looping current track' : 'Loop off (auto-advance)'}
          className={`w-6 h-6 inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
            isLoop ? 'text-primary' : 'text-muted-gold/60 hover:text-primary'
          }`}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
            aria-hidden="true"
          >
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
        </button>

        <span className="w-[1px] h-3.5 bg-muted-gold/25 mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleKettle}
          aria-pressed={!kettleMuted}
          aria-label="Toggle Kettle Boil ambience"
          title={kettleMuted ? 'Unmute Kettle Boil ambience' : 'Mute Kettle Boil ambience'}
          className={`h-6 px-1.5 inline-flex items-center gap-1 font-modern text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
            !kettleMuted ? 'text-primary' : 'text-muted-gold/45 hover:text-muted-gold'
          }`}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
            aria-hidden="true"
          >
            <path d="M6 10h12v9H6z" />
            <path d="M9 10V6h6v4" />
            <path d="M18 12h3v4h-3" />
            <path d="M6 13l-3-2" />
          </svg>
          <span>Kettle</span>
        </button>

        <button
          type="button"
          onClick={onToggleWind}
          aria-pressed={!windMuted}
          aria-label="Toggle Winter Wind ambience"
          title={windMuted ? 'Unmute Winter Wind ambience' : 'Mute Winter Wind ambience'}
          className={`h-6 px-1.5 inline-flex items-center gap-1 font-modern text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
            !windMuted ? 'text-live' : 'text-muted-gold/45 hover:text-muted-gold'
          }`}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
            aria-hidden="true"
          >
            <path d="M3 8h13a2 2 0 1 0-2-2" />
            <path d="M3 12h16a2 2 0 1 1-2 2" />
            <path d="M3 16h10a2 2 0 1 1-2 2" />
          </svg>
          <span>Wind</span>
        </button>
      </div>
    </section>
  );
};
