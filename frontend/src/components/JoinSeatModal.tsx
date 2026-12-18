import React, { useEffect, useRef, useState } from 'react';
import {
  CHARACTER_PRESETS,
  CharacterPresetId,
  JACKET_COLORS,
  SeatId,
} from '../../../shared/protocol';
import { PixelCharacterPreview } from './pixel/PixelCharacters';

interface JoinSeatModalProps {
  seatId: SeatId;
  initialNickname?: string;
  isVerifiedAuth?: boolean;
  onConfirm: (
    name: string,
    presetId: CharacterPresetId,
    jacketColor: string
  ) => void;
  onClose: () => void;
}

const NICKNAME_REGEX = /^[a-zA-Z0-9 _-]{2,18}$/;

function validateNickname(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2) {
    return 'Nickname must be at least 2 characters.';
  }
  if (trimmed.length > 18) {
    return 'Nickname must be 18 characters or fewer.';
  }
  if (!NICKNAME_REGEX.test(trimmed)) {
    return 'Use only letters, numbers, spaces, underscores (_) or hyphens (-).';
  }
  return null;
}

export const JoinSeatModal: React.FC<JoinSeatModalProps> = ({
  seatId,
  initialNickname = 'NightOwl',
  isVerifiedAuth = false,
  onConfirm,
  onClose,
}) => {
  const safeInitial = NICKNAME_REGEX.test(initialNickname.trim())
    ? initialNickname.trim()
    : 'NightOwl';
  const [nickname, setNickname] = useState<string>(safeInitial);
  const [error, setError] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<CharacterPresetId>(
    CHARACTER_PRESETS[0].id
  );
  const [selectedColor, setSelectedColor] = useState<string>(
    JACKET_COLORS[0].hex
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const handleNicknameChange = (value: string) => {
    setNickname(value);
    if (error !== null) {
      setError(validateNickname(value));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateNickname(nickname);
    if (validationError) {
      setError(validationError);
      inputRef.current?.focus();
      return;
    }
    setError(null);
    onConfirm(nickname.trim(), selectedPreset, selectedColor);
  };

  const selectedPresetMeta =
    CHARACTER_PRESETS.find((p) => p.id === selectedPreset) ?? CHARACTER_PRESETS[0];
  const selectedColorMeta =
    JACKET_COLORS.find((c) => c.hex === selectedColor) ?? JACKET_COLORS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-seat-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#080d16]/78 backdrop-blur-[2px] p-3 sm:p-gutter-lg"
    >
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto modern-scroll rounded-xl bg-[#140D0A] border border-outline-bright/65 shadow-[0_16px_46px_rgba(0,0,0,0.9)] p-4 sm:p-gutter-lg">
        <div className="flex items-center justify-between border-b border-outline/30 pb-gutter-sm mb-gutter-md">
          <h2
            id="join-seat-title"
            className="font-modern font-semibold text-headline-sm text-primary uppercase tracking-wider"
          >
            Sit on Stool #{seatId}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="font-modern text-body-md text-muted-gold hover:text-primary px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col md:flex-row gap-gutter-lg items-stretch">
          {/* Live Animated 16-bit Character Preview */}
          <div
            data-testid="character-live-preview"
            className="shrink-0 w-full md:w-[190px] flex flex-row md:flex-col items-center justify-between md:justify-center gap-3 rounded-xl bg-[#0B1622] border border-outline/40 p-3"
          >
            <div className="w-24 h-28 sm:w-28 sm:h-32 md:w-36 md:h-40 shrink-0 rounded-lg overflow-hidden border border-outline/25 bg-[#08101A]">
              <PixelCharacterPreview
                seatId={seatId}
                nickname={nickname}
                presetId={selectedPreset}
                jacketColor={selectedColor}
                beanieColor={selectedPresetMeta.defaultBeanieColor}
              />
            </div>

            <div className="flex-1 md:flex-initial text-left md:text-center min-w-0">
              <p className="font-modern text-[10px] uppercase tracking-widest text-primary/90 font-semibold">
                Live Preview
              </p>
              <p className="font-modern text-[13px] font-semibold text-on-surface mt-0.5 truncate">
                {nickname.trim() || 'NightOwl'}
              </p>
              <p className="font-modern text-[11px] text-muted-gold mt-0.5">
                {selectedPresetMeta.label} • {selectedColorMeta.label}
              </p>
              <p className="font-modern text-[10px] text-muted-gold/75 mt-1 hidden md:block">
                Steaming Adrak Chai ready on Stool #{seatId}
              </p>
            </div>
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-gutter-md justify-between">
          <div>
            <label
              htmlFor="tapri-nickname"
              className="block font-modern text-body-sm font-medium text-muted-gold mb-gutter-xs"
            >
              Nickname
            </label>
            <input
              ref={inputRef}
              id="tapri-nickname"
              type="text"
              value={nickname}
              readOnly={isVerifiedAuth}
              onChange={(e) => {
                if (!isVerifiedAuth) handleNicknameChange(e.target.value);
              }}
              maxLength={18}
              autoFocus={!isVerifiedAuth}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'tapri-nickname-error' : 'tapri-nickname-hint'}
              placeholder="Enter nickname..."
              className={`w-full bg-transparent border-b py-1.5 font-modern text-body-md outline-none transition-colors ${
                isVerifiedAuth
                  ? 'border-outline/40 text-primary cursor-not-allowed'
                  : error
                    ? 'border-[#E85D4A] text-on-surface focus:border-[#E85D4A]'
                    : 'border-outline/60 text-on-surface focus:border-outline-bright'
              }`}
            />
            {error ? (
              <p
                id="tapri-nickname-error"
                role="alert"
                className="mt-1.5 font-modern text-[11px] font-medium text-[#E85D4A]"
              >
                {error}
              </p>
            ) : (
              <p
                id="tapri-nickname-hint"
                className="mt-1.5 font-modern text-[10px] text-muted-gold/75"
              >
                {isVerifiedAuth
                  ? `Signed in as verified Tapri Pass handle @${nickname}`
                  : '2–18 chars: letters, numbers, spaces, _ or -'}
              </p>
            )}
          </div>

          <div>
            <span className="block font-modern text-body-sm font-medium text-muted-gold mb-gutter-sm">
              Character Preset
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
              {CHARACTER_PRESETS.map((preset) => {
                const isSelected = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPreset(preset.id)}
                    aria-pressed={isSelected}
                    className={`flex flex-col items-start text-left rounded-lg px-gutter-sm py-2 border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
                      isSelected
                        ? 'bg-surface-container border-outline-bright text-primary'
                        : 'bg-transparent border-outline/30 text-on-surface hover:border-outline/70'
                    }`}
                  >
                    <div className="flex items-center gap-gutter-xs w-full">
                      <span
                        className="inline-block w-2.5 h-2.5 shrink-0 border border-surface-inset"
                        style={{ backgroundColor: preset.defaultBeanieColor }}
                        aria-hidden="true"
                      />
                      <span className="font-modern text-[12px] font-medium truncate">
                        {preset.label}
                      </span>
                    </div>
                    <span className="font-modern text-[11px] leading-snug text-muted-gold mt-0.5">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block font-modern text-body-sm font-medium text-muted-gold mb-gutter-sm">
              Winter Jacket Color
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {JACKET_COLORS.map((colorOpt) => {
                const isSelected = selectedColor === colorOpt.hex;
                return (
                  <button
                    key={colorOpt.id}
                    type="button"
                    onClick={() => setSelectedColor(colorOpt.hex)}
                    aria-pressed={isSelected}
                    className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 border font-modern text-[11px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright ${
                      isSelected
                        ? 'bg-surface-container border-outline-bright text-primary'
                        : 'bg-transparent border-outline/30 text-on-surface hover:border-outline/70'
                    }`}
                  >
                    <span
                      className="inline-block w-2.5 h-2.5 shrink-0"
                      style={{ backgroundColor: colorOpt.hex }}
                      aria-hidden="true"
                    />
                    <span>{colorOpt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-gutter-md pt-gutter-xs">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg font-modern text-body-sm font-medium text-muted-gold hover:text-on-surface px-3 py-1.5 border border-transparent hover:border-outline/35 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-primary hover:bg-primary-highlight text-on-primary font-modern text-body-sm font-semibold px-4 py-1.5 border border-primary-highlight/40 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              Pull Up Stool
            </button>
          </div>
          </div>
        </form>
      </div>
    </div>
  );
};
