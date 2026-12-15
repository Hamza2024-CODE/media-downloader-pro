import asyncio
import os
from dataclasses import dataclass, field
from typing import Callable, Coroutine, Any

from app.config import settings
from app.services.progress_reporter import ProgressReporter


@dataclass
class JobControl:
    job_id: int
    job_uuid: str
    pause_requested: bool = False
    cancel_requested: bool = False
    task: asyncio.Task[Any] | None = None
    temp_paths: list[str] = field(default_factory=list)


class JobManager:
    def __init__(self, reporter: ProgressReporter) -> None:
        self.reporter = reporter
        self._jobs: dict[str, JobControl] = {}
        self._semaphore = asyncio.Semaphore(max(1, settings.max_concurrent_downloads))

    def get(self, job_uuid: str) -> JobControl | None:
        return self._jobs.get(job_uuid)

    def register(self, job_id: int, job_uuid: str) -> JobControl:
        ctrl = JobControl(job_id=job_id, job_uuid=job_uuid)
        self._jobs[job_uuid] = ctrl
        return ctrl

    def start_background(
        self,
        ctrl: JobControl,
        coro_factory: Callable[[JobControl], Coroutine[Any, Any, None]],
    ) -> None:
        async def _runner() -> None:
            async with self._semaphore:
                try:
                    await coro_factory(ctrl)
                except asyncio.CancelledError:
                    pass
                finally:
                    if ctrl.cancel_requested:
                        for p in ctrl.temp_paths:
                            try:
                                if os.path.exists(p):
                                    os.remove(p)
                            except OSError:
                                pass
                        if os.path.isdir(settings.media_temp_path):
                            for fn in os.listdir(settings.media_temp_path):
                                if fn.startswith(f"{ctrl.job_uuid}."):
                                    try:
                                        os.remove(os.path.join(settings.media_temp_path, fn))
                                    except OSError:
                                        pass
                    if not ctrl.pause_requested:
                        self._jobs.pop(ctrl.job_uuid, None)

        ctrl.task = asyncio.create_task(_runner())

    async def pause(self, job_uuid: str) -> bool:
        ctrl = self._jobs.get(job_uuid)
        if not ctrl:
            return False
        ctrl.pause_requested = True
        return True

    async def cancel(self, job_uuid: str) -> bool:
        ctrl = self._jobs.get(job_uuid)
        if not ctrl:
            return False
        ctrl.cancel_requested = True
        if ctrl.task and not ctrl.task.done():
            ctrl.task.cancel()
        return True

    def active_count(self) -> int:
        return sum(1 for j in self._jobs.values() if j.task and not j.task.done())

    def active_uuids(self) -> set[str]:
        return {u for u, j in self._jobs.items() if j.task and not j.task.done()}
