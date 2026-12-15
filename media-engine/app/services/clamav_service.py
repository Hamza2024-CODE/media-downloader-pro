import asyncio
import os
import struct

from app.config import settings
from app.security import SecurityError, validate_magic_bytes


class ClamAVService:
    @staticmethod
    async def scan_file(file_path: str) -> str:
        """Scan downloaded/converted file via magic bytes and optional clamd INSTREAM TCP protocol."""
        if not validate_magic_bytes(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
            raise SecurityError("File rejected by executable signature scanner.")

        host = settings.clamav_host.strip()
        if not host:
            return "magic_bytes_clean"

        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(host, settings.clamav_port),
                timeout=5.0,
            )
            try:
                writer.write(b"zINSTREAM\0")
                await writer.drain()
                with open(file_path, "rb") as f:
                    while True:
                        chunk = f.read(8192)
                        if not chunk:
                            break
                        writer.write(struct.pack("!I", len(chunk)) + chunk)
                writer.write(struct.pack("!I", 0))
                await writer.drain()

                reply = await asyncio.wait_for(reader.read(1024), timeout=30.0)
                text = reply.decode("utf-8", errors="replace").strip("\x00\r\n ")
                if "FOUND" in text:
                    try:
                        os.remove(file_path)
                    except OSError:
                        pass
                    raise SecurityError(f"ClamAV detected malware in downloaded file: {text}")
                if "OK" in text:
                    return "clamav_clean"
            finally:
                writer.close()
                await writer.wait_closed()
        except SecurityError:
            raise
        except Exception:
            return "magic_bytes_clean_clamd_unreachable"

        return "magic_bytes_clean"
