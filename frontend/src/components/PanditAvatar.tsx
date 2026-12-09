'use client';

import React, { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { apiRawFetch } from '@/lib/api';

const HONORIFICS = new Set([
  'pandit',
  'pt',
  'pt.',
  'acharya',
  'shastri',
  'maharaj',
  'swami',
  'shri',
  'sri',
  'dr',
  'dr.',
  'पंडित',
  'पं',
  'पं.',
  'आचार्य',
  'शास्त्री',
  'स्वामी',
  'श्री',
  'महाराज',
]);

function extractAvatarInitials(name?: string | null): string {
  if (!name || typeof name !== 'string') return '';
  const stripped = name.replace(/\([^)]*\)/g, ' ').trim();
  const rawTokens = stripped
    .split(/[\s,._-]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const meaningful = rawTokens.filter((t) => !HONORIFICS.has(t.toLowerCase()));
  const tokens = meaningful.length > 0 ? meaningful : rawTokens;
  if (tokens.length === 0) return '';

  const firstChar = (token: string): string => {
    const cleaned = token.replace(/^[^A-Za-z0-9\u0900-\u097F]+/, '');
    const first = Array.from(cleaned)[0];
    return first ? first.toUpperCase() : '';
  };

  if (tokens.length === 1) {
    return firstChar(tokens[0]);
  }
  const a = firstChar(tokens[0]);
  const b = firstChar(tokens[tokens.length - 1]);
  return `${a}${b}` || a;
}

export interface PanditAvatarProps {
  src?: string | null;
  privateStorageKey?: string | null;
  privateEndpoint?: 'pending-avatar' | 'kyc-document';
  name?: string | null;
  alt?: string;
  className?: string;
  imgClassName?: string;
  textClassName?: string;
}

export function PanditAvatar({
  src,
  privateStorageKey,
  privateEndpoint = 'pending-avatar',
  name,
  alt,
  className = 'w-12 h-12 rounded-full',
  imgClassName = 'w-full h-full object-cover',
  textClassName = 'text-sm font-bold',
}: PanditAvatarProps) {
  const [failed, setFailed] = useState(false);
  const [blobSrc, setBlobSrc] = useState<string | null>(null);

  const resolvedEndpoint =
    src && src.startsWith('/api/v1/storage/kyc-document?key=')
      ? 'kyc-document'
      : privateEndpoint;
  const normalizedKey =
    privateStorageKey ||
    (src &&
    (src.startsWith('/api/v1/storage/pending-avatar?key=') ||
      src.startsWith('/api/v1/storage/kyc-document?key='))
      ? decodeURIComponent(src.split('?key=')[1] || '')
      : null);

  useEffect(() => {
    setFailed(false);
  }, [src, normalizedKey]);

  useEffect(() => {
    if (!normalizedKey) {
      setBlobSrc(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    apiRawFetch(`/storage/${resolvedEndpoint}?key=${encodeURIComponent(normalizedKey)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobSrc(createdUrl);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          setBlobSrc(null);
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [normalizedKey, resolvedEndpoint]);

  const effectiveSrc = normalizedKey ? blobSrc : src || null;
  const displayAlt = (alt || name || 'Pandit Ji').trim() || 'Pandit Ji';
  const initials = extractAvatarInitials(name);

  if (effectiveSrc && !failed) {
    return (
      <div className={`${className} overflow-hidden bg-stone-100 dark:bg-obsidian-soft`}>
        <img
          src={effectiveSrc}
          alt={displayAlt}
          onError={() => setFailed(true)}
          className={imgClassName}
        />
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={displayAlt}
      className={`${className} overflow-hidden flex items-center justify-center bg-gradient-to-br from-amber-100 via-orange-100 to-amber-200 dark:from-amber-950/80 dark:via-orange-950/70 dark:to-stone-900 text-amber-900 dark:text-amber-200 border border-amber-300/70 dark:border-amber-700/60 select-none`}
    >
      {initials ? (
        <span className={textClassName} aria-hidden="true">
          {initials}
        </span>
      ) : (
        <User className="w-1/2 h-1/2 opacity-80" aria-hidden="true" />
      )}
    </div>
  );
}
