export interface User {
  id: number;
  name: string;
  email: string;
  is_guest?: boolean;
  roles: string[];
  permissions: string[];
  settings?: UserSettings;
}

export interface UserSettings {
  language: 'en' | 'fr' | 'ar';
  theme: 'dark' | 'light';
  default_video_format: 'mp4' | 'webm';
  default_audio_format: 'mp3' | 'm4a' | 'wav' | 'flac' | 'opus';
  default_audio_bitrate: number;
  wifi_only_downloads?: boolean;
  has_vault_pin?: boolean;
}

export interface UserPreset {
  id: number;
  name: string;
  media_type: 'video' | 'audio';
  target_format: 'mp4' | 'webm' | 'mp3' | 'm4a' | 'wav' | 'flac' | 'opus';
  quality_label?: string | null;
  audio_bitrate_kbps?: number | null;
  subtitle_lang?: string | null;
}

export interface MediaFormatOption {
  format_id: string;
  kind: 'video' | 'audio' | 'image';
  container: string;
  quality_label: string;
  resolution?: string | null;
  height?: number | null;
  width?: number | null;
  fps?: number | null;
  vcodec?: string | null;
  acodec?: string | null;
  abr_kbps?: number | null;
  filesize_bytes?: number | null;
  needs_merge: boolean;
}

export interface SubtitleOption {
  lang: string;
  label: string;
  is_auto: boolean;
}

export interface PlaylistPreviewItem {
  position: number;
  external_id?: string | null;
  title: string;
  url: string;
  duration_seconds?: number | null;
  thumbnail_url?: string | null;
  author?: string | null;
}

export interface AnalyzeResponse {
  url: string;
  provider: string;
  capabilities: {
    provider: string;
    display_name: string;
    supports_video: boolean;
    supports_audio: boolean;
    supports_images?: boolean;
    supports_playlists: boolean;
    supports_pause_resume: boolean;
    requires_compliance_notice: boolean;
  };
  is_playlist: boolean;
  title: string;
  author?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  description?: string | null;
  source_is_lossy: boolean;
  formats: MediaFormatOption[];
  available_subtitles: SubtitleOption[];
  playlist_items: PlaylistPreviewItem[];
  compliance_notice: string;
}

export interface DownloadJob {
  id: number;
  uuid: string;
  source_url: string;
  provider: string;
  media_type: 'video' | 'audio' | 'image';
  target_format: string;
  quality_label?: string | null;
  status:
    | 'scheduled'
    | 'queued'
    | 'analyzing'
    | 'downloading'
    | 'converting'
    | 'scanning'
    | 'paused'
    | 'completed'
    | 'failed'
    | 'cancelled';
  progress: number;
  downloaded_bytes: number;
  total_bytes?: number | null;
  speed_bps: number;
  eta_seconds?: number | null;
  stage_message?: string | null;
  error_message?: string | null;
  title?: string | null;
  thumbnail_url?: string | null;
  scheduled_at?: string | null;
  created_at: string;
  updated_at: string;
  file?: LibraryFile | null;
}

export interface LibraryFile {
  id: number;
  uuid: string;
  download_job_id: number;
  title: string;
  display_filename: string;
  media_type: 'video' | 'audio' | 'image';
  container: string;
  mime_type: string;
  file_size_bytes: number;
  duration_seconds?: number | null;
  provider: string;
  author?: string | null;
  album?: string | null;
  quality_label?: string | null;
  category?: string | null;
  scan_status?: string;
  is_locked?: boolean;
  url_hash?: string | null;
  subtitle_lang?: string | null;
  has_thumbnail: boolean;
  has_subtitle?: boolean;
  created_at: string;
}

export interface DashboardStats {
  total_downloads: number;
  active_downloads: number;
  completed_downloads: number;
  failed_downloads: number;
  total_storage_bytes: number;
  storage_quota_bytes?: number;
  max_speed_kbps?: number;
  provider_breakdown: Array<{ provider: string; count: number }>;
  recent_media: LibraryFile[];
}

export interface PlaylistRecord {
  id: number;
  uuid: string;
  title: string;
  provider: string;
  source_url: string;
  total_items: number;
  completed_items: number;
  failed_items: number;
  status: string;
  created_at: string;
  items?: Array<{
    id: number;
    position: number;
    title: string;
    source_url: string;
    status: string;
    download_job_id?: number | null;
  }>;
}
