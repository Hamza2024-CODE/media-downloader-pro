import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Car,
  Disc3,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Sun,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatDuration } from '../lib/formatters';
import { setNativeAodWindowMode, setNativeKeepScreenOn } from '../lib/localEngine';
import { AudioSpectrumVisualizer } from './AudioSpectrumVisualizer';

export type OverlayDisplayMode = 'car' | 'aod' | null;

interface CarAodOverlayProps {
  mode: OverlayDisplayMode;
  onChangeMode: (mode: OverlayDisplayMode) => void;
}

export function CarAodOverlay({ mode, onChangeMode }: CarAodOverlayProps) {
  const { t, language } = useApp();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    aodSettings,
    togglePlay,
    next,
    prev,
    skipBy,
    seek,
  } = usePlayer();
  const [keepAwake, setKeepAwake] = useState(true);
  const [aodDimmed, setAodDimmed] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [burnInShift, setBurnInShift] = useState(0);

  // Live clock & subtle OLED burn-in pixel-shift for Always-On Display
  useEffect(() => {
    if (mode !== 'aod') return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    const shiftId = window.setInterval(() => {
      setBurnInShift((s) => (s === 0 ? 3 : s === 3 ? -3 : 0));
    }, 45000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(shiftId);
    };
  }, [mode]);

  // Screen Wake Lock + Native Android AOD brightness/lockscreen window flags
  useEffect(() => {
    const active = mode !== null && (mode === 'aod' || keepAwake);
    let sentinel: { release: () => Promise<void> } | null = null;

    if (mode === 'aod') {
      void setNativeAodWindowMode({
        active: true,
        amoledDim: aodSettings.amoledPowerSave || aodDimmed,
        allowOnLockScreen: true,
      });
    } else {
      void setNativeAodWindowMode({ active: false, amoledDim: false, allowOnLockScreen: false });
      void setNativeKeepScreenOn(active);
    }

    if (active && typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
      const wl = (navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      }).wakeLock;
      if (wl) {
        void wl
          .request('screen')
          .then((s) => {
            sentinel = s;
          })
          .catch(() => {});
      }
    }

    return () => {
      void setNativeAodWindowMode({ active: false, amoledDim: false, allowOnLockScreen: false });
      void setNativeKeepScreenOn(false);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [aodDimmed, aodSettings.amoledPowerSave, keepAwake, mode]);

  if (typeof document === 'undefined') return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const timeLocale = language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-FR' : 'en-US';
  const clockStr = now.toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString(timeLocale, { weekday: 'long', month: 'short', day: 'numeric' });

  const isQuranTrack = currentTrack?.provider === 'MP3Quran' || currentTrack?.provider === 'Quran.com';
  const shouldShowMediaInfo = isQuranTrack ? aodSettings.showQuranReciter : aodSettings.showTrackArtist;

  return createPortal(
    <AnimatePresence>
      {mode === 'car' && (
        <motion.div
          key="car-mode"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          className="fixed inset-0 z-[120] flex flex-col justify-between bg-zinc-950/95 p-5 text-white backdrop-blur-3xl sm:p-8"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="accent-surface flex h-10 w-10 items-center justify-center rounded-2xl">
                <Car className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold">{t.player.carModeTitle}</p>
                <p className="text-[11px] text-zinc-400">{t.player.carModeSubtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setKeepAwake((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-xs font-bold transition ${
                  keepAwake ? 'accent-surface border-transparent' : 'border-white/15 bg-white/10 text-zinc-300'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span className="hidden sm:inline">{t.player.keepScreenAwake}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('aod')}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/20"
              >
                <Moon className="h-4 w-4" />
                <span>{t.player.aodModeBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode(null)}
                aria-label={t.common.close}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Center Track Info + Large Visualizer */}
          <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-5 text-center">
            <div className="accent-surface relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl shadow-2xl">
              <Disc3 className={`h-11 w-11 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              {currentTrack?.thumbnailUrl && (
                <img
                  src={currentTrack.thumbnailUrl}
                  alt={currentTrack.title}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
            </div>

            <div className="w-full space-y-1.5 px-2">
              <h2 className="line-clamp-2 text-2xl font-black tracking-tight sm:text-3xl">
                {currentTrack?.title || t.player.noTrackSelected}
              </h2>
              <p className="truncate text-sm font-medium text-zinc-400 sm:text-base">
                {currentTrack?.author || currentTrack?.provider || t.appName}
              </p>
            </div>

            <AudioSpectrumVisualizer bars={28} height={64} className="w-full max-w-lg border-white/15 bg-white/[0.05]" />

            {/* Large Seek Bar */}
            <div className="w-full space-y-2 px-1" dir="ltr">
              <input
                type="range"
                min={0}
                max={Math.max(duration || 1, 1)}
                value={Math.min(currentTime, Math.max(duration || 1, 1))}
                onChange={(e) => seek(Number(e.target.value))}
                className="h-3 w-full cursor-pointer appearance-none rounded-full bg-white/20"
              />
              <div className="flex justify-between text-xs font-bold tabular-nums text-zinc-400">
                <span>{formatDuration(Math.floor(currentTime))}</span>
                <span>{formatDuration(Math.floor(duration || 0))}</span>
              </div>
            </div>
          </div>

          {/* Giant Car Mode Transport Controls */}
          <div className="mx-auto flex w-full max-w-xl items-center justify-center gap-3 sm:gap-5" dir="ltr">
            <button
              type="button"
              onClick={() => skipBy(-15)}
              aria-label="-15s"
              className="flex h-14 w-14 flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white active:scale-95"
            >
              <RotateCcw className="h-5 w-5" />
              <span className="text-[10px] font-bold">15</span>
            </button>
            <button
              type="button"
              onClick={prev}
              aria-label="Previous"
              className="flex h-16 w-16 items-center justify-center rounded-3xl border border-white/15 bg-white/10 text-white active:scale-95"
            >
              <SkipBack className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="accent-surface flex items-center justify-center rounded-full shadow-2xl active:scale-95"
              style={{ height: '5.5rem', width: '5.5rem' }}
            >
              {isPlaying ? <Pause className="h-10 w-10" /> : <Play className="h-10 w-10" />}
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next"
              className="flex h-16 w-16 items-center justify-center rounded-3xl border border-white/15 bg-white/10 text-white active:scale-95"
            >
              <SkipForward className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={() => skipBy(15)}
              aria-label="+15s"
              className="flex h-14 w-14 flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white active:scale-95"
            >
              <RotateCw className="h-5 w-5" />
              <span className="text-[10px] font-bold">15</span>
            </button>
          </div>
        </motion.div>
      )}

      {mode === 'aod' && (
        <motion.div
          key="aod-mode"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={`fixed inset-0 z-[125] flex flex-col items-center justify-between p-6 text-white transition-all duration-700 ${
            aodSettings.amoledPowerSave ? 'bg-black' : 'bg-[#07080d]'
          } ${aodDimmed ? 'opacity-50' : aodSettings.amoledPowerSave ? 'opacity-85' : 'opacity-100'}`}
        >
          {/* Minimal AOD Top Action */}
          <div className="flex w-full items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-[11px] font-semibold text-zinc-400">
              <Moon className="h-3.5 w-3.5" />
              <span>{t.player.aodModeTitle}</span>
              {aodSettings.amoledPowerSave && <span className="text-[10px] opacity-75">· AMOLED</span>}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAodDimmed((d) => !d)}
                className="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/10"
              >
                {aodDimmed ? t.player.aodBrighten : t.player.aodDim}
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('car')}
                className="rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/10"
              >
                {t.player.carModeBtn}
              </button>
              <button
                type="button"
                onClick={() => onChangeMode(null)}
                aria-label={t.common.close}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 text-zinc-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Center OLED Digital Clock & Active Audio (respecting AOD settings) */}
          <div
            className="flex w-full max-w-md flex-col items-center gap-6 text-center transition-transform duration-1000"
            style={{ transform: `translateY(${burnInShift}px)` }}
          >
            {aodSettings.showClockDate && (
              <div>
                <p dir="ltr" className="font-mono text-6xl font-thin tracking-widest text-white sm:text-7xl">
                  {clockStr}
                </p>
                <p className="mt-2 text-xs font-medium tracking-wide text-zinc-400">{dateStr}</p>
              </div>
            )}

            {shouldShowMediaInfo && (
              <div
                className={`w-full space-y-3 rounded-3xl border p-5 ${
                  aodSettings.amoledPowerSave
                    ? 'border-white/10 bg-black'
                    : 'border-white/15 bg-white/[0.04]'
                }`}
              >
                <p className="truncate text-base font-bold text-white">
                  {currentTrack?.title || t.player.noTrackSelected}
                </p>
                <p className="truncate text-xs text-zinc-400">
                  {currentTrack?.author || currentTrack?.provider || t.appName}
                </p>

                <AudioSpectrumVisualizer bars={20} height={32} subtle className="my-1" />

                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10" dir="ltr">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: 'var(--mdp-accent)' }}
                  />
                </div>
                <div className="flex justify-between font-mono text-[10px] text-zinc-500" dir="ltr">
                  <span>{formatDuration(Math.floor(currentTime))}</span>
                  <span>{formatDuration(Math.floor(duration || 0))}</span>
                </div>
              </div>
            )}

            {aodSettings.showControls && (
              <div className="flex items-center gap-5" dir="ltr">
                <button
                  type="button"
                  onClick={prev}
                  aria-label="Previous"
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 text-zinc-300 hover:bg-white/10"
                >
                  <SkipBack className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/20"
                >
                  {isPlaying ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}
                </button>
                <button
                  type="button"
                  onClick={next}
                  aria-label="Next"
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 text-zinc-300 hover:bg-white/10"
                >
                  <SkipForward className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>

          <p className="text-[11px] font-medium text-zinc-600">{t.player.aodKeepAwakeNote}</p>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
