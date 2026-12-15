import ipaddress
import os
import re
import socket
import uuid
from urllib.parse import urlparse

from app.config import settings


class SecurityError(ValueError):
    """Raised when a URL or file fails security or SSRF validation."""


class PolicyError(ValueError):
    """Raised when a request violates provider, copyright, or DRM policies."""


BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata.google.internal",
    "metadata",
    "169.254.169.254",
}

ALLOWED_VIDEO_CONTAINERS = {"mp4", "webm", "mkv"}
ALLOWED_AUDIO_CONTAINERS = {"mp3", "m4a", "wav", "flac", "opus", "ogg", "aac"}


def _is_forbidden_ip(ip_str: str) -> bool:
    ip_obj = ipaddress.ip_address(ip_str)
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        ip_obj = ip_obj.ipv4_mapped

    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_url_ssrf(url: str) -> str:
    """Validate URL scheme, hostname, and resolved IP addresses against SSRF."""
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() not in {"http", "https"}:
        raise SecurityError("Only HTTP and HTTPS URLs are permitted.")

    if not parsed.netloc or not parsed.hostname:
        raise SecurityError("Invalid URL: missing hostname.")

    if parsed.username or parsed.password:
        raise SecurityError("URLs containing embedded credentials are not permitted.")

    hostname = parsed.hostname.lower().rstrip(".")
    if not settings.allow_localhost_for_tests:
        if hostname in BLOCKED_HOSTNAMES or hostname.endswith(".local") or hostname.endswith(".internal"):
            raise SecurityError(f"Access to internal or reserved host '{hostname}' is blocked.")

        try:
            ip_literal = ipaddress.ip_address(hostname)
            if _is_forbidden_ip(str(ip_literal)):
                raise SecurityError("Access to private, loopback, or reserved IP ranges is blocked.")
        except ValueError:
            pass

        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        try:
            addr_info = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise SecurityError(f"Unable to resolve hostname '{hostname}'.") from exc

        if not addr_info:
            raise SecurityError(f"No DNS records found for hostname '{hostname}'.")

        for item in addr_info:
            resolved_ip = item[4][0]
            if _is_forbidden_ip(resolved_ip):
                raise SecurityError(
                    f"Hostname '{hostname}' resolves to a blocked private or internal IP address."
                )

    return url.strip()


def sanitize_filename(name: str, fallback: str = "media") -> str:
    """Produce a safe display filename without path traversal or control chars."""
    base = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name or fallback)
    base = re.sub(r"\s+", " ", base).strip(" ._")
    if not base:
        base = fallback
    return base[:140]


def safe_storage_path(directory: str, job_uuid: str, extension: str) -> str:
    """Generate a deterministic UUID-based path inside the allowed directory."""
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", extension.lower()) or "bin"
    clean_uuid = str(uuid.UUID(job_uuid))
    os.makedirs(directory, exist_ok=True)
    target = os.path.abspath(os.path.join(directory, f"{clean_uuid}.{clean_ext}"))
    root = os.path.abspath(directory)
    if not target.startswith(root + os.sep):
        raise SecurityError("Resolved storage path escapes storage root.")
    return target


def validate_magic_bytes(file_path: str) -> bool:
    """Verify the file does not start with executable binary headers (ELF, PE/MZ, script shebang)."""
    if not os.path.isfile(file_path):
        return False
    with open(file_path, "rb") as f:
        header = f.read(16)
    if not header:
        return False
    if header.startswith(b"MZ") or header.startswith(b"\x7fELF") or header.startswith(b"#!"):
        return False
    return True
