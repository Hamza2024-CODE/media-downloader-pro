from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    internal_service_token: str = "change-this-internal-service-secret-token-32chars"
    laravel_callback_url: str = "http://nginx/api/v1/internal"
    redis_host: str = "redis"
    redis_port: int = 6379
    media_storage_path: str = "/var/www/storage/media"
    media_temp_path: str = "/var/www/storage/temp"
    max_file_size_mb: int = 2048
    max_concurrent_downloads: int = 3
    clamav_host: str = ""
    clamav_port: int = 3310
    allow_localhost_for_tests: bool = False


settings = Settings()
