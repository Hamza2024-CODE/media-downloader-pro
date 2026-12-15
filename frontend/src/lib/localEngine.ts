import { Capacitor, registerPlugin } from '@capacitor/core';
import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import { sha256Hex } from './subtitles';
import type { AnalyzeResponse, DownloadJob, LibraryFile, User, UserPreset, UserSettings } from '../types/api';

interface LocalMediaPluginInterface {
  analyzeUrl(opts: { url: string }): Promise<AnalyzeResponse>;
  startDownload(opts: {
    job_uuid: string;
    url: string;
    provider?: string;
    media_type: string;
    target_format: string;
    format_id?: string;
    audio_bitrate_kbps?: number;
    title: string;
    subtitle_lang?: string;
    burn_subtitles?: boolean;
    video_resolution?: number;
    compression_crf?: number;
    trim_start?: string;
    trim_end?: string;
  }): Promise<{ job_uuid: string; status: string }>;
  convertLocalFile(opts: {
    job_uuid: string;
    source_filename: string;
    media_type: string;
    target_format: string;
    title: string;
    target_height?: number;
    compression_crf?: number;
    trim_start?: string;
    trim_end?: string;
  }): Promise<{ job_uuid: string; status: string }>;
  consumeSharedUrl(): Promise<{ url: string | null }>;
  isWifiConnected(): Promise<{ wifi: boolean; connected: boolean; network_type: string }>;
  updateLocalTags(opts: {
    stored_filename: string;
    title: string;
    author?: string;
    album?: string;
  }): Promise<{ file_size_bytes: number }>;
  saveToPhoneGallery(opts: {
    stored_filename: string;
    display_filename?: string;
    media_type: string;
  }): Promise<{ saved: boolean }>;
  startQrShareServer(opts: {
    stored_filename: string;
    display_filename?: string;
    mime_type: string;
  }): Promise<{ url: string; ip: string; port: number }>;
  stopQrShareServer(): Promise<void>;
  setSystemBarsTheme(opts: { dark: boolean }): Promise<void>;
  pauseDownload(opts: { job_uuid: string }): Promise<void>;
  cancelDownload(opts: { job_uuid: string }): Promise<void>;
  getFileUri(opts: { stored_filename: string }): Promise<{ path: string; uri: string }>;
  probeLocalFile(opts: { stored_filename: string }): Promise<{
    format: { format_long_name?: string; duration?: string; bit_rate?: string };
    streams: Array<Record<string, unknown>>;
  }>;
  shareLocalFile(opts: { stored_filename: string; display_filename?: string; mime_type: string }): Promise<void>;
  deleteLocalFile(opts: { stored_filename?: string; thumbnail_filename?: string }): Promise<void>;
  updateEngine(): Promise<{ status: string; version?: string | null }>;
  hasPhoneMediaPermission(): Promise<{ granted: boolean }>;
  scanPhoneMedia(): Promise<{
    items: Array<{
      id: number;
      title: string;
      display_filename: string;
      author: string;
      mime_type: string;
      container: string;
      media_type: 'audio' | 'video';
      file_size_bytes: number;
      duration_seconds?: number | null;
      content_uri: string;
      file_path?: string | null;
    }>;
  }>;
  bgPlay(opts: { uri: string; title: string; artist?: string; start_ms?: number; speed?: number }): Promise<void>;
  bgPause(): Promise<void>;
  bgResume(): Promise<void>;
  bgSeek(opts: { position_ms: number }): Promise<void>;
  bgSetSpeed(opts: { speed: number }): Promise<void>;
  bgSetEqualizer(opts: { enabled: boolean; bands: number[] }): Promise<void>;
  setKeepScreenOn(opts: { enabled: boolean }): Promise<void>;
  getAodCapabilities(): Promise<{
    nativeAodSupported: boolean;
    nativeAodEnabled: boolean | null;
    hasMediaSession: boolean;
    inAppFallbackReady: boolean;
  }>;
  setNativeAodWindow(opts: { active: boolean; amoledDim: boolean; allowOnLockScreen: boolean }): Promise<void>;
  bgStop(): Promise<void>;
  addListener(
    eventName: 'bgPlayback',
    cb: (data: {
      isPlaying: boolean;
      currentTime: number;
      duration: number;
      ended?: boolean;
      action?: 'next' | 'prev' | 'stop' | 'error';
    }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'sharedUrlReceived',
    cb: (data: { url: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'downloadProgress',
    cb: (data: {
      job_uuid: string;
      status: DownloadJob['status'];
      progress: number;
      downloaded_bytes: number;
      total_bytes?: number | null;
      speed_bps: number;
      eta_seconds?: number | null;
      stage_message?: string | null;
      error_message?: string | null;
      result?: {
        stored_filename: string;
        display_filename: string;
        mime_type: string;
        file_size_bytes: number;
        duration_seconds?: number | null;
        thumbnail_filename?: string | null;
        subtitle_filename?: string | null;
        subtitle_lang?: string | null;
        scan_status?: string;
        title: string;
      };
    }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export const LocalMedia = registerPlugin<LocalMediaPluginInterface>('LocalMedia');

export async function updateLocalYtDlp(): Promise<{ status: string; version?: string | null }> {
  return LocalMedia.updateEngine();
}

const STORE_KEY = 'mdp_local_store_v1';

interface LocalStoredJob extends DownloadJob {
  trim_start?: string;
  trim_end?: string;
  format_id?: string;
  audio_bitrate_kbps?: number;
  subtitle_lang?: string;
  burn_subtitles?: boolean;
  video_resolution?: number;
  compression_crf?: number;
}

interface LocalStore {
  user: { name: string; email: string; settings: UserSettings };
  vaultPinHash?: string | null;
  nextId: number;
  jobs: LocalStoredJob[];
  files: Array<
    LibraryFile & {
      stored_filename: string;
      thumbnail_filename?: string | null;
      subtitle_filename?: string | null;
    }
  >;
  presets: UserPreset[];
  history: Array<{
    id: number;
    provider: string;
    media_type: string;
    target_format: string;
    status: string;
    file_size_bytes: number;
    created_at: string;
  }>;
}

function defaultStore(): LocalStore {
  return {
    user: {
      name: 'Local Phone Studio',
      email: 'device@mediadownloader.local',
      settings: {
        language: 'ar',
        theme: 'dark',
        default_video_format: 'mp4',
        default_audio_format: 'm4a',
        default_audio_bitrate: 192,
      },
    },
    nextId: 10,
    jobs: [],
    files: [],
    presets: [
      { id: 1, name: 'Source Video MP4', media_type: 'video', target_format: 'mp4', quality_label: 'Source (MP4)' },
      { id: 2, name: 'On-Device Audio M4A', media_type: 'audio', target_format: 'm4a', audio_bitrate_kbps: 192 },
    ],
    history: [],
  };
}

function loadStore(): LocalStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      const init = defaultStore();
      localStorage.setItem(STORE_KEY, JSON.stringify(init));
      return init;
    }
    return JSON.parse(raw) as LocalStore;
  } catch {
    return defaultStore();
  }
}

function saveStore(store: LocalStore): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

let listenerRegistered = false;
export function ensureLocalListener(): void {
  if (listenerRegistered || !Capacitor.isNativePlatform()) return;
  listenerRegistered = true;
  void LocalMedia.addListener('downloadProgress', (ev) => {
    const store = loadStore();
    const job = store.jobs.find((j) => j.uuid === ev.job_uuid);
    if (!job) return;

    job.status = ev.status;
    job.progress = ev.progress;
    job.downloaded_bytes = ev.downloaded_bytes ?? job.downloaded_bytes;
    job.total_bytes = ev.total_bytes ?? job.total_bytes;
    job.speed_bps = ev.speed_bps ?? 0;
    job.eta_seconds = ev.eta_seconds ?? null;
    job.stage_message = ev.stage_message ?? job.stage_message;
    job.error_message = ev.error_message ?? job.error_message;
    job.updated_at = new Date().toISOString();

    if (ev.status === 'completed' && ev.result) {
      const fileId = store.nextId++;
      const newFile = {
        id: fileId,
        uuid: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${fileId}`,
        download_job_id: job.id,
        title: ev.result.title || job.title || 'Downloaded Media',
        display_filename: ev.result.display_filename,
        stored_filename: ev.result.stored_filename,
        thumbnail_filename: ev.result.thumbnail_filename || null,
        media_type: job.media_type,
        container: ev.result.display_filename.split('.').pop() || job.target_format,
        mime_type: ev.result.mime_type,
        file_size_bytes: ev.result.file_size_bytes,
        duration_seconds: ev.result.duration_seconds ?? null,
        provider: job.provider,
        author: 'On-Device',
        album: null,
        category: job.media_type === 'image' ? 'Images' : job.media_type === 'audio' ? 'Music' : 'General',
        quality_label: job.quality_label,
        scan_status: ev.result.scan_status || 'on_device_clean',
        subtitle_filename: ev.result.subtitle_filename || null,
        subtitle_lang: ev.result.subtitle_lang || null,
        is_locked: false,
        url_hash: job.source_url,
        has_thumbnail: Boolean(ev.result.thumbnail_filename),
        has_subtitle: Boolean(ev.result.subtitle_filename),
        created_at: new Date().toISOString(),
      };
      store.files.unshift(newFile);
      store.history.unshift({
        id: store.nextId++,
        provider: job.provider,
        media_type: job.media_type,
        target_format: newFile.container,
        status: 'completed',
        file_size_bytes: newFile.file_size_bytes,
        created_at: new Date().toISOString(),
      });
    } else if (ev.status === 'failed') {
      store.history.unshift({
        id: store.nextId++,
        provider: job.provider,
        media_type: job.media_type,
        target_format: job.target_format,
        status: 'failed',
        file_size_bytes: 0,
        created_at: new Date().toISOString(),
      });
    }

    saveStore(store);
  });
}

function serializeLocalUser(store: LocalStore): User {
  return {
    id: 1,
    name: store.user.name,
    email: store.user.email,
    roles: ['user'],
    permissions: ['downloads.create', 'downloads.manage', 'library.manage'],
    settings: {
      ...store.user.settings,
      has_vault_pin: Boolean(store.vaultPinHash),
    },
  };
}

function makeUuid(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function ok<T>(config: InternalAxiosRequestConfig, data: T, status = 200): AxiosResponse<T> {
  return { data, status, statusText: 'OK', headers: {}, config };
}

function fail(config: InternalAxiosRequestConfig, status: number, message: string): never {
  const err = new Error(message) as Error & { response?: { status: number; data: { message: string } } };
  err.response = { status, data: { message } };
  throw err;
}

export async function handleLocalApiRequest(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  ensureLocalListener();
  const method = (config.method || 'get').toLowerCase();
  const rawUrl = (config.url || '').replace(/^\/api\/v1/, '');
  const path = rawUrl.split('?')[0];
  const body = typeof config.data === 'string' ? JSON.parse(config.data || '{}') : config.data || {};
  const store = loadStore();

  // Auth & Profile
  if (method === 'get' && path === '/auth/me') {
    return ok(config, { user: serializeLocalUser(store) });
  }
  if (method === 'put' && path === '/auth/profile') {
    store.user.name = body.name || store.user.name;
    store.user.email = body.email || store.user.email;
    saveStore(store);
    return ok(config, { user: serializeLocalUser(store) });
  }
  if (method === 'put' && path === '/auth/password') {
    return ok(config, { message: 'Local device mode does not use a server password.' });
  }
  if (method === 'post' && path === '/auth/logout') {
    return ok(config, { message: 'Switched out.' });
  }
  if (method === 'put' && path === '/settings') {
    store.user.settings = { ...store.user.settings, ...body };
    saveStore(store);
    return ok(config, { settings: { ...store.user.settings, has_vault_pin: Boolean(store.vaultPinHash) } });
  }
  if (method === 'post' && path === '/vault/pin') {
    const pin = String(body.pin || '').trim();
    if (!/^\d{4,8}$/.test(pin)) {
      fail(config, 422, 'Vault PIN must be 4 to 8 digits.');
    }
    if (store.vaultPinHash) {
      const curr = await sha256Hex(String(body.current_pin || ''));
      if (curr !== store.vaultPinHash) fail(config, 403, 'Current Vault PIN is incorrect.');
    }
    store.vaultPinHash = await sha256Hex(pin);
    saveStore(store);
    return ok(config, { has_vault_pin: true });
  }
  if (method === 'post' && path === '/vault/verify') {
    if (!store.vaultPinHash) return ok(config, { valid: true, has_vault_pin: false });
    const candidate = await sha256Hex(String(body.pin || ''));
    if (candidate !== store.vaultPinHash) fail(config, 403, 'Incorrect Vault PIN.');
    return ok(config, { valid: true, has_vault_pin: true });
  }
  if (method === 'delete' && path === '/vault/pin') {
    if (store.vaultPinHash) {
      const curr = await sha256Hex(String(body.current_pin || ''));
      if (curr !== store.vaultPinHash) fail(config, 403, 'Current Vault PIN is incorrect.');
      store.vaultPinHash = null;
      saveStore(store);
    }
    return ok(config, { has_vault_pin: false });
  }

  // Dashboard & History
  if (method === 'get' && path === '/dashboard/statistics') {
    const totalBytes = store.files.reduce((acc, f) => acc + (f.file_size_bytes || 0), 0);
    return ok(config, {
      total_downloads: store.jobs.length,
      active_downloads: store.jobs.filter((j) =>
        ['queued', 'analyzing', 'downloading', 'converting', 'scanning'].includes(j.status),
      ).length,
      completed_downloads: store.jobs.filter((j) => j.status === 'completed').length,
      failed_downloads: store.jobs.filter((j) => j.status === 'failed').length,
      total_storage_bytes: totalBytes,
      storage_quota_bytes: 0,
      max_speed_kbps: 0,
      provider_breakdown: Object.entries(
        store.jobs.reduce<Record<string, number>>((acc, j) => {
          const p = j.provider || 'phone_local';
          acc[p] = (acc[p] || 0) + 1;
          return acc;
        }, {}),
      ).map(([provider, count]) => ({ provider, count })),
      recent_media: store.files.slice(0, 6),
    });
  }
  if (method === 'get' && path === '/history') {
    return ok(config, { data: store.history });
  }

  // Providers & Analyze
  if (method === 'get' && path === '/media/providers') {
    return ok(config, {
      data: [
        {
          name: 'youtube',
          display_name: 'YouTube (On-Device yt-dlp + FFmpeg)',
          is_enabled: true,
          supports_playlists: false,
          supports_pause_resume: false,
          max_file_size_mb: 4096,
        },
        {
          name: 'tiktok',
          display_name: 'TikTok / Social (On-Device yt-dlp)',
          is_enabled: true,
          supports_playlists: false,
          supports_pause_resume: false,
          max_file_size_mb: 2048,
        },
        {
          name: 'phone_local',
          display_name: 'Direct HTTP/HTTPS Media (Range Pause/Resume)',
          is_enabled: true,
          supports_playlists: false,
          supports_pause_resume: true,
          max_file_size_mb: 4096,
        },
      ],
    });
  }
  if (method === 'get' && path === '/media/check-duplicate') {
    const params = (config.params || {}) as { url?: string };
    const norm = String(params.url || '').trim().replace(/\/+$/, '').toLowerCase();
    const matches = norm
      ? store.files.filter((f) => String(f.url_hash || '').trim().replace(/\/+$/, '').toLowerCase() === norm)
      : [];
    return ok(config, { duplicate: matches.length > 0, matches });
  }
  if (method === 'post' && path === '/media/analyze') {
    if (!Capacitor.isNativePlatform()) {
      fail(
        config,
        422,
        'On-device native analysis requires the Android APK. On desktop browser, switch to Remote Server Mode in Settings.',
      );
    }
    try {
      const analysis = await LocalMedia.analyzeUrl({ url: String(body.url || '') });
      return ok(config, analysis);
    } catch (e: unknown) {
      fail(config, 422, e instanceof Error ? e.message : 'Unable to analyze URL on phone.');
    }
  }

  // Downloads
  if (method === 'get' && path === '/downloads') {
    return ok(config, { data: store.jobs });
  }
  if (method === 'get' && path === '/downloads/stream-token') {
    return ok(config, { token: null, stream_url: null });
  }
  if (method === 'post' && path === '/downloads') {
    if (!Capacitor.isNativePlatform()) {
      fail(config, 422, 'Native downloading requires the Android APK.');
    }
    const id = store.nextId++;
    const uuid = makeUuid();
    const job: LocalStoredJob = {
      id,
      uuid,
      source_url: body.url,
      provider: body.provider || 'ytdlp_phone',
      media_type: body.media_type || 'video',
      target_format: body.target_format || 'mp4',
      quality_label: body.quality_label || 'Auto Best',
      format_id: body.format_id,
      audio_bitrate_kbps: body.audio_bitrate_kbps,
      status: 'downloading',
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: null,
      speed_bps: 0,
      eta_seconds: null,
      stage_message: 'Starting on-device engine...',
      error_message: null,
      title: body.title || 'Phone Media',
      trim_start: body.trim_start,
      trim_end: body.trim_end,
      subtitle_lang: body.subtitle_lang,
      burn_subtitles: Boolean(body.burn_subtitles),
      video_resolution: body.video_resolution,
      compression_crf: body.compression_crf,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    store.jobs.unshift(job);
    saveStore(store);
    await LocalMedia.startDownload({
      job_uuid: uuid,
      url: body.url,
      provider: job.provider,
      media_type: job.media_type,
      target_format: job.target_format,
      format_id: job.format_id,
      audio_bitrate_kbps: job.audio_bitrate_kbps,
      title: job.title || 'Phone Media',
      subtitle_lang: body.subtitle_lang,
      burn_subtitles: Boolean(body.burn_subtitles),
      video_resolution: body.video_resolution,
      compression_crf: body.compression_crf,
      trim_start: body.trim_start,
      trim_end: body.trim_end,
    });
    return ok(config, { data: job }, 201);
  }

  const dlActionMatch = path.match(/^\/downloads\/(\d+)\/(pause|resume|cancel|retry)$/);
  if (method === 'post' && dlActionMatch) {
    const id = Number(dlActionMatch[1]);
    const action = dlActionMatch[2];
    const idx = store.jobs.findIndex((j) => j.id === id);
    if (idx === -1) fail(config, 404, 'Job not found.');
    const job = store.jobs[idx] as LocalStoredJob;

    if (action === 'pause') {
      await LocalMedia.pauseDownload({ job_uuid: job.uuid });
      job.status = 'paused';
      saveStore(store);
    } else if (action === 'resume' || action === 'retry') {
      job.status = 'downloading';
      job.error_message = null;
      saveStore(store);
      await LocalMedia.startDownload({
        job_uuid: job.uuid,
        url: job.source_url,
        provider: job.provider,
        media_type: job.media_type,
        target_format: job.target_format,
        format_id: job.format_id,
        audio_bitrate_kbps: job.audio_bitrate_kbps,
        title: job.title || 'Phone Media',
        subtitle_lang: job.subtitle_lang,
        burn_subtitles: job.burn_subtitles,
        video_resolution: job.video_resolution,
        compression_crf: job.compression_crf,
        trim_start: job.trim_start,
        trim_end: job.trim_end,
      });
    } else if (action === 'cancel') {
      if (['queued', 'analyzing', 'downloading', 'converting', 'paused'].includes(job.status)) {
        await LocalMedia.cancelDownload({ job_uuid: job.uuid });
        job.status = 'cancelled';
      } else {
        store.jobs.splice(idx, 1);
      }
      saveStore(store);
    }
    return ok(config, { data: job });
  }

  // Library
  if (method === 'get' && path === '/library') {
    const params = (config.params || {}) as {
      search?: string;
      type?: string;
      sort?: string;
      category?: string;
      vault?: string | boolean | number;
    };
    const wantVault = params.vault === true || params.vault === '1' || params.vault === 1 || params.vault === 'true';
    if (wantVault && store.vaultPinHash) {
      const hdrs = config.headers as Record<string, string> | undefined;
      const pin = hdrs?.['X-Vault-Pin'] || hdrs?.['x-vault-pin'] || '';
      const candidate = await sha256Hex(String(pin));
      if (candidate !== store.vaultPinHash) {
        fail(config, 403, 'Invalid or missing Vault PIN.');
      }
    }
    let files = store.files.filter((f) => Boolean(f.is_locked) === wantVault);
    if (params.category) {
      files = files.filter((f) => f.category === params.category);
    }
    if (params.search) {
      const q = params.search.toLowerCase();
      files = files.filter((f) => f.title.toLowerCase().includes(q) || f.display_filename.toLowerCase().includes(q));
    }
    if (params.type && (params.type === 'video' || params.type === 'audio' || params.type === 'image')) {
      files = files.filter((f) => f.media_type === params.type);
    }
    if (params.sort === 'size') files.sort((a, b) => b.file_size_bytes - a.file_size_bytes);
    else if (params.sort === 'title') files.sort((a, b) => a.title.localeCompare(b.title));
    else if (params.sort === 'type') files.sort((a, b) => a.media_type.localeCompare(b.media_type));
    return ok(config, { data: files });
  }

  const libSubMatch = path.match(/^\/library\/(\d+)\/subtitle$/);
  if (method === 'get' && libSubMatch) {
    const id = Number(libSubMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file?.subtitle_filename) fail(config, 404, 'Subtitle not found.');
    if (Capacitor.isNativePlatform()) {
      const res = await LocalMedia.getFileUri({ stored_filename: file.subtitle_filename });
      const fetched = await fetch(Capacitor.convertFileSrc(res.path));
      const blob = await fetched.blob();
      return ok(config, blob);
    }
    fail(config, 404, 'Subtitle unavailable.');
  }

  const libTagsMatch = path.match(/^\/library\/(\d+)\/tags$/);
  if (method === 'put' && libTagsMatch) {
    const id = Number(libTagsMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file) fail(config, 404, 'File not found.');
    const nextTitle = String(body.title || file.title).trim();
    if (!nextTitle) fail(config, 422, 'Title is required.');
    file.title = nextTitle;
    file.author = body.author ?? file.author;
    file.album = body.album ?? file.album;
    file.category = body.category ?? file.category;
    file.display_filename = `${nextTitle.replace(/[^A-Za-z0-9._ -]+/g, '_')}.${file.container}`;
    if (Capacitor.isNativePlatform()) {
      const tagRes = await LocalMedia.updateLocalTags({
        stored_filename: file.stored_filename,
        title: nextTitle,
        author: body.author || '',
        album: body.album || '',
      });
      if (tagRes.file_size_bytes) file.file_size_bytes = tagRes.file_size_bytes;
    }
    saveStore(store);
    return ok(config, { data: file });
  }

  const libLockMatch = path.match(/^\/library\/(\d+)\/lock$/);
  if (method === 'post' && libLockMatch) {
    const id = Number(libLockMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file) fail(config, 404, 'File not found.');
    if (file.is_locked && store.vaultPinHash) {
      const hdrs = config.headers as Record<string, string> | undefined;
      const pin = String(body.pin || hdrs?.['X-Vault-Pin'] || hdrs?.['x-vault-pin'] || '');
      const candidate = await sha256Hex(pin);
      if (candidate !== store.vaultPinHash) fail(config, 403, 'Valid Vault PIN required to unlock.');
    }
    file.is_locked = typeof body.is_locked === 'boolean' ? body.is_locked : !file.is_locked;
    saveStore(store);
    return ok(config, { data: file });
  }

  const libSignedMatch = path.match(/^\/library\/(\d+)\/signed-url$/);
  if (method === 'post' && libSignedMatch) {
    const id = Number(libSignedMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file) fail(config, 404, 'File not found.');
    if (Capacitor.isNativePlatform()) {
      const res = await LocalMedia.getFileUri({ stored_filename: file.stored_filename });
      return ok(config, { download_url: Capacitor.convertFileSrc(res.path), is_local_uri: true });
    }
    fail(config, 404, 'Local URI only available on Android device.');
  }

  const libMetaMatch = path.match(/^\/library\/(\d+)\/metadata$/);
  if (method === 'get' && libMetaMatch) {
    const id = Number(libMetaMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file) fail(config, 404, 'File not found.');
    const probe = await LocalMedia.probeLocalFile({ stored_filename: file.stored_filename });
    return ok(config, { file, ...probe });
  }

  const libConvertMatch = path.match(/^\/library\/(\d+)\/convert$/);
  if (method === 'post' && libConvertMatch) {
    const id = Number(libConvertMatch[1]);
    const file = store.files.find((f) => f.id === id);
    if (!file) fail(config, 404, 'File not found.');
    const jobId = store.nextId++;
    const jobUuid = makeUuid();
    const job: DownloadJob = {
      id: jobId,
      uuid: jobUuid,
      source_url: `device://${file.stored_filename}`,
      provider: 'android_mediamuxer',
      media_type: body.media_type || 'audio',
      target_format: body.target_format || (body.media_type === 'audio' ? 'm4a' : 'mp4'),
      quality_label: body.target_height ? `${body.target_height}p` : file.quality_label,
      status: 'converting',
      progress: 10,
      downloaded_bytes: 0,
      total_bytes: file.file_size_bytes,
      speed_bps: 0,
      eta_seconds: null,
      stage_message: 'Trimming/compressing on phone...',
      title: `${file.title} (On-Device)`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    store.jobs.unshift(job);
    saveStore(store);
    await LocalMedia.convertLocalFile({
      job_uuid: jobUuid,
      source_filename: file.stored_filename,
      media_type: job.media_type,
      target_format: job.target_format,
      title: file.title,
      target_height: body.target_height,
      compression_crf: body.compression_crf,
      trim_start: body.trim_start,
      trim_end: body.trim_end,
    });
    return ok(config, { data: job }, 201);
  }

  const libDelMatch = path.match(/^\/library\/(\d+)$/);
  if (method === 'delete' && libDelMatch) {
    const id = Number(libDelMatch[1]);
    const idx = store.files.findIndex((f) => f.id === id);
    if (idx === -1) fail(config, 404, 'File not found.');
    const [removed] = store.files.splice(idx, 1);
    saveStore(store);
    if (Capacitor.isNativePlatform()) {
      await LocalMedia.deleteLocalFile({
        stored_filename: removed.stored_filename,
        thumbnail_filename: removed.thumbnail_filename || undefined,
      });
    }
    return ok(config, { message: 'Deleted from device.' });
  }

  // Presets & Playlists
  if (method === 'get' && path === '/presets') {
    return ok(config, { data: store.presets });
  }
  if (method === 'post' && path === '/presets') {
    const preset: UserPreset = { id: store.nextId++, ...body };
    store.presets.push(preset);
    saveStore(store);
    return ok(config, { data: preset }, 201);
  }
  const presetDel = path.match(/^\/presets\/(\d+)$/);
  if (method === 'delete' && presetDel) {
    const id = Number(presetDel[1]);
    store.presets = store.presets.filter((p) => p.id !== id);
    saveStore(store);
    return ok(config, { message: 'Preset deleted.' });
  }
  if (method === 'get' && path === '/playlists') {
    return ok(config, { data: [] });
  }

  fail(config, 404, `Endpoint ${path} is only available in Remote Server Mode.`);
}

export async function shareLocalLibraryFile(fileId: number): Promise<void> {
  const store = loadStore();
  const file = store.files.find((f) => f.id === fileId);
  if (!file) throw new Error('File not found on device.');
  await LocalMedia.shareLocalFile({
    stored_filename: file.stored_filename,
    display_filename: file.display_filename,
    mime_type: file.mime_type,
  });
}

export async function getLocalThumbnailSrc(fileId: number): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const store = loadStore();
  const file = store.files.find((f) => f.id === fileId);
  if (!file?.thumbnail_filename) return null;
  try {
    const res = await LocalMedia.getFileUri({ stored_filename: file.thumbnail_filename });
    return Capacitor.convertFileSrc(res.path);
  } catch {
    return null;
  }
}

export async function getLocalNativeFileUri(fileId: number): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const store = loadStore();
  const file = store.files.find((f) => f.id === fileId);
  if (!file?.stored_filename) return null;
  try {
    const res = await LocalMedia.getFileUri({ stored_filename: file.stored_filename });
    return res.uri || `file://${res.path}`;
  } catch {
    return null;
  }
}

export async function saveLocalFileToGallery(fileId: number): Promise<void> {
  const store = loadStore();
  const file = store.files.find((f) => f.id === fileId);
  if (!file) throw new Error('File not found on device.');
  await LocalMedia.saveToPhoneGallery({
    stored_filename: file.stored_filename,
    display_filename: file.display_filename,
    media_type: file.media_type,
  });
}

export async function startLocalQrShare(fileId: number): Promise<{ url: string; ip: string; port: number }> {
  const store = loadStore();
  const file = store.files.find((f) => f.id === fileId);
  if (!file) throw new Error('File not found on device.');
  return LocalMedia.startQrShareServer({
    stored_filename: file.stored_filename,
    display_filename: file.display_filename,
    mime_type: file.mime_type,
  });
}

export async function stopLocalQrShare(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalMedia.stopQrShareServer();
}

export async function setNativeKeepScreenOn(enabled: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalMedia.setKeepScreenOn({ enabled });
  } catch {
    // ignore
  }
}

export async function getDeviceAodCapabilities(): Promise<{
  nativeAodSupported: boolean;
  nativeAodEnabled: boolean | null;
  hasMediaSession: boolean;
  inAppFallbackReady: boolean;
}> {
  if (!Capacitor.isNativePlatform()) {
    return {
      nativeAodSupported: false,
      nativeAodEnabled: null,
      hasMediaSession: typeof navigator !== 'undefined' && 'mediaSession' in navigator,
      inAppFallbackReady: true,
    };
  }
  try {
    return await LocalMedia.getAodCapabilities();
  } catch {
    return {
      nativeAodSupported: true,
      nativeAodEnabled: null,
      hasMediaSession: true,
      inAppFallbackReady: true,
    };
  }
}

export async function setNativeAodWindowMode(opts: {
  active: boolean;
  amoledDim: boolean;
  allowOnLockScreen: boolean;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalMedia.setNativeAodWindow(opts);
  } catch {
    // ignore
  }
}
