from typing import Any

from app.providers.base import BaseProvider
from app.providers.direct_http import DirectHttpProvider
from app.providers.ytdlp_provider import YtDlpProvider
from app.security import PolicyError

PROVIDERS: list[BaseProvider] = [
    YtDlpProvider("youtube", "YouTube", ("youtube.com", "youtu.be", "music.youtube.com"), supports_playlists=True),
    YtDlpProvider("vimeo", "Vimeo", ("vimeo.com", "player.vimeo.com"), supports_playlists=True),
    YtDlpProvider("soundcloud", "SoundCloud", ("soundcloud.com", "on.soundcloud.com"), supports_playlists=True),
    YtDlpProvider("tiktok", "TikTok", ("tiktok.com", "vm.tiktok.com"), supports_playlists=False),
    YtDlpProvider("instagram", "Instagram", ("instagram.com", "instagr.am"), supports_playlists=False),
    YtDlpProvider("facebook", "Facebook", ("facebook.com", "fb.watch", "fb.com"), supports_playlists=False),
    DirectHttpProvider(),
]


def resolve_provider(url: str, provider_configs: dict[str, dict[str, Any]] | None = None) -> BaseProvider:
    for provider in PROVIDERS:
        if provider.can_handle(url):
            if provider_configs and provider.name in provider_configs:
                cfg = provider_configs[provider.name]
                if cfg.get("is_enabled") is False:
                    raise PolicyError(f"Provider '{provider.display_name}' is currently disabled by administrator policy.")
            return provider
    raise PolicyError("No supported provider found for this URL.")


def get_provider_by_name(name: str) -> BaseProvider:
    for provider in PROVIDERS:
        if provider.name == name:
            return provider
    raise PolicyError(f"Unknown provider '{name}'.")
