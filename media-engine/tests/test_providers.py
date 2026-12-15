import pytest
from app.providers.direct_http import _extract_media_or_image_from_html, _is_valid_image_file
from app.providers.registry import resolve_provider
from app.security import PolicyError


def test_provider_resolution_routes_known_domains():
    assert resolve_provider("https://www.youtube.com/watch?v=dQw4w9WgXcQ").name == "youtube"
    assert resolve_provider("https://youtu.be/dQw4w9WgXcQ").name == "youtube"
    assert resolve_provider("https://vimeo.com/123456").name == "vimeo"
    assert resolve_provider("https://soundcloud.com/artist/track").name == "soundcloud"
    assert resolve_provider("https://www.tiktok.com/@user/video/123").name == "tiktok"
    assert resolve_provider("https://cdn.example.com/sample.mp4").name == "direct_http"
    assert resolve_provider("https://images.example.com/photo.png").name == "direct_http"


def test_html_image_extraction_and_magic_header(tmp_path):
    html = """
    <html><head><title>Scenic Photo</title>
    <meta property="og:image" content="/assets/hero.jpg?w=1200" /></head><body></body></html>
    """
    url, title, is_img = _extract_media_or_image_from_html(html, "https://photos.example.com/post/1")
    assert url == "https://photos.example.com/assets/hero.jpg?w=1200"
    assert title == "Scenic Photo"
    assert is_img is True

    png_path = tmp_path / "sample.png"
    png_path.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    assert _is_valid_image_file(str(png_path)) is True

    bad_path = tmp_path / "bad.bin"
    bad_path.write_bytes(b"MZ\x90\x00")
    assert _is_valid_image_file(str(bad_path)) is False


def test_disabled_provider_is_rejected():
    with pytest.raises(PolicyError):
        resolve_provider(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            provider_configs={"youtube": {"is_enabled": False}},
        )
