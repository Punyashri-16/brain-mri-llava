import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routes.analysis import router as analysis_router
from app.schemas import HealthResponse
from app.services.llava_service import check_ollama_health


settings = get_settings()

logging.basicConfig(
    level=getattr(logging, settings.log_level, logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)

app = FastAPI(
    title="Brain MRI Analysis API",
    description="Experimental radiology-guided explainable brain MRI analysis using LLaVA via Ollama",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def home():
    return {
        "message": "Brain MRI Analysis API is running.",
        "experimental_notice": (
            "Research and educational prototype only. Not a clinically validated diagnostic tool."
        ),
    }


@app.get("/api/health", response_model=HealthResponse)
def health_check():
    return check_ollama_health(get_settings())


app.include_router(analysis_router, prefix="/api")