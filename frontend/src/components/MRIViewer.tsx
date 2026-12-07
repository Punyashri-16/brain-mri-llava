import { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Brain,
  Database,
  Image as ImageIcon,
  Layers3,
  Loader2,
} from 'lucide-react';
import type { SampleInfo } from '../index';
import { fetchSamples, getSampleAssetUrl } from '../services/api';

type ViewKey = 'combined' | 'T1' | 'T1CE' | 'T2' | 'FLAIR' | 'mask';

const views: {
  key: ViewKey;
  label: string;
  filename: string;
  description: string;
}[] = [
  {
    key: 'combined',
    label: 'Combined MRI',
    filename: 'combined_mri.png',
    description: 'Four-panel view containing all four MRI modalities.',
  },
  {
    key: 'T1',
    label: 'T1',
    filename: 'T1_slice.png',
    description: 'T1-weighted MRI slice.',
  },
  {
    key: 'T1CE',
    label: 'T1CE',
    filename: 'T1CE_slice.png',
    description: 'T1-weighted contrast-enhanced MRI slice.',
  },
  {
    key: 'T2',
    label: 'T2',
    filename: 'T2_slice.png',
    description: 'T2-weighted MRI slice.',
  },
  {
    key: 'FLAIR',
    label: 'FLAIR',
    filename: 'FLAIR_slice.png',
    description: 'Fluid-attenuated inversion recovery MRI slice.',
  },
  {
    key: 'mask',
    label: 'Ground Truth Mask',
    filename: 'segmentation_mask.png',
    description: 'Dataset-provided segmentation mask, not an AI prediction.',
  },
];

const labelDescriptions = [
  { value: 0, label: 'Background' },
  { value: 1, label: 'Necrotic / non-enhancing tumour core' },
  { value: 2, label: 'Peritumoral edema' },
  { value: 4, label: 'Enhancing tumour' },
];

function displayMetadataValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function MRIViewer() {
  const [samples, setSamples] = useState<SampleInfo[]>([]);
  const [loadingSamples, setLoadingSamples] = useState(true);
  const [samplesError, setSamplesError] = useState<string | null>(null);
  const [selectedPatient, setSelectedPatient] = useState<string>('');
  const [activeView, setActiveView] = useState<ViewKey>('combined');
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadSamples = async () => {
      setLoadingSamples(true);
      setSamplesError(null);
      try {
        const list = await fetchSamples();
        if (!cancelled) {
          setSamples(list);
          if (list.length > 0) {
            setSelectedPatient(list[0].id);
          }
        }
      } catch {
        if (!cancelled) {
          setSamplesError(
            'Unable to load local preprocessed samples from the backend.'
          );
        }
      } finally {
        if (!cancelled) setLoadingSamples(false);
      }
    };

    loadSamples();
    return () => {
      cancelled = true;
    };
  }, []);

  const currentSample =
    samples.find((sample) => sample.id === selectedPatient) ?? samples[0];

  const selectedView = views.find((view) => view.key === activeView)!;

  const imageUrl = currentSample
    ? getSampleAssetUrl(currentSample.id, selectedView.filename)
    : '';

  const metadataEntries = currentSample
    ? Object.entries(currentSample.metadata).filter(
        ([, value]) => value !== null && value !== undefined
      )
    : [];

  if (loadingSamples) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
        <Loader2 size={16} className="animate-spin text-cyan-400" />
        Checking for local BraTS demo samples...
      </div>
    );
  }

  if (samplesError || samples.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        <div className="flex items-center gap-2 text-amber-300 font-semibold mb-1">
          <Database size={16} />
          DEMO DATA — Preprocessed Sample Viewer
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          {samplesError ||
            'No local preprocessed BraTS samples were found in data/processed/. You can still upload any PNG, JPEG, or NIfTI (.nii / .nii.gz) scan directly below.'}
        </p>
      </div>
    );
  }

  return (
    <section className="space-y-6 text-slate-100">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
            <Activity size={15} />
            DEMO DATA · Preprocessed Dataset Explorer
          </div>

          <h2 className="text-2xl font-bold tracking-tight">
            MRI Sample Viewer (BraTS Reference Data)
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Inspect locally preprocessed BraTS 2021 reference slices. These are dataset reference assets, not AI-generated results.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start rounded-full border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-300">
          <span className="h-2 w-2 rounded-full bg-cyan-400" />
          DEMO DATA: {currentSample.id}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-4 flex items-center gap-2">
          <Database size={17} className="text-cyan-400" />
          <h3 className="text-sm font-semibold">
            Available Local Samples ({samples.length})
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {samples.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => {
                setSelectedPatient(sample.id);
                setActiveView('combined');
                setImageError(false);
              }}
              className={`rounded-xl border p-4 text-left transition ${
                currentSample.id === sample.id
                  ? 'border-cyan-400/60 bg-cyan-400/10'
                  : 'border-slate-700 bg-slate-950/60 hover:border-slate-500'
              }`}
            >
              <p
                className={`text-xs font-semibold ${
                  currentSample.id === sample.id
                    ? 'text-cyan-300'
                    : 'text-slate-200'
                }`}
              >
                {sample.id}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Axial slice: {sample.selectedAxialSlice ?? 'N/A'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Mask pixels:{' '}
                {sample.tumourPixelsOnSelectedSlice !== null
                  ? sample.tumourPixelsOnSelectedSlice.toLocaleString()
                  : 'N/A'}
              </p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(260px,0.8fr)]">
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <div className="flex items-center gap-2">
              <ImageIcon size={17} className="text-cyan-400" />
              <span className="text-sm font-semibold">
                {selectedView.label}
              </span>
            </div>

            <span className="text-xs text-slate-500">
              {currentSample.imageResize
                ? `${currentSample.imageResize.join(' × ')} source slices`
                : 'Preprocessed PNG'}
            </span>
          </div>

          <div className="flex min-h-[340px] items-center justify-center bg-slate-950 p-4 sm:min-h-[420px]">
            {imageError ? (
              <div className="max-w-sm text-center">
                <AlertCircle
                  className="mx-auto mb-3 text-amber-400"
                  size={34}
                />
                <p className="font-medium text-slate-300">
                  Sample image unavailable
                </p>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  {selectedView.filename} was not found for {currentSample.id}.
                </p>
              </div>
            ) : (
              <img
                key={imageUrl}
                src={imageUrl}
                alt={`${currentSample.id} ${selectedView.label} MRI view`}
                onError={() => setImageError(true)}
                className="max-h-[400px] max-w-full rounded-lg object-contain"
              />
            )}
          </div>

          <div className="border-t border-slate-800 px-5 py-4">
            <p className="text-sm text-slate-300">{selectedView.description}</p>
            {activeView === 'mask' && (
              <p className="mt-2 text-xs leading-5 text-amber-300">
                Ground-truth dataset annotation. Not generated by the AI model.
              </p>
            )}
          </div>
        </div>

        <aside className="space-y-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="mb-4 flex items-center gap-2">
              <Layers3 size={17} className="text-cyan-400" />
              <h3 className="text-sm font-semibold">Image modalities</h3>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {views.map((view) => (
                <button
                  key={view.key}
                  type="button"
                  onClick={() => {
                    setActiveView(view.key);
                    setImageError(false);
                  }}
                  className={`rounded-xl border px-3 py-3 text-left text-sm transition ${
                    activeView === view.key
                      ? 'border-cyan-400/60 bg-cyan-400/10 text-cyan-300'
                      : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="block font-semibold">{view.label}</span>
                  <span className="mt-1 block text-[11px] text-slate-500">
                    {view.key === 'mask' ? 'Annotation' : 'MRI image'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="mb-3 flex items-center gap-2">
              <Brain size={17} className="text-violet-400" />
              <h3 className="text-sm font-semibold">Segmentation labels</h3>
            </div>

            <div className="space-y-3">
              {labelDescriptions.map((item) => (
                <div key={item.value} className="flex items-start gap-3">
                  <span className="flex h-6 min-w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-950 px-2 text-xs font-bold text-cyan-300">
                    {item.value}
                  </span>
                  <span className="pt-1 text-xs leading-4 text-slate-300">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {metadataEntries.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-4 flex items-center gap-2">
            <Database size={17} className="text-cyan-400" />
            <h3 className="text-sm font-semibold">Sample metadata</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {metadataEntries.map(([key, value]) => (
              <div
                key={key}
                className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 p-3"
              >
                <p className="mb-1 text-[11px] uppercase tracking-wider text-slate-500">
                  {key.replace(/[_-]/g, ' ')}
                </p>
                <p className="break-words text-sm font-medium text-slate-200">
                  {displayMetadataValue(value)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
