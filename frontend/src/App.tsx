import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { AnalysisResponse, HealthStatus, PromptInfo } from './index';
import { Workspace } from './components/Workspace';
import { CompareWorkspace } from './components/CompareWorkspace';
import MRIViewer from './components/MRIViewer';
import { fetchHealth, fetchPrompts } from './services/api';
import {
  exportAnalysisJson,
  exportAnalysisMarkdown,
} from './utils/exportReport';

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Cpu,
  Download,
  FileImage,
  FileText,
  FlaskConical,
  GitCompareArrows,
  LayoutDashboard,
  RefreshCw,
  ScanLine,
  Server,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  Zap,
} from 'lucide-react';

type Section =
  | 'overview'
  | 'analysis'
  | 'compare'
  | 'prompts'
  | 'workflow'
  | 'evaluation';

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'analysis', label: 'MRI Analysis', icon: ScanLine },
  { id: 'compare', label: 'Scan Comparison', icon: GitCompareArrows },
  { id: 'prompts', label: 'Prompt Laboratory', icon: FlaskConical },
  { id: 'workflow', label: 'AI Workflow', icon: Workflow },
  { id: 'evaluation', label: 'Evaluation & Limits', icon: ChartNoAxesCombined },
] as const;

const reportFields = [
  { label: 'Observed Findings', key: 'observedFindings' },
  { label: 'Anatomical Location', key: 'location' },
  { label: 'Lesion Characteristics', key: 'lesionCharacteristics' },
  { label: 'Surrounding Edema', key: 'surroundingEdema' },
  { label: 'Mass Effect', key: 'massEffect' },
  { label: 'Possible Interpretation', key: 'possibleInterpretation' },
] as const;

const promptLabels: Record<string, string> = {
  generic: 'Generic',
  tumor_focused: 'Tumor-Focused',
  radiology_guided: 'Radiology-Guided',
  safety_aware: 'Safety-Aware',
};

const INITIAL_HEALTH: HealthStatus = {
  status: 'degraded',
  project: 'Brain MRI Analysis',
  backendAvailable: false,
  ollamaReachable: false,
  ollamaHost: 'Checking...',
  configuredModel: 'llava:latest',
  modelInstalled: false,
  inferenceReady: false,
  installedModels: [],
  detail: 'Checking backend, Ollama, and vision model availability...',
  modelLimitations:
    'General-purpose LLaVA is not a clinically validated diagnostic model.',
};

function StatusCard({
  icon: Icon,
  label,
  value,
  detail,
  color = 'cyan',
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  detail: string;
  color?: 'cyan' | 'teal' | 'violet' | 'amber' | 'red';
}) {
  const colors: Record<string, string> = {
    cyan: 'text-cyan-400 bg-cyan-400/10 border-cyan-400/20',
    teal: 'text-teal-400 bg-teal-400/10 border-teal-400/20',
    violet: 'text-violet-400 bg-violet-400/10 border-violet-400/20',
    amber: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
    red: 'text-red-400 bg-red-400/10 border-red-400/20',
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 hover:border-cyan-400/30 transition-all">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-400">{label}</p>
          <h3 className="text-lg font-semibold mt-2 text-slate-100 truncate">
            {value}
          </h3>
        </div>
        <div className={`p-3 rounded-xl border shrink-0 ${colors[color]}`}>
          <Icon size={20} />
        </div>
      </div>
      <p className="text-xs text-slate-500 mt-4 leading-relaxed">{detail}</p>
    </div>
  );
}

function App() {
  const [activeSection, setActiveSection] = useState<Section>('overview');
  const [health, setHealth] = useState<HealthStatus>(INITIAL_HEALTH);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(true);
  const [reportData, setReportData] = useState<AnalysisResponse | null>(null);
  const [prompts, setPrompts] = useState<PromptInfo[]>([]);
  const [sharedSafeguards, setSharedSafeguards] = useState<string>('');
  const [promptsError, setPromptsError] = useState<string | null>(null);

  const refreshHealth = useCallback(async () => {
    setCheckingHealth(true);
    const status = await fetchHealth();
    setHealth(status);
    setCheckingHealth(false);
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    let cancelled = false;
    const loadPrompts = async () => {
      try {
        const res = await fetchPrompts();
        if (!cancelled) {
          setPrompts(res.prompts);
          setSharedSafeguards(res.sharedSafeguards);
          setPromptsError(null);
        }
      } catch {
        if (!cancelled) {
          setPromptsError(
            'Unable to fetch prompt strategies from backend /api/prompts.'
          );
        }
      }
    };
    loadPrompts();
    return () => {
      cancelled = true;
    };
  }, []);

  const activePage = navigation.find((item) => item.id === activeSection);

  const goToAnalysis = () => setActiveSection('analysis');

  const inferenceBadge = checkingHealth
    ? { dot: 'bg-cyan-400', text: 'Checking Ollama & Model...' }
    : health.inferenceReady
    ? { dot: 'bg-emerald-400', text: `Ready · ${health.configuredModel}` }
    : health.backendAvailable
    ? {
        dot: 'bg-amber-400',
        text: health.ollamaReachable ? 'Model Missing' : 'Ollama Offline',
      }
    : { dot: 'bg-red-400', text: 'Backend Offline' };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex">
      {/* SIDEBAR */}
      <aside className="hidden lg:flex w-[260px] shrink-0 flex-col border-r border-slate-800/80 bg-[#0A1020]">
        <div className="p-6 border-b border-slate-800/70">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-cyan-400/10 border border-cyan-400/30 flex items-center justify-center">
              <BrainCircuit className="text-cyan-400" size={27} />
            </div>

            <div>
              <h1 className="font-bold text-lg tracking-tight">
                brain-mri-llava
              </h1>
              <p className="text-[10px] text-slate-500 tracking-widest uppercase">
                Medical AI Research
              </p>
            </div>
          </div>
        </div>

        <div className="px-4 pt-7">
          <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-semibold px-3 mb-3">
            Workspace
          </p>

          <nav className="space-y-1">
            {navigation.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm transition-all ${
                    active
                      ? 'bg-cyan-400/10 text-cyan-300 border border-cyan-400/20 shadow-[0_0_20px_rgba(34,211,238,0.06)]'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon size={19} />
                  <span className="font-medium">{item.label}</span>
                  {active && <ChevronRight size={15} className="ml-auto" />}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-4">
          <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4">
            <div className="flex items-center gap-2 text-amber-300 text-sm font-medium">
              <ShieldCheck size={17} />
              Experimental Research
            </div>
            <p className="text-xs text-slate-400 leading-relaxed mt-2">
              Outputs are experimental AI-generated research results. Not a
              clinical diagnosis.
            </p>
          </div>

          <p className="text-[10px] text-slate-600 text-center mt-5">
            BRAIN-MRI-LLAVA · RESEARCH BUILD
          </p>
        </div>
      </aside>

      {/* MAIN APPLICATION */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* TOP BAR */}
        <header className="h-[76px] shrink-0 border-b border-slate-800/80 bg-[#0A1020]/90 backdrop-blur-xl flex items-center justify-between px-5 lg:px-8">
          <div>
            <p className="text-xs text-slate-500">
              Research Workstation / {activePage?.label}
            </p>
            <h2 className="text-lg font-semibold mt-1">{activePage?.label}</h2>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={refreshHealth}
              disabled={checkingHealth}
              title="Refresh Ollama and model readiness"
              className="flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/80 px-3.5 py-2 text-xs text-slate-300 hover:border-cyan-500/40 transition"
            >
              <span className={`w-2 h-2 rounded-full ${inferenceBadge.dot}`} />
              <span className="hidden sm:inline">{inferenceBadge.text}</span>
              <RefreshCw
                size={13}
                className={checkingHealth ? 'animate-spin text-cyan-400' : 'text-slate-400'}
              />
            </button>

            <div className="w-10 h-10 rounded-xl border border-cyan-400/20 bg-cyan-400/10 flex items-center justify-center">
              <Activity size={19} className="text-cyan-400" />
            </div>
          </div>
        </header>

        {/* MOBILE NAVIGATION */}
        <div className="lg:hidden flex overflow-x-auto gap-2 px-4 py-3 border-b border-slate-800 bg-[#0A1020]">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id)}
                className={`flex items-center gap-2 shrink-0 px-3 py-2 rounded-lg text-xs ${
                  activeSection === item.id
                    ? 'bg-cyan-400/10 text-cyan-300'
                    : 'text-slate-400 bg-slate-900'
                }`}
              >
                <Icon size={15} />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* CONTENT */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          <motion.div
            key={activeSection}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {/* OVERVIEW */}
            {activeSection === 'overview' && (
              <div className="space-y-7">
                <section className="relative overflow-hidden rounded-3xl border border-cyan-400/20 bg-gradient-to-br from-[#10243A] via-[#0D172B] to-[#10152A] p-7 lg:p-10">
                  <div className="absolute -right-20 -top-32 w-96 h-96 rounded-full bg-cyan-400/10 blur-[100px]" />

                  <div className="relative max-w-3xl">
                    <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 text-xs text-cyan-300">
                      <Zap size={13} />
                      EXPERIMENTAL MULTIMODAL AI RESEARCH
                    </div>

                    <h1 className="text-3xl lg:text-5xl font-bold tracking-tight mt-6 leading-tight">
                      Brain MRI Exploration.
                      <span className="block text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 to-teal-400">
                        Structured LLaVA Analysis.
                      </span>
                    </h1>

                    <p className="text-slate-400 text-sm lg:text-base leading-relaxed mt-5 max-w-xl">
                      An experimental brain MRI research workstation connecting
                      2D/NIfTI preprocessing, Ollama LLaVA vision inference,
                      and structured reporting with explicit uncertainty
                      safeguards.
                    </p>

                    <div className="mt-8 flex flex-wrap gap-3">
                      <button
                        onClick={goToAnalysis}
                        className="inline-flex items-center gap-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 px-6 py-3.5 text-sm font-semibold text-slate-950 transition-all shadow-[0_0_30px_rgba(34,211,238,0.15)]"
                      >
                        Open MRI Analysis
                        <ArrowUpRight size={18} />
                      </button>

                      <button
                        onClick={() => setActiveSection('compare')}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/70 hover:border-violet-400 px-5 py-3.5 text-sm font-semibold text-slate-200 transition"
                      >
                        <GitCompareArrows size={17} className="text-violet-400" />
                        Compare Two Scans
                      </button>
                    </div>
                  </div>
                </section>

                {/* LIVE SYSTEM STATUS */}
                <section>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-lg">
                      Live Inference Readiness
                    </h3>
                    <button
                      type="button"
                      onClick={refreshHealth}
                      className="text-xs text-cyan-400 hover:text-cyan-300"
                    >
                      Re-check status
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <StatusCard
                      icon={Server}
                      label="FastAPI Backend"
                      value={
                        checkingHealth
                          ? 'Checking...'
                          : health.backendAvailable
                          ? 'Available'
                          : 'Offline'
                      }
                      detail={
                        health.backendAvailable
                          ? 'FastAPI server responded to /api/health'
                          : 'Unable to reach FastAPI server'
                      }
                      color={
                        checkingHealth
                          ? 'cyan'
                          : health.backendAvailable
                          ? 'teal'
                          : 'red'
                      }
                    />

                    <StatusCard
                      icon={Cpu}
                      label="Ollama Service"
                      value={
                        checkingHealth
                          ? 'Checking...'
                          : health.ollamaReachable
                          ? 'Reachable'
                          : 'Unreachable'
                      }
                      detail={`Configured host: ${health.ollamaHost}`}
                      color={
                        checkingHealth
                          ? 'cyan'
                          : health.ollamaReachable
                          ? 'teal'
                          : 'amber'
                      }
                    />

                    <StatusCard
                      icon={BrainCircuit}
                      label="LLaVA Model"
                      value={
                        checkingHealth
                          ? 'Checking...'
                          : health.modelInstalled
                          ? health.configuredModel
                          : 'Not Installed'
                      }
                      detail={
                        health.modelInstalled
                          ? 'Model verified in local Ollama registry'
                          : `Required model: ${health.configuredModel}`
                      }
                      color={
                        checkingHealth
                          ? 'cyan'
                          : health.modelInstalled
                          ? 'teal'
                          : 'amber'
                      }
                    />

                    <StatusCard
                      icon={Activity}
                      label="Inference Pipeline"
                      value={
                        checkingHealth
                          ? 'Checking...'
                          : health.inferenceReady
                          ? 'Ready'
                          : 'Not Ready'
                      }
                      detail={health.detail}
                      color={
                        checkingHealth
                          ? 'cyan'
                          : health.inferenceReady
                          ? 'teal'
                          : 'amber'
                      }
                    />
                  </div>
                </section>

                {/* RECENT ACTIVITY */}
                <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                  <div className="flex items-center gap-2">
                    <Clock3 size={18} className="text-cyan-400" />
                    <h3 className="font-semibold">Recent Analysis Activity</h3>
                  </div>

                  {reportData ? (
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">
                          Experimental MRI analysis completed ({reportData.modelName})
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          {promptLabels[reportData.promptType] ||
                            reportData.promptType}{' '}
                          strategy · {reportData.inferenceTimeSeconds.toFixed(2)}s ·{' '}
                          {reportData.preprocessing.inputFormat}
                        </p>
                      </div>
                      <button
                        onClick={goToAnalysis}
                        className="text-xs text-cyan-400 hover:text-cyan-300"
                      >
                        View report →
                      </button>
                    </div>
                  ) : (
                    <div className="text-center py-8">
                      <FileImage
                        size={30}
                        className="text-slate-600 mx-auto"
                      />
                      <p className="text-sm text-slate-400 mt-3">
                        No analysis performed in this session.
                      </p>
                      <button
                        onClick={goToAnalysis}
                        className="text-xs text-cyan-400 mt-3 hover:underline"
                      >
                        Start your first analysis
                      </button>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* MRI ANALYSIS */}
            {activeSection === 'analysis' && (
              <div className="space-y-6">
                <div className="bg-amber-950/20 border border-amber-800/40 rounded-xl p-4 flex gap-3 text-sm text-amber-200">
                  <AlertTriangle size={19} className="shrink-0 text-amber-400" />
                  <p>
                    <strong>Experimental Research Prototype:</strong>{' '}
                    General-purpose LLaVA is not a clinically validated
                    diagnostic model. All outputs are experimental AI-generated
                    research results and must not be used for medical decisions.
                  </p>
                </div>

                {/* PREPROCESSED SAMPLE EXPLORER (DEMO DATA) */}
                <MRIViewer />

                {/* UPLOAD AND RUN REAL LLaVA ANALYSIS */}
                <div className="border-t border-slate-800 pt-6">
                  <Workspace
                    health={health}
                    onReportGenerated={setReportData}
                  />
                </div>

                {reportData && (
                  <section className="rounded-2xl border border-cyan-400/20 bg-slate-900/80 p-5 sm:p-7 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
                      <div>
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="text-teal-400" size={21} />
                          <h3 className="text-lg font-semibold">
                            Experimental AI-Generated Structured Report
                          </h3>
                        </div>
                        <p className="text-xs text-slate-400 mt-2">
                          Model: {reportData.modelName} · Strategy:{' '}
                          {promptLabels[reportData.promptType] ||
                            reportData.promptType}{' '}
                          · Time: {reportData.inferenceTimeSeconds.toFixed(2)}s ·
                          Assessable: {reportData.evaluation.completenessPercentage}%
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => exportAnalysisJson(reportData)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
                        >
                          <Download size={13} />
                          Export JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => exportAnalysisMarkdown(reportData)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
                        >
                          <Download size={13} />
                          Export Markdown
                        </button>
                      </div>
                    </div>

                    {/* Preprocessing Provenance */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 space-y-1.5">
                      <p className="font-semibold text-cyan-300 uppercase tracking-wider text-[10px]">
                        Preprocessing & Spatial Provenance
                      </p>
                      <p>
                        Format: {reportData.preprocessing.inputFormat} · Original:{' '}
                        {reportData.preprocessing.originalDimensions.join('×')} ·
                        Sent to model:{' '}
                        {reportData.preprocessing.processedDimensions.join('×')} ·
                        Normalization: {reportData.preprocessing.normalizationMethod}
                      </p>
                      <p className="text-amber-300/90">
                        {reportData.preprocessing.sliceLimitationNote}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {reportFields.map((field) => (
                        <div
                          key={field.key}
                          className="rounded-xl border border-slate-800 bg-[#0A1020] p-5"
                        >
                          <p className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                            {field.label}
                          </p>
                          <p className="text-sm text-slate-300 leading-relaxed mt-3">
                            {reportData.report[field.key] || 'Not provided.'}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 p-5">
                      <p className="text-xs text-amber-400 font-semibold uppercase tracking-wider">
                        Uncertainty & Limitations
                      </p>
                      <p className="text-sm text-slate-300 mt-3 leading-relaxed">
                        {reportData.report.uncertainty || 'Not provided.'}
                      </p>
                    </div>

                    <p className="text-xs text-slate-400">
                      {reportData.disclaimer}
                    </p>
                  </section>
                )}
              </div>
            )}

            {/* TWO-IMAGE COMPARISON */}
            {activeSection === 'compare' && (
              <CompareWorkspace health={health} />
            )}

            {/* PROMPT LABORATORY */}
            {activeSection === 'prompts' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-bold">Prompt Laboratory</h2>
                  <p className="text-sm text-slate-400 mt-1">
                    Inspect the four active radiology prompting strategies and shared clinical-safety safeguards enforced by the backend.
                  </p>
                </div>

                {promptsError && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200">
                    {promptsError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {prompts.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold text-cyan-300">
                          {item.title}
                        </h3>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          {item.id}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{item.description}</p>
                      <pre className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 leading-relaxed font-mono">
                        {item.template}
                      </pre>
                    </div>
                  ))}
                </div>

                {sharedSafeguards && (
                  <div className="rounded-2xl border border-amber-500/20 bg-amber-950/15 p-5 space-y-2">
                    <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
                      <ShieldAlert size={17} />
                      Shared Mandatory Safeguards Appended to Every Inference Call
                    </div>
                    <pre className="whitespace-pre-wrap text-xs text-slate-300 leading-relaxed font-mono">
                      {sharedSafeguards}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* AI WORKFLOW */}
            {activeSection === 'workflow' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-bold">End-to-End AI Pipeline</h2>
                  <p className="text-sm text-slate-400 mt-1">
                    Architecture implemented across the FastAPI backend, MRI preprocessing pipeline, and Ollama LLaVA runtime.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {[
                    {
                      step: '01 · Upload & Validation',
                      detail:
                        'Accepts 2D PNG/JPEG (≤10 MB) and 3D/4D NIfTI .nii / .nii.gz (≤100 MB). Rejects empty, corrupted, blank, or out-of-bounds files.',
                    },
                    {
                      step: '02 · Reproducible MRI Preprocessing',
                      detail:
                        '2D uploads preserve native 8-bit intensity with aspect-ratio padding to 336×336. NIfTI volumes are reoriented to canonical RAS, clipped (1st–99th percentile), and sampled at 35%, 50%, 65% axial Z-levels.',
                    },
                    {
                      step: '03 · Ollama Availability Check',
                      detail:
                        'Verifies Ollama reachability and model registration before inference. Never substitutes mock reports if Ollama or the model is unavailable.',
                    },
                    {
                      step: '04 · LLaVA Vision Inference',
                      detail:
                        'Sends actual preprocessed PNG bytes and safeguard-enforced JSON schema instructions to Ollama chat API with configurable timeouts.',
                    },
                    {
                      step: '05 · Pydantic Schema Validation',
                      detail:
                        'Parses and validates all seven required MRIReport fields. Rejects malformed or truncated JSON with an explicit 502 error.',
                    },
                    {
                      step: '06 · Comparison & Provenance',
                      detail:
                        'Dual-scan /api/compare runs both scans independently, checks spatial compatibility, and synthesizes a non-longitudinal comparison summary.',
                    },
                  ].map((stage) => (
                    <div
                      key={stage.step}
                      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-2"
                    >
                      <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                        {stage.step}
                      </p>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {stage.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* EVALUATION & LIMITATIONS */}
            {activeSection === 'evaluation' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-bold">
                    Evaluation & Documented Limitations
                  </h2>
                  <p className="text-sm text-slate-400 mt-1">
                    Honest assessment of what structural completeness metrics measure and where general-purpose LLaVA is limited.
                  </p>
                </div>

                {reportData ? (
                  <div className="rounded-2xl border border-cyan-500/20 bg-slate-900/70 p-6 space-y-4">
                    <div className="flex items-center gap-2 text-cyan-300 font-semibold text-sm">
                      <FileText size={17} />
                      Current Session Evaluation ({reportData.promptType})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                      <div className="rounded-xl bg-slate-950/60 p-4">
                        <p className="text-slate-500 uppercase text-[10px]">
                          Assessable Field Rate
                        </p>
                        <p className="text-2xl font-bold text-cyan-300 mt-1">
                          {reportData.evaluation.completenessPercentage}%
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-950/60 p-4">
                        <p className="text-slate-500 uppercase text-[10px]">
                          Assessable Fields
                        </p>
                        <p className="text-sm text-slate-200 mt-2">
                          {reportData.evaluation.assessableFields.join(', ') ||
                            'None'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-950/60 p-4">
                        <p className="text-slate-500 uppercase text-[10px]">
                          Non-Assessable Fields
                        </p>
                        <p className="text-sm text-slate-200 mt-2">
                          {reportData.evaluation.nonAssessableFields.join(
                            ', '
                          ) || 'None'}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-400">
                      {reportData.evaluation.evaluationNote}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
                    Run an MRI analysis in the MRI Analysis tab to inspect live structural evaluation metrics here.
                  </div>
                )}

                <div className="rounded-2xl border border-amber-500/20 bg-amber-950/15 p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-amber-300">
                    Critical Research & Model Limitations
                  </h3>
                  <ul className="list-disc pl-5 space-y-2 text-xs text-slate-300 leading-relaxed">
                    <li>
                      General-purpose LLaVA (7B) is not trained on clinical neuroradiology datasets and is NOT a validated medical diagnostic tool.
                    </li>
                    <li>
                      Vision inference inspects 2D PNG slices or a 3-slice axial montage from 3D NIfTI volumes; pathology outside sampled slices cannot be observed.
                    </li>
                    <li>
                      Assessable Field Rate measures report structural completeness only — it does NOT measure diagnostic accuracy or factual grounding.
                    </li>
                    <li>
                      No accuracy scores are reported without an independently evaluated benchmark dataset. For domain-specialized research, biomedical VLMs (e.g., LLaVA-Med / Med-Flamingo) or dedicated 3D segmentation models (nnU-Net / Swin UNETR) would be required and independently validated.
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </motion.div>

          {/* FOOTER */}
          <footer className="mt-12 border-t border-slate-800/70 pt-5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
            <span>brain-mri-llava · Multimodal AI Research Prototype</span>
            <span>Not clinically validated · Educational & research use only</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

export default App;