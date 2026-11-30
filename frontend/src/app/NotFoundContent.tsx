'use client';

import React from 'react';
import Link from 'next/link';
import { Home, Calendar, Sparkles } from 'lucide-react';
import { OmIcon } from '@/components/icons/SpiritualIcons';
import { useLang } from '@/lib/i18n/context';

export default function NotFoundContent() {
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-16">
      <div className="max-w-lg w-full text-center bg-obsidian-soft border border-gold/25 rounded-3xl p-8 sm:p-10 shadow-2xl">
        <div className="mx-auto mb-5 w-16 h-16 rounded-2xl bg-amber-500/10 border border-gold/30 flex items-center justify-center">
          <OmIcon size={36} />
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.25em] text-gold-soft mb-2">
          {L('Error 404', 'त्रुटि 404')}
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold text-white mb-3">
          {L('Sacred Page Not Found', 'यह पावन पृष्ठ उपलब्ध नहीं है')}
        </h1>
        <p className="text-sm text-stone-300 leading-relaxed mb-7">
          {L(
            'The broadcast, pandit profile, or page you requested has moved or ended. Return to live darshan or explore scheduled Vedic rituals.',
            'आप जिस प्रसारण, पंडित प्रोफ़ाइल या पृष्ठ को खोज रहे हैं वह उपलब्ध नहीं है। लाइव दर्शन पर लौटें या आगामी वैदिक अनुष्ठान देखें।',
          )}
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-gold hover:bg-gold-deep text-obsidian font-bold text-xs px-5 py-3 transition"
          >
            <Home className="w-4 h-4" />
            {L('Return Home', 'होम पेज पर जाएं')}
          </Link>
          <Link
            href="/schedule/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-gold/35 hover:border-gold text-gold-pale font-semibold text-xs px-5 py-3 transition"
          >
            <Calendar className="w-4 h-4" />
            {L('View Schedule', 'पूजा समय-सारिणी')}
          </Link>
          <Link
            href="/kundli/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-stone-700 hover:border-gold/50 text-stone-200 font-semibold text-xs px-5 py-3 transition"
          >
            <Sparkles className="w-4 h-4 text-gold-soft" />
            {L('Free Kundli', 'निःशुल्क कुंडली')}
          </Link>
        </div>
      </div>
    </div>
  );
}
