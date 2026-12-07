import json
import logging
import re
from typing import Any

import httpx
import ollama
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.prompts import get_prompt
from app.schemas import HealthResponse, MRIReport, PreprocessingMetadata


logger = logging.getLogger("brain_mri_llava.inference")


class OllamaConnectionError(RuntimeError):
    """Raised when the Ollama daemon cannot be reached."""


class ModelNotAvailableError(RuntimeError):
    """Raised when the configured Ollama vision model is not installed."""


class InferenceTimeoutError(TimeoutError):
    """Raised when Ollama inference exceeds the configured timeout."""


class ModelResponseError(ValueError):
    """Raised when Ollama returns an empty or malformed non-MRIReport response."""


REQUIRED_REPORT_KEYS = (
    "findings",
    "location",
    "lesion_characteristics",
    "edema",
    "mass_effect",
    "interpretation",
    "uncertainty",
)


def _extract_model_names(list_response: Any) -> list[str]:
    models = getattr(list_response, "models", None)
    if models is None and isinstance(list_response, dict):
        models = list_response.get("models", [])
    names: list[str] = []
    for item in models or []:
        name = getattr(item, "model", None) or getattr(item, "name", None)
        if name is None and isinstance(item, dict):
            name = item.get("model") or item.get("name")
        if name:
            names.append(str(name))
    return names


def _resolve_installed_model(configured_model: str, installed_models: list[str]) -> str | None:
    if configured_model in installed_models:
        return configured_model
    if ":" not in configured_model:
        candidate = f"{configured_model}:latest"
        if candidate in installed_models:
            return candidate
    if configured_model.endswith(":latest"):
        base_name = configured_model[: -len(":latest")]
        if base_name in installed_models:
            return base_name
    return None


def _sanitize_host(host: str) -> str:
    # Strip any embedded userinfo credentials if a URL includes user:pass@host.
    return re.sub(r"://[^/@]+@", "://***@", host)


def _build_client(host: str, timeout_seconds: float) -> ollama.Client:
    return ollama.Client(host=host, timeout=timeout_seconds)


def _close_client(client: Any) -> None:
    inner = getattr(client, "_client", None)
    if inner is not None and hasattr(inner, "close"):
        try:
            inner.close()
        except Exception:
            pass


def check_ollama_health(settings: Settings | None = None) -> HealthResponse:
    cfg = settings or get_settings()
    safe_host = _sanitize_host(cfg.ollama_host)
    client = _build_client(cfg.ollama_host, cfg.ollama_connect_timeout_seconds)

    try:
        try:
            listed = client.list()
            installed = _extract_model_names(listed)
        except (httpx.HTTPError, ConnectionError, OSError, ollama.RequestError, ollama.ResponseError) as exc:
            logger.warning("Ollama health check failed: %s", type(exc).__name__)
            return HealthResponse(
                status="degraded",
                backend_available=True,
                ollama_reachable=False,
                ollama_host=safe_host,
                configured_model=cfg.ollama_model,
                model_installed=False,
                inference_ready=False,
                installed_models=[],
                detail=(
                    f"Backend is running, but Ollama is unreachable at {safe_host}. "
                    "Start the Ollama service before running MRI analysis."
                ),
            )

        matched_model = _resolve_installed_model(cfg.ollama_model, installed)
        if not matched_model:
            return HealthResponse(
                status="degraded",
                backend_available=True,
                ollama_reachable=True,
                ollama_host=safe_host,
                configured_model=cfg.ollama_model,
                model_installed=False,
                inference_ready=False,
                installed_models=installed,
                detail=(
                    f"Ollama is reachable, but required model '{cfg.ollama_model}' is not installed. "
                    f"Install it with: ollama pull {cfg.ollama_model}"
                ),
            )

        try:
            client.show(matched_model)
        except Exception as exc:
            logger.warning("Ollama model verification failed for %s: %s", matched_model, type(exc).__name__)
            return HealthResponse(
                status="degraded",
                backend_available=True,
                ollama_reachable=True,
                ollama_host=safe_host,
                configured_model=matched_model,
                model_installed=True,
                inference_ready=False,
                installed_models=installed,
                detail=f"Model '{matched_model}' was listed by Ollama, but model verification failed.",
            )

        return HealthResponse(
            status="healthy",
            backend_available=True,
            ollama_reachable=True,
            ollama_host=safe_host,
            configured_model=matched_model,
            model_installed=True,
            inference_ready=True,
            installed_models=installed,
            detail=f"Backend, Ollama, and vision model '{matched_model}' are ready for experimental inference.",
        )
    finally:
        _close_client(client)


def _strip_markdown_fences(raw_text: str) -> str:
    text = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", text, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return text


def parse_mri_report_json(raw_output: str | None) -> MRIReport:
    if not raw_output or not raw_output.strip():
        raise ModelResponseError("Model returned an empty response.")

    cleaned = _strip_markdown_fences(raw_output)
    try:
        payload = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        # Attempt to locate a complete top-level JSON object only if text wraps valid JSON.
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            try:
                payload = json.loads(cleaned[start : end + 1])
            except json.JSONDecodeError as inner_exc:
                raise ModelResponseError(
                    f"Model did not return valid JSON ({inner_exc.msg})."
                ) from inner_exc
        else:
            raise ModelResponseError(
                f"Model did not return valid JSON ({exc.msg})."
            ) from exc

    if not isinstance(payload, dict):
        raise ModelResponseError("Model JSON output must be a JSON object.")

    missing = [key for key in REQUIRED_REPORT_KEYS if key not in payload]
    if missing:
        raise ModelResponseError(
            f"Model JSON output is missing required report fields: {', '.join(missing)}."
        )

    try:
        return MRIReport(**{key: payload[key] for key in REQUIRED_REPORT_KEYS})
    except ValidationError as exc:
        raise ModelResponseError(
            f"Model JSON output failed MRIReport schema validation: {exc.errors()[0]['msg']}"
        ) from exc


def _build_inference_prompt(prompt_type: str, preprocessing: PreprocessingMetadata) -> str:
    base_prompt = get_prompt(prompt_type)
    view_context = (
        f"Preprocessed input context: format={preprocessing.input_format}, "
        f"is_3d_volume={preprocessing.is_3d_volume}, "
        f"selected_slices={preprocessing.selected_slices} of {preprocessing.total_slices}. "
        f"Limitation: {preprocessing.slice_limitation_note}"
    )

    schema_instructions = """
Return your response as a single valid JSON object with EXACTLY these seven non-empty string keys:
{
    "findings": "string",
    "location": "string",
    "lesion_characteristics": "string",
    "edema": "string",
    "mass_effect": "string",
    "interpretation": "string",
    "uncertainty": "string"
}

Rules:
- If an aspect cannot be reliably assessed from the provided 2D view(s), write "Not assessable" (do not treat missing visibility as normal/negative).
- Distinguish AI visual observations from verified clinical diagnoses.
- Do not assume a tumour is present and do not infer a tumour grade without validated supporting evidence.
- In "uncertainty", explicitly note image/slice limitations and state that general-purpose LLaVA is an experimental research model, not a validated clinical tool.
- Return raw JSON only without Markdown code fences.
""".strip()

    return f"{base_prompt}\n\n{view_context}\n\n{schema_instructions}"


def _ensure_uncertainty_disclosures(
    report: MRIReport, preprocessing: PreprocessingMetadata
) -> MRIReport:
    uncertainty_text = report.uncertainty.strip()
    additions: list[str] = []

    lowered = uncertainty_text.lower()
    if "experimental" not in lowered and "not a clinical" not in lowered and "research" not in lowered:
        additions.append(
            "Experimental AI-generated research output from general-purpose LLaVA; not a clinically validated diagnostic finding."
        )
    if preprocessing.is_3d_volume and "slice" not in lowered:
        additions.append(preprocessing.slice_limitation_note)

    if additions:
        combined = f"{uncertainty_text} {' '.join(additions)}".strip()
        return report.model_copy(update={"uncertainty": combined})
    return report


def generate_mri_report(
    image_bytes: bytes,
    prompt_type: str,
    preprocessing: PreprocessingMetadata,
    settings: Settings | None = None,
    client: ollama.Client | None = None,
) -> tuple[MRIReport, str, str]:
    """
    Send preprocessed MRI image bytes and a selected research prompt to Ollama LLaVA.
    Returns (validated_report, inference_status, resolved_model_name).
    Raises explicit OllamaConnectionError, ModelNotAvailableError,
    InferenceTimeoutError, or ModelResponseError on failure.
    """
    cfg = settings or get_settings()
    prompt = _build_inference_prompt(prompt_type, preprocessing)

    own_client = client is None
    if own_client:
        health = check_ollama_health(cfg)
        if not health.ollama_reachable:
            raise OllamaConnectionError(health.detail)
        if not health.model_installed or not health.inference_ready:
            raise ModelNotAvailableError(health.detail)
        resolved_model = health.configured_model
        inference_client = _build_client(
            cfg.ollama_host, cfg.ollama_inference_timeout_seconds
        )
    else:
        resolved_model = cfg.ollama_model
        inference_client = client

    logger.info(
        "Starting LLaVA inference: model=%s prompt_type=%s format=%s is_3d=%s",
        resolved_model,
        prompt_type,
        preprocessing.input_format,
        preprocessing.is_3d_volume,
    )

    try:
        try:
            response = inference_client.chat(
                model=resolved_model,
                messages=[
                    {
                        "role": "user",
                        "content": prompt,
                        "images": [image_bytes],
                    }
                ],
                format="json",
                options={
                    "temperature": cfg.ollama_temperature,
                    "num_predict": cfg.ollama_num_predict,
                },
            )
        except httpx.TimeoutException as exc:
            raise InferenceTimeoutError(
                f"LLaVA inference timed out after {cfg.ollama_inference_timeout_seconds:.0f}s."
            ) from exc
        except (httpx.ConnectError, ConnectionError, OSError, ollama.RequestError) as exc:
            raise OllamaConnectionError(
                f"Unable to communicate with Ollama at {_sanitize_host(cfg.ollama_host)}."
            ) from exc
        except ollama.ResponseError as exc:
            msg = str(exc)
            if "not found" in msg.lower():
                raise ModelNotAvailableError(
                    f"Model '{resolved_model}' is not available in Ollama. Install it with: ollama pull {resolved_model}"
                ) from exc
            raise ModelResponseError(f"Ollama returned an error during inference: {msg}") from exc
    finally:
        if own_client:
            _close_client(inference_client)

    raw_output = None
    if hasattr(response, "message"):
        raw_output = getattr(response.message, "content", None)
    elif isinstance(response, dict):
        raw_output = response.get("message", {}).get("content")

    report = parse_mri_report_json(raw_output)
    report = _ensure_uncertainty_disclosures(report, preprocessing)
    return report, "success", resolved_model