from io import BytesIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import httpx
import nibabel as nib
import numpy as np
from PIL import Image
from pydantic import ValidationError

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import Settings
from app.main import app
from app.schemas import HealthResponse, MRIReport
from app.services.llava_service import (
    ModelNotAvailableError,
    ModelResponseError,
    OllamaConnectionError,
    check_ollama_health,
    generate_mri_report,
    parse_mri_report_json,
)
from app.services.mri_preprocessing import (
    MRIValidationError,
    preprocess_uploaded_mri,
)


def make_test_png_bytes(width: int = 128, height: int = 128, offset: int = 0) -> bytes:
    arr = np.zeros((height, width), dtype=np.uint8)
    yy, xx = np.ogrid[:height, :width]
    brain_mask = ((xx - width // 2) ** 2 + (yy - height // 2) ** 2) <= (width // 3) ** 2
    arr[brain_mask] = 110
    lesion_mask = ((xx - (width // 2 + 12 + offset)) ** 2 + (yy - height // 2) ** 2) <= 10**2
    arr[lesion_mask] = 220
    img = Image.fromarray(arr, mode="L").convert("RGB")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def make_test_jpeg_bytes(width: int = 128, height: int = 128) -> bytes:
    png_bytes = make_test_png_bytes(width, height)
    with Image.open(BytesIO(png_bytes)) as img:
        buf = BytesIO()
        img.save(buf, format="JPEG")
        return buf.getvalue()


def make_test_nifti_gz_bytes(shape=(48, 48, 36)) -> bytes:
    data = np.zeros(shape, dtype=np.float32)
    cx, cy, cz = shape[0] // 2, shape[1] // 2, shape[2] // 2
    xx, yy, zz = np.ogrid[: shape[0], : shape[1], : shape[2]]
    brain = ((xx - cx) ** 2 + (yy - cy) ** 2 + (zz - cz) ** 2) <= 14**2
    data[brain] = 500.0
    focal = ((xx - (cx + 4)) ** 2 + (yy - cy) ** 2 + (zz - cz) ** 2) <= 4**2
    data[focal] = 1500.0

    # Deliberately store in LPS affine to verify canonical RAS conversion
    affine = np.diag([-1.0, -1.0, 1.0, 1.0])
    img = nib.Nifti1Image(data, affine)
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".nii.gz", delete=False) as tmp:
            tmp_path = Path(tmp.name)
        nib.save(img, str(tmp_path))
        return tmp_path.read_bytes()
    finally:
        if tmp_path and tmp_path.exists():
            os.unlink(tmp_path)


def make_valid_report() -> MRIReport:
    return MRIReport(
        findings="Experimental AI observation: focal hyperintense region in left hemisphere.",
        location="Left frontal region (approximate on 2D slice).",
        lesion_characteristics="Well-circumscribed hyperintense signal without validated histology.",
        edema="Not assessable",
        mass_effect="Not assessable",
        interpretation="Focal signal abnormality requiring independent radiological review.",
        uncertainty=(
            "Experimental AI-generated output from general-purpose LLaVA; single 2D slice limits "
            "assessment and is not clinically validated."
        ),
    )


class TestSchemasAndParsing(unittest.TestCase):
    def test_mri_report_schema_validation(self):
        report = make_valid_report()
        self.assertEqual(report.edema, "Not assessable")

        with self.assertRaises(ValidationError):
            MRIReport(
                findings="",
                location="Frontal",
                lesion_characteristics="Hyperintense",
                edema="Not assessable",
                mass_effect="Not assessable",
                interpretation="Uncertain",
                uncertainty="Limited",
            )

        with self.assertRaises(ValidationError):
            MRIReport(
                findings="Observed",
                location=None,  # type: ignore[arg-type]
                lesion_characteristics="Hyperintense",
                edema="Not assessable",
                mass_effect="Not assessable",
                interpretation="Uncertain",
                uncertainty="Limited",
            )

    def test_parse_malformed_model_response_raises_explicit_error(self):
        with self.assertRaises(ModelResponseError):
            parse_mri_report_json("This is not JSON at all")

        with self.assertRaises(ModelResponseError):
            parse_mri_report_json('{"findings": "truncated string')

        with self.assertRaises(ModelResponseError):
            parse_mri_report_json('{"findings": "only one key"}')

        with self.assertRaises(ModelResponseError):
            parse_mri_report_json("")

    def test_parse_fenced_valid_json(self):
        payload = make_valid_report().model_dump()
        fenced = f"```json\n{json.dumps(payload)}\n```"
        parsed = parse_mri_report_json(fenced)
        self.assertEqual(parsed.location, payload["location"])


class TestPreprocessing(unittest.TestCase):
    def test_png_and_jpeg_preprocessing_records_parameters(self):
        png_res = preprocess_uploaded_mri(make_test_png_bytes(160, 120), "scan.png")
        self.assertEqual(png_res.metadata.input_format, "PNG")
        self.assertEqual(png_res.metadata.original_dimensions, [160, 120])
        self.assertEqual(png_res.metadata.processed_dimensions, [336, 336])
        self.assertFalse(png_res.metadata.is_3d_volume)
        self.assertTrue(png_res.preview_base64.startswith("data:image/png;base64,"))

        jpg_res = preprocess_uploaded_mri(make_test_jpeg_bytes(128, 128), "scan.jpg")
        self.assertEqual(jpg_res.metadata.input_format, "JPEG")
        self.assertEqual(jpg_res.metadata.processed_dimensions, [336, 336])

    def test_nifti_preprocessing_reorients_to_ras_and_selects_multiple_slices(self):
        nii_bytes = make_test_nifti_gz_bytes()
        res = preprocess_uploaded_mri(nii_bytes, "volume.nii.gz")
        self.assertEqual(res.metadata.input_format, "NIFTI_GZ")
        self.assertTrue(res.metadata.is_3d_volume)
        self.assertEqual(res.metadata.orientation_original, ["L", "P", "S"])
        self.assertEqual(res.metadata.orientation_canonical, ["R", "A", "S"])
        self.assertEqual(len(res.metadata.selected_slices), 3)
        self.assertIn("2D axial slices", res.metadata.slice_limitation_note)

    def test_invalid_corrupted_empty_images_raise_validation_error(self):
        with self.assertRaises(MRIValidationError):
            preprocess_uploaded_mri(b"", "empty.png")

        with self.assertRaises(MRIValidationError):
            preprocess_uploaded_mri(b"not-an-image", "corrupt.png")

        tiny = BytesIO()
        Image.new("RGB", (8, 8), (128, 128, 128)).save(tiny, format="PNG")
        with self.assertRaises(MRIValidationError):
            preprocess_uploaded_mri(tiny.getvalue(), "tiny.png")


class TestHealthAndErrorHandling(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_backend_startup_root_endpoint(self):
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("message", data)
        self.assertIn("experimental_notice", data)

    def test_health_distinguishes_ollama_unreachable(self):
        class BrokenClient:
            def list(self):
                raise httpx.ConnectError("connection refused")

        with patch("app.services.llava_service._build_client", return_value=BrokenClient()):
            health = check_ollama_health(
                Settings(
                    ollama_host="http://127.0.0.1:11434",
                    ollama_model="llava:latest",
                    ollama_connect_timeout_seconds=1.0,
                    ollama_inference_timeout_seconds=10.0,
                    ollama_temperature=0.1,
                    ollama_num_predict=512,
                    max_image_upload_mb=10,
                    max_nifti_upload_mb=100,
                    mri_target_size=336,
                    cors_origins=["*"],
                    samples_dir=Path("."),
                    enable_samples_endpoint=False,
                    log_level="INFO",
                )
            )
        self.assertTrue(health.backend_available)
        self.assertFalse(health.ollama_reachable)
        self.assertFalse(health.model_installed)
        self.assertFalse(health.inference_ready)
        self.assertEqual(health.status, "degraded")

    def test_health_distinguishes_missing_model(self):
        class MissingModelClient:
            def list(self):
                return {"models": [{"model": "llama3:latest"}]}

        with patch("app.services.llava_service._build_client", return_value=MissingModelClient()):
            resp = self.client.get("/api/health")

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["backend_available"])
        self.assertTrue(data["ollama_reachable"])
        self.assertFalse(data["model_installed"])
        self.assertFalse(data["inference_ready"])
        self.assertIn("ollama pull", data["detail"])

    def test_health_ready_when_model_verified(self):
        class ReadyClient:
            def list(self):
                return {"models": [{"model": "llava:latest"}]}

            def show(self, model_name):
                return {"modelfile": "llava"}

        with patch("app.services.llava_service._build_client", return_value=ReadyClient()):
            resp = self.client.get("/api/health")

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "healthy")
        self.assertTrue(data["ollama_reachable"])
        self.assertTrue(data["model_installed"])
        self.assertTrue(data["inference_ready"])

    def test_analyze_rejects_invalid_image_and_invalid_prompt(self):
        resp_bad_img = self.client.post(
            "/api/analyze",
            files={"file": ("corrupt.png", b"bad-bytes", "image/png")},
            data={"prompt_type": "radiology_guided"},
        )
        self.assertEqual(resp_bad_img.status_code, 400)

        resp_bad_prompt = self.client.post(
            "/api/analyze",
            files={"file": ("scan.png", make_test_png_bytes(), "image/png")},
            data={"prompt_type": "unknown_prompt"},
        )
        self.assertEqual(resp_bad_prompt.status_code, 400)

    def test_analyze_returns_explicit_503_when_model_missing(self):
        with patch(
            "app.routes.analysis.generate_mri_report",
            side_effect=ModelNotAvailableError(
                "Model 'llava:latest' is not installed. Install with: ollama pull llava:latest"
            ),
        ):
            resp = self.client.post(
                "/api/analyze",
                files={"file": ("scan.png", make_test_png_bytes(), "image/png")},
                data={"prompt_type": "radiology_guided"},
            )
        self.assertEqual(resp.status_code, 503)
        self.assertIn("ollama pull", resp.json()["detail"])

    def test_analyze_returns_explicit_502_on_malformed_model_output(self):
        with patch(
            "app.routes.analysis.generate_mri_report",
            side_effect=ModelResponseError("Model did not return valid JSON."),
        ):
            resp = self.client.post(
                "/api/analyze",
                files={"file": ("scan.png", make_test_png_bytes(), "image/png")},
                data={"prompt_type": "radiology_guided"},
            )
        self.assertEqual(resp.status_code, 502)
        self.assertIn("JSON", resp.json()["detail"])


class TestComparisonUnit(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_compare_requires_two_images(self):
        resp = self.client.post(
            "/api/compare",
            files={"file_a": ("scan_a.png", make_test_png_bytes(), "image/png")},
        )
        self.assertEqual(resp.status_code, 422)

    def test_compare_two_images_detects_incompatibility_and_does_not_fabricate(self):
        report_a = make_valid_report()
        report_b = make_valid_report().model_copy(
            update={
                "findings": "Experimental AI observation: diffuse T2/FLAIR signal alteration.",
                "edema": "Possible perilesional hyperintensity.",
            }
        )

        with patch(
            "app.routes.analysis.generate_mri_report",
            side_effect=[
                (report_a, "success", "llava:latest"),
                (report_b, "success", "llava:latest"),
            ],
        ):
            resp = self.client.post(
                "/api/compare",
                files={
                    "file_a": ("scan_a.png", make_test_png_bytes(128, 128), "image/png"),
                    "file_b": ("scan_b.jpg", make_test_jpeg_bytes(256, 256), "image/jpeg"),
                },
                data={"prompt_type": "radiology_guided"},
            )

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "success")
        self.assertFalse(data["compatibility"]["compatible_for_direct_visual_comparison"])
        self.assertFalse(data["compatibility"]["same_input_format"])
        self.assertFalse(data["compatibility"]["same_original_dimensions"])
        self.assertFalse(data["compatibility"]["validated_registration"])
        self.assertIn(
            "Do NOT infer longitudinal tumour progression",
            data["comparison_summary"]["longitudinal_caution"],
        )
        self.assertEqual(len(data["comparison_summary"]["field_comparisons"]), 7)

    def test_prompts_endpoint_lists_four_strategies(self):
        resp = self.client.get("/api/prompts")
        self.assertEqual(resp.status_code, 200)
        ids = [p["id"] for p in resp.json()["prompts"]]
        self.assertEqual(
            ids, ["generic", "tumor_focused", "radiology_guided", "safety_aware"]
        )


if __name__ == "__main__":
    unittest.main()
