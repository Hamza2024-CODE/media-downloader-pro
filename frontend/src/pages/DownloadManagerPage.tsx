import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Bell, History, ListChecks, Pause, Play, Radio, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { SkeletonCard } from '../components/SkeletonCard';
import { useApp } from '../context/AppContext';
import { api, resolveServerUrl } from '../lib/api';
import { formatBytes, formatDuration, formatSpeed } from '../lib/formatters';
import { DownloadJob } from '../types/api';

const STATUS_BADGE: Record<string, string> = {
  scheduled: 'bg-zinc-200 text-zinc-900 dark:bg-white/15 dark:text-white',
  queued: 'bg-zinc-200/70 text-zinc-700 dark:bg-white/10 dark:text-zinc-300',
  analyzing: 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950',
  downloading: 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950',
  converting: 'bg-zinc-800 text-white dark:bg-white/20 dark:text-white',
  scanning: 'bg-zinc-700 text-white dark:bg-white/15 dark:text-white',
  paused: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  completed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  failed: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  cancelled: 'bg-zinc-500/15 text-zinc-400',
};

interface HistoryEntry {
  id: number;
  provider: string;
  media_type: string;
  target_format: string;
  status: string;
  file_size_bytes: number;
  created_at: string;
}

export function DownloadManagerPage() {
  const { t, pushToast } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'live' | 'history'>('live');
  const [sseActive, setSseActive] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  );
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  const { data, isLoading } = useQuery({
    queryKey: ['download-jobs'],
    queryFn: async () => {
      const res = await api.get<{ data: DownloadJob[] }>('/downloads');
      return res.data.data;
    },
    refetchInterval: sseActive ? 8000 : 2500,
  });

  // Connect real-time SSE stream backed by Redis Pub/Sub via FastAPI
  useEffect(() => {
    let es: EventSource | null = null;
    let cancelled = false;

    async function connectSse() {
      try {
        const res = await api.get<{ stream_url: string | null }>('/downloads/stream-token');
        if (cancelled || !res.data.stream_url) return;

        es = new EventSource(resolveServerUrl(res.data.stream_url));
        es.addEventListener('connected', () => {
          if (!cancelled) setSseActive(true);
        });
        es.addEventListener('job_update', (event: MessageEvent) => {
          try {
            const payload = JSON.parse(event.data) as {
              job_uuid: string;
              status: DownloadJob['status'];
              progress: number;
              downloaded_bytes: number;
              total_bytes?: number | null;
              speed_bps: number;
              eta_seconds?: number | null;
              stage_message?: string | null;
              error_message?: string | null;
            };

            queryClient.setQueryData<DownloadJob[]>(['download-jobs'], (prev) => {
              if (!prev) return prev;
              return prev.map((j) =>
                j.uuid === payload.job_uuid
                  ? {
                      ...j,
                      status: payload.status,
                      progress: payload.progress,
                      downloaded_bytes: payload.downloaded_bytes ?? j.downloaded_bytes,
                      total_bytes: payload.total_bytes ?? j.total_bytes,
                      speed_bps: payload.speed_bps ?? 0,
                      eta_seconds: payload.eta_seconds ?? null,
                      stage_message: payload.stage_message ?? j.stage_message,
                      error_message: payload.error_message ?? j.error_message,
                    }
                  : j,
              );
            });

            if (
              (payload.status === 'completed' || payload.status === 'failed') &&
              !notifiedIdsRef.current.has(`${payload.job_uuid}:${payload.status}`)
            ) {
              notifiedIdsRef.current.add(`${payload.job_uuid}:${payload.status}`);
              void queryClient.invalidateQueries({ queryKey: ['download-jobs'] });
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                new Notification(
                  payload.status === 'completed' ? 'Download Completed' : 'Download Failed',
                  { body: payload.stage_message || payload.error_message || payload.job_uuid },
                );
              }
            }
          } catch {
            // ignore malformed SSE event
          }
        });
        es.onerror = () => {
          if (!cancelled) setSseActive(false);
        };
      } catch {
        setSseActive(false);
      }
    }

    void connectSse();
    return () => {
      cancelled = true;
      setSseActive(false);
      es?.close();
    };
  }, [queryClient]);

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      pushToast('Browser desktop notifications enabled.', 'success');
    }
  };

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['download-history'],
    queryFn: async () => {
      const res = await api.get<{ data: HistoryEntry[] }>('/history');
      return res.data.data;
    },
    enabled: tab === 'history',
  });

  const actionMutation = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: 'pause' | 'resume' | 'cancel' | 'retry' }) => {
      await api.post(`/downloads/${id}/${action}`);
      return { id, action };
    },
    onSuccess: ({ id, action }) => {
      if (action === 'retry' || action === 'resume') {
        queryClient.setQueryData<DownloadJob[]>(['download-jobs'], (prev) =>
          prev?.map((j) =>
            j.id === id ? { ...j, status: 'queued', error_message: null, stage_message: 'Queued...' } : j,
          ),
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['download-jobs'] });
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
      </div>
    );
  }

  const jobs = data || [];
  const history = historyData || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-bold tracking-tight">{t.queue.title}</h2>
            {sseActive && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                <Radio className="h-3 w-3 animate-pulse" />
                {t.queue.sseConnected}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.queue.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {typeof Notification !== 'undefined' && (
            <button
              type="button"
              onClick={() => void requestNotifications()}
              className={`btn-secondary px-3 py-2 text-xs ${notifPerm === 'granted' ? 'text-emerald-400' : ''}`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>{notifPerm === 'granted' ? t.queue.notificationsOn : t.queue.enableNotifications}</span>
            </button>
          )}

          <div className="glass-subcard flex gap-1.5 p-1">
            <button
              type="button"
              onClick={() => setTab('live')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'live' ? 'bg-zinc-950/90 text-white dark:bg-white/95 dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span>{t.queue.liveTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'history' ? 'bg-zinc-950/90 text-white dark:bg-white/95 dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>{t.queue.historyTab}</span>
            </button>
          </div>
        </div>
      </div>

      {tab === 'history' ? (
        historyLoading ? (
          <SkeletonCard rows={3} />
        ) : history.length === 0 ? (
          <div className="glass-card p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.queue.historyEmpty}
          </div>
        ) : (
          <div className="glass-card divide-y divide-slate-200/70 dark:divide-white/10">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                <div className="flex items-center gap-3">
                  <span className={`rounded-lg px-2.5 py-0.5 font-bold uppercase ${STATUS_BADGE[h.status] || ''}`}>
                    {h.status}
                  </span>
                  <span className="font-semibold uppercase">{h.provider}</span>
                  <span className="text-slate-400">
                    {h.media_type.toUpperCase()} · {h.target_format.toUpperCase()}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
                  <span>{formatBytes(h.file_size_bytes)}</span>
                  <span>{new Date(h.created_at).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : jobs.length === 0 ? (
        <div className="glass-card p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.queue.empty}
        </div>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => {
            const isActive = ['scheduled', 'queued', 'analyzing', 'downloading', 'converting', 'scanning'].includes(
              job.status,
            );
            return (
              <motion.div key={job.id} layout className="glass-card p-5">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-lg px-2.5 py-0.5 text-[11px] font-bold uppercase ${STATUS_BADGE[job.status] || ''}`}>
                        {job.status}
                      </span>
                      <span className="rounded-lg border border-zinc-900/10 bg-white/45 px-2 py-0.5 text-[11px] font-semibold uppercase text-zinc-700 backdrop-blur dark:border-white/10 dark:bg-white/5 dark:text-zinc-300">
                        {job.provider} · {job.target_format}
                      </span>
                      {job.quality_label && <span className="text-xs text-slate-400">{job.quality_label}</span>}
                    </div>
                    <h3 className="mt-1.5 truncate text-sm font-semibold">{job.title || job.source_url}</h3>
                    {job.stage_message && (
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{job.stage_message}</p>
                    )}
                    {job.error_message && (
                      <p className="mt-1.5 rounded-lg bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500 dark:text-rose-300">
                        {job.error_message}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {job.status === 'downloading' && (
                      <button
                        type="button"
                        disabled={actionMutation.isPending && actionMutation.variables?.id === job.id}
                        onClick={() => actionMutation.mutate({ id: job.id, action: 'pause' })}
                        className="btn-secondary px-3 py-2 text-xs"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        <span>{t.queue.pause}</span>
                      </button>
                    )}
                    {job.status === 'paused' && (
                      <button
                        type="button"
                        disabled={actionMutation.isPending && actionMutation.variables?.id === job.id}
                        onClick={() => actionMutation.mutate({ id: job.id, action: 'resume' })}
                        className="btn-primary px-3 py-2 text-xs"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{t.queue.resume}</span>
                      </button>
                    )}
                    {(job.status === 'failed' || job.status === 'cancelled') && (
                      <button
                        type="button"
                        disabled={actionMutation.isPending && actionMutation.variables?.id === job.id}
                        onClick={() => actionMutation.mutate({ id: job.id, action: 'retry' })}
                        className="btn-primary px-3 py-2 text-xs"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t.queue.retry}</span>
                      </button>
                    )}
                    {isActive && (
                      <button
                        type="button"
                        disabled={actionMutation.isPending && actionMutation.variables?.id === job.id}
                        onClick={() => actionMutation.mutate({ id: job.id, action: 'cancel' })}
                        className="btn-secondary px-3 py-2 text-xs text-rose-500"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t.queue.cancel}</span>
                      </button>
                    )}
                    {!isActive && (
                      <button
                        type="button"
                        disabled={actionMutation.isPending && actionMutation.variables?.id === job.id}
                        onClick={() => actionMutation.mutate({ id: job.id, action: 'cancel' })}
                        title={t.queue.cancel}
                        className="rounded-xl p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{Number(job.progress).toFixed(1)}%</span>
                    <div className="flex flex-wrap gap-4">
                      <span>
                        {t.queue.size}: {formatBytes(job.downloaded_bytes)}
                        {job.total_bytes ? ` / ${formatBytes(job.total_bytes)}` : ''}
                      </span>
                      <span>
                        {t.queue.speed}: {formatSpeed(job.speed_bps)}
                      </span>
                      <span>
                        {t.queue.eta}: {formatDuration(job.eta_seconds)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ backgroundColor: 'var(--mdp-accent)' }}
                      initial={false}
                      animate={{ width: `${Math.min(100, Math.max(0, Number(job.progress)))}%` }}
                      transition={{ duration: 0.35 }}
                    />
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
