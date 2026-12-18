import React, { useEffect, useState } from 'react';
import type { CustomLobbySummary, LobbyOverviewPayload } from '../../../shared/protocol';
import type { AuthSession } from '../services/authClient';

interface LandingOverlayProps {
  initialInviteCode: string | null;
  invitePreview: CustomLobbySummary | null;
  lobbyOverview: LobbyOverviewPayload | null;
  lobbyActionLoading: boolean;
  lobbyFatalError: string | null;
  authSession: AuthSession | null;
  authLoading: boolean;
  authError: string | null;
  requireLogin: boolean;
  weatherLabel: string;
  isGpsActive: boolean;
  onRefreshWeather: () => void;
  onLogin: (handle: string, passcode: string) => Promise<AuthSession | null>;
  onLogout: () => void;
  onClearAuthError: () => void;
  onEnterPublic: () => void;
  onHostPrivate: (customName?: string) => Promise<CustomLobbySummary | null>;
  onJoinCode: (rawCodeOrUrl: string) => boolean;
  onUnlockAudioOnEnter: () => void;
}

const ROTATING_LINES = [
  'Adrak simmering on low flame • Pull up a wooden stool.',
  '108.3 FM spinning lo-fi highway tapes in the winter fog.',
  'Host a private 4-stool table and send friends your link.',
] as const;

const FLOATING_EMBERS = [
  { left: '12%', bottom: '18%', size: 'w-1 h-1', cls: 'anim-ember-a bg-primary' },
  { left: '22%', bottom: '12%', size: 'w-1.5 h-1.5', cls: 'anim-ember-b bg-primary-highlight' },
  { left: '34%', bottom: '20%', size: 'w-1 h-1', cls: 'anim-ember-c bg-primary' },
  { left: '48%', bottom: '14%', size: 'w-1 h-1', cls: 'anim-ember-a bg-[#F4E4C1]' },
  { left: '63%', bottom: '16%', size: 'w-1.5 h-1.5', cls: 'anim-ember-b bg-primary' },
  { left: '76%', bottom: '22%', size: 'w-1 h-1', cls: 'anim-ember-c bg-primary-highlight' },
  { left: '88%', bottom: '15%', size: 'w-1 h-1', cls: 'anim-ember-a bg-primary' },
] as const;

export const LandingOverlay: React.FC<LandingOverlayProps> = ({
  initialInviteCode,
  invitePreview,
  lobbyOverview,
  lobbyActionLoading,
  lobbyFatalError,
  authSession,
  authLoading,
  authError,
  requireLogin,
  weatherLabel,
  isGpsActive,
  onRefreshWeather,
  onLogin,
  onLogout,
  onClearAuthError,
  onEnterPublic,
  onHostPrivate,
  onJoinCode,
  onUnlockAudioOnEnter,
}) => {
  const [lineIndex, setLineIndex] = useState<number>(0);
  const [typedLength, setTypedLength] = useState<number>(0);
  const [handleInput, setHandleInput] = useState<string>(authSession?.nickname ?? '');
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [privateNameInput, setPrivateNameInput] = useState<string>('');
  const [inviteCodeInput, setInviteCodeInput] = useState<string>(initialInviteCode ?? '');
  const [localError, setLocalError] = useState<string | null>(null);

  const currentLine = ROTATING_LINES[lineIndex];

  useEffect(() => {
    setTypedLength(0);
    const charTimer = window.setInterval(() => {
      setTypedLength((prev) => {
        if (prev >= currentLine.length) {
          window.clearInterval(charTimer);
          return prev;
        }
        return prev + 1;
      });
    }, 28);

    const rotateTimer = window.setTimeout(() => {
      setLineIndex((prev) => (prev + 1) % ROTATING_LINES.length);
    }, 4600);

    return () => {
      window.clearInterval(charTimer);
      window.clearTimeout(rotateTimer);
    };
  }, [currentLine, lineIndex]);

  const handlePublicClick = () => {
    setLocalError(null);
    onUnlockAudioOnEnter();
    onEnterPublic();
  };

  const handleAcceptInviteClick = () => {
    if (!initialInviteCode) return;
    setLocalError(null);
    onUnlockAudioOnEnter();
    onJoinCode(initialInviteCode);
  };

  const handleHostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onUnlockAudioOnEnter();
    await onHostPrivate(privateNameInput);
  };

  const handleJoinCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onJoinCode(inviteCodeInput);
    if (!ok) {
      setLocalError('Enter a valid 3–20 character code (e.g. CHAI-4821) or full invite URL.');
      return;
    }
    setLocalError(null);
    onUnlockAudioOnEnter();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearAuthError();
    onUnlockAudioOnEnter();
    const res = await onLogin(handleInput, passcodeInput);
    if (res) {
      setPasscodeInput('');
    }
  };

  const activeError = localError || authError || lobbyFatalError;
  const isVerifiedUser = authSession?.role === 'verified';

  return (
    <section
      aria-label="TAPRI.FM Welcome & Lobby Selector"
      data-testid="landing-overlay"
      className="fixed inset-0 z-30 flex flex-col justify-between bg-black/72 backdrop-blur-[16px] px-gutter-lg py-gutter-md overflow-y-auto"
    >
      {/* Radial Black Vignette Tint for Maximum Typography Contrast */}
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.62)_0%,rgba(0,0,0,0.28)_62%,rgba(0,0,0,0.72)_100%)]"
        aria-hidden="true"
      />
      {/* Floating Animated Stove Embers across Heavily Blurred Night Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {FLOATING_EMBERS.map((ember, idx) => (
          <span
            key={idx}
            style={{ left: ember.left, bottom: ember.bottom }}
            className={`absolute ${ember.size} ${ember.cls} opacity-0`}
          />
        ))}
      </div>

      {/* Top Live Telemetry Strip (Unboxed) */}
      <div className="relative z-10 flex items-center justify-between gap-gutter-md text-spread-shadow-lg">
        <div className="flex items-center gap-gutter-sm">
          <span className="inline-block w-2 h-2 bg-live animate-pulse shrink-0" aria-hidden="true" />
          <span className="font-modern text-[12px] font-medium text-on-surface tabular-nums">
            {lobbyOverview
              ? `${lobbyOverview.totalOnline} online • ${lobbyOverview.activeStalls} open stall${lobbyOverview.activeStalls === 1 ? '' : 's'}`
              : 'NH-48 Highway Tapri • Live Night Session'}
          </span>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onRefreshWeather}
            className="font-modern inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-gold hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright py-0.5"
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className={isGpsActive ? 'text-live' : 'text-muted-gold/80'}
              aria-hidden="true"
            >
              <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
              <circle cx="12" cy="11" r="2" />
            </svg>
            <span>{weatherLabel}</span>
          </button>
          <span className="font-modern hidden sm:inline text-[11px] text-primary font-medium">
            WINTER HACKS 2026
          </span>
        </div>
      </div>

      {/* Main Centered Hero Container with Subtle Bordered Outline & Slight Rounded Corners */}
      <div className="relative z-10 w-full max-w-[740px] mx-auto my-auto flex flex-col gap-4 sm:gap-5 anim-hero-in border border-outline/40 rounded-xl bg-[#0D131D]/55 backdrop-blur-md px-5 py-5 sm:px-8 sm:py-7 shadow-[0_18px_48px_rgba(0,0,0,0.62)] text-spread-shadow-lg">
        {/* Animated Brand Mark + Unboxed Steaming Pixel Kulhad */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-gutter-md">
          <div className="shrink-0 flex items-center justify-center">
            <svg
              viewBox="0 0 24 24"
              shapeRendering="crispEdges"
              className="w-14 h-14 drop-shadow-[0_6px_22px_rgba(0,0,0,0.95)]"
              aria-hidden="true"
            >
              {/* Animated Rising Pixel Steam */}
              <g className="anim-steam" fill="#F4E4C1">
                <rect x="8" y="3" width="1" height="2" />
                <rect x="11" y="2" width="1" height="3" />
                <rect x="14" y="4" width="1" height="2" />
              </g>
              {/* Pixel Kulhad / Glass Cup */}
              <rect x="6" y="8" width="10" height="11" fill="#A67542" />
              <rect x="7" y="9" width="8" height="9" fill="#C4A47C" />
              <rect x="7" y="10" width="8" height="4" fill="#E89B3C" />
              <rect x="8" y="10" width="5" height="1" fill="#FFB868" />
              {/* Handle */}
              <rect x="16" y="10" width="3" height="2" fill="#A67542" />
              <rect x="18" y="12" width="1" height="3" fill="#A67542" />
              <rect x="16" y="15" width="3" height="2" fill="#A67542" />
              {/* Base */}
              <rect x="7" y="19" width="8" height="1" fill="#362419" />
            </svg>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="anim-sign-pulse font-modern text-[11px] font-semibold tracking-[0.18em] uppercase text-primary">
                KADAK ADDA • 108.3 FM • 2:00 AM
              </span>
            </div>
            <h1 className="font-modern font-bold text-[34px] sm:text-[42px] leading-none text-on-surface tracking-tight">
              TAPRI.FM
            </h1>
            <p className="mt-2 font-body text-[13px] sm:text-[14px] text-[#F4DFBE] min-h-[22px]">
              <span>{currentLine.slice(0, typedLength)}</span>
              <span className="anim-cursor-blink inline-block text-primary font-bold ml-0.5">
                _
              </span>
            </p>
          </div>
        </div>

        {/* Unboxed Simple Handle + Passcode Tapri Pass Bar */}
        {isVerifiedUser && authSession ? (
          <div
            data-testid="auth-signed-in-bar"
            className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline/30 pb-2.5"
          >
            <div className="flex items-center gap-2 font-modern text-[12.5px]">
              <span className="inline-block w-2 h-2 bg-live shrink-0" aria-hidden="true" />
              <span className="text-on-surface font-semibold">
                Signed in as <span className="text-primary">@{authSession.nickname}</span>
              </span>
              {typeof authSession.loginCount === 'number' && (
                <span className="text-muted-gold text-[11px]">
                  • Visit #{authSession.loginCount}
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="logout-btn"
              onClick={onLogout}
              className="font-modern text-[11.5px] font-medium text-muted-gold hover:text-primary underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              Switch Account
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleLoginSubmit}
            data-testid="login-form"
            className="border-b border-outline/30 pb-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-modern text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                {requireLogin
                  ? 'Tapri Pass • Sign In Required'
                  : 'Tapri Pass • Sign In / Claim Handle'}
              </span>
              <span className="font-modern text-[10.5px] text-muted-gold/85 hidden sm:inline">
                Tracks active patron handle across visits (new handles auto-register)
              </span>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input
                type="text"
                data-testid="login-handle-input"
                aria-label="Patron handle"
                value={handleInput}
                onChange={(e) => {
                  setHandleInput(e.target.value);
                  if (authError) onClearAuthError();
                }}
                maxLength={18}
                placeholder="Handle (e.g. Aarav)"
                className="sm:w-44 bg-transparent border-b border-outline/75 focus:border-primary py-1 font-modern text-[12.5px] text-on-surface placeholder:text-[#D5BC94]/70 focus:outline-none"
              />
              <input
                type="password"
                data-testid="login-passcode-input"
                aria-label="Passcode"
                value={passcodeInput}
                onChange={(e) => {
                  setPasscodeInput(e.target.value);
                  if (authError) onClearAuthError();
                }}
                maxLength={48}
                placeholder="Passcode (4+ chars)"
                className="sm:w-44 bg-transparent border-b border-outline/75 focus:border-primary py-1 font-modern text-[12.5px] text-on-surface placeholder:text-[#D5BC94]/70 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="login-submit-btn"
                disabled={authLoading}
                className="shrink-0 font-modern text-[13px] font-semibold text-primary hover:text-primary-highlight underline decoration-primary decoration-2 underline-offset-4 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright py-1 text-left"
              >
                {authLoading ? 'Signing In…' : 'Sign In / Register →'}
              </button>
            </div>
          </form>
        )}

        {/* Highlighted Friend Invite Prompt (Unboxed, Direct Text + CTA) when ?stall=CODE URL opened */}
        {initialInviteCode && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md py-1">
            <div>
              <p className="font-modern text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                Personal Invite Link Detected
              </p>
              <h2 className="font-modern text-[17px] font-semibold text-on-surface mt-0.5">
                {invitePreview
                  ? `${invitePreview.stallName} [${invitePreview.inviteCode}]`
                  : `Private Tapri [${initialInviteCode}]`}
              </h2>
              <p className="font-modern text-[12px] text-[#DFC49C] mt-0.5">
                {invitePreview
                  ? invitePreview.isFull
                    ? '4/4 friends are already seated right now.'
                    : `${invitePreview.seatedHumanCount}/4 stools taken — step right up to the counter.`
                  : 'Your friend saved a wooden stool by the kettle.'}
              </p>
            </div>
            <button
              type="button"
              data-testid="accept-invite-btn"
              onClick={handleAcceptInviteClick}
              className="shrink-0 font-modern text-[14px] font-semibold text-primary hover:text-primary-highlight underline decoration-primary decoration-2 underline-offset-8 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright whitespace-nowrap self-start sm:self-center py-1"
            >
              Accept Invite & Enter →
            </button>
          </div>
        )}

        {/* Two Side-by-Side Open Columns (Zero Card Boxes, Pure Text & Text Shadow) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 sm:gap-10">
          {/* Left Column: Public Adda */}
          <div className="flex flex-col justify-between gap-gutter-md">
            <div>
              <span className="font-modern text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
                Public Roadside Stall
              </span>
              <h2 className="font-modern text-[18px] font-semibold text-on-surface mt-1">
                Join Public Adda
              </h2>
              <p className="font-modern text-[12.5px] text-[#EED5B0] mt-1.5 leading-relaxed">
                Drop onto an open 4-stool bench with fellow midnight builders, AI Bhaiya & Sheru. Full rooms overflow to Solo Counter.
              </p>
            </div>

            <div className="flex flex-col items-start gap-2.5">
              <div className="flex items-center gap-4 text-[11px] font-modern text-muted-gold">
                <span>Active stalls: {lobbyOverview?.activeStalls ?? 1}</span>
                <span>•</span>
                <span className="tabular-nums">
                  {lobbyOverview ? `${lobbyOverview.seatedUsers} seated now` : '4 stools / table'}
                </span>
              </div>
              <button
                type="button"
                data-testid="enter-public-btn"
                onClick={handlePublicClick}
                className="font-modern text-[14px] font-semibold text-primary hover:text-primary-highlight underline decoration-primary decoration-2 underline-offset-8 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright py-1 text-left"
              >
                Pull Up a Stool — Public Adda →
              </button>
            </div>
          </div>

          {/* Right Column: Host Personal Invite Lobby */}
          <form
            onSubmit={handleHostSubmit}
            className="flex flex-col justify-between gap-gutter-md"
          >
            <div>
              <span className="font-modern text-[10px] font-semibold uppercase tracking-[0.16em] text-live">
                Private Crew Table
              </span>
              <h2 className="font-modern text-[18px] font-semibold text-on-surface mt-1">
                Host Personal Lobby
              </h2>
              <p className="font-modern text-[12.5px] text-[#EED5B0] mt-1.5 leading-relaxed">
                Spin up an invite-only 4-person tapri with your own shareable link. Strangers won’t be matched into it.
              </p>
            </div>

            <div className="flex flex-col items-start gap-2.5 w-full">
              <input
                type="text"
                aria-label="Private stall name"
                value={privateNameInput}
                onChange={(e) => setPrivateNameInput(e.target.value)}
                maxLength={24}
                placeholder="Stall name (optional, e.g. 2AM Squad)"
                className="w-full bg-transparent border-b border-outline/75 focus:border-primary py-1.5 font-modern text-[12.5px] text-on-surface placeholder:text-[#D5BC94]/75 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="host-private-btn"
                disabled={lobbyActionLoading}
                className="font-modern text-[14px] font-semibold text-live hover:text-[#7CF0A6] underline decoration-live/80 decoration-2 underline-offset-8 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright py-1 text-left"
              >
                {lobbyActionLoading
                  ? 'Brewing Private Table…'
                  : 'Create & Copy Invite Link →'}
              </button>
            </div>
          </form>
        </div>

        {/* Unboxed Bottom Join-by-Invite Inline Row */}
        <form
          onSubmit={handleJoinCodeSubmit}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-sm pt-1"
        >
          <label
            htmlFor="tapri-invite-code-input"
            className="font-modern text-[12px] font-medium text-[#EED5B0] whitespace-nowrap shrink-0"
          >
            Join Friend’s Link or Code:
          </label>
          <input
            id="tapri-invite-code-input"
            aria-label="Friend invite link or code"
            type="text"
            value={inviteCodeInput}
            onChange={(e) => {
              setInviteCodeInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder="Paste ?stall=CHAI-4821 link or enter code"
            className="flex-1 min-w-0 bg-transparent border-b border-outline/70 focus:border-primary py-1 font-modern text-[12.5px] text-on-surface placeholder:text-[#D5BC94]/70 focus:outline-none"
          />
          <button
            type="submit"
            data-testid="join-code-btn"
            className="shrink-0 font-modern text-[13px] font-semibold text-on-surface hover:text-primary underline decoration-outline-bright/70 underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright py-1 text-left sm:text-right"
          >
            Join Code →
          </button>
        </form>

        {activeError && (
          <div role="alert" className="font-modern text-[12px] font-medium text-[#FF998A]">
            {activeError}
          </div>
        )}
      </div>

      {/* Bottom Minimal Hint */}
      <div className="relative z-10 text-center text-spread-shadow-lg">
        <p className="font-modern text-[11px] text-[#C4A47C]/85">
          Entering tunes into 108.3 FM Lo-Fi & roadside kettle warmth • Press Esc anytime inside modals
        </p>
      </div>
    </section>
  );
};
