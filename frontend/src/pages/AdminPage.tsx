import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Cpu, Database, HardDrive, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { SkeletonCard } from '../components/SkeletonCard';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatBytes } from '../lib/formatters';

interface AdminOverview {
  health: {
    status: string;
    database: boolean;
    redis: boolean;
    media_engine: Record<string, any> | null;
  };
  providers: Array<{
    id: number;
    name: string;
    display_name: string;
    is_enabled: boolean;
    supports_playlists: boolean;
    max_file_size_mb: number;
  }>;
  users: Array<{
    id: number;
    name: string;
    email: string;
    roles: string[];
    is_active: boolean;
  }>;
  settings: {
    max_file_size_mb: number;
    max_concurrent_downloads: number;
    rate_limit_per_minute: number;
    default_bandwidth_kbps: number;
  };
  failed_jobs: Array<{
    id: number;
    title: string;
    provider: string;
    error_message: string;
    created_at: string;
  }>;
  audit_logs: Array<{
    id: number;
    action: string;
    actor_email: string | null;
    ip_address: string | null;
    created_at: string;
  }>;
  roles: Array<{
    id: number;
    name: string;
    display_name: string;
    storage_quota_mb: number;
    max_speed_kbps: number;
    permissions: string[];
  }>;
  all_permissions: Array<{
    id: number;
    name: string;
    display_name: string;
  }>;
}

export function AdminPage() {
  const { t, pushToast } = useApp();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: async () => {
      const res = await api.get<AdminOverview>('/admin/overview');
      return res.data;
    },
    refetchInterval: 10000,
  });

  const [limitsDraft, setLimitsDraft] = useState<{
    max_file_size_mb?: number;
    max_concurrent_downloads?: number;
    rate_limit_per_minute?: number;
    default_bandwidth_kbps?: number;
  }>({});

  const toggleProvider = useMutation({
    mutationFn: async ({ id, is_enabled }: { id: number; is_enabled: boolean }) => {
      await api.put(`/admin/providers/${id}`, { is_enabled });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('Provider configuration updated.', 'success');
    },
  });

  const saveLimits = useMutation({
    mutationFn: async () => {
      await api.put('/admin/settings', {
        max_file_size_mb: limitsDraft.max_file_size_mb ?? data?.settings.max_file_size_mb,
        max_concurrent_downloads: limitsDraft.max_concurrent_downloads ?? data?.settings.max_concurrent_downloads,
        rate_limit_per_minute: limitsDraft.rate_limit_per_minute ?? data?.settings.rate_limit_per_minute,
        default_bandwidth_kbps: limitsDraft.default_bandwidth_kbps ?? data?.settings.default_bandwidth_kbps,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('System limits saved.', 'success');
    },
  });

  const updateUserRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: number; role: string }) => {
      await api.put(`/admin/users/${userId}/role`, { role });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('User role updated.', 'success');
    },
  });

  const toggleUserActive = useMutation({
    mutationFn: async (userId: number) => {
      await api.put(`/admin/users/${userId}/toggle-active`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('User status updated.', 'success');
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const toggleRolePermission = useMutation({
    mutationFn: async ({ roleId, permissions }: { roleId: number; permissions: string[] }) => {
      await api.put(`/admin/roles/${roleId}/permissions`, { permissions });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('Role permissions updated.', 'success');
    },
  });

  const cleanupStorage = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ removed_files: number; freed_bytes: number }>('/admin/storage/cleanup');
      return res.data;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast(`Removed ${res.removed_files} temp files (${formatBytes(res.freed_bytes)} freed).`, 'success');
    },
  });

  const retryFailed = useMutation({
    mutationFn: async (id: number) => {
      await api.post(`/admin/failed-jobs/${id}/retry`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('Failed job re-queued.', 'success');
    },
  });

  const clearFailed = useMutation({
    mutationFn: async () => {
      await api.delete('/admin/failed-jobs');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      pushToast('Cleared failed jobs.', 'success');
    },
  });

  if (isLoading || !data) {
    return <SkeletonCard rows={5} />;
  }

  const resMetrics = data.health.media_engine?.resources;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t.admin.title}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t.admin.subtitle}</p>
      </div>

      {/* Health & System Resource Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Database & Redis</span>
            <Database className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          </div>
          <p className="mt-2 text-lg font-bold">
            MySQL: {data.health.database ? 'UP' : 'DOWN'} · Redis: {data.health.redis ? 'UP' : 'DOWN'}
          </p>
        </div>
        <div className="glass-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Media Engine & FFmpeg</span>
            <Cpu className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          </div>
          <p className="mt-2 text-lg font-bold">
            {data.health.media_engine?.status ? data.health.media_engine.status.toUpperCase() : 'UNREACHABLE'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-400">
            yt-dlp: {data.health.media_engine?.yt_dlp_version || '—'} · ClamAV:{' '}
            {data.health.media_engine?.clamav_configured ? 'Active' : 'Magic-byte'}
          </p>
        </div>
        <div className="glass-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>CPU & Memory</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-lg font-bold">
            Load: {resMetrics?.cpu_load_1m ?? '—'} · RAM: {resMetrics?.memory_used_percent ?? '—'}%
          </p>
        </div>
        <div className="glass-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Storage</span>
            <HardDrive className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          </div>
          <p className="mt-2 text-sm font-bold">
            Media: {formatBytes(resMetrics?.media_storage_bytes)} ({resMetrics?.media_file_count ?? 0})
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-400">
            <span>Temp: {formatBytes(resMetrics?.temp_storage_bytes)}</span>
            <button
              type="button"
              onClick={() => cleanupStorage.mutate()}
              className="rounded-lg bg-zinc-950 px-2.5 py-1 font-semibold text-white hover:opacity-85 dark:bg-white dark:text-zinc-950"
            >
              {t.admin.cleanupTemp}
            </button>
          </div>
        </div>
      </div>

      {/* Provider Policies & System Limits */}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="glass-card min-w-0 overflow-hidden p-5 sm:p-6">
          <h3 className="mb-4 text-base font-semibold">{t.admin.providers}</h3>
          <div className="space-y-3">
            {data.providers.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-200/70 px-4 py-3 dark:border-white/10">
                <div>
                  <p className="text-sm font-semibold">{p.display_name}</p>
                  <p className="text-xs text-slate-500">
                    Playlists: {p.supports_playlists ? 'Yes' : 'No'} · Max: {p.max_file_size_mb} MB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleProvider.mutate({ id: p.id, is_enabled: !p.is_enabled })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    p.is_enabled
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  {p.is_enabled ? t.admin.enable : t.admin.disable}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-card p-6">
          <h3 className="mb-4 text-base font-semibold">{t.admin.settings}</h3>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Max File Size (MB)</label>
              <input
                type="number"
                className="glass-input w-full"
                value={limitsDraft.max_file_size_mb ?? data.settings.max_file_size_mb}
                onChange={(e) => setLimitsDraft((s) => ({ ...s, max_file_size_mb: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Max Concurrent Downloads</label>
              <input
                type="number"
                className="glass-input w-full"
                value={limitsDraft.max_concurrent_downloads ?? data.settings.max_concurrent_downloads}
                onChange={(e) =>
                  setLimitsDraft((s) => ({ ...s, max_concurrent_downloads: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">API Rate Limit (req/min)</label>
              <input
                type="number"
                className="glass-input w-full"
                value={limitsDraft.rate_limit_per_minute ?? data.settings.rate_limit_per_minute}
                onChange={(e) => setLimitsDraft((s) => ({ ...s, rate_limit_per_minute: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                Download Bandwidth Cap (KB/s, 0 = unlimited)
              </label>
              <input
                type="number"
                className="glass-input w-full"
                value={limitsDraft.default_bandwidth_kbps ?? data.settings.default_bandwidth_kbps}
                onChange={(e) => setLimitsDraft((s) => ({ ...s, default_bandwidth_kbps: Number(e.target.value) }))}
              />
            </div>
            <button type="button" onClick={() => saveLimits.mutate()} className="btn-primary">
              {t.admin.saveLimits}
            </button>
          </div>
        </div>
      </div>

      {/* Users & Roles */}
      <div className="glass-card p-6">
        <h3 className="mb-4 text-base font-semibold">{t.admin.users}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200/70 text-slate-500 dark:border-white/10">
                <th className="py-2 text-start">Name</th>
                <th className="py-2 text-start">Email</th>
                <th className="py-2 text-start">Role</th>
                <th className="py-2 text-start">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-white/5">
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 font-medium">{u.name}</td>
                  <td className="py-2.5 text-slate-500">{u.email}</td>
                  <td className="py-2.5">
                    <select
                      value={u.roles[0] || 'user'}
                      onChange={(e) => updateUserRole.mutate({ userId: u.id, role: e.target.value })}
                      className="glass-input py-1 text-xs"
                    >
                      <option value="admin">admin</option>
                      <option value="pro">pro</option>
                      <option value="user">user</option>
                    </select>
                  </td>
                  <td className="py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleUserActive.mutate(u.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        u.is_active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                      }`}
                    >
                      {u.is_active ? 'Active' : 'Suspended'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Roles & Permissions Matrix */}
      <div className="glass-card p-6">
        <h3 className="mb-4 text-base font-semibold">{t.admin.rolesPermissions}</h3>
        <div className="grid gap-4 md:grid-cols-3">
          {data.roles.map((role) => (
            <div key={role.id} className="rounded-xl border border-slate-200/70 p-4 dark:border-white/10">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-bold uppercase">{role.display_name}</p>
                <span className="text-[11px] text-slate-400">Quota: {role.storage_quota_mb} MB</span>
              </div>
              <div className="space-y-2">
                {data.all_permissions.map((perm) => {
                  const has = role.permissions.includes(perm.name);
                  return (
                    <label key={perm.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={has}
                        onChange={() => {
                          const next = has
                            ? role.permissions.filter((p) => p !== perm.name)
                            : [...role.permissions, perm.name];
                          toggleRolePermission.mutate({ roleId: role.id, permissions: next });
                        }}
                        className="rounded border-zinc-300 text-zinc-950 focus:ring-zinc-900 dark:text-white"
                      />
                      <span>{perm.display_name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Failed Jobs */}
      {data.failed_jobs.length > 0 && (
        <div className="glass-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold">{t.admin.failedJobs}</h3>
            <button type="button" onClick={() => clearFailed.mutate()} className="btn-secondary px-3 py-1.5 text-xs text-rose-500">
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.admin.clearFailed}</span>
            </button>
          </div>
          <div className="space-y-2 text-xs">
            {data.failed_jobs.map((fj) => (
              <div key={fj.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-500/10 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{fj.title || `Job #${fj.id}`} ({fj.provider})</p>
                  <p className="truncate text-rose-400">{fj.error_message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => retryFailed.mutate(fj.id)}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.queue.retry}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Audit Logs */}
      <div className="glass-card p-6">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
          <h3 className="text-base font-semibold">{t.admin.auditLogs}</h3>
        </div>
        <div className="max-h-64 space-y-2 overflow-y-auto text-xs">
          {data.audit_logs.map((log) => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100/70 px-3 py-2 dark:bg-white/5">
              <span className="font-mono font-semibold text-zinc-950 dark:text-white">{log.action}</span>
              <span className="text-slate-500">{log.actor_email || 'system'} · {log.ip_address || '—'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
