import { Capacitor } from '@capacitor/core';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  FileAudio,
  FileVideo,
  FolderOpen,
  Grid,
  Image as ImageIcon,
  Info,
  List,
  Lock,
  MoreHorizontal,
  PlayCircle,
  QrCode,
  RefreshCw,
  Scissors,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Subtitles,
  Tag,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ModernSelect } from '../components/ModernSelect';
import { SkeletonCard } from '../components/SkeletonCard';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { api, isLocalMode, resolveServerUrl } from '../lib/api';
import {
  getLocalThumbnailSrc,
  saveLocalFileToGallery,
  shareLocalLibraryFile,
  startLocalQrShare,
  stopLocalQrShare,
} from '../lib/localEngine';
import { generateQrMatrix } from '../lib/qrcode';
import { formatBytes, formatDuration } from '../lib/formatters';
import { LibraryFile } from '../types/api';

const CATEGORIES = ['General', 'Music', 'Podcast', 'Education', 'Work', 'Clips'] as const;

interface ProbePayload {
  file: LibraryFile;
  format: {
    format_long_name?: string | null;
    duration?: string | null;
    bit_rate?: string | null;
  };
  streams: Array<{
    codec_type?: string | null;
    codec_name?: string | null;
    width?: number | null;
    height?: number | null;
    sample_rate?: string | null;
    channels?: number | null;
    bit_rate?: string | null;
  }>;
}

function LibraryThumbnail({ file }: { file: LibraryFile }) {
  const [src, setSrc] = useState<string | null>(() =>
    isLocalMode() ? null : resolveServerUrl(`/api/v1/library/${file.id}/thumbnail`),
  );

  useEffect(() => {
    if (!isLocalMode() || !file.has_thumbnail) return;
    let active = true;
    void getLocalThumbnailSrc(file.id).then((resolved) => {
      if (active && resolved) setSrc(resolved);
    });
    return () => {
      active = false;
    };
  }, [file.id, file.has_thumbnail]);

  if (file.has_thumbnail && src) {
    return <img src={src} alt={file.title} className="h-full w-full object-cover" />;
  }
  if (file.media_type === 'image') {
    return <ImageIcon className="h-10 w-10 text-zinc-700 dark:text-zinc-200" />;
  }
  return file.media_type === 'video' ? (
    <FileVideo className="h-10 w-10 text-zinc-700 dark:text-zinc-200" />
  ) : (
    <FileAudio className="h-10 w-10 text-zinc-700 dark:text-zinc-200" />
  );
}

export function MediaLibraryPage() {
  const { t, pushToast } = useApp();
  const { user } = useAuth();
  const { playFile } = usePlayer();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [mediaType, setMediaType] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'size' | 'title' | 'type'>('date');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [vaultMode, setVaultMode] = useState(false);
  const [vaultPin, setVaultPin] = useState('');
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');

  const [metaPayload, setMetaPayload] = useState<ProbePayload | null>(null);
  const [convertFile, setConvertFile] = useState<LibraryFile | null>(null);
  const [convertMediaType, setConvertMediaType] = useState<'audio' | 'video'>('audio');
  const [convertTargetFormat, setConvertTargetFormat] = useState<string>('mp3');
  const [convertBitrate, setConvertBitrate] = useState<number>(192);
  const [convertHeight, setConvertHeight] = useState<string>('');
  const [convertCrf, setConvertCrf] = useState<string>('');
  const [convertTrimStart, setConvertTrimStart] = useState<string>('');
  const [convertTrimEnd, setConvertTrimEnd] = useState<string>('');

  const [tagFile, setTagFile] = useState<LibraryFile | null>(null);
  const [tagTitle, setTagTitle] = useState('');
  const [tagArtist, setTagArtist] = useState('');
  const [tagAlbum, setTagAlbum] = useState('');
  const [tagCategory, setTagCategory] = useState('General');

  const [qrState, setQrState] = useState<{ file: LibraryFile; url: string; ip?: string } | null>(null);
  const [qrCopied, setQrCopied] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [menuFile, setMenuFile] = useState<LibraryFile | null>(null);
  const [imagePreview, setImagePreview] = useState<{ file: LibraryFile; src: string } | null>(null);
  const qrMatrix = useMemo(() => (qrState ? generateQrMatrix(qrState.url) : []), [qrState]);

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below for non-HTTPS WebViews
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const hasVaultPin = Boolean(user?.settings?.has_vault_pin);
  const vaultBlocked = vaultMode && hasVaultPin && !vaultUnlocked;

  const { data, isLoading } = useQuery({
    queryKey: ['library-files', search, mediaType, sortBy, categoryFilter, vaultMode, vaultUnlocked],
    enabled: !vaultBlocked,
    queryFn: async () => {
      const res = await api.get<{ data: LibraryFile[] }>('/library', {
        params: {
          search: search || undefined,
          type: mediaType === 'all' ? undefined : mediaType,
          sort: sortBy,
          category: categoryFilter || undefined,
          vault: vaultMode ? 1 : 0,
        },
        headers: vaultMode && vaultPin ? { 'X-Vault-Pin': vaultPin } : undefined,
      });
      return res.data.data;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/library/${id}`);
    },
    onSuccess: () => {
      pushToast('File deleted from library.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['library-files'] });
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const convertMutation = useMutation({
    mutationFn: async () => {
      if (!convertFile) return;
      await api.post(`/library/${convertFile.id}/convert`, {
        media_type: convertMediaType,
        target_format: convertTargetFormat,
        audio_bitrate_kbps: convertBitrate,
        target_height: convertMediaType === 'video' && convertHeight ? Number(convertHeight) : undefined,
        compression_crf: convertMediaType === 'video' && convertCrf ? Number(convertCrf) : undefined,
        trim_start: convertTrimStart.trim() || undefined,
        trim_end: convertTrimEnd.trim() || undefined,
      });
    },
    onSuccess: () => {
      setConvertFile(null);
      pushToast('FFmpeg conversion queued.', 'success');
      navigate('/queue');
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const tagsMutation = useMutation({
    mutationFn: async () => {
      if (!tagFile) return;
      await api.put(`/library/${tagFile.id}/tags`, {
        title: tagTitle.trim(),
        author: tagArtist.trim() || null,
        album: tagAlbum.trim() || null,
        category: tagCategory || null,
      });
    },
    onSuccess: () => {
      setTagFile(null);
      pushToast('Media tags updated.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['library-files'] });
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const toggleLockMutation = useMutation({
    mutationFn: async (file: LibraryFile) => {
      await api.post(
        `/library/${file.id}/lock`,
        { is_locked: !file.is_locked, pin: vaultPin || undefined },
        { headers: vaultPin ? { 'X-Vault-Pin': vaultPin } : undefined },
      );
    },
    onSuccess: () => {
      pushToast('Vault status updated.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['library-files'] });
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const handleDownloadFile = async (file: LibraryFile) => {
    try {
      if (isLocalMode()) {
        await shareLocalLibraryFile(file.id);
        return;
      }
      const { data: linkData } = await api.post<{ download_url: string }>(`/library/${file.id}/signed-url`);
      window.open(resolveServerUrl(linkData.download_url), '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    }
  };

  const handlePreviewFile = async (file: LibraryFile) => {
    try {
      if (file.media_type === 'image') {
        const src = isLocalMode()
          ? (await getLocalThumbnailSrc(file.id)) || ''
          : resolveServerUrl(`/api/v1/library/${file.id}/thumbnail`);
        if (src) {
          setImagePreview({ file, src });
          return;
        }
      }
      await playFile(file, files);
      navigate('/player');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    }
  };

  const handleInspectMeta = async (file: LibraryFile) => {
    try {
      const res = await api.get<ProbePayload>(`/library/${file.id}/metadata`);
      setMetaPayload(res.data);
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    }
  };

  const handleCopyShare = async (file: LibraryFile) => {
    try {
      if (isLocalMode()) {
        if (!Capacitor.isNativePlatform()) {
          await handleOpenQrShare(file);
          return;
        }
        await shareLocalLibraryFile(file.id);
        return;
      }
      const { data: linkData } = await api.post<{ download_url: string }>(`/library/${file.id}/signed-url`);
      const fullUrl = resolveServerUrl(linkData.download_url);
      const absolute = /^https?:\/\//i.test(fullUrl) ? fullUrl : `${window.location.origin}${fullUrl}`;
      const copied = await copyTextSafe(absolute);
      if (copied) {
        pushToast(t.library.linkCopied, 'success');
      } else {
        setQrState({ file, url: absolute });
      }
    } catch (err: any) {
      pushToast(err?.response?.data?.message || err?.message || t.common.error, 'error');
    }
  };

  const openConvertModal = (file: LibraryFile) => {
    setConvertFile(file);
    setConvertMediaType('audio');
    setConvertTargetFormat('mp3');
    setConvertBitrate(192);
    setConvertHeight('');
    setConvertCrf('');
    setConvertTrimStart('');
    setConvertTrimEnd('');
  };

  const openTagModal = (file: LibraryFile) => {
    setTagFile(file);
    setTagTitle(file.title);
    setTagArtist(file.author || '');
    setTagAlbum(file.album || '');
    setTagCategory(file.category || 'General');
  };

  const handleOpenQrShare = async (file: LibraryFile) => {
    try {
      setQrCopied(false);
      if (isLocalMode()) {
        if (!Capacitor.isNativePlatform()) {
          pushToast('Local QR Wi-Fi transfer requires the mobile app.', 'info');
          return;
        }
        const res = await startLocalQrShare(file.id);
        setQrState({ file, url: res.url, ip: res.ip });
        return;
      }
      const { data: linkData } = await api.post<{ download_url: string }>(`/library/${file.id}/signed-url`);
      const fullUrl = resolveServerUrl(linkData.download_url);
      const absolute = /^https?:\/\//i.test(fullUrl) ? fullUrl : `${window.location.origin}${fullUrl}`;
      setQrState({ file, url: absolute });
    } catch (err: any) {
      pushToast(err.response?.data?.message || err?.message || t.common.error, 'error');
    }
  };

  const handleCloseQrShare = () => {
    setQrState(null);
    setQrCopied(false);
    void stopLocalQrShare().catch(() => {});
  };

  const handleSaveToGallery = async (file: LibraryFile) => {
    try {
      await saveLocalFileToGallery(file.id);
      pushToast('Saved to phone Gallery / Music folder.', 'success');
    } catch (err: any) {
      pushToast(err?.message || t.common.error, 'error');
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/vault/verify', { pin: pinInput });
      setVaultPin(pinInput);
      setVaultUnlocked(true);
      setPinInput('');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    }
  };

  const handleDownloadSubtitle = async (file: LibraryFile) => {
    try {
      const res = await api.get(`/library/${file.id}/subtitle`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${file.title}.${file.subtitle_lang || 'sub'}.srt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      pushToast(t.common.error, 'error');
    }
  };

  const files = data || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{t.library.title}</h2>
        <div className="flex items-center gap-2">
          <div className="glass-pill flex items-center gap-1 p-1">
            <button
              type="button"
              onClick={() => setVaultMode(false)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${!vaultMode ? 'accent-surface' : 'text-zinc-600 dark:text-zinc-300'}`}
            >
              {t.library.publicTab}
            </button>
            <button
              type="button"
              onClick={() => setVaultMode(true)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${vaultMode ? 'accent-surface' : 'text-zinc-600 dark:text-zinc-300'}`}
            >
              <Lock className="h-3 w-3" />
              <span>{t.library.vaultTab}</span>
            </button>
          </div>
          <div className="glass-pill flex items-center gap-1 p-1">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-full p-1.5 transition ${viewMode === 'grid' ? 'accent-surface' : 'text-zinc-500 dark:text-zinc-400'}`}
            >
              <Grid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded-full p-1.5 transition ${viewMode === 'list' ? 'accent-surface' : 'text-zinc-500 dark:text-zinc-400'}`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="glass-card space-y-3 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.library.searchPlaceholder}
              className="glass-input w-full py-2.5 ps-10 text-xs sm:text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            aria-label="Toggle filters"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition ${
              showFilters || mediaType !== 'all' || categoryFilter !== '' || sortBy !== 'date'
                ? 'accent-surface border-transparent'
                : 'border-zinc-900/10 bg-white/45 text-zinc-700 dark:border-white/15 dark:bg-white/5 dark:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        {showFilters && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <ModernSelect
              compact
              label={t.library.allTypes}
              value={mediaType}
              onChange={(val) => setMediaType(val as 'all' | 'video' | 'audio' | 'image')}
              options={[
                { value: 'all', label: t.library.allTypes },
                { value: 'video', label: t.library.video },
                { value: 'audio', label: t.library.audio },
                { value: 'image', label: t.library.image },
              ]}
            />
            <ModernSelect
              compact
              label={t.library.allCategories}
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={[
                { value: '', label: t.library.allCategories },
                ...CATEGORIES.map((cat) => ({ value: cat, label: cat })),
              ]}
            />
            <ModernSelect
              compact
              label={t.library.sortDate}
              value={sortBy}
              onChange={(val) => setSortBy(val as 'date' | 'size' | 'title' | 'type')}
              options={[
                { value: 'date', label: t.library.sortDate },
                { value: 'size', label: t.library.sortSize },
                { value: 'title', label: t.library.sortTitle },
                { value: 'type', label: t.library.sortType },
              ]}
            />
          </div>
        )}
      </div>

      {vaultBlocked ? (
        <form onSubmit={handleUnlockVault} className="glass-card mx-auto max-w-sm space-y-4 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
            <Lock className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold">{t.library.vaultPinPrompt}</p>
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder={t.settings.vaultPinPlaceholder}
            className="glass-input w-full text-center tracking-widest"
          />
          <button type="submit" className="btn-primary w-full justify-center">
            {t.library.unlockVaultBtn}
          </button>
        </form>
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
        </div>
      ) : files.length === 0 ? (
        <div className="glass-card p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.library.empty}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => (
            <div key={file.id} className="glass-card flex flex-col justify-between overflow-hidden">
              <div>
                <div className="group relative flex h-36 items-center justify-center bg-zinc-100 dark:bg-white/5">
                  <LibraryThumbnail file={file} />
                  <button
                    type="button"
                    onClick={() => void handlePreviewFile(file)}
                    title={t.library.playPreview}
                    className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition group-hover:opacity-100"
                  >
                    <PlayCircle className="h-12 w-12 text-white drop-shadow-lg" />
                  </button>
                  <span className="absolute end-3 top-3 rounded-lg border border-white/20 bg-zinc-950/75 px-2 py-0.5 text-[11px] font-bold uppercase text-white backdrop-blur-md">
                    {file.container}
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="truncate text-sm font-semibold">{file.title}</h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {formatBytes(file.file_size_bytes)} · {formatDuration(file.duration_seconds)} · {file.provider}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 px-4 py-3 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => void handleDownloadFile(file)}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t.library.downloadFile}</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handlePreviewFile(file)}
                    title={t.library.playPreview}
                    className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <PlayCircle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyShare(file)}
                    title={t.library.copyShare}
                    className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuFile(file)}
                    title="More"
                    className="rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="glass-card divide-y divide-slate-200/70 dark:divide-white/10">
          {files.map((file) => (
            <div key={file.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900 dark:bg-white/10 dark:text-white">
                  {file.media_type === 'image' ? (
                    <ImageIcon className="h-5 w-5" />
                  ) : file.media_type === 'video' ? (
                    <FileVideo className="h-5 w-5" />
                  ) : (
                    <FileAudio className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{file.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {file.container.toUpperCase()} · {formatBytes(file.file_size_bytes)} · {formatDuration(file.duration_seconds)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={() => void handlePreviewFile(file)} className="btn-secondary px-3 py-1.5 text-xs">
                  <PlayCircle className="h-3.5 w-3.5" />
                  <span>{t.library.playPreview}</span>
                </button>
                <button type="button" onClick={() => openConvertModal(file)} className="btn-secondary px-3 py-1.5 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.library.convertMedia}</span>
                </button>
                <button type="button" onClick={() => openTagModal(file)} title={t.library.editTags} className="btn-secondary px-2.5 py-1.5 text-xs">
                  <Tag className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => void handleOpenQrShare(file)} title={t.library.qrShare} className="btn-secondary px-2.5 py-1.5 text-xs">
                  <QrCode className="h-3.5 w-3.5" />
                </button>
                {isLocalMode() && Capacitor.isNativePlatform() && (
                  <button type="button" onClick={() => void handleSaveToGallery(file)} title={t.library.saveGallery} className="btn-secondary px-2.5 py-1.5 text-xs">
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                )}
                <button type="button" onClick={() => void handleCopyShare(file)} title={t.library.copyShare} className="btn-secondary px-2.5 py-1.5 text-xs">
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => toggleLockMutation.mutate(file)} title={file.is_locked ? t.library.unlockItem : t.library.lockItem} className="btn-secondary px-2.5 py-1.5 text-xs">
                  {file.is_locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={() => void handleDownloadFile(file)} className="btn-primary px-3 py-1.5 text-xs">
                  <Download className="h-3.5 w-3.5" />
                  <span>{t.library.downloadFile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(file.id)}
                  className="btn-secondary px-3 py-1.5 text-xs text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* FFmpeg Convert Modal */}
      {convertFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t.library.convertTitle}</h3>
              <button type="button" onClick={() => setConvertFile(null)} className="rounded-lg p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="truncate text-xs text-slate-400">{convertFile.title}</p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setConvertMediaType('audio');
                  setConvertTargetFormat('mp3');
                }}
                className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
                  convertMediaType === 'audio' ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 dark:bg-white/5'
                }`}
              >
                {t.library.audio}
              </button>
              {convertFile.media_type === 'video' && (
                <button
                  type="button"
                  onClick={() => {
                    setConvertMediaType('video');
                    setConvertTargetFormat('mp4');
                  }}
                  className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
                    convertMediaType === 'video' ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 dark:bg-white/5'
                  }`}
                >
                  {t.library.video}
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">{t.downloader.format}</label>
              <ModernSelect
                label={t.downloader.format}
                value={convertTargetFormat}
                onChange={setConvertTargetFormat}
                className="w-full"
                options={
                  convertMediaType === 'audio'
                    ? [
                        { value: 'mp3', label: 'MP3' },
                        { value: 'm4a', label: 'M4A' },
                        { value: 'wav', label: 'WAV' },
                        { value: 'flac', label: 'FLAC' },
                        { value: 'opus', label: 'OPUS' },
                      ]
                    : [
                        { value: 'mp4', label: 'MP4' },
                        { value: 'webm', label: 'WEBM' },
                        { value: 'gif', label: t.library.exportGif },
                        { value: 'jpg', label: t.library.exportFrame },
                      ]
                }
              />
            </div>

            {convertMediaType === 'video' && (convertTargetFormat === 'mp4' || convertTargetFormat === 'webm') && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.compressScale}</label>
                  <ModernSelect
                    compact
                    label={t.library.compressScale}
                    value={convertHeight}
                    onChange={setConvertHeight}
                    className="w-full"
                    options={[
                      { value: '', label: t.downloader.originalQuality },
                      { value: '1080', label: '1080p' },
                      { value: '720', label: '720p' },
                      { value: '480', label: '480p' },
                      { value: '360', label: '360p' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.compressLevel}</label>
                  <ModernSelect
                    compact
                    label={t.library.compressLevel}
                    value={convertCrf}
                    onChange={setConvertCrf}
                    className="w-full"
                    options={[
                      { value: '', label: t.downloader.originalQuality },
                      { value: '23', label: t.downloader.compressBalanced },
                      { value: '28', label: t.downloader.compressCompact },
                      { value: '32', label: t.downloader.compressSmall },
                    ]}
                  />
                </div>
              </div>
            )}

            {convertMediaType === 'audio' && !['wav', 'flac'].includes(convertTargetFormat) && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">{t.downloader.bitrate}</label>
                <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/15 dark:bg-white/5">
                  {[128, 192, 256, 320].map((br) => (
                    <button
                      key={br}
                      type="button"
                      onClick={() => setConvertBitrate(br)}
                      className={`rounded-xl py-2 font-mono text-xs font-bold transition ${
                        convertBitrate === br
                          ? 'bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {br}k
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Scissors className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-200" />
                {t.downloader.trimStudio}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={convertTrimStart}
                  onChange={(e) => setConvertTrimStart(e.target.value)}
                  placeholder={t.downloader.trimStart}
                  className="glass-input w-1/2 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={convertTrimEnd}
                  onChange={(e) => setConvertTrimEnd(e.target.value)}
                  placeholder={t.downloader.trimEnd}
                  className="glass-input w-1/2 py-1.5 text-xs"
                />
              </div>
            </div>

            <p className="text-[11px] text-amber-400">{t.downloader.lossyNotice}</p>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConvertFile(null)} className="btn-secondary">
                {t.common.close}
              </button>
              <button
                type="button"
                disabled={convertMutation.isPending}
                onClick={() => convertMutation.mutate()}
                className="btn-primary"
              >
                <RefreshCw className="h-4 w-4" />
                <span>{t.library.startConvert}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FFprobe Metadata Inspector Modal */}
      {metaPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t.library.inspectMeta}</h3>
              <button type="button" onClick={() => setMetaPayload(null)} className="rounded-lg p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1 text-xs">
              <p className="font-semibold">{metaPayload.file.display_filename}</p>
              <p className="text-slate-400">{metaPayload.format.format_long_name || metaPayload.file.mime_type}</p>
              <p className="text-slate-400">
                {formatBytes(metaPayload.file.file_size_bytes)} ·{' '}
                {metaPayload.format.bit_rate
                  ? `${Math.round(Number(metaPayload.format.bit_rate) / 1000)} kbps`
                  : '—'}
              </p>
              {metaPayload.file.scan_status && (
                <p className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  Scan: {metaPayload.file.scan_status}
                </p>
              )}
            </div>
            <div className="space-y-2">
              {metaPayload.streams.map((s, idx) => (
                <div key={idx} className="rounded-xl bg-white/5 p-3 text-xs">
                  <span className="font-bold uppercase text-zinc-950 dark:text-white">{s.codec_type}</span> ·{' '}
                  <span className="font-mono">{s.codec_name}</span>
                  {s.width && s.height ? ` · ${s.width}x${s.height}` : ''}
                  {s.sample_rate ? ` · ${s.sample_rate} Hz` : ''}
                  {s.channels ? ` · ${s.channels} ch` : ''}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ID3 / MP4 Metadata Tag Editor Modal */}
      {tagFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="glass-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t.library.editTags}</h3>
              <button type="button" onClick={() => setTagFile(null)} className="rounded-lg p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.tagTitle}</label>
                <input type="text" value={tagTitle} onChange={(e) => setTagTitle(e.target.value)} className="glass-input w-full text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.tagArtist}</label>
                <input type="text" value={tagArtist} onChange={(e) => setTagArtist(e.target.value)} className="glass-input w-full text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.tagAlbum}</label>
                <input type="text" value={tagAlbum} onChange={(e) => setTagAlbum(e.target.value)} className="glass-input w-full text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">{t.library.tagCategory}</label>
                <ModernSelect
                  compact
                  label={t.library.tagCategory}
                  value={tagCategory}
                  onChange={setTagCategory}
                  className="w-full"
                  options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTagFile(null)} className="btn-secondary text-xs">
                {t.common.close}
              </button>
              <button
                type="button"
                disabled={!tagTitle.trim() || tagsMutation.isPending}
                onClick={() => tagsMutation.mutate()}
                className="btn-primary text-xs"
              >
                <Tag className="h-3.5 w-3.5" />
                <span>{t.library.saveTagsBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Card Overflow Action Sheet */}
      {menuFile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 p-4 backdrop-blur-md sm:items-center" onClick={() => setMenuFile(null)}>
            <div className="glass-card w-full max-w-sm space-y-2 p-5" onClick={(e) => e.stopPropagation()}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold">{menuFile.title}</p>
                <button type="button" onClick={() => setMenuFile(null)} className="rounded-lg p-1.5 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => { const f = menuFile; setMenuFile(null); openConvertModal(f); }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span className="truncate">{t.library.convertMedia}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { const f = menuFile; setMenuFile(null); openTagModal(f); }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs"
                >
                  <Tag className="h-4 w-4" />
                  <span className="truncate">{t.library.editTags}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { const f = menuFile; setMenuFile(null); void handleOpenQrShare(f); }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs"
                >
                  <QrCode className="h-4 w-4" />
                  <span className="truncate">{t.library.qrShare}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { const f = menuFile; setMenuFile(null); void handleInspectMeta(f); }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs"
                >
                  <Info className="h-4 w-4" />
                  <span className="truncate">{t.library.inspectMeta}</span>
                </button>
                {isLocalMode() && Capacitor.isNativePlatform() && (
                  <button
                    type="button"
                    onClick={() => { const f = menuFile; setMenuFile(null); void handleSaveToGallery(f); }}
                    className="btn-secondary justify-start px-3 py-2.5 text-xs"
                  >
                    <FolderOpen className="h-4 w-4" />
                    <span className="truncate">{t.library.saveGallery}</span>
                  </button>
                )}
                {menuFile.has_subtitle && (
                  <button
                    type="button"
                    onClick={() => { const f = menuFile; setMenuFile(null); void handleDownloadSubtitle(f); }}
                    className="btn-secondary justify-start px-3 py-2.5 text-xs"
                  >
                    <Subtitles className="h-4 w-4" />
                    <span className="truncate">{t.library.downloadSubtitle}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { const f = menuFile; setMenuFile(null); toggleLockMutation.mutate(f); }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs"
                >
                  {menuFile.is_locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  <span className="truncate">{menuFile.is_locked ? t.library.unlockItem : t.library.lockItem}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = menuFile.id;
                    setMenuFile(null);
                    if (window.confirm(t.library.confirmDelete)) deleteMutation.mutate(id);
                  }}
                  className="btn-secondary justify-start px-3 py-2.5 text-xs text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="truncate">{t.library.deleteFile}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* QR Code LAN / Signed Share Modal */}
      {qrState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-md">
            <div className="glass-card w-full max-w-sm space-y-4 p-6 text-center">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">{t.library.qrShare}</h3>
                <button type="button" onClick={handleCloseQrShare} className="rounded-lg p-1.5 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.library.qrSubtitle}</p>
              {(qrState.ip === '10.0.2.15' || qrState.ip === '127.0.0.1') && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-300">
                  {t.library.qrEmulatorWarn}
                </p>
              )}
              <div className="mx-auto inline-block rounded-2xl bg-white p-4 shadow-lg">
                <svg
                  width="200"
                  height="200"
                  viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                  shapeRendering="crispEdges"
                  aria-label="QR Code"
                >
                  <rect width={qrMatrix.length} height={qrMatrix.length} fill="#ffffff" />
                  {qrMatrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#000000" /> : null,
                    ),
                  )}
                </svg>
              </div>
              <p dir="ltr" className="break-all rounded-xl border border-zinc-200/60 bg-black/15 p-2 font-mono text-[11px] text-zinc-700 dark:border-white/10 dark:bg-black/35 dark:text-zinc-200">
                {qrState.url}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextSafe(qrState.url);
                    if (ok) {
                      setQrCopied(true);
                      pushToast(t.library.linkCopied, 'success');
                    }
                  }}
                  className="btn-secondary justify-center text-xs"
                >
                  {qrCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{t.library.copyLink}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyShare(qrState.file)}
                  className="btn-primary justify-center text-xs"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t.library.systemShare}</span>
                </button>
              </div>
              <button type="button" onClick={handleCloseQrShare} className="btn-secondary w-full justify-center text-xs">
                {t.common.close}
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Fullscreen Image Preview Lightbox Modal */}
      {imagePreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
            <div className="glass-card flex w-full max-w-2xl flex-col gap-3 p-4 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold text-white">{imagePreview.file.title}</p>
                <button
                  type="button"
                  onClick={() => setImagePreview(null)}
                  className="rounded-xl p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex max-h-[65dvh] items-center justify-center overflow-hidden rounded-2xl bg-black/50">
                <img
                  src={imagePreview.src}
                  alt={imagePreview.file.title}
                  className="max-h-[65dvh] max-w-full object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadFile(imagePreview.file)}
                  className="btn-primary px-4 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t.library.downloadFile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyShare(imagePreview.file)}
                  className="btn-secondary px-4 py-2 text-xs"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t.library.copyShare}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
