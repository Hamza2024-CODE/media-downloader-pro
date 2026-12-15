import os
import tempfile
import pytest

from app.security import SecurityError, sanitize_filename, safe_storage_path, validate_magic_bytes, validate_url_ssrf


def test_ssrf_blocks_localhost_and_private_ips():
    for bad_url in [
        "http://127.0.0.1/video.mp4",
        "http://localhost:8080/test.mp4",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal.mp4",
        "http://192.168.1.10/media.mp3",
        "file:///etc/passwd",
        "ftp://example.com/file.mp4",
        "http://user:pass@example.com/file.mp4",
    ]:
        with pytest.raises(SecurityError):
            validate_url_ssrf(bad_url)


def test_sanitize_filename_removes_traversal():
    assert ".." not in sanitize_filename("../../etc/passwd")
    assert "/" not in sanitize_filename("my/bad:file*name?.mp4")
    assert sanitize_filename("   ") == "media"


def test_safe_storage_path_enforces_uuid_and_root():
    with tempfile.TemporaryDirectory() as tmp:
        path = safe_storage_path(tmp, "123e4567-e89b-12d3-a456-426614174000", "mp4")
        assert path.startswith(os.path.abspath(tmp))
        assert path.endswith("123e4567-e89b-12d3-a456-426614174000.mp4")

        with pytest.raises(ValueError):
            safe_storage_path(tmp, "../evil", "mp4")


def test_validate_magic_bytes_blocks_executables():
    with tempfile.NamedTemporaryFile(delete=False) as tf:
        tf.write(b"MZ\x90\x00executable")
        exe_path = tf.name
    try:
        assert validate_magic_bytes(exe_path) is False
    finally:
        os.remove(exe_path)

    with tempfile.NamedTemporaryFile(delete=False) as tf:
        tf.write(b"\x00\x00\x00\x18ftypmp42")
        mp4_path = tf.name
    try:
        assert validate_magic_bytes(mp4_path) is True
    finally:
        os.remove(mp4_path)
