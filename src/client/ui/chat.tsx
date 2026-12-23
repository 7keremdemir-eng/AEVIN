import { SendHorizontal } from 'lucide-react';
import { type FormEvent, memo, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../shared/protocol';
import { CHAT_MAX } from '../../shared/social';
import { Avatar, IconButton } from './kit';

const clock = (at: number) =>
  new Date(at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

const Line = memo(function Line({ message, me }: { message: ChatMessage; me: string | undefined }) {
  if (!message.user) return <li className="chat-system">{message.text}</li>;
  const { user, side, text, at } = message;
  return (
    <li className="chat-line" data-mine={user.id === me}>
      <Avatar id={user.avatar} size={28} />
      <div>
        <strong>
          {side !== undefined && <span className="disc" data-side={side} />}
          {user.name} <time dateTime={new Date(at).toISOString()}>{clock(at)}</time>
        </strong>
        <p>{text}</p>
      </div>
    </li>
  );
});

export function ChatList({ messages, me, empty }: { messages: ChatMessage[]; me?: string; empty: string }) {
  const list = useRef<HTMLUListElement>(null);
  const pinned = useRef(true);
  const last = messages.at(-1)?.id;
  // Kullanıcı yukarı kaydırıp eski mesajları okuyorsa aşağı çekme.
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnızca yeni mesaj gelince
  useEffect(() => {
    const element = list.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [last]);
  return (
    <ul
      ref={list}
      className="chat-list"
      aria-live="polite"
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        pinned.current = scrollHeight - scrollTop - clientHeight < 48;
      }}
    >
      {messages.length === 0 && <li className="empty">{empty}</li>}
      {messages.map((message) => (
        <Line key={message.id} message={message} me={me} />
      ))}
    </ul>
  );
}

export function ChatInput({
  onSend,
  placeholder,
  disabled = false,
}: {
  onSend(text: string): void;
  placeholder: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
  };
  return (
    <form className="chat-input" onSubmit={submit}>
      <input
        className="input"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={CHAT_MAX}
        disabled={disabled}
        autoComplete="off"
        enterKeyHint="send"
      />
      <IconButton label="Gönder" type="submit" disabled={disabled || text.trim() === ''}>
        <SendHorizontal size={20} />
      </IconButton>
    </form>
  );
}
