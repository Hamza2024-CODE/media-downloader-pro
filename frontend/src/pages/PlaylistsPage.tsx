import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ListVideo, RefreshCw } from 'lucide-react';
import { SkeletonCard } from '../components/SkeletonCard';
import { useApp } from '../context/AppContext';
import { api, resolveServerUrl } from '../lib/api';
import { PlaylistRecord } from '../types/api';

export function PlaylistsPage() {
  const { t, pushToast } = useApp();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['playlists'],
    queryFn: async () => {
      const res = await api.get<{ data: PlaylistRecord[] }>('/playlists');
      return res.data.data;
    },
    refetchInterval: 3000,
  });

  const retryMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.post(`/playlists/${id}/retry-failed`);
    },
    onSuccess: () => {
      pushToast('Failed playlist items re-queued.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['playlists'] });
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const handleDownloadZip = async (id: number) => {
    try {
      const { data: linkData } = await api.post<{ download_url: string }>(`/playlists/${id}/zip-url`);
      window.open(resolveServerUrl(linkData.download_url), '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    }
  };

  const playlists = data || [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t.playlists.title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t.playlists.subtitle}</p>
      </div>

      {isLoading ? (
        <SkeletonCard rows={3} />
      ) : playlists.length === 0 ? (
        <div className="glass-card p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.playlists.empty}
        </div>
      ) : (
        <div className="space-y-4">
          {playlists.map((pl) => (
            <div key={pl.id} className="glass-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                    <ListVideo className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold">{pl.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pl.provider.toUpperCase()} · {pl.completed_items}/{pl.total_items} {t.playlists.items}
                      {pl.failed_items > 0 ? ` · ${pl.failed_items} failed` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {pl.completed_items > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadZip(pl.id)}
                      className="btn-secondary px-3.5 py-2 text-xs"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>{t.playlists.downloadZip}</span>
                    </button>
                  )}
                  {pl.failed_items > 0 && (
                    <button
                      type="button"
                      onClick={() => retryMutation.mutate(pl.id)}
                      className="btn-primary px-3.5 py-2 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t.playlists.retryFailed}</span>
                    </button>
                  )}
                </div>
              </div>

              {pl.items && pl.items.length > 0 && (
                <div className="mt-4 max-h-52 space-y-1.5 overflow-y-auto border-t border-slate-200/70 pt-3 dark:border-white/10">
                  {pl.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs odd:bg-white/40 dark:odd:bg-white/5">
                      <span className="truncate">
                        #{item.position} {item.title}
                      </span>
                      <span className="ms-3 shrink-0 font-semibold uppercase text-slate-400">{item.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
