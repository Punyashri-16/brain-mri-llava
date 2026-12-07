import React, { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Download,
  FileImage,
  GitCompareArrows,
  LoaderCircle,
  ShieldAlert,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AnalysisResponse,
  HealthStatus,
  ImageComparisonResponse,
  PromptType,
} from '../index';
import { compareImages } from '../services/api';
import {
  exportComparisonJson,
  exportComparisonMarkdown,
} from '../utils/exportReport';

interface CompareWorkspaceProps {
  health: HealthStatus;
}

const ACCEPTED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.nii', '.nii.gz'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_NIFTI_BYTES = 100 * 1024 * 1024;

function isSupportedMriFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  if (ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return true;
  }
  return ['image/png', 'image/jpeg'].includes(file.type);
}

function isNiftiFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.nii') || lower.endsWith('.nii.gz');
}

function isPreviewableImage(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    ['image/png', 'image/jpeg'].includes(file.type) ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg')
  );
}

function formatSize(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractApiError(err: unknown): string {
  const apiError = err as {
    code?: string;
    response?: { data?: { detail?: string; error?: string; message?: string } };
    message?: string;
  };
  if (apiError.code === 'ECONNABORTED' || apiError.code === 'ETIMEDOUT') {
    return 'Two-image comparison timed out waiting for Ollama inference. Verify Ollama is responsive and try again.';
  }
  return (
    apiError.response?.data?.detail ||
    apiError.response?.data?.error ||
    apiError.response?.data?.message ||
    apiError.message ||
    'Failed to compare the two MRI scans.'
  );
}

const promptOptions: { value: PromptType; label: string }[] = [
  { value: 'radiology_guided', label: 'Radiology-Guided (Recommended)' },
  { value: 'safety_aware', label: 'Safety-Aware' },
  { value: 'tumor_focused', label: 'Tumor-Focused' },
  { value: 'generic', label: 'Generic Analysis' },
];

function ScanDropCard({
  label,
  file,
  previewUrl,
  processedPreview,
  onSelect,
  onClear,
}: {
  label: string;
  file: File | null;
  previewUrl: string | null;
  processedPreview?: string | null;
  onSelect: (file: File) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) onSelect(picked);
    if (inputRef.current) inputRef.current.value = '';
  };

  const displaySrc = processedPreview || previewUrl;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-cyan-300">{label}</h4>
        {file && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
          >
            <X size={14} />
            Clear
          </button>
        )}
      </div>

      <div
        onClick={() => inputRef.current?.click()}
        className="flex min-h-[210px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/50 p-4 text-center transition hover:border-cyan-500/60"
      >
        <input
          ref={inputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.nii,.nii.gz,image/png,image/jpeg"
          onChange={handleChange}
          className="hidden"
        />

        {file ? (
          <div className="w-full space-y-3">
            {displaySrc ? (
              <div className="flex items-center justify-center rounded-lg bg-black/50 p-2">
                <img
                  src={displaySrc}
                  alt={`${label} preview`}
                  className="max-h-[160px] rounded object-contain"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-4 text-xs text-cyan-200">
                3D NIfTI volume selected ({file.name}). A preprocessed axial slice montage preview will appear after inference.
              </div>
            )}
            <div className="flex items-center gap-2 rounded-lg bg-slate-800/70 px-3 py-2 text-left">
              <FileImage size={18} className="shrink-0 text-cyan-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-white">
                  {file.name}
                </p>
                <p className="text-[11px] text-slate-400">
                  {formatSize(file.size)} · {isNiftiFile(file) ? 'NIfTI 3D' : '2D Image'}
                </p>
              </div>
              <CheckCircle2 size={16} className="shrink-0 text-emerald-400" />
            </div>
          </div>
        ) : (
          <>
            <UploadCloud size={28} className="text-cyan-400 mb-3" />
            <p className="text-sm font-medium text-slate-200">
              Select {label}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              PNG, JPEG (≤10 MB) or NIfTI .nii/.nii.gz (≤100 MB)
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function IndividualReportPanel({
  title,
  analysis,
}: {
  title: string;
  analysis: AnalysisResponse;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h4 className="font-semibold text-white">{title}</h4>
          <p className="text-xs text-slate-400 mt-1">
            {analysis.preprocessing.inputFormat} · Original{' '}
            {analysis.preprocessing.originalDimensions.join('×')} ·{' '}
            {analysis.inferenceTimeSeconds.toFixed(2)}s
          </p>
        </div>
        <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-300">
          {analysis.evaluation.completenessPercentage}% assessable
        </span>
      </div>

      <p className="text-[11px] text-amber-300/90 bg-amber-500/5 border border-amber-500/20 rounded-lg p-2.5">
        {analysis.preprocessing.sliceLimitationNote}
      </p>

      <div className="space-y-3 text-xs">
        <div>
          <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
            Findings
          </p>
          <p className="mt-1 text-slate-300 leading-relaxed">
            {analysis.report.observedFindings}
          </p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
            Location
          </p>
          <p className="mt-1 text-slate-300">{analysis.report.location}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
            Lesion Characteristics
          </p>
          <p className="mt-1 text-slate-300">
            {analysis.report.lesionCharacteristics}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
              Edema
            </p>
            <p className="mt-1 text-slate-300">
              {analysis.report.surroundingEdema}
            </p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
              Mass Effect
            </p>
            <p className="mt-1 text-slate-300">{analysis.report.massEffect}</p>
          </div>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wider text-cyan-400 text-[10px]">
            Cautious Interpretation
          </p>
          <p className="mt-1 text-slate-300 leading-relaxed">
            {analysis.report.possibleInterpretation}
          </p>
        </div>
        <div className="rounded-lg border border-amber-500/20 bg-amber-950/20 p-3">
          <p className="font-semibold uppercase tracking-wider text-amber-400 text-[10px]">
            Uncertainty & Limitations
          </p>
          <p className="mt-1 text-slate-300 leading-relaxed">
            {analysis.report.uncertainty}
          </p>
        </div>
      </div>
    </div>
  );
}

export const CompareWorkspace: React.FC<CompareWorkspaceProps> = ({ health }) => {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [previewA, setPreviewA] = useState<string | null>(null);
  const [previewB, setPreviewB] = useState<string | null>(null);
  const [promptType, setPromptType] = useState<PromptType>('radiology_guided');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImageComparisonResponse | null>(null);

  useEffect(() => {
    return () => {
      if (previewA) URL.revokeObjectURL(previewA);
    };
  }, [previewA]);

  useEffect(() => {
    return () => {
      if (previewB) URL.revokeObjectURL(previewB);
    };
  }, [previewB]);

  const validateAndAssign = (
    picked: File,
    setFile: (f: File | null) => void,
    setPreview: (u: string | null) => void
  ) => {
    if (!isSupportedMriFile(picked)) {
      setError(
        'Unsupported format. Please upload PNG, JPEG, or NIfTI (.nii / .nii.gz).'
      );
      return;
    }
    const maxBytes = isNiftiFile(picked) ? MAX_NIFTI_BYTES : MAX_IMAGE_BYTES;
    if (picked.size > maxBytes) {
      setError(
        `File '${picked.name}' exceeds the ${isNiftiFile(picked) ? '100 MB NIfTI' : '10 MB image'} limit.`
      );
      return;
    }

    setError(null);
    setResult(null);
    setFile(picked);
    setPreview(isPreviewableImage(picked) ? URL.createObjectURL(picked) : null);
  };

  const handleRunComparison = async () => {
    if (!fileA || !fileB) {
      setError('Please upload both Scan A and Scan B before running comparison.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await compareImages(fileA, fileB, promptType);
      setResult(response);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">
            <GitCompareArrows size={15} />
            Two-Scan MRI Comparison
          </div>
          <h3 className="text-xl font-bold text-white">
            Independent Dual-Scan Analysis & Side-by-Side Comparison
          </h3>
          <p className="mt-1 text-sm text-slate-400">
            Upload two MRI scans. Each scan is preprocessed and analysed independently by LLaVA, then compared without fabricating longitudinal progression.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ScanDropCard
          label="Scan A (Reference / First Input)"
          file={fileA}
          previewUrl={previewA}
          processedPreview={result?.imageA.previewImageBase64 ?? null}
          onSelect={(f) => validateAndAssign(f, setFileA, setPreviewA)}
          onClear={() => {
            setFileA(null);
            setPreviewA(null);
            setResult(null);
          }}
        />
        <ScanDropCard
          label="Scan B (Second Input)"
          file={fileB}
          previewUrl={previewB}
          processedPreview={result?.imageB.previewImageBase64 ?? null}
          onSelect={(f) => validateAndAssign(f, setFileB, setPreviewB)}
          onClear={() => {
            setFileB(null);
            setPreviewB(null);
            setResult(null);
          }}
        />
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <label
            htmlFor="compare-prompt-select"
            className="text-xs font-medium text-slate-300"
          >
            Prompt Strategy:
          </label>
          <select
            id="compare-prompt-select"
            value={promptType}
            onChange={(e) => setPromptType(e.target.value as PromptType)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            {promptOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleRunComparison}
          disabled={loading || !fileA || !fileB || !health.inferenceReady}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          {loading ? (
            <>
              <LoaderCircle size={18} className="animate-spin" />
              Analysing Both Scans Independently...
            </>
          ) : (
            <>
              <GitCompareArrows size={18} />
              Compare Two MRI Scans
            </>
          )}
        </button>
      </div>

      {!health.inferenceReady && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200">
          <AlertTriangle size={17} className="shrink-0 text-amber-400 mt-0.5" />
          <span>{health.detail}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-xs text-red-200">
          <AlertCircle size={18} className="shrink-0 text-red-400 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-6">
          {/* Longitudinal Caution & Compatibility Banner */}
          <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <ShieldAlert size={18} />
                Compatibility & Non-Longitudinal Safeguards
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs text-slate-300">
                  <Clock3 size={13} />
                  {result.totalDurationSeconds.toFixed(2)}s total
                </span>
                <button
                  type="button"
                  onClick={() => exportComparisonJson(result)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
                >
                  <Download size={13} />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => exportComparisonMarkdown(result)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
                >
                  <Download size={13} />
                  Markdown
                </button>
              </div>
            </div>

            <p className="text-xs text-amber-200 leading-relaxed">
              {result.comparisonSummary.longitudinalCaution}
            </p>

            {result.compatibility.warnings.length > 0 && (
              <div className="rounded-xl border border-red-500/20 bg-red-950/20 p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-red-300">
                  Detected Incompatibilities
                </p>
                <ul className="list-disc pl-4 text-xs text-red-200/90 space-y-1">
                  {result.compatibility.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Missing Context & Limitations
              </p>
              <ul className="list-disc pl-4 text-xs text-slate-400 space-y-1">
                {result.compatibility.missingInformation.map((m, idx) => (
                  <li key={idx}>{m}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Field-by-field comparison table */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
            <h4 className="text-sm font-semibold text-white">
              Structured Field-by-Field Comparison ({result.comparisonSummary.assessableInBothCount}/7 assessable in both)
            </h4>

            <div className="space-y-3">
              {result.comparisonSummary.fieldComparisons.map((row) => (
                <div
                  key={row.field}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                      {row.label}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {row.comparisonNote}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                    <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-3">
                      <p className="text-[10px] uppercase text-slate-500 mb-1">
                        Scan A
                      </p>
                      <p className="text-slate-300 leading-relaxed">
                        {row.imageAValue}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-3">
                      <p className="text-[10px] uppercase text-slate-500 mb-1">
                        Scan B
                      </p>
                      <p className="text-slate-300 leading-relaxed">
                        {row.imageBValue}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Both Individual Reports */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <IndividualReportPanel title="Individual Report — Scan A" analysis={result.imageA} />
            <IndividualReportPanel title="Individual Report — Scan B" analysis={result.imageB} />
          </div>
        </div>
      )}
    </section>
  );
};
