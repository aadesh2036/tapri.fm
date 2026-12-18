import React, { useEffect, useState } from 'react';
import type { LobbyMode } from '../../../shared/protocol';
import { ConnectionStatus } from '../services/wsClient';

interface TopHudProps {
  onlineCount: number;
  seatedHumanCount: number;
  mode: LobbyMode;
  stallLabel: string;
  isPrivate?: boolean;
  inviteCode?: string | null;
  stallName?: string | null;
  authNickname?: string;
  isVerifiedAuth?: boolean;
  onLogout?: () => void;
  openStallAvailable: boolean;
  onRequestStallTransfer: () => void;
  onCopyInvite?: () => Promise<boolean>;
  onOpenLobbyHome?: () => void;
  connectionStatus: ConnectionStatus;
  weatherLabel: string;
  isGpsActive: boolean;
  onRefreshWeather: () => void;
}

function getIstTimeLabel(): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
    return `${formatted.toUpperCase()} IST`;
  } catch {
    return '2:14 AM IST';
  }
}

export const TopHud: React.FC<TopHudProps> = ({
  onlineCount,
  seatedHumanCount,
  mode,
  stallLabel,
  isPrivate = false,
  inviteCode = null,
  stallName = null,
  authNickname,
  isVerifiedAuth = false,
  onLogout,
  openStallAvailable,
  onRequestStallTransfer,
  onCopyInvite,
  onOpenLobbyHome,
  connectionStatus,
  weatherLabel,
  isGpsActive,
  onRefreshWeather,
}) => {
  const [istTime, setIstTime] = useState<string>(getIstTimeLabel);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);

  useEffect(() => {
    if (!copiedInvite) return;
    const timer = window.setTimeout(() => setCopiedInvite(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedInvite]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setIstTime(getIstTimeLabel());
    }, 15000);
    return () => window.clearInterval(interval);
  }, []);

  const dotColorClass =
    connectionStatus === 'connected'
      ? 'bg-live'
      : connectionStatus === 'connecting'
        ? 'bg-primary animate-pulse'
        : 'bg-[#E85D4A] animate-pulse';

  const statusLabel =
    connectionStatus === 'reconnecting'
      ? `Reconnecting… • Online: ${onlineCount}`
      : connectionStatus === 'connecting'
        ? `Connecting… • Online: ${onlineCount}`
        : `Online: ${onlineCount}`;

  const resolvedStallLabel =
    mode === 'SOLO_COUNTER'
      ? 'SOLO COUNTER • ALL STALLS FULL'
      : isPrivate && inviteCode
        ? `PRIVATE • ${inviteCode} • ${seatedHumanCount}/4`
        : `${stallLabel.trim() || 'Stall #1'} • ${seatedHumanCount}/4`;

  const handleCopyClick = async () => {
    if (!onCopyInvite) return;
    await onCopyInvite();
    setCopiedInvite(true);
  };

  return (
    <>
      <header className="pointer-events-none relative shrink-0 md:absolute md:top-0 md:left-0 md:right-0 z-20 px-3 sm:px-gutter-lg py-2 sm:py-gutter-md flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 gap-y-1 md:gap-gutter-md">
        {/* Unboxed Modern Brand Mark Directly on Night Sky */}
        <div className="flex items-center gap-gutter-sm shrink-0 pointer-events-auto text-spread-shadow">
          <span className="text-primary shrink-0" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
              strokeLinejoin="miter"
            >
              <path d="M17 8h1a4 4 0 0 1 0 8h-1" />
              <path d="M3 8h14v13H3z" />
              <line x1="6" x2="6" y1="2" y2="5" />
              <line x1="10" x2="10" y1="2" y2="5" />
              <line x1="14" x2="14" y1="2" y2="5" />
            </svg>
          </span>
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <h1 className="font-modern font-semibold text-[14px] leading-tight text-on-surface tracking-tight whitespace-nowrap">
              TAPRI.FM
            </h1>
            <span
              className="hidden sm:inline text-muted-gold/70 font-modern text-[12px]"
              aria-hidden="true"
            >
              •
            </span>
            <span className="hidden sm:inline font-modern text-[12px] text-primary/90 font-medium whitespace-nowrap">
              {isPrivate && stallName ? stallName : 'Kadak Adda'}
            </span>
          </div>
        </div>

        {/* Unboxed Compact Status Items Directly on Night Sky (responsive across mobile & desktop) */}
        <div className="flex items-center gap-2 sm:gap-3 justify-end min-w-0 flex-wrap md:flex-nowrap pointer-events-auto text-spread-shadow">
          <span
            role="status"
            className="font-modern hidden xl:inline-flex items-center text-primary text-[11px] font-medium tracking-wide whitespace-nowrap"
          >
            WINTER HACKS 2026
          </span>

          <span
            role="status"
            className="font-modern hidden sm:inline-flex items-center text-on-surface text-[11px] font-medium tabular-nums whitespace-nowrap"
          >
            {istTime}
          </span>

          <button
            type="button"
            onClick={onRefreshWeather}
            title={
              isGpsActive
                ? `${weatherLabel} — Live GPS weather (click to refresh)`
                : `${weatherLabel} — Click to allow GPS for live local weather`
            }
            className="font-modern inline-flex items-center gap-1 text-muted-gold hover:text-primary text-[11px] font-medium whitespace-nowrap min-w-0 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright px-1 py-0.5"
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className={`shrink-0 ${isGpsActive ? 'text-live' : 'text-muted-gold/70'}`}
              aria-hidden="true"
            >
              <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
              <circle cx="12" cy="11" r="2" />
            </svg>
            <span className="max-w-[110px] sm:max-w-[175px] truncate">{weatherLabel}</span>
          </button>

          <span
            role="status"
            data-testid="hud-stall-label"
            className={`font-modern inline-flex items-center text-[11px] font-medium tabular-nums whitespace-nowrap ${
              mode === 'SOLO_COUNTER' || isPrivate ? 'text-primary' : 'text-muted-gold'
            }`}
          >
            {resolvedStallLabel}
          </span>

          {isPrivate && inviteCode && onCopyInvite && (
            <button
              type="button"
              data-testid="copy-invite-btn"
              onClick={() => void handleCopyClick()}
              className="font-modern inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 border border-outline-bright/70 bg-primary/15 text-primary hover:bg-primary hover:text-on-primary text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              <span>{copiedInvite ? 'Copied ✓' : 'Copy Invite'}</span>
            </button>
          )}

          {mode === 'SOLO_COUNTER' && (
            <button
              type="button"
              onClick={onRequestStallTransfer}
              className={`font-modern inline-flex items-center gap-1.5 rounded-lg px-2.5 py-0.5 border text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
                openStallAvailable
                  ? 'border-primary bg-primary/20 text-primary hover:bg-primary hover:text-on-primary'
                  : 'border-outline/45 text-muted-gold hover:border-primary/70 hover:text-primary'
              }`}
            >
              {openStallAvailable && (
                <span
                  className="inline-block w-1.5 h-1.5 bg-primary animate-pulse shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>Check for Open Stall</span>
            </button>
          )}

          {onOpenLobbyHome && (
            <button
              type="button"
              data-testid="switch-lobby-btn"
              onClick={onOpenLobbyHome}
              title="Switch lobby or host a personal invite link"
              className="font-modern inline-flex items-center rounded-lg px-2.5 py-0.5 border border-outline/35 text-muted-gold hover:border-outline-bright hover:text-primary text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              {isPrivate ? 'Lobby' : 'Private'}
            </button>
          )}

          {isVerifiedAuth && authNickname && (
            <div
              data-testid="hud-auth-user"
              className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-modern text-primary whitespace-nowrap"
            >
              <span>@{authNickname}</span>
              {onLogout && (
                <button
                  type="button"
                  data-testid="hud-logout-btn"
                  onClick={onLogout}
                  className="text-muted-gold hover:text-primary underline underline-offset-2 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
                >
                  Out
                </button>
              )}
            </div>
          )}

          <span
            role="status"
            className="font-modern inline-flex items-center gap-1.5 text-on-surface text-[11px] font-medium tabular-nums whitespace-nowrap"
          >
            <span
              className={`inline-block w-1.5 h-1.5 shrink-0 ${dotColorClass}`}
              aria-hidden="true"
            />
            <span>{statusLabel}</span>
          </span>
        </div>
      </header>

      {mode === 'PACKED' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tapri-packed-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080d16]/88 backdrop-blur-[2px] p-6 pointer-events-auto"
        >
          <div className="w-full max-w-md rounded-xl border border-outline/50 bg-surface-inset/95 px-6 py-6 text-center shadow-[0_16px_48px_rgba(0,0,0,0.8)]">
            <div className="inline-flex items-center justify-center text-primary mb-3" aria-hidden="true">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="square"
                strokeLinejoin="miter"
              >
                <path d="M17 8h1a4 4 0 0 1 0 8h-1" />
                <path d="M3 8h14v13H3z" />
                <line x1="6" x2="6" y1="2" y2="5" />
                <line x1="10" x2="10" y1="2" y2="5" />
                <line x1="14" x2="14" y1="2" y2="5" />
              </svg>
            </div>
            <h2
              id="tapri-packed-title"
              className="font-modern font-semibold text-headline-lg text-on-surface tracking-tight"
            >
              Tapri is packed tonight — try again in a minute
            </h2>
            <p className="font-modern text-body-sm text-muted-gold mt-2 leading-relaxed">
              Every stool and solo counter at Kadak Adda is full right now. Keep this tab open and we’ll seat you as soon as a spot opens.
            </p>
            <div className="mt-4 pt-3 border-t border-outline/25 flex items-center justify-center gap-2 font-modern text-[11px] text-primary tabular-nums">
              <span className={`inline-block w-1.5 h-1.5 ${dotColorClass}`} aria-hidden="true" />
              <span>{statusLabel}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
