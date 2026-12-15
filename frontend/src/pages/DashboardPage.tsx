import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Disc3,
  DownloadCloud,
  FileAudio,
  FileVideo,
  FolderLock,
  HardDrive,
  Music,
  Play,
  Settings,
  Sliders,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { SkeletonCard } from '../components/SkeletonCard';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { api } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/formatters';
import { DashboardStats } from '../types/api';

export function DashboardPage() {
  const { t } = useApp();
  const { playFile } = usePlayer();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: async () => {
      const res = await api.get<DashboardStats>('/dashboard/statistics');
      return res.data;
    },
    refetchInterval: 5000,
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard rows={3} />
        <div className="grid grid-cols-2 gap-3">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="glass-card p-6 text-sm text-rose-500">
        {t.common.error}
      </div>
    );
  }

  const quotaPct =
    (data.storage_quota_bytes ?? 0) > 0
      ? Math.min(100, Math.round((data.total_storage_bytes / (data.storage_quota_bytes ?? 1)) * 100))
      : 0;

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Flagship Studio Hero Bento Card (Dynamically uses User's 3-Color Palette) */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-[28px] border p-5 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] sm:p-7"
        style={{
          background:
            'linear-gradient(135deg, var(--mdp-hero), color-mix(in srgb, var(--mdp-secondary) 24%, var(--mdp-hero)))',
          color: 'var(--mdp-hero-fg)',
          borderColor: 'var(--mdp-hero-border)',
        }}
      >
        <div
          className="pointer-events-none absolute -end-16 -top-16 h-60 w-60 rounded-full blur-3xl"
          style={{ backgroundColor: 'var(--mdp-secondary-glow)' }}
        />
        <div
          className="pointer-events-none absolute -bottom-16 -start-12 h-48 w-48 rounded-full blur-3xl"
          style={{ backgroundColor: 'var(--mdp-accent-glow)' }}
        />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <div
              className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wide"
              style={{
                backgroundColor: 'var(--mdp-hero-pill)',
                borderColor: 'var(--mdp-hero-border)',
                color: 'var(--mdp-hero-fg)',
              }}
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>{t.dashboard.totalStorage}</span>
            </div>

            <div className="flex flex-wrap items-baseline gap-3">
              <h2 dir="ltr" className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
                {formatBytes(data.total_storage_bytes)}
              </h2>
              <span className="text-xs font-medium" style={{ color: 'var(--mdp-hero-muted)' }}>
                {data.total_downloads} {t.dashboard.totalDownloads}
              </span>
            </div>

            {/* Compact Live Telemetry Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                style={{ backgroundColor: 'var(--mdp-hero-pill)', borderColor: 'var(--mdp-hero-border)' }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--mdp-accent)' }} />
                <span>{t.dashboard.completedDownloads}:</span>
                <strong className="tabular-nums">{data.completed_downloads}</strong>
              </span>
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                style={{ backgroundColor: 'var(--mdp-hero-pill)', borderColor: 'var(--mdp-hero-border)' }}
              >
                <Activity className="h-3.5 w-3.5" style={{ color: 'var(--mdp-secondary)' }} />
                <span>{t.dashboard.activeDownloads}:</span>
                <strong className="tabular-nums">{data.active_downloads}</strong>
              </span>
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                style={{ backgroundColor: 'var(--mdp-hero-pill)', borderColor: 'var(--mdp-hero-border)' }}
              >
                <AlertTriangle className="h-3.5 w-3.5" style={{ color: 'var(--mdp-hero-muted)' }} />
                <span>{t.dashboard.failedDownloads}:</span>
                <strong className="tabular-nums">{data.failed_downloads}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/downloader"
              className="btn-primary flex-1 px-5 py-3 text-xs sm:flex-none sm:text-sm"
            >
              <DownloadCloud className="h-4 w-4" />
              <span>{t.dashboard.quickDownload}</span>
            </Link>
            <Link
              to="/player"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border px-5 py-3 text-xs font-semibold transition hover:opacity-90 active:scale-[0.98] sm:flex-none sm:text-sm"
              style={{
                backgroundColor: 'var(--mdp-secondary-soft)',
                borderColor: 'var(--mdp-secondary)',
                color: 'var(--mdp-hero-fg)',
              }}
            >
              <Disc3 className="h-4 w-4" />
              <span>{t.player.openPlayer}</span>
            </Link>
          </div>
        </div>

        {(data.storage_quota_bytes ?? 0) > 0 && (
          <div className="relative mt-5 border-t pt-4" style={{ borderColor: 'var(--mdp-hero-border)' }}>
            <div className="mb-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--mdp-hero-muted)' }}>
              <span>{t.dashboard.quotaLabel}</span>
              <span dir="ltr" className="tabular-nums">
                {formatBytes(data.total_storage_bytes)} / {formatBytes(data.storage_quota_bytes ?? 0)}
                {data.max_speed_kbps ? ` · ${data.max_speed_kbps} KB/s` : ''}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${quotaPct}%`,
                  background: 'linear-gradient(90deg, var(--mdp-accent), var(--mdp-secondary))',
                }}
              />
            </div>
          </div>
        )}
      </motion.section>

      {/* Quick Studio Shortcuts Bento */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          { to: '/downloader', label: t.nav.downloader, desc: t.downloader.compressionTitle, icon: DownloadCloud },
          { to: '/music', label: t.nav.music, desc: t.music.streamOnlyBadge, icon: Music },
          { to: '/quran', label: t.nav.quran, desc: t.quran.streamOnlyBadge, icon: BookOpen },
          { to: '/player', label: t.nav.audioPlayer, desc: t.player.equalizer, icon: Sliders },
          { to: '/library', label: t.library.vaultTab, desc: t.library.qrShare, icon: FolderLock },
          { to: '/settings', label: t.nav.settings, desc: t.settings.vaultSecurityTitle, icon: Settings },
        ].map((tile) => (
          <Link
            key={tile.label}
            to={tile.to}
            className="glass-card group flex flex-col justify-between gap-3 p-4 transition hover:-translate-y-0.5 hover:border-zinc-400 dark:hover:border-white/30"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-950 transition group-hover:bg-zinc-950 group-hover:text-white dark:bg-white/10 dark:text-white dark:group-hover:bg-white dark:group-hover:text-zinc-950">
                <tile.icon className="h-4 w-4" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-zinc-400 transition group-hover:text-zinc-950 dark:group-hover:text-white" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-zinc-950 dark:text-white sm:text-sm">{tile.label}</p>
              <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">{tile.desc}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* Recent Media & Providers */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-3">
        <div className="glass-card min-w-0 overflow-hidden p-5 sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {t.dashboard.recentMedia}
            </h3>
            <Link to="/library" className="text-xs font-semibold text-zinc-950 hover:underline dark:text-white">
              {t.nav.library}
            </Link>
          </div>
          {data.recent_media.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-white/15 dark:text-zinc-400">
              {t.dashboard.noRecent}
            </div>
          ) : (
            <div className="space-y-2">
              {data.recent_media.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    void playFile(item, data.recent_media);
                    navigate('/player');
                  }}
                  className="group flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl border border-zinc-100 bg-zinc-50/70 p-3 text-start transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-white/5 dark:bg-white/[0.03] dark:hover:border-white/15 dark:hover:bg-white/[0.07]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                      {item.media_type === 'video' ? <FileVideo className="h-5 w-5" /> : <FileAudio className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-zinc-950 dark:text-white">{item.title}</p>
                      <p dir="ltr" className="mt-0.5 inline-block truncate text-[11px] font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
                        {item.container.toUpperCase()} · {formatBytes(item.file_size_bytes)} · {formatDuration(item.duration_seconds)}
                      </p>
                    </div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 transition group-hover:bg-zinc-950 group-hover:text-white dark:border-white/15 dark:bg-white/10 dark:text-white dark:group-hover:bg-white dark:group-hover:text-zinc-950">
                    <Play className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card min-w-0 overflow-hidden p-5 sm:p-6">
          <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            {t.dashboard.providerStats}
          </h3>
          {data.provider_breakdown.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">—</p>
          ) : (
            <div className="space-y-3.5">
              {data.provider_breakdown.map((row) => {
                const max = Math.max(...data.provider_breakdown.map((r) => r.count), 1);
                const pct = Math.round((row.count / max) * 100);
                return (
                  <div key={row.provider}>
                    <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                      <span className="uppercase">{row.provider}</span>
                      <span className="tabular-nums">{row.count}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                      <div
                        className="h-full rounded-full bg-zinc-950 dark:bg-white"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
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
