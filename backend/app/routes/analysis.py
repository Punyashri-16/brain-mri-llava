import asyncio
import json
import logging
import time
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import get_settings
from app.prompts import PROMPT_METADATA, PROMPTS, SHARED_SAFEGUARDS, get_prompt
from app.schemas import (
    AnalysisResponse,
    ImageComparisonResponse,
    PromptComparisonResponse,
)
from app.services.comparison import build_comparison_summary, evaluate_compatibility
from app.services.evaluation import evaluate_report
from app.services.llava_service import (
    InferenceTimeoutError,
    ModelNotAvailableError,
    ModelResponseError,
    OllamaConnectionError,
    generate_mri_report,
)
from app.services.mri_preprocessing import (
    MRIFileTooLargeError,
    MRIValidationError,
    PreprocessedMRI,
    preprocess_uploaded_mri,
)


logger = logging.getLogger("brain_mri_llava.routes")
router = APIRouter()

PROMPT_TYPES = [
    "generic",
    "tumor_focused",
    "radiology_guided",
    "safety_aware",
]

ALLOWED_SAMPLE_FILES = {
    "combined_mri.png",
    "T1_slice.png",
    "T1CE_slice.png",
    "T2_slice.png",
    "FLAIR_slice.png",
    "segmentation_mask.png",
    "metadata.json",
    "reference_mask_metrics.json",
}


def _validate_prompt_type(prompt_type: str) -> None:
    try:
        get_prompt(prompt_type)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid prompt_type '{prompt_type}'. Supported values: {', '.join(PROMPT_TYPES)}.",
        ) from exc


async def _read_and_preprocess(upload: UploadFile, label: str = "file") -> PreprocessedMRI:
    settings = get_settings()
    raw_bytes = await upload.read()
    try:
        return await asyncio.to_thread(
            preprocess_uploaded_mri,
            raw_bytes,
            upload.filename,
            settings.max_image_upload_mb,
            settings.max_nifti_upload_mb,
            settings.mri_target_size,
        )
    except MRIFileTooLargeError as exc:
        raise HTTPException(status_code=413, detail=f"{label}: {exc}") from exc
    except MRIValidationError as exc:
        raise HTTPException(status_code=400, detail=f"{label}: {exc}") from exc


def _raise_inference_http_error(exc: Exception) -> None:
    if isinstance(exc, OllamaConnectionError):
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if isinstance(exc, ModelNotAvailableError):
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if isinstance(exc, InferenceTimeoutError):
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    if isinstance(exc, ModelResponseError):
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    logger.exception("Unexpected error during LLaVA inference: %s", type(exc).__name__)
    raise HTTPException(
        status_code=502,
        detail="LLaVA inference failed due to an unexpected backend error.",
    ) from exc


async def _run_single_inference(
    preprocessed: PreprocessedMRI, prompt_type: str
) -> AnalysisResponse:
    start_time = time.perf_counter()
    try:
        report, inference_status, model_name = await asyncio.to_thread(
            generate_mri_report,
            preprocessed.image_bytes,
            prompt_type,
            preprocessed.metadata,
        )
    except Exception as exc:
        _raise_inference_http_error(exc)

    inference_time = round(time.perf_counter() - start_time, 2)
    return AnalysisResponse(
        status=inference_status,
        prompt_type=prompt_type,
        model_name=model_name,
        report=report,
        preprocessing=preprocessed.metadata,
        inference_time_seconds=inference_time,
        evaluation=evaluate_report(report),
        preview_image_base64=preprocessed.preview_base64,
    )


@router.get("/prompts")
def list_prompts():
    return {
        "prompts": [
            {
                "id": key,
                "title": PROMPT_METADATA[key]["title"],
                "description": PROMPT_METADATA[key]["description"],
                "template": PROMPTS[key],
            }
            for key in PROMPT_TYPES
        ],
        "shared_safeguards": SHARED_SAFEGUARDS,
    }


@router.post("/analyze", response_model=AnalysisResponse)
async def analyze_mri(
    file: UploadFile = File(...),
    prompt_type: str = Form("radiology_guided"),
):
    _validate_prompt_type(prompt_type)
    preprocessed = await _read_and_preprocess(file, label="file")
    return await _run_single_inference(preprocessed, prompt_type)


@router.post("/compare", response_model=ImageComparisonResponse)
async def compare_mri_images(
    file_a: UploadFile = File(...),
    file_b: UploadFile = File(...),
    prompt_type: str = Form("radiology_guided"),
):
    """
    Independently preprocess and analyse two uploaded MRI images, then produce
    a grounded side-by-side comparison without fabricating longitudinal change.
    """
    _validate_prompt_type(prompt_type)
    comparison_start = time.perf_counter()

    preprocessed_a = await _read_and_preprocess(file_a, label="file_a")
    preprocessed_b = await _read_and_preprocess(file_b, label="file_b")

    analysis_a = await _run_single_inference(preprocessed_a, prompt_type)
    analysis_b = await _run_single_inference(preprocessed_b, prompt_type)

    compatibility = evaluate_compatibility(
        preprocessed_a.metadata, preprocessed_b.metadata
    )
    summary = build_comparison_summary(analysis_a, analysis_b, compatibility)
    total_duration = round(time.perf_counter() - comparison_start, 2)

    return ImageComparisonResponse(
        status="success",
        prompt_type=prompt_type,
        model_name=analysis_a.model_name,
        total_duration_seconds=total_duration,
        image_a=analysis_a,
        image_b=analysis_b,
        compatibility=compatibility,
        comparison_summary=summary,
    )


@router.post("/compare-prompts", response_model=PromptComparisonResponse)
async def compare_prompts(file: UploadFile = File(...)):
    """
    Run all four prompting strategies sequentially on the same preprocessed MRI image.
    """
    preprocessed = await _read_and_preprocess(file, label="file")
    results: list[AnalysisResponse] = []
    comparison_start = time.perf_counter()

    for prompt_type in PROMPT_TYPES:
        result = await _run_single_inference(preprocessed, prompt_type)
        # Avoid repeating the base64 preview 4 times in prompt-comparison payloads
        if len(results) > 0:
            result = result.model_copy(update={"preview_image_base64": None})
        results.append(result)

    total_duration = round(time.perf_counter() - comparison_start, 2)
    return PromptComparisonResponse(
        status="success",
        model_name=results[0].model_name if results else get_settings().ollama_model,
        total_prompts=len(results),
        total_duration_seconds=total_duration,
        preprocessing=preprocessed.metadata,
        results=results,
    )


@router.get("/samples")
def list_available_samples():
    settings = get_settings()
    if not settings.enable_samples_endpoint or not settings.samples_dir.exists():
        return {"samples": []}

    samples = []
    for entry in sorted(settings.samples_dir.iterdir()):
        if not entry.is_dir():
            continue
        meta_file = entry / "metadata.json"
        if not meta_file.exists():
            continue
        try:
            metadata = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        available_files = [
            name for name in ALLOWED_SAMPLE_FILES if (entry / name).exists()
        ]
        samples.append(
            {
                "id": entry.name,
                "selected_axial_slice": metadata.get("selected_axial_slice"),
                "tumour_pixels_on_selected_slice": metadata.get(
                    "tumour_pixels_on_selected_slice"
                ),
                "image_resize": metadata.get("image_resize"),
                "available_files": available_files,
                "metadata": metadata,
            }
        )

    return {"samples": samples}


@router.get("/samples/{sample_id}/{filename}")
def get_sample_asset(sample_id: str, filename: str):
    settings = get_settings()
    if not settings.enable_samples_endpoint:
        raise HTTPException(status_code=404, detail="Samples endpoint is disabled.")
    if filename not in ALLOWED_SAMPLE_FILES or "/" in sample_id or "\\" in sample_id or ".." in sample_id:
        raise HTTPException(status_code=400, detail="Invalid sample asset request.")

    base = settings.samples_dir.resolve()
    target = (base / sample_id / filename).resolve()
    if not str(target).startswith(str(base)) or not target.is_file():
        raise HTTPException(status_code=404, detail="Sample asset not found.")

    media_type = "application/json" if filename.endswith(".json") else "image/png"
    return FileResponse(path=Path(target), media_type=media_type)
