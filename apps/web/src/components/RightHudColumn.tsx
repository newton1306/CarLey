import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Film,
  KeyRound,
  ListMusic,
  Music2,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  SkipBack,
  SkipForward,
  Smartphone,
  ThumbsUp,
  Trash2,
  UserX,
} from 'lucide-react';
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  type ConnectedPhoneDevice,
  type PlaybackState,
  type QueueTrack,
} from '@car-dash/shared';
import type { Language } from '../i18n';
import { TRANSLATIONS } from '../i18n';
import {
  loadYouTubeIframeApi,
  resolvePlaylistTracks,
  searchYouTubeTracks,
  type YouTubeTrackCandidate,
} from '../services/youtube';

export type RightPanelTab = 'media' | 'devices';

interface RightHudColumnProps {
  open: boolean;
  onToggleOpen: () => void;
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  isDark: boolean;
  lang: Language;
  clientId: string;
  playback: PlaybackState;
  queue: QueueTrack[];
  devices: ConnectedPhoneDevice[];
  hubStatus?: 'connecting' | 'ready' | 'error';
  activeGpsDeviceId: string | null;
  ytApiKey: string;
  onSaveYtApiKey: (key: string) => void;
  onSelectGpsDevice: (deviceId: string | null) => void;
  onKickDevice: (deviceId: string) => void;
  onRetryHub?: () => void;
  onAddTrack: (track: Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>) => void;
  onAddTracksBatch: (tracks: Array<Omit<QueueTrack, 'id' | 'votes' | 'votedBy' | 'addedAt'>>) => void;
  onRemoveTrack: (trackId: string) => void;
  onVoteTrack: (trackId: string) => void;
  onPlayNow: (trackId: string) => void;
  onControl: (action: 'play' | 'pause' | 'next' | 'prev' | 'sync_state', isPlaying?: boolean) => void;
  onOpenQr: () => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function RightHudColumn({
  open,
  onToggleOpen,
  activeTab,
  onChangeTab,
  isDark,
  lang,
  clientId,
  playback,
  queue,
  devices,
  hubStatus = 'ready',
  activeGpsDeviceId,
  ytApiKey,
  onSaveYtApiKey,
  onSelectGpsDevice,
  onKickDevice,
  onRetryHub,
  onAddTrack,
  onAddTracksBatch,
  onRemoveTrack,
  onVoteTrack,
  onPlayNow,
  onControl,
  onOpenQr,
  onNotify,
}: RightHudColumnProps) {
  const t = TRANSLATIONS[lang];
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<any>(null);
  const loadedVideoIdRef = useRef<string | null>(null);
  const onControlRef = useRef(onControl);
  onControlRef.current = onControl;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const latestPlaybackRef = useRef(playback);
  latestPlaybackRef.current = playback;
  const latestQueueLenRef = useRef(queue.length);
  latestQueueLenRef.current = queue.length;
  const suppressSyncUntilRef = useRef(0);
  const consecutiveErrorCountRef = useRef(0);
  const queueListRef = useRef<HTMLDivElement | null>(null);
  const prevRowTopsRef = useRef<Map<string, number>>(new Map());
  const blockedTextRef = useRef(t.ytEmbedBlocked);
  blockedTextRef.current = t.ytEmbedBlocked;

  // Default to Audio/Music mode instead of Video mode; user can toggle anytime
  const [videoMode, setVideoMode] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<YouTubeTrackCandidate[]>([]);
  const [pendingPlaylist, setPendingPlaylist] = useState<{
    tracks: YouTubeTrackCandidate[];
    title?: string;
  } | null>(null);
  const [searchStatusMsg, setSearchStatusMsg] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState(ytApiKey);
  const [keySaved, setKeySaved] = useState(false);

  useEffect(() => {
    setKeyDraft(ytApiKey);
  }, [ytApiKey]);

  const surfaceCls = isDark
    ? 'bg-[#16181D]/92 text-[#F4F5F7] border-white/[0.08]'
    : 'bg-[#F7F8FA]/94 text-[#171A20] border-black/[0.08]';
  const dividerCls = isDark ? 'border-white/[0.08]' : 'border-black/[0.08]';
  const mutedCls = isDark ? 'text-[#8E939E]' : 'text-[#5C5E62]';
  const subtleBtnCls = isDark
    ? 'bg-white/[0.06] hover:bg-white/[0.11]'
    : 'bg-black/[0.05] hover:bg-black/[0.09]';

  const initPlayer = useCallback(() => {
    if (!playerHostRef.current || ytPlayerRef.current) return;
    let cancelled = false;
    void loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !playerHostRef.current || ytPlayerRef.current || !window.YT?.Player) {
          return;
        }
        const initialTrackId = latestPlaybackRef.current.currentTrack?.videoId ?? '';
        const shouldAutoPlay = latestPlaybackRef.current.isPlaying;
        ytPlayerRef.current = new window.YT.Player(playerHostRef.current, {
          width: '100%',
          height: '100%',
          host: 'https://www.youtube-nocookie.com',
          videoId: initialTrackId,
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            autoplay: shouldAutoPlay ? 1 : 0,
          },
          events: {
            onReady: (ev: { target: any }) => {
              setPlayerReady(true);
              const latest = latestPlaybackRef.current;
              const targetId = latest.currentTrack?.videoId ?? null;
              if (targetId && typeof ev.target?.loadVideoById === 'function') {
                loadedVideoIdRef.current = targetId;
                suppressSyncUntilRef.current = Date.now() + 900;
                if (latest.isPlaying) {
                  ev.target.loadVideoById(targetId);
                  window.setTimeout(() => {
                    try {
                      const st = ev.target?.getPlayerState?.();
                      if (latestPlaybackRef.current.isPlaying && st !== 1 && st !== 3) {
                        setAutoplayBlocked(true);
                      }
                    } catch {
                      // Ignore
                    }
                  }, 1500);
                } else {
                  ev.target.cueVideoById(targetId);
                }
              }
            },
            onStateChange: (ev: { data: number }) => {
              if (ev.data === 0) {
                setAutoplayBlocked(false);
                consecutiveErrorCountRef.current = 0;
                onControlRef.current('next');
              } else if (ev.data === 1) {
                setAutoplayBlocked(false);
                consecutiveErrorCountRef.current = 0;
                if (Date.now() > suppressSyncUntilRef.current) {
                  onControlRef.current('sync_state', true);
                }
              } else if (ev.data === 2) {
                if (Date.now() > suppressSyncUntilRef.current) {
                  onControlRef.current('sync_state', false);
                }
              }
            },
            onError: (ev: { data: number }) => {
              if ([2, 5, 100, 101, 150].includes(ev.data)) {
                setAutoplayBlocked(false);
                onNotifyRef.current?.(blockedTextRef.current, 'error');
                consecutiveErrorCountRef.current += 1;
                if (
                  latestQueueLenRef.current > 0 &&
                  consecutiveErrorCountRef.current <= latestQueueLenRef.current
                ) {
                  onControlRef.current('next');
                } else {
                  consecutiveErrorCountRef.current = 0;
                  onControlRef.current('sync_state', false);
                }
              }
            },
          },
        });
        loadedVideoIdRef.current = initialTrackId || null;
      })
      .catch(() => {
        // Offline boot: will retry when online event fires
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Mount YouTube IFrame Player ONCE and NEVER unmount when panel collapses or switches tabs!
  useEffect(() => {
    const cleanup = initPlayer();
    const handleOnline = () => {
      if (!ytPlayerRef.current) {
        initPlayer();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
      cleanup?.();
    };
  }, [initPlayer]);

  useEffect(() => {
    if (!playerReady) return;
    const player = ytPlayerRef.current;
    if (!player || typeof player.loadVideoById !== 'function') return;

    const targetId = playback.currentTrack?.videoId ?? null;
    if (targetId && targetId !== loadedVideoIdRef.current) {
      loadedVideoIdRef.current = targetId;
      suppressSyncUntilRef.current = Date.now() + 900;
      if (playback.isPlaying) {
        player.loadVideoById(targetId);
      } else {
        setAutoplayBlocked(false);
        player.cueVideoById(targetId);
      }
      return;
    }

    if (!targetId) {
      loadedVideoIdRef.current = null;
      setAutoplayBlocked(false);
      suppressSyncUntilRef.current = Date.now() + 600;
      if (typeof player.stopVideo === 'function') player.stopVideo();
      return;
    }

    const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
    if (playback.isPlaying && state !== 1 && state !== 3) {
      suppressSyncUntilRef.current = Date.now() + 900;
      player.playVideo();
      window.setTimeout(() => {
        try {
          const st = player.getPlayerState?.();
          if (latestPlaybackRef.current.isPlaying && st !== 1 && st !== 3) {
            setAutoplayBlocked(true);
          }
        } catch {
          // Ignore
        }
      }, 1300);
    } else if (!playback.isPlaying && (state === 1 || state === 3)) {
      setAutoplayBlocked(false);
      suppressSyncUntilRef.current = Date.now() + 900;
      player.pauseVideo();
    } else if (!playback.isPlaying) {
      setAutoplayBlocked(false);
    }
  }, [playback.currentTrack?.videoId, playback.isPlaying, playerReady]);

  const enqueueCandidate = (item: YouTubeTrackCandidate) => {
    const isDup =
      playback.currentTrack?.videoId === item.videoId ||
      queue.some((q) => q.videoId === item.videoId);
    if (isDup) {
      onNotify?.(t.ytDuplicate, 'info');
      return;
    }
    onAddTrack({
      videoId: item.videoId,
      title: item.title,
      artist: item.artist,
      thumbnail: item.thumbnail,
      durationSec: item.durationSec,
      addedBy: 'iPad',
    });
    onNotify?.(t.ytAdded, 'success');
  };

  // Smooth FLIP slide-up animation whenever tracks reorder or finish and cycle to bottom
  useLayoutEffect(() => {
    const container = queueListRef.current;
    if (!container) return;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-track-id]'));
    const nextTops = new Map<string, number>();

    for (const row of rows) {
      const id = row.dataset.trackId;
      if (!id) continue;
      const newTop = row.getBoundingClientRect().top;
      nextTops.set(id, newTop);
      const prevTop = prevRowTopsRef.current.get(id);
      if (typeof prevTop !== 'number') continue;
      const deltaY = prevTop - newTop;
      if (Math.abs(deltaY) < 2) continue;

      if (deltaY > 0) {
        // Track moved UP (e.g. next songs shifting upward when active song finishes)
        row.style.transition = 'none';
        row.style.transform = `translateY(${deltaY}px)`;
        void row.offsetHeight;
        requestAnimationFrame(() => {
          row.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
          row.style.transform = 'translateY(0)';
        });
      } else if (deltaY < -30) {
        // Finished track cycled to bottom -> gentle fade/settle in
        row.style.transition = 'none';
        row.style.opacity = '0.25';
        row.style.transform = 'translateY(14px)';
        void row.offsetHeight;
        requestAnimationFrame(() => {
          row.style.transition =
            'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease';
          row.style.opacity = '1';
          row.style.transform = 'translateY(0)';
        });
      }
    }

    prevRowTopsRef.current = nextTops;
  }, [playback.currentTrack?.id, queue]);

  const enqueueBatch = (items: YouTubeTrackCandidate[], skipDupToast = false) => {
    const existingIds = new Set<string>(queue.map((q) => q.videoId));
    if (playback.currentTrack?.videoId) existingIds.add(playback.currentTrack.videoId);
    const fresh = items.filter((item) => !existingIds.has(item.videoId));
    if (fresh.length === 0) {
      if (!skipDupToast) onNotify?.(t.ytDuplicate, 'info');
      return;
    }
    onAddTracksBatch(
      fresh.map((item) => ({
        videoId: item.videoId,
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
        durationSec: item.durationSec,
        addedBy: 'iPad',
      }))
    );
    onNotify?.(`${t.playlistAdded} (+${fresh.length})`, 'success');
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setSearching(true);
    setPendingPlaylist(null);
    setSearchStatusMsg(null);
    try {
      const playlistId = extractYouTubePlaylistId(q);
      const videoId = extractYouTubeVideoId(q);

      if (playlistId) {
        setSearchStatusMsg(t.playlistResolving);
        const isPurePlaylist = !videoId || /\/playlist\b/i.test(q);
        const [playlistRes, singleRes] = await Promise.all([
          resolvePlaylistTracks(
            playlistId,
            ytApiKey,
            videoId ?? undefined,
            isPurePlaylist
              ? (extra) => enqueueBatch(extra, true)
              : (extra) => {
                  setPendingPlaylist((prev) => {
                    if (!prev) return prev;
                    const seen = new Set(prev.tracks.map((tr) => tr.videoId));
                    const add = extra.filter((tr) => !seen.has(tr.videoId));
                    return add.length > 0 ? { ...prev, tracks: [...prev.tracks, ...add] } : prev;
                  });
                }
          ),
          !isPurePlaylist && videoId ? searchYouTubeTracks(q, ytApiKey) : Promise.resolve(null),
        ]);

        if (playlistRes.error === 'invalid_key' || singleRes?.error === 'invalid_key') {
          setSearchResults([]);
          setSearchStatusMsg(t.ytKeyInvalid);
          onNotify?.(t.ytKeyInvalid, 'error');
          return;
        }

        if (isPurePlaylist) {
          if (playlistRes.tracks.length > 0) {
            enqueueBatch(playlistRes.tracks);
            setSearchInput('');
            setSearchResults([]);
            setSearchStatusMsg(null);
          } else {
            setSearchResults([]);
            setSearchStatusMsg(t.playlistEmpty);
          }
          return;
        }

        // Video link with &list=...: show the song result + option to add full playlist
        const singleTracks = singleRes?.results ?? [];
        if (playlistRes.tracks.length > 1) {
          setPendingPlaylist({ tracks: playlistRes.tracks, title: playlistRes.title });
          setSearchResults(singleTracks.length > 0 ? singleTracks : [playlistRes.tracks[0]]);
          setSearchStatusMsg(null);
          return;
        }
        if (singleTracks.length === 1) {
          enqueueCandidate(singleTracks[0]);
          setSearchInput('');
          setSearchResults([]);
          setSearchStatusMsg(null);
          return;
        }
      }

      const { results, error } = await searchYouTubeTracks(q, ytApiKey);
      if (error === 'invalid_key') {
        setSearchResults([]);
        setSearchStatusMsg(t.ytKeyInvalid);
        onNotify?.(t.ytKeyInvalid, 'error');
        return;
      }
      if (error === 'network' && results.length === 0) {
        setSearchResults([]);
        setSearchStatusMsg(t.searchError);
        return;
      }
      if (results.length === 1 && videoId) {
        enqueueCandidate(results[0]);
        setSearchInput('');
        setSearchResults([]);
      } else if (results.length === 0) {
        setSearchResults([]);
        setSearchStatusMsg(t.ytSearchEmpty);
      } else {
        setSearchResults(results);
      }
    } catch {
      setSearchResults([]);
      setSearchStatusMsg(t.searchError);
    } finally {
      setSearching(false);
    }
  };

  const handleUnlockPlay = () => {
    setAutoplayBlocked(false);
    try {
      suppressSyncUntilRef.current = Date.now() + 900;
      ytPlayerRef.current?.playVideo?.();
    } catch {
      // Ignore
    }
    onControl('play');
  };

  return (
    <>
      {/* Collapsed Expand Button (renders only when collapsed, while <aside> stays alive behind map!) */}
      {!open && (
        <div className="relative z-10 pointer-events-auto self-start flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={onToggleOpen}
            aria-label={t.showRight}
            className={`px-3.5 py-2.5 rounded-xl border backdrop-blur-2xl shadow-sm flex items-center gap-2 text-xs font-semibold max-w-[200px] transition active:scale-95 ${surfaceCls}`}
          >
            <ListMusic className="w-4 h-4 text-[#3E6AE1] shrink-0" />
            <span className="truncate max-w-[130px]">
              {playback.currentTrack ? playback.currentTrack.title : t.showRight}
            </span>
            <ChevronLeft className="w-4 h-4 shrink-0" />
          </button>
        </div>
      )}

      {/* Keep <aside> and YouTube IFrame ALWAYS mounted in the same React tree position! */}
      <aside
        aria-hidden={!open}
        style={
          open
            ? undefined
            : {
                position: 'fixed',
                right: 8,
                bottom: 8,
                width: 328,
                height: 240,
                display: 'flex',
                flexDirection: 'column',
                zIndex: -10,
                pointerEvents: 'none',
                overflow: 'hidden',
              }
        }
        className={
          open
            ? `relative z-10 pointer-events-auto h-full max-h-full w-[328px] max-w-[44vw] min-[900px]:max-w-[34vw] shrink-0 rounded-2xl border backdrop-blur-2xl shadow-xl flex flex-col overflow-hidden ${surfaceCls}`
            : 'fixed right-2 bottom-2 w-[328px] h-[240px] flex flex-col pointer-events-none -z-10 overflow-hidden'
        }
      >
        {/* Header Tabs + Audio/Video Toggle */}
        <div className={`p-2.5 border-b shrink-0 flex items-center justify-between gap-2 ${dividerCls}`}>
          <div className={`flex-1 min-w-0 grid grid-cols-2 p-0.5 rounded-xl ${isDark ? 'bg-black/35' : 'bg-black/[0.05]'}`}>
            <button
              type="button"
              onClick={() => onChangeTab('media')}
              className={`h-7 px-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap flex items-center justify-center gap-1 transition ${
                activeTab === 'media'
                  ? isDark
                    ? 'bg-[#2A2D35] text-white shadow-sm'
                    : 'bg-white text-[#171A20] shadow-sm'
                  : mutedCls
              }`}
            >
              <ListMusic className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.mediaTab}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('devices')}
              className={`h-7 px-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap flex items-center justify-center gap-1 transition ${
                activeTab === 'devices'
                  ? isDark
                    ? 'bg-[#2A2D35] text-white shadow-sm'
                    : 'bg-white text-[#171A20] shadow-sm'
                  : mutedCls
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {t.devicesTab} ({devices.length})
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleOpen}
            title={t.hidePanel}
            aria-label={t.hidePanel}
            className={`p-1.5 rounded-lg transition shrink-0 ${subtleBtnCls}`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Body Stack: Media stays full-sized & opacity-100 behind opaque Devices layer */}
        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Media Tab */}
          <div
            aria-hidden={activeTab !== 'media'}
            className={`absolute inset-0 flex flex-col ${
              activeTab === 'media' ? 'z-10 pointer-events-auto' : 'z-0 pointer-events-none'
            }`}
          >
            {/* YouTube Player Area (Audio Cover Mode by default, toggleable to Video Mode) */}
            <div className="p-3 pb-2 shrink-0">
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
                  {videoMode
                    ? lang === 'th'
                      ? 'โหมดวิดีโอ'
                      : 'Video Mode'
                    : lang === 'th'
                    ? 'โหมดเพลง (เสียง)'
                    : 'Music Mode'}
                </span>
                <button
                  type="button"
                  onClick={() => setVideoMode((v) => !v)}
                  className={`h-6 px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 transition ${
                    videoMode ? 'bg-[#3E6AE1] text-white' : subtleBtnCls
                  }`}
                >
                  {videoMode ? <Music2 className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                  <span>
                    {videoMode
                      ? lang === 'th'
                        ? 'สลับเป็นเพลง'
                        : 'Audio'
                      : lang === 'th'
                      ? 'สลับเป็นวิดีโอ'
                      : 'Video'}
                  </span>
                </button>
              </div>

              <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black">
                {/* Underlying YouTube IFrame stays visible-sized so Safari never throttles audio */}
                <div ref={playerHostRef} className="w-full h-full" />

                {/* Music Mode Artwork Cover */}
                {!videoMode && (
                  <div
                    className={`absolute inset-0 z-10 flex items-center gap-3 p-3.5 transition-colors ${
                      isDark ? 'bg-[#101217]' : 'bg-[#ECEEF2]'
                    }`}
                  >
                    {playback.currentTrack ? (
                      <>
                        <img
                          src={playback.currentTrack.thumbnail}
                          alt=""
                          className="w-20 h-20 rounded-xl object-cover shrink-0 shadow-md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#3E6AE1] mb-0.5">
                            {playback.isPlaying
                              ? lang === 'th'
                                ? 'กำลังเล่นเพลง'
                                : 'Playing'
                              : lang === 'th'
                              ? 'หยุดชั่วคราว'
                              : 'Paused'}
                          </div>
                          <div className="text-xs font-bold line-clamp-2 leading-snug">
                            {playback.currentTrack.title}
                          </div>
                          <div className={`text-[11px] truncate mt-1 ${mutedCls}`}>
                            {playback.currentTrack.artist}
                          </div>
                          {autoplayBlocked && (
                            <button
                              type="button"
                              onClick={handleUnlockPlay}
                              className="mt-1.5 px-2.5 py-1 rounded-lg bg-[#3E6AE1] text-white text-[10px] font-bold inline-flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" />
                              <span>{t.tapToUnlockYt}</span>
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className={`w-full text-center text-xs font-medium px-2 ${mutedCls}`}>
                        {t.noMusic}
                      </div>
                    )}
                  </div>
                )}

                {/* Empty state in Video Mode */}
                {videoMode && !playback.currentTrack && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-[#A3A7B0] pointer-events-none">
                    <p className="text-xs font-medium leading-relaxed">{t.noMusic}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Now Playing & Transport Controls */}
            <div className={`px-3.5 pb-3 border-b shrink-0 ${dividerCls}`}>
              <div className="min-w-0 mb-2">
                <div className="text-sm font-semibold truncate">
                  {playback.currentTrack?.title ?? '—'}
                </div>
                <div className={`text-[11px] truncate ${mutedCls}`}>
                  {playback.currentTrack
                    ? `${playback.currentTrack.artist} · ${playback.currentTrack.addedBy}`
                    : 'YouTube / YouTube Music'}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onControl('prev')}
                  className={`h-10 flex-1 rounded-xl flex items-center justify-center transition active:scale-95 ${subtleBtnCls}`}
                  aria-label="Previous"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onControl(playback.isPlaying ? 'pause' : 'play')}
                  className="h-10 flex-[1.4] rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white flex items-center justify-center transition active:scale-95"
                  aria-label="Play or Pause"
                >
                  {playback.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onControl('next')}
                  className={`h-10 flex-1 rounded-xl flex items-center justify-center transition active:scale-95 ${subtleBtnCls}`}
                  aria-label="Next"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search / Paste Link + Queue */}
            <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-hidden">
              <form onSubmit={handleQuickAdd} className="flex items-center gap-1.5 shrink-0">
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    if (searchStatusMsg) setSearchStatusMsg(null);
                    if (pendingPlaylist) setPendingPlaylist(null);
                  }}
                  placeholder={t.addSongPlaceholder}
                  aria-label={t.addSongPlaceholder}
                  className={`flex-1 min-w-0 h-9 px-3 rounded-xl text-base sm:text-xs font-medium outline-none border ${
                    isDark
                      ? 'bg-black/35 border-white/10 text-white placeholder:text-[#8E939E] focus:border-[#3E6AE1]'
                      : 'bg-white border-black/10 text-[#171A20] placeholder:text-[#5C5E62] focus:border-[#3E6AE1]'
                  }`}
                />
                <button
                  type="submit"
                  disabled={searching}
                  aria-label={t.search}
                  className="h-9 w-9 rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white flex items-center justify-center shrink-0 disabled:opacity-50"
                >
                  {searching ? <span className="text-xs">...</span> : <Plus className="w-4 h-4" />}
                </button>
              </form>

              {searchStatusMsg && (
                <div className={`text-[11px] px-2.5 py-2 rounded-xl shrink-0 ${subtleBtnCls} ${mutedCls}`}>
                  {searchStatusMsg}
                </div>
              )}

              {pendingPlaylist && pendingPlaylist.tracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    enqueueBatch(pendingPlaylist.tracks);
                    setPendingPlaylist(null);
                    setSearchResults([]);
                    setSearchInput('');
                    setSearchStatusMsg(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition"
                >
                  <ListMusic className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {t.playlistDetectedBtn} ({pendingPlaylist.tracks.length})
                  </span>
                </button>
              )}

              {searchResults.length > 0 && (
                <div
                  className={`flex flex-col gap-1 max-h-36 overflow-y-auto hud-scroll pb-2 border-b shrink-0 ${dividerCls}`}
                >
                  {searchResults.slice(0, 6).map((item) => (
                    <button
                      key={item.videoId}
                      type="button"
                      onClick={() => {
                        enqueueCandidate(item);
                        setPendingPlaylist(null);
                        setSearchResults([]);
                        setSearchInput('');
                        setSearchStatusMsg(null);
                      }}
                      className={`flex items-center gap-2 p-1.5 rounded-xl text-left transition ${subtleBtnCls}`}
                    >
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="w-10 h-7 rounded-md object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{item.title}</div>
                        <div className={`text-[10px] truncate ${mutedCls}`}>{item.artist}</div>
                      </div>
                      <Plus className="w-4 h-4 text-[#3E6AE1] shrink-0" />
                    </button>
                  ))}
                </div>
              )}

              <div className={`text-[11px] font-semibold shrink-0 ${mutedCls}`}>
                {lang === 'th' ? 'รายการเพลง' : 'Playlist'} (
                {queue.length + (playback.currentTrack ? 1 : 0)})
              </div>

              <div
                ref={queueListRef}
                className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1 pr-0.5"
              >
                {playback.currentTrack && (
                  <div
                    key={playback.currentTrack.id}
                    data-track-id={playback.currentTrack.id}
                    className={`flex items-center gap-2 p-2 rounded-xl border ${
                      isDark
                        ? 'bg-[#3E6AE1]/18 border-[#3E6AE1]/55 text-[#F4F5F7]'
                        : 'bg-[#3E6AE1]/10 border-[#3E6AE1]/45 text-[#171A20]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onControl(playback.isPlaying ? 'pause' : 'play')}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      <div className="relative shrink-0">
                        <img
                          src={playback.currentTrack.thumbnail}
                          alt=""
                          className="w-10 h-7 rounded-md object-cover ring-2 ring-[#3E6AE1]"
                        />
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#3E6AE1] border border-white animate-pulse" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-[#3E6AE1] uppercase tracking-wide flex items-center gap-1">
                          <span>
                            {playback.isPlaying
                              ? lang === 'th'
                                ? 'กำลังเล่น'
                                : 'Playing'
                              : lang === 'th'
                              ? 'หยุดชั่วคราว'
                              : 'Paused'}
                          </span>
                        </div>
                        <div className="text-xs font-bold truncate">
                          {playback.currentTrack.title}
                        </div>
                        <div className={`text-[10px] truncate ${mutedCls}`}>
                          {playback.currentTrack.artist} · {playback.currentTrack.addedBy}
                        </div>
                      </div>
                    </button>
                    <span className="px-2 py-1 rounded-lg bg-[#3E6AE1] text-white text-[10px] font-bold shrink-0">
                      {playback.isPlaying ? (
                        <Pause className="w-3 h-3" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                    </span>
                  </div>
                )}

                {queue.map((track) => {
                  const hasVoted = track.votedBy.includes(clientId);
                  return (
                    <div
                      key={track.id}
                      data-track-id={track.id}
                      className={`flex items-center gap-2 p-1.5 rounded-xl transition ${subtleBtnCls}`}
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
                          <div className="text-xs font-semibold truncate">{track.title}</div>
                          <div className={`text-[10px] truncate ${mutedCls}`}>
                            {track.artist} · {track.addedBy}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onVoteTrack(track.id)}
                        aria-label={`Vote for ${track.title}`}
                        className={`h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0 ${
                          hasVoted ? 'bg-[#3E6AE1] text-white' : subtleBtnCls
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        <span>{track.votes}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveTrack(track.id)}
                        aria-label={`Remove ${track.title}`}
                        className="p-1.5 rounded-lg opacity-60 hover:opacity-100 hover:text-red-500 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Connected Devices Tab (opaque surface on z-20 covering Media seamlessly) */}
          {activeTab === 'devices' && (
            <div
              className={`relative z-20 flex-1 min-h-0 flex flex-col p-3.5 gap-3 overflow-hidden ${
                isDark ? 'bg-[#16181D]' : 'bg-[#F7F8FA]'
              }`}
            >
              <button
                type="button"
                onClick={onOpenQr}
                className="w-full h-10 rounded-xl bg-[#3E6AE1] hover:bg-[#3457B2] text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0 transition active:scale-[0.98]"
              >
                <QrCode className="w-4 h-4" />
                <span>{t.pairPhone}</span>
              </button>

              {hubStatus !== 'ready' && (
                <div
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-[11px] font-semibold shrink-0 ${
                    hubStatus === 'connecting'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                      : 'bg-red-500/10 border-red-500/30 text-red-500'
                  }`}
                >
                  <span>
                    {hubStatus === 'connecting' ? 'Connecting Hub...' : 'Hub Disconnected'}
                  </span>
                  {onRetryHub && (
                    <button
                      type="button"
                      onClick={onRetryHub}
                      className="px-2 py-1 rounded-lg bg-[#3E6AE1] text-white text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{lang === 'th' ? 'เชื่อมต่อใหม่' : 'Retry'}</span>
                    </button>
                  )}
                </div>
              )}

              <div className={`text-[11px] font-semibold shrink-0 ${mutedCls}`}>
                {t.connectedDevices} ({devices.length})
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-2">
                {devices.length === 0 && (
                  <div className={`text-xs text-center py-8 px-3 rounded-xl ${subtleBtnCls} ${mutedCls}`}>
                    {t.noDevices}
                  </div>
                )}

                {devices.map((dev) => {
                  const isGpsActive = activeGpsDeviceId === dev.deviceId;
                  return (
                    <div
                      key={dev.deviceId}
                      className={`p-2.5 rounded-xl border flex flex-col gap-2 ${
                        isGpsActive
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : `${dividerCls} ${subtleBtnCls}`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <span className="text-xs font-bold truncate">{dev.deviceName}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded ${subtleBtnCls}`}>
                              {dev.platform}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 truncate ${mutedCls}`}>
                            {dev.lastCommand || 'Connected'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onKickDevice(dev.deviceId)}
                          title={t.disconnect}
                          aria-label={`${t.disconnect} ${dev.deviceName}`}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/15 shrink-0"
                        >
                          <UserX className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectGpsDevice(isGpsActive ? null : dev.deviceId)}
                          className={`flex-1 h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
                            isGpsActive
                              ? 'bg-emerald-600 text-white'
                              : dev.gpsSharing
                              ? 'bg-emerald-500/20 text-emerald-500'
                              : subtleBtnCls
                          }`}
                        >
                          <Compass className="w-3 h-3" />
                          <span>{isGpsActive ? t.activeGps : t.useGps}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={`pt-2.5 border-t shrink-0 ${dividerCls}`}>
                <label className={`text-[10px] font-semibold flex items-center gap-1 mb-1.5 ${mutedCls}`}>
                  <KeyRound className="w-3 h-3" />
                  <span>{t.ytKeyLabel}</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder="AIza..."
                    aria-label={t.ytKeyLabel}
                    className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg text-base sm:text-xs outline-none border ${
                      isDark
                        ? 'bg-black/35 border-white/10 text-white'
                        : 'bg-white border-black/10 text-[#171A20]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onSaveYtApiKey(keyDraft.trim());
                      setKeySaved(true);
                      window.setTimeout(() => setKeySaved(false), 1800);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#3E6AE1] text-white text-[11px] font-semibold shrink-0"
                  >
                    {keySaved ? t.ytKeySaved : 'Save'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
