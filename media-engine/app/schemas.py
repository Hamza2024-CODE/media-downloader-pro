from typing import Any, Literal
from pydantic import BaseModel, Field


class ProviderCapabilities(BaseModel):
    provider: str
    display_name: str
    supports_video: bool = True
    supports_audio: bool = True
    supports_images: bool = False
    supports_playlists: bool = False
    supports_pause_resume: bool = False
    requires_compliance_notice: bool = True


class MediaFormatOption(BaseModel):
    format_id: str
    kind: Literal["video", "audio", "image"]
    container: str
    quality_label: str
    resolution: str | None = None
    height: int | None = None
    width: int | None = None
    fps: float | None = None
    vcodec: str | None = None
    acodec: str | None = None
    abr_kbps: int | None = None
    filesize_bytes: int | None = None
    needs_merge: bool = False


class SubtitleOption(BaseModel):
    lang: str
    label: str
    is_auto: bool = False


class AnalyzeRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)
    provider_configs: dict[str, dict[str, Any]] = Field(default_factory=dict)


class AnalyzeResponse(BaseModel):
    url: str
    provider: str
    capabilities: ProviderCapabilities
    is_playlist: bool = False
    title: str
    author: str | None = None
    thumbnail_url: str | None = None
    duration_seconds: int | None = None
    description: str | None = None
    source_is_lossy: bool = True
    formats: list[MediaFormatOption] = Field(default_factory=list)
    available_subtitles: list[SubtitleOption] = Field(default_factory=list)
    playlist_items: list[dict[str, Any]] = Field(default_factory=list)
    compliance_notice: str


class StartDownloadRequest(BaseModel):
    job_id: int
    job_uuid: str
    url: str = Field(..., min_length=8, max_length=2048)
    provider: str
    media_type: Literal["video", "audio", "image"]
    target_format: str
    quality_label: str | None = None
    format_id: str | None = None
    audio_bitrate_kbps: int | None = 192
    subtitle_lang: str | None = None
    subtitle_format: Literal["srt", "vtt"] = "srt"
    embed_subtitles: bool = False
    burn_subtitles: bool = False
    video_resolution: int | None = None
    compression_crf: int | None = None
    trim_start: str | None = None
    trim_end: str | None = None
    rate_limit_kbps: int = 0
    max_file_size_mb: int = 2048
    user_id: int
    provider_configs: dict[str, dict[str, Any]] = Field(default_factory=dict)


class JobActionResponse(BaseModel):
    job_uuid: str
    status: str
    message: str


class ConvertRequest(BaseModel):
    job_id: int
    job_uuid: str
    source_filename: str = Field(..., min_length=3, max_length=255)
    media_type: Literal["video", "audio"]
    target_format: Literal["mp3", "m4a", "wav", "flac", "opus", "mp4", "webm", "gif", "jpg"]
    audio_bitrate_kbps: int = 192
    target_height: int | None = None
    compression_crf: int | None = None
    trim_start: str | None = None
    trim_end: str | None = None
    title: str = "Converted Media"
    author: str | None = None
    user_id: int | None = None


class UpdateTagsRequest(BaseModel):
    source_filename: str = Field(..., min_length=3, max_length=255)
    title: str = Field(..., min_length=1, max_length=255)
    author: str | None = None
    album: str | None = None
