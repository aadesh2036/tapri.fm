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
      <article className="w-full flex items-baseline gap-1.5 font-modern text-[11px] leading-snug text-muted-gold/85 italic">
        <span className="font-body text-[10px] text-muted-gold/70 tabular-nums shrink-0 not-italic">
          {message.timestamp}
        </span>
        <p className="break-words">{message.text}</p>
      </article>
    );
  }

  if (message.senderType === 'bhaiya') {
    return (
      <article className="w-full flex flex-col gap-0.5 border-l-2 border-primary pl-2">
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
    <article className="w-full flex flex-col gap-0.5">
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
