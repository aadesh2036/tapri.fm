import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChaiMenuItem, ChatMessage, LobbyMode } from '../../../shared/protocol';
import { ChatMessageCard } from './ChatMessageCard';
import { OrderChaiPopover } from './OrderChaiPopover';

interface ChatOverlayProps {
  messages: ChatMessage[];
  onlineCount: number;
  myClientId: string;
  mode?: LobbyMode;
  isBhaiyaTyping: boolean;
  menuOpenSignal: number;
  onSendMessage: (text: string) => void;
  onOrderChai: (item: ChaiMenuItem) => void;
  onClinkCups: () => void;
  onPetDog: () => void;
}

const SCROLL_LOCK_THRESHOLD_PX = 48;

export const ChatOverlay: React.FC<ChatOverlayProps> = ({
  messages,
  onlineCount,
  myClientId,
  mode = 'STALL',
  isBhaiyaTyping,
  menuOpenSignal,
  onSendMessage,
  onOrderChai,
  onClinkCups,
  onPetDog,
}) => {
  const [draft, setDraft] = useState<string>('');
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [showGuidelines, setShowGuidelines] = useState<boolean>(false);
  const [hasUnreadBelow, setHasUnreadBelow] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const orderContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isAtBottomRef = useRef<boolean>(true);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const prevMessagesCountRef = useRef<number>(0);

  useEffect(() => {
    if (menuOpenSignal > 0) {
      setIsMenuOpen(true);
    }
  }, [menuOpenSignal]);

  const scrollFeedToBottom = useCallback((smooth = false) => {
    const el = scrollContainerRef.current;
    if (el) {
      if (smooth) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    } else {
      feedEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    }
    isAtBottomRef.current = true;
    setHasUnreadBelow(false);
  }, []);

  const handleFeedScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= SCROLL_LOCK_THRESHOLD_PX;
    isAtBottomRef.current = atBottom;
    if (atBottom) {
      setHasUnreadBelow(false);
    }
  }, []);

  useEffect(() => {
    const lastId = messages.length > 0 ? messages[messages.length - 1].id : null;
    const prevLastId = prevLastMessageIdRef.current;
    const prevCount = prevMessagesCountRef.current;

    const listReplaced =
      prevCount === 0 ||
      (prevLastId !== null && !messages.some((m) => m.id === prevLastId));
    const hasNewMessage =
      messages.length > prevCount || (lastId !== null && lastId !== prevLastId);

    prevLastMessageIdRef.current = lastId;
    prevMessagesCountRef.current = messages.length;

    if (listReplaced || isAtBottomRef.current) {
      scrollFeedToBottom(false);
      return;
    }

    if (hasNewMessage) {
      setHasUnreadBelow(true);
    }
  }, [messages, isBhaiyaTyping, scrollFeedToBottom]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        orderContainerRef.current &&
        !orderContainerRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isMenuOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    isAtBottomRef.current = true;
    setHasUnreadBelow(false);
    onSendMessage(draft);
    setDraft('');
    scrollFeedToBottom(false);
  };

  const insertBhaiyaMention = () => {
    setDraft((prev) => {
      if (prev.toLowerCase().includes('@bhaiya')) return prev;
      return prev.trim() ? `@bhaiya ${prev}` : '@bhaiya ';
    });
    inputRef.current?.focus();
  };

  const isSoloCounter = mode === 'SOLO_COUNTER';

  return (
    <aside
      aria-label={isSoloCounter ? 'Solo Counter Chat' : 'Tapri Chat'}
      className="relative mt-auto shrink-0 w-full h-[38dvh] min-h-[195px] max-h-[340px] rounded-t-2xl md:rounded-none px-3.5 pb-3 pt-2.5 bg-[#080D16]/94 border-t border-outline/35 md:mt-0 md:border-t-0 md:bg-transparent md:h-auto md:min-h-0 md:max-h-none md:absolute md:top-14 md:bottom-5 md:left-auto md:right-5 md:w-[304px] md:px-0 md:pb-0 md:pt-0 z-20 flex flex-col justify-end gap-gutter-sm pointer-events-auto"
    >
      {/* Compact Header + Guidelines Toggle */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-modern font-semibold text-[11px] text-on-surface tracking-wider uppercase whitespace-nowrap">
            {isSoloCounter ? 'SOLO COUNTER' : 'Tapri Chat'}
          </h2>
          <button
            type="button"
            data-testid="chat-guidelines-btn"
            aria-expanded={showGuidelines}
            onClick={() => setShowGuidelines((prev) => !prev)}
            className="font-modern text-[10px] text-muted-gold/85 hover:text-primary border border-outline/35 rounded-full px-2 py-0.5 leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            {showGuidelines ? 'Hide Rules' : 'Rules'}
          </button>
        </div>
        <span
          className={`font-modern font-medium text-[11px] whitespace-nowrap tabular-nums ${
            isSoloCounter ? 'text-primary' : 'text-muted-gold'
          }`}
        >
          {isSoloCounter ? 'Private with Bhaiya' : `${onlineCount} online`}
        </span>
      </div>

      {showGuidelines && (
        <div
          data-testid="chat-guidelines-banner"
          className="shrink-0 rounded-2xl bg-[#101824]/95 border border-outline/45 px-3 py-2.5 font-modern text-[11px] leading-snug text-muted-gold flex flex-col gap-1"
        >
          <p className="text-primary font-semibold uppercase tracking-wider text-[10px]">
            Kadak Adda Chat Rules
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-[10.5px]">
            <li>Respectful 2 AM adda — no abuse, slurs, or harassment.</li>
            <li>No links, invites, promo domains, or phone/email leaks.</li>
            <li>No repeat flooding, char spam, or ALL CAPS shouting (240 max).</li>
            <li>Tag <span className="text-on-surface font-medium">@bhaiya</span> to talk to AI Bhaiya in your language.</li>
          </ul>
        </div>
      )}

      {/* Scrollable Feed with Smart Scroll Lock (48px threshold) */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleFeedScroll}
          className="flex-1 min-h-0 overflow-y-auto modern-scroll pr-1 flex flex-col"
        >
          <div className="mt-auto flex flex-col gap-gutter-sm pb-1">
            {messages.length === 0 && !isBhaiyaTyping && (
              <p className="font-modern text-[11px] text-muted-gold/75 italic px-2 py-1">
                Counter is quiet tonight — say hi or tag @bhaiya in any language.
              </p>
            )}
            {messages.map((msg) => (
              <ChatMessageCard
                key={msg.id}
                message={msg}
                isOwnMessage={Boolean(msg.clientId && msg.clientId === myClientId)}
              />
            ))}

            {isBhaiyaTyping && (
              <div className="font-modern text-[11px] text-primary italic pl-2 border-l-2 border-primary/60">
                Bhaiya is pouring a reply...
              </div>
            )}
            <div ref={feedEndRef} />
          </div>
        </div>

        {hasUnreadBelow && (
          <button
            type="button"
            onClick={() => scrollFeedToBottom(true)}
            className="absolute bottom-2 right-2 z-10 inline-flex items-center gap-1 rounded-full bg-surface-inset/95 border border-primary text-primary hover:bg-primary hover:text-on-primary px-3 py-1 font-modern text-[11px] font-medium shadow-[0_4px_14px_rgba(0,0,0,0.65)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            <span aria-hidden="true">↓</span>
            <span>New messages</span>
          </button>
        )}
      </div>

      {/* Bubble Chat Input + Compact Action Triggers */}
      <div className="shrink-0 flex flex-col gap-2">
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-1.5 rounded-2xl bg-[#101824]/85 border border-outline/45 focus-within:border-outline-bright px-3 py-1.5 transition-colors"
        >
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => {
              e.currentTarget.scrollIntoView({ block: 'nearest' });
            }}
            placeholder="Chat or tag @bhaiya..."
            maxLength={240}
            aria-label="Message input"
            className="flex-1 min-w-0 bg-transparent text-on-surface placeholder:text-muted-gold/70 border-0 p-0 font-modern text-[16px] md:text-[12.5px] leading-snug focus:ring-0 focus:outline-none"
          />
          <button
            type="button"
            onClick={insertBhaiyaMention}
            title="Tag @bhaiya to ask AI Bhaiya"
            className="shrink-0 rounded-lg font-body text-[10.5px] text-muted-gold/85 hover:text-primary hover:bg-primary/10 px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            @bhaiya
          </button>
          <button
            type="submit"
            className="shrink-0 rounded-xl bg-primary hover:bg-primary-highlight text-on-primary font-modern font-semibold text-[11px] px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            Send
          </button>
        </form>
        {draft.length >= 180 && (
          <div className="flex justify-end px-1 -mt-1">
            <span
              className={`font-body text-[10px] tabular-nums ${
                draft.length >= 230 ? 'text-[#E85D4A]' : 'text-muted-gold/80'
              }`}
            >
              {draft.length}/240
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div ref={orderContainerRef} className="relative">
            {isMenuOpen && (
              <OrderChaiPopover
                onSelect={onOrderChai}
                onClose={() => setIsMenuOpen(false)}
              />
            )}
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-expanded={isMenuOpen}
              className="font-modern inline-flex items-center gap-1 text-muted-gold hover:text-primary text-[11px] font-medium px-0.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="square"
                className="text-primary shrink-0"
                aria-hidden="true"
              >
                <path d="M17 8h1a4 4 0 0 1 0 8h-1" />
                <path d="M3 8h14v13H3z" />
              </svg>
              <span className="whitespace-nowrap">Order Chai</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClinkCups}
            className="font-modern inline-flex items-center gap-1 text-muted-gold hover:text-primary text-[11px] font-medium px-0.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
              className="text-primary shrink-0"
              aria-hidden="true"
            >
              <path d="M8 22h8" />
              <path d="M12 15v7" />
              <path d="M5 2h14l-7 10z" />
            </svg>
            <span className="whitespace-nowrap">Clink Cups</span>
          </button>

          <button
            type="button"
            onClick={onPetDog}
            title="Scratch Sheru behind the ears"
            className="font-modern inline-flex items-center gap-1 text-muted-gold hover:text-primary text-[11px] font-medium px-0.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-outline-bright"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
              className="text-[#E24A3B] shrink-0"
              aria-hidden="true"
            >
              <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z" />
            </svg>
            <span className="whitespace-nowrap">Pet Sheru</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
