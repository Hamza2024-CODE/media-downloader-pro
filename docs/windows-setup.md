# Windows + XAMPP + Docker Local Development Guide

## Option A: Recommended — Docker Compose Full Stack (PHP 8.3 + MySQL 8.4 + Redis + Python 3.12 + FFmpeg + Nginx)

Because XAMPP on Windows frequently ships with PHP 8.0/8.2 and MariaDB 10.4 (while Laravel 12+/13+ and this platform target PHP 8.3+, MySQL 8+, Redis, Python 3.12, FFmpeg, and yt-dlp), **Docker Desktop** provides the cleanest, reproducible local stack without modifying your XAMPP installation.

1. Ensure **Docker Desktop** is running.
2. Copy `.env.example` to `.env` at the project root:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Build and start all containers:
   ```powershell
   docker compose up -d --build
   ```
4. Generate Laravel's application key, run database migrations, and seed demo roles/users/providers:
   ```powershell
   docker compose exec backend php artisan key:generate
   docker compose exec backend php artisan migrate --seed
   ```
5. Open the application in your browser:
   - **Web App & API Gateway**: `http://localhost:8088`
   - **Media Engine Health**: `http://localhost:8001/health`
   - **MySQL 8.4**: `127.0.0.1:3307` (`mdp_user` / `mdp_secret_password`)
   - **Redis**: `127.0.0.1:6380`

> Note: Ports `8088`, `3307`, and `6380` are deliberately chosen so they do not conflict with XAMPP Apache (`80`) or XAMPP MySQL (`3306`).

---

## Option B: Hybrid Windows + XAMPP + Docker Services

If you want to run the Vite React dev server natively on Windows with hot-reload while running backend/media services in Docker:

1. Start Docker services (`mysql`, `redis`, `media-engine`, `backend`, `worker`, `nginx`):
   ```powershell
   docker compose up -d
   ```
2. Run the React frontend dev server natively with Node 22+:
   ```powershell
   cd frontend
   npm.cmd install
   npm.cmd run dev
   ```
3. Open `http://localhost:5173` (Vite proxies `/api/*` automatically to `http://localhost:8088`).

### Using XAMPP PHP/MySQL Directly (Without Docker for Backend)
If you prefer running Laravel directly on Windows without Docker:
1. Install **PHP 8.3+** (NTS/TS x64) and **Composer 2** (or upgrade XAMPP PHP to 8.3+), and enable extensions: `pdo_mysql`, `mbstring`, `openssl`, `curl`, `intl`, `fileinfo`, `gd`, `zip`, `redis`.
2. In XAMPP Control Panel, start **MySQL** (or install MySQL 8.0+ Community Server) and create database `media_downloader_pro`.
3. Install **Redis for Windows** (or Memurai / WSL2 Redis).
4. Install **Python 3.12+**, **FFmpeg / FFprobe** (`winget install Gyan.FFmpeg`), and create a venv in `media-engine`:
   ```powershell
   cd media-engine
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```
5. Run Laravel API & queue worker in `backend`:
   ```powershell
   cd backend
   php artisan migrate --seed
   php artisan serve --port 8000
   php artisan queue:work redis
   ```

## Troubleshooting

- **PowerShell `npm` script execution disabled**: Use `npm.cmd` instead of `npm`, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **Port 80 or 3306 already in use**: Stop XAMPP Apache/MySQL or keep the default Docker ports (`8088` and `3307`).
- **Media Engine unreachable**: Check `docker compose logs media-engine` and verify `INTERNAL_SERVICE_TOKEN` matches in `.env` and `backend/.env`.
