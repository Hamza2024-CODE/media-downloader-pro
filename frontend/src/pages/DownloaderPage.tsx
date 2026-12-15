import { Capacitor } from '@capacitor/core';
import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  BookmarkPlus,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyCheck,
  Download,
  Film,
  Image as ImageIcon,
  Info,
  Link2,
  ListVideo,
  Music,
  Scissors,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  User,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ModernSelect } from '../components/ModernSelect';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/formatters';
import { LocalMedia } from '../lib/localEngine';
import { AnalyzeResponse, LibraryFile, MediaFormatOption, UserPreset } from '../types/api';

const AUDIO_FORMATS = ['mp3', 'm4a', 'wav', 'flac', 'opus'] as const;
const AUDIO_BITRATES = [128, 192, 256, 320];

export function DownloaderPage() {
  const { t, pushToast } = useApp();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [url, setUrl] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<LibraryFile[]>([]);

  const [mediaTab, setMediaTab] = useState<'video' | 'audio' | 'image'>('video');
  const [selectedVideoFormat, setSelectedVideoFormat] = useState<MediaFormatOption | null>(null);
  const [selectedImageFormat, setSelectedImageFormat] = useState<MediaFormatOption | null>(null);
  const [audioFormat, setAudioFormat] = useState<(typeof AUDIO_FORMATS)[number]>(
    user?.settings?.default_audio_format || 'mp3',
  );
  const [audioBitrate, setAudioBitrate] = useState<number>(user?.settings?.default_audio_bitrate || 192);
  const [selectedPlaylistUrls, setSelectedPlaylistUrls] = useState<Record<string, boolean>>({});

  // Subtitles (Soft / Burn-in), Compression/Scaling, Trim & Clip, Schedule, and Presets state
  const [subtitleLang, setSubtitleLang] = useState<string>('');
  const [subtitleFormat, setSubtitleFormat] = useState<'srt' | 'vtt'>('srt');
  const [embedSubtitles, setEmbedSubtitles] = useState<boolean>(false);
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(false);
  const [videoResolution, setVideoResolution] = useState<string>('');
  const [compressionCrf, setCompressionCrf] = useState<string>('');
  const [trimStart, setTrimStart] = useState<string>('');
  const [trimEnd, setTrimEnd] = useState<string>('');
  const [scheduledAt, setScheduledAt] = useState<string>('');
  const [newPresetName, setNewPresetName] = useState<string>('');
  const [showStudioOptions, setShowStudioOptions] = useState(false);
  const [showCompliance, setShowCompliance] = useState(false);

  // Auto-load shared URLs from Android Share Sheet or Web Share Target (?url= / ?text=)
  useEffect(() => {
    const qUrl = searchParams.get('url') || searchParams.get('text');
    if (qUrl) {
      const m = qUrl.match(/https?:\/\/[^\s"'<>]+/i);
      if (m) {
        setUrl(m[0]);
        pushToast(t.downloader.sharedLoaded, 'info');
      }
      searchParams.delete('url');
      searchParams.delete('text');
      searchParams.delete('title');
      setSearchParams(searchParams, { replace: true });
    }
    if (Capacitor.isNativePlatform()) {
      void LocalMedia.consumeSharedUrl()
        .then((res) => {
          if (res.url) {
            setUrl(res.url);
            pushToast(t.downloader.sharedLoaded, 'info');
          }
        })
        .catch(() => {});
      let subHandle: { remove: () => Promise<void> } | null = null;
      void LocalMedia.addListener('sharedUrlReceived', (ev) => {
        if (ev.url) {
          setUrl(ev.url);
          pushToast(t.downloader.sharedLoaded, 'info');
        }
      }).then((h) => {
        subHandle = h;
      });
      return () => {
        if (subHandle) void subHandle.remove();
      };
    }
  }, []);

  useEffect(() => {
    if (user?.settings?.default_audio_format) {
      setAudioFormat(user.settings.default_audio_format);
    }
    if (user?.settings?.default_audio_bitrate) {
      setAudioBitrate(user.settings.default_audio_bitrate);
    }
  }, [user?.settings]);

  const { data: presetsList } = useQuery({
    queryKey: ['user-presets'],
    queryFn: async () => {
      const res = await api.get<{ data: UserPreset[] }>('/presets');
      return res.data.data;
    },
  });

  const savePresetMutation = useMutation({
    mutationFn: async () => {
      await api.post('/presets', {
        name: newPresetName.trim(),
        media_type: mediaTab,
        target_format: mediaTab === 'video' ? selectedVideoFormat?.container || 'mp4' : audioFormat,
        quality_label: mediaTab === 'video' ? selectedVideoFormat?.quality_label : `${audioBitrate} kbps`,
        audio_bitrate_kbps: mediaTab === 'audio' ? audioBitrate : undefined,
        subtitle_lang: subtitleLang || undefined,
      });
    },
    onSuccess: () => {
      setNewPresetName('');
      void queryClient.invalidateQueries({ queryKey: ['user-presets'] });
      pushToast('Export preset saved.', 'success');
    },
    onError: (err: any) => {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    },
  });

  const deletePresetMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/presets/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['user-presets'] });
    },
  });

  const videoFormats = useMemo(
    () => (analysis?.formats || []).filter((f) => f.kind === 'video'),
    [analysis],
  );
  const imageFormats = useMemo(
    () => (analysis?.formats || []).filter((f) => f.kind === 'image'),
    [analysis],
  );

  const applyPreset = (preset: UserPreset) => {
    setMediaTab(preset.media_type);
    if (preset.media_type === 'audio') {
      setAudioFormat(preset.target_format as (typeof AUDIO_FORMATS)[number]);
      if (preset.audio_bitrate_kbps) setAudioBitrate(preset.audio_bitrate_kbps);
    } else if (videoFormats.length > 0) {
      const matched =
        videoFormats.find(
          (f) => f.container === preset.target_format && (!preset.quality_label || f.quality_label === preset.quality_label),
        ) || videoFormats.find((f) => f.container === preset.target_format) || videoFormats[0];
      setSelectedVideoFormat(matched);
    }
    if (preset.subtitle_lang) {
      setSubtitleLang(preset.subtitle_lang);
    }
    pushToast(`Applied preset: ${preset.name}`, 'info');
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setAnalyzing(true);
    setErrorMsg(null);
    setAnalysis(null);
    setDuplicateMatches([]);
    setSubtitleLang('');
    try {
      const [analyzeRes, dupRes] = await Promise.all([
        api.post<AnalyzeResponse>('/media/analyze', { url: url.trim() }),
        api.get<{ duplicate: boolean; matches: LibraryFile[] }>('/media/check-duplicate', {
          params: { url: url.trim() },
        }).catch(() => ({ data: { duplicate: false, matches: [] } })),
      ]);
      const data = analyzeRes.data;
      if (dupRes.data.duplicate && dupRes.data.matches.length > 0) {
        setDuplicateMatches(dupRes.data.matches);
      }
      setAnalysis(data);
      const vFormats = data.formats.filter((f) => f.kind === 'video');
      const imgFormats = data.formats.filter((f) => f.kind === 'image');
      if (imgFormats.length > 0 && vFormats.length === 0) {
        setMediaTab('image');
        setSelectedImageFormat(imgFormats[0]);
        setSelectedVideoFormat(null);
      } else if (vFormats.length > 0) {
        setMediaTab('video');
        setSelectedVideoFormat(vFormats[0]);
        setSelectedImageFormat(imgFormats[0] || null);
      } else {
        setMediaTab('audio');
        setSelectedVideoFormat(null);
        setSelectedImageFormat(null);
      }

      if (data.is_playlist && data.playlist_items.length > 0) {
        const initial: Record<string, boolean> = {};
        data.playlist_items.forEach((item) => {
          if (item.url) initial[item.url] = true;
        });
        setSelectedPlaylistUrls(initial);
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || t.common.error;
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStartSingle = async () => {
    if (!analysis) return;
    setStarting(true);
    try {
      const targetFormat =
        mediaTab === 'image'
          ? selectedImageFormat?.container || 'jpg'
          : mediaTab === 'video'
            ? selectedVideoFormat?.container || 'mp4'
            : audioFormat;
      await api.post('/downloads', {
        url: analysis.url,
        provider: analysis.provider,
        media_type: mediaTab,
        target_format: targetFormat,
        quality_label:
          mediaTab === 'image'
            ? selectedImageFormat?.quality_label
            : mediaTab === 'video'
              ? selectedVideoFormat?.quality_label
              : `${audioBitrate} kbps`,
        format_id:
          mediaTab === 'image'
            ? selectedImageFormat?.format_id || 'direct_original_image'
            : mediaTab === 'video'
              ? selectedVideoFormat?.format_id
              : `audio_${audioFormat}_${audioBitrate}`,
        audio_bitrate_kbps: mediaTab === 'audio' ? audioBitrate : undefined,
        subtitle_lang: subtitleLang || undefined,
        subtitle_format: subtitleLang ? subtitleFormat : undefined,
        embed_subtitles: subtitleLang && mediaTab === 'video' ? embedSubtitles : false,
        burn_subtitles: subtitleLang && mediaTab === 'video' ? burnSubtitles : false,
        video_resolution: mediaTab === 'video' && videoResolution ? Number(videoResolution) : undefined,
        compression_crf: mediaTab === 'video' && compressionCrf ? Number(compressionCrf) : undefined,
        trim_start: trimStart.trim() || undefined,
        trim_end: trimEnd.trim() || undefined,
        scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        title: analysis.title,
        thumbnail_url: analysis.thumbnail_url,
        duration_seconds: analysis.duration_seconds,
        author: analysis.author,
      });
      pushToast(scheduledAt ? 'Download scheduled.' : 'Download queued in Download Manager.', 'success');
      navigate('/queue');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    } finally {
      setStarting(false);
    }
  };

  const handleQueuePlaylist = async () => {
    if (!analysis) return;
    const chosen = analysis.playlist_items.filter((i) => i.url && selectedPlaylistUrls[i.url]);
    if (chosen.length === 0) {
      pushToast('Select at least one playlist item.', 'error');
      return;
    }
    setStarting(true);
    try {
      await api.post('/playlists/batch', {
        title: analysis.title,
        provider: analysis.provider,
        source_url: analysis.url,
        media_type: mediaTab,
        target_format: mediaTab === 'video' ? selectedVideoFormat?.container || 'mp4' : audioFormat,
        quality_label: mediaTab === 'video' ? selectedVideoFormat?.quality_label : `${audioBitrate} kbps`,
        audio_bitrate_kbps: mediaTab === 'audio' ? audioBitrate : undefined,
        items: chosen,
      });
      pushToast(`Queued ${chosen.length} playlist items.`, 'success');
      navigate('/playlists');
    } catch (err: any) {
      pushToast(err.response?.data?.message || t.common.error, 'error');
    } finally {
      setStarting(false);
    }
  };

  const toggleAllPlaylist = (checked: boolean) => {
    if (!analysis) return;
    const next: Record<string, boolean> = {};
    analysis.playlist_items.forEach((item) => {
      if (item.url) next[item.url] = checked;
    });
    setSelectedPlaylistUrls(next);
  };

  return (
    <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <div className="flex items-center justify-between gap-3">
        <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{t.downloader.title}</h2>
        <button
          type="button"
          onClick={() => setShowCompliance((s) => !s)}
          title={t.downloader.complianceBanner}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-900/10 bg-white/45 text-zinc-600 backdrop-blur-xl transition hover:text-zinc-950 dark:border-white/15 dark:bg-white/5 dark:text-zinc-300"
        >
          <ShieldAlert className="h-4 w-4" />
        </button>
      </div>

      {showCompliance && (
        <div className="glass-subcard flex items-start gap-2.5 p-3.5 text-xs text-zinc-600 dark:text-zinc-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{t.downloader.complianceBanner}</p>
        </div>
      )}

      <form onSubmit={handleAnalyze} className="glass-card space-y-3 p-4 sm:p-5">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute start-3.5 top-3.5 h-4 w-4 text-slate-400" />
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={t.downloader.urlPlaceholder}
              className="glass-input w-full py-3 ps-10"
            />
          </div>
          <button type="submit" disabled={analyzing} className="btn-primary px-6 py-3">
            <Sparkles className="h-4 w-4" />
            <span>{analyzing ? t.downloader.analyzing : t.downloader.analyze}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowStudioOptions((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-900/10 bg-white/45 px-3 py-1 text-[11px] font-semibold text-zinc-700 transition hover:bg-white/75 dark:border-white/15 dark:bg-white/5 dark:text-zinc-200"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{t.downloader.trimStudio} · {t.downloader.subtitles} · {t.downloader.presets}</span>
            {showStudioOptions ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>

          {presetsList && presetsList.length > 0 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {presetsList.slice(0, 3).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="shrink-0 rounded-full border border-zinc-900/10 bg-white/45 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 transition hover:bg-white/75 dark:border-white/15 dark:bg-white/10 dark:text-zinc-200"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </form>

      {showStudioOptions && (
        <div className="space-y-4">
          {presetsList && (
            <div className="glass-card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t.downloader.presets}
                </span>
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder={t.downloader.savePreset}
                    className="glass-input min-w-0 flex-1 py-1.5 text-xs sm:w-44 sm:flex-none"
                  />
                  <button
                    type="button"
                    disabled={!newPresetName.trim() || savePresetMutation.isPending}
                    onClick={() => savePresetMutation.mutate()}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span>{t.downloader.savePreset}</span>
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {presetsList.map((preset) => (
                  <div
                    key={preset.id}
                    className="inline-flex items-center gap-1 rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-xs dark:border-white/15 dark:bg-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="font-semibold text-zinc-950 hover:underline dark:text-white"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePresetMutation.mutate(preset.id)}
                      className="ms-1 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="glass-card grid min-w-0 grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-3">
        <div className="min-w-0 space-y-2 rounded-xl border border-slate-200/70 p-3.5 dark:border-white/10">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <Scissors className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-200" />
            {t.downloader.trimStudio}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={trimStart}
              onChange={(e) => setTrimStart(e.target.value)}
              placeholder={t.downloader.trimStart}
              className="glass-input w-1/2 py-1.5 text-xs"
            />
            <input
              type="text"
              value={trimEnd}
              onChange={(e) => setTrimEnd(e.target.value)}
              placeholder={t.downloader.trimEnd}
              className="glass-input w-1/2 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="min-w-0 space-y-2 rounded-xl border border-slate-200/70 p-3.5 dark:border-white/10">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <Subtitles className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-200" />
            {t.downloader.subtitles}
          </label>
          <div className="flex min-w-0 gap-2">
            <ModernSelect
              compact
              label={t.downloader.subtitles}
              value={subtitleLang}
              onChange={setSubtitleLang}
              className="min-w-0 flex-1"
              options={[
                { value: '', label: t.downloader.noSubtitles },
                ...(analysis?.available_subtitles && analysis.available_subtitles.length > 0
                  ? analysis.available_subtitles
                  : [
                      { lang: 'ar', label: 'Arabic', is_auto: false },
                      { lang: 'en', label: 'English', is_auto: false },
                      { lang: 'fr', label: 'Français', is_auto: false },
                      { lang: 'es', label: 'Español', is_auto: false },
                    ]
                ).map((sub) => ({
                  value: sub.lang,
                  label: `${sub.label} (${sub.lang})`,
                })),
              ]}
            />
            <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-0.5 dark:border-white/15 dark:bg-white/5">
              {(['srt', 'vtt'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={!subtitleLang}
                  onClick={() => setSubtitleFormat(fmt)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold uppercase transition disabled:opacity-40 ${
                    subtitleFormat === fmt
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  .{fmt}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={embedSubtitles}
                disabled={mediaTab !== 'video'}
                onChange={(e) => setEmbedSubtitles(e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900 dark:text-white"
              />
              {t.downloader.embedSubtitles}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={burnSubtitles}
                disabled={mediaTab !== 'video'}
                onChange={(e) => setBurnSubtitles(e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900 dark:text-white"
              />
              {t.downloader.burnSubtitles}
            </label>
          </div>
        </div>

        <div className="min-w-0 space-y-2 rounded-xl border border-slate-200/70 p-3.5 dark:border-white/10">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <CalendarClock className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-200" />
            {t.downloader.scheduleFor}
          </label>
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="glass-input w-full py-1.5 text-xs"
          />
        </div>

        <div className="min-w-0 space-y-2 rounded-xl border border-slate-200/70 p-3.5 dark:border-white/10 md:col-span-3">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-200" />
            {t.downloader.compressionTitle}
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <ModernSelect
              compact
              label={t.downloader.compressionTitle}
              value={videoResolution}
              onChange={setVideoResolution}
              options={[
                { value: '', label: t.downloader.originalQuality },
                { value: '1080', label: '1080p Full HD' },
                { value: '720', label: '720p HD' },
                { value: '480', label: '480p SD' },
                { value: '360', label: '360p Compact' },
              ]}
            />
            <ModernSelect
              compact
              label={t.library.compressLevel}
              value={compressionCrf}
              onChange={setCompressionCrf}
              options={[
                { value: '', label: t.downloader.originalQuality },
                { value: '23', label: `${t.downloader.compressBalanced} (CRF 23)` },
                { value: '28', label: `${t.downloader.compressCompact} (CRF 28)` },
                { value: '32', label: `${t.downloader.compressSmall} (CRF 32)` },
              ]}
            />
          </div>
        </div>
      </div>
        </div>
      )}

      {duplicateMatches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-400/50 bg-zinc-100 p-4 text-xs dark:border-white/20 dark:bg-white/10">
          <div className="flex items-center gap-2">
            <CopyCheck className="h-4 w-4 shrink-0" />
            <span>
              {t.downloader.duplicateWarning} <strong>{duplicateMatches[0].title}</strong>
            </span>
          </div>
          <button type="button" onClick={() => navigate('/library')} className="btn-secondary px-3 py-1.5 text-xs">
            {t.downloader.openLibrary}
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-500 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <p>{errorMsg}</p>
        </div>
      )}

      {analysis && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          {/* Metadata Preview Card */}
          <div className="glass-card flex flex-col gap-5 p-6 md:flex-row">
            {analysis.thumbnail_url ? (
              <img
                src={analysis.thumbnail_url}
                alt={analysis.title}
                className="h-40 w-full rounded-xl object-cover md:w-64"
              />
            ) : (
              <div className="flex h-40 w-full items-center justify-center rounded-xl bg-zinc-100 dark:bg-white/5 md:w-64">
                <Film className="h-12 w-12 text-zinc-700 dark:text-zinc-200" />
              </div>
            )}

            <div className="flex flex-1 flex-col justify-between gap-4">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-zinc-950 px-2.5 py-1 text-xs font-semibold uppercase text-white dark:bg-white dark:text-zinc-950">
                    {analysis.capabilities.display_name}
                  </span>
                  {analysis.is_playlist && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-900 dark:border-white/15 dark:bg-white/10 dark:text-white">
                      <ListVideo className="h-3.5 w-3.5" />
                      {t.downloader.playlistDetected} ({analysis.playlist_items.length})
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold">{analysis.title}</h3>
                <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                  {analysis.author && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5" />
                      {analysis.author}
                    </span>
                  )}
                  {analysis.duration_seconds !== null && analysis.duration_seconds !== undefined && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      {formatDuration(analysis.duration_seconds)}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{analysis.compliance_notice}</p>
            </div>
          </div>

          {/* Mode Tabs & Options */}
          <div className="glass-card space-y-6 p-6">
            <div className="flex flex-wrap gap-2">
              {imageFormats.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMediaTab('image')}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    mediaTab === 'image'
                      ? 'bg-zinc-950 text-white shadow dark:bg-white dark:text-zinc-950'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-300'
                  }`}
                >
                  <ImageIcon className="h-4 w-4" />
                  {t.downloader.imageTab}
                </button>
              )}
              {videoFormats.length > 0 || analysis.is_playlist || imageFormats.length === 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setMediaTab('video')}
                    disabled={videoFormats.length === 0 && !analysis.is_playlist}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      mediaTab === 'video'
                        ? 'bg-zinc-950 text-white shadow dark:bg-white dark:text-zinc-950'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-300'
                    }`}
                  >
                    <Film className="h-4 w-4" />
                    {t.downloader.videoTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaTab('audio')}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      mediaTab === 'audio'
                        ? 'bg-zinc-950 text-white shadow dark:bg-white dark:text-zinc-950'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-300'
                    }`}
                  >
                    <Music className="h-4 w-4" />
                    {t.downloader.audioTab}
                  </button>
                </>
              ) : null}
            </div>

            {mediaTab === 'image' ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {imageFormats.map((fmt) => {
                  const active = selectedImageFormat?.format_id === fmt.format_id;
                  return (
                    <button
                      key={fmt.format_id}
                      type="button"
                      onClick={() => setSelectedImageFormat(fmt)}
                      className={`glass-subcard flex flex-col items-start p-4 text-start transition ${
                        active
                          ? 'border-zinc-950 bg-zinc-950/10 ring-2 ring-zinc-950/20 dark:border-white dark:bg-white/15 dark:ring-white/25'
                          : 'hover:border-zinc-400 dark:hover:border-white/30'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="font-semibold">{fmt.quality_label}</span>
                        <span className="rounded-md border border-zinc-900/10 bg-white/60 px-2 py-0.5 text-[11px] font-bold uppercase backdrop-blur dark:border-white/10 dark:bg-white/10">
                          {fmt.container}
                        </span>
                      </div>
                      {fmt.filesize_bytes ? (
                        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {formatBytes(fmt.filesize_bytes)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : mediaTab === 'video' ? (
              videoFormats.length === 0 && !analysis.is_playlist ? (
                <p className="text-sm text-slate-500">{t.downloader.noFormats}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {videoFormats.map((fmt) => {
                    const active = selectedVideoFormat?.format_id === fmt.format_id;
                    return (
                      <button
                        key={fmt.format_id}
                        type="button"
                        onClick={() => setSelectedVideoFormat(fmt)}
                        className={`glass-subcard flex flex-col items-start p-4 text-start transition ${
                          active
                            ? 'border-zinc-950 bg-zinc-950/10 ring-2 ring-zinc-950/20 dark:border-white dark:bg-white/15 dark:ring-white/25'
                            : 'hover:border-zinc-400 dark:hover:border-white/30'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="font-semibold">{fmt.quality_label}</span>
                          <span className="rounded-md border border-zinc-900/10 bg-white/60 px-2 py-0.5 text-[11px] font-bold uppercase backdrop-blur dark:border-white/10 dark:bg-white/10">
                            {fmt.container}
                          </span>
                        </div>
                        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {fmt.resolution || 'Adaptive'} {fmt.filesize_bytes ? `· ${formatBytes(fmt.filesize_bytes)}` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="space-y-5">
                {analysis.source_is_lossy && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>{t.downloader.lossyNotice}</p>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs font-semibold uppercase text-slate-500">
                      {t.downloader.format}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {AUDIO_FORMATS.map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setAudioFormat(fmt)}
                          className={`rounded-xl border px-4 py-2 text-xs font-bold uppercase transition ${
                            audioFormat === fmt
                              ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-white/10'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {audioFormat !== 'wav' && audioFormat !== 'flac' && (
                    <div>
                      <label className="mb-2 block text-xs font-semibold uppercase text-slate-500">
                        {t.downloader.bitrate}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {AUDIO_BITRATES.map((br) => (
                          <button
                            key={br}
                            type="button"
                            onClick={() => setAudioBitrate(br)}
                            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                              audioBitrate === br
                                ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-white/10'
                            }`}
                          >
                            {br} kbps
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Playlist Selection Table if Playlist */}
            {analysis.is_playlist && analysis.playlist_items.length > 0 && (
              <div className="border-t border-slate-200/80 pt-5 dark:border-white/10">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">
                    {t.downloader.playlistDetected} ({analysis.playlist_items.length})
                  </span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => toggleAllPlaylist(true)} className="btn-secondary px-3 py-1.5 text-xs">
                      {t.downloader.selectAll}
                    </button>
                    <button type="button" onClick={() => toggleAllPlaylist(false)} className="btn-secondary px-3 py-1.5 text-xs">
                      {t.downloader.deselectAll}
                    </button>
                  </div>
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto pe-1">
                  {analysis.playlist_items.map((item) => {
                    const checked = Boolean(item.url && selectedPlaylistUrls[item.url]);
                    return (
                      <button
                        key={`${item.position}-${item.url}`}
                        type="button"
                        onClick={() => {
                          if (!item.url) return;
                          setSelectedPlaylistUrls((prev) => ({ ...prev, [item.url]: !prev[item.url] }));
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-2.5 text-start text-xs hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {checked ? (
                            <CheckSquare className="h-4 w-4 shrink-0 text-zinc-950 dark:text-white" />
                          ) : (
                            <Square className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                          <span className="w-6 text-slate-400">#{item.position}</span>
                          <span className="truncate font-medium">{item.title}</span>
                        </div>
                        <span className="shrink-0 text-slate-400">{formatDuration(item.duration_seconds)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              {analysis.is_playlist ? (
                <button type="button" disabled={starting} onClick={handleQueuePlaylist} className="btn-primary px-6 py-3">
                  <Download className="h-4 w-4" />
                  <span>{starting ? t.downloader.starting : t.downloader.queueSelected}</span>
                </button>
              ) : (
                <button type="button" disabled={starting} onClick={() => void handleStartSingle()} className="btn-primary px-6 py-3">
                  <Download className="h-4 w-4" />
                  <span>{starting ? t.downloader.starting : t.downloader.startDownload}</span>
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
