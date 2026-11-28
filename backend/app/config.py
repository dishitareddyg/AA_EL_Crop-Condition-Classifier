"""Runtime configuration. Every value can be overridden with an AGRI_* env var."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AGRI_", env_file=".env", extra="ignore")

    # --- model -----------------------------------------------------------
    model_dir: Path = REPO_DIR / "model"
    device: str = "cpu"
    torch_threads: int = 0  # 0 = torch default

    # --- storage ---------------------------------------------------------
    data_dir: Path = BACKEND_DIR / "data"
    # Job data (thumbnails, results, metrics) older than this is deleted. 0 = keep forever.
    retention_hours: float = 168.0
    # Un-started staged ZIP uploads are deleted after this many minutes.
    staging_ttl_minutes: float = 60.0

    # --- security --------------------------------------------------------
    # Comma-separated list of allowed browser origins. "*" is permitted for local dev only.
    cors_origins: str = "http://localhost:3000"
    # Optional shared access key. If set, every /api route except /api/health needs X-API-Key.
    api_key: str | None = None

    # --- upload / processing limits -------------------------------------
    max_zip_mb: float = 500.0
    max_uncompressed_mb: float = 2048.0
    max_zip_entries: int = 20000
    max_images_per_batch: int = 5000
    max_image_mb: float = 25.0
    max_image_pixels: int = 40_000_000
    max_compression_ratio: float = 250.0
    max_single_image_mb: float = 15.0
    max_csv_mb: float = 10.0
    max_active_jobs: int = 5
    thumbnail_px: int = 384

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
