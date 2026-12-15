import json
import time
from typing import Any

import httpx
import redis.asyncio as aioredis

from app.config import settings


class ProgressReporter:
    def __init__(self) -> None:
        self._redis: aioredis.Redis | None = None
        self._last_callback_at: dict[str, float] = {}

    async def get_redis(self) -> aioredis.Redis:
        if self._redis is None:
            self._redis = aioredis.Redis(
                host=settings.redis_host,
                port=settings.redis_port,
                decode_responses=True,
            )
        return self._redis

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    async def report(
        self,
        job_id: int,
        job_uuid: str,
        status: str,
        progress: float,
        downloaded_bytes: int = 0,
        total_bytes: int | None = None,
        speed_bps: float = 0.0,
        eta_seconds: int | None = None,
        stage_message: str | None = None,
        error_message: str | None = None,
        result_payload: dict[str, Any] | None = None,
        user_id: int | None = None,
        force_callback: bool = False,
    ) -> None:
        payload: dict[str, Any] = {
            "job_id": job_id,
            "job_uuid": job_uuid,
            "user_id": user_id,
            "status": status,
            "progress": round(min(100.0, max(0.0, progress)), 2),
            "downloaded_bytes": int(downloaded_bytes),
            "total_bytes": int(total_bytes) if total_bytes is not None else None,
            "speed_bps": round(max(0.0, speed_bps), 2),
            "eta_seconds": int(eta_seconds) if eta_seconds is not None else None,
            "stage_message": stage_message,
            "error_message": error_message,
            "result": result_payload,
            "updated_at": time.time(),
        }

        try:
            r = await self.get_redis()
            encoded = json.dumps(payload)
            await r.set(f"mdp:job:{job_uuid}", encoded, ex=86400)
            await r.publish("mdp:events", encoded)
        except Exception:
            # Do not crash download if Redis is temporarily unavailable
            pass

        now = time.monotonic()
        last = self._last_callback_at.get(job_uuid, 0.0)
        terminal_or_transition = status in {"completed", "failed", "paused", "cancelled", "converting", "scanning"}
        if force_callback or terminal_or_transition or (now - last >= 0.75):
            self._last_callback_at[job_uuid] = now
            await self._post_laravel_callback(job_id, payload)

    async def _post_laravel_callback(self, job_id: int, payload: dict[str, Any]) -> None:
        url = f"{settings.laravel_callback_url.rstrip('/')}/jobs/{job_id}/progress"
        headers = {"X-Internal-Token": settings.internal_service_token}
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                await client.post(url, json=payload, headers=headers)
        except Exception:
            # Progress polling also reads Redis directly; callback retry happens on next tick/transition
            pass
