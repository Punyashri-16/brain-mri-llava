import axios from 'axios';
import type {
  AnalysisResponse,
  CompatibilityCheck,
  ComparisonSummary,
  Evaluation,
  HealthStatus,
  ImageComparisonResponse,
  PreprocessingMetadata,
  PromptInfo,
  PromptType,
  SampleInfo,
} from '../index';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 320000,
});

interface BackendEvaluation {
  total_fields?: number;
  assessable_fields?: string[];
  non_assessable_fields?: string[];
  completeness_percentage?: number;
  completeness_score?: number;
  uncertainty_provided?: boolean;
  evaluation_note?: string;
}

interface BackendPreprocessing {
  input_format: string;
  original_dimensions: number[];
  processed_dimensions: number[];
  color_mode: string;
  is_3d_volume: boolean;
  orientation_original?: string[] | null;
  orientation_canonical?: string[] | null;
  voxel_spacing_mm?: number[] | null;
  normalization_method: string;
  intensity_window?: Record<string, unknown>;
  slice_selection_method: string;
  selected_slices?: number[];
  total_slices?: number;
  slice_limitation_note: string;
  preprocessing_parameters?: Record<string, unknown>;
}

interface BackendAnalysisResponse {
  status: string;
  prompt_type?: PromptType;
  model_name?: string;
  report?: {
    findings?: string;
    location?: string;
    lesion_characteristics?: string;
    edema?: string;
    mass_effect?: string;
    interpretation?: string;
    uncertainty?: string;
  };
  preprocessing?: BackendPreprocessing;
  inference_time_seconds?: number;
  evaluation?: BackendEvaluation;
  preview_image_base64?: string | null;
  experimental_notice?: string;
  model_limitations?: string;
  disclaimer?: string;
  error?: string;
}

interface BackendPromptCompareResponse {
  status: string;
  total_prompts?: number;
  total_duration_seconds?: number;
  results: BackendAnalysisResponse[];
  error?: string;
}

interface BackendImageCompareResponse {
  status: string;
  prompt_type: PromptType;
  model_name: string;
  total_duration_seconds: number;
  image_a: BackendAnalysisResponse;
  image_b: BackendAnalysisResponse;
  compatibility: {
    compatible_for_direct_visual_comparison: boolean;
    same_input_format: boolean;
    same_original_dimensions: boolean;
    same_dimensionality: boolean;
    same_orientation?: boolean | null;
    same_voxel_spacing?: boolean | null;
    validated_registration: boolean;
    warnings: string[];
    missing_information: string[];
  };
  comparison_summary: {
    field_comparisons: {
      field: string;
      label: string;
      image_a_value: string;
      image_b_value: string;
      image_a_assessable: boolean;
      image_b_assessable: boolean;
      comparison_note: string;
    }[];
    assessable_in_both_count: number;
    non_assessable_fields_a: string[];
    non_assessable_fields_b: string[];
    limitations_and_warnings: string[];
    longitudinal_caution: string;
  };
  disclaimer: string;
}

interface BackendHealthResponse {
  status: 'healthy' | 'degraded' | 'unavailable';
  project?: string;
  backend_available?: boolean;
  ollama_reachable?: boolean;
  ollama_host?: string;
  configured_model?: string;
  model_installed?: boolean;
  inference_ready?: boolean;
  installed_models?: string[];
  detail?: string;
  model_limitations?: string;
}

const normalizeCompleteness = (
  evaluation: BackendEvaluation | undefined
): number => {
  if (!evaluation) return 0;

  if (typeof evaluation.completeness_percentage === 'number') {
    return evaluation.completeness_percentage;
  }

  if (typeof evaluation.completeness_score === 'number') {
    return Math.max(0, Math.min(100, evaluation.completeness_score * 100));
  }

  return 0;
};

const normalizePreprocessing = (
  raw: BackendPreprocessing | undefined
): PreprocessingMetadata => ({
  inputFormat: raw?.input_format ?? 'Unknown',
  originalDimensions: raw?.original_dimensions ?? [],
  processedDimensions: raw?.processed_dimensions ?? [],
  colorMode: raw?.color_mode ?? 'Unknown',
  is3DVolume: raw?.is_3d_volume ?? false,
  orientationOriginal: raw?.orientation_original ?? null,
  orientationCanonical: raw?.orientation_canonical ?? null,
  voxelSpacingMm: raw?.voxel_spacing_mm ?? null,
  normalizationMethod: raw?.normalization_method ?? 'Not reported',
  intensityWindow: raw?.intensity_window ?? {},
  sliceSelectionMethod: raw?.slice_selection_method ?? 'Not reported',
  selectedSlices: raw?.selected_slices ?? [],
  totalSlices: raw?.total_slices ?? 1,
  sliceLimitationNote:
    raw?.slice_limitation_note ??
    'Slice representation limitations were not reported by the backend.',
  preprocessingParameters: raw?.preprocessing_parameters ?? {},
});

const normalizeResponse = (
  data: BackendAnalysisResponse,
  fallbackPrompt: PromptType
): AnalysisResponse => {
  const evaluation: Evaluation = {
    totalFields: data.evaluation?.total_fields ?? 7,
    assessableFields: data.evaluation?.assessable_fields ?? [],
    nonAssessableFields: data.evaluation?.non_assessable_fields ?? [],
    completenessPercentage: normalizeCompleteness(data.evaluation),
    uncertaintyProvided: data.evaluation?.uncertainty_provided ?? false,
    evaluationNote:
      data.evaluation?.evaluation_note ?? 'Structural completeness evaluation.',
  };

  return {
    success: data.status === 'success',
    promptType: data.prompt_type ?? fallbackPrompt,
    modelName: data.model_name ?? 'llava:latest',
    report: {
      observedFindings: data.report?.findings ?? 'Not provided',
      location: data.report?.location ?? 'Not provided',
      lesionCharacteristics:
        data.report?.lesion_characteristics ?? 'Not provided',
      surroundingEdema: data.report?.edema ?? 'Not provided',
      massEffect: data.report?.mass_effect ?? 'Not provided',
      possibleInterpretation: data.report?.interpretation ?? 'Not provided',
      uncertainty: data.report?.uncertainty ?? 'Not provided',
    },
    preprocessing: normalizePreprocessing(data.preprocessing),
    inferenceTimeSeconds: data.inference_time_seconds ?? 0,
    evaluation,
    previewImageBase64: data.preview_image_base64 ?? null,
    experimentalNotice:
      data.experimental_notice ??
      'Experimental AI-generated research result — not a verified clinical finding.',
    modelLimitations:
      data.model_limitations ??
      'General-purpose LLaVA is not a clinically validated diagnostic model.',
    disclaimer:
      data.disclaimer ??
      'Experimental AI-generated research result only. This output is not a clinical diagnosis.',
    error: data.error,
  };
};

export const fetchHealth = async (): Promise<HealthStatus> => {
  try {
    const response = await api.get<BackendHealthResponse>('/health', {
      timeout: 8000,
    });
    const d = response.data;
    return {
      status: d.status ?? 'degraded',
      project: d.project ?? 'Brain MRI Analysis',
      backendAvailable: d.backend_available ?? true,
      ollamaReachable: Boolean(d.ollama_reachable),
      ollamaHost: d.ollama_host ?? 'Unknown',
      configuredModel: d.configured_model ?? 'llava:latest',
      modelInstalled: Boolean(d.model_installed),
      inferenceReady: Boolean(d.inference_ready),
      installedModels: d.installed_models ?? [],
      detail: d.detail ?? 'Health status retrieved.',
      modelLimitations:
        d.model_limitations ??
        'General-purpose LLaVA is not clinically validated for diagnostic use.',
    };
  } catch (error) {
    console.error('Backend health check failed:', error);
    return {
      status: 'unavailable',
      project: 'Brain MRI Analysis',
      backendAvailable: false,
      ollamaReachable: false,
      ollamaHost: 'Unreachable',
      configuredModel: 'Unknown',
      modelInstalled: false,
      inferenceReady: false,
      installedModels: [],
      detail: 'Unable to reach the FastAPI backend server.',
      modelLimitations:
        'General-purpose LLaVA is not clinically validated for diagnostic use.',
    };
  }
};

export const analyzeImage = async (
  imageFile: File,
  promptType: PromptType
): Promise<AnalysisResponse> => {
  const formData = new FormData();
  formData.append('file', imageFile);
  formData.append('prompt_type', promptType);

  const response = await api.post<BackendAnalysisResponse>(
    '/analyze',
    formData
  );

  return normalizeResponse(response.data, promptType);
};

export const compareImages = async (
  fileA: File,
  fileB: File,
  promptType: PromptType
): Promise<ImageComparisonResponse> => {
  const formData = new FormData();
  formData.append('file_a', fileA);
  formData.append('file_b', fileB);
  formData.append('prompt_type', promptType);

  const response = await api.post<BackendImageCompareResponse>(
    '/compare',
    formData,
    { timeout: 420000 }
  );

  const d = response.data;
  const compatibility: CompatibilityCheck = {
    compatibleForDirectVisualComparison:
      d.compatibility.compatible_for_direct_visual_comparison,
    sameInputFormat: d.compatibility.same_input_format,
    sameOriginalDimensions: d.compatibility.same_original_dimensions,
    sameDimensionality: d.compatibility.same_dimensionality,
    sameOrientation: d.compatibility.same_orientation,
    sameVoxelSpacing: d.compatibility.same_voxel_spacing,
    validatedRegistration: d.compatibility.validated_registration,
    warnings: d.compatibility.warnings ?? [],
    missingInformation: d.compatibility.missing_information ?? [],
  };

  const comparisonSummary: ComparisonSummary = {
    fieldComparisons: (d.comparison_summary.field_comparisons ?? []).map(
      (item) => ({
        field: item.field,
        label: item.label,
        imageAValue: item.image_a_value,
        imageBValue: item.image_b_value,
        imageAAssessable: item.image_a_assessable,
        imageBAssessable: item.image_b_assessable,
        comparisonNote: item.comparison_note,
      })
    ),
    assessableInBothCount: d.comparison_summary.assessable_in_both_count ?? 0,
    nonAssessableFieldsA: d.comparison_summary.non_assessable_fields_a ?? [],
    nonAssessableFieldsB: d.comparison_summary.non_assessable_fields_b ?? [],
    limitationsAndWarnings:
      d.comparison_summary.limitations_and_warnings ?? [],
    longitudinalCaution: d.comparison_summary.longitudinal_caution,
  };

  return {
    status: d.status,
    promptType: d.prompt_type,
    modelName: d.model_name,
    totalDurationSeconds: d.total_duration_seconds,
    imageA: normalizeResponse(d.image_a, d.prompt_type),
    imageB: normalizeResponse(d.image_b, d.prompt_type),
    compatibility,
    comparisonSummary,
    disclaimer: d.disclaimer,
  };
};

export const comparePrompts = async (
  imageFile: File
): Promise<AnalysisResponse[]> => {
  const formData = new FormData();
  formData.append('file', imageFile);

  const response = await api.post<BackendPromptCompareResponse>(
    '/compare-prompts',
    formData,
    { timeout: 600000 }
  );

  if (
    response.data.status !== 'success' ||
    !Array.isArray(response.data.results)
  ) {
    throw new Error(
      response.data.error ??
        'The prompt comparison endpoint returned an unexpected response.'
    );
  }

  const expectedPrompts: PromptType[] = [
    'generic',
    'tumor_focused',
    'radiology_guided',
    'safety_aware',
  ];

  return response.data.results.map((item, index) => {
    const fallbackPrompt = expectedPrompts[index] ?? 'generic';
    return normalizeResponse(item, fallbackPrompt);
  });
};

export const fetchPrompts = async (): Promise<{
  prompts: PromptInfo[];
  sharedSafeguards: string;
}> => {
  const response = await api.get<{
    prompts: PromptInfo[];
    shared_safeguards: string;
  }>('/prompts');
  return {
    prompts: response.data.prompts ?? [],
    sharedSafeguards: response.data.shared_safeguards ?? '',
  };
};

export const fetchSamples = async (): Promise<SampleInfo[]> => {
  const response = await api.get<{
    samples: {
      id: string;
      selected_axial_slice?: number | null;
      tumour_pixels_on_selected_slice?: number | null;
      image_resize?: number[] | null;
      available_files?: string[];
      metadata?: Record<string, unknown>;
    }[];
  }>('/samples');

  return (response.data.samples ?? []).map((sample) => ({
    id: sample.id,
    selectedAxialSlice: sample.selected_axial_slice ?? null,
    tumourPixelsOnSelectedSlice:
      sample.tumour_pixels_on_selected_slice ?? null,
    imageResize: sample.image_resize ?? null,
    availableFiles: sample.available_files ?? [],
    metadata: sample.metadata ?? {},
  }));
};

export const getSampleAssetUrl = (sampleId: string, filename: string): string =>
  `${API_BASE_URL}/samples/${encodeURIComponent(sampleId)}/${encodeURIComponent(filename)}`;
