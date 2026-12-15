import asyncio
import json
import mimetypes
import os
import re
import shutil
from typing import Any
from urllib.parse import urlparse

from app.config import settings
from app.providers.base import BaseProvider
from app.schemas import (
    AnalyzeResponse,
    MediaFormatOption,
    ProviderCapabilities,
    StartDownloadRequest,
    SubtitleOption,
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

SUPPORTED_RESOLUTIONS = [360, 480, 720, 1080, 1440, 2160, 4320]

QUALITY_LABELS = {
    360: "360p",
    480: "480p",
    720: "720p HD",
    1080: "1080p Full HD",
    1440: "1440p 2K",
    2160: "2160p 4K",
    4320: "4320p 8K",
}

BLOCKED_ACCESS_SIGNATURES = (
    "drm",
    "protected",
    "sign in to confirm",
    "private video",
    "members-only",
    "requires payment",
    "login required",
    "unavailable for legal reasons",
)


class YtDlpProvider(BaseProvider):
    def __init__(
        self,
        name: str,
        display_name: str,
        domains: tuple[str, ...],
        supports_playlists: bool = False,
    ) -> None:
        self.name = name
        self.display_name = display_name
        self.domains = domains
        self._supports_playlists = supports_playlists

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider=self.name,
            display_name=self.display_name,
            supports_video=True,
            supports_audio=True,
            supports_playlists=self._supports_playlists,
            supports_pause_resume=True,
            requires_compliance_notice=True,
        )

    def can_handle(self, url: str) -> bool:
        host = (urlparse(url).hostname or "").lower()
        return any(host == d or host.endswith(f".{d}") for d in self.domains)

    @staticmethod
    def _check_compliance_error(stderr_text: str) -> None:
        lower = stderr_text.lower()
        for sig in BLOCKED_ACCESS_SIGNATURES:
            if sig in lower:
                raise PolicyError(
                    "This media is protected, private, DRM-restricted, or requires authentication. "
                    "Media Downloader Pro does not bypass DRM, paywalls, or access controls."
                )

    @staticmethod
    def _js_runtime_args() -> list[str]:
        deno_path = shutil.which("deno")
        if deno_path:
            return ["--js-runtimes", f"deno:{deno_path}"]
        node_path = shutil.which("node")
        if node_path:
            return ["--js-runtimes", f"node:{node_path}"]
        return []

    async def _run_ytdlp_json(self, url: str) -> dict[str, Any]:
        validate_url_ssrf(url)
        cmd = [
            "yt-dlp",
            *self._js_runtime_args(),
            "--dump-single-json",
            "--no-warnings",
            "--skip-download",
            "--flat-playlist",
            "--no-check-formats",
            url,
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=16 * 1024 * 1024,
        )
        stdout, stderr = await proc.communicate()
        stderr_str = stderr.decode("utf-8", errors="replace").strip()
        if proc.returncode != 0:
            self._check_compliance_error(stderr_str)
            raise PolicyError(f"Failed to retrieve permitted metadata: {stderr_str or 'unsupported or unavailable URL'}")

        try:
            return json.loads(stdout.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise PolicyError("Provider returned unreadable metadata.") from exc

    async def analyze(self, url: str) -> AnalyzeResponse:
        info = await self._run_ytdlp_json(url)
        if info.get("is_drm") or info.get("drm"):
            raise PolicyError("Content is DRM-protected and cannot be downloaded.")

        is_playlist = info.get("_type") == "playlist" or bool(info.get("entries"))
        playlist_items: list[dict[str, Any]] = []
        if is_playlist:
            for idx, entry in enumerate(info.get("entries") or []):
                if not entry:
                    continue
                entry_url = entry.get("webpage_url") or entry.get("url")
                if entry_url and not str(entry_url).startswith("http") and self.name == "youtube":
                    entry_url = f"https://www.youtube.com/watch?v={entry.get('id')}"
                playlist_items.append(
                    {
                        "position": idx + 1,
                        "external_id": entry.get("id"),
                        "title": entry.get("title") or f"Item {idx + 1}",
                        "url": entry_url,
                        "duration_seconds": int(entry["duration"]) if entry.get("duration") else None,
                        "thumbnail_url": entry.get("thumbnail"),
                        "author": entry.get("uploader") or entry.get("channel"),
                    }
                )

        formats: list[MediaFormatOption] = []
        seen_video_combos: set[tuple[int, str]] = set()
        raw_formats = info.get("formats") or []

        for fmt in raw_formats:
            if fmt.get("has_drm"):
                continue
            vcodec = fmt.get("vcodec")
            acodec = fmt.get("acodec")
            height = fmt.get("height")
            ext = (fmt.get("ext") or "").lower()

            if vcodec and vcodec != "none" and height:
                # Snap to supported standard heights only if actually available at or above target height
                matched_height = next((h for h in reversed(SUPPORTED_RESOLUTIONS) if height >= h), None)
                if matched_height and (matched_height, "mp4") not in seen_video_combos:
                    if ext in {"mp4", "m4v", "mov"} or ext == "webm":
                        container = "webm" if ext == "webm" else "mp4"
                        if (matched_height, container) not in seen_video_combos:
                            seen_video_combos.add((matched_height, container))
                            formats.append(
                                MediaFormatOption(
                                    format_id=f"ytdlp_v_{matched_height}_{container}",
                                    kind="video",
                                    container=container,
                                    quality_label=QUALITY_LABELS[matched_height],
                                    resolution=f"{fmt.get('width') or ''}x{height}".strip("x"),
                                    height=matched_height,
                                    width=fmt.get("width"),
                                    fps=fmt.get("fps"),
                                    vcodec=vcodec,
                                    acodec=None if acodec == "none" else acodec,
                                    filesize_bytes=fmt.get("filesize") or fmt.get("filesize_approx"),
                                    needs_merge=(acodec == "none" or not acodec),
                                )
                            )

        # Sort video formats descending by resolution
        formats.sort(key=lambda f: (f.height or 0, f.container), reverse=True)

        # Offer authorized audio extraction/conversion formats
        for audio_fmt, bitrate in [("mp3", 320), ("mp3", 192), ("m4a", 256), ("opus", 160), ("flac", 0), ("wav", 0)]:
            formats.append(
                MediaFormatOption(
                    format_id=f"audio_{audio_fmt}_{bitrate or 'lossless'}",
                    kind="audio",
                    container=audio_fmt,
                    quality_label=f"{audio_fmt.upper()} ({f'{bitrate} kbps' if bitrate else 'Lossless Container'})",
                    acodec=audio_fmt,
                    abr_kbps=bitrate or None,
                    needs_merge=False,
                )
            )

        available_subtitles: list[SubtitleOption] = []
        seen_subs: set[str] = set()
        for lang, entries in (info.get("subtitles") or {}).items():
            if not entries or lang == "live_chat" or lang in seen_subs:
                continue
            seen_subs.add(lang)
            label = entries[0].get("name") or lang
            available_subtitles.append(SubtitleOption(lang=lang, label=str(label), is_auto=False))
        for lang, entries in (info.get("automatic_captions") or {}).items():
            if not entries or lang in seen_subs or len(available_subtitles) >= 25:
                continue
            seen_subs.add(lang)
            label = f"{entries[0].get('name') or lang} (Auto)"
            available_subtitles.append(SubtitleOption(lang=lang, label=str(label), is_auto=True))

        return AnalyzeResponse(
            url=url,
            provider=self.name,
            capabilities=self.capabilities(),
            is_playlist=is_playlist,
            title=info.get("title") or "Untitled Media",
            author=info.get("uploader") or info.get("channel") or info.get("creator"),
            thumbnail_url=info.get("thumbnail"),
            duration_seconds=int(info["duration"]) if info.get("duration") else None,
            description=(info.get("description") or "")[:500] or None,
            source_is_lossy=True,
            formats=formats,
            available_subtitles=available_subtitles,
            playlist_items=playlist_items,
            compliance_notice=(
                "Only download content you own, created, or have explicit authorization to download under the source platform's terms. "
                "Converting lossy streams to FLAC/WAV/higher bitrates does not increase original source quality."
            ),
        )

    async def download(
        self,
        req: StartDownloadRequest,
        ctrl: JobControl,
        reporter: ProgressReporter,
    ) -> dict[str, Any]:
        validate_url_ssrf(req.url)
        os.makedirs(settings.media_temp_path, exist_ok=True)
        os.makedirs(settings.media_storage_path, exist_ok=True)

        temp_template = os.path.join(settings.media_temp_path, f"{req.job_uuid}.%(ext)s")
        target_ext = req.target_format.lower()
        max_size_arg = f"{max(1, req.max_file_size_mb)}M"

        if req.media_type == "audio":
            format_selector = "bestaudio/best"
        else:
            height_match = re.search(r"(\d{3,4})", req.quality_label or "")
            max_h = int(height_match.group(1)) if height_match else 1080
            if target_ext == "webm":
                format_selector = (
                    f"bestvideo[height<={max_h}][ext=webm]+bestaudio[ext=webm]/"
                    f"bestvideo[height<={max_h}]+bestaudio/best[height<={max_h}]"
                )
            else:
                format_selector = (
                    f"bestvideo[height<={max_h}][ext=mp4]+bestaudio[ext=m4a]/"
                    f"bestvideo[height<={max_h}]+bestaudio/best[height<={max_h}]"
                )

        base_cmd = [
            "yt-dlp",
            *self._js_runtime_args(),
            "--no-playlist",
            "--continue",
            "--retries",
            "5",
            "--fragment-retries",
            "5",
            "--no-quiet",
            "--progress",
            "--newline",
            "--no-warnings",
            "--progress-template",
            "download:MDP|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s",
            "--max-filesize",
            max_size_arg,
            "-f",
            format_selector,
            "--write-info-json",
            "-o",
            temp_template,
        ]
        if req.media_type == "video":
            base_cmd.extend(["--merge-output-format", target_ext])
        if req.rate_limit_kbps > 0:
            base_cmd.extend(["--limit-rate", f"{req.rate_limit_kbps}K"])

        sub_lang: str | None = None
        sub_fmt = req.subtitle_format.lower() if req.subtitle_format in {"srt", "vtt"} else "srt"
        if req.subtitle_lang:
            if not re.match(r"^[a-zA-Z0-9_-]{2,15}$", req.subtitle_lang):
                raise PolicyError("Invalid subtitle language code.")
            sub_lang = req.subtitle_lang
            base_cmd.extend([
                "--write-subs",
                "--write-auto-subs",
                "--sub-langs",
                sub_lang,
                "--sub-format",
                sub_fmt,
                "--convert-subs",
                sub_fmt,
            ])
            if req.embed_subtitles and req.media_type == "video":
                base_cmd.append("--embed-subs")

        await reporter.report(
            req.job_id,
            req.job_uuid,
            status="downloading",
            progress=0.0,
            stage_message="Starting authorized media fetch...",
            force_callback=True,
        )

        def _parse_num(val: str) -> float | None:
            if not val or val in {"NA", "None", "nan"}:
                return None
            try:
                return float(val)
            except ValueError:
                return None

        async def _execute_attempt(extra_args: list[str]) -> tuple[int, str, bool]:
            cmd = [*base_cmd, *extra_args, req.url]
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                limit=16 * 1024 * 1024,
            )
            stream_phase = 1
            last_dl_bytes = 0.0
            assert proc.stdout is not None
            while True:
                if ctrl.cancel_requested:
                    proc.terminate()
                    await proc.wait()
                    raise asyncio.CancelledError("Cancelled by user.")
                if ctrl.pause_requested:
                    proc.terminate()
                    await proc.wait()
                    await reporter.report(
                        req.job_id,
                        req.job_uuid,
                        status="paused",
                        progress=0.0,
                        stage_message="Download paused",
                        force_callback=True,
                    )
                    return 0, "", True

                line_bytes = await proc.stdout.readline()
                if not line_bytes:
                    break
                line = line_bytes.decode("utf-8", errors="replace").strip()

                if line.startswith("MDP|"):
                    parts = line.split("|")
                    if len(parts) >= 6:
                        dl_f = _parse_num(parts[1]) or 0.0
                        tot_f = _parse_num(parts[2]) or _parse_num(parts[3])
                        spd_f = _parse_num(parts[4]) or 0.0
                        eta_f = _parse_num(parts[5])

                        if req.media_type == "video" and stream_phase == 1 and last_dl_bytes > 4096 and dl_f < (last_dl_bytes * 0.25):
                            stream_phase = 2
                        last_dl_bytes = max(last_dl_bytes if stream_phase == 1 else dl_f, dl_f)

                        raw_pct = (dl_f / tot_f * 100.0) if (tot_f and tot_f > 0) else 0.0
                        if req.media_type == "audio":
                            overall_pct = raw_pct * 0.75
                            stage_msg = "Downloading audio stream..."
                        elif stream_phase == 1:
                            overall_pct = raw_pct * 0.60
                            stage_msg = "Downloading video stream..."
                        else:
                            overall_pct = 60.0 + (raw_pct * 0.30)
                            stage_msg = "Downloading companion audio stream..."

                        await reporter.report(
                            req.job_id,
                            req.job_uuid,
                            status="downloading",
                            progress=overall_pct,
                            downloaded_bytes=int(dl_f),
                            total_bytes=int(tot_f) if tot_f else None,
                            speed_bps=spd_f,
                            eta_seconds=int(eta_f) if eta_f is not None else None,
                            stage_message=stage_msg,
                            user_id=req.user_id,
                        )
                elif "[Merger]" in line or "[ffmpeg]" in line.lower():
                    await reporter.report(
                        req.job_id,
                        req.job_uuid,
                        status="converting",
                        progress=92.0,
                        stage_message="Merging video and audio streams with FFmpeg...",
                        force_callback=True,
                    )

            _, stderr = await proc.communicate()
            return proc.returncode or 0, stderr.decode("utf-8", errors="replace").strip(), False

        def _purge_stale_parts() -> None:
            for fn in os.listdir(settings.media_temp_path):
                if fn.startswith(f"{req.job_uuid}.") and fn.endswith((".part", ".ytdl", ".temp")):
                    try:
                        os.remove(os.path.join(settings.media_temp_path, fn))
                    except OSError:
                        pass

        rc, stderr_str, paused = await _execute_attempt([])
        if paused:
            return {"paused": True}

        if rc != 0 and ("403" in stderr_str or "416" in stderr_str or "unable to download video data" in stderr_str.lower()):
            _purge_stale_parts()
            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="downloading",
                progress=0.0,
                stage_message="Retrying with alternate YouTube client profile...",
                force_callback=True,
            )
            fallback_args = ["--no-continue", "--extractor-args", "youtube:player_client=tv,web_safari,android_vr"]
            rc, stderr_str, paused = await _execute_attempt(fallback_args)
            if paused:
                return {"paused": True}

        if rc != 0:
            self._check_compliance_error(stderr_str)
            raise PolicyError(f"Media download failed: {stderr_str or f'exit code {rc}'}")

        meta_json: dict[str, Any] = {}
        info_json_path = os.path.join(settings.media_temp_path, f"{req.job_uuid}.info.json")
        if os.path.isfile(info_json_path):
            try:
                with open(info_json_path, "r", encoding="utf-8") as jf:
                    meta_json = json.load(jf)
            except Exception:
                meta_json = {}
            finally:
                try:
                    os.remove(info_json_path)
                except OSError:
                    pass

        # Locate downloaded file in temp directory (prefer exact target extension, skip subtitles)
        exact_target = os.path.join(settings.media_temp_path, f"{req.job_uuid}.{target_ext}")
        if os.path.isfile(exact_target):
            candidates = [exact_target]
        else:
            candidates = [
                os.path.join(settings.media_temp_path, fn)
                for fn in os.listdir(settings.media_temp_path)
                if fn.startswith(f"{req.job_uuid}.")
                and not fn.endswith((".part", ".ytdl", ".temp", ".info.json", ".srt", ".vtt"))
            ]
        if not candidates:
            raise PolicyError("Downloaded output file could not be located.")

        # Locate any standalone subtitle file generated by yt-dlp
        subtitle_filename: str | None = None
        if sub_lang:
            sub_candidates = [
                os.path.join(settings.media_temp_path, fn)
                for fn in os.listdir(settings.media_temp_path)
                if fn.startswith(f"{req.job_uuid}.") and fn.endswith(f".{sub_fmt}")
            ]
            if sub_candidates:
                sub_dest = safe_storage_path(settings.media_storage_path, req.job_uuid, sub_fmt)
                os.replace(sub_candidates[0], sub_dest)
                subtitle_filename = os.path.basename(sub_dest)
                for extra_sub in sub_candidates[1:]:
                    try:
                        os.remove(extra_sub)
                    except OSError:
                        pass

        downloaded_path = candidates[0]
        ctrl.temp_paths.append(downloaded_path)

        if not validate_magic_bytes(downloaded_path):
            raise SecurityError("Downloaded file failed security magic-byte check.")

        final_path = safe_storage_path(settings.media_storage_path, req.job_uuid, target_ext)
        probe_data = await FFmpegService.probe(downloaded_path)
        duration = float(probe_data.get("format", {}).get("duration") or 0) or None
        is_trimming = bool(req.trim_start or req.trim_end)

        if req.media_type == "audio":
            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="converting",
                progress=80.0,
                downloaded_bytes=os.path.getsize(downloaded_path),
                total_bytes=os.path.getsize(downloaded_path),
                stage_message=f"Extracting & converting to {target_ext.upper()}...",
                user_id=req.user_id,
                force_callback=True,
            )

            async def _audio_tick(pct: float) -> None:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="converting",
                    progress=80.0 + (pct * 0.16),
                    stage_message=f"Converting audio ({int(pct)}%)...",
                    user_id=req.user_id,
                )

            await FFmpegService.convert_audio(
                downloaded_path,
                final_path,
                target_ext,
                bitrate_kbps=req.audio_bitrate_kbps or 192,
                duration_seconds=duration,
                trim_start=req.trim_start,
                trim_end=req.trim_end,
                on_progress=_audio_tick,
                cancel_check=lambda: ctrl.cancel_requested,
            )
            os.remove(downloaded_path)
        else:
            sub_storage_path = (
                os.path.join(settings.media_storage_path, subtitle_filename)
                if subtitle_filename and req.burn_subtitles
                else None
            )
            needs_video_ffmpeg = (
                not downloaded_path.lower().endswith(f".{target_ext}")
                or is_trimming
                or bool(sub_storage_path)
                or (req.video_resolution is not None)
                or (req.compression_crf is not None)
            )
            if not needs_video_ffmpeg:
                os.replace(downloaded_path, final_path)
            else:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="converting",
                    progress=90.0,
                    stage_message="Burning subtitles / compressing video with FFmpeg..."
                    if (sub_storage_path or req.video_resolution or req.compression_crf)
                    else ("Trimming & finalizing video container..." if is_trimming else f"Finalizing {target_ext.upper()} container..."),
                    user_id=req.user_id,
                    force_callback=True,
                )
                await FFmpegService.remux_or_convert_video(
                    downloaded_path,
                    final_path,
                    target_ext,
                    duration_seconds=duration,
                    trim_start=req.trim_start,
                    trim_end=req.trim_end,
                    target_height=req.video_resolution,
                    crf=req.compression_crf,
                    burn_subtitle_path=sub_storage_path,
                    cancel_check=lambda: ctrl.cancel_requested,
                )
                if os.path.exists(downloaded_path):
                    os.remove(downloaded_path)

        await reporter.report(
            req.job_id,
            req.job_uuid,
            status="scanning",
            progress=98.0,
            stage_message="Scanning final file integrity & antivirus...",
            user_id=req.user_id,
            force_callback=True,
        )
        scan_status = await ClamAVService.scan_file(final_path)

        thumb_rel_path: str | None = None
        if req.media_type == "video":
            thumb_path = safe_storage_path(settings.media_storage_path, req.job_uuid, "jpg")
            extracted = await FFmpegService.extract_thumbnail(final_path, thumb_path)
            if extracted:
                thumb_rel_path = os.path.basename(extracted)

        final_probe = await FFmpegService.probe(final_path)
        final_dur = float(final_probe.get("format", {}).get("duration") or 0) or duration
        final_size = os.path.getsize(final_path)
        title = meta_json.get("title") or "Downloaded Media"
        display_base = sanitize_filename(title, fallback="media")

        result = {
            "paused": False,
            "stored_filename": os.path.basename(final_path),
            "display_filename": f"{display_base}.{target_ext}",
            "mime_type": mimetypes.guess_type(final_path)[0] or "application/octet-stream",
            "file_size_bytes": final_size,
            "duration_seconds": int(final_dur) if final_dur else (int(meta_json["duration"]) if meta_json.get("duration") else None),
            "thumbnail_filename": thumb_rel_path,
            "subtitle_filename": subtitle_filename,
            "subtitle_lang": sub_lang if subtitle_filename else None,
            "scan_status": scan_status,
            "title": title,
            "author": meta_json.get("uploader") or meta_json.get("channel"),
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
