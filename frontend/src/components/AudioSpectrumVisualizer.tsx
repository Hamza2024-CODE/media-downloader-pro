import { useEffect, useRef } from 'react';
import { usePlayer } from '../context/PlayerContext';

interface AudioSpectrumVisualizerProps {
  bars?: number;
  height?: number;
  subtle?: boolean;
  className?: string;
}

export function AudioSpectrumVisualizer({
  bars = 24,
  height = 48,
  subtle = false,
  className = '',
}: AudioSpectrumVisualizerProps) {
  const { isPlaying, eqEnabled, eqBands, playbackRate } = usePlayer();
  const barsRef = useRef<(HTMLDivElement | null)[]>([]);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<number>(0);

  useEffect(() => {
    let lastTs = performance.now();

    const animate = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (isPlaying) {
        phaseRef.current += dt * (2.8 + (playbackRate - 1) * 1.4);
      }
      const t = phaseRef.current;

      for (let i = 0; i < bars; i += 1) {
        const el = barsRef.current[i];
        if (!el) continue;

        if (!isPlaying) {
          const idleH = Math.max(4, Math.round(height * 0.12));
          el.style.height = `${idleH}px`;
          el.style.opacity = subtle ? '0.28' : '0.35';
          continue;
        }

        // Map bar index into 5 EQ band influence weights (60Hz..14kHz)
        const eqIndex = Math.min(4, Math.floor((i / Math.max(1, bars)) * 5));
        const eqBoost = eqEnabled ? 1 + (eqBands[eqIndex] || 0) * 0.032 : 1;

        const normPos = i / Math.max(1, bars - 1);
        const centerEnvelope = 0.55 + 0.45 * Math.sin(normPos * Math.PI);
        const wave1 = Math.sin(t * 2.1 + i * 0.52);
        const wave2 = Math.cos(t * 3.4 - i * 0.85) * 0.6;
        const wave3 = Math.sin(t * 5.2 + i * 1.25) * 0.35;
        const energy = Math.max(0.14, Math.min(1, ((wave1 + wave2 + wave3 + 1.95) / 3.9) * centerEnvelope * eqBoost));

        const px = Math.max(5, Math.round(energy * height));
        el.style.height = `${px}px`;
        el.style.opacity = subtle ? `${(0.45 + energy * 0.45).toFixed(2)}` : `${(0.55 + energy * 0.45).toFixed(2)}`;
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [bars, eqBands, eqEnabled, height, isPlaying, playbackRate, subtle]);

  return (
    <div
      className={`flex items-end justify-center gap-1 rounded-2xl px-3 py-2 ${
        subtle
          ? 'bg-transparent'
          : 'border border-zinc-900/10 bg-white/35 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04]'
      } ${className}`}
      style={{ height: `${height + 16}px` }}
      aria-hidden="true"
    >
      {Array.from({ length: bars }).map((_, idx) => (
        <div
          key={idx}
          ref={(el) => {
            barsRef.current[idx] = el;
          }}
          className="w-1.5 rounded-full transition-[height] duration-75"
          style={{
            height: `${Math.max(4, Math.round(height * 0.14))}px`,
            background:
              idx % 3 === 0
                ? 'var(--mdp-accent)'
                : 'linear-gradient(to top, var(--mdp-accent), var(--mdp-secondary))',
          }}
        />
      ))}
    </div>
  );
}
