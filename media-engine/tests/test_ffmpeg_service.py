import os
import tempfile
import pytest

from app.services.clamav_service import ClamAVService
from app.services.ffmpeg_service import FFmpegError, FFmpegService, build_trim_args


@pytest.mark.asyncio
async def test_ffmpeg_generates_and_converts_audio_and_video():
    """Verify FFmpeg and FFprobe execute cleanly with shell=False inside container."""
    with tempfile.TemporaryDirectory() as tmp:
        raw_wav = os.path.join(tmp, "tone.wav")
        mp3_out = os.path.join(tmp, "tone.mp3")
        clipped_mp3 = os.path.join(tmp, "tone_clip.mp3")

        # Generate a 2-second 440Hz sine wave WAV using FFmpeg lavfi
        await FFmpegService.run_with_progress(
            ["ffmpeg", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", raw_wav],
            duration_seconds=2.0,
        )
        assert os.path.isfile(raw_wav)
        assert os.path.getsize(raw_wav) > 0

        # Convert WAV -> MP3
        await FFmpegService.convert_audio(raw_wav, mp3_out, "mp3", bitrate_kbps=192, duration_seconds=2.0)
        assert os.path.isfile(mp3_out)
        assert os.path.getsize(mp3_out) > 0

        # Trim 00:00.5 -> 00:01.5 using FFmpeg
        await FFmpegService.convert_audio(
            raw_wav,
            clipped_mp3,
            "mp3",
            bitrate_kbps=192,
            duration_seconds=2.0,
            trim_start="00:00.5",
            trim_end="00:01.5",
        )
        probe_clip = await FFmpegService.probe(clipped_mp3)
        assert 0.6 <= float(probe_clip["format"]["duration"]) <= 1.4

        # ClamAV fallback scan
        assert await ClamAVService.scan_file(clipped_mp3) in {"magic_bytes_clean", "clamav_clean", "magic_bytes_clean_clamd_unreachable"}

        # Probe MP3 metadata
        probe = await FFmpegService.probe(mp3_out)
        assert probe["format"]["format_name"] == "mp3"
        assert float(probe["format"]["duration"]) >= 1.5


def test_trim_timestamp_validation():
    args, dur = build_trim_args("00:10", "01:00")
    assert args == ["-ss", "10.000", "-to", "60.000"]
    assert dur == 50.0

    with pytest.raises(FFmpegError):
        build_trim_args("01:00", "00:10")
    with pytest.raises(FFmpegError):
        build_trim_args("invalid", "01:00")
