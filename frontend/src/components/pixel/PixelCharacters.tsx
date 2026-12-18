import React from 'react';
import {
  CHARACTER_PRESETS,
  CharacterPresetId,
  Seat,
  SeatId,
} from '../../../../shared/protocol';
import { PixelText, measurePixelText } from './PixelStall';

interface OrderVisual {
  kind: 'none' | 'chai' | 'bun';
  rim: string;
  liquid: string;
  highlight: string;
  shadow: string;
  base: string;
}

function getOrderVisual(chaiType?: string): OrderVisual {
  if (!chaiType) {
    return {
      kind: 'none',
      rim: '#F4E4C1',
      liquid: '#E89B3C',
      highlight: '#FFB868',
      shadow: '#885200',
      base: '#C4A47C',
    };
  }
  const normalized = chaiType.toLowerCase();
  if (normalized.includes('bun')) {
    return {
      kind: 'bun',
      rim: '#F4E4C1',
      liquid: '#E89B3C',
      highlight: '#FFB868',
      shadow: '#885200',
      base: '#C4A47C',
    };
  }
  if (normalized.includes('masala')) {
    return {
      kind: 'chai',
      rim: '#F4E4C1',
      liquid: '#D47A2C',
      highlight: '#FFB868',
      shadow: '#885200',
      base: '#A67542',
    };
  }
  if (normalized.includes('kadak')) {
    return {
      kind: 'chai',
      rim: '#F4E4C1',
      liquid: '#885200',
      highlight: '#E89B3C',
      shadow: '#482900',
      base: '#C4A47C',
    };
  }
  // Adrak Chai & default
  return {
    kind: 'chai',
    rim: '#F4E4C1',
    liquid: '#E89B3C',
    highlight: '#FFB868',
    shadow: '#885200',
    base: '#C4A47C',
  };
}

function getDefaultBeanieColor(presetId: CharacterPresetId): string {
  const found = CHARACTER_PRESETS.find((p) => p.id === presetId);
  return found ? found.defaultBeanieColor : '#E89B3C';
}

function getSeatAnimClasses(seatId: SeatId, isClinking: boolean) {
  const isOdd = seatId === 1 || seatId === 3;
  const facingLeft = seatId === 2 || seatId === 4;

  const upperBody = isClinking
    ? facingLeft
      ? 'anim-clink-left'
      : 'anim-clink-right'
    : isOdd
      ? 'anim-char-breathe-a'
      : 'anim-char-breathe-b';

  return {
    facingLeft,
    upperBody,
    nod: isOdd ? 'anim-char-nod-a' : 'anim-char-nod-b',
    blink: isOdd ? 'anim-char-blink-a' : 'anim-char-blink-b',
    footTap: isOdd ? 'anim-foot-tap-a' : 'anim-foot-tap-b',
    sip: 'anim-sip-right-facing',
    steam: isOdd ? 'anim-steam' : 'anim-steam-2',
  };
}

/* =========================================================
   SHARED FRONT ARM + CHAI / BUN MASKA / CLINK POSE
   (Anchored in local space where x=0, y=0 is stool center top,
    character facing RIGHT +x)
   ========================================================= */
interface FrontArmProps {
  jacketColor: string;
  skinColor: string;
  mitten?: boolean;
  isClinking: boolean;
  clinkStretch: number;
  order: OrderVisual;
  sipClass: string;
  steamClass: string;
}

const FrontArmAndOrder: React.FC<FrontArmProps> = ({
  jacketColor,
  skinColor,
  mitten,
  isClinking,
  clinkStretch,
  order,
  sipClass,
  steamClass,
}) => {
  if (isClinking) {
    const cupX = 12 + clinkStretch;
    const handX = 10 + Math.max(0, clinkStretch - 1);
    return (
      <g>
        <rect x="5" y="-16" width="4" height="4" fill={jacketColor} />
        <rect x="8" y="-18" width={3 + clinkStretch} height="3" fill={jacketColor} />
        <rect x="8" y="-18" width={3 + clinkStretch} height="1" fill="#FFB868" opacity="0.22" />
        {mitten ? (
          <>
            <rect x={handX} y="-19" width="2" height="3" fill="#F4E4C1" />
            <rect x={handX + 1} y="-20" width="2" height="3" fill="#885200" />
          </>
        ) : (
          <rect x={handX} y="-20" width="3" height="3" fill={skinColor} />
        )}
        {/* Raised Toast Chai Cup */}
        <rect x={cupX} y="-24" width="4" height="1" fill={order.rim} />
        <rect x={cupX} y="-23" width="4" height="3" fill={order.liquid} />
        <rect x={cupX + 1} y="-23" width="1" height="2" fill={order.highlight} />
        <rect x={cupX} y="-21" width="4" height="1" fill={order.shadow} />
        <rect x={cupX} y="-20" width="4" height="1" fill={order.base} />
      </g>
    );
  }

  if (order.kind === 'bun') {
    return (
      <g>
        {/* Arm holding plate in lap */}
        <rect x="5" y="-13" width="3" height="6" fill={jacketColor} />
        <rect x="6" y="-9" width="4" height="3" fill={jacketColor} />
        <rect x="6" y="-9" width="3" height="1" fill="#FFB868" opacity="0.2" />
        {mitten ? (
          <rect x="9" y="-9" width="2" height="2" fill="#885200" />
        ) : (
          <rect x="9" y="-9" width="2" height="2" fill={skinColor} />
        )}
        {/* Toasted Golden Bun Maska on Plate */}
        <rect x="6" y="-6" width="10" height="1" fill="#F4E4C1" />
        <rect x="7" y="-5" width="8" height="1" fill="#C4A47C" />
        <rect x="7" y="-9" width="8" height="3" fill="#A67542" />
        <rect x="8" y="-9" width="6" height="2" fill="#E89B3C" />
        <rect x="9" y="-9" width="4" height="1" fill="#FFB868" />
        {/* Generous Amul Butter Maska Dollop */}
        <rect x="10" y="-10" width="3" height="1" fill="#F4E4C1" />
        <rect x="11" y="-9" width="2" height="1" fill="#FFB868" />
        <g className={steamClass}>
          <rect x="11" y="-13" width="1" height="2" fill="#F4E4C1" opacity="0.7" />
        </g>
      </g>
    );
  }

  if (order.kind === 'chai') {
    return (
      <g className={sipClass}>
        <rect x="5" y="-14" width="3" height="6" fill={jacketColor} />
        <rect x="6" y="-11" width="5" height="3" fill={jacketColor} />
        <rect x="6" y="-11" width="4" height="1" fill="#FFB868" opacity="0.22" />
        {mitten ? (
          <>
            <rect x="10" y="-12" width="2" height="3" fill="#F4E4C1" />
            <rect x="11" y="-13" width="2" height="3" fill="#885200" />
          </>
        ) : (
          <rect x="10" y="-13" width="2" height="3" fill={skinColor} />
        )}
        {/* Steaming Chai Glass / Kulhad */}
        <rect x="11" y="-16" width="4" height="1" fill={order.rim} />
        <rect x="11" y="-15" width="4" height="3" fill={order.liquid} />
        <rect x="12" y="-15" width="1" height="2" fill={order.highlight} />
        <rect x="11" y="-13" width="4" height="1" fill={order.shadow} />
        <rect x="11" y="-12" width="4" height="1" fill={order.base} />
        <g className={steamClass}>
          <rect x="12" y="-19" width="1" height="2" fill="#F4E4C1" opacity="0.75" />
          <rect x="13" y="-21" width="1" height="2" fill="#F4E4C1" opacity="0.45" />
        </g>
      </g>
    );
  }

  // Idle resting arm
  return (
    <g>
      <rect x="5" y="-13" width="3" height="8" fill={jacketColor} />
      <rect x="7" y="-12" width="1" height="6" fill="#FFB868" opacity="0.2" />
      {mitten ? (
        <>
          <rect x="5" y="-6" width="3" height="2" fill="#F4E4C1" />
          <rect x="5" y="-4" width="2" height="2" fill="#885200" />
        </>
      ) : (
        <rect x="4" y="-5" width="3" height="2" fill={skinColor} />
      )}
    </g>
  );
};

/* =========================================================
   PRESET 1: BEANIE HOODIE
   (Knit pom-pom beanie + neck headphones + hoodie drawstrings)
   ========================================================= */
interface PresetRenderProps {
  jacketColor: string;
  beanieColor: string;
  isClinking: boolean;
  clinkStretch: number;
  order: OrderVisual;
  anim: ReturnType<typeof getSeatAnimClasses>;
}

const BeanieHoodieLegs: React.FC<{ footTapClass: string }> = ({ footTapClass }) => (
  <g>
    {/* Back Leg & Boot */}
    <rect x="-7" y="-3" width="8" height="5" fill="#1D3549" />
    <rect x="-7" y="-3" width="7" height="1" fill="#32495E" />
    <rect x="-4" y="0" width="4" height="12" fill="#1D3549" />
    <rect x="-4" y="1" width="1" height="10" fill="#32495E" />
    <rect x="-4" y="11" width="6" height="2" fill="#C4A47C" />
    <rect x="-4" y="13" width="6" height="3" fill="#A67542" />
    <rect x="-4" y="13" width="3" height="2" fill="#E89B3C" />
    <rect x="-4" y="16" width="7" height="2" fill="#1A110C" />

    {/* Front Leg & Tapping Boot */}
    <rect x="-2" y="-3" width="9" height="5" fill="#1D3549" />
    <rect x="4" y="-2" width="4" height="13" fill="#1D3549" />
    <rect x="4" y="-2" width="1" height="11" fill="#32495E" />
    <g className={footTapClass}>
      <rect x="3" y="10" width="6" height="2" fill="#C4A47C" />
      <rect x="3" y="12" width="7" height="3" fill="#A67542" />
      <rect x="3" y="12" width="3" height="2" fill="#E89B3C" />
      <rect x="3" y="15" width="7" height="2" fill="#1A110C" />
    </g>
  </g>
);

const BeanieHoodieUpper: React.FC<PresetRenderProps> = ({
  jacketColor,
  beanieColor,
  isClinking,
  clinkStretch,
  order,
  anim,
}) => (
  <g>
    {/* Back Resting Arm */}
    <rect x="-9" y="-14" width="3" height="10" fill={jacketColor} />
    <rect x="-9" y="-14" width="3" height="10" fill="#1A110C" opacity="0.25" />
    <rect x="-9" y="-5" width="3" height="2" fill="#D49A6A" />

    {/* Pullover Hoodie Torso */}
    <rect x="-7" y="-15" width="14" height="15" fill={jacketColor} />
    <rect x="-7" y="-15" width="3" height="15" fill="#1A110C" opacity="0.26" />
    <rect x="6" y="-14" width="1" height="12" fill="#FFB868" opacity="0.24" />
    <rect x="-7" y="-2" width="14" height="2" fill="#1A110C" opacity="0.38" />

    {/* Kangaroo Pocket & Drawstrings */}
    <rect x="-4" y="-7" width="9" height="4" fill="#1A110C" opacity="0.24" />
    <rect x="-3" y="-7" width="7" height="1" fill="#F4E4C1" opacity="0.16" />
    <rect x="-2" y="-14" width="1" height="5" fill="#F4E4C1" />
    <rect x="3" y="-14" width="1" height="4" fill="#F4E4C1" />

    {/* Resting Hood & Neck Headphones */}
    <rect x="-7" y="-17" width="14" height="3" fill={jacketColor} />
    <rect x="-7" y="-17" width="14" height="1" fill="#F4E4C1" opacity="0.18" />
    <rect x="-5" y="-16" width="10" height="1" fill="#1A110C" />
    <rect x="-7" y="-16" width="3" height="4" fill="#1A110C" />
    <rect x="-6" y="-15" width="1" height="2" fill="#E89B3C" />
    <rect x="4" y="-16" width="3" height="4" fill="#1A110C" />
    <rect x="5" y="-15" width="1" height="2" fill="#E89B3C" />

    {/* Head with FM Beat Nod */}
    <g className={anim.nod}>
      <rect x="-2" y="-19" width="4" height="2" fill="#A67046" />
      <rect x="-5" y="-27" width="10" height="9" fill="#D49A6A" />
      <rect x="-5" y="-27" width="2" height="9" fill="#C48B5C" />
      <rect x="-4" y="-19" width="8" height="1" fill="#A67046" />
      <rect x="-6" y="-24" width="1" height="3" fill="#C48B5C" />

      {/* Hair Sideburns & Warm Cheek */}
      <rect x="-5" y="-27" width="2" height="3" fill="#261912" />
      <rect x="3" y="-27" width="2" height="1" fill="#261912" />
      <rect x="-1" y="-25" width="2" height="1" fill="#1A110C" />
      <rect x="3" y="-25" width="2" height="1" fill="#1A110C" />

      {/* Blinking Eyes */}
      <g className={anim.blink}>
        <rect x="-1" y="-24" width="2" height="2" fill="#1A110C" />
        <rect x="-1" y="-24" width="1" height="1" fill="#F4E4C1" />
        <rect x="3" y="-24" width="2" height="2" fill="#1A110C" />
        <rect x="3" y="-24" width="1" height="1" fill="#F4E4C1" />
      </g>
      <rect x="1" y="-22" width="1" height="1" fill="#A67046" />
      <rect x="0" y="-20" width="3" height="1" fill="#885200" />
      <rect x="-3" y="-22" width="2" height="1" fill="#E89B3C" opacity="0.35" />

      {/* Knit Pom-Pom Beanie */}
      <rect x="-2" y="-36" width="3" height="2" fill="#F4E4C1" />
      <rect x="-1" y="-36" width="1" height="1" fill="#FFB868" />
      <rect x="-4" y="-34" width="7" height="1" fill={beanieColor} />
      <rect x="-5" y="-33" width="10" height="4" fill={beanieColor} />
      <rect x="-5" y="-31" width="10" height="1" fill="#F4E4C1" opacity="0.82" />
      <rect x="-5" y="-33" width="2" height="4" fill="#1A110C" opacity="0.24" />
      <rect x="-6" y="-29" width="12" height="2" fill={beanieColor} />
      <rect x="-6" y="-29" width="12" height="1" fill="#FFB868" opacity="0.24" />
      <rect x="-4" y="-29" width="1" height="2" fill="#1A110C" opacity="0.22" />
      <rect x="0" y="-29" width="1" height="2" fill="#1A110C" opacity="0.22" />
      <rect x="3" y="-29" width="1" height="2" fill="#1A110C" opacity="0.22" />

      {/* Winter Breath Puff */}
      <g className="anim-breath-puff-right">
        <rect x="5" y="-21" width="2" height="1" fill="#F4E4C1" opacity="0.7" />
        <rect x="7" y="-22" width="2" height="2" fill="#F4E4C1" opacity="0.5" />
        <rect x="9" y="-23" width="2" height="1" fill="#8CC4DE" opacity="0.35" />
      </g>
    </g>

    {/* Front Arm + Chai / Bun Maska / Clink */}
    <FrontArmAndOrder
      jacketColor={jacketColor}
      skinColor="#D49A6A"
      isClinking={isClinking}
      clinkStretch={clinkStretch}
      order={order}
      sipClass={anim.sip}
      steamClass={anim.steam}
    />
  </g>
);

/* =========================================================
   PRESET 2: MUFFLER JACKET
   (Warm striped knit scarf + rugged quilted puffer + tousled hair)
   ========================================================= */
const MufflerJacketLegs: React.FC<{ footTapClass: string }> = ({ footTapClass }) => (
  <g>
    <rect x="-7" y="-3" width="9" height="5" fill="#1D3549" />
    <rect x="-7" y="-3" width="8" height="1" fill="#32495E" />
    <rect x="-2" y="0" width="4" height="12" fill="#1D3549" />
    <rect x="-2" y="1" width="1" height="10" fill="#32495E" />
    <rect x="-2" y="12" width="6" height="3" fill="#362419" />
    <rect x="-2" y="12" width="4" height="1" fill="#A67542" />
    <rect x="-2" y="15" width="7" height="2" fill="#1A110C" />

    <rect x="-1" y="-3" width="9" height="5" fill="#1D3549" />
    <rect x="5" y="-2" width="4" height="13" fill="#1D3549" />
    <rect x="5" y="-2" width="1" height="11" fill="#32495E" />
    <g className={footTapClass}>
      <rect x="5" y="11" width="6" height="3" fill="#362419" />
      <rect x="5" y="11" width="4" height="1" fill="#A67542" />
      <rect x="5" y="14" width="7" height="2" fill="#1A110C" />
    </g>
  </g>
);

const MufflerJacketUpper: React.FC<PresetRenderProps> = ({
  jacketColor,
  beanieColor,
  isClinking,
  clinkStretch,
  order,
  anim,
}) => (
  <g>
    {/* Back Resting Arm */}
    <rect x="-9" y="-13" width="3" height="10" fill={jacketColor} />
    <rect x="-9" y="-13" width="3" height="10" fill="#1A110C" opacity="0.25" />
    <rect x="-9" y="-4" width="3" height="2" fill="#1A110C" />

    {/* Rugged Quilted Puffer Torso */}
    <rect x="-7" y="-15" width="13" height="15" fill={jacketColor} />
    <rect x="-7" y="-15" width="3" height="15" fill="#1A110C" opacity="0.28" />
    <rect x="5" y="-14" width="1" height="12" fill="#FFB868" opacity="0.22" />
    <rect x="-7" y="-11" width="13" height="1" fill="#1A110C" opacity="0.28" />
    <rect x="-7" y="-7" width="13" height="1" fill="#1A110C" opacity="0.28" />
    <rect x="-7" y="-3" width="13" height="1" fill="#1A110C" opacity="0.28" />
    <rect x="-7" y="-2" width="13" height="2" fill="#1A110C" opacity="0.4" />
    {/* Zipper */}
    <rect x="2" y="-15" width="1" height="14" fill="#1A110C" opacity="0.65" />
    <rect x="3" y="-14" width="1" height="12" fill="#C4A47C" opacity="0.35" />
    <rect x="2" y="-13" width="1" height="2" fill="#E89B3C" />

    {/* Striped Warm Knit Muffler + Swaying Tail */}
    <rect x="-6" y="-18" width="11" height="4" fill={beanieColor} />
    <rect x="-5" y="-18" width="2" height="3" fill="#F4E4C1" />
    <rect x="-1" y="-18" width="2" height="3" fill="#E89B3C" />
    <rect x="3" y="-18" width="2" height="2" fill="#F4E4C1" />
    <rect x="-6" y="-15" width="11" height="1" fill="#1A110C" opacity="0.3" />
    <g className="anim-scarf-sway">
      <rect x="-7" y="-15" width="3" height="7" fill={beanieColor} />
      <rect x="-7" y="-14" width="3" height="1" fill="#F4E4C1" />
      <rect x="-7" y="-11" width="3" height="1" fill="#E89B3C" />
      <rect x="-7" y="-8" width="1" height="2" fill="#F4E4C1" />
      <rect x="-5" y="-8" width="1" height="2" fill="#F4E4C1" />
    </g>

    {/* Head with Tousled Cozy Winter Hair */}
    <g className={anim.nod}>
      <rect x="-3" y="-19" width="5" height="2" fill="#A67046" />
      <rect x="-5" y="-27" width="10" height="9" fill="#C48B5C" />
      <rect x="-5" y="-27" width="2" height="9" fill="#A67046" />
      <rect x="4" y="-25" width="1" height="5" fill="#D49A6A" />
      <rect x="-4" y="-19" width="8" height="1" fill="#A67046" />
      <rect x="-6" y="-24" width="1" height="3" fill="#C48B5C" />

      {/* Tousled Thick Hair */}
      <rect x="-5" y="-31" width="9" height="4" fill="#1A110C" />
      <rect x="-6" y="-29" width="2" height="5" fill="#1A110C" />
      <rect x="-4" y="-32" width="5" height="1" fill="#261912" />
      <rect x="2" y="-30" width="4" height="3" fill="#261912" />
      <rect x="-2" y="-30" width="3" height="1" fill="#362419" />

      {/* Brows & Blinking Eyes */}
      <rect x="-1" y="-25" width="2" height="1" fill="#1A110C" />
      <rect x="3" y="-25" width="2" height="1" fill="#1A110C" />
      <g className={anim.blink}>
        <rect x="-1" y="-24" width="1" height="2" fill="#1A110C" />
        <rect x="3" y="-24" width="1" height="2" fill="#1A110C" />
      </g>
      <rect x="1" y="-22" width="1" height="1" fill="#A67046" />
      <rect x="0" y="-20" width="3" height="1" fill="#885200" />
    </g>

    <FrontArmAndOrder
      jacketColor={jacketColor}
      skinColor="#C48B5C"
      isClinking={isClinking}
      clinkStretch={clinkStretch}
      order={order}
      sipClass={anim.sip}
      steamClass={anim.steam}
    />
  </g>
);

/* =========================================================
   PRESET 3: SHAWL & BERET
   (Wool beret + cozy draped knit shawl + mittens + cuffed boots)
   ========================================================= */
const ShawlBeretLegs: React.FC<{ footTapClass: string }> = ({ footTapClass }) => (
  <g>
    <rect x="-6" y="-3" width="8" height="5" fill="#1D3549" />
    <rect x="-6" y="-3" width="7" height="1" fill="#32495E" />
    <rect x="-3" y="0" width="4" height="10" fill="#1D3549" />
    <rect x="-3" y="1" width="1" height="8" fill="#32495E" />
    <rect x="-4" y="10" width="5" height="2" fill="#F4E4C1" />
    <rect x="-4" y="12" width="6" height="3" fill="#885200" />
    <rect x="-4" y="15" width="7" height="2" fill="#1A110C" />

    <rect x="-1" y="-3" width="9" height="5" fill="#1D3549" />
    <rect x="4" y="-1" width="4" height="10" fill="#1D3549" />
    <rect x="4" y="-1" width="1" height="9" fill="#32495E" />
    <g className={footTapClass}>
      <rect x="3" y="9" width="5" height="2" fill="#F4E4C1" />
      <rect x="3" y="11" width="6" height="3" fill="#885200" />
      <rect x="3" y="14" width="7" height="2" fill="#1A110C" />
    </g>
  </g>
);

const ShawlBeretUpper: React.FC<PresetRenderProps> = ({
  jacketColor,
  beanieColor,
  isClinking,
  clinkStretch,
  order,
  anim,
}) => (
  <g>
    {/* Back Resting Arm + Mitten */}
    <rect x="-8" y="-15" width="3" height="10" fill={jacketColor} />
    <rect x="-8" y="-15" width="3" height="10" fill="#1A110C" opacity="0.26" />
    <rect x="-8" y="-6" width="3" height="2" fill="#F4E4C1" />
    <rect x="-7" y="-4" width="2" height="2" fill="#885200" />

    {/* Oversized Knit Sweater */}
    <rect x="-7" y="-16" width="14" height="15" fill={jacketColor} />
    <rect x="-7" y="-2" width="15" height="2" fill={jacketColor} />
    <rect x="-7" y="-2" width="15" height="2" fill="#1A110C" opacity="0.32" />
    <rect x="-7" y="-16" width="3" height="14" fill="#1A110C" opacity="0.26" />
    <rect x="6" y="-15" width="1" height="12" fill="#FFB868" opacity="0.22" />
    <rect x="-3" y="-12" width="1" height="9" fill="#1A110C" opacity="0.18" />
    <rect x="1" y="-12" width="1" height="9" fill="#1A110C" opacity="0.18" />
    <rect x="2" y="-12" width="1" height="9" fill="#F4E4C1" opacity="0.14" />

    {/* Cozy Knit Shawl Wrap */}
    <rect x="-7" y="-18" width="13" height="3" fill="#C4A47C" />
    <rect x="-6" y="-18" width="11" height="2" fill="#F4E4C1" />
    <rect x="-3" y="-15" width="7" height="2" fill="#C4A47C" />
    <rect x="-1" y="-15" width="4" height="1" fill="#F4E4C1" />
    <rect x="0" y="-13" width="2" height="1" fill="#885200" />
    <rect x="-7" y="-16" width="13" height="1" fill="#1A110C" opacity="0.22" />

    {/* Head, Long Hair & Wool Beret */}
    <g className={anim.nod}>
      <rect x="-2" y="-20" width="4" height="2" fill="#A67046" />
      <rect x="-6" y="-28" width="3" height="9" fill="#1A110C" />
      <rect x="-5" y="-27" width="1" height="6" fill="#362419" />
      <rect x="-9" y="-27" width="3" height="4" fill="#1A110C" />
      <rect x="-8" y="-26" width="1" height="2" fill="#362419" />
      <rect x="-7" y="-26" width="1" height="2" fill="#E89B3C" />

      <rect x="-4" y="-29" width="9" height="10" fill="#D49A6A" />
      <rect x="-4" y="-28" width="2" height="9" fill="#C48B5C" />
      <rect x="-3" y="-20" width="7" height="1" fill="#A67046" />
      <rect x="3" y="-29" width="2" height="2" fill="#1A110C" />
      <rect x="-4" y="-29" width="5" height="2" fill="#1A110C" />
      <rect x="-4" y="-27" width="2" height="4" fill="#1A110C" />

      <rect x="2" y="-27" width="2" height="1" fill="#1A110C" />
      <rect x="-2" y="-27" width="2" height="1" fill="#1A110C" />
      <g className={anim.blink}>
        <rect x="3" y="-26" width="1" height="2" fill="#1A110C" />
        <rect x="-1" y="-26" width="1" height="2" fill="#1A110C" />
      </g>
      <rect x="-3" y="-23" width="2" height="1" fill="#E89B3C" opacity="0.55" />
      <rect x="4" y="-23" width="1" height="1" fill="#E89B3C" opacity="0.45" />
      <rect x="1" y="-24" width="1" height="1" fill="#C48B5C" />
      <rect x="1" y="-22" width="2" height="1" fill="#885200" />

      {/* Wool Beret */}
      <rect x="-2" y="-35" width="2" height="1" fill={beanieColor} />
      <rect x="-2" y="-35" width="2" height="1" fill="#1A110C" opacity="0.35" />
      <rect x="-6" y="-34" width="10" height="1" fill={beanieColor} />
      <rect x="-7" y="-33" width="12" height="3" fill={beanieColor} />
      <rect x="-5" y="-33" width="10" height="1" fill="#FFB868" opacity="0.22" />
      <rect x="-7" y="-33" width="3" height="3" fill="#1A110C" opacity="0.25" />
      <rect x="-5" y="-30" width="11" height="2" fill={beanieColor} />
      <rect x="-5" y="-30" width="11" height="1" fill="#1A110C" opacity="0.3" />
      <rect x="-3" y="-28" width="8" height="1" fill="#1A110C" opacity="0.2" />
    </g>

    <FrontArmAndOrder
      jacketColor={jacketColor}
      skinColor="#D49A6A"
      mitten
      isClinking={isClinking}
      clinkStretch={clinkStretch}
      order={order}
      sipClass={anim.sip}
      steamClass={anim.steam}
    />
  </g>
);

/* =========================================================
   PRESET 4: GLASSES & CAP
   (Backwards winter cap + wire-rims + phone glow + swinging sneakers)
   ========================================================= */
const GlassesCapLegs: React.FC = () => (
  <g>
    <rect x="-7" y="-3" width="6" height="5" fill="#1D3549" />
    <rect x="-6" y="-1" width="3" height="2" fill="#32495E" />
    <rect x="0" y="-3" width="6" height="5" fill="#1D3549" />
    <rect x="2" y="-1" width="3" height="2" fill="#32495E" />
    <rect x="-1" y="-2" width="1" height="4" fill="#1A110C" opacity="0.4" />

    <g className="anim-leg-swing">
      <rect x="-6" y="2" width="4" height="10" fill="#1D3549" />
      <rect x="-5" y="2" width="2" height="9" fill="#32495E" opacity="0.55" />
      <rect x="-6" y="10" width="4" height="1" fill="#1A110C" />
      <rect x="-7" y="12" width="6" height="3" fill="#261912" />
      <rect x="-6" y="12" width="3" height="2" fill="#E89B3C" />
      <rect x="-7" y="15" width="7" height="2" fill="#F4E4C1" />
      <rect x="-7" y="16" width="7" height="1" fill="#C4A47C" />
    </g>
    <g className="anim-leg-swing-alt">
      <rect x="1" y="2" width="4" height="10" fill="#1D3549" />
      <rect x="2" y="2" width="2" height="9" fill="#32495E" opacity="0.55" />
      <rect x="1" y="10" width="4" height="1" fill="#1A110C" />
      <rect x="1" y="12" width="6" height="3" fill="#261912" />
      <rect x="3" y="12" width="3" height="2" fill="#E89B3C" />
      <rect x="1" y="15" width="7" height="2" fill="#F4E4C1" />
      <rect x="1" y="16" width="7" height="1" fill="#C4A47C" />
    </g>
  </g>
);

const GlassesCapUpper: React.FC<PresetRenderProps> = ({
  jacketColor,
  beanieColor,
  isClinking,
  clinkStretch,
  order,
  anim,
}) => (
  <g>
    {/* Hoodie Torso */}
    <rect x="-7" y="-15" width="14" height="2" fill={jacketColor} />
    <rect x="-8" y="-14" width="16" height="13" fill={jacketColor} />
    <rect x="-8" y="-14" width="1" height="11" fill="#FFB868" opacity="0.22" />
    <rect x="6" y="-14" width="2" height="13" fill="#1A110C" opacity="0.28" />
    <rect x="-8" y="-3" width="16" height="2" fill="#1A110C" opacity="0.35" />

    {/* Resting Hood & Drawstrings */}
    <rect x="-9" y="-17" width="17" height="4" fill={jacketColor} />
    <rect x="-9" y="-17" width="17" height="1" fill="#F4E4C1" opacity="0.18" />
    <rect x="-8" y="-15" width="15" height="2" fill="#1A110C" opacity="0.3" />
    <rect x="-3" y="-16" width="6" height="2" fill="#1A110C" opacity="0.45" />
    <rect x="-3" y="-14" width="1" height="6" fill="#F4E4C1" />
    <rect x="2" y="-14" width="1" height="5" fill="#F4E4C1" />

    {/* Kangaroo Pocket */}
    <rect x="-5" y="-8" width="10" height="5" fill="#1A110C" opacity="0.25" />
    <rect x="-4" y="-8" width="8" height="1" fill="#F4E4C1" opacity="0.12" />

    {/* Back Arm + Glowing Smartphone */}
    <rect x="-10" y="-13" width="3" height="5" fill={jacketColor} />
    <rect x="-11" y="-9" width="3" height="3" fill={jacketColor} />
    <rect x="-11" y="-8" width="2" height="2" fill="#C48B5C" />
    <rect x="-12" y="-11" width="2" height="4" fill="#1A110C" />
    <g className="anim-phone-glow">
      <rect x="-11" y="-11" width="1" height="3" fill="#8CC4DE" />
      <rect x="-11" y="-14" width="5" height="6" fill="#8CC4DE" opacity="0.15" />
      <rect x="-10" y="-12" width="3" height="3" fill="#8CC4DE" opacity="0.22" />
    </g>

    {/* Head with Backwards Cap & Wire-Rim Glasses */}
    <g className={anim.nod}>
      <rect x="-2" y="-17" width="4" height="2" fill="#A67046" />
      <rect x="-5" y="-26" width="10" height="9" fill="#D49A6A" />
      <rect x="-4" y="-17" width="8" height="1" fill="#C48B5C" />
      <rect x="4" y="-25" width="1" height="8" fill="#C48B5C" />
      <rect x="-6" y="-23" width="1" height="3" fill="#C48B5C" />
      <rect x="0" y="-21" width="1" height="1" fill="#A67046" />
      <rect x="-1" y="-19" width="3" height="1" fill="#A67046" />

      {/* Hair */}
      <rect x="-5" y="-26" width="2" height="3" fill="#1A110C" />
      <rect x="-3" y="-27" width="2" height="2" fill="#1A110C" />
      <rect x="0" y="-27" width="3" height="2" fill="#1A110C" />
      <rect x="3" y="-26" width="2" height="2" fill="#261912" />

      {/* Backwards Winter Cap */}
      <rect x="-4" y="-32" width="8" height="1" fill={beanieColor} />
      <rect x="-5" y="-31" width="10" height="5" fill={beanieColor} />
      <rect x="-3" y="-31" width="5" height="1" fill="#F4E4C1" opacity="0.25" />
      <rect x="3" y="-31" width="2" height="5" fill="#1A110C" opacity="0.25" />
      <rect x="-2" y="-28" width="4" height="1" fill="#1A110C" opacity="0.4" />
      <rect x="-10" y="-28" width="5" height="2" fill={beanieColor} />
      <rect x="-9" y="-28" width="3" height="1" fill="#FFB868" opacity="0.2" />
      <rect x="-10" y="-27" width="5" height="1" fill="#1A110C" opacity="0.35" />

      {/* Blinking Eyes & Wire-Rim Glasses */}
      <g className={anim.blink}>
        <rect x="-3" y="-23" width="2" height="2" fill="#1A110C" />
        <rect x="-3" y="-23" width="1" height="1" fill="#F4E4C1" />
        <rect x="2" y="-23" width="2" height="2" fill="#1A110C" />
        <rect x="2" y="-23" width="1" height="1" fill="#F4E4C1" />
      </g>
      <rect x="-5" y="-23" width="1" height="1" fill="#C4A47C" />
      <rect x="0" y="-23" width="1" height="1" fill="#C4A47C" />
      <rect x="-4" y="-24" width="4" height="1" fill="#C4A47C" />
      <rect x="-4" y="-21" width="4" height="1" fill="#C4A47C" />
      <rect x="-4" y="-23" width="1" height="2" fill="#C4A47C" />
      <rect x="-1" y="-23" width="1" height="2" fill="#C4A47C" />
      <rect x="1" y="-24" width="4" height="1" fill="#C4A47C" />
      <rect x="1" y="-21" width="4" height="1" fill="#C4A47C" />
      <rect x="1" y="-23" width="1" height="2" fill="#C4A47C" />
      <rect x="4" y="-23" width="1" height="2" fill="#C4A47C" />
      <g className="anim-glasses-glint">
        <rect x="-3" y="-23" width="1" height="1" fill="#8CC4DE" />
        <rect x="2" y="-23" width="1" height="1" fill="#F4E4C1" />
      </g>

      {/* Winter Breath Puff */}
      <g className="anim-breath-puff-right">
        <rect x="3" y="-20" width="2" height="1" fill="#F4E4C1" opacity="0.7" />
        <rect x="5" y="-21" width="2" height="2" fill="#F4E4C1" opacity="0.55" />
        <rect x="7" y="-22" width="2" height="1" fill="#8CC4DE" opacity="0.35" />
      </g>
    </g>

    <FrontArmAndOrder
      jacketColor={jacketColor}
      skinColor="#D49A6A"
      isClinking={isClinking}
      clinkStretch={clinkStretch}
      order={order}
      sipClass={anim.sip}
      steamClass={anim.steam}
    />
  </g>
);

/* =========================================================
   SPEECH BUBBLE HELPER (MAX 26 CHARS, AUTO-FADING 4.2s)
   ========================================================= */
function formatBubbleLines(raw: string): string[] {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  const truncated = clean.length > 26 ? `${clean.slice(0, 24).trimEnd()}..` : clean;
  if (truncated.length <= 14) {
    return [truncated];
  }
  const mid = Math.ceil(truncated.length / 2);
  let splitIdx = truncated.lastIndexOf(' ', 14);
  if (splitIdx < 5) {
    splitIdx = truncated.indexOf(' ', mid - 2);
  }
  if (splitIdx > 0 && splitIdx <= 14 && truncated.length - splitIdx - 1 <= 14) {
    return [truncated.slice(0, splitIdx), truncated.slice(splitIdx + 1)];
  }
  return [truncated.slice(0, 13), truncated.slice(13)];
}

export interface CharacterSpeechBubbleProps {
  centerX: number;
  stoolTopY: number;
  text: string;
  isMe: boolean;
  liftOffset?: number;
}

export const CharacterSpeechBubble: React.FC<CharacterSpeechBubbleProps> = ({
  centerX,
  stoolTopY,
  text,
  isMe,
  liftOffset = 0,
}) => {
  const lines = formatBubbleLines(text);
  if (lines.length === 0) return null;

  const maxLineW = Math.max(...lines.map((line) => measurePixelText(line)));
  const boxW = Math.max(20, maxLineW + 6);
  const boxH = lines.length === 1 ? 9 : 16;
  const tailTipY = stoolTopY - 38;
  const boxBottomY = tailTipY - 2 - liftOffset;
  const boxTopY = boxBottomY - boxH;
  const boxX = Math.max(-20, Math.min(354 - boxW, Math.round(centerX - boxW / 2)));
  const tailX = Math.max(boxX + 3, Math.min(boxX + boxW - 5, centerX - 1));
  const accentColor = isMe ? '#E89B3C' : '#C4A47C';

  return (
    <g className="anim-speech-pop" pointerEvents="none">
      {/* Crisp Pixel Outline & Cream Speech Card */}
      <rect x={boxX} y={boxTopY - 1} width={boxW} height="1" fill="#1A110C" />
      <rect x={boxX - 1} y={boxTopY} width={boxW + 2} height={boxH} fill="#1A110C" />
      <rect x={boxX} y={boxBottomY} width={boxW} height="1" fill="#1A110C" />

      <rect x={boxX} y={boxTopY} width={boxW} height={boxH} fill="#F4E4C1" />
      <rect x={boxX} y={boxTopY} width={boxW} height="1" fill={accentColor} opacity="0.65" />
      <rect x={boxX} y={boxBottomY - 1} width={boxW} height="1" fill="#C4A47C" />

      {/* Connecting Tail */}
      <rect x={tailX - 1} y={boxBottomY} width="4" height={liftOffset + 1} fill="#1A110C" />
      <rect x={tailX} y={boxBottomY} width="2" height={liftOffset + 1} fill="#F4E4C1" />
      <rect x={tailX} y={tailTipY - 1} width="2" height="1" fill="#1A110C" />
      <rect x={tailX} y={tailTipY - 2} width="1" height="1" fill="#C4A47C" />

      {/* Pure-<rect> Pixel Text Lines */}
      {lines.map((line, idx) => (
        <PixelText
          key={idx}
          text={line}
          x={boxX + 3}
          y={boxTopY + 2 + idx * 7}
          fill="#1A110C"
        />
      ))}
    </g>
  );
};

/* =========================================================
   UNIFIED PIXEL CHARACTER COMPONENT
   ========================================================= */
export interface PixelCharacterProps {
  seat: Seat;
  centerX: number;
  stoolTopY: number;
  isMe: boolean;
  isClinking: boolean;
  isHovered: boolean;
  nowMs?: number;
  renderBubble?: boolean;
}

function truncateToPixelWidth(raw: string, maxWidth: number): string {
  if (measurePixelText(raw) <= maxWidth) return raw;
  let out = raw;
  while (out.length > 1 && measurePixelText(`${out}.`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.length < raw.length && measurePixelText(`${out}.`) <= maxWidth
    ? `${out}.`
    : out;
}

interface PixelCharacterBodyProps {
  presetId: CharacterPresetId;
  jacketColor: string;
  beanieColor: string;
  order: OrderVisual;
  isClinking: boolean;
  clinkStretch: number;
  anim: ReturnType<typeof getSeatAnimClasses>;
}

const PixelCharacterBody: React.FC<PixelCharacterBodyProps> = ({
  presetId,
  jacketColor,
  beanieColor,
  order,
  isClinking,
  clinkStretch,
  anim,
}) => (
  <>
    {/* Seated Legs & Footwear */}
    <g transform={anim.facingLeft ? 'scale(-1, 1)' : undefined}>
      {presetId === 'beanie_hoodie' && <BeanieHoodieLegs footTapClass={anim.footTap} />}
      {presetId === 'muffler_jacket' && <MufflerJacketLegs footTapClass={anim.footTap} />}
      {presetId === 'shawl_beret' && <ShawlBeretLegs footTapClass={anim.footTap} />}
      {presetId === 'glasses_cap' && <GlassesCapLegs />}
    </g>

    {/* Breathing / Clinking Upper Body */}
    <g className={anim.upperBody}>
      <g transform={anim.facingLeft ? 'scale(-1, 1)' : undefined}>
        {presetId === 'beanie_hoodie' && (
          <BeanieHoodieUpper
            jacketColor={jacketColor}
            beanieColor={beanieColor}
            isClinking={isClinking}
            clinkStretch={clinkStretch}
            order={order}
            anim={anim}
          />
        )}
        {presetId === 'muffler_jacket' && (
          <MufflerJacketUpper
            jacketColor={jacketColor}
            beanieColor={beanieColor}
            isClinking={isClinking}
            clinkStretch={clinkStretch}
            order={order}
            anim={anim}
          />
        )}
        {presetId === 'shawl_beret' && (
          <ShawlBeretUpper
            jacketColor={jacketColor}
            beanieColor={beanieColor}
            isClinking={isClinking}
            clinkStretch={clinkStretch}
            order={order}
            anim={anim}
          />
        )}
        {presetId === 'glasses_cap' && (
          <GlassesCapUpper
            jacketColor={jacketColor}
            beanieColor={beanieColor}
            isClinking={isClinking}
            clinkStretch={clinkStretch}
            order={order}
            anim={anim}
          />
        )}
      </g>
    </g>
  </>
);

export const PixelCharacter: React.FC<PixelCharacterProps> = ({
  seat,
  centerX,
  stoolTopY,
  isMe,
  isClinking,
  isHovered,
  nowMs = 0,
  renderBubble = false,
}) => {
  const presetId: CharacterPresetId = seat.presetId || 'beanie_hoodie';
  const jacketColor = seat.jacketColor || '#32495E';
  const beanieColor = seat.beanieColor || getDefaultBeanieColor(presetId);
  const order = getOrderVisual(seat.chaiType);
  const anim = getSeatAnimClasses(seat.id, isClinking);
  const clinkStretch = seat.id === 3 || seat.id === 4 ? 4 : 0;

  const isSpeaking = Boolean(
    renderBubble &&
      seat.lastBubbleText &&
      seat.lastBubbleText.trim() &&
      nowMs - (seat.lastBubbleAtMs || 0) < 4200
  );

  // Nametag Badge Calculation (placed cleanly below all 4 stools at y = 173)
  const rawName = seat.name?.trim() || (isMe ? 'YOU' : seat.isAmbient ? 'REGULAR' : 'GUEST');
  const badgeLabel =
    isMe && isHovered
      ? 'STAND UP'
      : truncateToPixelWidth(rawName, 31);
  const labelWidth = measurePixelText(badgeLabel);
  const showMeDot = isMe && !isHovered;
  const badgeW =
    isMe && isHovered
      ? Math.max(36, labelWidth + 8)
      : Math.max(26, Math.min(42, labelWidth + (showMeDot ? 11 : 8)));
  const badgeX = Math.round(centerX - badgeW / 2);
  const badgeY = 173;
  const badgeAccent = isMe ? (isHovered ? '#FFB868' : '#4DE082') : isHovered ? '#E89B3C' : '#A67542';
  const badgeTextColor = isMe ? (isHovered ? '#FFB868' : '#FFB868') : '#F4E4C1';

  return (
    <g id={`seat-${seat.id}-character`}>
      {/* Anchored Character Art */}
      <g transform={`translate(${centerX}, ${stoolTopY})`}>
        <PixelCharacterBody
          presetId={presetId}
          jacketColor={jacketColor}
          beanieColor={beanieColor}
          order={order}
          isClinking={isClinking}
          clinkStretch={clinkStretch}
          anim={anim}
        />
      </g>

      {/* Crisp Pure-<rect> Pixel Nametag Badge under Occupied Stool */}
      <g id={`seat-${seat.id}-nametag`}>
        <rect x={badgeX} y={badgeY} width={badgeW} height="9" fill="#1A110C" opacity="0.95" />
        <rect x={badgeX} y={badgeY} width={badgeW} height="1" fill={badgeAccent} />
        <rect x={badgeX} y={badgeY + 8} width={badgeW} height="1" fill="#261912" />
        {showMeDot && (
          <rect x={badgeX + 2} y={badgeY + 3} width="2" height="3" fill="#4DE082" />
        )}
        <PixelText
          text={badgeLabel}
          x={showMeDot ? centerX + 2 : centerX}
          y={badgeY + 2}
          fill={badgeTextColor}
          align="center"
        />
      </g>

      {/* Optional inline speech bubble when used standalone */}
      {isSpeaking && seat.lastBubbleText && (
        <CharacterSpeechBubble
          centerX={centerX}
          stoolTopY={stoolTopY}
          text={seat.lastBubbleText}
          isMe={isMe}
        />
      )}
    </g>
  );
};

/* =========================================================
   STANDALONE LIVE CHARACTER PREVIEW (FOR JOIN MODAL)
   ========================================================= */
export interface PixelCharacterPreviewProps {
  seatId: SeatId;
  nickname: string;
  presetId: CharacterPresetId;
  jacketColor: string;
  beanieColor?: string;
}

export const PixelCharacterPreview: React.FC<PixelCharacterPreviewProps> = ({
  seatId,
  nickname,
  presetId,
  jacketColor,
  beanieColor,
}) => {
  const resolvedBeanie = beanieColor || getDefaultBeanieColor(presetId);
  const anim = getSeatAnimClasses(seatId, false);
  const order = getOrderVisual('Adrak Chai');
  const displayName = truncateToPixelWidth(nickname.trim() || 'YOU', 34);
  const labelWidth = measurePixelText(displayName);
  const badgeW = Math.max(28, Math.min(46, labelWidth + 11));
  const badgeX = Math.round(-badgeW / 2);

  return (
    <svg
      viewBox="-27 -38 54 66"
      shapeRendering="crispEdges"
      className="w-full h-full block select-none"
      aria-label={`Live preview of ${nickname || 'character'} in ${presetId}`}
    >
      {/* Night Sky & Stars Backdrop */}
      <rect x="-27" y="-38" width="54" height="66" fill="#0B1622" />
      <g fill="#C4A47C" opacity="0.65">
        <rect x="-21" y="-32" width="1" height="1" />
        <rect x="17" y="-34" width="1" height="1" />
        <rect x="20" y="-21" width="1" height="1" />
        <rect x="-18" y="-17" width="1" height="1" />
      </g>
      {/* Warm Stall Spill Floor */}
      <rect x="-27" y="1" width="54" height="27" fill="#17100C" />
      <rect x="-27" y="1" width="54" height="1" fill="#362419" />
      <rect x="-19" y="14" width="38" height="3" fill="#261912" />

      {/* Wooden Stool */}
      <rect x="-10" y="0" width="20" height="4" fill="#A67542" />
      <rect x="-10" y="0" width="20" height="1" fill="#E89B3C" opacity="0.7" />
      <rect x="-8" y="4" width="4" height="12" fill="#885200" />
      <rect x="4" y="4" width="4" height="12" fill="#885200" />
      <rect x="-4" y="9" width="8" height="2" fill="#673D00" />

      {/* Selected Character Sprite */}
      <PixelCharacterBody
        presetId={presetId}
        jacketColor={jacketColor}
        beanieColor={resolvedBeanie}
        order={order}
        isClinking={false}
        clinkStretch={0}
        anim={anim}
      />

      {/* Live Nametag Badge */}
      <rect x={badgeX} y="18" width={badgeW} height="9" fill="#1A110C" />
      <rect x={badgeX} y="18" width={badgeW} height="1" fill="#4DE082" />
      <rect x={badgeX + 2} y="21" width="2" height="3" fill="#4DE082" />
      <PixelText text={displayName} x={2} y={20} fill="#FFB868" align="center" />
    </svg>
  );
};

/* =========================================================
   EMPTY SEAT TRIGGER (PURE <rect> PIXEL-LOCKED + [SIT HERE])
   ========================================================= */
export interface EmptySeatTriggerProps {
  centerX: number;
  baseY: number;
  isHovered: boolean;
}

export const EmptySeatTrigger: React.FC<EmptySeatTriggerProps> = ({
  centerX,
  baseY,
  isHovered,
}) => {
  // Compact 32px wide badge (-16..+15) so adjacent stools (36px center-to-center) keep a clean 4px air gap
  const borderColor = isHovered ? '#FFB868' : '#E89B3C';
  const textColor = isHovered ? '#FFB868' : '#F4E4C1';

  return (
    <g transform={`translate(${centerX}, ${baseY})`}>
      <g className="anim-sit-pulse">
        <rect x="-16" y="-13" width="32" height="11" fill="#1A110C" />
        <rect x="-15" y="-12" width="30" height="9" fill="#261912" />
        <rect x="-15" y="-13" width="30" height="1" fill={borderColor} />
        <rect x="-15" y="-3" width="30" height="1" fill={borderColor} />
        <rect x="-16" y="-12" width="1" height="9" fill={borderColor} />
        <rect x="15" y="-12" width="1" height="9" fill={borderColor} />
        <rect x="-1" y="-2" width="2" height="1" fill={borderColor} />

        {/* Crisp 3x5 Pixel-Bitmap "SIT HERE" centered inside 32px plaque */}
        <g fill={textColor}>
          {/* S */}
          <rect x="-13" y="-10" width="3" height="1" />
          <rect x="-13" y="-9" width="1" height="1" />
          <rect x="-13" y="-8" width="3" height="1" />
          <rect x="-11" y="-7" width="1" height="1" />
          <rect x="-13" y="-6" width="3" height="1" />
          {/* I */}
          <rect x="-9" y="-10" width="1" height="5" />
          {/* T */}
          <rect x="-7" y="-10" width="3" height="1" />
          <rect x="-6" y="-9" width="1" height="4" />
          {/* H */}
          <rect x="-2" y="-10" width="1" height="5" />
          <rect x="0" y="-10" width="1" height="5" />
          <rect x="-1" y="-8" width="1" height="1" />
          {/* E */}
          <rect x="2" y="-10" width="1" height="5" />
          <rect x="3" y="-10" width="2" height="1" />
          <rect x="3" y="-8" width="1" height="1" />
          <rect x="3" y="-6" width="2" height="1" />
          {/* R */}
          <rect x="6" y="-10" width="1" height="5" />
          <rect x="7" y="-10" width="2" height="1" />
          <rect x="8" y="-9" width="1" height="1" />
          <rect x="7" y="-8" width="1" height="1" />
          <rect x="8" y="-7" width="1" height="2" />
          {/* E */}
          <rect x="10" y="-10" width="1" height="5" />
          <rect x="11" y="-10" width="2" height="1" />
          <rect x="11" y="-8" width="1" height="1" />
          <rect x="11" y="-6" width="2" height="1" />
        </g>

        {/* Golden + Crosshair */}
        <rect x="-2" y="0" width="4" height="10" fill="#1A110C" opacity="0.85" />
        <rect x="-5" y="3" width="10" height="4" fill="#1A110C" opacity="0.85" />
        <rect x="-1" y="1" width="2" height="8" fill={isHovered ? '#F4E4C1' : '#FFB868'} />
        <rect x="-4" y="4" width="8" height="2" fill={isHovered ? '#F4E4C1' : '#FFB868'} />
        <rect x="-1" y="4" width="2" height="2" fill="#F4E4C1" />
      </g>
    </g>
  );
};
