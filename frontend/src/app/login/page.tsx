'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ShieldAlert, KeyRound, Sparkles } from 'lucide-react';
import { OmIcon, DiyaIcon, PranamIcon } from '@/components/icons/SpiritualIcons';

import { apiRawFetch, getSafeRedirect } from '@/lib/api';
import { hasClientSession, purgeClientSession, setClientSession } from '@/lib/auth-session';
import { useLang } from '@/lib/i18n/context';

export default function LoginPage() {
  const router = useRouter();
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpToken, setTotpToken] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      let active = true;
      const params = new URLSearchParams(window.location.search);
      const red = params.get('redirect');
      if (red && red.startsWith('/')) {
        setRedirectUrl(red);
      }
      if (params.get('expired') === '1' || params.get('expired') === 'true') {
        setError(L('Your previous session has expired. Please sign in again.', 'आपका पिछला सत्र समाप्त हो गया है। कृपया पुनः साइन इन करें।'));
      } else if (hasClientSession()) {
        apiRawFetch('/auth/me')
          .then((res) => {
            if (!active) return;
            if (res.ok) {
              const target = getSafeRedirect(params.get('redirect'));
              router.replace(target || '/account');
            } else if (res.status === 401) {
              purgeClientSession();
            }
          })
          .catch(() => {});
      }
      return () => {
        active = false;
      };
    }
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
      const res = await fetch(`${apiUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || L('Login failed. Please check credentials.', 'लॉगिन असफल रहा। कृपया अपना ईमेल और पासवर्ड जांचें।'));
      }

      if (data.requires2FA) {
        // Show 2FA challenge screen with signed tempToken
        setTempToken(data.tempToken);
        setLoading(false);
        return;
      }

      // SD-SEC-2026-004: Purge all prior user data from memory/storage before writing new session
      purgeClientSession();
      setClientSession(data.user, data.accessToken);

      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const safeTarget = getSafeRedirect(params?.get('redirect'));
      
      let destination = '/';
      if (safeTarget) {
        destination = safeTarget;
      } else if (data.user?.role === 'ADMIN') {
        destination = data.user?.isTwoFactorEnabled ? '/admin' : '/account#2fa';
      } else if (data.user?.role === 'STREAMER') {
        destination = '/studio/create';
      }

      // SD-SEC-2026-004: Clean hard document reload wipes all React closures, singletons, and stale caches
      window.location.href = destination;
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleTotpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
      const res = await fetch(`${apiUrl}/auth/verify-totp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ tempToken, token: totpToken }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || L('Invalid 2FA code', 'अमान्य 2FA कोड'));

      // SD-SEC-2026-004: Purge all prior session state and write new session
      purgeClientSession();
      setClientSession(data.user, data.accessToken);

      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const safeTarget = getSafeRedirect(params?.get('redirect'));
      
      let destination = '/';
      if (safeTarget) {
        destination = safeTarget;
      } else if (data.user?.role === 'ADMIN') {
        destination = '/admin';
      } else if (data.user?.role === 'STREAMER') {
        destination = '/studio/create';
      }

      window.location.href = destination;
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] bg-obsidian flex items-center justify-center px-4 py-12 relative overflow-hidden">
      <div className="mandala-bg absolute inset-0 opacity-20 pointer-events-none" />

      <div className="relative max-w-md w-full bg-obsidian-soft border border-gold/25 rounded-3xl p-8 shadow-2xl">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/40 bg-gradient-to-b from-[#2a1e12] to-obsidian shadow-[0_0_20px_rgba(245,158,11,0.25)]">
              <img src="/logo.webp" alt={L('Param Darshan', 'परम दर्शन')} className="w-10 h-10 object-contain drop-shadow" />
            </span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {tempToken ? L('Two-Factor Authentication', 'द्वि-स्तरीय सुरक्षा (2FA)') : L('Welcome to Param Darshan', 'परम दर्शन में आपका स्वागत है')}
          </h2>
          <p className="text-stone-400 text-xs mt-1.5 leading-relaxed">
            {tempToken
              ? L('Enter the 6-digit code from your Authenticator app', 'अपने ऑथेंटिकेटर ऐप से 6-अंकीय कोड दर्ज करें')
              : L('Sign in to participate in sacred poojas, live darshan, and chat', 'पवित्र पूजा, लाइव दर्शन और भक्ति चैट में शामिल होने के लिए लॉगिन करें')}
          </p>
        </div>

        {error && (
          <div className="mb-6 p-3.5 rounded-xl bg-red-950/80 border border-red-800 text-red-200 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!tempToken ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-300 mb-1.5">
                {L('Email Address', 'ईमेल पता')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gold-soft absolute left-3.5 top-3.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="devotee@example.com"
                  className="w-full pl-10 pr-3 py-2.5 bg-obsidian border border-gold/20 rounded-xl text-xs sm:text-sm text-white focus:outline-none focus:border-gold transition"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-stone-300">
                  {L('Password', 'पासवर्ड')}
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-gold hover:text-gold-pale transition"
                >
                  {L('Forgot Password?', 'पासवर्ड भूल गए?')}
                </Link>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-gold-soft absolute left-3.5 top-3.5" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3 py-2.5 bg-obsidian border border-gold/20 rounded-xl text-xs sm:text-sm text-white focus:outline-none focus:border-gold transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 bg-gold hover:bg-gold-deep text-obsidian font-bold rounded-full text-xs sm:text-sm shadow-lg shadow-gold/20 transition-all disabled:opacity-50"
            >
              {loading ? L('Authenticating...', 'प्रमाणीकरण हो रहा है...') : L('Sign In', 'साइन इन करें')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleTotpVerify} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-300 mb-1.5">
                {L('6-Digit Security Code', '6-अंकीय सुरक्षा कोड')}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-gold-soft absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={totpToken}
                  onChange={(e) => setTotpToken(e.target.value)}
                  placeholder="123456"
                  className="w-full pl-10 pr-3 py-2.5 bg-obsidian border border-gold/20 rounded-xl text-xs sm:text-sm text-white font-mono tracking-widest focus:outline-none focus:border-gold transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gold hover:bg-gold-deep text-obsidian font-bold rounded-full text-xs sm:text-sm shadow-lg shadow-gold/20 transition-all disabled:opacity-50"
            >
              {loading ? L('Verifying...', 'सत्यापन हो रहा है...') : L('Verify 2FA', '2FA सत्यापित करें')}
            </button>

            <button
              type="button"
              onClick={() => {
                setTempToken(null);
                setTotpToken('');
                setError(null);
              }}
              className="w-full py-2.5 rounded-full border border-stone-700 hover:border-gold/40 text-stone-300 hover:text-white text-xs font-semibold transition"
            >
              {L('Back to Sign In', 'साइन इन पर वापस जाएँ')}
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-xs text-stone-400">
          {L('Do not have an account?', 'क्या आपका खाता नहीं है?')}{' '}
          <Link
            href={redirectUrl ? `/register?redirect=${encodeURIComponent(redirectUrl)}` : "/register"}
            className="text-gold hover:underline font-bold"
          >
            {L('Register Free (+100 Coins)', 'निःशुल्क रजिस्टर करें (+100 कॉइन)')}
          </Link>
        </div>
      </div>
    </div>
  );
}
