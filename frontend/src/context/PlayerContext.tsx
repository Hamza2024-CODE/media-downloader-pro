import { Capacitor } from '@capacitor/core';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, resolveServerUrl } from '../lib/api';
import { getLocalNativeFileUri, LocalMedia } from '../lib/localEngine';
import { LibraryFile } from '../types/api';

export interface PlayableItem extends LibraryFile {
  localObjectUrl?: string;
  contentUri?: string;
  filePath?: string | null;
  isPhoneMedia?: boolean;
  remoteStreamUrl?: string;
  thumbnailUrl?: string;
  isStreaming?: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type EqPresetKey = 'flat' | 'bass' | 'vocal' | 'podcast' | 'treble';

export type PlayerDisplayMode = 'car' | 'aod' | null;

export interface AodSettings {
  enabled: boolean;
  showTrackArtist: boolean;
  showQuranReciter: boolean;
  showControls: boolean;
  showClockDate: boolean;
  amoledPowerSave: boolean;
}

export const DEFAULT_AOD_SETTINGS: AodSettings = {
  enabled: true,
  showTrackArtist: true,
  showQuranReciter: true,
  showControls: true,
  showClockDate: true,
  amoledPowerSave: true,
};

const AOD_STORAGE_KEY = 'mdp_aod_settings_v1';

export interface CustomPlaylist {
  id: string;
  name: string;
  trackIds: number[];
}

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export const EQ_PRESETS: Record<EqPresetKey, number[]> = {
  flat: [0, 0, 0, 0, 0],
  bass: [7, 5, 1, -1, 0],
  vocal: [-2, 1, 5, 4, 1],
  podcast: [-4, 0, 5, 4, -1],
  treble: [-1, 0, 2, 5, 7],
};

const PLAYLISTS_STORAGE_KEY = 'mdp_custom_playlists_v1';
const EQ_STORAGE_KEY = 'mdp_eq_state_v1';

interface PlayerContextValue {
  queue: PlayableItem[];
  currentIndex: number;
  currentTrack: PlayableItem | null;
  streamUrl: string | null;
  nativeBgUri: string | null;
  usingNativeBg: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  loadingStream: boolean;
  scanningPhoneMedia: boolean;
  phoneMediaLoaded: boolean;
  sleepRemainingSeconds: number | null;
  sleepEndOfTrack: boolean;
  eqEnabled: boolean;
  eqPreset: EqPresetKey;
  eqBands: number[];
  displayMode: PlayerDisplayMode;
  aodSettings: AodSettings;
  customPlaylists: CustomPlaylist[];
  audioRef: React.RefObject<HTMLAudioElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  setQueue: React.Dispatch<React.SetStateAction<PlayableItem[]>>;
  mergeLibraryFiles: (files: LibraryFile[]) => void;
  loadPhoneMedia: (promptPermission?: boolean) => Promise<void>;
  playFile: (file: PlayableItem, playlist?: PlayableItem[]) => Promise<void>;
  playLocalDeviceFiles: (files: FileList) => Promise<void>;
  togglePlay: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  skipBy: (delta: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setSleepTimer: (mode: number | 'end' | null) => void;
  setEqEnabled: (enabled: boolean) => void;
  applyEqPreset: (preset: EqPresetKey) => void;
  setEqBandGain: (index: number, db: number) => void;
  setDisplayMode: (mode: PlayerDisplayMode) => void;
  updateAodSettings: (patch: Partial<AodSettings>) => void;
  createCustomPlaylist: (name: string) => void;
  deleteCustomPlaylist: (id: string) => void;
  toggleTrackInPlaylist: (playlistId: string, trackId: number) => void;
  closePlayer: () => void;
  setIsPlaying: (playing: boolean) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (dur: number) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<PlayableItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [nativeBgUri, setNativeBgUri] = useState<string | null>(null);
  const [usingNativeBg, setUsingNativeBg] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [loadingStream, setLoadingStream] = useState(false);
  const [scanningPhoneMedia, setScanningPhoneMedia] = useState(false);
  const [phoneMediaLoaded, setPhoneMediaLoaded] = useState(false);

  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
  const [sleepEndOfTrack, setSleepEndOfTrack] = useState(false);

  const [eqEnabled, setEqEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(EQ_STORAGE_KEY);
      return saved ? Boolean(JSON.parse(saved).enabled) : false;
    } catch {
      return false;
    }
  });
  const [eqPreset, setEqPreset] = useState<EqPresetKey>(() => {
    try {
      const saved = localStorage.getItem(EQ_STORAGE_KEY);
      return saved ? (JSON.parse(saved).preset as EqPresetKey) || 'flat' : 'flat';
    } catch {
      return 'flat';
    }
  });
  const [eqBands, setEqBands] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(EQ_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed?.bands) && parsed.bands.length === 5 ? parsed.bands : [...EQ_PRESETS.flat];
    } catch {
      return [...EQ_PRESETS.flat];
    }
  });
  const [displayMode, setDisplayMode] = useState<PlayerDisplayMode>(null);
  const [aodSettings, setAodSettings] = useState<AodSettings>(() => {
    try {
      const raw = localStorage.getItem(AOD_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_AOD_SETTINGS, ...(JSON.parse(raw) as Partial<AodSettings>) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_AOD_SETTINGS;
  });

  const updateAodSettings = useCallback((patch: Partial<AodSettings>) => {
    setAodSettings((prev) => {
      const nextSettings = { ...prev, ...patch };
      try {
        localStorage.setItem(AOD_STORAGE_KEY, JSON.stringify(nextSettings));
      } catch {
        // ignore quota errors
      }
      return nextSettings;
    });
  }, []);

  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(() => {
    try {
      const raw = localStorage.getItem(PLAYLISTS_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as CustomPlaylist[];
    } catch {
      // Fallback below
    }
    return [{ id: 'favorites', name: 'Favorites', trackIds: [] }];
  });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoBgHandoffRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const eqNodesMapRef = useRef<WeakMap<HTMLMediaElement, BiquadFilterNode[]>>(new WeakMap());

  const isNative = Capacitor.isNativePlatform();

  const currentTrack = useMemo(
    () => (currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null),
    [queue, currentIndex],
  );

  // Auto-enter Always-On Display (AOD) after 25s of standby idle while audio plays
  useEffect(() => {
    if (!aodSettings.enabled || !isPlaying || displayMode !== null) return;
    if (currentTrack?.media_type === 'video') return;

    let timerId: number | null = null;
    const armTimer = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setDisplayMode('aod');
      }, 25000);
    };

    armTimer();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, armTimer, { passive: true }));
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, armTimer));
    };
  }, [aodSettings.enabled, currentTrack?.media_type, displayMode, isPlaying]);

  const mergeLibraryFiles = useCallback((files: LibraryFile[]) => {
    const unlocked = files.filter((f) => !f.is_locked && f.media_type !== 'image');
    setQueue((prev) => {
      const keepNonLib = prev.filter((item) => item.localObjectUrl || item.isPhoneMedia || item.remoteStreamUrl);
      const seen = new Set(keepNonLib.map((item) => item.id));
      const libItems = unlocked.filter((f) => !seen.has(f.id));
      return [...libItems, ...keepNonLib];
    });
  }, []);

  const loadPhoneMedia = useCallback(
    async (promptPermission = true) => {
      if (!isNative) return;
      try {
        if (!promptPermission) {
          const perm = await LocalMedia.hasPhoneMediaPermission();
          if (!perm.granted) return;
        }
        setScanningPhoneMedia(true);
        const res = await LocalMedia.scanPhoneMedia();
        const mapped: PlayableItem[] = (res.items || []).map((it) => ({
          id: it.id,
          uuid: `phone-${it.id}`,
          download_job_id: 0,
          title: it.title,
          display_filename: it.display_filename,
          container: it.container,
          mime_type: it.mime_type,
          media_type: it.media_type,
          file_size_bytes: it.file_size_bytes,
          duration_seconds: it.duration_seconds ?? null,
          provider: 'phone',
          author: it.author,
          quality_label: 'Phone',
          scan_status: 'local',
          has_thumbnail: false,
          has_subtitle: false,
          created_at: new Date().toISOString(),
          contentUri: it.content_uri,
          filePath: it.file_path ?? null,
          isPhoneMedia: true,
        }));
        setQueue((prev) => {
          const existing = prev.filter((item) => !item.isPhoneMedia);
          return [...existing, ...mapped];
        });
        setPhoneMediaLoaded(true);
      } catch {
        // Ignore if user denied permission
      } finally {
        setScanningPhoneMedia(false);
      }
    },
    [isNative],
  );

  // Auto-load phone media if permission was already granted on previous launch
  useEffect(() => {
    if (isNative) {
      void loadPhoneMedia(false);
    }
  }, [isNative, loadPhoneMedia]);

  const getActiveHtmlMediaEl = useCallback((): HTMLMediaElement | null => {
    if (!currentTrack) return null;
    return currentTrack.media_type === 'video' ? videoRef.current : audioRef.current;
  }, [currentTrack]);

  const resolveItemPlayableUrls = useCallback(
    async (item: PlayableItem): Promise<{ webUrl: string; nativeUri: string | null }> => {
      if (item.localObjectUrl) {
        return { webUrl: item.localObjectUrl, nativeUri: null };
      }
      if (item.remoteStreamUrl) {
        return { webUrl: item.remoteStreamUrl, nativeUri: item.remoteStreamUrl };
      }
      if (item.isPhoneMedia) {
        const webUrl = item.filePath ? Capacitor.convertFileSrc(item.filePath) : item.contentUri || '';
        const nativeUri = item.contentUri || (item.filePath ? `file://${item.filePath}` : null);
        return { webUrl, nativeUri };
      }
      const { data } = await api.post<{ download_url: string }>(`/library/${item.id}/signed-url`, {
        inline: true,
      });
      const webUrl = resolveServerUrl(data.download_url);
      let nativeUri: string | null = null;
      if (isNative) {
        nativeUri = (await getLocalNativeFileUri(item.id)) || (/^https?:\/\//i.test(webUrl) ? webUrl : null);
      }
      return { webUrl, nativeUri };
    },
    [isNative],
  );

  const loadAndPlayAtIndex = useCallback(
    async (list: PlayableItem[], idx: number) => {
      if (idx < 0 || idx >= list.length) return;
      const item = list[idx];
      setCurrentIndex(idx);
      setCurrentTime(0);
      setDuration(item.duration_seconds || 0);
      setLoadingStream(true);
      videoBgHandoffRef.current = false;

      if (audioRef.current) audioRef.current.pause();
      if (videoRef.current) videoRef.current.pause();

      try {
        const { webUrl, nativeUri } = await resolveItemPlayableUrls(item);
        setStreamUrl(webUrl);
        setNativeBgUri(nativeUri);

        // On native Android, play all audio/music via Foreground Service so it keeps playing in background!
        if (isNative && item.media_type === 'audio' && nativeUri) {
          setUsingNativeBg(true);
          await LocalMedia.bgPlay({
            uri: nativeUri,
            title: item.title,
            artist: item.author || item.provider,
            start_ms: 0,
            speed: playbackRate,
          });
          setIsPlaying(true);
        } else {
          if (isNative && usingNativeBg) {
            void LocalMedia.bgStop().catch(() => {});
          }
          setUsingNativeBg(false);
          setIsPlaying(true);
        }
      } catch {
        setStreamUrl(null);
        setNativeBgUri(null);
        setUsingNativeBg(false);
        setIsPlaying(false);
      } finally {
        setLoadingStream(false);
      }
    },
    [isNative, playbackRate, resolveItemPlayableUrls, usingNativeBg],
  );

  const playFile = useCallback(
    async (file: PlayableItem, playlist?: PlayableItem[]) => {
      const nextQueue = playlist && playlist.length > 0 ? playlist : queue.length > 0 ? queue : [file];
      const idx = nextQueue.findIndex((f) => f.id === file.id);
      if (idx === -1) {
        const merged = [file, ...nextQueue];
        setQueue(merged);
        await loadAndPlayAtIndex(merged, 0);
        return;
      }
      setQueue(nextQueue);
      await loadAndPlayAtIndex(nextQueue, idx);
    },
    [loadAndPlayAtIndex, queue],
  );

  const playLocalDeviceFiles = useCallback(
    async (fileList: FileList) => {
      const created: PlayableItem[] = Array.from(fileList).map((f, i) => {
        const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mkv|mov)$/i.test(f.name);
        const ext = (f.name.split('.').pop() || (isVideo ? 'mp4' : 'mp3')).toLowerCase();
        return {
          id: -Date.now() - i,
          uuid: `local-${Date.now()}-${i}`,
          download_job_id: 0,
          title: f.name.replace(/\.[^.]+$/, ''),
          display_filename: f.name,
          container: ext,
          mime_type: f.type || (isVideo ? `video/${ext}` : `audio/${ext}`),
          media_type: isVideo ? 'video' : 'audio',
          file_size_bytes: f.size,
          duration_seconds: null,
          provider: 'device',
          author: 'Local Device',
          quality_label: 'Local',
          scan_status: 'local',
          has_thumbnail: false,
          has_subtitle: false,
          created_at: new Date().toISOString(),
          localObjectUrl: URL.createObjectURL(f),
        };
      });
      if (created.length === 0) return;
      const nextQueue = [...created, ...queue];
      setQueue(nextQueue);
      await loadAndPlayAtIndex(nextQueue, 0);
    },
    [loadAndPlayAtIndex, queue],
  );

  const next = useCallback(() => {
    if (sleepEndOfTrack) {
      setSleepEndOfTrack(false);
      setIsPlaying(false);
      if (usingNativeBg) void LocalMedia.bgPause().catch(() => {});
      return;
    }
    if (queue.length === 0) return;
    if (repeatMode === 'one' && currentIndex >= 0) {
      if (usingNativeBg && nativeBgUri && currentTrack) {
        void LocalMedia.bgSeek({ position_ms: 0 });
        void LocalMedia.bgResume();
        return;
      }
      const el = getActiveHtmlMediaEl();
      if (el) {
        el.currentTime = 0;
        void el.play().catch(() => {});
      }
      return;
    }
    let nextIdx: number;
    if (shuffle && queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queue.length);
      } while (nextIdx === currentIndex);
    } else {
      nextIdx = currentIndex + 1;
      if (nextIdx >= queue.length) {
        if (repeatMode === 'all') {
          nextIdx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }
    }
    void loadAndPlayAtIndex(queue, nextIdx);
  }, [currentIndex, currentTrack, getActiveHtmlMediaEl, loadAndPlayAtIndex, nativeBgUri, queue, repeatMode, shuffle, sleepEndOfTrack, usingNativeBg]);

  const prev = useCallback(() => {
    if (queue.length === 0) return;
    if (currentTime > 4) {
      if (usingNativeBg) {
        void LocalMedia.bgSeek({ position_ms: 0 });
      } else {
        const el = getActiveHtmlMediaEl();
        if (el) el.currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }
    const prevIdx = currentIndex - 1 < 0 ? queue.length - 1 : currentIndex - 1;
    void loadAndPlayAtIndex(queue, prevIdx);
  }, [currentIndex, currentTime, getActiveHtmlMediaEl, loadAndPlayAtIndex, queue, usingNativeBg]);

  const togglePlay = useCallback(() => {
    if (usingNativeBg) {
      if (isPlaying) {
        void LocalMedia.bgPause();
        setIsPlaying(false);
      } else {
        void LocalMedia.bgResume();
        setIsPlaying(true);
      }
      return;
    }
    const el = getActiveHtmlMediaEl();
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [getActiveHtmlMediaEl, isPlaying, usingNativeBg]);

  const pause = useCallback(() => {
    if (usingNativeBg) {
      void LocalMedia.bgPause();
      setIsPlaying(false);
      return;
    }
    const el = getActiveHtmlMediaEl();
    if (el && !el.paused) {
      el.pause();
    }
    setIsPlaying(false);
  }, [getActiveHtmlMediaEl, usingNativeBg]);

  const seek = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, Math.min(duration || 99999, seconds));
      if (usingNativeBg) {
        setCurrentTime(clamped);
        void LocalMedia.bgSeek({ position_ms: Math.floor(clamped * 1000) });
        return;
      }
      const el = getActiveHtmlMediaEl();
      if (!el) return;
      const finalSec = Math.max(0, Math.min(el.duration || duration || 0, seconds));
      el.currentTime = finalSec;
      setCurrentTime(finalSec);
    },
    [duration, getActiveHtmlMediaEl, usingNativeBg],
  );

  const skipBy = useCallback(
    (delta: number) => {
      if (usingNativeBg) {
        seek(currentTime + delta);
        return;
      }
      const el = getActiveHtmlMediaEl();
      if (!el) return;
      seek((el.currentTime || 0) + delta);
    },
    [currentTime, getActiveHtmlMediaEl, seek, usingNativeBg],
  );

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prevMuted) => {
      const nextMuted = !prevMuted;
      if (audioRef.current) audioRef.current.muted = nextMuted;
      if (videoRef.current) videoRef.current.muted = nextMuted;
      return nextMuted;
    });
  }, []);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      if (usingNativeBg) {
        void LocalMedia.bgSetSpeed({ speed: rate });
      }
      if (audioRef.current) audioRef.current.playbackRate = rate;
      if (videoRef.current) videoRef.current.playbackRate = rate;
    },
    [usingNativeBg],
  );

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  const setSleepTimer = useCallback((mode: number | 'end' | null) => {
    if (mode === null) {
      setSleepRemainingSeconds(null);
      setSleepEndOfTrack(false);
      return;
    }
    if (mode === 'end') {
      setSleepRemainingSeconds(null);
      setSleepEndOfTrack(true);
      return;
    }
    setSleepEndOfTrack(false);
    setSleepRemainingSeconds(Math.max(1, Math.round(mode * 60)));
  }, []);

  // Sleep Timer countdown interval
  useEffect(() => {
    if (sleepRemainingSeconds === null) return;
    if (sleepRemainingSeconds <= 0) {
      setSleepRemainingSeconds(null);
      pause();
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainingSeconds((prevSec) => {
        if (prevSec === null) return null;
        if (prevSec <= 1) {
          window.setTimeout(() => pause(), 0);
          return null;
        }
        return prevSec - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pause, sleepRemainingSeconds]);

  // Persist & apply 5-Band Equalizer (Web Audio API + Native Android System Equalizer)
  useEffect(() => {
    try {
      localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify({ enabled: eqEnabled, preset: eqPreset, bands: eqBands }));
    } catch {
      // ignore storage quota errors
    }

    if (isNative) {
      void LocalMedia.bgSetEqualizer({ enabled: eqEnabled, bands: eqBands }).catch(() => {});
    }

    const targets = [audioRef.current, videoRef.current].filter(Boolean) as HTMLMediaElement[];
    if (eqEnabled && !audioCtxRef.current && typeof window !== 'undefined') {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtxRef.current = new Ctx();
      }
    }
    const ctx = audioCtxRef.current;
    if (!ctx) return;

    if (eqEnabled && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    for (const el of targets) {
      let filters = eqNodesMapRef.current.get(el);
      if (!filters && eqEnabled) {
        try {
          const source = ctx.createMediaElementSource(el);
          filters = EQ_FREQUENCIES.map((freq, idx) => {
            const filter = ctx.createBiquadFilter();
            filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1.2;
            filter.gain.value = eqBands[idx] || 0;
            return filter;
          });
          let head: AudioNode = source;
          for (const f of filters) {
            head.connect(f);
            head = f;
          }
          head.connect(ctx.destination);
          eqNodesMapRef.current.set(el, filters);
        } catch {
          // Ignore elements already connected or cross-origin restricted
        }
      }
      if (filters) {
        filters.forEach((f, idx) => {
          f.gain.value = eqEnabled ? eqBands[idx] || 0 : 0;
        });
      }
    }
  }, [eqBands, eqEnabled, eqPreset, currentTrack, streamUrl]);

  const setEqEnabled = useCallback((enabled: boolean) => setEqEnabledState(enabled), []);

  const applyEqPreset = useCallback((preset: EqPresetKey) => {
    setEqPreset(preset);
    setEqBands([...EQ_PRESETS[preset]]);
    if (preset !== 'flat') setEqEnabledState(true);
  }, []);

  const setEqBandGain = useCallback((index: number, db: number) => {
    setEqEnabledState(true);
    setEqBands((prevBands) => prevBands.map((g, i) => (i === index ? Math.max(-12, Math.min(12, db)) : g)));
  }, []);

  // Persist custom playlists
  useEffect(() => {
    try {
      localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(customPlaylists));
    } catch {
      // ignore
    }
  }, [customPlaylists]);

  const createCustomPlaylist = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setCustomPlaylists((prev) => [...prev, { id: `pl_${Date.now()}`, name: trimmed, trackIds: [] }]);
  }, []);

  const deleteCustomPlaylist = useCallback((id: string) => {
    if (id === 'favorites') return;
    setCustomPlaylists((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const toggleTrackInPlaylist = useCallback((playlistId: string, trackId: number) => {
    setCustomPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = pl.trackIds.includes(trackId);
        return {
          ...pl,
          trackIds: exists ? pl.trackIds.filter((id) => id !== trackId) : [...pl.trackIds, trackId],
        };
      }),
    );
  }, []);

  const closePlayer = useCallback(() => {
    if (audioRef.current) audioRef.current.pause();
    if (videoRef.current) videoRef.current.pause();
    if (isNative) {
      void LocalMedia.bgStop().catch(() => {});
    }
    videoBgHandoffRef.current = false;
    setUsingNativeBg(false);
    setNativeBgUri(null);
    setStreamUrl(null);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [isNative]);

  // Listen to native Android Foreground Service playback updates & notification controls
  useEffect(() => {
    if (!isNative) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void LocalMedia.addListener('bgPlayback', (ev) => {
      if (ev.action === 'next') {
        next();
        return;
      }
      if (ev.action === 'prev') {
        prev();
        return;
      }
      if (ev.action === 'stop') {
        setUsingNativeBg(false);
        setIsPlaying(false);
        return;
      }
      if (typeof ev.duration === 'number' && ev.duration > 0) {
        setDuration(ev.duration);
      }
      if (typeof ev.currentTime === 'number') {
        setCurrentTime(ev.currentTime);
      }
      setIsPlaying(Boolean(ev.isPlaying));
      if (ev.ended) {
        next();
      }
    }).then((h) => {
      handle = h;
    });
    return () => {
      if (handle) void handle.remove();
    };
  }, [isNative, next, prev]);

  // Background audio handoff when exiting/minimizing the app while watching a video!
  useEffect(() => {
    if (!isNative) return;
    const onVisibilityChange = () => {
      if (!currentTrack || currentTrack.media_type !== 'video' || !nativeBgUri) return;
      const vid = videoRef.current;
      if (document.hidden) {
        if (isPlaying && vid) {
          const posMs = Math.floor((vid.currentTime || currentTime) * 1000);
          vid.pause();
          videoBgHandoffRef.current = true;
          setUsingNativeBg(true);
          void LocalMedia.bgPlay({
            uri: nativeBgUri,
            title: currentTrack.title,
            artist: currentTrack.author || currentTrack.provider,
            start_ms: posMs,
            speed: playbackRate,
          });
        }
      } else if (videoBgHandoffRef.current) {
        videoBgHandoffRef.current = false;
        const resumeSec = currentTime;
        const shouldResume = isPlaying;
        void LocalMedia.bgStop().catch(() => {});
        setUsingNativeBg(false);
        if (vid) {
          vid.currentTime = resumeSec;
          if (shouldResume) {
            void vid.play().catch(() => {});
          }
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [currentTime, currentTrack, isNative, isPlaying, nativeBgUri, playbackRate]);

  // Sync HTML5 audio element ONLY when not using native Android background service
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack || currentTrack.media_type !== 'audio' || !streamUrl || usingNativeBg) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return;
    }
    audio.src = streamUrl;
    audio.volume = volume;
    audio.muted = muted;
    audio.playbackRate = playbackRate;
    void audio.play().catch(() => setIsPlaying(false));
  }, [currentTrack, streamUrl, usingNativeBg]);

  // Browser Lockscreen MediaSession integration (for Web & Video)
  useEffect(() => {
    if (!currentTrack || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.author || currentTrack.provider,
        album: 'Media Downloader Pro',
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
    } catch {
      // Ignore unsupported MediaSession actions
    }
  }, [currentTrack, next, pause, prev, togglePlay]);

  return (
    <PlayerContext.Provider
      value={{
        queue,
        currentIndex,
        currentTrack,
        streamUrl,
        nativeBgUri,
        usingNativeBg,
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
        phoneMediaLoaded,
        sleepRemainingSeconds,
        sleepEndOfTrack,
        eqEnabled,
        eqPreset,
        eqBands,
        displayMode,
        aodSettings,
        customPlaylists,
        audioRef,
        videoRef,
        setQueue,
        mergeLibraryFiles,
        loadPhoneMedia,
        playFile,
        playLocalDeviceFiles,
        togglePlay,
        pause,
        next,
        prev,
        seek,
        skipBy,
        setVolume,
        toggleMute,
        setPlaybackRate,
        toggleShuffle,
        cycleRepeat,
        setRepeatMode,
        setSleepTimer,
        setEqEnabled,
        applyEqPreset,
        setEqBandGain,
        setDisplayMode,
        updateAodSettings,
        createCustomPlaylist,
        deleteCustomPlaylist,
        toggleTrackInPlaylist,
        closePlayer,
        setIsPlaying,
        setCurrentTime,
        setDuration,
      }}
    >
      {children}
      {/* HTML5 audio fallback for web or blob URLs */}
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          if (!usingNativeBg && currentTrack?.media_type === 'audio') {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onLoadedMetadata={(e) => {
          if (!usingNativeBg && currentTrack?.media_type === 'audio') {
            setDuration(e.currentTarget.duration || 0);
          }
        }}
        onPlay={() => {
          if (!usingNativeBg) setIsPlaying(true);
        }}
        onPause={() => {
          if (!usingNativeBg) setIsPlaying(false);
        }}
        onEnded={() => {
          if (!usingNativeBg) next();
        }}
      />
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}
