import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BASE_DIR.parent

# Load environment variables from repo root .env or backend/.env if present.
load_dotenv(REPO_ROOT / ".env")
load_dotenv(BASE_DIR / ".env")


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_float(value: str | None, default: float) -> float:
    if value is None:
        return default
    try:
        parsed = float(value)
        return parsed if parsed > 0 else default
    except ValueError:
        return default


def _parse_int(value: str | None, default: int) -> int:
    if value is None:
        return default
    try:
        parsed = int(value)
        return parsed if parsed > 0 else default
    except ValueError:
        return default


def _parse_cors_origins(value: str | None) -> list[str]:
    if not value:
        return [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ]
    return [origin.strip() for origin in value.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    ollama_host: str
    ollama_model: str
    ollama_connect_timeout_seconds: float
    ollama_inference_timeout_seconds: float
    ollama_temperature: float
    ollama_num_predict: int
    max_image_upload_mb: int
    max_nifti_upload_mb: int
    mri_target_size: int
    cors_origins: list[str]
    samples_dir: Path
    enable_samples_endpoint: bool
    log_level: str


def get_settings() -> Settings:
    default_samples = REPO_ROOT / "data" / "processed"
    samples_dir_env = os.getenv("SAMPLES_DIR")
    samples_dir = Path(samples_dir_env) if samples_dir_env else default_samples

    return Settings(
        ollama_host=os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434").strip(),
        ollama_model=os.getenv("OLLAMA_MODEL", "llava:latest").strip(),
        ollama_connect_timeout_seconds=_parse_float(
            os.getenv("OLLAMA_CONNECT_TIMEOUT_SECONDS"), 5.0
        ),
        ollama_inference_timeout_seconds=_parse_float(
            os.getenv("OLLAMA_INFERENCE_TIMEOUT_SECONDS"), 300.0
        ),
        ollama_temperature=_parse_float(os.getenv("OLLAMA_TEMPERATURE"), 0.1),
        ollama_num_predict=_parse_int(os.getenv("OLLAMA_NUM_PREDICT"), 768),
        max_image_upload_mb=_parse_int(os.getenv("MAX_IMAGE_UPLOAD_MB"), 10),
        max_nifti_upload_mb=_parse_int(os.getenv("MAX_NIFTI_UPLOAD_MB"), 100),
        mri_target_size=_parse_int(os.getenv("MRI_TARGET_SIZE"), 336),
        cors_origins=_parse_cors_origins(os.getenv("CORS_ORIGINS")),
        samples_dir=samples_dir,
        enable_samples_endpoint=_parse_bool(
            os.getenv("ENABLE_SAMPLES_ENDPOINT"), True
        ),
        log_level=os.getenv("LOG_LEVEL", "INFO").strip().upper(),
    )
