import { Disc3, Film, Pause, Play, SkipForward, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePlayer } from '../context/PlayerContext';
import { formatDuration } from '../lib/formatters';

export function MiniPlayerBar() {
  const { currentTrack, isPlaying, currentTime, duration, togglePlay, next, closePlayer } = usePlayer();
  const location = useLocation();
  const navigate = useNavigate();

  if (!currentTrack || location.pathname === '/player') {
    return null;
  }

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed inset-x-0 bottom-[5.15rem] z-30 mx-auto w-[calc(100%-1.5rem)] max-w-md 2xl:inset-x-auto 2xl:bottom-5 2xl:end-6 2xl:w-96">
      <div className="overflow-hidden rounded-3xl border border-zinc-900/10 bg-white/75 backdrop-blur-2xl shadow-[0_14px_40px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.85)] dark:border-white/15 dark:bg-white/[0.08] dark:shadow-[0_16px_44px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)]">
        <div className="h-1 w-full bg-zinc-200 dark:bg-white/10">
          <div className="h-full transition-all duration-200" style={{ width: `${pct}%`, backgroundColor: 'var(--mdp-accent)' }} />
        </div>
        <div className="flex items-center justify-between gap-2.5 px-3 py-2">
          <button
            type="button"
            onClick={() => navigate('/player')}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
          >
            <div className="accent-surface relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl">
              {currentTrack.media_type === 'video' ? (
                <Film className="h-4 w-4" />
              ) : (
                <Disc3 className={`h-4 w-4 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              )}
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
              <p className="truncate text-xs font-bold text-zinc-950 dark:text-white">{currentTrack.title}</p>
              <p dir="ltr" className="inline-block truncate text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {currentTrack.container.toUpperCase()} · {formatDuration(Math.floor(currentTime))} /{' '}
                {formatDuration(Math.floor(duration || 0))}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="accent-surface flex h-8 w-8 items-center justify-center rounded-xl transition hover:opacity-85"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next"
              className="rounded-xl p-1.5 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={closePlayer}
              aria-label="Close"
              className="rounded-xl p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
