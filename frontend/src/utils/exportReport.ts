import type { AnalysisResponse, ImageComparisonResponse } from '../index';

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAnalysisJson(analysis: AnalysisResponse) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  triggerDownload(
    `mri-analysis-${analysis.promptType}-${timestamp}.json`,
    JSON.stringify(analysis, null, 2),
    'application/json;charset=utf-8'
  );
}

export function exportAnalysisMarkdown(analysis: AnalysisResponse) {
  const timestamp = new Date().toISOString();
  const md = [
    '# Brain MRI LLaVA — Experimental AI Research Report',
    '',
    `> **Notice:** ${analysis.experimentalNotice}`,
    `> **Disclaimer:** ${analysis.disclaimer}`,
    '',
    '## Run Metadata',
    `- Generated at: ${timestamp}`,
    `- Model: ${analysis.modelName}`,
    `- Prompt strategy: ${analysis.promptType}`,
    `- Inference time: ${analysis.inferenceTimeSeconds.toFixed(2)} s`,
    `- Input format: ${analysis.preprocessing.inputFormat}`,
    `- Original dimensions: ${analysis.preprocessing.originalDimensions.join(' x ') || 'Unknown'}`,
    `- Processed dimensions: ${analysis.preprocessing.processedDimensions.join(' x ') || 'Unknown'}`,
    `- Slice selection: ${analysis.preprocessing.sliceSelectionMethod}`,
    `- Slice limitation: ${analysis.preprocessing.sliceLimitationNote}`,
    '',
    '## Structured Findings',
    `- **Observed Findings:** ${analysis.report.observedFindings}`,
    `- **Anatomical Location:** ${analysis.report.location}`,
    `- **Lesion Characteristics:** ${analysis.report.lesionCharacteristics}`,
    `- **Edema Assessment:** ${analysis.report.surroundingEdema}`,
    `- **Mass Effect:** ${analysis.report.massEffect}`,
    `- **Cautious Interpretation:** ${analysis.report.possibleInterpretation}`,
    `- **Uncertainty & Limitations:** ${analysis.report.uncertainty}`,
    '',
    '## Structural Evaluation',
    `- Assessable Field Rate: ${analysis.evaluation.completenessPercentage}% (${analysis.evaluation.assessableFields.length}/${analysis.evaluation.totalFields} fields)`,
    `- Note: ${analysis.evaluation.evaluationNote}`,
  ].join('\n');

  const fileStamp = timestamp.replace(/[:.]/g, '-');
  triggerDownload(
    `mri-analysis-${analysis.promptType}-${fileStamp}.md`,
    md,
    'text/markdown;charset=utf-8'
  );
}

export function exportComparisonJson(comparison: ImageComparisonResponse) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  triggerDownload(
    `mri-comparison-${timestamp}.json`,
    JSON.stringify(comparison, null, 2),
    'application/json;charset=utf-8'
  );
}

export function exportComparisonMarkdown(comparison: ImageComparisonResponse) {
  const timestamp = new Date().toISOString();
  const lines = [
    '# Brain MRI LLaVA — Two-Image Experimental Comparison Report',
    '',
    `> **Longitudinal Caution:** ${comparison.comparisonSummary.longitudinalCaution}`,
    `> **Disclaimer:** ${comparison.disclaimer}`,
    '',
    '## Run Metadata',
    `- Generated at: ${timestamp}`,
    `- Model: ${comparison.modelName}`,
    `- Prompt strategy: ${comparison.promptType}`,
    `- Total duration: ${comparison.totalDurationSeconds.toFixed(2)} s`,
    `- Validated spatial registration: ${comparison.compatibility.validatedRegistration ? 'Yes' : 'No'}`,
    '',
    '## Field-by-Field Comparison',
    ...comparison.comparisonSummary.fieldComparisons.flatMap((item) => [
      `### ${item.label}`,
      `- **Scan A:** ${item.imageAValue}`,
      `- **Scan B:** ${item.imageBValue}`,
      `- **Note:** ${item.comparisonNote}`,
      '',
    ]),
    '## Compatibility & Missing Information',
    ...comparison.comparisonSummary.limitationsAndWarnings.map((w) => `- ${w}`),
  ];

  const fileStamp = timestamp.replace(/[:.]/g, '-');
  triggerDownload(
    `mri-comparison-${fileStamp}.md`,
    lines.join('\n'),
    'text/markdown;charset=utf-8'
  );
}
