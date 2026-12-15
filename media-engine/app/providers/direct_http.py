import asyncio
import mimetypes
import os
import re
import time
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

from app.config import settings
from app.providers.base import BaseProvider
from app.schemas import (
    AnalyzeResponse,
    MediaFormatOption,
    ProviderCapabilities,
    StartDownloadRequest,
)
from app.security import (
    PolicyError,
    SecurityError,
    safe_storage_path,
    sanitize_filename,
    validate_magic_bytes,
    validate_url_ssrf,
)
from app.services.clamav_service import ClamAVService
from app.services.ffmpeg_service import FFmpegService
from app.services.job_manager import JobControl
from app.services.progress_reporter import ProgressReporter

DIRECT_VIDEO_EXTS = {".mp4", ".webm", ".mkv", ".mov", ".m4v"}
DIRECT_AUDIO_EXTS = {".mp3", ".m4a", ".wav", ".flac", ".opus", ".ogg", ".aac"}
DIRECT_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"}


def _is_valid_image_file(file_path: str) -> bool:
    if not os.path.isfile(file_path) or os.path.getsize(file_path) == 0:
        return False
    with open(file_path, "rb") as f:
        hdr = f.read(16)
    return (
        hdr.startswith(b"\xff\xd8\xff")
        or hdr.startswith(b"\x89PNG\r\n\x1a\n")
        or hdr.startswith(b"GIF87a")
        or hdr.startswith(b"GIF89a")
        or (hdr.startswith(b"RIFF") and hdr[8:12] == b"WEBP")
        or hdr.startswith(b"BM")
        or b"avif" in hdr or b"heic" in hdr
    )


def _extract_media_or_image_from_html(html: str, base_url: str) -> tuple[str | None, str | None, bool]:
    title_match = re.search(r"<title[^>]*>([^<]+)</title>", html, re.IGNORECASE)
    html_title = title_match.group(1).strip() if title_match else None

    video_patterns = [
        r'<meta[^>]+(?:property|name)=["\'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["\'][^>]+content=["\'](https?://[^"\'\s>]+)["\']',
        r'(?:src|data-src|content)=["\'](https?://[^"\'\s>]+\.(?:mp4|webm|mp3|m4a|wav)(?:\?[^"\'\s>]*)?|/[^"\'\s>]+\.(?:mp4|webm|mp3|m4a))["\']',
    ]
    for pat in video_patterns:
        m = re.search(pat, html, re.IGNORECASE)
        if m:
            return urljoin(base_url, m.group(1).replace("\\/", "/")), html_title, False

    img_patterns = [
        r'<meta[^>]+(?:property|name)=["\'](?:og:image:secure_url|og:image:url|og:image|twitter:image:src|twitter:image)["\'][^>]+content=["\']([^"\'\s>]+)["\']',
        r'<meta[^>]+content=["\']([^"\'\s>]+)["\'][^>]+(?:property|name)=["\'](?:og:image:secure_url|og:image|twitter:image)["\']',
        r'<link[^>]+rel=["\']image_src["\'][^>]+href=["\']([^"\'\s>]+)["\']',
        r'<img[^>]+(?:src|data-src)=["\'](https?://[^"\'\s>]+\.(?:jpg|jpeg|png|webp|gif|avif)(?:\?[^"\'\s>]*)?)["\']',
        r'<img[^>]+(?:src|data-src)=["\']([^"\'\s>]+)["\']',
    ]
    for pat in img_patterns:
        for m in re.finditer(pat, html, re.IGNORECASE):
            raw = m.group(1).strip().replace("\\/", "/")
            if not raw or raw.startswith("data:") or raw.lower().endswith(".svg") or "favicon" in raw.lower():
                continue
            return urljoin(base_url, raw), html_title, True

    return None, html_title, False


class DirectHttpProvider(BaseProvider):
    name = "direct_http"
    display_name = "Direct HTTP/HTTPS Media"

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider=self.name,
            display_name=self.display_name,
            supports_video=True,
            supports_audio=True,
            supports_images=True,
            supports_playlists=False,
            supports_pause_resume=True,
            requires_compliance_notice=True,
        )

    def can_handle(self, url: str) -> bool:
        parsed = urlparse(url)
        return parsed.scheme.lower() in {"http", "https"}

    async def _safe_head_or_probe_headers(self, url: str) -> tuple[str, dict[str, str]]:
        current_url = validate_url_ssrf(url)
        async with httpx.AsyncClient(follow_redirects=False, timeout=15.0) as client:
            for _ in range(5):
                validate_url_ssrf(current_url)
                resp = await client.head(current_url, headers={"User-Agent": "MediaDownloaderPro/1.0"})
                if resp.status_code in {301, 302, 303, 307, 308} and "location" in resp.headers:
                    current_url = urljoin(current_url, resp.headers["location"])
                    continue
                if resp.status_code == 405:
                    # Fallback to minimal range GET if HEAD is disallowed
                    resp = await client.get(
                        current_url,
                        headers={"User-Agent": "MediaDownloaderPro/1.0", "Range": "bytes=0-1023"},
                    )
                if resp.status_code >= 400:
                    raise PolicyError(f"Remote server returned HTTP {resp.status_code}.")
                return current_url, {k.lower(): v for k, v in resp.headers.items()}
        raise SecurityError("Too many redirects while inspecting remote URL.")

    async def analyze(self, url: str) -> AnalyzeResponse:
        final_url, headers = await self._safe_head_or_probe_headers(url)
        content_type = headers.get("content-type", "").split(";")[0].strip().lower()
        content_length = headers.get("content-length")
        size_bytes = int(content_length) if content_length and content_length.isdigit() else None

        parsed = urlparse(final_url)
        path_name = os.path.basename(parsed.path) or "direct-media"
        _, ext = os.path.splitext(path_name.lower())

        html_title: str | None = None
        if content_type.startswith("text/html"):
            async with httpx.AsyncClient(follow_redirects=True, timeout=15.0) as client:
                html_resp = await client.get(final_url, headers={"User-Agent": "Mozilla/5.0 MediaDownloaderPro/1.0"})
                if html_resp.status_code < 400:
                    extracted_url, html_title, _ = _extract_media_or_image_from_html(html_resp.text[:262144], str(html_resp.url))
                    if extracted_url:
                        final_url, headers = await self._safe_head_or_probe_headers(extracted_url)
                        content_type = headers.get("content-type", "").split(";")[0].strip().lower()
                        content_length = headers.get("content-length")
                        size_bytes = int(content_length) if content_length and content_length.isdigit() else None
                        parsed = urlparse(final_url)
                        path_name = os.path.basename(parsed.path) or "extracted-media"
                        _, ext = os.path.splitext(path_name.lower())

        is_image_mime = content_type.startswith("image/")
        is_image_ext = ext in DIRECT_IMAGE_EXTS
        is_media_mime = content_type.startswith("video/") or content_type.startswith("audio/") or is_image_mime
        is_media_ext = ext in DIRECT_VIDEO_EXTS or ext in DIRECT_AUDIO_EXTS or is_image_ext
        if not is_media_mime and not is_media_ext and content_type not in {"application/octet-stream", ""}:
            raise PolicyError(
                f"URL does not contain a direct video, audio, or image resource (Content-Type: {content_type or 'unknown'})."
            )

        if is_image_mime or is_image_ext:
            src_ext = ext.lstrip(".") or (
                (mimetypes.guess_extension(content_type) or ".jpg").lstrip(".")
            )
            if src_ext == "jpeg":
                src_ext = "jpg"
            if src_ext not in {"jpg", "png", "webp", "gif"}:
                src_ext = "jpg"
            formats: list[MediaFormatOption] = [
                MediaFormatOption(
                    format_id="direct_original_image",
                    kind="image",
                    container=src_ext,
                    quality_label=f"Original Image ({src_ext.upper()})",
                    filesize_bytes=size_bytes,
                    needs_merge=False,
                )
            ]
            for conv in ["jpg", "png", "webp"]:
                if conv != src_ext:
                    formats.append(
                        MediaFormatOption(
                            format_id=f"direct_convert_{conv}",
                            kind="image",
                            container=conv,
                            quality_label=f"Convert to {conv.upper()}",
                            filesize_bytes=None,
                            needs_merge=False,
                        )
                    )
            title = sanitize_filename(html_title or os.path.splitext(path_name)[0], fallback="Downloaded Image")
            return AnalyzeResponse(
                url=final_url,
                provider=self.name,
                capabilities=self.capabilities(),
                is_playlist=False,
                title=title,
                author=parsed.hostname,
                thumbnail_url=final_url,
                duration_seconds=None,
                source_is_lossy=src_ext == "jpg",
                formats=formats,
                compliance_notice="Direct image downloads are permitted only for images you own or have permission to save.",
            )

        probe_data: dict[str, Any] = {}
        try:
            probe_data = await FFmpegService.probe(final_url)
        except Exception:
            probe_data = {}

        fmt_info = probe_data.get("format", {})
        streams = probe_data.get("streams", [])
        duration_raw = fmt_info.get("duration")
        duration_seconds = int(float(duration_raw)) if duration_raw else None
        if not size_bytes and fmt_info.get("size") and str(fmt_info["size"]).isdigit():
            size_bytes = int(fmt_info["size"])

        video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
        audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

        formats: list[MediaFormatOption] = []
        source_ext = ext.lstrip(".") or (
            mimetypes.guess_extension(content_type).lstrip(".") if content_type else ""
        )

        if video_stream or ext in DIRECT_VIDEO_EXTS or content_type.startswith("video/"):
            height = int(video_stream["height"]) if video_stream and video_stream.get("height") else None
            width = int(video_stream["width"]) if video_stream and video_stream.get("width") else None
            res_label = f"{height}p" if height else "Original"
            vcodec = video_stream.get("codec_name") if video_stream else None
            acodec = audio_stream.get("codec_name") if audio_stream else None
            src_container = source_ext if source_ext in {"mp4", "webm"} else "mp4"

            formats.append(
                MediaFormatOption(
                    format_id="direct_original_video",
                    kind="video",
                    container=src_container,
                    quality_label=f"Source ({res_label})",
                    resolution=f"{width}x{height}" if width and height else res_label,
                    height=height,
                    width=width,
                    vcodec=vcodec,
                    acodec=acodec,
                    filesize_bytes=size_bytes,
                    needs_merge=False,
                )
            )
            alt_container = "webm" if src_container == "mp4" else "mp4"
            formats.append(
                MediaFormatOption(
                    format_id=f"direct_convert_{alt_container}",
                    kind="video",
                    container=alt_container,
                    quality_label=f"Converted {alt_container.upper()} ({res_label})",
                    resolution=f"{width}x{height}" if width and height else res_label,
                    height=height,
                    width=width,
                    vcodec=vcodec,
                    acodec=acodec,
                    filesize_bytes=None,
                    needs_merge=False,
                )
            )

        # Always offer authorized audio extraction / conversion
        for audio_fmt, bitrate in [("mp3", 320), ("mp3", 192), ("m4a", 256), ("opus", 160), ("flac", 0), ("wav", 0)]:
            formats.append(
                MediaFormatOption(
                    format_id=f"audio_{audio_fmt}_{bitrate or 'lossless'}",
                    kind="audio",
                    container=audio_fmt,
                    quality_label=f"{audio_fmt.upper()} ({f'{bitrate} kbps' if bitrate else 'PCM/Lossless container'})",
                    acodec=audio_fmt,
                    abr_kbps=bitrate or None,
                    filesize_bytes=size_bytes if audio_fmt == source_ext else None,
                    needs_merge=False,
                )
            )

        title = sanitize_filename(os.path.splitext(path_name)[0], fallback="Direct Media File")
        return AnalyzeResponse(
            url=final_url,
            provider=self.name,
            capabilities=self.capabilities(),
            is_playlist=False,
            title=title,
            author=parsed.hostname,
            thumbnail_url=None,
            duration_seconds=duration_seconds,
            source_is_lossy=source_ext not in {"wav", "flac"},
            formats=formats,
            compliance_notice=(
                "Direct HTTP downloads are permitted only for files you own or have explicit permission to download. "
                "Converting a lossy source to WAV/FLAC/320kbps does not increase original audio fidelity."
            ),
        )

    async def download(
        self,
        req: StartDownloadRequest,
        ctrl: JobControl,
        reporter: ProgressReporter,
    ) -> dict[str, Any]:
        max_bytes = max(1, req.max_file_size_mb) * 1024 * 1024
        part_path = safe_storage_path(settings.media_temp_path, req.job_uuid, "part")
        ctrl.temp_paths.append(part_path)

        existing_bytes = os.path.getsize(part_path) if os.path.exists(part_path) else 0
        current_url = validate_url_ssrf(req.url)

        await reporter.report(
            req.job_id,
            req.job_uuid,
            status="downloading",
            progress=0.0,
            downloaded_bytes=existing_bytes,
            stage_message="Connecting to source...",
            user_id=req.user_id,
            force_callback=True,
        )

        # Resolve redirects safely
        async with httpx.AsyncClient(follow_redirects=False, timeout=httpx.Timeout(30.0, read=60.0)) as client:
            for _ in range(5):
                validate_url_ssrf(current_url)
                headers = {"User-Agent": "MediaDownloaderPro/1.0"}
                if existing_bytes > 0:
                    headers["Range"] = f"bytes={existing_bytes}-"

                async with client.stream("GET", current_url, headers=headers) as resp:
                    if resp.status_code in {301, 302, 303, 307, 308} and "location" in resp.headers:
                        current_url = urljoin(current_url, resp.headers["location"])
                        continue

                    if resp.status_code == 416 and existing_bytes > 0:
                        # Range already satisfied
                        break

                    if resp.status_code >= 400:
                        raise PolicyError(f"Download failed with HTTP {resp.status_code}.")

                    # Check if server honored Range request
                    if existing_bytes > 0 and resp.status_code != 206:
                        existing_bytes = 0
                        mode = "wb"
                    else:
                        mode = "ab" if existing_bytes > 0 else "wb"

                    content_length_hdr = resp.headers.get("content-length")
                    remaining_bytes = int(content_length_hdr) if content_length_hdr and content_length_hdr.isdigit() else None
                    total_bytes = (existing_bytes + remaining_bytes) if remaining_bytes is not None else None

                    if total_bytes and total_bytes > max_bytes:
                        raise PolicyError(
                            f"File size ({total_bytes // (1024 * 1024)} MB) exceeds configured limit ({req.max_file_size_mb} MB)."
                        )

                    downloaded = existing_bytes
                    window_start = time.monotonic()
                    window_bytes = 0

                    with open(part_path, mode) as out_file:
                        async for chunk in resp.aiter_bytes(chunk_size=131072):
                            if ctrl.cancel_requested:
                                raise asyncio.CancelledError("Cancelled by user.")
                            if ctrl.pause_requested:
                                await reporter.report(
                                    req.job_id,
                                    req.job_uuid,
                                    status="paused",
                                    progress=(downloaded / total_bytes * 100.0) if total_bytes else 0.0,
                                    downloaded_bytes=downloaded,
                                    total_bytes=total_bytes,
                                    speed_bps=0.0,
                                    stage_message="Download paused",
                                    user_id=req.user_id,
                                    force_callback=True,
                                )
                                return {"paused": True}

                            out_file.write(chunk)
                            chunk_len = len(chunk)
                            downloaded += chunk_len
                            window_bytes += chunk_len

                            if req.rate_limit_kbps > 0:
                                expected_time = chunk_len / (req.rate_limit_kbps * 1024.0)
                                if expected_time > 0.001:
                                    await asyncio.sleep(min(expected_time, 1.0))

                            if downloaded > max_bytes:
                                raise PolicyError(f"Download aborted: exceeded maximum file size ({req.max_file_size_mb} MB).")

                            now = time.monotonic()
                            elapsed = now - window_start
                            speed_bps = (window_bytes / elapsed) if elapsed > 0.2 else 0.0
                            if elapsed >= 1.0:
                                window_start = now
                                window_bytes = 0

                            pct = (downloaded / total_bytes * 100.0) if total_bytes else 0.0
                            eta = int((total_bytes - downloaded) / speed_bps) if (total_bytes and speed_bps > 0) else None
                            await reporter.report(
                                req.job_id,
                                req.job_uuid,
                                status="downloading",
                                progress=pct * (0.75 if req.media_type == "audio" else 0.9),
                                downloaded_bytes=downloaded,
                                total_bytes=total_bytes,
                                speed_bps=speed_bps,
                                eta_seconds=eta,
                                stage_message="Downloading stream...",
                                user_id=req.user_id,
                            )
                    break

        if not os.path.exists(part_path) or os.path.getsize(part_path) == 0:
            raise PolicyError("Downloaded file is empty.")

        if not validate_magic_bytes(part_path):
            raise SecurityError("Downloaded file failed executable/malware signature check.")

        target_ext = req.target_format.lower()
        if target_ext == "jpeg":
            target_ext = "jpg"
        final_path = safe_storage_path(settings.media_storage_path, req.job_uuid, target_ext)
        duration: float | None = None

        if req.media_type == "image":
            if not _is_valid_image_file(part_path):
                raise PolicyError("Downloaded file is not a valid image.")
            src_ext = os.path.splitext(urlparse(current_url).path)[1].lstrip(".").lower()
            if src_ext == "jpeg":
                src_ext = "jpg"
            if src_ext == target_ext or not target_ext in {"jpg", "png", "webp"}:
                os.replace(part_path, final_path)
            else:
                proc = await asyncio.create_subprocess_exec(
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", part_path, "-frames:v", "1", final_path,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                )
                _, stderr = await proc.communicate()
                if proc.returncode != 0:
                    raise PolicyError(f"Image conversion failed: {stderr.decode('utf-8', errors='replace')[:200]}")
        else:
            # Probe downloaded audio/video file
            probe_data = await FFmpegService.probe(part_path)
            fmt_info = probe_data.get("format", {})
            streams = probe_data.get("streams", [])
            if not streams:
                raise PolicyError("Downloaded file does not contain valid audio or video streams.")

            duration = float(fmt_info["duration"]) if fmt_info.get("duration") else None

            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="converting",
                progress=80.0,
                downloaded_bytes=os.path.getsize(part_path),
                total_bytes=os.path.getsize(part_path),
                stage_message=f"Processing {target_ext.upper()} with FFmpeg...",
                user_id=req.user_id,
                force_callback=True,
            )

            async def _ffmpeg_tick(pct: float) -> None:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="converting",
                    progress=80.0 + (pct * 0.18),
                    downloaded_bytes=os.path.getsize(part_path),
                    total_bytes=os.path.getsize(part_path),
                    stage_message=f"Converting to {target_ext.upper()} ({int(pct)}%)...",
                    user_id=req.user_id,
                )

            if req.media_type == "audio":
                await FFmpegService.convert_audio(
                    part_path,
                    final_path,
                    target_ext,
                    bitrate_kbps=req.audio_bitrate_kbps or 192,
                    duration_seconds=duration,
                    trim_start=req.trim_start,
                    trim_end=req.trim_end,
                    on_progress=_ffmpeg_tick,
                    cancel_check=lambda: ctrl.cancel_requested,
                )
            else:
                src_ext = os.path.splitext(urlparse(current_url).path)[1].lstrip(".").lower()
                if src_ext == target_ext and req.format_id == "direct_original_video" and not req.trim_start and not req.trim_end:
                    os.replace(part_path, final_path)
                else:
                    await FFmpegService.remux_or_convert_video(
                        part_path,
                        final_path,
                        target_ext,
                        duration_seconds=duration,
                        trim_start=req.trim_start,
                        trim_end=req.trim_end,
                        on_progress=_ffmpeg_tick,
                        cancel_check=lambda: ctrl.cancel_requested,
                    )

        if os.path.exists(part_path):
            os.remove(part_path)

        await reporter.report(
            req.job_id,
            req.job_uuid,
            status="scanning",
            progress=98.0,
            stage_message="Scanning final file integrity & antivirus...",
            force_callback=True,
        )
        scan_status = await ClamAVService.scan_file(final_path)

        # Extract thumbnail for video or reuse saved image itself
        thumb_rel_path: str | None = None
        if req.media_type == "image":
            thumb_rel_path = os.path.basename(final_path)
        elif req.media_type == "video":
            thumb_path = safe_storage_path(settings.media_storage_path, req.job_uuid, "jpg")
            extracted = await FFmpegService.extract_thumbnail(final_path, thumb_path)
            if extracted:
                thumb_rel_path = os.path.basename(extracted)

        if req.media_type == "image":
            final_dur = None
        else:
            final_probe = await FFmpegService.probe(final_path)
            final_dur = float(final_probe.get("format", {}).get("duration") or 0) or duration
        final_size = os.path.getsize(final_path)
        parsed = urlparse(current_url)
        display_base = sanitize_filename(os.path.splitext(os.path.basename(parsed.path))[0], fallback="media")

        result = {
            "paused": False,
            "stored_filename": os.path.basename(final_path),
            "display_filename": f"{display_base}.{target_ext}",
            "mime_type": mimetypes.guess_type(final_path)[0] or "application/octet-stream",
            "file_size_bytes": final_size,
            "duration_seconds": int(final_dur) if final_dur else None,
            "thumbnail_filename": thumb_rel_path,
            "scan_status": scan_status,
            "title": display_base,
        }

        await reporter.report(
            req.job_id,
            req.job_uuid,
            status="completed",
            progress=100.0,
            downloaded_bytes=final_size,
            total_bytes=final_size,
            speed_bps=0.0,
            eta_seconds=0,
            stage_message="Ready in Media Library",
            result_payload=result,
            user_id=req.user_id,
            force_callback=True,
        )
        return result
