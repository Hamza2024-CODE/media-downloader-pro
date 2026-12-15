import { useEffect, useMemo, useState } from 'react';
import {
  Car,
  ChevronLeft,
  Disc3,
  Globe,
  ListMusic,
  Loader2,
  Moon,
  Music,
  Pause,
  Play,
  Radio,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { AudioSpectrumVisualizer } from '../components/AudioSpectrumVisualizer';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatDuration } from '../lib/formatters';
import {
  ALGERIAN_GENRE_CONFIG,
  AlgerianGenreKey,
  fetchAlgerianMusic,
  fetchCollectionTracks,
  fetchMusicCollections,
  fetchTrendingMusicTracks,
  musicTrackToPlayableItem,
  searchMusicTracks,
  StreamMusicCollection,
  StreamMusicTrack,
} from '../lib/streamingApis';

type MusicTab = 'tracks' | 'algeria' | 'collections';

export function MusicStreamPage() {
  const { t, dir, pushToast } = useApp();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    playFile,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    setDisplayMode,
  } = usePlayer();

  const [tab, setTab] = useState<MusicTab>('algeria');
  const [algerianGenre, setAlgerianGenre] = useState<AlgerianGenreKey>('rai');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');

  const [tracks, setTracks] = useState<StreamMusicTrack[]>([]);
  const [algerianTracks, setAlgerianTracks] = useState<StreamMusicTrack[]>([]);
  const [algerianStations, setAlgerianStations] = useState<StreamMusicTrack[]>([]);
  const [collections, setCollections] = useState<StreamMusicCollection[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<StreamMusicCollection | null>(null);
  const [collectionTracks, setCollectionTracks] = useState<StreamMusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingCollection, setLoadingCollection] = useState(false);

  const algerianGenreItems: Array<{ key: AlgerianGenreKey; label: string }> = useMemo(
    () => [
      { key: 'rai', label: t.music.genreRai },
      { key: 'chaabi', label: t.music.genreChaabi },
      { key: 'kabyle', label: t.music.genreKabyle },
      { key: 'chaoui', label: t.music.genreChaoui },
      { key: 'andalous', label: t.music.genreAndalous },
      { key: 'variety', label: t.music.genreVariety },
    ],
    [t],
  );

  const loadGlobalData = async (searchText: string) => {
    setLoading(true);
    try {
      const [tr, col] = await Promise.all([
        searchText.trim() ? searchMusicTracks(searchText, 30) : fetchTrendingMusicTracks(30),
        fetchMusicCollections(searchText, 20),
      ]);
      setTracks(tr);
      setCollections(col);
    } catch {
      pushToast(t.music.loadError, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadAlgerianData = async (genre: AlgerianGenreKey, artistQuery: string) => {
    setLoading(true);
    try {
      const res = await fetchAlgerianMusic({ genre, query: artistQuery, countryCode: 'DZA' });
      setAlgerianTracks(res.tracks);
      setAlgerianStations(res.liveStations);
    } catch {
      pushToast(t.music.loadError, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'algeria') {
      void loadAlgerianData(algerianGenre, submittedQuery);
    } else if (tracks.length === 0 && collections.length === 0) {
      void loadGlobalData(submittedQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, algerianGenre]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    setSelectedCollection(null);
    setSubmittedQuery(cleaned);
    if (tab === 'algeria') {
      void loadAlgerianData(algerianGenre, cleaned);
    } else {
      void loadGlobalData(cleaned);
    }
  };

  const handleClearSearch = () => {
    setQuery('');
    setSubmittedQuery('');
    setSelectedCollection(null);
    if (tab === 'algeria') {
      void loadAlgerianData(algerianGenre, '');
    } else {
      void loadGlobalData('');
    }
  };

  const handleArtistChip = (artistName: string) => {
    setQuery(artistName);
    setSubmittedQuery(artistName);
    void loadAlgerianData(algerianGenre, artistName);
  };

  const openCollection = async (col: StreamMusicCollection) => {
    setSelectedCollection(col);
    setLoadingCollection(true);
    setCollectionTracks([]);
    try {
      const list = await fetchCollectionTracks(col.id);
      setCollectionTracks(list);
    } catch {
      pushToast(t.music.loadError, 'error');
    } finally {
      setLoadingCollection(false);
    }
  };

  const playableTracks = useMemo(() => tracks.map(musicTrackToPlayableItem), [tracks]);
  const playableAlgerianTracks = useMemo(
    () => [...algerianTracks, ...algerianStations].map(musicTrackToPlayableItem),
    [algerianStations, algerianTracks],
  );
  const playableCollectionTracks = useMemo(
    () => collectionTracks.map(musicTrackToPlayableItem),
    [collectionTracks],
  );

  const playStreamTrack = (track: StreamMusicTrack, list: ReturnType<typeof musicTrackToPlayableItem>[]) => {
    const item = musicTrackToPlayableItem(track);
    if (currentTrack?.uuid === item.uuid) {
      togglePlay();
      return;
    }
    void playFile(item, list);
  };

  const showActiveDeck = Boolean(
    currentTrack?.isStreaming && currentTrack.provider !== 'MP3Quran' && currentTrack.provider !== 'Quran.com',
  );

  return (
    <div className="space-y-4 pb-8">
      {/* Header & Search */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card space-y-4 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="accent-surface flex h-8 w-8 items-center justify-center rounded-xl">
                <Radio className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-extrabold tracking-tight sm:text-xl">{t.music.title}</h2>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t.music.subtitle}</p>
          </div>
          <span className="glass-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold">
            <Music className="h-3.5 w-3.5" />
            {tab === 'algeria' ? t.music.dzaCountryBadge : t.music.streamOnlyBadge}
          </span>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === 'algeria' ? t.music.algeriaSearchPlaceholder : t.music.searchPlaceholder}
              className="glass-input w-full ps-10 pe-9"
            />
            {query && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label={t.common.close}
                className="absolute top-1/2 end-2.5 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button type="submit" className="btn-primary shrink-0 px-5">
            <Search className="h-4 w-4" />
            <span>{t.music.searchAction}</span>
          </button>
        </form>

        {/* Segmented Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="glass-pill no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto p-1">
            <button
              type="button"
              onClick={() => {
                setTab('algeria');
                setSelectedCollection(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === 'algeria'
                  ? 'accent-surface shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{t.music.algeriaTab}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('tracks');
                setSelectedCollection(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === 'tracks'
                  ? 'accent-surface shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              <span>{t.music.tracksTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('collections')}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === 'collections'
                  ? 'accent-surface shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span>{t.music.collectionsTab}</span>
            </button>
          </div>

          {submittedQuery && (
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              {t.music.resultsFor}: “{submittedQuery}”
            </span>
          )}
        </div>

        {/* Algerian Genres + Quick Artist Chips */}
        {tab === 'algeria' && (
          <div className="space-y-2.5 border-t border-zinc-900/5 pt-3 dark:border-white/10">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {algerianGenreItems.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setSubmittedQuery('');
                    setQuery('');
                    setAlgerianGenre(g.key);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    algerianGenre === g.key
                      ? 'accent-surface shadow-sm'
                      : 'glass-pill text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {t.music.featuredArtists}:
              </span>
              {ALGERIAN_GENRE_CONFIG[algerianGenre].quickArtists.map((artist) => (
                <button
                  key={artist}
                  type="button"
                  onClick={() => handleArtistChip(artist)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                    submittedQuery.toLowerCase() === artist.toLowerCase()
                      ? 'accent-pill-active text-zinc-950 dark:text-white'
                      : 'border-zinc-900/10 bg-white/40 text-zinc-700 hover:bg-white/75 dark:border-white/10 dark:bg-white/5 dark:text-zinc-300'
                  }`}
                >
                  {artist}
                </button>
              ))}
            </div>
          </div>
        )}
      </motion.div>

      {/* Active Online Stream Controls Deck (Play / Pause / Seek / Volume / Visualizer / Car & AOD) */}
      {showActiveDeck && currentTrack && (
        <div className="glass-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="accent-surface relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl">
                <Disc3 className={`h-5 w-5 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '5s' }} />
                {currentTrack.thumbnailUrl && (
                  <img
                    src={currentTrack.thumbnailUrl}
                    alt={currentTrack.title}
                    className="absolute inset-0 h-full w-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold">{currentTrack.title}</p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {currentTrack.author} · {currentTrack.provider}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDisplayMode('car')}
                title={t.player.carModeBtn}
                className="glass-pill inline-flex h-9 w-9 items-center justify-center gap-1 text-[11px] font-bold sm:w-auto sm:px-3"
              >
                <Car className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.player.carModeBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('aod')}
                title={t.player.aodModeBtn}
                className="glass-pill inline-flex h-9 w-9 items-center justify-center gap-1 text-[11px] font-bold sm:w-auto sm:px-3"
              >
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">AOD</span>
              </button>
              <button
                type="button"
                onClick={prev}
                className="glass-pill flex h-9 w-9 items-center justify-center transition hover:scale-105"
                aria-label="Previous"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="accent-surface flex h-10 w-10 items-center justify-center rounded-full shadow-md transition hover:scale-105"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={next}
                className="glass-pill flex h-9 w-9 items-center justify-center transition hover:scale-105"
                aria-label="Next"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>
          </div>

          <AudioSpectrumVisualizer bars={24} height={38} />

          {/* Seek & Volume Bar */}
          <div className="grid gap-3 sm:grid-cols-[1fr_170px] sm:items-center">
            <div className="flex items-center gap-2.5" dir="ltr">
              <span className="w-10 text-end text-[11px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatDuration(Math.floor(currentTime))}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(duration || currentTrack.duration_seconds || 1, 1)}
                value={Math.min(currentTime, Math.max(duration || currentTrack.duration_seconds || 1, 1))}
                onChange={(e) => seek(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-300 dark:bg-white/15"
                style={{ accentColor: 'var(--mdp-accent)' }}
              />
              <span className="w-10 text-[11px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatDuration(Math.floor(duration || currentTrack.duration_seconds || 0))}
              </span>
            </div>

            <div className="flex items-center gap-2" dir="ltr">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/10"
              >
                {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-300 dark:bg-white/15"
                style={{ accentColor: 'var(--mdp-accent)' }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Content Area */}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="glass-card h-24 animate-pulse p-4" />
          ))}
        </div>
      ) : tab === 'algeria' ? (
        <div className="space-y-4">
          {algerianStations.length > 0 && (
            <div className="glass-card space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {t.music.liveRadioLabel} ({algerianStations.length})
                </span>
                <span className="glass-pill px-2.5 py-0.5 text-[10px] font-bold">DZA</span>
              </div>
              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                {algerianStations.map((st) => {
                  const active = currentTrack?.uuid === `stream-music-${st.source}-${st.id}`;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => playStreamTrack(st, playableAlgerianTracks)}
                      className={`glass-subcard flex min-w-[210px] shrink-0 items-center gap-2.5 p-2.5 text-start transition ${
                        active ? 'ring-2 ring-[var(--mdp-accent)]' : 'hover:bg-white/60 dark:hover:bg-white/10'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active ? 'accent-surface' : 'bg-zinc-900/5 dark:bg-white/10'
                        }`}
                      >
                        {active && isPlaying ? <Pause className="h-4 w-4" /> : <Radio className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold">{st.title}</p>
                        <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">{st.artist}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {algerianTracks.length === 0 && algerianStations.length === 0 ? (
            <div className="glass-card p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              {t.music.emptyTracks}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {algerianTracks.map((track) => {
                const active = currentTrack?.uuid === `stream-music-${track.source}-${track.id}`;
                return (
                  <div
                    key={track.id}
                    onClick={() => playStreamTrack(track, playableAlgerianTracks)}
                    className={`glass-card group flex cursor-pointer items-center gap-3 p-3 transition hover:-translate-y-0.5 ${
                      active ? 'ring-2 ring-[var(--mdp-accent)]' : ''
                    }`}
                  >
                    <div className="accent-surface relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl">
                      <Music className="h-5 w-5" />
                      {track.artworkUrl && (
                        <img
                          src={track.artworkUrl}
                          alt={track.title}
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      )}
                      <div
                        className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {active && isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{track.title}</p>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{track.artist}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400">
                        <span className="truncate">{track.genreOrAlbum}</span>
                        {track.duration > 0 && (
                          <>
                            <span>·</span>
                            <span dir="ltr" className="tabular-nums">
                              {formatDuration(track.duration)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'tracks' ? (
        tracks.length === 0 ? (
          <div className="glass-card p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            {t.music.emptyTracks}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tracks.map((track) => {
              const active = currentTrack?.uuid === `stream-music-${track.source}-${track.id}`;
              return (
                <div
                  key={track.id}
                  onClick={() => playStreamTrack(track, playableTracks)}
                  className={`glass-card group flex cursor-pointer items-center gap-3 p-3 transition hover:-translate-y-0.5 ${
                    active ? 'ring-2 ring-[var(--mdp-accent)]' : ''
                  }`}
                >
                  <div className="accent-surface relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl">
                    <Music className="h-5 w-5" />
                    {track.artworkUrl && (
                      <img
                        src={track.artworkUrl}
                        alt={track.title}
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    )}
                    <div
                      className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {active && isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{track.title}</p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{track.artist}</p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="truncate">{track.genreOrAlbum}</span>
                      {track.duration > 0 && (
                        <>
                          <span>·</span>
                          <span dir="ltr" className="tabular-nums">
                            {formatDuration(track.duration)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : selectedCollection ? (
        <div className="space-y-3">
          <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedCollection(null)}
                className="glass-pill inline-flex h-9 w-9 shrink-0 items-center justify-center"
                aria-label="Back"
              >
                <ChevronLeft className={`h-4 w-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
              </button>
              <div className="accent-surface relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl">
                <ListMusic className="h-5 w-5" />
                {selectedCollection.artworkUrl && (
                  <img
                    src={selectedCollection.artworkUrl}
                    alt={selectedCollection.title}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold">{selectedCollection.title}</p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {selectedCollection.creator} ·{' '}
                  {selectedCollection.isAlbum ? t.music.albumLabel : t.music.playlistLabel}
                </p>
              </div>
            </div>

            {collectionTracks.length > 0 && (
              <button
                type="button"
                onClick={() => playStreamTrack(collectionTracks[0], playableCollectionTracks)}
                className="btn-primary text-xs"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t.music.playAll}</span>
              </button>
            )}
          </div>

          {loadingCollection ? (
            <div className="glass-card flex items-center justify-center gap-2 p-8 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t.common.loading}</span>
            </div>
          ) : collectionTracks.length === 0 ? (
            <div className="glass-card p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t.music.emptyTracks}
            </div>
          ) : (
            <div className="glass-card divide-y divide-zinc-900/5 overflow-hidden dark:divide-white/10">
              {collectionTracks.map((track, idx) => {
                const active = currentTrack?.uuid === `stream-music-${track.source}-${track.id}`;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => playStreamTrack(track, playableCollectionTracks)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition ${
                      active ? 'accent-pill-active' : 'hover:bg-zinc-900/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-6 text-center text-xs font-bold tabular-nums text-zinc-400">
                        {active && isPlaying ? (
                          <Pause className="mx-auto h-3.5 w-3.5 text-[var(--mdp-accent)]" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{track.title}</p>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{track.artist}</p>
                      </div>
                    </div>
                    {track.duration > 0 && (
                      <span dir="ltr" className="text-xs font-medium tabular-nums text-zinc-400">
                        {formatDuration(track.duration)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : collections.length === 0 ? (
        <div className="glass-card p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          {t.music.emptyCollections}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => void openCollection(col)}
              className="glass-card group flex flex-col overflow-hidden p-3 text-start transition hover:-translate-y-0.5"
            >
              <div className="accent-surface relative mb-3 flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl">
                <ListMusic className="h-8 w-8 opacity-75" />
                {col.artworkUrl && (
                  <img
                    src={col.artworkUrl}
                    alt={col.title}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <span className="glass-pill absolute bottom-2 start-2 px-2.5 py-0.5 text-[10px] font-bold">
                  {col.isAlbum ? t.music.albumLabel : t.music.playlistLabel}
                </span>
              </div>
              <p className="truncate text-sm font-extrabold">{col.title}</p>
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                {col.creator} · {col.trackCount} {t.music.tracksCount}
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
