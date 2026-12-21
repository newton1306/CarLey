import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Music2, Plus, Search, ThumbsUp, Wifi, Youtube } from 'lucide-react';
import { extractYouTubeVideoId, type RoomState } from '@car-dash/shared';
import {
  resolveYouTubeTrack,
  RoomClient,
  searchYouTubeTracks,
  type YouTubeTrackCandidate,
} from '../services/roomClient';
import { getOrCreateClientId } from '../services/storage';

export function MusicGuestPage({ roomId }: { roomId: string }) {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const [nickname, setNickname] = useState(
    () => localStorage.getItem('cardash_guest_name') || 'Guest'
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [roomState, setRoomState] = useState<RoomState | null>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<YouTubeTrackCandidate[]>([]);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const clientRef = useRef<RoomClient | null>(null);

  useEffect(() => {
    localStorage.setItem('cardash_guest_name', nickname);
  }, [nickname]);

  useEffect(() => {
    const client = new RoomClient(roomId, 'guest', clientId, {
      onState: setRoomState,
      onGps: () => {},
      onConnectionChange: setWsConnected,
    });
    clientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [roomId, clientId]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const directId = extractYouTubeVideoId(q);
      if (directId) {
        const resolved = await resolveYouTubeTrack(q).catch(() => null);
        setResults([
          resolved ?? {
            videoId: directId,
            title: `YouTube Track (${directId})`,
            artist: 'YouTube Music',
            thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
          },
        ]);
      } else {
        const list = await searchYouTubeTracks(q);
        setResults(list);
      }
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const addTrack = (item: YouTubeTrackCandidate) => {
    clientRef.current?.send({
      type: 'music:add',
      track: {
        videoId: item.videoId,
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
        durationSec: item.durationSec,
        addedBy: nickname.trim() || 'Guest',
      },
    });
    setAddedIds((prev) => new Set(prev).add(item.videoId));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 pb-10 max-w-lg mx-auto flex flex-col gap-4">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-2xl bg-rose-500/20 text-rose-400">
            <Music2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold">CarPool Music</h1>
            <p className="text-xs text-slate-400 font-mono">ROOM: {roomId}</p>
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${
            wsConnected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
          }`}
        >
          <Wifi className="w-3.5 h-3.5" />
          <span>{wsConnected ? 'Connected' : 'Connecting'}</span>
        </span>
      </header>

      {/* Nickname */}
      <div className="flex items-center gap-2 bg-slate-900 border border-white/10 rounded-2xl px-3.5 py-2.5">
        <span className="text-xs text-slate-400 font-bold shrink-0">ชื่อของคุณ:</span>
        <input
          type="text"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={20}
          className="flex-1 bg-transparent text-sm font-bold outline-none text-white"
        />
      </div>

      {/* Search / Paste Link */}
      <form onSubmit={handleSearch} className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาเพลง หรือวางลิงก์ YouTube / YT Music..."
            className="w-full pl-10 pr-3 py-3 rounded-2xl bg-slate-900 border border-white/15 text-sm font-semibold text-white placeholder:text-slate-500 outline-none focus:border-rose-400"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-4 py-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm shrink-0 active:scale-95 disabled:opacity-50"
        >
          {searching ? '...' : 'ค้นหา'}
        </button>
      </form>

      {/* Search Results */}
      {results.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
            ผลการค้นหา ({results.length})
          </h2>
          <div className="flex flex-col gap-2">
            {results.map((item) => {
              const added = addedIds.has(item.videoId);
              return (
                <div
                  key={item.videoId}
                  className="flex items-center gap-3 p-2.5 rounded-2xl bg-slate-900 border border-white/10"
                >
                  <img
                    src={item.thumbnail}
                    alt=""
                    className="w-16 h-11 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold truncate">{item.title}</div>
                    <div className="text-xs text-slate-400 truncate">
                      {item.artist} {item.durationText ? `· ${item.durationText}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => addTrack(item)}
                    className={`p-2.5 rounded-xl font-bold text-xs shrink-0 transition active:scale-90 ${
                      added
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                    }`}
                  >
                    {added ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Now Playing */}
      {roomState?.playback.currentTrack && (
        <section className="rounded-2xl bg-gradient-to-br from-rose-950/60 to-slate-900 border border-rose-500/30 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-rose-400 uppercase mb-2">
            <Youtube className="w-3.5 h-3.5" />
            <span>กำลังเล่นบน iPad</span>
          </div>
          <div className="flex items-center gap-3">
            <img
              src={roomState.playback.currentTrack.thumbnail}
              alt=""
              className="w-14 h-10 rounded-xl object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                {roomState.playback.currentTrack.title}
              </div>
              <div className="text-xs text-slate-300 truncate">
                {roomState.playback.currentTrack.artist} · เพิ่มโดย{' '}
                {roomState.playback.currentTrack.addedBy}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Shared Queue */}
      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
          คิวเพลงถัดไป ({roomState?.queue.length ?? 0})
        </h2>
        {(!roomState || roomState.queue.length === 0) && (
          <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-4 text-center text-xs text-slate-400">
            ยังไม่มีเพลงในคิว ค้นหาเพลงด้านบนหรือวางลิงก์ YouTube Music ได้เลย!
          </div>
        )}
        {roomState?.queue.map((track) => {
          const voted = track.votedBy.includes(clientId);
          return (
            <div
              key={track.id}
              className="flex items-center gap-3 p-2.5 rounded-2xl bg-slate-900 border border-white/10"
            >
              <img
                src={track.thumbnail}
                alt=""
                className="w-12 h-9 rounded-lg object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate">{track.title}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  เพิ่มโดย {track.addedBy}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  clientRef.current?.send({
                    type: 'music:vote',
                    trackId: track.id,
                    clientId,
                  })
                }
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                  voted ? 'bg-sky-500 text-white' : 'bg-white/10 hover:bg-white/20'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>{track.votes}</span>
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}
