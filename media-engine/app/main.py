import asyncio
import hmac
import json
import mimetypes
import os
import shutil
import subprocess
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse

from app.config import settings
from app.providers.registry import PROVIDERS, get_provider_by_name, resolve_provider
from app.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    ConvertRequest,
    JobActionResponse,
    StartDownloadRequest,
    UpdateTagsRequest,
)
from app.security import PolicyError, SecurityError, safe_storage_path, sanitize_filename, validate_url_ssrf
from app.services.clamav_service import ClamAVService
from app.services.ffmpeg_service import FFmpegError, FFmpegService
from app.services.job_manager import JobControl, JobManager
from app.services.progress_reporter import ProgressReporter

reporter = ProgressReporter()
job_manager = JobManager(reporter)


@asynccontextmanager
async def lifespan(_: FastAPI):
    os.makedirs(settings.media_storage_path, exist_ok=True)
    os.makedirs(settings.media_temp_path, exist_ok=True)
    yield
    await reporter.close()


app = FastAPI(
    title="Media Downloader Pro - Media Engine",
    version="1.0.0",
    lifespan=lifespan,
)


def verify_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    if not x_internal_token or not hmac.compare_digest(x_internal_token, settings.internal_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token.",
        )


def _binary_version(cmd: list[str]) -> str | None:
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=3, check=False)
        if res.returncode == 0:
            return (res.stdout or res.stderr).splitlines()[0].strip()
    except Exception:
        return None
    return None


def _dir_stats(path: str) -> tuple[int, int]:
    if not os.path.isdir(path):
        return 0, 0
    total_size = 0
    file_count = 0
    for entry in os.scandir(path):
        if entry.is_file():
            file_count += 1
            try:
                total_size += entry.stat().st_size
            except OSError:
                pass
    return total_size, file_count


def _system_resources() -> dict:
    load_1m = None
    try:
        with open("/proc/loadavg", "r", encoding="utf-8") as f:
            load_1m = float(f.read().split()[0])
    except Exception:
        pass

    mem_total_kb = None
    mem_avail_kb = None
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("MemTotal:"):
                    mem_total_kb = int(line.split()[1])
                elif line.startswith("MemAvailable:"):
                    mem_avail_kb = int(line.split()[1])
    except Exception:
        pass

    mem_used_pct = None
    if mem_total_kb and mem_avail_kb is not None and mem_total_kb > 0:
        mem_used_pct = round(((mem_total_kb - mem_avail_kb) / mem_total_kb) * 100.0, 1)

    media_bytes, media_files = _dir_stats(settings.media_storage_path)
    temp_bytes, temp_files = _dir_stats(settings.media_temp_path)
    return {
        "cpu_load_1m": load_1m,
        "memory_total_bytes": mem_total_kb * 1024 if mem_total_kb else None,
        "memory_used_percent": mem_used_pct,
        "media_storage_bytes": media_bytes,
        "media_file_count": media_files,
        "temp_storage_bytes": temp_bytes,
        "temp_file_count": temp_files,
    }


@app.get("/health")
async def health():
    redis_ok = False
    try:
        r = await reporter.get_redis()
        redis_ok = bool(await r.ping())
    except Exception:
        redis_ok = False

    disk = shutil.disk_usage(settings.media_storage_path if os.path.exists(settings.media_storage_path) else ".")
    return {
        "status": "healthy" if redis_ok else "degraded",
        "redis_connected": redis_ok,
        "clamav_configured": bool(settings.clamav_host.strip()),
        "active_jobs": job_manager.active_count(),
        "max_concurrent_downloads": settings.max_concurrent_downloads,
        "ffmpeg_version": _binary_version(["ffmpeg", "-version"]),
        "ffprobe_version": _binary_version(["ffprobe", "-version"]),
        "yt_dlp_version": _binary_version(["yt-dlp", "--version"]),
        "storage_free_bytes": disk.free,
        "storage_total_bytes": disk.total,
        "resources": _system_resources(),
    }


@app.get("/stream/downloads")
async def stream_downloads(request: Request, token: str = Query(..., min_length=16, max_length=128)):
    """Real-time Server-Sent Events (SSE) stream pushing download & conversion updates from Redis."""
    r = await reporter.get_redis()
    user_id_raw = await r.get(f"mdp:stream:{token}")
    if not user_id_raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired stream token.")

    try:
        allowed_user_id = int(user_id_raw)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed stream token.") from exc

    async def event_generator():
        pubsub = r.pubsub()
        await pubsub.subscribe("mdp:events")
        try:
            yield "event: connected\ndata: {\"ok\":true}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=5.0)
                if message and message.get("data"):
                    try:
                        parsed = json.loads(message["data"])
                    except Exception:
                        parsed = None
                    if isinstance(parsed, dict):
                        ev_uid = parsed.get("user_id")
                        if ev_uid is None or int(ev_uid) == allowed_user_id:
                            yield f"event: job_update\ndata: {json.dumps(parsed)}\n\n"
                else:
                    yield ": keepalive\n\n"
                await asyncio.sleep(0.05)
        finally:
            await pubsub.unsubscribe("mdp:events")
            await pubsub.aclose()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@app.get("/internal/providers", dependencies=[Depends(verify_internal_token)])
async def list_providers():
    return [p.capabilities().model_dump() for p in PROVIDERS]


@app.get("/internal/probe", dependencies=[Depends(verify_internal_token)])
async def probe_stored_file(filename: str = Query(..., min_length=3, max_length=255)):
    safe_name = os.path.basename(filename)
    storage_root = os.path.abspath(settings.media_storage_path)
    target = os.path.abspath(os.path.join(storage_root, safe_name))
    if not target.startswith(storage_root + os.sep) or not os.path.isfile(target):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored media file not found.")
    try:
        return await FFmpegService.probe(target)
    except FFmpegError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@app.post("/internal/analyze", response_model=AnalyzeResponse, dependencies=[Depends(verify_internal_token)])
async def analyze_media(req: AnalyzeRequest):
    try:
        safe_url = validate_url_ssrf(req.url)
        provider = resolve_provider(safe_url, req.provider_configs)
        try:
            return await provider.analyze(safe_url)
        except Exception:
            if provider.name != "direct_http":
                fallback = get_provider_by_name("direct_http")
                return await fallback.analyze(safe_url)
            raise
    except SecurityError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except PolicyError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except FFmpegError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Analysis error: {exc}") from exc


@app.post("/internal/downloads/start", response_model=JobActionResponse, dependencies=[Depends(verify_internal_token)])
async def start_download(req: StartDownloadRequest):
    try:
        validate_url_ssrf(req.url)
        provider = get_provider_by_name(req.provider)
    except SecurityError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except PolicyError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    existing = job_manager.get(req.job_uuid)
    if existing and existing.task and not existing.task.done():
        return JobActionResponse(job_uuid=req.job_uuid, status="running", message="Job is already active.")

    ctrl = job_manager.register(req.job_id, req.job_uuid)

    async def _execute(job_ctrl: JobControl) -> None:
        try:
            await provider.download(req, job_ctrl, reporter)
        except (SecurityError, PolicyError, FFmpegError) as exc:
            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="failed",
                progress=0.0,
                error_message=str(exc),
                stage_message="Failed",
                user_id=req.user_id,
                force_callback=True,
            )
        except Exception as exc:
            if not job_ctrl.cancel_requested and not job_ctrl.pause_requested:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="failed",
                    progress=0.0,
                    error_message=f"Processing failed: {exc}",
                    stage_message="Failed",
                    user_id=req.user_id,
                    force_callback=True,
                )

    job_manager.start_background(ctrl, _execute)
    return JobActionResponse(job_uuid=req.job_uuid, status="queued", message="Download job dispatched to media engine.")


@app.post("/internal/convert", response_model=JobActionResponse, dependencies=[Depends(verify_internal_token)])
async def convert_library_file(req: ConvertRequest):
    safe_name = os.path.basename(req.source_filename)
    storage_root = os.path.abspath(settings.media_storage_path)
    source_path = os.path.abspath(os.path.join(storage_root, safe_name))
    if not source_path.startswith(storage_root + os.sep) or not os.path.isfile(source_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source library file not found.")

    ctrl = job_manager.register(req.job_id, req.job_uuid)

    async def _execute_convert(job_ctrl: JobControl) -> None:
        try:
            probe_data = await FFmpegService.probe(source_path)
            duration = float(probe_data.get("format", {}).get("duration") or 0) or None
            target_ext = req.target_format.lower()
            output_path = safe_storage_path(settings.media_storage_path, req.job_uuid, target_ext)

            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="converting",
                progress=5.0,
                stage_message=f"Converting media to {target_ext.upper()}...",
                user_id=req.user_id,
                force_callback=True,
            )

            async def _tick(pct: float) -> None:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="converting",
                    progress=min(96.0, pct),
                    stage_message=f"Converting to {target_ext.upper()} ({int(pct)}%)...",
                    user_id=req.user_id,
                )

            if req.media_type == "audio":
                await FFmpegService.convert_audio(
                    source_path,
                    output_path,
                    target_ext,
                    bitrate_kbps=req.audio_bitrate_kbps,
                    duration_seconds=duration,
                    trim_start=req.trim_start,
                    trim_end=req.trim_end,
                    on_progress=_tick,
                    cancel_check=lambda: job_ctrl.cancel_requested,
                )
            elif target_ext == "gif":
                await FFmpegService.create_gif(
                    source_path,
                    output_path,
                    trim_start=req.trim_start,
                    trim_end=req.trim_end,
                    duration_seconds=duration,
                    on_progress=_tick,
                    cancel_check=lambda: job_ctrl.cancel_requested,
                )
            elif target_ext == "jpg":
                await FFmpegService.extract_frame_at(
                    source_path,
                    output_path,
                    timestamp=req.trim_start,
                )
                await _tick(100.0)
            else:
                await FFmpegService.remux_or_convert_video(
                    source_path,
                    output_path,
                    target_ext,
                    duration_seconds=duration,
                    trim_start=req.trim_start,
                    trim_end=req.trim_end,
                    target_height=req.target_height,
                    crf=req.compression_crf,
                    on_progress=_tick,
                    cancel_check=lambda: job_ctrl.cancel_requested,
                )

            scan_status = await ClamAVService.scan_file(output_path)

            thumb_rel_path: str | None = None
            if req.media_type == "video" and target_ext not in {"gif", "jpg"}:
                thumb_path = safe_storage_path(settings.media_storage_path, req.job_uuid, "jpg")
                extracted = await FFmpegService.extract_thumbnail(output_path, thumb_path)
                if extracted:
                    thumb_rel_path = os.path.basename(extracted)
            elif target_ext == "jpg":
                thumb_rel_path = os.path.basename(output_path)

            final_probe = await FFmpegService.probe(output_path)
            final_dur = float(final_probe.get("format", {}).get("duration") or 0) or duration
            final_size = os.path.getsize(output_path)
            suffix = f" ({target_ext.upper()})"
            if req.trim_start or req.trim_end:
                suffix = f" [Clip]{suffix}"
            display_base = sanitize_filename(f"{req.title}{suffix}", fallback="converted")

            result = {
                "stored_filename": os.path.basename(output_path),
                "display_filename": f"{display_base}.{target_ext}",
                "mime_type": mimetypes.guess_type(output_path)[0] or "application/octet-stream",
                "file_size_bytes": final_size,
                "duration_seconds": int(final_dur) if final_dur else None,
                "thumbnail_filename": thumb_rel_path,
                "scan_status": scan_status,
                "title": display_base,
                "author": req.author,
            }
            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="completed",
                progress=100.0,
                downloaded_bytes=final_size,
                total_bytes=final_size,
                stage_message="Conversion ready in Media Library",
                result_payload=result,
                user_id=req.user_id,
                force_callback=True,
            )
        except (SecurityError, PolicyError, FFmpegError) as exc:
            await reporter.report(
                req.job_id,
                req.job_uuid,
                status="failed",
                progress=0.0,
                error_message=str(exc),
                stage_message="Conversion failed",
                user_id=req.user_id,
                force_callback=True,
            )
        except Exception as exc:
            if not job_ctrl.cancel_requested:
                await reporter.report(
                    req.job_id,
                    req.job_uuid,
                    status="failed",
                    progress=0.0,
                    error_message=f"Conversion failed: {exc}",
                    stage_message="Conversion failed",
                    user_id=req.user_id,
                    force_callback=True,
                )

    job_manager.start_background(ctrl, _execute_convert)
    return JobActionResponse(job_uuid=req.job_uuid, status="converting", message="Conversion job started.")


@app.post("/internal/tags", dependencies=[Depends(verify_internal_token)])
async def update_media_tags(req: UpdateTagsRequest):
    safe_name = os.path.basename(req.source_filename)
    storage_root = os.path.abspath(settings.media_storage_path)
    source_path = os.path.abspath(os.path.join(storage_root, safe_name))
    if not source_path.startswith(storage_root + os.sep) or not os.path.isfile(source_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source library file not found.")
    try:
        new_size = await FFmpegService.update_tags(
            source_path,
            title=req.title,
            author=req.author,
            album=req.album,
        )
        return {"ok": True, "file_size_bytes": new_size}
    except FFmpegError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@app.post("/internal/storage/cleanup", dependencies=[Depends(verify_internal_token)])
async def cleanup_temp_storage():
    active = job_manager.active_uuids()
    removed = 0
    freed_bytes = 0
    if os.path.isdir(settings.media_temp_path):
        for entry in os.scandir(settings.media_temp_path):
            if not entry.is_file():
                continue
            prefix = entry.name.split(".", 1)[0]
            if prefix in active:
                continue
            try:
                freed_bytes += entry.stat().st_size
                os.remove(entry.path)
                removed += 1
            except OSError:
                pass
    return {"removed_files": removed, "freed_bytes": freed_bytes}


@app.post("/internal/downloads/{job_uuid}/pause", response_model=JobActionResponse, dependencies=[Depends(verify_internal_token)])
async def pause_download(job_uuid: str):
    ok = await job_manager.pause(job_uuid)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active job not found.")
    return JobActionResponse(job_uuid=job_uuid, status="pausing", message="Pause signal sent.")


@app.post("/internal/downloads/{job_uuid}/cancel", response_model=JobActionResponse, dependencies=[Depends(verify_internal_token)])
async def cancel_download(job_uuid: str):
    ok = await job_manager.cancel(job_uuid)
    if not ok:
        return JobActionResponse(job_uuid=job_uuid, status="cancelled", message="Job already inactive.")
    await reporter.report(0, job_uuid, status="cancelled", progress=0.0, stage_message="Cancelled", force_callback=True)
    return JobActionResponse(job_uuid=job_uuid, status="cancelled", message="Download cancelled and temporary files removed.")
