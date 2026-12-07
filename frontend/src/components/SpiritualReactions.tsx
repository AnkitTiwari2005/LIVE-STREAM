'use client';

import React, { useState, useEffect } from 'react';
import { Socket } from 'socket.io-client';
import { useLang } from '@/lib/i18n/context';

interface ReactionItem {
  id: string;
  emoji: string;
  left: number;
}

export const SACRED_EMOJIS = [
  { emoji: '🙏', name: 'Pranam Vandana', nameHi: 'प्रणाम वंदना' },
  { emoji: '🪔', name: 'Aarti Diya', nameHi: 'आरती दीप' },
  { emoji: '🌸', name: 'Pushpa Arpan', nameHi: 'पुष्प अर्पण' },
  { emoji: '🔔', name: 'Maha Ghanti', nameHi: 'महाघंटी' },
  { emoji: '🕉️', name: 'Om Dhwani', nameHi: 'ॐ ध्वनि' },
  { emoji: '🥥', name: 'Shriphal Prasad', nameHi: 'श्रीफल प्रसाद' },
  { emoji: '❤️', name: 'Bhakti Prem', nameHi: 'भक्ति प्रेम' },
  { emoji: '✨', name: 'Divya Kripa', nameHi: 'दिव्य कृपा' },
];

export function mapToEmoji(typeOrEmoji: string): string {
  switch (typeOrEmoji) {
    case 'diya':
    case '🪔':
      return '🪔';
    case 'lotus':
    case '🌸':
    case '🌺':
      return '🌸';
    case 'pranam':
    case '🙏':
      return '🙏';
    case 'bell':
    case '🔔':
      return '🔔';
    case 'om':
    case '🕉️':
      return '🕉️';
    case 'conch':
    case '🐚':
      return '🥥';
    case 'heart':
    case '❤️':
      return '❤️';
    case 'sparkles':
    case '✨':
      return '✨';
    default:
      return typeOrEmoji.length <= 4 ? typeOrEmoji : '🪔';
  }
}

// 1. Floating Reactions Overlay (Placed inside the video container, 100% non-interactive, zero obstruction)
export function FloatingReactionsOverlay({ socket, streamId }: { socket: Socket | null; streamId: string }) {
  const [activeReactions, setActiveReactions] = useState<ReactionItem[]>([]);

  const triggerReactionAnimation = (typeOrEmoji: string) => {
    const emoji = mapToEmoji(typeOrEmoji);
    const newReaction: ReactionItem = {
      id: `${Date.now()}_${Math.random()}`,
      emoji,
      left: 70 + Math.random() * 22, // Floating up the right side (70% - 92%) so video center is completely open!
    };

    setActiveReactions((prev) => [...prev.slice(-25), newReaction]);

    setTimeout(() => {
      setActiveReactions((prev) => prev.filter((r) => r.id !== newReaction.id));
    }, 2400);
  };

  useEffect(() => {
    const handleLocal = (e: any) => {
      if (e.detail?.emoji) {
        triggerReactionAnimation(e.detail.emoji);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('shubh:local_reaction', handleLocal);
    }

    if (!socket || !streamId) {
      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('shubh:local_reaction', handleLocal);
        }
      };
    }

    const handleReactionReceived = (data: { streamId: string; emoji: string }) => {
      if (data.streamId !== streamId) return;
      triggerReactionAnimation(data.emoji);
    };

    socket.on('chat:reaction', handleReactionReceived);
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('shubh:local_reaction', handleLocal);
      }
      socket.off('chat:reaction', handleReactionReceived);
    };
  }, [socket, streamId]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
      {activeReactions.map((r) => (
        <div
          key={r.id}
          className="absolute bottom-4 select-none text-2xl sm:text-3xl filter drop-shadow-[0_4px_12px_rgba(245,158,11,0.6)]"
          style={{
            left: `${r.left}%`,
            animation: 'floatUpSway 2.4s ease-out forwards',
          }}
        >
          {r.emoji}
        </div>
      ))}

      <style jsx global>{`
        @keyframes floatUpSway {
          0% {
            transform: translateY(0) scale(0.6) rotate(0deg);
            opacity: 1;
          }
          50% {
            transform: translateY(-120px) scale(1.2) rotate(10deg);
            opacity: 0.95;
          }
          100% {
            transform: translateY(-260px) scale(0.85) rotate(-10deg);
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}

// 2. Devotional Emoji Bar (Placed BELOW the video player, in the devotee interaction card)
export function DevotionalEmojiBar({
  socket,
  streamId,
  onReact,
}: {
  socket: Socket | null;
  streamId: string;
  onReact?: (emoji: string) => void;
}) {
  const { lang } = useLang();
  const sendReaction = (emoji: string) => {
    // 1. Trigger local optimistic animation immediately!
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shubh:local_reaction', { detail: { emoji } }));
    }
    if (onReact) onReact(emoji);
    if (socket && streamId) {
      socket.emit('chat:reaction', { streamId, emoji });
    }
  };

  return (
    <div className="flex items-center justify-between gap-1 sm:gap-2 bg-white dark:bg-obsidian-deep/80 border border-stone-200 dark:border-gold/20 rounded-2xl px-2 sm:px-3 py-1.5 sm:py-2 shadow-sm dark:shadow-lg backdrop-blur-md overflow-hidden">
      <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider text-stone-700 dark:text-gold-soft mr-1">
        {lang === 'hi' ? 'भाव अर्पण:' : 'Bhav Arpan:'}
      </span>
      <div className="flex items-center justify-between flex-1 min-w-0 gap-0.5 sm:gap-1">
        {SACRED_EMOJIS.map(({ emoji, name, nameHi }) => {
          const label = lang === 'hi' ? nameHi : name;
          return (
          <button
            key={emoji}
            type="button"
            onClick={() => sendReaction(emoji)}
            className="flex-1 min-w-0 flex items-center justify-center text-lg sm:text-2xl p-1 sm:p-1.5 rounded-xl hover:bg-amber-500/10 dark:hover:bg-gold/15 active:scale-130 transition transform hover:scale-115"
            title={label}
            aria-label={label}
          >
            {emoji}
          </button>
          );
        })}
      </div>
    </div>
  );
}

// Backwards compatibility export
export function SpiritualReactions(props: { socket: Socket | null; streamId: string }) {
  return (
    <>
      <FloatingReactionsOverlay {...props} />
      <DevotionalEmojiBar {...props} />
    </>
  );
}
