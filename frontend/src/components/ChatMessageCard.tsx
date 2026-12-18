import React from 'react';
import { ChatMessage } from '../../../shared/protocol';

interface ChatMessageCardProps {
  message: ChatMessage;
  isOwnMessage?: boolean;
}

export const ChatMessageCard: React.FC<ChatMessageCardProps> = ({
  message,
  isOwnMessage = false,
}) => {
  if (message.senderType === 'system') {
    return (
      <article className="w-full flex items-baseline gap-1.5 px-2 py-0.5 font-modern text-[11px] leading-snug text-muted-gold/85 italic">
        <span className="font-body text-[10px] text-muted-gold/70 tabular-nums shrink-0 not-italic">
          {message.timestamp}
        </span>
        <p className="break-words">{message.text}</p>
      </article>
    );
  }

  if (message.senderType === 'bhaiya') {
    return (
      <article className="w-full flex flex-col gap-0.5 rounded-2xl rounded-tl-sm bg-primary/14 border border-primary/40 px-3 py-2">
        <header className="flex items-center gap-1.5">
          <span className="font-body font-medium text-[10px] text-muted-gold tabular-nums">
            {message.timestamp}
          </span>
          <h3 className="font-modern font-semibold text-[11px] text-primary">
            Bhaiya
          </h3>
        </header>
        <p className="font-modern text-[12px] leading-snug text-on-surface break-words">
          {message.text}
        </p>
      </article>
    );
  }

  return (
    <article
      className={`w-full flex flex-col gap-0.5 rounded-2xl px-3 py-1.5 ${
        isOwnMessage
          ? 'rounded-br-sm bg-live/12 border border-live/30'
          : 'rounded-bl-sm bg-[#141E2B]/80 border border-outline/25'
      }`}
    >
      <header className="flex items-center gap-1.5">
        <span className="font-body font-medium text-[10px] text-muted-gold tabular-nums">
          {message.timestamp}
        </span>
        <h3
          className={`font-modern font-medium text-[11px] ${
            isOwnMessage ? 'text-live' : 'text-primary-highlight'
          }`}
        >
          {message.senderName}
          {isOwnMessage ? ' (you)' : ''}
        </h3>
      </header>
      <p className="font-modern text-[12px] leading-snug text-on-surface break-words">
        {message.text}
      </p>
    </article>
  );
};
