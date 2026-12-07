from pathlib import Path
import sys
import unittest

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app
from app.schemas import MRIReport
from app.services.llava_service import check_ollama_health


SAMPLE_PNG = (
    REPO_ROOT / "data" / "processed" / "BraTS2021_00495" / "T1CE_slice.png"
)
SAMPLE_PNG_FLAIR = (
    REPO_ROOT / "data" / "processed" / "BraTS2021_00495" / "FLAIR_slice.png"
)
SAMPLE_NIFTI = (
    REPO_ROOT
    / "data"
    / "dataset"
    / "samples"
    / "BraTS2021_00495"
    / "BraTS2021_00495_t1ce.nii.gz"
)


class TestLiveOllamaIntegration(unittest.TestCase):
    """
    Live integration tests that connect to the local Ollama service and
    execute real LLaVA vision inference against non-identifying BraTS 2021 data.
    """

    def setUp(self):
        self.client = TestClient(app)

    def test_01_live_ollama_health_and_model_availability(self):
        health = check_ollama_health()
        self.assertTrue(health.backend_available)
        self.assertTrue(
            health.ollama_reachable,
            f"Ollama must be running for live integration tests: {health.detail}",
        )
        self.assertTrue(
            health.model_installed,
            f"Configured model must be installed: {health.detail}",
        )
        self.assertTrue(
            health.inference_ready,
            f"Model must be ready for inference: {health.detail}",
        )

        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["inference_ready"])

    def test_02_live_png_inference_with_llava(self):
        if not SAMPLE_PNG.exists():
            self.skipTest(f"Sample PNG not available at {SAMPLE_PNG}")

        with SAMPLE_PNG.open("rb") as f:
            resp = self.client.post(
                "/api/analyze",
                files={"file": ("T1CE_slice.png", f.read(), "image/png")},
                data={"prompt_type": "radiology_guided"},
            )

        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["status"], "success")
        self.assertGreater(data["inference_time_seconds"], 0.0)
        report = MRIReport(**data["report"])
        self.assertTrue(len(report.findings) > 0)
        self.assertTrue(len(report.uncertainty) > 0)
        self.assertEqual(data["preprocessing"]["input_format"], "PNG")

    def test_03_live_nifti_inference_with_llava(self):
        if not SAMPLE_NIFTI.exists():
            self.skipTest(f"Sample NIfTI not available at {SAMPLE_NIFTI}")

        with SAMPLE_NIFTI.open("rb") as f:
            resp = self.client.post(
                "/api/analyze",
                files={"file": ("BraTS2021_00495_t1ce.nii.gz", f.read(), "application/gzip")},
                data={"prompt_type": "safety_aware"},
            )

        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["status"], "success")
        self.assertTrue(data["preprocessing"]["is_3d_volume"])
        self.assertEqual(data["preprocessing"]["orientation_canonical"], ["R", "A", "S"])
        self.assertEqual(len(data["preprocessing"]["selected_slices"]), 3)
        self.assertTrue(data["preview_image_base64"].startswith("data:image/png;base64,"))
        MRIReport(**data["report"])

    def test_04_live_two_image_compare_with_llava(self):
        if not SAMPLE_PNG.exists() or not SAMPLE_PNG_FLAIR.exists():
            self.skipTest("BraTS sample PNG pairs not available")

        resp = self.client.post(
            "/api/compare",
            files={
                "file_a": ("T1CE_slice.png", SAMPLE_PNG.read_bytes(), "image/png"),
                "file_b": ("FLAIR_slice.png", SAMPLE_PNG_FLAIR.read_bytes(), "image/png"),
            },
            data={"prompt_type": "radiology_guided"},
        )

        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["status"], "success")
        MRIReport(**data["image_a"]["report"])
        MRIReport(**data["image_b"]["report"])
        self.assertFalse(data["compatibility"]["validated_registration"])
        self.assertEqual(len(data["comparison_summary"]["field_comparisons"]), 7)


if __name__ == "__main__":
    unittest.main()
