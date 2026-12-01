'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { useLang } from '@/lib/i18n/context';

interface Studio2FABannerProps {
  className?: string;
}

/**
 * Prompts ADMIN · PANDIT JI accounts to enable mandatory 2FA (R-05) without misidentifying them as Devotees.
 */
export function Studio2FABanner({ className = '' }: Studio2FABannerProps) {
  const { t: L } = useLang();

  return (
    <div
      data-testid="studio-2fa-banner"
      className={`p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-amber-950 dark:text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-amber-950 dark:text-amber-300 block mb-0.5">
            {L('Two-Factor Authentication Required', 'दो-चरणीय प्रमाणीकरण (2FA) आवश्यक है')}
          </span>
          <span>
            {L(
              'Enable 2FA in Account Settings to broadcast',
              'प्रसारण के लिए खाता सेटिंग्स में 2FA सक्रिय करें',
            )}
          </span>
        </div>
      </div>
      <Link
        href="/account/#2fa"
        className="px-3.5 py-2 bg-amber-700 hover:bg-amber-600 text-white font-semibold rounded-xl text-xs transition-colors inline-flex items-center gap-1.5 shrink-0 self-start sm:self-auto shadow-sm"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        {L('Enable 2FA in Account Settings', 'खाता सेटिंग्स में 2FA सक्रिय करें')}
      </Link>
    </div>
  );
}
