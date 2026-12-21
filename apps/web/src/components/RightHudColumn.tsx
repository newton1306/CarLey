import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ListMusic,
  Pause,
  Play,
  Plus,
  QrCode,
  SkipBack,
  SkipForward,
  ThumbsUp,
  Trash2,
  Youtube,
} from 'lucide-react';
import { extractYouTubeVideoId, type PlaybackState, type QueueTrack } from '@car-dash/shared';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';
import {
  resolveYouTubeTrack,
  searchYouTubeTracks,
  type YouTubeTrackCandidate,
} from '../services/roomClient';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface RightHudColumnProps {
  open: boolean;
  onToggleOpen: () => void;
  isDark: boolean;
  lang: Language;
  clientId: string;
  playback: PlaybackState;
  queue: QueueTrack[];
  guestsCount: number;
  onAddTrack: (track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>) => void;
  onRemoveTrack: (trackId: string) => void;
  onVoteTrack: (trackId: string) => void;
  onPlayNow: (trackId: string) => void;
  onControl: (action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state', isPlaying?: boolean) => void;
  onOpenQr: () => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

export function RightHudColumn({
  open,
  onToggleOpen,
  isDark,
  lang,
  clientId,
  playback,
  queue,
  guestsCount,
  onAddTrack,
  onRemoveTrack,
  onVoteTrack,
  onPlayNow,
  onControl,
  onOpenQr,
}: RightHudColumnProps) {
  const t = TRANSLATIONS[lang];
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<any>(null);
  const loadedVideoIdRef = useRef<string | null>(null);
  const onControlRef = useRef(onControl);
  onControlRef.current = onControl;

  const [searchInput, setSearchInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<YouTubeTrackCandidate[]>([]);

  const glassCls = isDark
    ? 'bg-slate-950/75 text-white border-white/15'
    : 'bg-white/82 text-slate-900 border-slate-900/12';
  const subCardCls = isDark ? 'bg-white/8 hover:bg-white/12' : 'bg-slate-900/6 hover:bg-slate-900/10';

  // Initialize YouTube IFrame Player once when mounted
  useEffect(() => {
    if (!open || !playerHostRef.current || ytPlayerRef.current) return;

    let cancelled = false;
    void loadYouTubeIframeApi().then(() => {
      if (cancelled || !playerHostRef.current || ytPlayerRef.current) return;
      ytPlayerRef.current = new window.YT.Player(playerHostRef.current, {
        width: '100%',
        height: '100%',
        videoId: playback.currentTrack?.videoId ?? '',
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          autoplay: playback.isPlaying ? 1 : 0,
        },
        events: {
          onStateChange: (ev: { data: number }) => {
            if (ev.data === 0) {
              // Ended -> advance queue
              onControlRef.current('next');
            } else if (ev.data === 1) {
              onControlRef.current('sync_state', true);
            } else if (ev.data === 2) {
              onControlRef.current('sync_state', false);
            }
          },
        },
      });
      loadedVideoIdRef.current = playback.currentTrack?.videoId ?? null;
    });

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Sync current track & play/pause state with YT Player
  useEffect(() => {
    const player = ytPlayerRef.current;
    if (!player || typeof player.loadVideoById !== 'function') return;

    const targetId = playback.currentTrack?.videoId ?? null;
    if (targetId && targetId !== loadedVideoIdRef.current) {
      loadedVideoIdRef.current = targetId;
      if (playback.isPlaying) {
        player.loadVideoById(targetId);
      } else {
        player.cueVideoById(targetId);
      }
      return;
    }

    if (!targetId) {
      loadedVideoIdRef.current = null;
      if (typeof player.stopVideo === 'function') player.stopVideo();
      return;
    }

    const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
    if (playback.isPlaying && state !== 1 && state !== 3) {
      player.playVideo();
    } else if (!playback.isPlaying && state === 1) {
      player.pauseVideo();
    }
  }, [playback.currentTrack?.videoId, playback.isPlaying]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setSearching(true);
    try {
      const directId = extractYouTubeVideoId(q);
      if (directId) {
        const resolved = await resolveYouTubeTrack(q).catch(() => null);
        onAddTrack(
          resolved
            ? { ...resolved, addedBy: 'iPad' }
            : {
                videoId: directId,
                title: `YouTube (${directId})`,
                artist: 'YouTube Music',
                thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
                addedBy: 'iPad',
              }
        );
        setSearchInput('');
        setSearchResults([]);
      } else {
        const found = await searchYouTubeTracks(q);
        setSearchResults(found);
      }
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  if (!open) {
    return (
      <div className="pointer-events-auto fixed right-3 top-20 z-20 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border backdrop-blur-xl shadow-xl font-bold text-sm transition active:scale-95 ${glassCls}`}
        >
          <ListMusic className="w-4 h-4 text-rose-400" />
          <span>{t.showMedia}</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <aside className={`pointer-events-auto fixed right-3 top-18 bottom-3 z-20 w-[330px] max-w-[34vw] flex flex-col gap-2.5 p-3 rounded-3xl border backdrop-blur-xl shadow-2xl overflow-hidden ${glassCls}`}>
      <div className="flex flex-col h-full gap-2.5">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-rose-400">
            <Youtube className="w-4 h-4" />
            <span>{t.musicPool}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenQr}
              className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-rose-300 text-[11px] font-bold"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{guestsCount > 0 ? `${guestsCount} online` : 'QR'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleOpen}
              title={t.hideCard}
              className={`p-1.5 rounded-xl transition ${subCardCls}`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* YouTube Embedded Player */}
        <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black/80 border border-white/10 shrink-0">
          <div ref={playerHostRef} className="w-full h-full" />
          {!playback.currentTrack && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-slate-300 pointer-events-none">
              <Youtube className="w-8 h-8 text-rose-500 mb-1.5 opacity-80" />
              <p className="text-xs font-semibold">{t.noMusic}</p>
            </div>
          )}
        </div>

        {/* Now Playing & Transport Controls */}
        <div className={`p-2.5 rounded-2xl flex flex-col gap-2 shrink-0 ${subCardCls}`}>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider font-bold text-rose-400">
              {t.nowPlaying}
            </div>
            <div className="text-sm font-extrabold truncate">
              {playback.currentTrack?.title ?? '—'}
            </div>
            <div className="text-[11px] opacity-70 truncate">
              {playback.currentTrack
                ? `${playback.currentTrack.artist} · by ${playback.currentTrack.addedBy}`
                : 'YouTube / YouTube Music'}
            </div>
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onControl('prev')}
              className={`p-3 rounded-2xl transition active:scale-90 ${subCardCls}`}
              aria-label="Previous track"
            >
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onControl(playback.isPlaying ? 'pause' : 'play')}
              className="p-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white shadow-lg transition active:scale-90"
              aria-label={playback.isPlaying ? 'Pause' : 'Play'}
            >
              {playback.isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
            </button>
            <button
              type="button"
              onClick={() => onControl('next')}
              className={`p-3 rounded-2xl transition active:scale-90 ${subCardCls}`}
              aria-label="Next track"
            >
              <SkipForward className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Inline Quick Add / Search */}
        <form onSubmit={handleQuickAdd} className="flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t.addSongPlaceholder}
            className={`flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-semibold outline-none border ${
              isDark
                ? 'bg-slate-900/80 border-white/15 text-white placeholder:text-slate-400 focus:border-rose-400'
                : 'bg-white border-slate-900/15 text-slate-900 placeholder:text-slate-400 focus:border-rose-500'
            }`}
          />
          <button
            type="submit"
            disabled={searching}
            className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0 active:scale-95 disabled:opacity-50"
          >
            {searching ? '...' : <Plus className="w-4 h-4" />}
          </button>
        </form>

        {/* Inline Search Results */}
        {searchResults.length > 0 && (
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto hud-scroll shrink-0 border-b border-white/10 pb-2">
            {searchResults.slice(0, 5).map((item) => (
              <button
                key={item.videoId}
                type="button"
                onClick={() => {
                  onAddTrack({
                    videoId: item.videoId,
                    title: item.title,
                    artist: item.artist,
                    thumbnail: item.thumbnail,
                    durationSec: item.durationSec,
                    addedBy: 'iPad',
                  });
                  setSearchResults([]);
                  setSearchInput('');
                }}
                className={`flex items-center gap-2 p-1.5 rounded-xl text-left transition ${subCardCls}`}
              >
                <img
                  src={item.thumbnail}
                  alt=""
                  className="w-10 h-7 rounded-md object-cover shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{item.title}</div>
                  <div className="text-[10px] opacity-65 truncate">{item.artist}</div>
                </div>
                <Plus className="w-4 h-4 text-rose-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Up Next Collaborative Queue */}
        <div className="flex items-center justify-between text-[11px] font-bold opacity-75 shrink-0">
          <span>
            {t.upNext} ({queue.length})
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1.5 pr-0.5">
          {queue.map((track) => {
            const hasVoted = track.votedBy.includes(clientId);
            return (
              <div
                key={track.id}
                className={`flex items-center gap-2 p-2 rounded-xl transition ${subCardCls}`}
              >
                <button
                  type="button"
                  onClick={() => onPlayNow(track.id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  <img
                    src={track.thumbnail}
                    alt=""
                    className="w-10 h-7 rounded-md object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{track.title}</div>
                    <div className="text-[10px] opacity-65 truncate">
                      {track.artist} · {track.addedBy}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onVoteTrack(track.id)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                    hasVoted
                      ? 'bg-sky-500 text-white'
                      : 'bg-white/10 hover:bg-white/20'
                  }`}
                >
                  <ThumbsUp className="w-3 h-3" />
                  <span>{track.votes}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveTrack(track.id)}
                  className="p-1.5 rounded-lg opacity-60 hover:opacity-100 hover:text-rose-400 shrink-0"
                  aria-label="Remove track"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
