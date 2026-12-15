import { Capacitor } from '@capacitor/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Car,
  Clock,
  Disc3,
  DownloadCloud,
  Film,
  FolderPlus,
  HardDrive,
  Heart,
  ListMusic,
  Maximize2,
  Moon,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Subtitles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AudioSpectrumVisualizer } from '../components/AudioSpectrumVisualizer';
import { useApp } from '../context/AppContext';
import {
  EQ_FREQUENCIES,
  EqPresetKey,
  PlayableItem,
  usePlayer,
} from '../context/PlayerContext';
import { api } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/formatters';
import { parseSubtitles, SubtitleCue } from '../lib/subtitles';
import { LibraryFile } from '../types/api';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

export function PlayerPage() {
  const { t, pushToast } = useApp();
  const {
    queue,
    currentTrack,
    streamUrl,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    playbackRate,
    shuffle,
    repeatMode,
    loadingStream,
    scanningPhoneMedia,
    sleepRemainingSeconds,
    sleepEndOfTrack,
    eqEnabled,
    eqPreset,
    eqBands,
    customPlaylists,
    videoRef,
    mergeLibraryFiles,
    loadPhoneMedia,
    playFile,
    playLocalDeviceFiles,
    togglePlay,
    next,
    prev,
    seek,
    skipBy,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    setSleepTimer,
    setEqEnabled,
    applyEqPreset,
    setEqBandGain,
    setDisplayMode,
    createCustomPlaylist,
    deleteCustomPlaylist,
    toggleTrackInPlaylist,
    setIsPlaying,
    setCurrentTime,
    setDuration,
  } = usePlayer();

  const [filter, setFilter] = useState<'all' | 'audio' | 'video' | 'phone' | 'playlists'>('all');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('favorites');
  const [newPlaylistName, setNewPlaylistName] = useState<string>('');
  const [showEqPanel, setShowEqPanel] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showLyricsPanel, setShowLyricsPanel] = useState(false);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);

  const { data: libraryFiles } = useQuery({
    queryKey: ['library-files-for-player'],
    queryFn: async () => {
      const res = await api.get<{ data: LibraryFile[] }>('/library', { params: { sort: 'newest' } });
      return res.data.data;
    },
  });

  // Merge library files cleanly with scanned phone files & manually opened tracks
  useEffect(() => {
    if (!libraryFiles) return;
    mergeLibraryFiles(libraryFiles);
  }, [libraryFiles, mergeLibraryFiles]);

  // Sync video element when playing a video track
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !currentTrack || currentTrack.media_type !== 'video' || !streamUrl) return;
    if (vid.src !== streamUrl) {
      vid.src = streamUrl;
    }
    vid.volume = volume;
    vid.muted = muted;
    vid.playbackRate = playbackRate;
    void vid.play().catch(() => setIsPlaying(false));
  }, [currentTrack, streamUrl, videoRef]);

  // Auto-load library subtitles when track changes
  useEffect(() => {
    setCues([]);
    if (!currentTrack || !currentTrack.has_subtitle || currentTrack.id <= 0) return;
    let active = true;
    void api
      .get(`/library/${currentTrack.id}/subtitle`, { responseType: 'text' })
      .then((res) => {
        if (!active) return;
        const raw = typeof res.data === 'string' ? res.data : '';
        if (raw) {
          setCues(parseSubtitles(raw));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentTrack?.id, currentTrack?.has_subtitle]);

  const activeCue = useMemo(
    () => cues.find((c) => currentTime >= c.start && currentTime <= c.end) || null,
    [cues, currentTime],
  );

  const filteredQueue = useMemo(() => {
    if (filter === 'all') return queue;
    if (filter === 'phone') return queue.filter((item) => item.isPhoneMedia || Boolean(item.localObjectUrl));
    if (filter === 'playlists') {
      const pl = customPlaylists.find((p) => p.id === selectedPlaylistId) || customPlaylists[0];
      if (!pl) return [];
      const set = new Set(pl.trackIds);
      return queue.filter((item) => set.has(item.id));
    }
    return queue.filter((item) => item.media_type === filter);
  }, [customPlaylists, filter, queue, selectedPlaylistId]);

  const handleFullscreen = () => {
    const el = videoRef.current || videoStageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const handlePiP = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if ('requestPictureInPicture' in vid && typeof vid.requestPictureInPicture === 'function') {
        await vid.requestPictureInPicture();
      } else {
        pushToast('Picture-in-Picture is not supported in this browser.', 'info');
      }
    } catch {
      pushToast('Unable to enter Picture-in-Picture.', 'error');
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-5 overflow-x-hidden">
      {/* Compact Clean Header */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{t.player.title}</h2>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*,.mp3,.mp4,.m4a,.wav,.flac,.opus,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void playLocalDeviceFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          {Capacitor.isNativePlatform() && (
            <button
              type="button"
              disabled={scanningPhoneMedia}
              onClick={() => {
                setFilter('phone');
                void loadPhoneMedia(true);
              }}
              title={t.player.scanPhoneBtn}
              className="btn-secondary h-9 w-9 rounded-full p-0"
            >
              <Smartphone className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-primary rounded-full px-3.5 py-2 text-xs">
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t.player.openDeviceFile}</span>
          </button>
        </div>
      </div>

      {/* Single-Row Horizontal Segmented Filter Pill */}
      <div className="glass-pill no-scrollbar flex w-full items-center gap-1 overflow-x-auto p-1 sm:w-fit">
        {(
          [
            { id: 'all', label: t.player.allTab, icon: Disc3 },
            { id: 'audio', label: t.player.musicTab, icon: Music },
            { id: 'video', label: t.player.videoTab, icon: Film },
            { id: 'playlists', label: t.player.playlistsTab, icon: ListMusic },
            ...(Capacitor.isNativePlatform()
              ? [{ id: 'phone', label: t.player.deviceTab, icon: HardDrive }]
              : []),
          ] as Array<{ id: 'all' | 'audio' | 'video' | 'phone' | 'playlists'; label: string; icon: typeof Disc3 }>
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                if (tab.id === 'phone') {
                  void loadPhoneMedia(true);
                }
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'accent-surface shadow-sm'
                  : 'text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10'
              }`}
            >
              <tab.icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Lightweight Studio Tools Strip (no bulky wrapping box) */}
      <div className="space-y-2.5">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowSleepMenu((s) => !s)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-xl transition ${
                sleepRemainingSeconds !== null || sleepEndOfTrack
                  ? 'accent-surface border-transparent'
                  : 'border-zinc-900/10 bg-white/45 text-zinc-700 hover:bg-white/70 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>
                {sleepEndOfTrack
                  ? t.player.sleepEndTrack
                  : sleepRemainingSeconds !== null
                    ? `${formatDuration(sleepRemainingSeconds)}`
                    : t.player.sleepTimer}
              </span>
            </button>
            {showSleepMenu && (
              <div className="glass-card absolute start-0 top-10 z-30 w-44 space-y-1 p-2 shadow-xl">
                {[15, 30, 45, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setSleepTimer(mins);
                      setShowSleepMenu(false);
                    }}
                    className="block w-full rounded-lg px-3 py-1.5 text-start text-xs hover:bg-zinc-100 dark:hover:bg-white/10"
                  >
                    {mins} min
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setSleepTimer('end');
                    setShowSleepMenu(false);
                  }}
                  className="block w-full rounded-lg px-3 py-1.5 text-start text-xs hover:bg-zinc-100 dark:hover:bg-white/10"
                >
                  {t.player.sleepEndTrack}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSleepTimer(null);
                    setShowSleepMenu(false);
                  }}
                  className="block w-full rounded-lg px-3 py-1.5 text-start text-xs text-rose-500 hover:bg-rose-500/10"
                >
                  {t.player.sleepOff}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowEqPanel((s) => !s)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              eqEnabled || showEqPanel
                ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                : 'border-zinc-200 bg-white/70 text-zinc-700 hover:bg-zinc-100 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{t.player.equalizer}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLyricsPanel((s) => !s)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-xl transition ${
              cues.length > 0 || showLyricsPanel
                ? 'accent-surface border-transparent'
                : 'border-zinc-900/10 bg-white/45 text-zinc-700 hover:bg-white/70 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300'
            }`}
          >
            <Subtitles className="h-3.5 w-3.5" />
            <span>{t.player.lyricsSubtitles}</span>
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('car')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-900/10 bg-white/45 px-3 py-1.5 text-xs font-semibold text-zinc-700 backdrop-blur-xl transition hover:bg-white/70 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300"
          >
            <Car className="h-3.5 w-3.5" />
            <span>{t.player.carModeBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('aod')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-900/10 bg-white/45 px-3 py-1.5 text-xs font-semibold text-zinc-700 backdrop-blur-xl transition hover:bg-white/70 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300"
          >
            <Moon className="h-3.5 w-3.5" />
            <span>{t.player.aodModeBtn}</span>
          </button>

          {currentTrack && (
            <button
              type="button"
              onClick={() => toggleTrackInPlaylist('favorites', currentTrack.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-xl transition ${
                customPlaylists.find((p) => p.id === 'favorites')?.trackIds.includes(currentTrack.id)
                  ? 'accent-surface border-transparent'
                  : 'border-zinc-900/10 bg-white/45 text-zinc-700 hover:bg-white/70 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300'
              }`}
            >
              <Heart className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Equalizer Panel */}
        {showEqPanel && (
          <div className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/15 dark:bg-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={eqEnabled}
                  onChange={(e) => setEqEnabled(e.target.checked)}
                  className="rounded border-zinc-300 accent-zinc-950 dark:accent-white"
                />
                <span>{t.player.equalizer}</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: 'flat', label: t.player.eqPresetFlat },
                    { key: 'bass', label: t.player.eqPresetBass },
                    { key: 'vocal', label: t.player.eqPresetVocal },
                    { key: 'podcast', label: t.player.eqPresetPodcast },
                    { key: 'treble', label: t.player.eqPresetTreble },
                  ] as Array<{ key: EqPresetKey; label: string }>
                ).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => applyEqPreset(preset.key)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      eqPreset === preset.key && eqEnabled
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'bg-white text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-5 gap-3">
              {EQ_FREQUENCIES.map((freq, idx) => (
                <div key={freq} className="flex flex-col items-center gap-1">
                  <span className="font-mono text-[10px] text-zinc-500">
                    {eqBands[idx] > 0 ? `+${eqBands[idx]}` : eqBands[idx]} dB
                  </span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={eqBands[idx]}
                    onChange={(e) => setEqBandGain(idx, Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-zinc-950 dark:accent-white"
                  />
                  <span className="text-[10px] font-semibold text-zinc-500">
                    {freq >= 1000 ? `${freq / 1000}kHz` : `${freq}Hz`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Synced Subtitles & Lyrics Panel */}
        {showLyricsPanel && (
          <div className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/15 dark:bg-white/5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">{t.player.lyricsSubtitles}</span>
              <input
                ref={subtitleInputRef}
                type="file"
                accept=".srt,.vtt,.txt"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const text = await f.text();
                  setCues(parseSubtitles(text));
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => subtitleInputRef.current?.click()}
                className="btn-secondary px-2.5 py-1 text-[11px]"
              >
                {t.player.loadSubtitleFile}
              </button>
            </div>
            {cues.length === 0 ? (
              <p className="text-xs text-zinc-500">{t.player.noLyricsLoaded}</p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto pe-1">
                {cues.map((cue) => {
                  const isActive = activeCue?.id === cue.id;
                  return (
                    <button
                      key={cue.id}
                      type="button"
                      onClick={() => seek(cue.start)}
                      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs transition ${
                        isActive
                          ? 'bg-zinc-950 font-semibold text-white dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="shrink-0 font-mono text-[10px] opacity-70">
                        {formatDuration(Math.floor(cue.start))}
                      </span>
                      <span className="flex-1">{cue.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Split: Player Stage + Up Next Queue */}
      <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Stage */}
        <div className="glass-card min-w-0 overflow-hidden flex flex-col justify-between p-4 sm:p-6 lg:col-span-2">
          {!currentTrack ? (
            <div className="flex min-h-[290px] w-full min-w-0 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-zinc-300 p-5 text-center dark:border-white/15 sm:min-h-[340px] sm:p-8">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 sm:h-16 sm:w-16">
                <Disc3 className="h-7 w-7 sm:h-8 sm:w-8" />
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400 sm:text-sm">{t.player.empty}</p>
              <div className="flex w-full flex-wrap justify-center gap-2.5">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-primary text-xs">
                  <FolderPlus className="h-4 w-4" />
                  <span>{t.player.openDeviceFile}</span>
                </button>
                <Link to="/downloader" className="btn-secondary text-xs">
                  <DownloadCloud className="h-4 w-4" />
                  <span>{t.player.goDownloader}</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="min-w-0 space-y-4 sm:space-y-5">
              {/* Video Cinema or Music Vinyl Stage */}
              {currentTrack.media_type === 'video' ? (
                <div ref={videoStageRef} className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
                  <video
                    ref={videoRef}
                    playsInline
                    onClick={togglePlay}
                    onDoubleClick={handleFullscreen}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => next()}
                    className="aspect-video w-full bg-black object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePiP()}
                    title={t.player.pipMode}
                    className="absolute bottom-3 end-14 rounded-xl border border-white/20 bg-black/75 p-2 text-white backdrop-blur transition hover:bg-black"
                  >
                    <PictureInPicture2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    title={t.player.fullscreen}
                    className="absolute bottom-3 end-3 rounded-xl border border-white/20 bg-black/75 p-2 text-white backdrop-blur transition hover:bg-black"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                  {activeCue && (
                    <div className="pointer-events-none absolute inset-x-4 bottom-12 text-center">
                      <span className="inline-block rounded-lg bg-black/80 px-3 py-1 text-xs font-medium text-white backdrop-blur sm:text-sm">
                        {activeCue.text}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="glass-subcard flex flex-col items-center justify-center px-6 py-10">
                  <div className="relative flex h-44 w-44 items-center justify-center rounded-full border-4 border-zinc-900 bg-zinc-950 text-white shadow-xl dark:border-white/25">
                    <div
                      className={`flex h-full w-full items-center justify-center rounded-full bg-[repeating-radial-gradient(circle_at_center,#171717_0,#171717_4px,#0a0a0a_5px,#0a0a0a_9px)] ${
                        isPlaying ? 'animate-spin' : ''
                      }`}
                      style={{ animationDuration: '9s' }}
                    >
                      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/30 bg-white text-zinc-950">
                        <Music className="h-6 w-6" />
                      </div>
                    </div>
                  </div>
                  <AudioSpectrumVisualizer bars={26} height={44} className="mt-5 w-full max-w-sm" />
                </div>
              )}

              {/* Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                    {t.player.nowPlaying} · {currentTrack.container.toUpperCase()}
                  </p>
                  <h3 className="truncate text-lg font-bold">{currentTrack.title}</h3>
                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                    {currentTrack.author || currentTrack.provider} · {formatBytes(currentTrack.file_size_bytes)}
                  </p>
                </div>
                {loadingStream && (
                  <span className="rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-semibold dark:border-white/20">
                    {t.common.loading}
                  </span>
                )}
              </div>

              {/* Scrubber */}
              <div className="space-y-1.5">
                <input
                  type="range"
                  min={0}
                  max={duration > 0 ? duration : 1}
                  step={0.2}
                  value={Math.min(currentTime, duration || 1)}
                  onChange={(e) => seek(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-zinc-950 dark:accent-white"
                />
                <div className="flex justify-between font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>{formatDuration(Math.floor(currentTime))}</span>
                  <span>{formatDuration(Math.floor(duration || 0))}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-white/10">
                <div className="flex w-full flex-wrap items-center justify-center gap-1 sm:w-auto sm:gap-2">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    title={t.player.shuffle}
                    className={`rounded-xl p-2.5 transition ${
                      shuffle
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10'
                    }`}
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => skipBy(-10)}
                    title="-10s"
                    className="rounded-xl p-2 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={prev}
                    className="rounded-xl p-2.5 text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/10"
                  >
                    <SkipBack className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-950 text-white shadow-md transition hover:opacity-90 active:scale-95 dark:bg-white dark:text-zinc-950"
                  >
                    {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={next}
                    className="rounded-xl p-2.5 text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/10"
                  >
                    <SkipForward className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => skipBy(10)}
                    title="+10s"
                    className="rounded-xl p-2 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={cycleRepeat}
                    title={
                      repeatMode === 'one'
                        ? t.player.repeatOne
                        : repeatMode === 'all'
                          ? t.player.repeatAll
                          : t.player.repeatOff
                    }
                    className={`rounded-xl p-2.5 transition ${
                      repeatMode !== 'off'
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10'
                    }`}
                  >
                    {repeatMode === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
                  </button>
                </div>

                {/* Speed Pills & Volume */}
                <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto">
                  <div
                    role="group"
                    aria-label={t.player.speed}
                    className="inline-flex items-center rounded-2xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/15 dark:bg-white/5"
                  >
                    {SPEEDS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setPlaybackRate(sp)}
                        className={`rounded-xl px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                          playbackRate === sp
                            ? 'bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950'
                            : 'text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="rounded-xl p-2 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                    >
                      {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-20 cursor-pointer accent-zinc-950 dark:accent-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Up Next Queue */}
        <div className="glass-card min-w-0 overflow-hidden flex flex-col p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {t.player.upNext}
            </h3>
            <span className="rounded-lg bg-zinc-100 px-2.5 py-0.5 text-xs font-bold dark:bg-white/10">
              {filteredQueue.length}
            </span>
          </div>

          {filter === 'playlists' && (
            <div className="mb-3 space-y-2 border-b border-zinc-200 pb-3 dark:border-white/10">
              <div className="flex flex-wrap gap-1.5">
                {customPlaylists.map((pl) => (
                  <div key={pl.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        selectedPlaylistId === pl.id
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                      }`}
                    >
                      {pl.name} ({pl.trackIds.length})
                    </button>
                    {pl.id !== 'favorites' && (
                      <button
                        type="button"
                        onClick={() => {
                          deleteCustomPlaylist(pl.id);
                          setSelectedPlaylistId('favorites');
                        }}
                        className="text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder={t.player.newPlaylistPlaceholder}
                  className="glass-input min-w-0 flex-1 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    createCustomPlaylist(newPlaylistName);
                    setNewPlaylistName('');
                  }}
                  className="btn-secondary px-2.5 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.player.createPlaylist}</span>
                </button>
              </div>
            </div>
          )}

          {filteredQueue.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">{t.player.empty}</p>
          ) : (
            <div className="max-h-[460px] min-w-0 space-y-2 overflow-y-auto overflow-x-hidden pe-1">
              {filteredQueue.map((item: PlayableItem) => {
                const isActive = currentTrack?.id === item.id;
                const activePlId = filter === 'playlists' ? selectedPlaylistId : 'favorites';
                const inPl = customPlaylists.find((p) => p.id === activePlId)?.trackIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border p-2.5 transition ${
                      isActive
                        ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                        : 'border-zinc-200 bg-white/50 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void playFile(item, filteredQueue)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-start"
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isActive
                            ? 'bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200'
                        }`}
                      >
                        {item.media_type === 'video' ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold">{item.title}</p>
                        <p
                          dir="ltr"
                          className={`inline-block truncate text-[11px] tabular-nums ${
                            isActive ? 'opacity-80' : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {item.container.toUpperCase()} · {formatDuration(item.duration_seconds)} ·{' '}
                          {formatBytes(item.file_size_bytes)}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleTrackInPlaylist(activePlId, item.id)}
                      title={t.player.addToPlaylist}
                      className={`shrink-0 rounded-lg p-1.5 ${
                        inPl
                          ? isActive
                            ? 'text-white dark:text-zinc-950'
                            : 'text-zinc-950 dark:text-white'
                          : 'opacity-40 hover:opacity-100'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${inPl ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
