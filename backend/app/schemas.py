from typing import Any
from pydantic import BaseModel, Field, field_validator


EXPERIMENTAL_DISCLAIMER = (
    "Experimental AI-generated research result only. General-purpose LLaVA is "
    "not a clinically validated diagnostic model, and this output must not be "
    "used for clinical diagnosis or treatment decisions."
)

MODEL_LIMITATIONS_NOTE = (
    "General-purpose LLaVA is not trained or validated for clinical neuroradiology. "
    "Inference operates on 2D slice representations only, cannot assess full 3D "
    "volumetric context or clinical history, and may produce incomplete or "
    "inaccurate interpretations."
)


class MRIReport(BaseModel):
    findings: str = Field(..., min_length=1)
    location: str = Field(..., min_length=1)
    lesion_characteristics: str = Field(..., min_length=1)
    edema: str = Field(..., min_length=1)
    mass_effect: str = Field(..., min_length=1)
    interpretation: str = Field(..., min_length=1)
    uncertainty: str = Field(..., min_length=1)

    @field_validator("*", mode="before")
    @classmethod
    def coerce_non_empty_string(cls, value: Any) -> str:
        if value is None:
            raise ValueError("Report field must not be null.")
        text = str(value).strip()
        if not text:
            raise ValueError("Report field must not be empty.")
        return text


class PreprocessingMetadata(BaseModel):
    input_format: str
    original_dimensions: list[int]
    processed_dimensions: list[int]
    color_mode: str
    is_3d_volume: bool
    orientation_original: list[str] | None = None
    orientation_canonical: list[str] | None = None
    voxel_spacing_mm: list[float] | None = None
    normalization_method: str
    intensity_window: dict[str, Any] = Field(default_factory=dict)
    slice_selection_method: str
    selected_slices: list[int] = Field(default_factory=list)
    total_slices: int = 1
    slice_limitation_note: str
    preprocessing_parameters: dict[str, Any] = Field(default_factory=dict)


class AnalysisResponse(BaseModel):
    status: str
    prompt_type: str
    model_name: str
    report: MRIReport
    preprocessing: PreprocessingMetadata
    inference_time_seconds: float = 0.0
    evaluation: dict[str, Any] | None = None
    preview_image_base64: str | None = None
    experimental_notice: str = (
        "Experimental AI-generated research result — not a verified clinical finding."
    )
    model_limitations: str = MODEL_LIMITATIONS_NOTE
    disclaimer: str = EXPERIMENTAL_DISCLAIMER


class PromptComparisonResponse(BaseModel):
    status: str
    model_name: str
    total_prompts: int
    total_duration_seconds: float
    preprocessing: PreprocessingMetadata
    results: list[AnalysisResponse]
    disclaimer: str = EXPERIMENTAL_DISCLAIMER


class CompatibilityCheck(BaseModel):
    compatible_for_direct_visual_comparison: bool
    same_input_format: bool
    same_original_dimensions: bool
    same_dimensionality: bool
    same_orientation: bool | None = None
    same_voxel_spacing: bool | None = None
    validated_registration: bool = False
    warnings: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)


class FieldComparisonItem(BaseModel):
    field: str
    label: str
    image_a_value: str
    image_b_value: str
    image_a_assessable: bool
    image_b_assessable: bool
    comparison_note: str


class ComparisonSummary(BaseModel):
    field_comparisons: list[FieldComparisonItem]
    assessable_in_both_count: int
    non_assessable_fields_a: list[str]
    non_assessable_fields_b: list[str]
    limitations_and_warnings: list[str]
    longitudinal_caution: str


class ImageComparisonResponse(BaseModel):
    status: str
    prompt_type: str
    model_name: str
    total_duration_seconds: float
    image_a: AnalysisResponse
    image_b: AnalysisResponse
    compatibility: CompatibilityCheck
    comparison_summary: ComparisonSummary
    disclaimer: str = EXPERIMENTAL_DISCLAIMER


class HealthResponse(BaseModel):
    status: str
    project: str = "Brain MRI Analysis"
    backend_available: bool = True
    ollama_reachable: bool
    ollama_host: str
    configured_model: str
    model_installed: bool
    inference_ready: bool
    installed_models: list[str] = Field(default_factory=list)
    detail: str
    model_limitations: str = MODEL_LIMITATIONS_NOTE
