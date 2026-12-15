# Media Downloader Pro — System Architecture

## 1. High-Level Overview

**Media Downloader Pro** is a multi-service, containerized media acquisition, conversion, and library platform designed around strict security boundaries, asynchronous processing, streaming file delivery, and a responsive multilingual web interface.

```
Browser (React 19 + TypeScript + Vite)
   │
   ▼ HTTP (:8088)
Nginx Reverse Proxy
   ├── /            ──▶ React SPA static bundle (or Vite dev server :5173)
   ├── /api/v1/*    ──▶ Laravel 12 API (PHP 8.3-FPM)
   └── /internal-media/* (internal only via X-Accel-Redirect) ──▶ Shared Storage
                           │
             ┌─────────────┼─────────────┐
             ▼             ▼             ▼
         MySQL 8.4      Redis 7     Laravel Queue Worker
                                         │
                                         ▼ Internal HTTP (:8001, X-Internal-Token)
                                 Python 3.12 Media Engine (FastAPI)
                                  ├── Provider Adapters (Direct HTTP, YouTube, Vimeo, SoundCloud, TikTok, Instagram, Facebook)
                                  ├── SSRF & URL Policy Guard
                                  ├── FFmpeg / FFprobe Pipeline
                                  └── Real-time Progress Reporter ──▶ Redis + Laravel Internal Webhook
```

## 2. Core Design Principles

1. **Compliance & Legal Boundaries**:
   - No DRM circumvention, paywall bypassing, or private credential scraping.
   - Provider-level capability flags and administrator-configurable enable/disable policies (`provider_configs`).
   - Explicit notice when audio transcoding from lossy sources cannot improve original quality.
2. **Defense-in-Depth Security**:
   - Dual-layer SSRF protection (PHP backend + Python media engine) blocking loopback, link-local, multicast, private RFC1918/RFC4193 IP ranges, and non-HTTP(S) schemes before requests and across redirects.
   - Zero shell interpolation: all `ffmpeg`, `ffprobe`, and `yt-dlp` invocations use `subprocess` argument arrays with `shell=False`.
   - UUID-based storage paths outside webroot; streaming downloads via PHP `BinaryFileResponse` / Nginx `X-Accel-Redirect`.
3. **Real Asynchronous Lifecycle**:
   - `queued` → `analyzing` → `downloading` → `converting` → `scanning` → `completed` (or `paused`, `failed`, `cancelled`).
   - Progress, download speed (bytes/sec), ETA (seconds), and byte counters are tracked in Redis and periodically persisted to MySQL.
   - Pause/resume supported for HTTP range-capable direct links and resumable downloads.
4. **Multilingual & Theme Support**:
   - Full `en` (LTR), `fr` (LTR), and `ar` (RTL with `dir="rtl"`) localization.
   - Persistent Dark Navy / Indigo / Electric Blue / Cyan theme and crisp Light theme.
