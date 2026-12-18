import React, { useEffect, useState } from 'react';
import { DogInteractionKind, LobbyMode, Seat, SeatId } from '../../../shared/protocol';
import type { WeatherConditionKind } from '../hooks/useLiveWeather';
import type { DogReactionState } from '../hooks/useTapriLobby';
import { PixelBackdrop } from './pixel/PixelBackdrop';
import { PixelBhaiya } from './pixel/PixelBhaiya';
import {
  CharacterSpeechBubble,
  EmptySeatTrigger,
  PixelCharacter,
} from './pixel/PixelCharacters';
import { PixelStall } from './pixel/PixelStall';

export interface TapriSceneProps {
  seats: Seat[];
  myClientId: string;
  mode?: LobbyMode;
  isBhaiyaTyping: boolean;
  isPouring: boolean;
  isClinking: boolean;
  dogReaction: DogReactionState | null;
  weatherKind: WeatherConditionKind;
  onSeatClick: (seat: Seat) => void;
  onPetDog: (kind: DogInteractionKind) => void;
  onOpenMenu: () => void;
}

const STOOL_LAYOUT: Record<
  SeatId,
  { x: number; y: number; width: number; centerX: number }
> = {
  1: { x: 40, y: 150, width: 20, centerX: 50 },
  2: { x: 76, y: 152, width: 20, centerX: 86 },
  3: { x: 112, y: 150, width: 20, centerX: 122 },
  4: { x: 156, y: 152, width: 22, centerX: 167 },
};

const BUBBLE_TTL_MS = 4200;

interface GoldenSparkleProps {
  cx: number;
  cy: number;
  id?: string;
}

const GoldenFourPointSparkle: React.FC<GoldenSparkleProps> = ({ cx, cy, id }) => (
  <g id={id} className="clink-spark-active" pointerEvents="none">
    {/* 4-point golden pixel star */}
    <rect x={cx - 1} y={cy - 1} width="2" height="2" fill="#F4E4C1" />
    <rect x={cx - 1} y={cy - 4} width="2" height="3" fill="#FFB868" />
    <rect x={cx - 1} y={cy + 1} width="2" height="3" fill="#FFB868" />
    <rect x={cx - 4} y={cy - 1} width="3" height="2" fill="#FFB868" />
    <rect x={cx + 1} y={cy - 1} width="3" height="2" fill="#FFB868" />
    {/* Outer star tips */}
    <rect x={cx} y={cy - 6} width="1" height="2" fill="#E89B3C" />
    <rect x={cx} y={cy + 4} width="1" height="2" fill="#E89B3C" />
    <rect x={cx - 6} y={cy} width="2" height="1" fill="#E89B3C" />
    <rect x={cx + 4} y={cy} width="2" height="1" fill="#E89B3C" />
    {/* Corner micro twinkles */}
    <rect x={cx - 5} y={cy - 5} width="1" height="1" fill="#F4E4C1" />
    <rect x={cx + 4} y={cy - 4} width="1" height="1" fill="#FFB868" />
    <rect x={cx - 4} y={cy + 4} width="1" height="1" fill="#FFB868" />
    <rect x={cx + 5} y={cy + 5} width="1" height="1" fill="#F4E4C1" />
  </g>
);

export const TapriScene: React.FC<TapriSceneProps> = ({
  seats,
  myClientId,
  mode = 'STALL',
  isBhaiyaTyping,
  isPouring,
  isClinking,
  dogReaction,
  weatherKind,
  onSeatClick,
  onPetDog,
  onOpenMenu,
}) => {
  const [hoveredSeatId, setHoveredSeatId] = useState<SeatId | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsCompactViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
  }, [seats]);

  useEffect(() => {
    const remaining = seats
      .filter((s) => s.isOccupied && s.lastBubbleText && s.lastBubbleAtMs)
      .map((s) => BUBBLE_TTL_MS - (nowMs - (s.lastBubbleAtMs || 0)))
      .filter((ms) => ms > 0);

    if (remaining.length === 0) return undefined;

    const nextWait = Math.min(...remaining);
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, Math.max(40, nextWait + 25));

    return () => window.clearTimeout(timer);
  }, [seats, nowMs]);

  const handleKeyActivate = (e: React.KeyboardEvent, seat: Seat) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSeatClick(seat);
    }
  };

  const seatMap = new Map<SeatId, Seat>();
  for (const s of seats) {
    seatMap.set(s.id, s);
  }

  const isSeatSpeaking = (seat?: Seat): boolean =>
    Boolean(
      seat &&
        seat.isOccupied &&
        seat.lastBubbleText &&
        seat.lastBubbleText.trim() &&
        nowMs - (seat.lastBubbleAtMs || 0) < BUBBLE_TTL_MS
    );

  const seat1 = seatMap.get(1);
  const seat2 = seatMap.get(2);
  const seat3 = seatMap.get(3);
  const seat4 = seatMap.get(4);

  const pair12Clink = Boolean(seat1?.isOccupied && seat2?.isOccupied);
  const pair34Clink = Boolean(seat3?.isOccupied && seat4?.isOccupied);
  const userAlreadySeated = seats.some(
    (s) => s.isOccupied && !s.isAmbient && s.clientId === myClientId
  );

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden bg-gradient-to-b from-[#0B1622] via-[#0B1622] to-[#0E1118] pt-[108px] pb-[36vh] md:p-0 select-none">
      <svg
        id="tapri-world-svg"
        viewBox={isCompactViewport ? '12 -18 238 220' : '-84 -86 560 340'}
        preserveAspectRatio={isCompactViewport ? 'xMidYMin meet' : 'xMinYMid slice'}
        shapeRendering="crispEdges"
        className="w-full h-full block"
        aria-label="16-bit pixel-art Indian roadside chai tapri at 2 AM with hanging string bulbs, boiling kettle, interactive street dog Sheru, chalkboard menu, foggy highway, and four foreground stools"
      >
        <defs>
          <style>{`
            @keyframes tapriBubbleAutoFade {
              0% { opacity: 0; transform: translateY(3px); }
              6% { opacity: 1; transform: translateY(0px); }
              85% { opacity: 1; transform: translateY(0px); }
              100% { opacity: 0; transform: translateY(-2px); }
            }
            .anim-bubble-life {
              animation: tapriBubbleAutoFade 4.2s steps(6, end) forwards;
            }
            @media (prefers-reduced-motion: reduce) {
              .anim-bubble-life {
                animation: none !important;
                opacity: 1 !important;
              }
            }
          `}</style>
        </defs>

        {/* === 1. NIGHT SKY, MOON, TREELINE, HIGHWAY, TRUCK, FOG & GROUND === */}
        <PixelBackdrop weatherKind={weatherKind} />

        {/* === 2. KADAK ADDA STALL, BHAIYA, KETTLE, POUR STREAM, CHALKBOARD & SHERU === */}
        <PixelStall
          isPouring={isPouring}
          dogReaction={dogReaction}
          onPetDog={onPetDog}
          onOpenMenu={onOpenMenu}
        >
          <PixelBhaiya
            isBhaiyaTyping={isBhaiyaTyping}
            isPouring={isPouring}
            isClinking={isClinking}
          />
        </PixelStall>

        {/* === 3. DATA-DRIVEN FOREGROUND STOOLS, PIXEL-LOCKED HITBOXES & CHARACTERS === */}
        {seats.map((seat) => {
          const layout = STOOL_LAYOUT[seat.id];
          if (!layout) return null;

          const isMe = Boolean(
            seat.isOccupied && !seat.isAmbient && seat.clientId && seat.clientId === myClientId
          );
          const isSoloMode = mode === 'SOLO_COUNTER';
          const canSitHere = !isSoloMode && !seat.isOccupied && !userAlreadySeated;
          const isInteractive = !isSoloMode && (isMe || canSitHere);
          const isHovered = hoveredSeatId === seat.id;
          const isEmptyHighlight = !seat.isOccupied;

          return (
            <g
              key={seat.id}
              data-seat-id={seat.id}
              data-seat-occupied={seat.isOccupied ? 'true' : 'false'}
              data-seat-me={isMe ? 'true' : 'false'}
              role={isInteractive ? 'button' : undefined}
              tabIndex={isInteractive ? 0 : undefined}
              aria-label={
                isMe
                  ? isSoloMode
                    ? `You (${seat.name || 'You'}) at Bhaiya's Solo Counter`
                    : `Your seat #${seat.id} (${seat.name || 'You'}). Click to stand up.`
                  : seat.isOccupied
                    ? `Seat #${seat.id} occupied by ${seat.name || 'patron'}`
                    : userAlreadySeated || isSoloMode
                      ? `Seat #${seat.id} is empty.`
                      : `Seat #${seat.id} is empty. Click to sit here.`
              }
              className={
                isInteractive ? 'cursor-pointer focus:outline-none' : undefined
              }
              onClick={() => !isSoloMode && onSeatClick(seat)}
              onKeyDown={(e) => isInteractive && handleKeyActivate(e, seat)}
              onMouseEnter={() => setHoveredSeatId(seat.id)}
              onMouseLeave={() => setHoveredSeatId(null)}
            >
              {/* Generous SVG-locked hitbox spanning character + stool + nametag */}
              <rect
                x={layout.x - 4}
                y={layout.y - 42}
                width={layout.width + 8}
                height="75"
                fill="transparent"
              />

              {/* Stool Base */}
              <rect
                x={layout.x}
                y={layout.y}
                width={layout.width}
                height="4"
                fill={
                  isEmptyHighlight
                    ? isHovered
                      ? '#FFB868'
                      : '#C4A47C'
                    : isMe && isHovered
                      ? '#E89B3C'
                      : '#A67542'
                }
              />
              {isEmptyHighlight && (
                <rect
                  x={layout.x}
                  y={layout.y}
                  width={layout.width}
                  height="2"
                  fill={isHovered ? '#F4E4C1' : '#F4E4C1'}
                />
              )}
              <rect
                x={layout.x + 2}
                y={layout.y + 4}
                width="4"
                height="14"
                fill={isEmptyHighlight ? '#A67542' : '#885200'}
              />
              <rect
                x={layout.x + layout.width - 6}
                y={layout.y + 4}
                width="4"
                height="14"
                fill={isEmptyHighlight ? '#A67542' : '#885200'}
              />
              <rect
                x={layout.x + 2}
                y={layout.y + 11}
                width={layout.width - 4}
                height="2"
                fill="#362419"
              />

              {/* Occupied Character Preset or Empty Pixel-Locked [SIT HERE] */}
              {seat.isOccupied ? (
                <PixelCharacter
                  seat={seat}
                  centerX={layout.centerX}
                  stoolTopY={layout.y}
                  isMe={isMe}
                  isClinking={isClinking}
                  isHovered={isHovered}
                  nowMs={nowMs}
                  renderBubble={false}
                />
              ) : (
                !userAlreadySeated &&
                !isSoloMode && (
                  <EmptySeatTrigger
                    centerX={layout.centerX}
                    baseY={layout.y - 18}
                    isHovered={isHovered}
                  />
                )
              )}
            </g>
          );
        })}

        {/* === 4. CLINK CUPS GOLDEN 4-POINT PIXEL SPARKLE BURSTS === */}
        {isClinking && (
          <g id="clink-sparkle-layer">
            {pair12Clink ? (
              <GoldenFourPointSparkle id="clink-sparks-12" cx={68} cy={127} />
            ) : (
              <>
                {seat1?.isOccupied && (
                  <GoldenFourPointSparkle id="clink-sparks-1" cx={64} cy={123} />
                )}
                {seat2?.isOccupied && (
                  <GoldenFourPointSparkle id="clink-sparks-2" cx={72} cy={125} />
                )}
              </>
            )}

            {pair34Clink ? (
              <GoldenFourPointSparkle id="clink-sparks-34" cx={144} cy={126} />
            ) : (
              <>
                {seat3?.isOccupied && (
                  <GoldenFourPointSparkle id="clink-sparks-3" cx={139} cy={123} />
                )}
                {seat4?.isOccupied && (
                  <GoldenFourPointSparkle id="clink-sparks-4" cx={149} cy={125} />
                )}
              </>
            )}

            {/* Subtle Bhaiya Cheer Sparkle */}
            <GoldenFourPointSparkle id="clink-sparks-bhaiya" cx={134} cy={70} />
          </g>
        )}

        {/* === 5. FOREGROUND AUTO-FADING PIXEL SPEECH BUBBLES (MAX 26 CHARS) === */}
        <g id="character-speech-bubbles">
          {seats.map((seat) => {
            if (!isSeatSpeaking(seat) || !seat.lastBubbleText) return null;
            const layout = STOOL_LAYOUT[seat.id];
            if (!layout) return null;

            const isMe = Boolean(
              seat.clientId && seat.clientId === myClientId
            );
            const liftOffset =
              (seat.id === 2 && isSeatSpeaking(seat1)) ||
              (seat.id === 4 && isSeatSpeaking(seat3))
                ? 15
                : 0;

            return (
              <g
                key={`${seat.id}-${seat.lastBubbleAtMs ?? 0}`}
                className="anim-bubble-life"
              >
                <CharacterSpeechBubble
                  centerX={layout.centerX}
                  stoolTopY={layout.y}
                  text={seat.lastBubbleText}
                  isMe={isMe}
                  liftOffset={liftOffset}
                />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
