# Brain MRI LLaVA (`brain-mri-llava`)

An experimental, radiology-guided multimodal AI research workstation that connects reproducible Brain MRI preprocessing, local Ollama LLaVA vision inference, structured seven-field reporting, and side-by-side scan comparison.

> **Research & Educational Disclaimer:** General-purpose LLaVA is **not** a clinically validated diagnostic model. All outputs produced by this application are experimental AI-generated research results and must **not** be used for clinical diagnosis, grading, or treatment decisions.

---

## Architecture

```text
MRI Upload (PNG / JPEG / NIfTI .nii / .nii.gz)
   │
   ▼
FastAPI Validation & Reproducible Preprocessing (backend/app/services/mri_preprocessing.py)
   ├─ 2D PNG/JPEG: dimension/integrity check, intensity preservation, aspect-preserving padding (336x336)
   └─ 3D/4D NIfTI: RAS canonicalization, 1st–99th percentile non-zero clipping, 3-slice axial montage (35%/50%/65% Z-span)
   │
   ▼
Ollama Vision Client (backend/app/services/llava_service.py)
   ├─ Health & model availability verification
   └─ LLaVA (`llava:latest`) chat inference with JSON schema & safety safeguards
   │
   ▼
Pydantic Schema Validation (MRIReport) & Structural Completeness Evaluation
   │
   ▼
React + TypeScript + Vite Research Workstation (frontend/src/)
```

---

## Features

- **Real LLaVA Vision Inference**: Connects directly to a local or configured Ollama daemon (`llava:latest`) with configurable host, model name, connection timeout, and inference timeout. No mock report fallbacks in production paths.
- **2D & 3D MRI Support**: Accepts PNG, JPEG, and NIfTI (`.nii`, `.nii.gz`) volumes with reproducible preprocessing and full parameter provenance (`PreprocessingMetadata`).
- **Seven-Field Structured Reporting**: Enforces Pydantic validation over `findings`, `location`, `lesion_characteristics`, `edema`, `mass_effect`, `interpretation`, and `uncertainty`, with medical-safety prompting safeguards.
- **Two-Image MRI Comparison (`POST /api/compare`)**: Independently preprocesses and analyses two uploaded MRI scans, checks dimensionality/format/orientation/voxel-spacing compatibility, flags missing registration/clinical context, and synthesizes a non-longitudinal side-by-side summary.
- **Four-Strategy Prompt Laboratory (`POST /api/compare-prompts`)**: Evaluates `generic`, `tumor_focused`, `radiology_guided`, and `safety_aware` prompting strategies sequentially on the same scan.
- **Honest Health Diagnostics (`GET /api/health`)**: Distinguishes FastAPI availability, Ollama reachability, configured model installation, and actual inference readiness.
- **Frontend Research Workstation**: Includes live model readiness indicators, sample BraTS reference explorer (clearly labeled as `DEMO DATA`), single-scan and dual-scan comparison UIs, error states, and JSON/Markdown report export.

---

## Technology Stack

- **Backend**: Python 3.11+, FastAPI, Uvicorn, Pydantic v2, `ollama`, `nibabel`, `numpy`, `Pillow`, `python-dotenv`, `httpx`
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Axios, Framer Motion, Lucide Icons
- **Vision Model Runtime**: Ollama + `llava:latest`
- **Dataset Scripts**: `nibabel`, `opencv-python`, `numpy`, `Pillow` (`data/scripts/`)

---

## Installation Instructions

### 1. Clone the Repository

```bash
git clone https://github.com/Punyashri-16/brain-mri-llava.git
cd brain-mri-llava
```

### 2. Install & Configure Ollama + LLaVA

1. Install Ollama from [https://ollama.com/download](https://ollama.com/download).
2. Start the Ollama service (or ensure the Ollama desktop/daemon service is running on port `11434`):

```bash
ollama serve
```

3. Pull the LLaVA vision model:

```bash
ollama pull llava:latest
```

4. Verify the model is installed:

```bash
ollama list
```

### 3. Backend Setup

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

pip install -r requirements.txt
```

### 4. Frontend Setup

Requires **Node.js 20+** and **npm**:

```bash
cd frontend
npm install
```

---

## Environment Variables

Copy `.env.example` to `.env` at the repository root (and optionally `frontend/.env.example` to `frontend/.env`):

| Variable | Default | Description |
|---|---|---|
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama server base URL |
| `OLLAMA_MODEL` | `llava:latest` | Vision model name/tag in Ollama |
| `OLLAMA_CONNECT_TIMEOUT_SECONDS` | `5.0` | Timeout for Ollama health/model checks |
| `OLLAMA_INFERENCE_TIMEOUT_SECONDS` | `300.0` | Timeout for LLaVA vision inference requests |
| `OLLAMA_TEMPERATURE` | `0.1` | Sampling temperature |
| `OLLAMA_NUM_PREDICT` | `768` | Max tokens generated per inference call |
| `MAX_IMAGE_UPLOAD_MB` | `10` | Maximum 2D PNG/JPEG upload size in MB |
| `MAX_NIFTI_UPLOAD_MB` | `100` | Maximum `.nii` / `.nii.gz` upload size in MB |
| `MRI_TARGET_SIZE` | `336` | Target spatial size for 2D padded images |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Comma-separated allowed CORS origins |
| `ENABLE_SAMPLES_ENDPOINT` | `true` | Enables `/api/samples` for local `data/processed` demo samples |
| `LOG_LEVEL` | `INFO` | Backend logging level |
| `VITE_API_BASE_URL` | `http://localhost:8000/api` | Frontend API base URL (`frontend/.env`) |

---

## Running the Application

### Start the Backend Server

From `d:\brain-mri-llava\backend` (with `.venv` activated):

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Start the Frontend Dev Server

From `d:\brain-mri-llava\frontend`:

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## API Documentation

### `GET /api/health`
Verifies backend availability, Ollama reachability, model installation, and readiness.

### `GET /api/prompts`
Returns the four prompt strategy definitions (`generic`, `tumor_focused`, `radiology_guided`, `safety_aware`) and shared reporting safeguards.

### `POST /api/analyze`
Multipart form upload:
- `file`: PNG, JPEG, `.nii`, or `.nii.gz`
- `prompt_type`: `generic` | `tumor_focused` | `radiology_guided` | `safety_aware` (default: `radiology_guided`)

Returns validated `MRIReport`, `PreprocessingMetadata`, structural completeness evaluation, inference timing, and preprocessed preview image.

### `POST /api/compare`
Multipart form upload for two-scan comparison:
- `file_a`: First MRI scan (PNG, JPEG, `.nii`, or `.nii.gz`)
- `file_b`: Second MRI scan (PNG, JPEG, `.nii`, or `.nii.gz`)
- `prompt_type`: Prompt strategy applied independently to both scans (default: `radiology_guided`)

Returns both independent `AnalysisResponse` objects, `CompatibilityCheck`, and `ComparisonSummary` without fabricating longitudinal change.

### `POST /api/compare-prompts`
Multipart form upload (`file`) that runs all four prompt strategies sequentially on the same preprocessed scan.

### `GET /api/samples` & `GET /api/samples/{sample_id}/{filename}`
Serves locally preprocessed non-identifying BraTS reference assets from `data/processed/` when present.

---

## Example Usage (cURL)

```bash
# Check backend + Ollama + model readiness
curl http://localhost:8000/api/health

# Analyze a single MRI slice
curl -X POST http://localhost:8000/api/analyze \
  -F "file=@data/processed/BraTS2021_00495/T1CE_slice.png" \
  -F "prompt_type=radiology_guided"

# Compare two MRI scans independently
curl -X POST http://localhost:8000/api/compare \
  -F "file_a=@data/processed/BraTS2021_00495/T1CE_slice.png" \
  -F "file_b=@data/processed/BraTS2021_00495/FLAIR_slice.png" \
  -F "prompt_type=radiology_guided"
```

---

## Testing Instructions

### Backend Unit & API Tests (Isolated)

```bash
python -m unittest -v backend.tests.test_api_unit
```

### Live Ollama + LLaVA Integration Tests

Requires Ollama running locally with `llava:latest` installed and sample BraTS data in `data/processed/BraTS2021_00495/` and `data/dataset/samples/BraTS2021_00495/`:

```bash
python -m unittest -v backend.tests.test_ollama_integration
```

### Frontend TypeScript Check & Production Build

```bash
cd frontend
npm run lint
npm run build
```

---

## Known Limitations

1. **Non-Diagnostic Model**: General-purpose `llava:latest` (7B) is not trained or clinically validated for neuroradiology diagnosis, tumour grading, or clinical decision-making.
2. **2D Slice Representation**: Vision inference inspects 2D slices (or a 3-slice axial montage at 35%, 50%, 65% of brain Z-span for 3D NIfTI volumes); pathology outside sampled planes is not visible to the model.
3. **No Spatial Registration in Comparison**: `POST /api/compare` compares independent reports side-by-side and explicitly warns against inferring longitudinal tumour progression without validated registration and clinical history.
4. **Assessable Field Rate ≠ Accuracy**: Structural completeness checks only verify whether fields contain non-"Not assessable" text; they do not evaluate medical accuracy or factual grounding.
5. **CPU Inference Latency**: Running 7B LLaVA on CPU can take 30–120+ seconds per inference pass.

---

## Future Improvements

- Integrate domain-adapted biomedical multimodal models (e.g., LLaVA-Med) or dedicated 3D segmentation models (nnU-Net / Swin UNETR) and evaluate them on an independently annotated validation cohort.
- Add multi-planar (axial + coronal + sagittal) slice extraction and DICOM series ingestion with header anonymization.
- Implement validated rigid/deformable registration (`ANTsPy` / `SimpleITK`) before longitudinal scan comparison.
- Add automated frontend end-to-end tests (Playwright/Vitest) in CI.
