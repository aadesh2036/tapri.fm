import React from 'react';

export interface PixelBhaiyaProps {
  isBhaiyaTyping: boolean;
  isPouring: boolean;
  isClinking: boolean;
}

export const PixelBhaiya: React.FC<PixelBhaiyaProps> = ({
  isBhaiyaTyping,
  isPouring,
  isClinking,
}) => {
  return (
    <g id="bhaiya-sprite" transform="translate(108, 64)">
      <g
        className={
          isPouring
            ? 'bhaiya-pour-active'
            : isClinking
              ? 'anim-bhaiya-clink'
              : 'anim-bhaiya-breathe'
        }
      >
        {/* --- HEAD & FOLDED AMBER PAGDI (world y=64..81) --- */}
        <g className={isPouring ? undefined : 'anim-bhaiya-nod'}>
          {/* Pagdi (Turban) with highlight rim, V-folds & tail */}
          <rect x="10" y="0" width="9" height="1" fill="#FFB868" />
          <rect x="9" y="1" width="11" height="1" fill="#E89B3C" />
          <rect x="10" y="1" width="5" height="1" fill="#FFB868" />
          <rect x="18" y="1" width="2" height="1" fill="#885200" />
          <rect x="8" y="2" width="13" height="2" fill="#E89B3C" />
          <rect x="9" y="2" width="3" height="1" fill="#FFB868" />
          <rect x="13" y="2" width="2" height="1" fill="#885200" />
          <rect x="16" y="2" width="2" height="1" fill="#FFB868" />
          <rect x="19" y="2" width="2" height="2" fill="#885200" />
          <rect x="8" y="3" width="2" height="2" fill="#FFB868" />
          <rect x="12" y="3" width="2" height="1" fill="#885200" />
          <rect x="15" y="3" width="3" height="1" fill="#FFB868" />
          <rect x="8" y="4" width="13" height="1" fill="#E89B3C" />
          <rect x="11" y="4" width="2" height="1" fill="#885200" />
          <rect x="19" y="4" width="2" height="1" fill="#885200" />
          <rect x="8" y="5" width="13" height="1" fill="#885200" />
          <rect x="9" y="5" width="3" height="1" fill="#E89B3C" />
          <rect x="13" y="5" width="3" height="1" fill="#E89B3C" />

          {/* Pagdi tail fold (shamla) */}
          <rect x="21" y="4" width="1" height="6" fill="#E89B3C" />
          <rect x="22" y="5" width="1" height="4" fill="#885200" />
          <rect x="21" y="9" width="1" height="1" fill="#FFB868" />
          <rect x="20" y="6" width="1" height="2" fill="#1A110C" />

          {/* Clear Warm Face, Cheek Contour & Ear */}
          <rect x="8" y="6" width="12" height="8" fill="#D49A6A" />
          <rect x="18" y="6" width="2" height="7" fill="#C48B5C" />
          <rect x="8" y="6" width="11" height="1" fill="#C48B5C" />
          <rect x="20" y="7" width="1" height="3" fill="#C48B5C" />
          <rect x="20" y="8" width="1" height="1" fill="#A67046" />

          {/* Expressive Salt-and-Pepper Eyebrows */}
          <rect x="9" y="7" width="3" height="1" fill="#1A110C" />
          <rect x="11" y="7" width="1" height="1" fill="#C4A47C" />
          <rect x="15" y="7" width="3" height="1" fill="#1A110C" />
          <rect x="16" y="7" width="1" height="1" fill="#C4A47C" />

          {/* Closed-eyelid base revealed during blink */}
          <rect x="9" y="9" width="2" height="1" fill="#A67046" />
          <rect x="15" y="9" width="2" height="1" fill="#A67046" />

          {/* Clear Warm Expressive 2x2 Eyes (sclera + dark iris) */}
          <g className="anim-blink-bhaiya">
            <rect x="9" y="8" width="1" height="2" fill="#F4E4C1" />
            <rect x="10" y="8" width="1" height="2" fill="#1A110C" />
            <rect x="15" y="8" width="1" height="2" fill="#F4E4C1" />
            <rect x="16" y="8" width="1" height="2" fill="#1A110C" />
          </g>

          {/* Warm Cheek Highlights & Clear Nose */}
          <rect x="8" y="10" width="2" height="1" fill="#E89B3C" opacity="0.4" />
          <rect x="17" y="10" width="2" height="1" fill="#E89B3C" opacity="0.35" />
          <rect x="12" y="9" width="2" height="2" fill="#C48B5C" />
          <rect x="13" y="10" width="1" height="1" fill="#A67046" />

          {/* Classic Twirled Tapriwala Mustache */}
          <rect x="10" y="11" width="7" height="1" fill="#1A110C" />
          <rect x="12" y="11" width="1" height="1" fill="#C4A47C" />
          <rect x="15" y="11" width="1" height="1" fill="#C4A47C" />
          <rect x="9" y="12" width="2" height="1" fill="#1A110C" />
          <rect x="16" y="12" width="2" height="1" fill="#1A110C" />

          {/* Friendly Warm Smile & Speaking Jaw Animation */}
          <g className={isBhaiyaTyping ? 'anim-bhaiya-speak' : undefined}>
            <rect x="11" y="12" width="5" height="1" fill="#885200" />
            <rect x="12" y="12" width="3" height="1" fill="#F4E4C1" />
            {isBhaiyaTyping && <rect x="12" y="13" width="3" height="1" fill="#362419" />}
          </g>

          {/* Neatly Trimmed Salt-and-Pepper Beard */}
          <g className={isBhaiyaTyping ? 'anim-bhaiya-speak' : undefined}>
            <rect x="9" y="13" width="10" height="1" fill="#1A110C" />
            <rect x="10" y="13" width="1" height="1" fill="#C4A47C" />
            <rect x="16" y="13" width="1" height="1" fill="#C4A47C" />
            <rect x="9" y="14" width="9" height="1" fill="#1A110C" />
            <rect x="11" y="14" width="1" height="1" fill="#C4A47C" />
            <rect x="14" y="14" width="1" height="1" fill="#C4A47C" />
            <rect x="10" y="15" width="7" height="1" fill="#1A110C" />
            <rect x="12" y="15" width="1" height="1" fill="#C4A47C" />
            <rect x="15" y="15" width="1" height="1" fill="#C4A47C" />
            <rect x="11" y="16" width="5" height="1" fill="#1A110C" />
            <rect x="12" y="17" width="4" height="1" fill="#A67046" />
          </g>
        </g>

        {/* --- TORSO: SWEATER-VEST (#362419) OVER CREAM KURTA (#F4E4C1) --- */}
        <rect x="7" y="18" width="14" height="4" fill="#362419" />
        <rect x="8" y="20" width="12" height="16" fill="#362419" />
        <rect x="11" y="18" width="6" height="3" fill="#F4E4C1" />
        <rect x="12" y="21" width="4" height="2" fill="#F4E4C1" />
        <rect x="13" y="23" width="2" height="2" fill="#F4E4C1" />
        <rect x="11" y="18" width="1" height="3" fill="#C4A47C" />
        <rect x="16" y="18" width="1" height="3" fill="#C4A47C" />
        <rect x="13" y="20" width="1" height="1" fill="#885200" />
        <rect x="13" y="22" width="1" height="1" fill="#885200" />

        {/* Sweater-vest knit ribs & hem */}
        <rect x="8" y="20" width="1" height="15" fill="#A67542" />
        <rect x="10" y="23" width="1" height="12" fill="#261912" />
        <rect x="16" y="23" width="1" height="12" fill="#261912" />
        <rect x="19" y="20" width="1" height="16" fill="#261912" />
        <rect x="8" y="35" width="12" height="2" fill="#261912" />
        <rect x="8" y="37" width="12" height="1" fill="#F4E4C1" />
        <rect x="17" y="37" width="3" height="1" fill="#C4A47C" />

        {/* Folded Red-Ochre Gamcha draped on right shoulder */}
        <rect x="17" y="18" width="4" height="4" fill="#A94438" />
        <rect x="18" y="18" width="2" height="1" fill="#E89B3C" />
        <rect x="17" y="22" width="4" height="11" fill="#A94438" />
        <rect x="20" y="20" width="1" height="13" fill="#885200" />
        <rect x="17" y="23" width="1" height="9" fill="#E89B3C" />
        <rect x="17" y="30" width="4" height="1" fill="#F4E4C1" />
        <rect x="17" y="31" width="4" height="1" fill="#E89B3C" />
        <rect x="17" y="33" width="1" height="1" fill="#F4E4C1" />
        <rect x="18" y="33" width="1" height="1" fill="#885200" />
        <rect x="19" y="33" width="1" height="1" fill="#F4E4C1" />

        {/* --- RIGHT ARM (clinking cheer / speaking gesture / resting) --- */}
        {isClinking ? (
          <g>
            <rect x="21" y="20" width="2" height="5" fill="#F4E4C1" />
            <rect x="22" y="16" width="2" height="5" fill="#F4E4C1" />
            <rect x="22" y="13" width="2" height="3" fill="#D49A6A" />
            {/* Tiny Raised Cheer Chai Cup */}
            <rect x="23" y="9" width="3" height="1" fill="#F4E4C1" />
            <rect x="23" y="10" width="3" height="2" fill="#E89B3C" />
            <rect x="23" y="12" width="3" height="1" fill="#885200" />
            <rect x="24" y="7" width="1" height="1" fill="#FFB868" />
          </g>
        ) : isBhaiyaTyping ? (
          <g className="anim-bhaiya-speak">
            <rect x="20" y="20" width="3" height="7" fill="#F4E4C1" />
            <rect x="22" y="22" width="3" height="3" fill="#F4E4C1" />
            <rect x="24" y="20" width="3" height="3" fill="#D49A6A" />
            <rect x="25" y="19" width="1" height="1" fill="#C48B5C" />
          </g>
        ) : (
          <g>
            <rect x="20" y="20" width="2" height="12" fill="#F4E4C1" />
            <rect x="22" y="21" width="1" height="11" fill="#C4A47C" />
            <rect x="20" y="32" width="3" height="4" fill="#D49A6A" />
            <rect x="22" y="33" width="1" height="3" fill="#C48B5C" />
          </g>
        )}

        {/* --- LEFT ARM & KETTLE CHOREOGRAPHY --- */}
        {isPouring ? (
          <g className="anim-bhaiya-pour-arm">
            <rect x="4" y="19" width="4" height="4" fill="#F4E4C1" />
            <rect x="4" y="22" width="4" height="1" fill="#C4A47C" />
            <rect x="-4" y="21" width="8" height="3" fill="#F4E4C1" />
            <rect x="-4" y="23" width="8" height="1" fill="#C4A47C" />
            <rect x="-11" y="21" width="7" height="2" fill="#D49A6A" />
            <rect x="-13" y="21" width="3" height="3" fill="#C48B5C" />
            {/* Long-handled tapri ladle */}
            <rect x="-18" y="21" width="6" height="1" fill="#C4A47C" />
            <rect x="-25" y="20" width="7" height="1" fill="#F4E4C1" />
            <rect x="-32" y="19" width="7" height="1" fill="#C4A47C" />
            {/* Tilted pouring ladle bowl */}
            <rect x="-37" y="18" width="5" height="1" fill="#F4E4C1" />
            <rect x="-39" y="19" width="7" height="3" fill="#32495E" />
            <rect x="-38" y="22" width="5" height="1" fill="#1A110C" />
            <rect x="-40" y="21" width="2" height="2" fill="#E89B3C" />
            <rect x="-40" y="21" width="1" height="1" fill="#FFB868" />
          </g>
        ) : (
          <g className="anim-bhaiya-stir">
            <rect x="5" y="20" width="3" height="5" fill="#F4E4C1" />
            <rect x="5" y="24" width="3" height="1" fill="#C4A47C" />
            <rect x="-3" y="23" width="8" height="3" fill="#F4E4C1" />
            <rect x="-3" y="25" width="8" height="1" fill="#C4A47C" />
            <rect x="-11" y="24" width="8" height="2" fill="#D49A6A" />
            <rect x="-13" y="24" width="3" height="3" fill="#C48B5C" />
            {/* Stirring ladle handle & bowl inside kettle */}
            <rect x="-17" y="22" width="5" height="1" fill="#C4A47C" />
            <rect x="-21" y="20" width="5" height="1" fill="#F4E4C1" />
            <rect x="-25" y="18" width="5" height="1" fill="#C4A47C" />
            <rect x="-26" y="18" width="2" height="3" fill="#32495E" />
            <rect x="-25" y="20" width="1" height="1" fill="#E89B3C" />
          </g>
        )}
      </g>

      {/* --- TYPING / SPEAKING PIXEL SPEECH BUBBLE --- */}
      {isBhaiyaTyping && (
        <g transform="translate(21, -1)" className="anim-speech-pop">
          <rect x="3" y="0" width="15" height="1" fill="#1A110C" />
          <rect x="2" y="1" width="17" height="7" fill="#1A110C" />
          <rect x="3" y="8" width="15" height="1" fill="#1A110C" />
          <rect x="1" y="5" width="2" height="2" fill="#1A110C" />
          <rect x="0" y="6" width="2" height="1" fill="#1A110C" />
          <rect x="3" y="1" width="15" height="7" fill="#F4E4C1" />
          <rect x="3" y="7" width="15" height="1" fill="#C4A47C" />
          <rect x="2" y="5" width="1" height="1" fill="#F4E4C1" />
          <g className="anim-typing-dots">
            <rect x="5" y="4" width="2" height="2" fill="#1A110C" />
            <rect x="9" y="4" width="2" height="2" fill="#1A110C" />
            <rect x="13" y="4" width="2" height="2" fill="#1A110C" />
          </g>
        </g>
      )}
    </g>
  );
};
