import React from 'react';
import type { WeatherConditionKind } from '../../hooks/useLiveWeather';

interface PixelBackdropProps {
  weatherKind?: WeatherConditionKind;
}

const STARS_BRIGHT = [
  { x: -64, y: -48 },
  { x: -12, y: -28 },
  { x: 20, y: 16 },
  { x: 76, y: -14 },
  { x: 148, y: -38 },
  { x: 216, y: 22 },
  { x: 284, y: -18 },
  { x: 180, y: 42 },
  { x: 326, y: 10 },
  { x: 392, y: -34 },
  { x: 438, y: 16 },
  { x: 104, y: -56 },
];

const STARS_MUTED = [
  { x: -48, y: 12 },
  { x: 4, y: -8 },
  { x: 44, y: 38 },
  { x: 112, y: 20 },
  { x: 184, y: -12 },
  { x: 256, y: 30 },
  { x: 298, y: 44 },
  { x: 342, y: -22 },
  { x: 384, y: 34 },
  { x: 452, y: -12 },
  { x: -72, y: -18 },
];

const HIGHWAY_DASHES = [
  -96, -70, -44, -18, 8, 34, 60, 174, 200, 226, 252, 278, 304, 330, 356, 382, 408, 434, 460,
];

const RAIN_STREAKS = [
  { x: -50, y: -30, d: '0s' },
  { x: 15, y: 10, d: '0.2s' },
  { x: 64, y: -10, d: '0.45s' },
  { x: 120, y: 24, d: '0.1s' },
  { x: 175, y: -20, d: '0.6s' },
  { x: 230, y: 12, d: '0.35s' },
  { x: 295, y: -8, d: '0.7s' },
  { x: 360, y: 18, d: '0.25s' },
  { x: 420, y: -22, d: '0.5s' },
];

export const PixelBackdrop: React.FC<PixelBackdropProps> = ({
  weatherKind = 'foggy',
}) => {
  const starOpacity = weatherKind === 'clear' ? 1 : weatherKind === 'rainy' ? 0.35 : 0.75;
  const fogOpacity = weatherKind === 'foggy' ? 0.18 : weatherKind === 'clear' ? 0.06 : 0.12;

  return (
    <g id="pixel-backdrop">
      {/* === 1. EXPANDED NIGHT SKY GRADIENT BANDS === */}
      <rect x="-120" y="-120" width="680" height="236" fill="#0B1622" />
      <rect x="-120" y="62" width="680" height="28" fill="#102030" />
      <rect x="-120" y="90" width="680" height="26" fill="#132638" />

      {/* === 2. TWINKLING PIXEL STARS === */}
      <g fill="#F4E4C1" opacity={starOpacity}>
        {STARS_BRIGHT.map((star, idx) => (
          <rect
            key={`sb-${idx}`}
            x={star.x}
            y={star.y}
            width="1"
            height="1"
            className="anim-star"
            style={{ animationDelay: `${idx * 0.4}s` }}
          />
        ))}
      </g>
      <g fill="#C4A47C" opacity={starOpacity}>
        {STARS_MUTED.map((star, idx) => (
          <rect
            key={`sm-${idx}`}
            x={star.x}
            y={star.y}
            width="1"
            height="1"
            className="anim-star"
            style={{ animationDelay: `${0.7 + idx * 0.5}s` }}
          />
        ))}
      </g>

      {/* === 3. CRESCENT MOON === */}
      <rect x="242" y="-14" width="6" height="8" fill="#F4E4C1" />
      <rect x="241" y="-13" width="1" height="6" fill="#F4E4C1" />
      <rect x="242" y="-14" width="2" height="1" fill="#FFB868" opacity="0.6" />
      <rect x="245" y="-13" width="4" height="6" fill="#0B1622" />

      {/* === 4. DISTANT FOGGY TREELINE === */}
      <g fill="#0F1B26">
        <rect x="-90" y="96" width="54" height="20" />
        <rect x="-70" y="87" width="22" height="9" />
        <rect x="-24" y="96" width="30" height="20" />
        <rect x="-14" y="88" width="14" height="8" />
        <rect x="164" y="98" width="32" height="18" />
        <rect x="234" y="96" width="30" height="20" />
        <rect x="306" y="94" width="54" height="22" />
        <rect x="318" y="87" width="22" height="7" />
        <rect x="380" y="96" width="64" height="20" />
        <rect x="404" y="88" width="24" height="8" />
      </g>
      <g fill="#132230">
        <rect x="-64" y="92" width="36" height="24" />
        <rect x="-8" y="92" width="40" height="24" />
        <rect x="4" y="84" width="18" height="8" />
        <rect x="196" y="94" width="44" height="22" />
        <rect x="208" y="86" width="20" height="8" />
        <rect x="260" y="96" width="36" height="20" />
        <rect x="272" y="90" width="14" height="6" />
        <rect x="358" y="95" width="38" height="21" />
      </g>

      {/* === 5. HIGHWAY STREETLAMPS WITH WARM LIGHT CONES === */}
      <rect x="-46" y="86" width="1" height="28" fill="#32495E" opacity="0.85" />
      <rect x="-46" y="86" width="4" height="1" fill="#32495E" opacity="0.85" />
      <rect x="-43" y="87" width="2" height="2" fill="#E89B3C" opacity="0.85" />
      <polygon points="-44,89 -40,89 -34,114 -50,114" fill="#E89B3C" opacity="0.06" />

      <rect x="190" y="84" width="1" height="32" fill="#32495E" />
      <rect x="190" y="84" width="5" height="1" fill="#32495E" />
      <rect x="194" y="85" width="2" height="2" fill="#E89B3C" />
      <rect x="194" y="85" width="1" height="1" fill="#FFB868" />
      <polygon points="193,87 197,87 204,114 186,114" fill="#E89B3C" opacity="0.09" />
      <rect x="191" y="87" width="8" height="8" fill="#FFB868" opacity="0.06" />

      <rect x="302" y="88" width="1" height="26" fill="#32495E" opacity="0.85" />
      <rect x="298" y="88" width="4" height="1" fill="#32495E" opacity="0.85" />
      <rect x="297" y="89" width="2" height="2" fill="#E89B3C" opacity="0.85" />
      <polygon points="296,91 300,91 306,114 290,114" fill="#E89B3C" opacity="0.06" />

      {/* === 6. DASHED HIGHWAY & GUARDRAIL === */}
      <rect x="-120" y="112" width="680" height="20" fill="#10141D" />
      <rect x="-120" y="112" width="680" height="1" fill="#32495E" />
      <rect x="-120" y="130" width="680" height="2" fill="#18202C" />
      <g fill="#A67542" opacity="0.55">
        {HIGHWAY_DASHES.map((dx) => (
          <rect key={dx} x={dx} y="121" width="12" height="1" />
        ))}
      </g>

      {/* === 7. ANIMATED PASSING INDIAN CARGO TRUCK === */}
      <g className="anim-truck">
        <polygon points="43,111 72,107 72,118 43,114" fill="#FFB868" opacity="0.22" />
        <rect x="42" y="112" width="2" height="2" fill="#F4E4C1" />
        <rect x="-3" y="110" width="2" height="2" fill="#A94438" opacity="0.4" />
        <rect x="-1" y="110" width="2" height="2" fill="#E24A3B" />
        <rect x="-1" y="110" width="1" height="1" fill="#FFB868" opacity="0.65" />
        <rect x="0" y="102" width="30" height="13" fill="#A94438" />
        <rect x="1" y="103" width="28" height="2" fill="#E89B3C" />
        <rect x="1" y="107" width="28" height="1" fill="#F4E4C1" opacity="0.3" />
        <rect x="1" y="112" width="28" height="2" fill="#4DE082" opacity="0.55" />
        <rect x="31" y="106" width="11" height="9" fill="#E89B3C" />
        <rect x="32" y="104" width="6" height="2" fill="#A67542" />
        <rect x="34" y="107" width="6" height="4" fill="#8CC4DE" />
        <rect x="41" y="112" width="2" height="2" fill="#FFB868" />
        <rect x="4" y="114" width="5" height="4" fill="#0E1217" />
        <rect x="6" y="115" width="1" height="2" fill="#A67542" />
        <rect x="21" y="114" width="5" height="4" fill="#0E1217" />
        <rect x="23" y="115" width="1" height="2" fill="#A67542" />
        <rect x="35" y="114" width="5" height="4" fill="#0E1217" />
        <rect x="37" y="115" width="1" height="2" fill="#A67542" />
      </g>

      {/* === 8. DRIFTING WINTER FOG BANDS === */}
      <g className="anim-fog" fill="#7C93AB" opacity={fogOpacity}>
        <rect x="-90" y="100" width="168" height="3" />
        <rect x="192" y="97" width="220" height="3" />
        <rect x="14" y="107" width="56" height="2" />
        <rect x="242" y="106" width="120" height="2" opacity="0.7" />
      </g>

      {/* Optional Live-GPS Rain Drizzle */}
      {weatherKind === 'rainy' && (
        <g fill="#8CC4DE">
          {RAIN_STREAKS.map((drop, idx) => (
            <rect
              key={`rain-${idx}`}
              x={drop.x}
              y={drop.y}
              width="1"
              height="4"
              className="anim-rain"
              style={{ animationDelay: drop.d }}
            />
          ))}
        </g>
      )}

      {/* === 9. EXPANDED ROADSIDE GRAVEL GROUND PLANE & STALL WARM SPILL === */}
      <rect x="-120" y="132" width="680" height="160" fill="#0E1118" />
      <rect x="-120" y="132" width="680" height="2" fill="#1E2430" />
      <g fill="#19202B">
        <rect x="-56" y="156" width="12" height="2" />
        <rect x="-12" y="148" width="10" height="2" />
        <rect x="10" y="190" width="12" height="2" />
        <rect x="132" y="194" width="14" height="2" />
        <rect x="280" y="154" width="12" height="2" />
        <rect x="310" y="182" width="16" height="2" />
        <rect x="382" y="164" width="14" height="2" />
      </g>
      <g fill="#261912">
        <rect x="-32" y="180" width="8" height="2" />
        <rect x="24" y="186" width="8" height="2" />
        <rect x="88" y="192" width="10" height="2" />
        <rect x="168" y="188" width="8" height="2" />
        <rect x="204" y="180" width="10" height="2" />
        <rect x="256" y="168" width="6" height="2" />
      </g>

      {/* Warm Amber Light Spill on Ground under Stall, Dog, Stools & Easel */}
      <rect x="14" y="134" width="212" height="42" fill="#261912" opacity="0.65" />
      <rect x="32" y="134" width="152" height="36" fill="#261912" />
      <rect x="44" y="138" width="128" height="26" fill="#362419" opacity="0.65" />
      <rect x="52" y="140" width="100" height="16" fill="#482900" opacity="0.32" />
    </g>
  );
};
