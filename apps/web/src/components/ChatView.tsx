import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CheckCheck, Lock, Send, Smile } from 'lucide-react';
import type { ChatMessageDTO } from '@duozen/shared';
import { apiFetch } from '../lib/api';
import { getSocket } from '../lib/socket';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { InviteGate } from './InviteGate';
import { LoadingRing } from './LoadingRing';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '🔥', '🥹'];

export function ChatView({ onClearUnread }: { onClearUnread?: () => void }) {
  const { user, duo } = useAuth();
  const { pushToast } = useToast();

  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [pickerForId, setPickerForId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    endRef.current?.scrollIntoView({ behavior });
  }, []);

  const loadMessages = useCallback(async () => {
    if (!duo) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ messages: ChatMessageDTO[] }>('/api/chat/messages');
      setMessages(res.messages);
      onClearUnread?.();
      window.setTimeout(() => scrollToBottom('auto'), 40);
    } catch (err) {
      pushToast('Chat Error', err instanceof Error ? err.message : 'Unable to load messages', 'error');
    } finally {
      setLoading(false);
    }
  }, [duo, onClearUnread, pushToast, scrollToBottom]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const sock = getSocket();
    if (!sock || !duo || !user) return;

    const handleNewMessage = (msg: ChatMessageDTO) => {
      if (msg.duoId !== duo.id) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      if (msg.senderId !== user.id) {
        apiFetch('/api/chat/read', { method: 'POST' }).catch(() => {});
        onClearUnread?.();
      }
      window.setTimeout(() => scrollToBottom('smooth'), 40);
    };

    const handleRead = (payload: { duoId: string; readerId: string; readAt: string }) => {
      if (payload.duoId !== duo.id || payload.readerId === user.id) return;
      setMessages((prev) =>
        prev.map((m) => (m.senderId === user.id && !m.readAt ? { ...m, readAt: payload.readAt } : m))
      );
    };

    const handleReaction = (payload: {
      duoId: string;
      messageId: string;
      reaction: string | null;
    }) => {
      if (payload.duoId !== duo.id) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === payload.messageId ? { ...m, reaction: payload.reaction } : m))
      );
    };

    const handleTyping = (payload: { duoId: string; userId: string; isTyping: boolean }) => {
      if (payload.duoId === duo.id && payload.userId !== user.id) {
        setPartnerTyping(payload.isTyping);
      }
    };

    sock.on('chat:message', handleNewMessage);
    sock.on('chat:read', handleRead);
    sock.on('chat:reaction', handleReaction);
    sock.on('chat:typing', handleTyping);

    return () => {
      sock.off('chat:message', handleNewMessage);
      sock.off('chat:read', handleRead);
      sock.off('chat:reaction', handleReaction);
      sock.off('chat:typing', handleTyping);
    };
  }, [duo, onClearUnread, scrollToBottom, user]);

  const emitTyping = (isTyping: boolean) => {
    const sock = getSocket();
    if (!sock || !duo) return;
    sock.emit('chat:typing', { duoId: duo.id, isTyping });
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    emitTyping(value.length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => emitTyping(false), 1600);
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = draft.trim();
    if (!content || sending || !duo) return;

    setSending(true);
    emitTyping(false);
    try {
      const res = await apiFetch<{ message: ChatMessageDTO }>('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      window.setTimeout(() => scrollToBottom('smooth'), 40);
    } catch (err) {
      pushToast('Send Failed', err instanceof Error ? err.message : 'Unable to send message', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleReact = async (messageId: string, emoji: string) => {
    setPickerForId(null);
    try {
      await apiFetch('/api/chat/react', {
        method: 'POST',
        body: JSON.stringify({ messageId, emoji }),
      });
    } catch {
      // ignore transient error
    }
  };

  if (!duo) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">Connect First to Chat</h1>
        <InviteGate />
      </div>
    );
  }

  if (loading) {
    return <LoadingRing label="Decrypting your private chat..." />;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex h-[calc(100dvh-10.5rem)] flex-col overflow-hidden rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] shadow-2xl md:h-[calc(100dvh-5rem)]"
    >
      {/* Chat Header */}
      <div className="flex items-center justify-between border-b border-[var(--dz-border)] bg-[var(--dz-surface-2)]/70 px-5 py-3.5 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#9d4edd] to-[#ff79c6] font-heading text-sm font-bold text-white">
            {duo.partner.displayName[0]?.toUpperCase()}
          </div>
          <div>
            <p className="font-heading text-base font-bold leading-tight">
              {duo.partner.displayName}
            </p>
            <p className="text-[11px] text-[var(--dz-muted)]">
              {partnerTyping ? (
                <span className="font-medium text-[#ff79c6]">typing...</span>
              ) : duo.partner.status === 'online' ? (
                <span className="text-emerald-400">● Online now</span>
              ) : (
                'Away'
              )}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#9d4edd]/15 px-3 py-1 text-[11px] font-medium text-[#c77dff]">
          <Lock className="h-3 w-3" />
          Encrypted
        </span>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 md:px-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="font-heading text-lg font-semibold">Your quiet space for two</p>
            <p className="mt-1 max-w-xs text-xs text-[var(--dz-muted)]">
              Messages are encrypted with AES-256-GCM before storage and visible only to you and{' '}
              {duo.partner.displayName}.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const mine = msg.senderId === user?.id;
            return (
              <div
                key={msg.id}
                className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                <div className="relative flex max-w-[82%] items-end gap-1.5 sm:max-w-[70%]">
                  {!mine ? (
                    <button
                      type="button"
                      onClick={() => setPickerForId((cur) => (cur === msg.id ? null : msg.id))}
                      aria-label="React to message"
                      className="mb-1 rounded-full p-1 text-[var(--dz-muted)] opacity-60 hover:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </button>
                  ) : null}

                  <div
                    className={`relative rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                      mine
                        ? 'rounded-br-sm bg-gradient-to-br from-[#9d4edd] to-[#b54ec6] text-white'
                        : 'rounded-bl-sm border border-[var(--dz-border)] bg-[var(--dz-surface-2)] text-[var(--dz-text)]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                        mine ? 'text-white/75' : 'text-[var(--dz-muted)]'
                      }`}
                    >
                      <span>
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {mine ? (
                        msg.readAt ? (
                          <CheckCheck className="h-3 w-3 text-[#72efdd]" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )
                      ) : null}
                    </div>

                    {msg.reaction ? (
                      <button
                        type="button"
                        onClick={() => handleReact(msg.id, msg.reaction!)}
                        className="absolute -bottom-2.5 right-2 rounded-full border border-[var(--dz-border)] bg-[var(--dz-bg)] px-1.5 py-0.5 text-xs shadow"
                      >
                        {msg.reaction}
                      </button>
                    ) : null}
                  </div>

                  {mine ? (
                    <button
                      type="button"
                      onClick={() => setPickerForId((cur) => (cur === msg.id ? null : msg.id))}
                      aria-label="React to message"
                      className="mb-1 rounded-full p-1 text-[var(--dz-muted)] opacity-60 hover:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                {pickerForId === msg.id ? (
                  <div className="mt-2 flex gap-1.5 rounded-full border border-[var(--dz-border)] bg-[var(--dz-bg)] px-2.5 py-1 shadow-xl">
                    {QUICK_REACTIONS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => handleReact(msg.id, em)}
                        className="text-sm transition hover:scale-125"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="flex items-end gap-2 border-t border-[var(--dz-border)] bg-[var(--dz-surface-2)]/50 p-3"
      >
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={`Message ${duo.partner.displayName}...`}
          data-testid="chat-input"
          className="max-h-28 flex-1 resize-none rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/80 px-4 py-2.5 text-sm outline-none focus:border-[#c77dff]"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          data-testid="chat-send-btn"
          aria-label="Send message"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] text-white shadow-lg transition hover:opacity-95 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </motion.div>
  );
}
