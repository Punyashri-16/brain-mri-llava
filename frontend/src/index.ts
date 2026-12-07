export type PromptType =
  | 'generic'
  | 'tumor_focused'
  | 'radiology_guided'
  | 'safety_aware';

export interface StructuredReport {
  observedFindings: string;
  location: string;
  lesionCharacteristics: string;
  surroundingEdema: string;
  massEffect: string;
  possibleInterpretation: string;
  uncertainty: string;
}

export interface Evaluation {
  totalFields: number;
  assessableFields: string[];
  nonAssessableFields: string[];
  completenessPercentage: number;
  uncertaintyProvided: boolean;
  evaluationNote: string;
}

export interface PreprocessingMetadata {
  inputFormat: string;
  originalDimensions: number[];
  processedDimensions: number[];
  colorMode: string;
  is3DVolume: boolean;
  orientationOriginal?: string[] | null;
  orientationCanonical?: string[] | null;
  voxelSpacingMm?: number[] | null;
  normalizationMethod: string;
  intensityWindow: Record<string, unknown>;
  sliceSelectionMethod: string;
  selectedSlices: number[];
  totalSlices: number;
  sliceLimitationNote: string;
  preprocessingParameters: Record<string, unknown>;
}

export interface AnalysisResponse {
  success: boolean;
  promptType: PromptType;
  modelName: string;
  report: StructuredReport;
  preprocessing: PreprocessingMetadata;
  inferenceTimeSeconds: number;
  evaluation: Evaluation;
  previewImageBase64?: string | null;
  experimentalNotice: string;
  modelLimitations: string;
  disclaimer: string;
  error?: string;
}

export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unavailable';
  project: string;
  backendAvailable: boolean;
  ollamaReachable: boolean;
  ollamaHost: string;
  configuredModel: string;
  modelInstalled: boolean;
  inferenceReady: boolean;
  installedModels: string[];
  detail: string;
  modelLimitations: string;
}

export interface CompatibilityCheck {
  compatibleForDirectVisualComparison: boolean;
  sameInputFormat: boolean;
  sameOriginalDimensions: boolean;
  sameDimensionality: boolean;
  sameOrientation?: boolean | null;
  sameVoxelSpacing?: boolean | null;
  validatedRegistration: boolean;
  warnings: string[];
  missingInformation: string[];
}

export interface FieldComparisonItem {
  field: string;
  label: string;
  imageAValue: string;
  imageBValue: string;
  imageAAssessable: boolean;
  imageBAssessable: boolean;
  comparisonNote: string;
}

export interface ComparisonSummary {
  fieldComparisons: FieldComparisonItem[];
  assessableInBothCount: number;
  nonAssessableFieldsA: string[];
  nonAssessableFieldsB: string[];
  limitationsAndWarnings: string[];
  longitudinalCaution: string;
}

export interface ImageComparisonResponse {
  status: string;
  promptType: PromptType;
  modelName: string;
  totalDurationSeconds: number;
  imageA: AnalysisResponse;
  imageB: AnalysisResponse;
  compatibility: CompatibilityCheck;
  comparisonSummary: ComparisonSummary;
  disclaimer: string;
}

export interface PromptInfo {
  id: PromptType;
  title: string;
  description: string;
  template: string;
}

export interface SampleInfo {
  id: string;
  selectedAxialSlice: number | null;
  tumourPixelsOnSelectedSlice: number | null;
  imageResize: number[] | null;
  availableFiles: string[];
  metadata: Record<string, unknown>;
}
