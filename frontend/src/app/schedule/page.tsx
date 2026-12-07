'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Clock,
  Bell,
  Sparkles,
  ChevronRight,
  Filter,
  Users,
  Video,
} from 'lucide-react';
import { VerifiedPanditBadge, DiyaIcon, CoinIcon, PranamIcon } from '@/components/icons/SpiritualIcons';
import SevaBookingModal from '@/components/SevaBookingModal';
import { useToast } from '@/components/Toast';
import { useLang } from '@/lib/i18n/context';
import { formatLocaleDateTime, translateCategoryLabel } from '@/lib/i18n/format';
import { hasClientSession } from '@/lib/auth-session';
import { StreamSharePopover } from '@/components/StreamSharePopover';

interface StreamItem {
  id: string;
  title: string;
  description: string;
  thumbnailUrl?: string;
  status: string;
  scheduledAt?: string;
  videoQuality?: string;
  category: { id: string; name: string; slug: string };
  streamer: {
    id: string;
    name: string;
    streamerProfile?: { isVerifiedBadge?: boolean; specialties?: string[] };
  };
}

// R-04: Removed FALLBACK_SCHEDULE with invented pandits/streams.
// When no real streams are scheduled, we now show an honest empty state.
// (The FALLBACK_SCHEDULE array was defined here previously.)

export default function SchedulePage() {
  const toast = useToast();
  const { lang, t } = useLang();
  // R-04: Initialize with empty array instead of fake FALLBACK_SCHEDULE
  const [streams, setStreams] = useState<StreamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [remindStatus, setRemindStatus] = useState<Record<string, boolean>>({});

  useEffect(() => {
    async function loadStreams() {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
        const res = await fetch(`${apiUrl}/streams/public`);
        if (res.ok) {
          const data: StreamItem[] = await res.json();
          const scheduled = data.filter((s) => s.status === 'SCHEDULED');
          // R-04: Always replace with real data (even empty array).
          // No fallback to invented streams.
          setStreams(scheduled);
        }
      } catch (err) {
        console.error('Failed to load schedule:', err);
      } finally {
        setLoading(false);
      }
    }
    loadStreams();

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('action') === 'booking') {
        setBookingModalOpen(true);
      }
    }
  }, []);

  const handleRemindMe = async (streamId: string) => {
    if (typeof window === 'undefined' || !hasClientSession()) {
      toast.info(t('Please sign in to set email reminders.', 'ईमेल रिमाइंडर सेट करने के लिए कृपया साइन इन करें।'));
      window.location.href = '/login/?redirect=/schedule/';
      return;
    }

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
      const res = await fetch(`${apiUrl}/notifications/remind/${streamId}`, {
        method: 'POST',
        credentials: 'include',
      });
      // H-07: Added res.ok check — previously the UI always showed success even on 500 errors
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).message || `Server error ${res.status}`);
      }
      const data = await res.json();
      setRemindStatus((prev) => ({ ...prev, [streamId]: true }));
      toast.success(
        lang === 'hi'
          ? 'ईमेल रिमाइंडर सफलतापूर्वक सेट हो गया!'
          : data.message || 'Email reminder scheduled successfully!',
      );
    } catch {
      toast.error(t('Failed to set reminder.', 'रिमाइंडर सेट नहीं हो सका।'));
    }
  };

  const filteredStreams = streams.filter((s) => {
    if (selectedCategory === 'ALL') return true;
    return s.category?.name.toLowerCase().includes(selectedCategory.toLowerCase());
  });

  return (
    <div className="min-h-screen bg-obsidian text-stone-200">
      {/* Hero Section */}
      <section className="relative py-16 px-5 lg:px-8 border-b border-gold/15 overflow-hidden">
        <div className="mandala-bg absolute inset-0 opacity-25 pointer-events-none" />
        <div className="relative z-10 max-w-5xl mx-auto text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-b from-amber-500/10 to-transparent border border-gold/30 flex items-center justify-center mx-auto mb-2 shadow-[0_0_30px_rgba(245,158,11,0.25)]">
            <img src="/logo.webp" alt={t('Param Darshan', 'परम दर्शन')} className="w-11 h-11 object-contain drop-shadow" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-gold-soft">
            {t('Sacred Pooja Calendar', 'पवित्र पूजा कैलेंडर')}
          </p>
          <h1 className="font-serif text-3xl sm:text-5xl font-bold text-white tracking-tight">
            {t('Upcoming Vedic Broadcasts & Darshans', 'आगामी वैदिक प्रसारण एवं दर्शन')}
          </h1>
          <p className="text-xs sm:text-base text-stone-300 max-w-2xl mx-auto leading-relaxed">
            {t(
              'KYC-verified Vedic Pandit Jis schedule sacred poojas, havans, and spiritual counseling in real time. Set email reminders for upcoming broadcasts.',
              'KYC-सत्यापित वैदिक पंडित जी लाइव पूजा, हवन और आध्यात्मिक परामर्श निर्धारित करते हैं। आगामी प्रसारण के लिए ईमेल रिमाइंडर सेट करें।',
            )}
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setBookingModalOpen(true)}
              className="px-6 py-2.5 rounded-full bg-gold hover:bg-gold-deep text-obsidian font-bold text-xs shadow-lg transition flex items-center gap-1.5"
            >
              <DiyaIcon size={15} />
              <span>{t('Book a Personal Pooja Session', 'व्यक्तिगत पूजा सत्र बुक करें')}</span>
            </button>
            <Link
              href="/#pandits"
              className="px-5 py-2.5 rounded-full bg-obsidian-soft border border-gold/25 hover:border-gold/50 text-gold-pale font-semibold text-xs transition"
            >
              {t('View Verified Pandit Jis', 'सत्यापित पंडित जी देखें')}
            </Link>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <section className="max-w-7xl mx-auto px-5 lg:px-8 py-10 w-full max-w-full">
        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto w-full max-w-full min-w-0 pb-4 mb-8 no-scrollbar">
          {['ALL', 'Pooja', 'Aarti', 'Astrology', 'Katha', 'Discourse'].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                selectedCategory === cat
                  ? 'bg-gold text-obsidian shadow-[0_0_18px_rgba(245,158,11,0.3)]'
                  : 'bg-obsidian-soft text-stone-300 border border-gold/15 hover:border-gold/40 hover:text-gold-pale'
              }`}
            >
              {cat === 'ALL'
                ? t('All Scheduled Broadcasts', 'सभी निर्धारित प्रसारण')
                : translateCategoryLabel(cat, lang)}
            </button>
          ))}
        </div>

        {/* Schedule Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {/* R-04: Show honest empty state instead of fake fallback streams */}
          {!loading && filteredStreams.length === 0 && (
            <div className="col-span-full flex flex-col items-center justify-center py-20 text-center gap-4">
              <div className="p-5 rounded-3xl bg-gold/10 border border-gold/25 shadow-lg">
                <Calendar className="w-10 h-10 text-gold-soft" />
              </div>
              <h3 className="font-serif text-2xl font-bold text-white">
                {t('No Broadcasts Scheduled Yet', 'अभी कोई प्रसारण निर्धारित नहीं है')}
              </h3>
              <p className="text-stone-400 text-sm max-w-sm leading-relaxed">
                {t(
                  'Our KYC-verified Pandit Jis are preparing upcoming live poojas and darshans. Check back soon for new scheduled broadcasts.',
                  'हमारे KYC-सत्यापित पंडित जी आगामी लाइव पूजा और दर्शन तैयार कर रहे हैं। नए निर्धारित प्रसारणों के लिए शीघ्र देखें।',
                )}
              </p>
              <button
                onClick={() => setBookingModalOpen(true)}
                className="mt-2 px-6 py-2.5 rounded-full bg-gold hover:bg-gold-deep text-obsidian font-bold text-xs shadow-lg transition flex items-center gap-1.5"
              >
                <span>{t('Book a Private Pooja', 'निजी पूजा बुक करें')}</span>
              </button>
            </div>
          )}
          {filteredStreams.map((stream) => {
            const isReminded = remindStatus[stream.id];
            const dateStr = formatLocaleDateTime(
              stream.scheduledAt,
              lang,
              'Upcoming',
              'आगामी',
            );

            return (
              <div
                key={stream.id}
                className="group rounded-2xl overflow-hidden bg-white dark:bg-obsidian-soft border border-stone-200 dark:border-gold/15 hover:border-amber-400 dark:hover:border-gold/50 transition-all flex flex-col shadow-md dark:shadow-xl hover:shadow-lg"
              >
                {/* Thumbnail Container */}
                <div className="relative aspect-video bg-black overflow-hidden on-photo">
                  <img
                    src={stream.thumbnailUrl || '/images/hero-bg-v2.webp'}
                    alt={stream.title}
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/images/hero-bg-v2.webp';
                    }}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-80" />

                  {/* Scheduled badge */}
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/85 backdrop-blur-md border border-amber-400/40 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-100 shadow-md">
                    <Calendar className="w-3 h-3 text-amber-400" />
                    <span>{dateStr}</span>
                  </div>

                  {/* Quality */}
                  <div className="absolute top-3 right-3 flex items-center gap-1">
                    <span className="rounded bg-black/60 backdrop-blur-md px-2 py-0.5 text-[10px] font-bold text-stone-300">
                      1080p HD
                    </span>
                  </div>
                </div>

                {/* Card Content */}
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-gold-soft">
                        {translateCategoryLabel(stream.category?.name || 'Vedic Pooja', lang)}
                      </span>
                      <span className="text-[10px] font-bold text-amber-900 dark:text-gold-pale bg-amber-500/10 dark:bg-gold/10 border border-amber-500/25 dark:border-gold/20 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <CoinIcon size={12} /> {t('5 C/min', '5 कॉइन/मिनट')}
                      </span>
                    </div>

                    <h3 className="font-serif text-lg font-bold text-stone-900 dark:text-white line-clamp-1 group-hover:text-amber-700 dark:group-hover:text-gold-pale transition">
                      {stream.title}
                    </h3>
                    <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 line-clamp-2 leading-relaxed">
                      {stream.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-3.5 border-t border-stone-200 dark:border-stone-800/80 space-y-3">
                    <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-300">
                      <div className="flex items-center gap-1.5 font-medium">
                        <PranamIcon size={16} />
                        <span className="text-stone-800 dark:text-stone-200 font-semibold">
                          {stream.streamer?.name || t('Vedic Pandit Ji', 'वैदिक पंडित जी')}
                        </span>
                        <VerifiedPanditBadge size={14} />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => handleRemindMe(stream.id)}
                        className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-bold py-2 rounded-full border transition shadow-sm ${
                          isReminded
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-50 dark:bg-gold/10 hover:bg-amber-100 dark:hover:bg-gold/20 border-amber-300 dark:border-gold/30 text-amber-950 dark:text-gold-pale'
                        }`}
                      >
                        <Bell className="w-3.5 h-3.5 text-amber-600 dark:text-gold" />
                        <span>{isReminded ? t('Reminder Set', 'रिमाइंडर सेट') : t('Remind Me', 'मुझे याद दिलाएँ')}</span>
                      </button>

                      <button
                        onClick={() => setBookingModalOpen(true)}
                        className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold py-2 rounded-full bg-gold hover:bg-gold-deep text-obsidian transition shadow"
                      >
                        <DiyaIcon size={14} />
                        <span>{t('Book Sankalp', 'संकल्प बुक करें')}</span>
                      </button>
                    </div>

                    <StreamSharePopover
                      streamId={stream.id}
                      title={stream.title}
                      panditName={stream.streamer?.name}
                      scheduledAt={stream.scheduledAt}
                      isLive={stream.status === 'LIVE'}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Seva Booking Modal */}
      <SevaBookingModal
        isOpen={bookingModalOpen}
        onClose={() => setBookingModalOpen(false)}
      />
    </div>
  );
}
