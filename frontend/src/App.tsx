import React, { useEffect, useState } from 'react';
import { ChatOverlay } from './components/ChatOverlay';
import { JoinSeatModal } from './components/JoinSeatModal';
import { LandingOverlay } from './components/LandingOverlay';
import { RadioPlayer } from './components/RadioPlayer';
import { TapriScene } from './components/TapriScene';
import { TopHud } from './components/TopHud';
import { useLiveWeather } from './hooks/useLiveWeather';
import { useSyncedRadio } from './hooks/useSyncedRadio';
import { useTapriLobby } from './hooks/useTapriLobby';

export const App: React.FC = () => {
  const {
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
    openStallAvailable,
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
  } = useTapriLobby();

  const weather = useLiveWeather();
  const [menuOpenSignal, setMenuOpenSignal] = useState<number>(0);

  const radio = useSyncedRadio({
    radioState,
    serverClockOffsetMs,
    isConnected: connectionStatus === 'connected',
    onNextTrack: () => syncRadio('next'),
    onSelectTrack: (trackIndex) => syncRadio('select', { trackIndex }),
  });

  const { resyncToServer } = radio;

  useEffect(() => {
    if (visibilityWakeCount > 0) {
      resyncToServer();
    }
  }, [visibilityWakeCount, resyncToServer]);

  useEffect(() => {
    if (!toastError) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingSeatId === null) {
        dismissToast();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [dismissToast, pendingSeatId, toastError]);

  return (
    <main
      data-tapri-mode={mode}
      data-stall-id={stallId}
      data-private={isPrivate ? 'true' : 'false'}
      className="h-[100dvh] w-screen overflow-hidden relative flex flex-col md:block bg-[#0B1622]"
    >
      <TapriScene
        seats={seats}
        myClientId={myClientId}
        mode={mode}
        isBhaiyaTyping={isBhaiyaTyping}
        isPouring={isPouring}
        isClinking={isClinking}
        dogReaction={dogReaction}
        weatherKind={weather.conditionKind}
        onSeatClick={handleSeatClick}
        onPetDog={petDog}
        onOpenMenu={() => setMenuOpenSignal((s) => s + 1)}
      />

      {!hasEnteredLobby ? (
        <LandingOverlay
          initialInviteCode={initialInviteCode}
          invitePreview={invitePreview}
          lobbyOverview={lobbyOverview}
          lobbyActionLoading={lobbyActionLoading}
          lobbyFatalError={lobbyFatalError}
          authSession={authSession}
          authLoading={authLoading}
          authError={authError}
          requireLogin={requireVerifiedLogin}
          weatherLabel={weather.label}
          isGpsActive={weather.isGpsActive}
          onRefreshWeather={weather.refreshWeather}
          onLogin={loginWithHandle}
          onLogout={logout}
          onClearAuthError={clearAuthError}
          onEnterPublic={enterPublicLobby}
          onHostPrivate={hostPrivateLobby}
          onJoinCode={joinPrivateLobby}
          onUnlockAudioOnEnter={radio.startFromGesture}
        />
      ) : (
        <>
          <div
            className="chat-feather-bg hidden md:block absolute top-0 bottom-0 right-0 w-[360px] z-10 pointer-events-none"
            aria-hidden="true"
          />

          <TopHud
            onlineCount={onlineCount}
            seatedHumanCount={seatedHumanCount}
            mode={mode}
            stallLabel={stallLabel}
            isPrivate={isPrivate}
            inviteCode={inviteCode}
            stallName={stallName}
            authNickname={authSession?.nickname}
            isVerifiedAuth={authSession?.role === 'verified'}
            onLogout={logout}
            openStallAvailable={openStallAvailable}
            onRequestStallTransfer={requestStallTransfer}
            onCopyInvite={copyInviteLink}
            onOpenLobbyHome={returnToLobbyHome}
            connectionStatus={connectionStatus}
            weatherLabel={weather.label}
            isGpsActive={weather.isGpsActive}
            onRefreshWeather={weather.refreshWeather}
          />

          <RadioPlayer
            audioState={radio.audioState}
            isPlaying={radio.isPlaying}
            needsUserGesture={radio.needsUserGesture}
            currentTrack={radio.currentTrack}
            tracks={radio.tracks}
            currentTrackIndex={radio.currentTrackIndex}
            elapsedSec={radio.elapsedSec}
            volume={radio.volume}
            isLoop={radio.isLoop}
            kettleMuted={radio.kettleMuted}
            windMuted={radio.windMuted}
            onTogglePlay={radio.togglePlay}
            onNextTrack={radio.nextTrack}
            onSelectTrack={radio.selectTrack}
            onVolumeChange={radio.setVolume}
            onToggleLoop={radio.toggleLoop}
            onToggleKettle={radio.toggleKettle}
            onToggleWind={radio.toggleWind}
          />

          <ChatOverlay
            messages={messages}
            onlineCount={onlineCount}
            myClientId={myClientId}
            mode={mode}
            isBhaiyaTyping={isBhaiyaTyping}
            menuOpenSignal={menuOpenSignal}
            onSendMessage={sendMessage}
            onOrderChai={orderChai}
            onClinkCups={clinkCups}
            onPetDog={() => petDog('pet')}
          />
        </>
      )}

      {toastError && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-40 max-w-sm flex items-center justify-between gap-gutter-md rounded-xl bg-surface-inset/95 border border-primary/80 px-gutter-md py-gutter-sm text-spread-shadow shadow-[0_8px_24px_rgba(0,0,0,0.65)]"
        >
          <span className="font-modern text-[12px] font-medium text-on-surface">
            {toastError}
          </span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="font-modern text-[12px] text-muted-gold hover:text-primary px-1 shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            ✕
          </button>
        </div>
      )}

      {pendingSeatId !== null && (
        <JoinSeatModal
          seatId={pendingSeatId}
          initialNickname={nickname}
          isVerifiedAuth={authSession?.role === 'verified'}
          onConfirm={confirmSitDown}
          onClose={closeJoinModal}
        />
      )}
    </main>
  );
};

export default App;
