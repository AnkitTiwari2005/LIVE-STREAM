'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  useTracks,
  useLocalParticipant,
  useRoomContext,
  useParticipants,
} from '@livekit/components-react';
import { Track, RoomEvent } from 'livekit-client';
import {
  MediaLobby,
  ParticipantTile,
  ConnectionBanner,
  ROOM_OPTIONS,
  LobbyChoice,
  friendlyMediaError,
  isStreamerParticipant,
  trackFor,
} from '@/components/video/MediaPieces';
import { usePlayerViewport } from '@/components/video/usePlayerViewport';
import { io, Socket } from 'socket.io-client';
import { ChatWidget } from '@/components/ChatWidget';
import { DevotionalEmojiBar, FloatingReactionsOverlay } from '@/components/SpiritualReactions';
import { DakshinaModal } from '@/components/DakshinaModal';
import { CoinTopupModal } from '@/components/CoinTopupModal';
import { syncLocalWalletBalance } from '@/lib/economy';
import { useToast } from '@/components/Toast';
import {
  Lock,
  User,
  AlertCircle,
  Play,
  Share2,
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  PhoneOff,
  Volume2,
  Eye,
  SwitchCamera,
  Expand,
  Shrink,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { KickedScreen } from '@/components/KickedScreen';
import {
  OmIcon,
  DiyaIcon,
  PranamIcon,
  CoinIcon,
  VerifiedPanditBadge,
} from '@/components/icons/SpiritualIcons';
import { useLang } from '@/lib/i18n/context';
import { formatCoins } from '@/lib/i18n/format';

export default function JoinPrivateStreamClient() {
  const { playerRef, videoFit, toggleFit, isFullscreen, toggleFullscreen } = usePlayerViewport();
  const toast = useToast();
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const { tokenSlug: paramSlug } = useParams() as { tokenSlug: string };
  const [tokenSlug, setTokenSlug] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const parts = window.location.pathname.replace(/\/$/, '').split('/').filter(Boolean);
      const urlSlug = parts[parts.length - 1];
      if (urlSlug && urlSlug !== 'join' && urlSlug !== 'invite' && urlSlug !== '[tokenSlug]') {
        return urlSlug;
      }
    }
    return paramSlug || '';
  });

  const [metadata, setMetadata] = useState<any>(null);
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(null);
  // Device choices from the pre-join lobby. null = lobby still showing.
  const [choice, setChoice] = useState<LobbyChoice | null>(null);
  const [serverUrl, setServerUrl] = useState<string>('');
  const [streamId, setStreamId] = useState<string>('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [dakshinaModalOpen, setDakshinaModalOpen] = useState(false);
  const [topupModalOpen, setTopupModalOpen] = useState(false);
  const [resumeDakshinaAfterTopup, setResumeDakshinaAfterTopup] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [latestDakshina, setLatestDakshina] = useState<any>(null);
  const dakshinaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [inspectLoading, setInspectLoading] = useState(true);

  // Live Presence & Moderation State
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [kicked, setKicked] = useState<{ reason?: string; blocked: boolean } | null>(null);
  const kickedRef = useRef<boolean>(false);

  // Auto-populate logged-in user name
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('pooja_user');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          setCurrentUser(parsed);
          if (parsed.name) {
            setGuestName(parsed.name);
          }
        } catch {}
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const parts = window.location.pathname.replace(/\/$/, '').split('/').filter(Boolean);
      const urlSlug = parts[parts.length - 1];
      if (urlSlug && urlSlug !== 'join' && urlSlug !== 'invite' && urlSlug !== '[tokenSlug]') {
        setTokenSlug(urlSlug);
      }
    }
  }, [paramSlug]);

  // Safe inspection on load
  useEffect(() => {
    if (!tokenSlug || tokenSlug === 'invite') {
      setInspectLoading(false);
      return;
    }

    async function inspect() {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
      try {
        const res = await fetch(`${apiUrl}/private-links/inspect/${tokenSlug}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || L('Invalid or expired link', 'अमान्य या समाप्त लिंक'));
        setMetadata(data);
        if (data.streamId) {
          setStreamId(data.streamId);
        }
      } catch (err: any) {
        setError(err.message);
      } finally {
        setInspectLoading(false);
      }
    }
    inspect();
  }, [tokenSlug]);

  // Connect to WebSocket chat gateway when streamId is available
  useEffect(() => {
    if (!streamId) return;

    const socketUrl = process.env.NEXT_PUBLIC_API_URL?.replace('/api/v1', '') || '';
    const socketInstance = io(socketUrl, {
      auth: { sessionId },
      withCredentials: true,
    });
    setSocket(socketInstance);

    socketInstance.on('stream:dakshina_received', (dakshina: any) => {
      setLatestDakshina(dakshina);
      if (dakshinaTimerRef.current) clearTimeout(dakshinaTimerRef.current);
      dakshinaTimerRef.current = setTimeout(() => setLatestDakshina(null), 8000);
    });

    socketInstance.on('stream:viewer_count', (data: { streamId: string; count: number }) => {
      if (data?.streamId === streamId && typeof data.count === 'number') {
        setViewerCount(data.count);
      }
    });

    socketInstance.on('stream:kicked', (data: { reason?: string; blocked: boolean }) => {
      kickedRef.current = true;
      setKicked(data);
      setToken(null);
    });

    return () => {
      if (dakshinaTimerRef.current) {
        clearTimeout(dakshinaTimerRef.current);
        dakshinaTimerRef.current = null;
      }
      socketInstance.off('stream:dakshina_received');
      socketInstance.off('stream:viewer_count');
      socketInstance.off('stream:kicked');
      socketInstance.disconnect();
    };
  }, [streamId, sessionId]);

  // Leaving / being removed / disconnecting always returns to the start, so the next join re-checks devices.
  useEffect(() => {
    if (!token) setChoice(null);
  }, [token]);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

    try {
      const res = await fetch(`${apiUrl}/private-links/claim/${tokenSlug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          password: password || undefined,
          guestName: guestName || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || L('Access denied', 'प्रवेश अस्वीकृत'));

      setToken(data.token);
      setServerUrl(data.serverUrl);
      if (data.sessionId) {
        setSessionId(data.sessionId);
      }
      if (data.streamId) {
        setStreamId(data.streamId);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: metadata?.streamTitle || L('Private Pooja Session', 'निजी पूजा सत्र'),
        text: L(`Join private sacred pooja: ${metadata?.streamTitle}`, `निजी पवित्र पूजा में जुड़ें: ${metadata?.streamTitle}`),
        url: window.location.href,
      });
    } else {
      navigator.clipboard.writeText(window.location.href);
      toast.success(L('Private session link copied to clipboard!', 'निजी सत्र का लिंक कॉपी हो गया!'));
    }
  };

  if (kicked) {
    return <KickedScreen reason={kicked.reason} blocked={kicked.blocked} />;
  }

  if (inspectLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center text-stone-400 gap-3">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-orange-500" />
        <span className="text-xs uppercase tracking-wider font-semibold">{L('Validating Sacred Join Link...', 'पवित्र जुड़ने के लिंक की जांच हो रही है...')}</span>
      </div>
    );
  }

  if (token && !choice) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <MediaLobby
          title={metadata?.streamTitle ? L(`Join: ${metadata.streamTitle}`, `जुड़ें: ${metadata.streamTitle}`) : L('Join private session', 'निजी सत्र से जुड़ें')}
          subtitle={L('This is a two-way session. The pandit can see and hear you if you turn your camera and microphone on.', 'यह द्वि-तरफ़ा सत्र है। कैमरा और माइक्रोफ़ोन चालू करने पर पंडित जी आपको देख और सुन सकते हैं।')}
          joinLabel={L('Join session', 'सत्र से जुड़ें')}
          onJoin={setChoice}
          onCancel={() => setToken(null)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {token && choice ? (
        // Connected to Private Stream Video Room with Full Two-Column Devotee Interface
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Video Viewport (Col span 2) */}
          <div className="lg:col-span-2 flex flex-col gap-4">
            {/* Video container — no absolute controls inside, keeps full viewable area */}
            <div ref={playerRef} className="player-container video-overlay relative w-full aspect-video bg-black rounded-3xl overflow-hidden shadow-2xl border border-stone-800 flex items-center justify-center">
              <LiveKitRoom
                serverUrl={serverUrl}
                token={token}
                connect={true}
                options={ROOM_OPTIONS}
                video={choice.video ? (choice.videoDeviceId ? { deviceId: choice.videoDeviceId } : true) : false}
                audio={choice.audio ? (choice.audioDeviceId ? { deviceId: choice.audioDeviceId } : true) : false}
                onMediaDeviceFailure={(_f, kind) => toast.error(kind === 'videoinput' ? L('Could not start your camera.', 'आपका कैमरा शुरू नहीं हो सका।') : L('Could not start your microphone.', 'आपका माइक्रोफ़ोन शुरू नहीं हो सका।'))}
                onDisconnected={() => {
                  if (kickedRef.current) return;
                  setToken(null);
                }}
                className="w-full h-full"
              >
                {/* RoomAudioRenderer ensures remote audio tracks are played via HTMLAudioElement */}
                <RoomAudioRenderer />
                <PrivateTwoWayConsultationRenderer
                  onLeave={() => setToken(null)}
                  socket={socket}
                  streamId={streamId}
                  streamerName={metadata?.streamerName}
                  selfName={guestName}
                  videoFit={videoFit}
                  onToggleFit={toggleFit}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                />
              </LiveKitRoom>

              {/* Floating Auspicious Dakshina Alert */}
              {latestDakshina && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-gradient-to-r from-amber-500 via-yellow-400 to-orange-500 text-stone-950 px-4 py-2 rounded-2xl shadow-2xl flex items-center gap-2.5 animate-bounce border-2 border-yellow-200">
                  <DiyaIcon size={22} />
                  <div className="text-xs">
                    <span className="font-extrabold">{latestDakshina.devoteeName}</span> {L('offered', 'ने अर्पित किए')}{' '}
                    <span className="font-black inline-flex items-center gap-1">
                      <CoinIcon size={13} /> {formatCoins(Number(latestDakshina.coins ?? latestDakshina.amount), lang)}
                    </span>{' '}
                    {L('Dakshina!', 'दक्षिणा!')}
                    {latestDakshina.prayerMessage && (
                      <div className="text-[10px] font-semibold opacity-90 truncate max-w-xs">
                        &ldquo;{latestDakshina.prayerMessage}&rdquo;
                      </div>
                    )}
                  </div>
                  <PranamIcon size={18} />
                </div>
              )}
            </div>

            {/* Spiritual Reactions + Controls — BELOW the video, never overlapping it */}
            <div className="flex items-center justify-between gap-3 px-1">
              {/* Emoji Reactions */}
              {streamId && (
                <div className="flex-1 min-w-0">
                  <DevotionalEmojiBar socket={socket} streamId={streamId} />
                </div>
              )}
            </div>

            {/* Stream Metadata & Pandit Info Card */}
            <div className="bg-obsidian-soft border border-gold/25 rounded-2xl p-5 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-950 text-red-400 border border-red-800">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      {L('LIVE', 'लाइव')}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-950/80 text-orange-400 border border-orange-800">
                      <Lock className="w-3 h-3 text-orange-400" /> {L('Private Consultation', 'निजी परामर्श')}
                    </span>
                    {typeof viewerCount === 'number' && viewerCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gold/10 text-gold-pale border border-gold/30">
                        <Eye className="w-3 h-3 text-amber-400" /> {viewerCount} {L('Connected', 'जुड़े हुए')}
                      </span>
                    )}
                  </div>
                  <h1 className="text-xl font-bold text-white tracking-tight">
                    {metadata?.streamTitle || L('Private Pooja Consultation', 'निजी पूजा परामर्श')}
                  </h1>
                  {metadata?.streamDescription && (
                    <p className="text-xs text-stone-400 mt-1 line-clamp-2">{metadata.streamDescription}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setDakshinaModalOpen(true)}
                    className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-amber-500 via-orange-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-stone-950 text-xs font-bold rounded-xl transition-all shadow-md shadow-orange-950/40"
                  >
                    <DiyaIcon size={16} />
                    <span>{L('Arpan Dakshina', 'दक्षिणा अर्पण')}</span>
                  </button>
                  <button
                    onClick={handleShare}
                    className="flex items-center gap-2 px-3.5 py-2.5 bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-semibold rounded-xl transition-all shadow"
                  >
                    <Share2 className="w-4 h-4" /> {L('Share', 'साझा करें')}
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-stone-800 flex items-center justify-between text-xs text-stone-300">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-stone-100 text-sm flex items-center gap-1.5">
                    <PranamIcon size={16} /> {metadata?.streamerName || L('Acharya Devrat Sharma', 'आचार्य देवरत शर्मा')}
                  </span>
                  <span className="text-orange-400 font-bold flex items-center gap-1" title={L('Verified Vedic Pandit', 'सत्यापित वैदिक पंडित')}>
                    <VerifiedPanditBadge size={14} /> {L('Verified Pandit', 'सत्यापित पंडित')}
                  </span>
                </div>
                <span className="text-stone-400 font-medium">
                  {L('Devotee:', 'भक्त:')} <span className="text-white font-semibold">{currentUser?.name || guestName}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right Live Chat Sidebar (Col span 1) */}
          <div className="h-[550px] lg:h-[620px]">
            {streamId ? (
              <ChatWidget
                socket={socket}
                streamId={streamId}
                isStreamer={false}
                currentUser={currentUser}
                sessionId={sessionId}
              />
            ) : (
              <div className="w-full h-full bg-obsidian-soft border border-gold/20 rounded-2xl flex items-center justify-center text-stone-400 text-xs">
                {L('Connecting to sacred pooja chat...', 'पवित्र पूजा चैट से जुड़ रहा है...')}
              </div>
            )}
          </div>

          {/* Dakshina Offering & Topup Modals */}
          {streamId && (
            <DakshinaModal
              isOpen={dakshinaModalOpen}
              onClose={() => setDakshinaModalOpen(false)}
              streamId={streamId}
              streamerName={metadata?.streamerName || L('Acharya Devrat Sharma', 'आचार्य देवरत शर्मा')}
              currentUser={currentUser}
              walletBalance={walletBalance}
              onOpenTopup={() => {
                setDakshinaModalOpen(false);
                setResumeDakshinaAfterTopup(true);
                setTopupModalOpen(true);
              }}
              onSuccess={(newBalance) => {
                setWalletBalance(newBalance);
                syncLocalWalletBalance(newBalance);
              }}
            />
          )}

          <CoinTopupModal
            isOpen={topupModalOpen}
            onClose={() => {
              setTopupModalOpen(false);
              setResumeDakshinaAfterTopup(false);
            }}
            onSuccess={(newBalance) => {
              setWalletBalance(newBalance);
              syncLocalWalletBalance(newBalance);
              if (resumeDakshinaAfterTopup) {
                setResumeDakshinaAfterTopup(false);
                setDakshinaModalOpen(true);
              }
            }}
          />
        </div>
      ) : (
        // Verification & Password Claim Screen
        <div className="max-w-md mx-auto bg-white dark:bg-obsidian-soft border border-stone-200 dark:border-gold/30 rounded-3xl p-8 shadow-2xl">
          <div className="text-center mb-6">
            <div className="flex justify-center mb-3 text-gold">
              <OmIcon size={44} />
            </div>
            <h2 className="text-xl font-bold text-stone-900 dark:text-foreground tracking-tight">{L('Private Pooja Consultation', 'निजी पूजा परामर्श')}</h2>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-1">
              {metadata?.streamTitle ? `"${metadata.streamTitle}" ${L('by', 'द्वारा')} ${metadata.streamerName}` : L('Enter your details to join', 'जुड़ने के लिए अपना विवरण दर्ज करें')}
            </p>
          </div>

          {error && (
            <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
                <span>{error}</span>
              </div>
              {(error.includes('logged into your account') || error.includes('Unauthorized')) && (
                <Link
                  href={`/login/?redirect=${encodeURIComponent(`/join/${tokenSlug}/`)}`}
                  className="mt-1 text-center py-2 px-3 bg-gold hover:bg-gold-deep text-obsidian font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5"
                >
                  <PranamIcon size={16} />
                  <span>{L('Sign In to Devotee Account', 'भक्त खाते में लॉगिन करें')}</span>
                </Link>
              )}
            </div>
          )}

          <form onSubmit={handleClaim} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                {L('Your Devotee Name *', 'आपका नाम *')}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-stone-600 dark:text-stone-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder={L('Rahul Sharma', 'राहुल शर्मा')}
                  className="w-full pl-9 pr-3 py-2.5 bg-stone-50 dark:bg-obsidian border border-stone-200 dark:border-gold/25 rounded-xl text-sm text-stone-900 dark:text-foreground focus:outline-none focus:border-gold"
                />
              </div>
            </div>

            {metadata?.requiresPassword && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  {L('Secret Session Password *', 'सत्र का गुप्त पासवर्ड *')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-600 dark:text-stone-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={L('Enter password provided by Pandit', 'पंडित जी द्वारा दिया गया पासवर्ड दर्ज करें')}
                    className="w-full pl-9 pr-3 py-2.5 bg-stone-50 dark:bg-obsidian border border-stone-200 dark:border-gold/25 rounded-xl text-sm text-stone-900 dark:text-foreground focus:outline-none focus:border-gold"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 bg-gold hover:bg-gold-deep text-obsidian font-bold rounded-xl text-sm shadow-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4" />
              {loading ? L('Validating Token...', 'टोकन की जांच हो रही है...') : L('Enter Sacred Pooja Room', 'पवित्र पूजा कक्ष में प्रवेश करें')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function PrivateTwoWayConsultationRenderer({
  onLeave,
  socket,
  streamId,
  streamerId,
  streamerName,
  selfName,
  videoFit,
  onToggleFit,
  isFullscreen,
  onToggleFullscreen,
}: {
  onLeave: () => void;
  socket: Socket | null;
  streamId: string;
  streamerId?: string;
  streamerName?: string;
  selfName?: string;
  videoFit: 'contain' | 'cover';
  onToggleFit: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const toast = useToast();
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const room = useRoomContext();
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera, Track.Source.Microphone], { onlySubscribed: false });
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();

  const [isAudioPlaybackAllowed, setIsAudioPlaybackAllowed] = useState(true);
  const [busy, setBusy] = useState<'mic' | 'cam' | 'flip' | null>(null);
  const [canFlip, setCanFlip] = useState(false);
  const facingRef = useRef<'user' | 'environment'>('user');

  useEffect(() => {
    if (!room) return;
    setIsAudioPlaybackAllowed(room.canPlaybackAudio);
    const onChange = () => setIsAudioPlaybackAllowed(room.canPlaybackAudio);
    room.on(RoomEvent.AudioPlaybackStatusChanged, onChange);
    return () => {
      room.off(RoomEvent.AudioPlaybackStatusChanged, onChange);
    };
  }, [room]);

  // Device problems after joining (unplugged mic, permission pulled, camera taken by another app).
  useEffect(() => {
    if (!room) return;
    const onErr = (err: Error) => toast.error(friendlyMediaError(err, lang));
    room.on(RoomEvent.MediaDevicesError, onErr);
    return () => {
      room.off(RoomEvent.MediaDevicesError, onErr);
    };
  }, [room, toast, lang]);

  // The pandit can mute a participant; tell them instead of leaving them confused.
  useEffect(() => {
    if (!socket) return;
    const onMuted = (d: { streamId?: string; source?: string }) => {
      if (d?.streamId && d.streamId !== streamId) return;
      toast.info(d?.source === 'camera' ? L('The pandit turned your camera off.', 'पंडित जी ने आपका कैमरा बंद कर दिया।') : L('The pandit muted your microphone.', 'पंडित जी ने आपका माइक्रोफ़ोन म्यूट कर दिया।'));
    };
    socket.on('video:muted_by_host', onMuted);
    return () => {
      socket.off('video:muted_by_host', onMuted);
    };
  }, [socket, streamId, toast]);

  // Offer "flip camera" only where there is more than one camera (phones).
  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((d) => !cancelled && setCanFlip(d.filter((x) => x.kind === 'videoinput').length > 1))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isCameraEnabled]);

  const unlockAudio = async () => {
    if (!room) return;
    try {
      await room.startAudio();
      setIsAudioPlaybackAllowed(true);
    } catch (e) {
      console.warn('LiveKit startAudio notice:', e);
    }
  };

  const toggle = async (kind: 'mic' | 'cam') => {
    if (!localParticipant || busy) return;
    setBusy(kind);
    try {
      if (kind === 'mic') await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      else await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch (err: any) {
      toast.error(friendlyMediaError(err, lang));
    } finally {
      setBusy(null);
    }
  };

  const flipCamera = async () => {
    if (!localParticipant || busy) return;
    setBusy('flip');
    try {
      const next = facingRef.current === 'user' ? 'environment' : 'user';
      const pub = localParticipant.getTrackPublication(Track.Source.Camera);
      await (pub?.videoTrack as any)?.restartTrack({ facingMode: next });
      facingRef.current = next;
    } catch (err: any) {
      toast.error(friendlyMediaError(err, lang));
    } finally {
      setBusy(null);
    }
  };

  const remotes = participants.filter((p) => !p.isLocal);
  const pandit = remotes.find((p) => isStreamerParticipant(p, streamerId));
  const otherDevotees = remotes.filter((p) => p !== pandit);
  const camOf = (id: string) => trackFor(tracks, id, Track.Source.Camera);
  const micMutedOf = (id: string) => {
    const m = trackFor(tracks, id, Track.Source.Microphone);
    return !m || !m.publication || m.publication.isMuted;
  };
  const nameOf = (p: { name?: string; identity: string }, fb: string) => (p.name || '').trim() || fb;

  return (
    <div className="relative w-full h-full bg-black cursor-pointer" onClick={unlockAudio}>
      <FloatingReactionsOverlay socket={socket} streamId={streamId} />
      <ConnectionBanner />

      {!isAudioPlaybackAllowed && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            unlockAudio();
          }}
          className="absolute top-4 left-4 z-40 px-4 py-2.5 bg-gradient-to-r from-amber-500 via-orange-500 to-yellow-400 text-stone-950 font-extrabold text-xs rounded-2xl shadow-2xl flex items-center gap-2 animate-bounce border-2 border-yellow-200"
        >
          <Volume2 className="w-4 h-4" />
          <span>{L('Tap to Hear Pandit 🙏', 'पंडित जी की आवाज़ सुनने के लिए टैप करें 🙏')}</span>
        </button>
      )}

      {/* Pandit - main screen */}
      {pandit ? (
        <ParticipantTile
          participant={pandit}
          cameraRef={camOf(pandit.identity)}
          micMuted={micMutedOf(pandit.identity)}
          label={nameOf(pandit, streamerName || L('Pandit', 'पंडित जी'))}
          badge={L('Pandit', 'पंडित जी')}
          fit={videoFit}
          className="!rounded-none !border-0 w-full h-full"
        />
      ) : (
        <div className="video-overlay w-full h-full flex flex-col items-center justify-center text-stone-200 bg-stone-950">
          <DiyaIcon size={44} className="mb-2" />
          <span className="text-sm font-medium text-stone-200">{L('Waiting for the Pandit to join…', 'पंडित जी के जुड़ने की प्रतीक्षा है…')}</span>
        </div>
      )}

      {/* Other devotees in the room (small, left) */}
      {otherDevotees.length > 0 && (
        <div className="absolute top-3 left-3 z-20 flex flex-col gap-2 max-h-[70%] overflow-hidden">
          {otherDevotees.slice(0, 3).map((p) => (
            <ParticipantTile
              key={p.identity}
              participant={p}
              cameraRef={camOf(p.identity)}
              micMuted={micMutedOf(p.identity)}
              label={nameOf(p, L('Devotee', 'भक्त'))}
              className="w-24 sm:w-32 aspect-video"
            />
          ))}
          {otherDevotees.length > 3 && (
            <span className="text-[10px] font-bold text-white bg-black/70 rounded px-2 py-0.5 self-start">{L(`+${otherDevotees.length - 3} more`, `+${otherDevotees.length - 3} और`)}</span>
          )}
        </div>
      )}

      {/* Self view (top-right). Shows an avatar when the camera is off so you can see your own state. */}
      {localParticipant && (
        <ParticipantTile
          participant={localParticipant}
          cameraRef={camOf(localParticipant.identity)}
          micMuted={!isMicrophoneEnabled}
          label={L('You', 'आप')}
          mirror={facingRef.current === 'user'}
          className="absolute top-3 right-3 w-28 sm:w-36 aspect-video z-20 !border-orange-500/70 shadow-2xl"
        />
      )}

      <div
        className="absolute bottom-0 left-0 right-0 z-30 flex items-center justify-center gap-2 px-3 py-2 bg-gradient-to-t from-black/80 to-transparent"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={() => toggle('mic')}
          disabled={busy !== null}
          aria-pressed={isMicrophoneEnabled}
          aria-label={isMicrophoneEnabled ? L('Mute mic', 'माइक म्यूट करें') : L('Unmute mic (speak to Pandit)', 'माइक अनम्यूट करें (पंडित जी से बात करें)')}
          title={isMicrophoneEnabled ? L('Mute mic', 'माइक म्यूट करें') : L('Unmute mic (speak to Pandit)', 'माइक अनम्यूट करें (पंडित जी से बात करें)')}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-all shadow-lg disabled:opacity-60 ${
            isMicrophoneEnabled ? 'bg-emerald-700 hover:bg-emerald-600 text-white' : 'bg-stone-800/90 hover:bg-stone-700 text-stone-200'
          }`}
        >
          {isMicrophoneEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
        </button>

        <button
          onClick={() => toggle('cam')}
          disabled={busy !== null}
          aria-pressed={isCameraEnabled}
          aria-label={isCameraEnabled ? L('Turn off camera', 'कैमरा बंद करें') : L('Turn on camera', 'कैमरा चालू करें')}
          title={isCameraEnabled ? L('Turn off camera', 'कैमरा बंद करें') : L('Turn on camera', 'कैमरा चालू करें')}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-all shadow-lg disabled:opacity-60 ${
            isCameraEnabled ? 'bg-emerald-700 hover:bg-emerald-600 text-white' : 'bg-stone-800/90 hover:bg-stone-700 text-stone-200'
          }`}
        >
          {isCameraEnabled ? <VideoIcon className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
        </button>

        {canFlip && isCameraEnabled && (
          <button
            onClick={flipCamera}
            disabled={busy !== null}
            aria-label={L('Switch camera', 'कैमरा बदलें')}
            title={L('Switch camera', 'कैमरा बदलें')}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-stone-800/90 hover:bg-stone-700 text-stone-200 shadow-lg disabled:opacity-60"
          >
            <SwitchCamera className="w-4 h-4" />
          </button>
        )}

        {!isAudioPlaybackAllowed && (
          <button
            onClick={unlockAudio}
            aria-label={L('Unmute speaker', 'स्पीकर अनम्यूट करें')}
            title={L('Unmute speaker', 'स्पीकर अनम्यूट करें')}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-amber-500 hover:bg-amber-400 text-stone-950 transition-all shadow-lg animate-pulse"
          >
            <Volume2 className="w-4 h-4" />
          </button>
        )}

        <div className="flex-1" />

        <button
          onClick={onToggleFit}
          aria-pressed={videoFit === 'cover'}
          aria-label={videoFit === 'contain' ? L('Fill screen (zoom to fill)', 'स्क्रीन भरें (ज़ूम)') : L('Fit to screen (show full frame)', 'स्क्रीन में फिट करें (पूरा फ्रेम)')}
          title={videoFit === 'contain' ? L('Fill screen (zoom to fill)', 'स्क्रीन भरें (ज़ूम)') : L('Fit to screen (show full frame)', 'स्क्रीन में फिट करें (पूरा फ्रेम)')}
          data-testid="video-fit-toggle"
          className="w-9 h-9 rounded-full flex items-center justify-center bg-stone-800/90 hover:bg-stone-700 text-stone-200 shadow-lg"
        >
          {videoFit === 'contain' ? <Expand className="w-4 h-4" /> : <Shrink className="w-4 h-4" />}
        </button>

        <button
          onClick={onToggleFullscreen}
          aria-pressed={isFullscreen}
          aria-label={isFullscreen ? L('Exit fullscreen', 'फ़ुलस्क्रीन बंद करें') : L('Fullscreen', 'फ़ुलस्क्रीन')}
          title={isFullscreen ? L('Exit fullscreen', 'फ़ुलस्क्रीन बंद करें') : L('Fullscreen', 'फ़ुलस्क्रीन')}
          data-testid="video-fullscreen-toggle"
          className="w-9 h-9 rounded-full flex items-center justify-center bg-stone-800/90 hover:bg-stone-700 text-stone-200 shadow-lg"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <button
          onClick={onLeave}
          aria-label={L('Leave session', 'सत्र छोड़ें')}
          title={L('Leave session', 'सत्र छोड़ें')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-red-700/90 hover:bg-red-600 text-white border border-red-600 transition-all shadow-lg"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{L('Leave', 'छोड़ें')}</span>
        </button>
      </div>
    </div>
  );
}
