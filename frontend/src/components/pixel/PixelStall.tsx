import React, { useState } from 'react';
import type { DogInteractionKind } from '../../../../shared/protocol';
import type { DogReactionState } from '../../hooks/useTapriLobby';

const FONT_GLYPHS: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '.##', '..#'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['###', '#..', '###', '..#', '###'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '.#.', '.#.'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  '0': ['.#.', '#.#', '#.#', '#.#', '.#.'],
  '1': ['.#', '##', '.#', '.#', '.#'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  '₹': ['####', '..#.', '###.', '.#..', '..#.'],
  ' ': ['.', '.', '.', '.', '.'],
  '.': ['.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '.#', '#.'],
  '!': ['#', '#', '#', '.', '#'],
  '?': ['###', '..#', '.##', '...', '.#.'],
  ':': ['.', '#', '.', '#', '.'],
  ';': ['..', '.#', '..', '.#', '#.'],
  '-': ['..', '..', '##', '..', '..'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  "'": ['#', '#', '.', '.', '.'],
  '"': ['#.#', '#.#', '...', '...', '...'],
  '[': ['##', '#.', '#.', '#.', '##'],
  ']': ['##', '.#', '.#', '.#', '##'],
  '(': ['.#', '#.', '#.', '#.', '.#'],
  ')': ['#.', '.#', '.#', '.#', '#.'],
  '&': ['.#.', '#.#', '.#.', '#.#', '.##'],
  '_': ['...', '...', '...', '...', '###'],
  '@': ['.###', '#..#', '#.##', '#...', '.###'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
  '*': ['#.#', '.#.', '#.#', '...', '...'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'],
};

const FALLBACK_GLYPH = ['..', '##', '##', '..', '..'];

function getGlyph(char: string): string[] {
  const upper = char.toUpperCase();
  return FONT_GLYPHS[upper] ?? FALLBACK_GLYPH;
}

export function measurePixelText(text: string): number {
  if (!text) return 0;
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const glyph = getGlyph(ch);
    width += glyph[0].length;
    if (i < text.length - 1) {
      width += 1;
    }
  }
  return width;
}

interface PixelTextProps {
  text: string;
  x: number;
  y: number;
  fill: string;
  align?: 'left' | 'center';
  opacity?: number;
}

export const PixelText: React.FC<PixelTextProps> = ({
  text,
  x,
  y,
  fill,
  align = 'left',
  opacity,
}) => {
  const totalWidth = measurePixelText(text);
  const startX = align === 'center' ? Math.round(x - totalWidth / 2) : x;
  const rects: Array<{ rx: number; ry: number; rw: number }> = [];

  let cursorX = startX;
  for (let i = 0; i < text.length; i += 1) {
    const glyph = getGlyph(text[i]);
    const glyphWidth = glyph[0].length;

    if (text[i] !== ' ') {
      for (let row = 0; row < glyph.length; row += 1) {
        const line = glyph[row];
        let col = 0;
        while (col < line.length) {
          if (line[col] === '#') {
            let run = 1;
            while (col + run < line.length && line[col + run] === '#') {
              run += 1;
            }
            rects.push({
              rx: cursorX + col,
              ry: y + row,
              rw: run,
            });
            col += run;
          } else {
            col += 1;
          }
        }
      }
    }

    cursorX += glyphWidth + 1;
  }

  return (
    <g fill={fill} opacity={opacity}>
      {rects.map((r, idx) => (
        <rect key={idx} x={r.rx} y={r.ry} width={r.rw} height="1" />
      ))}
    </g>
  );
};

export const ChaiPourStream: React.FC = () => (
  <g id="chai-pour-stream" className="pour-stream-active">
    <rect x="64" y="87" width="1" height="2" fill="#FFB868" />
    <rect x="63" y="88" width="2" height="2" fill="#E89B3C" />
    <rect x="62" y="89" width="2" height="2" fill="#FFB868" />
    <rect x="61" y="91" width="2" height="2" fill="#E89B3C" />
    <rect x="60" y="92" width="2" height="3" fill="#FFB868" />
    <rect x="59" y="94" width="2" height="3" fill="#E89B3C" />
    <rect x="59" y="96" width="2" height="2" fill="#885200" />

    <g className="anim-pour-flow">
      <rect x="63" y="89" width="1" height="2" fill="#F4E4C1" />
      <rect x="61" y="92" width="1" height="2" fill="#FFB868" />
      <rect x="59" y="95" width="1" height="2" fill="#F4E4C1" />
    </g>

    <g className="anim-pour-splash">
      <rect x="56" y="96" width="1" height="1" fill="#FFB868" />
      <rect x="57" y="95" width="1" height="1" fill="#F4E4C1" />
      <rect x="61" y="95" width="1" height="1" fill="#FFB868" />
      <rect x="62" y="96" width="1" height="1" fill="#F4E4C1" />
      <rect x="58" y="98" width="3" height="1" fill="#FFB868" />
    </g>

    <g className="anim-steam-burst">
      <rect x="58" y="84" width="1" height="3" fill="#F4E4C1" opacity="0.85" />
      <rect x="61" y="81" width="2" height="3" fill="#F4E4C1" opacity="0.7" />
      <rect x="60" y="78" width="2" height="2" fill="#FFB868" opacity="0.5" />
      <rect x="63" y="83" width="1" height="2" fill="#F4E4C1" opacity="0.6" />
    </g>
  </g>
);

interface PixelStallProps {
  isPouring: boolean;
  dogReaction?: DogReactionState | null;
  onPetDog?: (kind: DogInteractionKind) => void;
  onOpenMenu?: () => void;
  children?: React.ReactNode;
}

export const PixelStall: React.FC<PixelStallProps> = ({
  isPouring,
  dogReaction = null,
  onPetDog,
  onOpenMenu,
  children,
}) => {
  const [hoverTarget, setHoverTarget] = useState<'dog' | 'jar' | 'menu' | null>(null);
  const isDogHappy = Boolean(dogReaction);
  const isBiscuitTreat = dogReaction?.kind === 'biscuit';
  return (
    <g id="tapri-stall">
      {/* === 1. LEFT SIDE BLUE TARP AWNING === */}
      <rect x="24" y="54" width="18" height="4" fill="#1D3549" />
      <rect x="22" y="58" width="16" height="3" fill="#1A3246" />
      <rect x="20" y="61" width="14" height="2" fill="#162838" />
      <rect x="24" y="54" width="16" height="1" fill="#32495E" opacity="0.6" />

      {/* === 2. BACK INTERIOR WALL & WARM ALCOVE === */}
      <rect x="44" y="56" width="114" height="68" fill="#261912" />
      <rect x="48" y="60" width="106" height="56" fill="#362419" />
      <rect x="52" y="64" width="98" height="44" fill="#482900" opacity="0.45" />

      {/* === 3. WOODEN SUPPORT POSTS === */}
      <rect x="40" y="52" width="5" height="88" fill="#A67542" />
      <rect x="40" y="52" width="2" height="88" fill="#C4A47C" />
      <rect x="157" y="52" width="5" height="88" fill="#A67542" />
      <rect x="157" y="52" width="2" height="88" fill="#C4A47C" />

      {/* === 4. CORRUGATED TIN ROOF === */}
      <rect x="30" y="42" width="142" height="10" fill="#1D3549" />
      <rect x="32" y="40" width="138" height="3" fill="#32495E" />
      <rect x="30" y="51" width="142" height="3" fill="#A67542" />
      <g fill="#162838">
        {[38, 52, 66, 80, 94, 108, 122, 136, 150, 164].map((rx) => (
          <rect key={rx} x={rx} y="42" width="3" height="9" />
        ))}
      </g>

      {/* === 5. "KADAK ADDA" WOODEN SIGNBOARD (Exact Crisp 3x5 Bitmap) === */}
      <rect x="64" y="47" width="74" height="12" fill="#1A110C" />
      <rect x="66" y="49" width="70" height="8" fill="#E89B3C" />
      <rect x="66" y="49" width="70" height="1" fill="#FFB868" />
      <rect x="69" y="52" width="2" height="2" fill="#885200" />
      <rect x="130" y="52" width="2" height="2" fill="#885200" />
      <g fill="#1A110C">
        {/* K */}
        <rect x="78" y="51" width="1" height="5" />
        <rect x="79" y="53" width="1" height="1" />
        <rect x="80" y="51" width="1" height="2" />
        <rect x="80" y="54" width="1" height="2" />
        {/* A */}
        <rect x="83" y="52" width="1" height="4" />
        <rect x="85" y="52" width="1" height="4" />
        <rect x="84" y="51" width="1" height="1" />
        <rect x="84" y="53" width="1" height="1" />
        {/* D */}
        <rect x="88" y="51" width="1" height="5" />
        <rect x="89" y="51" width="1" height="1" />
        <rect x="89" y="55" width="1" height="1" />
        <rect x="90" y="52" width="1" height="3" />
        {/* A */}
        <rect x="93" y="52" width="1" height="4" />
        <rect x="95" y="52" width="1" height="4" />
        <rect x="94" y="51" width="1" height="1" />
        <rect x="94" y="53" width="1" height="1" />
        {/* K */}
        <rect x="98" y="51" width="1" height="5" />
        <rect x="99" y="53" width="1" height="1" />
        <rect x="100" y="51" width="1" height="2" />
        <rect x="100" y="54" width="1" height="2" />
        {/* A */}
        <rect x="105" y="52" width="1" height="4" />
        <rect x="107" y="52" width="1" height="4" />
        <rect x="106" y="51" width="1" height="1" />
        <rect x="106" y="53" width="1" height="1" />
        {/* D */}
        <rect x="110" y="51" width="1" height="5" />
        <rect x="111" y="51" width="1" height="1" />
        <rect x="111" y="55" width="1" height="1" />
        <rect x="112" y="52" width="1" height="3" />
        {/* D */}
        <rect x="115" y="51" width="1" height="5" />
        <rect x="116" y="51" width="1" height="1" />
        <rect x="116" y="55" width="1" height="1" />
        <rect x="117" y="52" width="1" height="3" />
        {/* A */}
        <rect x="120" y="52" width="1" height="4" />
        <rect x="122" y="52" width="1" height="4" />
        <rect x="121" y="51" width="1" height="1" />
        <rect x="121" y="53" width="1" height="1" />
      </g>

      {/* === 6. HANGING FAIRY STRING BULBS WITH WARM HALOS === */}
      <rect x="46" y="61" width="110" height="1" fill="#1A110C" />
      <g className="anim-bulb">
        {[52, 84, 116, 148].map((bx) => (
          <g key={bx}>
            <rect x={bx - 4} y="62" width="11" height="9" fill="#FFB868" opacity="0.08" />
            <rect x={bx} y="62" width="3" height="3" fill="#E89B3C" />
            <rect x={bx + 1} y="62" width="1" height="1" fill="#F4E4C1" />
          </g>
        ))}
      </g>
      <g className="anim-bulb-b">
        {[68, 100, 132].map((bx) => (
          <g key={bx}>
            <rect x={bx - 4} y="63" width="11" height="9" fill="#FFB868" opacity="0.08" />
            <rect x={bx} y="63" width="3" height="3" fill="#FFB868" />
            <rect x={bx + 1} y="63" width="1" height="1" fill="#F4E4C1" />
          </g>
        ))}
      </g>

      {/* === 7. BACK SHELF WITH BISCUIT & MASALA JARS === */}
      <rect x="50" y="77" width="48" height="3" fill="#A67542" />
      <rect x="50" y="77" width="48" height="1" fill="#C4A47C" />
      {/* Masala Jar 1 */}
      <rect x="54" y="69" width="6" height="8" fill="#C4A47C" />
      <rect x="55" y="71" width="4" height="5" fill="#A94438" opacity="0.7" />
      <rect x="55" y="68" width="4" height="1" fill="#1A110C" />
      {/* Chai Patti / Spice Jar */}
      <rect x="64" y="71" width="6" height="6" fill="#E89B3C" />
      <rect x="65" y="72" width="4" height="4" fill="#885200" opacity="0.55" />
      <rect x="65" y="70" width="4" height="1" fill="#1A110C" />
      {/* Parle / Marie Biscuit Jar */}
      <rect x="74" y="68" width="8" height="9" fill="#F4E4C1" />
      <rect x="75" y="67" width="6" height="1" fill="#1A110C" />
      <rect x="76" y="71" width="4" height="3" fill="#E89B3C" />
      <rect x="76" y="74" width="4" height="2" fill="#A67542" />
      {/* Elaichi Tin */}
      <rect x="86" y="70" width="6" height="7" fill="#A67542" />
      <rect x="87" y="69" width="4" height="1" fill="#2F6F6D" />

      {/* === 8. BHAIYA SPRITE (BEHIND COUNTER) === */}
      {children}

      {/* === 9. BOILING ALUMINUM KETTLE & GAS STOVE === */}
      <rect x="72" y="98" width="20" height="4" fill="#1A110C" />
      <rect x="74" y="99" width="16" height="2" fill="#32495E" />
      <g className="anim-stove">
        <rect x="76" y="96" width="12" height="2" fill="#4DE082" />
        <rect x="77" y="95" width="10" height="2" fill="#8CC4DE" opacity="0.7" />
        <rect x="78" y="94" width="8" height="2" fill="#E89B3C" />
        <rect x="80" y="93" width="4" height="2" fill="#FFB868" />
      </g>
      <rect x="76" y="84" width="12" height="10" fill="#C4A47C" />
      <rect x="77" y="85" width="3" height="8" fill="#F4E4C1" opacity="0.35" />
      <rect x="85" y="84" width="3" height="10" fill="#885200" opacity="0.28" />
      <rect x="78" y="82" width="8" height="2" fill="#F4E4C1" />
      <rect x="80" y="80" width="4" height="2" fill="#1A110C" />
      <rect x="71" y="86" width="5" height="3" fill="#C4A47C" />
      <rect x="88" y="85" width="4" height="6" fill="#A67542" />

      {/* Multi-stage Kettle Steam */}
      <g className="anim-steam" fill="#F4E4C1">
        <rect x="69" y="79" width="2" height="3" />
        <rect x="71" y="75" width="2" height="3" />
        <rect x="80" y="76" width="2" height="3" />
      </g>
      <g className="anim-steam-2" fill="#C4A47C">
        <rect x="67" y="72" width="2" height="3" />
        <rect x="82" y="71" width="2" height="3" />
      </g>
      {isPouring && (
        <g className="anim-steam-burst" fill="#F4E4C1">
          <rect x="68" y="77" width="2" height="3" opacity="0.85" />
          <rect x="73" y="72" width="2" height="3" opacity="0.7" />
          <rect x="79" y="73" width="2" height="3" opacity="0.8" />
          <rect x="83" y="69" width="2" height="2" opacity="0.55" />
        </g>
      )}

      {/* === 10. COUNTER GLASS CHAI CUPS & INTERACTIVE BISCUIT JAR === */}
      <rect x="54" y="96" width="4" height="6" fill="#F4E4C1" />
      <rect x="54" y="98" width="4" height="4" fill="#E89B3C" />
      <rect x="54" y="101" width="4" height="1" fill="#885200" />
      <rect x="61" y="96" width="4" height="6" fill="#F4E4C1" />
      <rect x="61" y="98" width="4" height="4" fill="#E89B3C" />
      <rect x="61" y="101" width="4" height="1" fill="#885200" />

      <g
        role={onPetDog ? 'button' : undefined}
        tabIndex={onPetDog ? 0 : undefined}
        aria-label="Give Sheru a biscuit from the counter jar"
        className={onPetDog ? 'cursor-pointer focus:outline-none' : undefined}
        onClick={(e) => {
          if (!onPetDog) return;
          e.stopPropagation();
          onPetDog('biscuit');
        }}
        onKeyDown={(e) => {
          if (onPetDog && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onPetDog('biscuit');
          }
        }}
        onMouseEnter={() => setHoverTarget('jar')}
        onMouseLeave={() => setHoverTarget((prev) => (prev === 'jar' ? null : prev))}
      >
        <rect x="135" y="85" width="14" height="17" fill="transparent" />
        <rect x="137" y="90" width="10" height="12" fill={hoverTarget === 'jar' ? '#FFB868' : '#E89B3C'} />
        <rect x="138" y="91" width="2" height="10" fill="#FFB868" opacity="0.4" />
        <rect x="139" y="88" width="6" height="2" fill="#1A110C" />
        <rect x="139" y="94" width="6" height="4" fill="#F4E4C1" />
        {hoverTarget === 'jar' && (
          <g pointerEvents="none">
            <rect x="127" y="77" width="30" height="9" fill="#1A110C" opacity="0.95" />
            <rect x="127" y="77" width="30" height="1" fill="#FFB868" />
            <PixelText text="BISCUIT" x={142} y={79} fill="#FFB868" align="center" />
          </g>
        )}
      </g>

      {/* Active Chai Pouring Stream (in front of glass cups) */}
      {isPouring && <ChaiPourStream />}

      {/* === 11. STALL FRONT COUNTER & WOODEN PLANKS === */}
      <rect x="44" y="102" width="114" height="5" fill="#A67542" />
      <rect x="44" y="102" width="114" height="2" fill="#E89B3C" />
      <rect x="45" y="107" width="112" height="33" fill="#261912" />
      <g fill="#1A110C">
        {[60, 76, 92, 108, 124, 140].map((px) => (
          <rect key={px} x={px} y="107" width="1" height="33" />
        ))}
      </g>

      {/* === 12. INTERACTIVE CHALKBOARD PRICE SIGN (A-FRAME EASEL ON RIGHT OF STALL) === */}
      <g
        id="stall-chalkboard"
        role={onOpenMenu ? 'button' : undefined}
        tabIndex={onOpenMenu ? 0 : undefined}
        aria-label="Open Kadak Adda chai order menu"
        className={onOpenMenu ? 'cursor-pointer focus:outline-none' : undefined}
        onClick={(e) => {
          if (!onOpenMenu) return;
          e.stopPropagation();
          onOpenMenu();
        }}
        onKeyDown={(e) => {
          if (onOpenMenu && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onOpenMenu();
          }
        }}
        onMouseEnter={() => setHoverTarget('menu')}
        onMouseLeave={() => setHoverTarget((prev) => (prev === 'menu' ? null : prev))}
      >
        {/* Ground Shadow & Easel Legs */}
        <rect x="182" y="162" width="50" height="3" fill="#1A110C" opacity="0.55" />
        <rect x="183" y="157" width="2" height="7" fill="#885200" />
        <rect x="229" y="157" width="2" height="7" fill="#885200" />
        <rect x="232" y="132" width="2" height="31" fill="#362419" />

        {/* Wooden Frame (52px wide so MASALA and ₹12 have clean separation) */}
        <rect x="181" y="126" width="52" height="31" fill="#1A110C" />
        <rect
          x="182"
          y="127"
          width="50"
          height="29"
          fill={hoverTarget === 'menu' ? '#E89B3C' : '#A67542'}
        />
        <rect x="182" y="127" width="50" height="1" fill="#FFB868" opacity={hoverTarget === 'menu' ? 1 : 0.65} />
        <rect x="184" y="129" width="46" height="25" fill="#13202C" />
        <rect x="184" y="129" width="46" height="1" fill="#0B1622" />

        {/* Chalk Ledge, Chalk Stick & Duster */}
        <rect x="181" y="155" width="52" height="2" fill="#885200" />
        <rect x="181" y="155" width="52" height="1" fill="#C4A47C" />
        <rect x="186" y="153" width="4" height="2" fill="#A67542" />
        <rect x="186" y="154" width="4" height="1" fill="#362419" />
        <rect x="221" y="154" width="3" height="1" fill="#F4E4C1" />

        {/* Crisp Mini Pixel Chalk Lettering: Adrak ₹10 / Masala ₹12 / Bun ₹15 */}
        <PixelText text="ADRAK" x={186} y={131} fill="#F4E4C1" />
        <PixelText text="₹10" x={216} y={131} fill="#FFB868" />
        <rect x="186" y={137} width="42" height="1" fill="#32495E" opacity="0.45" />
        <PixelText text="MASALA" x={186} y={139} fill="#F4E4C1" />
        <PixelText text="₹12" x={216} y={139} fill="#FFB868" />
        <rect x="186" y={145} width="42" height="1" fill="#32495E" opacity="0.45" />
        <PixelText text="BUN" x={186} y={147} fill="#F4E4C1" />
        <PixelText text="₹15" x={216} y={147} fill="#FFB868" />
      </g>

      {/* === 13. INTERACTIVE STREET DOG ("SHERU") CURLED ON GUNNY SACK === */}
      <g
        id="sleeping-street-dog"
        role={onPetDog ? 'button' : undefined}
        tabIndex={onPetDog ? 0 : undefined}
        aria-label="Pet Sheru the tapri street dog"
        className={onPetDog ? 'cursor-pointer focus:outline-none' : undefined}
        onClick={(e) => {
          if (!onPetDog) return;
          e.stopPropagation();
          onPetDog('pet');
        }}
        onKeyDown={(e) => {
          if (onPetDog && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onPetDog('pet');
          }
        }}
        onMouseEnter={() => setHoverTarget('dog')}
        onMouseLeave={() => setHoverTarget((prev) => (prev === 'dog' ? null : prev))}
      >
        {/* Hitbox */}
        <rect x="14" y="148" width="28" height="22" fill="transparent" />

        {/* Gunny Sack Base (x=17..38, y=160..168) */}
        <rect x="16" y="167" width="23" height="2" fill="#1A110C" opacity="0.6" />
        <rect x="17" y="161" width="21" height="6" fill="#885200" />
        <rect x="18" y="160" width="19" height="5" fill="#A67542" />
        <rect x="19" y="160" width="17" height="1" fill="#C4A47C" opacity="0.7" />
        <rect x="18" y="163" width="2" height="1" fill="#885200" />
        <rect x="22" y="164" width="3" height="1" fill="#885200" />
        <rect x="28" y="163" width="2" height="1" fill="#885200" />
        <rect x="33" y="164" width="3" height="1" fill="#885200" />
        <rect x="17" y="166" width="21" height="1" fill="#362419" />

        {/* Tucked Paws & Lower Curled Haunch */}
        <rect x="21" y="161" width="4" height="2" fill="#F4E4C1" />
        <rect x="20" y="162" width="14" height="2" fill="#A67046" />
        <rect x="32" y="160" width="4" height="3" fill="#C48B5C" />
        <rect x="34" y="161" width="2" height="2" fill="#F4E4C1" />

        {/* Breathing / Happy Curled Body */}
        <g className="anim-dog-breathe">
          <rect x="24" y="156" width="11" height="6" fill="#D49A6A" />
          <rect x="25" y="155" width="9" height="2" fill="#E89B3C" opacity="0.5" />
          <rect x="26" y="155" width="7" height="1" fill="#F4E4C1" opacity="0.25" />
          <rect x="27" y="157" width="5" height="3" fill="#C48B5C" />
          <rect x="25" y="157" width="1" height="4" fill="#A94438" />
          {/* Wagging Tail when petted, or curled tail when sleeping */}
          <g className={isDogHappy ? 'anim-dog-wag' : undefined}>
            <rect x="33" y="158" width="3" height="3" fill="#C48B5C" />
            <rect x="35" y={isDogHappy ? '156' : '159'} width="2" height={isDogHappy ? '3' : '2'} fill="#362419" />
          </g>
        </g>

        {/* Head: Perked & Happy when petted, tucked sleeping otherwise */}
        <g transform={isDogHappy ? 'translate(0, -1)' : undefined}>
          <rect x="20" y="156" width="6" height="5" fill="#D49A6A" />
          <rect x="19" y="158" width="3" height="3" fill="#F4E4C1" />
          <rect x="19" y="159" width="1" height="1" fill="#1A110C" />
          {isDogHappy ? (
            <>
              {/* Happy Bright Eye & Tiny Pink Tongue */}
              <rect x="21" y="157" width="2" height="2" fill="#1A110C" />
              <rect x="21" y="157" width="1" height="1" fill="#F4E4C1" />
              <rect x="20" y="160" width="1" height="2" fill="#E24A3B" />
            </>
          ) : (
            <rect x="21" y="158" width="2" height="1" fill="#1A110C" />
          )}
          <g className={isDogHappy ? undefined : 'anim-dog-ear'}>
            <rect x="23" y={isDogHappy ? '154' : '155'} width="3" height="3" fill="#362419" />
            <rect x="24" y={isDogHappy ? '156' : '157'} width="2" height="2" fill="#885200" />
          </g>
        </g>

        {/* Parle-G Biscuit Snack by nose */}
        {isBiscuitTreat && (
          <g transform="translate(15, 160)">
            <rect x="0" y="0" width="4" height="3" fill="#E89B3C" />
            <rect x="1" y="1" width="2" height="1" fill="#FFB868" />
          </g>
        )}

        {/* Floating Pixel Hearts when petted or fed biscuit */}
        {isDogHappy && (
          <g className="anim-heart-float" pointerEvents="none">
            {/* Heart 1 */}
            <g transform="translate(20, 144)">
              <rect x="0" y="0" width="2" height="1" fill="#E24A3B" />
              <rect x="3" y="0" width="2" height="1" fill="#E24A3B" />
              <rect x="0" y="1" width="5" height="2" fill="#E24A3B" />
              <rect x="1" y="3" width="3" height="1" fill="#E24A3B" />
              <rect x="2" y="4" width="1" height="1" fill="#E24A3B" />
              <rect x="1" y="1" width="1" height="1" fill="#FFB868" />
            </g>
            {/* Mini Heart 2 */}
            <g transform="translate(29, 141)">
              <rect x="0" y="0" width="1" height="1" fill="#FFB868" />
              <rect x="2" y="0" width="1" height="1" fill="#FFB868" />
              <rect x="0" y="1" width="3" height="1" fill="#FFB868" />
              <rect x="1" y="2" width="1" height="1" fill="#FFB868" />
            </g>
          </g>
        )}

        {/* Hover Prompt */}
        {hoverTarget === 'dog' && !isDogHappy && (
          <g pointerEvents="none">
            <rect x="8" y="143" width="38" height="9" fill="#1A110C" opacity="0.95" />
            <rect x="8" y="143" width="38" height="1" fill="#E89B3C" />
            <PixelText text="PET SHERU" x={27} y={145} fill="#FFB868" align="center" />
          </g>
        )}
      </g>
    </g>
  );
};
