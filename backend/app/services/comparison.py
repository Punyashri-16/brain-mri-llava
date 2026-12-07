from app.schemas import (
    AnalysisResponse,
    CompatibilityCheck,
    ComparisonSummary,
    FieldComparisonItem,
    PreprocessingMetadata,
)
from app.services.evaluation import is_not_assessable


FIELD_LABELS: list[tuple[str, str]] = [
    ("findings", "Observed Findings"),
    ("location", "Anatomical Location"),
    ("lesion_characteristics", "Lesion Characteristics"),
    ("edema", "Edema Assessment"),
    ("mass_effect", "Mass Effect"),
    ("interpretation", "Cautious Interpretation"),
    ("uncertainty", "Uncertainty & Limitations"),
]


def evaluate_compatibility(
    meta_a: PreprocessingMetadata, meta_b: PreprocessingMetadata
) -> CompatibilityCheck:
    same_format = meta_a.input_format == meta_b.input_format
    same_dimensions = meta_a.original_dimensions == meta_b.original_dimensions
    same_dimensionality = meta_a.is_3d_volume == meta_b.is_3d_volume

    same_orientation: bool | None = None
    if meta_a.orientation_original and meta_b.orientation_original:
        same_orientation = meta_a.orientation_original == meta_b.orientation_original

    same_voxel_spacing: bool | None = None
    if meta_a.voxel_spacing_mm and meta_b.voxel_spacing_mm:
        same_voxel_spacing = meta_a.voxel_spacing_mm == meta_b.voxel_spacing_mm

    warnings: list[str] = []
    missing_information: list[str] = [
        "No spatial image registration or co-alignment has been performed between Scan A and Scan B.",
        "Clinical metadata (acquisition timestamps, MRI sequence/contrast protocol, scanner parameters, and patient history) is not available.",
    ]

    if not same_dimensionality:
        warnings.append(
            "Dimensionality mismatch: one input is a 2D image and the other is a 3D NIfTI volume."
        )
    if not same_format:
        warnings.append(
            f"Input format differs between Scan A ({meta_a.input_format}) and Scan B ({meta_b.input_format})."
        )
    if not same_dimensions:
        warnings.append(
            f"Original dimensions differ: Scan A is {meta_a.original_dimensions} vs Scan B {meta_b.original_dimensions}."
        )
    if same_orientation is False:
        warnings.append(
            f"Original anatomical orientations differ: Scan A ({meta_a.orientation_original}) vs Scan B ({meta_b.orientation_original}); both were reoriented to canonical RAS for viewing."
        )
    elif same_orientation is None:
        missing_information.append(
            "Anatomical orientation headers are unavailable for one or both 2D image inputs."
        )

    if same_voxel_spacing is False:
        warnings.append(
            f"Voxel spacing differs: Scan A ({meta_a.voxel_spacing_mm} mm) vs Scan B ({meta_b.voxel_spacing_mm} mm)."
        )
    elif same_voxel_spacing is None:
        missing_information.append(
            "Physical voxel spacing (mm) is unavailable for 2D image inputs."
        )

    compatible = same_dimensionality and same_dimensions

    return CompatibilityCheck(
        compatible_for_direct_visual_comparison=compatible,
        same_input_format=same_format,
        same_original_dimensions=same_dimensions,
        same_dimensionality=same_dimensionality,
        same_orientation=same_orientation,
        same_voxel_spacing=same_voxel_spacing,
        validated_registration=False,
        warnings=warnings,
        missing_information=missing_information,
    )


def build_comparison_summary(
    analysis_a: AnalysisResponse,
    analysis_b: AnalysisResponse,
    compatibility: CompatibilityCheck,
) -> ComparisonSummary:
    field_comparisons: list[FieldComparisonItem] = []
    assessable_in_both = 0
    non_assessable_a: list[str] = []
    non_assessable_b: list[str] = []

    for field_key, label in FIELD_LABELS:
        val_a = getattr(analysis_a.report, field_key)
        val_b = getattr(analysis_b.report, field_key)
        ok_a = bool(val_a.strip()) and not is_not_assessable(val_a)
        ok_b = bool(val_b.strip()) and not is_not_assessable(val_b)

        if not ok_a:
            non_assessable_a.append(field_key)
        if not ok_b:
            non_assessable_b.append(field_key)

        if ok_a and ok_b:
            assessable_in_both += 1
            if val_a.strip().lower() == val_b.strip().lower():
                note = "Both independent LLaVA reports produced identical text for this field."
            else:
                note = (
                    "Both independent LLaVA reports provided assessable descriptions; "
                    "textual differences reflect independent 2D model outputs rather than registered volumetric change."
                )
        elif ok_a and not ok_b:
            note = "Reported as assessable in Scan A only; Scan B was marked not assessable."
        elif not ok_a and ok_b:
            note = "Reported as assessable in Scan B only; Scan A was marked not assessable."
        else:
            note = "Not assessable in either Scan A or Scan B."

        field_comparisons.append(
            FieldComparisonItem(
                field=field_key,
                label=label,
                image_a_value=val_a,
                image_b_value=val_b,
                image_a_assessable=ok_a,
                image_b_assessable=ok_b,
                comparison_note=note,
            )
        )

    limitations = list(compatibility.warnings) + list(compatibility.missing_information)
    if non_assessable_a or non_assessable_b:
        limitations.append(
            "One or more fields were not assessable in Scan A and/or Scan B; missing fields are not treated as negative findings."
        )

    return ComparisonSummary(
        field_comparisons=field_comparisons,
        assessable_in_both_count=assessable_in_both,
        non_assessable_fields_a=non_assessable_a,
        non_assessable_fields_b=non_assessable_b,
        limitations_and_warnings=limitations,
        longitudinal_caution=(
            "Experimental side-by-side summary of two independent LLaVA reports. "
            "Do NOT infer longitudinal tumour progression, regression, or treatment response "
            "without validated spatial registration, matched acquisition protocols, and clinical evidence."
        ),
    )
