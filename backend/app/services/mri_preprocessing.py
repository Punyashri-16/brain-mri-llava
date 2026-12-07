import base64
from dataclasses import dataclass
from io import BytesIO
import os
from pathlib import Path
import tempfile
from typing import Any

import nibabel as nib
import numpy as np
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError

from app.schemas import PreprocessingMetadata


SUPPORTED_IMAGE_FORMATS = {"PNG", "JPEG"}
MIN_2D_DIMENSION = 32
MAX_2D_DIMENSION = 4096
MIN_3D_DIMENSION = 16
MAX_3D_DIMENSION = 1024


class MRIValidationError(ValueError):
    """Raised when an uploaded MRI file is invalid, unsupported, or corrupted."""


class MRIFileTooLargeError(ValueError):
    """Raised when an uploaded MRI file exceeds configured size limits."""


@dataclass
class PreprocessedMRI:
    image_bytes: bytes
    preview_base64: str
    metadata: PreprocessingMetadata


def _detect_nifti_suffix(filename: str | None, file_bytes: bytes) -> str | None:
    name = (filename or "").strip().lower()
    is_gzip = len(file_bytes) >= 2 and file_bytes[:2] == b"\x1f\x8b"

    if name.endswith(".nii.gz") or (is_gzip and name.endswith(".gz")):
        return ".nii.gz"
    if name.endswith(".nii"):
        return ".nii"
    if is_gzip and not name:
        return ".nii.gz"
    return None


def _encode_png(image: Image.Image) -> tuple[bytes, str]:
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    png_bytes = buffer.getvalue()
    b64 = base64.b64encode(png_bytes).decode("ascii")
    return png_bytes, f"data:image/png;base64,{b64}"


def _resize_with_padding(image: Image.Image, target_size: int) -> tuple[Image.Image, dict[str, Any]]:
    width, height = image.size
    if width == target_size and height == target_size:
        return image, {"resized": False, "padded": False, "target_size": [target_size, target_size]}

    scale = min(target_size / width, target_size / height)
    new_width = max(1, int(round(width * scale)))
    new_height = max(1, int(round(height * scale)))

    resized = image.resize((new_width, new_height), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (target_size, target_size), (0, 0, 0))
    offset_x = (target_size - new_width) // 2
    offset_y = (target_size - new_height) // 2
    canvas.paste(resized, (offset_x, offset_y))

    return canvas, {
        "resized": True,
        "padded": (new_width != target_size or new_height != target_size),
        "aspect_preserved": True,
        "content_dimensions": [new_width, new_height],
        "target_size": [target_size, target_size],
        "interpolation": "LANCZOS",
    }


def _normalize_array_percentile(
    array: np.ndarray, lower_pct: float = 1.0, upper_pct: float = 99.0
) -> tuple[np.ndarray, float, float]:
    data = array.astype(np.float32)
    if not np.isfinite(data).all():
        finite_mask = np.isfinite(data)
        if not np.any(finite_mask):
            raise MRIValidationError("MRI data contains no finite values.")
        data = np.where(finite_mask, data, 0.0)

    positive = data[data > 0]
    if positive.size == 0:
        raise MRIValidationError("MRI image contains no non-zero brain signal.")

    lower = float(np.percentile(positive, lower_pct))
    upper = float(np.percentile(positive, upper_pct))
    if upper <= lower:
        min_val = float(positive.min())
        max_val = float(positive.max())
        if max_val <= min_val:
            raise MRIValidationError("MRI image has uniform intensity and no structural contrast.")
        lower, upper = min_val, max_val

    clipped = np.clip(data, lower, upper)
    scaled = ((clipped - lower) / (upper - lower)) * 255.0
    scaled[data <= 0] = 0.0
    return scaled.astype(np.uint8), lower, upper


def _preprocess_2d_image(file_bytes: bytes, target_size: int) -> PreprocessedMRI:
    try:
        with Image.open(BytesIO(file_bytes)) as img:
            image_format = img.format
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise MRIValidationError("Invalid or corrupted 2D image file.") from exc

    if image_format not in SUPPORTED_IMAGE_FORMATS:
        raise MRIValidationError(
            "Unsupported image format. Upload PNG, JPEG, or NIfTI (.nii / .nii.gz)."
        )

    with Image.open(BytesIO(file_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        width, height = img.size
        original_mode = img.mode

        if width < MIN_2D_DIMENSION or height < MIN_2D_DIMENSION:
            raise MRIValidationError(
                f"Image dimensions ({width}x{height}) are below the minimum {MIN_2D_DIMENSION}x{MIN_2D_DIMENSION} required for analysis."
            )
        if width > MAX_2D_DIMENSION or height > MAX_2D_DIMENSION:
            raise MRIValidationError(
                f"Image dimensions ({width}x{height}) exceed the maximum supported {MAX_2D_DIMENSION}x{MAX_2D_DIMENSION}."
            )

        arr = np.asarray(img)
        if arr.size == 0 or float(np.std(arr)) < 1e-6:
            raise MRIValidationError("Image has no visual variance (blank or uniform image).")

        if original_mode in {"I;16", "I;16B", "I;16L", "I", "F"}:
            normalized_u8, lower, upper = _normalize_array_percentile(arr)
            rgb_image = Image.fromarray(normalized_u8, mode="L").convert("RGB")
            norm_method = "1st-99th percentile non-zero intensity clipping (16-bit/float source)"
            intensity_window = {"percentile_lower": round(lower, 4), "percentile_upper": round(upper, 4)}
        else:
            rgb_image = img.convert("RGB")
            norm_method = "Preserved native 8-bit intensity values (no destructive re-stretching)"
            intensity_window = {
                "min_pixel": int(arr.min()),
                "max_pixel": int(arr.max()),
            }

    processed_img, resize_params = _resize_with_padding(rgb_image, target_size)
    png_bytes, preview_b64 = _encode_png(processed_img)

    metadata = PreprocessingMetadata(
        input_format=image_format,
        original_dimensions=[width, height],
        processed_dimensions=[processed_img.width, processed_img.height],
        color_mode=original_mode,
        is_3d_volume=False,
        normalization_method=norm_method,
        intensity_window=intensity_window,
        slice_selection_method="Single 2D image provided directly by user",
        selected_slices=[0],
        total_slices=1,
        slice_limitation_note=(
            "Input is a single 2D image slice; surrounding 3D volumetric slices, "
            "acquisition sequence parameters, and multi-planar context are unavailable."
        ),
        preprocessing_parameters={
            **resize_params,
            "output_channels": 3,
        },
    )

    return PreprocessedMRI(
        image_bytes=png_bytes,
        preview_base64=preview_b64,
        metadata=metadata,
    )


def _select_representative_axial_slices(volume_ras: np.ndarray) -> tuple[list[int], int]:
    total_slices = int(volume_ras.shape[2])
    nonzero_per_slice = np.count_nonzero(volume_ras > 0, axis=(0, 1))
    brain_indices = np.flatnonzero(nonzero_per_slice > 0)

    if brain_indices.size == 0:
        raise MRIValidationError("NIfTI volume contains no non-zero brain voxels.")

    z_min = int(brain_indices[0])
    z_max = int(brain_indices[-1])
    span = z_max - z_min

    if span < 2:
        selected = sorted({int(z_min), int(z_max)})
    else:
        fractions = (0.35, 0.50, 0.65)
        raw_indices = [int(round(z_min + f * span)) for f in fractions]
        # Preserve deterministic ordering while removing duplicates on thin volumes.
        selected = list(dict.fromkeys(max(0, min(total_slices - 1, idx)) for idx in raw_indices))

    return selected, total_slices


def _build_multislice_montage(
    volume_u8: np.ndarray, slice_indices: list[int], panel_size: int = 256
) -> Image.Image:
    label_height = 28
    count = len(slice_indices)
    canvas = Image.new("RGB", (panel_size * count, panel_size + label_height), (0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    level_names = {
        0: "Inferior/Lower",
        1: "Mid-Axial",
        2: "Superior/Upper",
    }

    for i, z_idx in enumerate(slice_indices):
        # Rotate 90 deg counter-clockwise for standard radiological axial display (anterior at top)
        axial_slice = np.rot90(volume_u8[:, :, z_idx])
        slice_img = Image.fromarray(axial_slice, mode="L").convert("RGB")
        fitted, _ = _resize_with_padding(slice_img, panel_size)
        x_offset = i * panel_size
        canvas.paste(fitted, (x_offset, label_height))
        level_label = level_names.get(i, f"Level {i + 1}") if count == 3 else f"Slice {i + 1}"
        draw.text((x_offset + 8, 6), f"{level_label} (Z={z_idx})", fill=(220, 235, 245))

    return canvas


def _preprocess_nifti(file_bytes: bytes, suffix: str, target_size: int) -> PreprocessedMRI:
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(file_bytes)
            tmp_path = Path(tmp.name)

        nii_img = nib.load(str(tmp_path))
        original_shape = [int(dim) for dim in nii_img.shape]
        original_orientation = [str(code) for code in nib.aff2axcodes(nii_img.affine)]
        voxel_spacing = [round(float(z), 4) for z in nii_img.header.get_zooms()[:3]]

        if len(original_shape) < 3 or len(original_shape) > 4:
            raise MRIValidationError(
                f"Expected a 3D or 4D NIfTI MRI volume, got {len(original_shape)}D shape {original_shape}."
            )

        if len(original_shape) == 4:
            # Extract first volume deterministically and record that choice.
            data_3d = np.asarray(nii_img.dataobj[..., 0], dtype=np.float32)
            nii_3d = nib.Nifti1Image(data_3d, nii_img.affine)
            volume_note = f"4D NIfTI detected ({original_shape}); extracted volume index 0."
        else:
            nii_3d = nii_img
            volume_note = "3D NIfTI volume."

        if any(dim < MIN_3D_DIMENSION for dim in nii_3d.shape[:3]):
            raise MRIValidationError(
                f"NIfTI volume spatial dimensions {list(nii_3d.shape[:3])} are too small (minimum {MIN_3D_DIMENSION} per axis)."
            )
        if any(dim > MAX_3D_DIMENSION for dim in nii_3d.shape[:3]):
            raise MRIValidationError(
                f"NIfTI volume spatial dimensions {list(nii_3d.shape[:3])} exceed maximum {MAX_3D_DIMENSION} per axis."
            )

        canonical_img = nib.as_closest_canonical(nii_3d)
        canonical_orientation = [str(code) for code in nib.aff2axcodes(canonical_img.affine)]
        canonical_data = np.asarray(canonical_img.dataobj, dtype=np.float32)

        slice_indices, total_slices = _select_representative_axial_slices(canonical_data)
        volume_u8, lower, upper = _normalize_array_percentile(canonical_data)

        montage = _build_multislice_montage(volume_u8, slice_indices, panel_size=max(224, target_size // 2 + 56))
        png_bytes, preview_b64 = _encode_png(montage)

        metadata = PreprocessingMetadata(
            input_format="NIFTI_GZ" if suffix == ".nii.gz" else "NIFTI",
            original_dimensions=original_shape,
            processed_dimensions=[montage.width, montage.height],
            color_mode="Grayscale-Volume->RGB-Montage",
            is_3d_volume=True,
            orientation_original=original_orientation,
            orientation_canonical=canonical_orientation,
            voxel_spacing_mm=voxel_spacing,
            normalization_method="Volume-wide 1st-99th percentile non-zero intensity clipping",
            intensity_window={
                "percentile_lower": round(lower, 4),
                "percentile_upper": round(upper, 4),
            },
            slice_selection_method=(
                "Deterministic multi-slice sampling at 35%, 50%, and 65% of brain-containing "
                "axial Z-range (without ground-truth segmentation mask)"
            ),
            selected_slices=slice_indices,
            total_slices=total_slices,
            slice_limitation_note=(
                f"{volume_note} Only {len(slice_indices)} representative 2D axial slices "
                f"(Z={slice_indices} of {total_slices}) were rendered for vision-model input; "
                "inter-slice pathology outside these levels and full 3D volumetric extent are not visible to LLaVA."
            ),
            preprocessing_parameters={
                "reoriented_to": "".join(canonical_orientation),
                "montage_panel_count": len(slice_indices),
                "montage_dimensions": [montage.width, montage.height],
                "axial_display_rotation": "90deg_ccw",
                "output_channels": 3,
            },
        )

        return PreprocessedMRI(
            image_bytes=png_bytes,
            preview_base64=preview_b64,
            metadata=metadata,
        )
    except MRIValidationError:
        raise
    except Exception as exc:
        raise MRIValidationError(f"Invalid or unreadable NIfTI MRI volume: {exc}") from exc
    finally:
        if tmp_path is not None and tmp_path.exists():
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def preprocess_uploaded_mri(
    file_bytes: bytes,
    filename: str | None,
    max_image_upload_mb: int = 10,
    max_nifti_upload_mb: int = 100,
    target_size: int = 336,
) -> PreprocessedMRI:
    if not file_bytes:
        raise MRIValidationError("Uploaded file is empty.")

    nifti_suffix = _detect_nifti_suffix(filename, file_bytes)
    if nifti_suffix is not None:
        max_bytes = max_nifti_upload_mb * 1024 * 1024
        if len(file_bytes) > max_bytes:
            raise MRIFileTooLargeError(
                f"NIfTI volume exceeds the {max_nifti_upload_mb} MB upload limit."
            )
        return _preprocess_nifti(file_bytes, nifti_suffix, target_size)

    max_bytes = max_image_upload_mb * 1024 * 1024
    if len(file_bytes) > max_bytes:
        raise MRIFileTooLargeError(
            f"Image exceeds the {max_image_upload_mb} MB upload limit."
        )

    return _preprocess_2d_image(file_bytes, target_size)
