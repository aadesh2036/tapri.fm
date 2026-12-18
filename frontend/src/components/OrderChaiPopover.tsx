import React, { useEffect, useRef } from 'react';
import { CHAI_MENU, ChaiMenuItem } from '../../../shared/protocol';

interface OrderChaiPopoverProps {
  onSelect: (item: ChaiMenuItem) => void;
  onClose: () => void;
}

export const OrderChaiPopover: React.FC<OrderChaiPopoverProps> = ({
  onSelect,
  onClose,
}) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleMenuKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (index + 1) % CHAI_MENU.length;
      itemRefs.current[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (index - 1 + CHAI_MENU.length) % CHAI_MENU.length;
      itemRefs.current[prev]?.focus();
    }
  };

  return (
    <div
      role="menu"
      aria-label="Kadak Adda Chai Menu"
      className="absolute bottom-full left-0 mb-3 w-[min(276px,calc(100vw-24px))] rounded-xl bg-[#140D0A] border border-outline-bright/75 shadow-[0_14px_38px_rgba(0,0,0,0.92)] p-gutter-sm z-30"
    >
      <div className="flex items-center justify-between pb-gutter-xs mb-gutter-xs border-b border-outline/30">
        <span className="font-modern font-semibold text-body-sm text-primary uppercase tracking-wider">
          Kadak Adda Menu
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chai menu"
          className="font-modern text-body-sm text-muted-gold hover:text-primary px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
        >
          ✕
        </button>
      </div>

      <div className="flex flex-col divide-y divide-outline/15">
        {CHAI_MENU.map((item, idx) => (
          <button
            key={item.id}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="menuitem"
            onKeyDown={(e) => handleMenuKeyDown(e, idx)}
            onClick={() => {
              onSelect(item);
              onClose();
            }}
            className="w-full text-left py-2 px-2 rounded-lg hover:bg-surface-container/70 transition-colors focus-visible:outline-none focus-visible:bg-surface-container/70 focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            <div className="flex items-center justify-between">
              <span className="font-modern text-body-md font-medium text-on-surface">
                {item.name}
              </span>
              <span className="font-body text-body-sm font-semibold text-primary tabular-nums">
                ₹{item.priceInr}
              </span>
            </div>
            <div className="font-modern text-[11px] leading-tight text-muted-gold mt-0.5">
              {item.tagline}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
