import asyncio
import json
import os
import re
from typing import Any, Awaitable, Callable


class FFmpegError(RuntimeError):
    """Raised when FFmpeg or FFprobe fails."""


TIMESTAMP_RE = re.compile(r"^(?:(\d{1,2}):)?([0-5]?\d):([0-5]?\d)(?:\.\d{1,3})?$|^\d+(?:\.\d{1,3})?$")


def parse_timestamp_seconds(ts: str | None) -> float | None:
    if not ts or not ts.strip():
        return None
    val = ts.strip()
    if not TIMESTAMP_RE.match(val):
        raise FFmpegError(f"Invalid timestamp format '{val}'. Use MM:SS, HH:MM:SS, or seconds.")
    if ":" not in val:
        return float(val)
    parts = [float(p) for p in val.split(":")]
    if len(parts) == 2:
        return parts[0] * 60.0 + parts[1]
    return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]


def build_trim_args(trim_start: str | None, trim_end: str | None) -> tuple[list[str], float | None]:
    start_s = parse_timestamp_seconds(trim_start)
    end_s = parse_timestamp_seconds(trim_end)
    if start_s is not None and end_s is not None and end_s <= start_s:
        raise FFmpegError("Trim end time must be greater than trim start time.")
    args: list[str] = []
    if start_s is not None:
        args.extend(["-ss", f"{start_s:.3f}"])
    if end_s is not None:
        args.extend(["-to", f"{end_s:.3f}"])
    clipped_duration = (end_s - (start_s or 0.0)) if end_s is not None else None
    return args, clipped_duration


class FFmpegService:
    @staticmethod
    async def probe(target: str) -> dict[str, Any]:
        """Inspect a local file or validated URL using ffprobe with shell=False."""
        cmd = [
            "ffprobe",
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            target,
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        if proc.returncode != 0:
            err = stderr.decode("utf-8", errors="replace").strip()
            raise FFmpegError(f"FFprobe inspection failed: {err or 'invalid or unsupported media stream'}")
        try:
            return json.loads(stdout.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise FFmpegError("FFprobe returned malformed JSON metadata.") from exc

    @staticmethod
    async def run_with_progress(
        cmd: list[str],
        duration_seconds: float | None = None,
        on_progress: Callable[[float], Awaitable[None]] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> None:
        """Execute an FFmpeg command with shell=False and real -progress pipe parsing."""
        full_cmd = [cmd[0], "-y", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", *cmd[1:]]
        proc = await asyncio.create_subprocess_exec(
            *full_cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=4 * 1024 * 1024,
        )

        last_reported = -1.0
        assert proc.stdout is not None
        while True:
            if cancel_check and cancel_check():
                proc.terminate()
                await proc.wait()
                raise asyncio.CancelledError("FFmpeg task cancelled.")

            line_bytes = await proc.stdout.readline()
            if not line_bytes:
                break
            line = line_bytes.decode("utf-8", errors="replace").strip()
            if line.startswith("out_time_us=") and duration_seconds and duration_seconds > 0:
                try:
                    us = int(line.split("=", 1)[1])
                    pct = min(99.0, max(0.0, (us / 1_000_000.0 / duration_seconds) * 100.0))
                    if on_progress and (pct - last_reported >= 2.0):
                        last_reported = pct
                        await on_progress(pct)
                except ValueError:
                    pass

        _, stderr = await proc.communicate()
        if proc.returncode != 0:
            err = stderr.decode("utf-8", errors="replace").strip()
            raise FFmpegError(f"FFmpeg processing failed: {err or f'exit code {proc.returncode}'}")

        if on_progress:
            await on_progress(100.0)

    @classmethod
    async def convert_audio(
        cls,
        input_path: str,
        output_path: str,
        target_format: str,
        bitrate_kbps: int = 192,
        duration_seconds: float | None = None,
        trim_start: str | None = None,
        trim_end: str | None = None,
        on_progress: Callable[[float], Awaitable[None]] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> str:
        """Convert media file to target audio format without claiming quality upscaling."""
        fmt = target_format.lower()
        clamped_bitrate = max(64, min(320, int(bitrate_kbps or 192)))
        trim_args, clipped_duration = build_trim_args(trim_start, trim_end)
        effective_duration = clipped_duration or duration_seconds

        codec_args: list[str]
        if fmt == "mp3":
            codec_args = ["-c:a", "libmp3lame", "-b:a", f"{clamped_bitrate}k"]
        elif fmt == "m4a":
            codec_args = ["-c:a", "aac", "-b:a", f"{clamped_bitrate}k", "-movflags", "+faststart"]
        elif fmt == "wav":
            codec_args = ["-c:a", "pcm_s16le", "-ar", "44100"]
        elif fmt == "flac":
            codec_args = ["-c:a", "flac"]
        elif fmt == "opus":
            codec_args = ["-c:a", "libopus", "-b:a", f"{clamped_bitrate}k"]
        else:
            raise FFmpegError(f"Unsupported target audio format: {fmt}")

        cmd = ["ffmpeg", *trim_args, "-i", input_path, "-vn", *codec_args, output_path]
        await cls.run_with_progress(
            cmd,
            duration_seconds=effective_duration,
            on_progress=on_progress,
            cancel_check=cancel_check,
        )
        return output_path

    @classmethod
    async def remux_or_convert_video(
        cls,
        input_path: str,
        output_path: str,
        target_container: str,
        duration_seconds: float | None = None,
        trim_start: str | None = None,
        trim_end: str | None = None,
        target_height: int | None = None,
        crf: int | None = None,
        burn_subtitle_path: str | None = None,
        on_progress: Callable[[float], Awaitable[None]] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> str:
        """Ensure video container matches target format (mp4 or webm) with optional trim, scale, CRF, and subtitle burn-in."""
        container = target_container.lower()
        trim_args, clipped_duration = build_trim_args(trim_start, trim_end)
        is_trimming = bool(trim_args)
        effective_duration = clipped_duration or duration_seconds

        vf_filters: list[str] = []
        if target_height and int(target_height) in {360, 480, 720, 1080, 1440, 2160}:
            vf_filters.append(f"scale=-2:{int(target_height)}")
        if burn_subtitle_path and os.path.isfile(burn_subtitle_path):
            escaped = burn_subtitle_path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
            vf_filters.append(f"subtitles='{escaped}'")

        needs_transcode = is_trimming or bool(vf_filters) or (crf is not None)
        vf_args = ["-vf", ",".join(vf_filters)] if vf_filters else []

        if container == "mp4":
            if not needs_transcode:
                cmd = [
                    "ffmpeg",
                    "-i",
                    input_path,
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-movflags",
                    "+faststart",
                    output_path,
                ]
                try:
                    await cls.run_with_progress(cmd, effective_duration, on_progress, cancel_check)
                    return output_path
                except FFmpegError:
                    pass

            mp4_crf = str(max(16, min(36, int(crf)))) if crf is not None else "21"
            cmd_transcode = [
                "ffmpeg",
                *trim_args,
                "-i",
                input_path,
                *vf_args,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                mp4_crf,
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                output_path,
            ]
            await cls.run_with_progress(cmd_transcode, effective_duration, on_progress, cancel_check)
            return output_path

        if container == "webm":
            if not needs_transcode:
                cmd = ["ffmpeg", "-i", input_path, "-c:v", "copy", "-c:a", "libopus", output_path]
                try:
                    await cls.run_with_progress(cmd, effective_duration, on_progress, cancel_check)
                    return output_path
                except FFmpegError:
                    pass

            webm_crf = str(max(18, min(40, int(crf)))) if crf is not None else "30"
            cmd_transcode = [
                "ffmpeg",
                *trim_args,
                "-i",
                input_path,
                *vf_args,
                "-c:v",
                "libvpx-vp9",
                "-crf",
                webm_crf,
                "-b:v",
                "0",
                "-c:a",
                "libopus",
                "-b:a",
                "160k",
                output_path,
            ]
            await cls.run_with_progress(cmd_transcode, effective_duration, on_progress, cancel_check)
            return output_path

        raise FFmpegError(f"Unsupported video container: {container}")

    @classmethod
    async def create_gif(
        cls,
        input_path: str,
        output_path: str,
        trim_start: str | None = None,
        trim_end: str | None = None,
        duration_seconds: float | None = None,
        on_progress: Callable[[float], Awaitable[None]] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> str:
        """Export an animated GIF clip using high-quality palettegen/paletteuse."""
        trim_args, clipped_duration = build_trim_args(trim_start, trim_end)
        if not trim_args:
            trim_args = ["-ss", "0.000", "-t", "8"]
            clipped_duration = 8.0
        effective_duration = clipped_duration or duration_seconds
        cmd = [
            "ffmpeg",
            *trim_args,
            "-i",
            input_path,
            "-vf",
            "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
            output_path,
        ]
        await cls.run_with_progress(cmd, effective_duration, on_progress, cancel_check)
        return output_path

    @classmethod
    async def extract_frame_at(
        cls,
        input_path: str,
        output_jpg_path: str,
        timestamp: str | None = None,
    ) -> str:
        """Extract a high-resolution JPG frame at the given timestamp."""
        sec = parse_timestamp_seconds(timestamp)
        ts_arg = f"{sec:.3f}" if sec is not None else "00:00:01.000"
        os.makedirs(os.path.dirname(output_jpg_path), exist_ok=True)
        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            ts_arg,
            "-i",
            input_path,
            "-vframes",
            "1",
            "-q:v",
            "2",
            output_jpg_path,
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await proc.communicate()
        if proc.returncode != 0 or not os.path.isfile(output_jpg_path):
            err = stderr.decode("utf-8", errors="replace").strip()
            raise FFmpegError(f"Frame extraction failed: {err or 'invalid timestamp'}")
        return output_jpg_path

    @classmethod
    async def update_tags(
        cls,
        input_path: str,
        title: str,
        author: str | None = None,
        album: str | None = None,
    ) -> int:
        """Rewrite embedded ID3/MP4 metadata tags atomically using stream copy."""
        root, ext = os.path.splitext(input_path)
        tmp_path = f"{root}.tagtmp{ext}"
        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            input_path,
            "-map",
            "0",
            "-c",
            "copy",
            "-metadata",
            f"title={title}",
            "-metadata",
            f"artist={author or ''}",
            "-metadata",
            f"album={album or ''}",
            tmp_path,
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await proc.communicate()
        if proc.returncode != 0 or not os.path.isfile(tmp_path):
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            err = stderr.decode("utf-8", errors="replace").strip()
            raise FFmpegError(f"Metadata tag update failed: {err or 'unsupported container'}")
        os.replace(tmp_path, input_path)
        return os.path.getsize(input_path)

    @classmethod
    async def extract_thumbnail(cls, input_path: str, output_jpg_path: str) -> str | None:
        """Extract a single frame thumbnail for video files."""
        os.makedirs(os.path.dirname(output_jpg_path), exist_ok=True)
        for ts in ("00:00:01.000", "00:00:00.000"):
            cmd = [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-ss",
                ts,
                "-i",
                input_path,
                "-vframes",
                "1",
                "-q:v",
                "3",
                output_jpg_path,
            ]
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await proc.communicate()
            if proc.returncode == 0 and os.path.isfile(output_jpg_path) and os.path.getsize(output_jpg_path) > 0:
                return output_jpg_path
        return None
