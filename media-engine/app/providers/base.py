from abc import ABC, abstractmethod
from typing import Any

from app.schemas import AnalyzeResponse, ProviderCapabilities, StartDownloadRequest
from app.services.job_manager import JobControl
from app.services.progress_reporter import ProgressReporter


class BaseProvider(ABC):
    name: str
    display_name: str
    domains: tuple[str, ...] = ()

    @abstractmethod
    def capabilities(self) -> ProviderCapabilities:
        """Return capability flags for this provider."""

    @abstractmethod
    def can_handle(self, url: str) -> bool:
        """Return True if this provider handles the given URL."""

    @abstractmethod
    async def analyze(self, url: str) -> AnalyzeResponse:
        """Fetch metadata and available formats without bypassing access controls."""

    @abstractmethod
    async def download(
        self,
        req: StartDownloadRequest,
        ctrl: JobControl,
        reporter: ProgressReporter,
    ) -> dict[str, Any]:
        """Download and optionally process media, returning final file metadata."""
