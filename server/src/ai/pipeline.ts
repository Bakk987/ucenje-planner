import type { ResolvedTarget } from '../../../shared/grading';
import type { AnalysisResult, JobStage, SourceFile } from '../../../shared/guide';
import { extractFile, type IncomingFile } from '../extract';
import type { CandidateImage, ExtractedFile } from '../extract/types';
import { AnalysisError, type StructuredCaller } from './claude';
import { postprocessGuide } from './postprocess';
import { EXTRACTION_SYSTEM, renderImageList, renderNotes, synthesisSystem, synthesisUserText } from './prompts';
import { ModelGuideSchema, NotesSchema, type Notes } from './schemas';
import { buildWorkUnits, workUnitContent, type WorkUnit } from './workUnits';

export const MAX_SYNTHESIS_CHARS = 2_000_000;
const CONCURRENCY = 3;

export interface PipelineInput {
  files: IncomingFile[];
  subject: string;
  target: ResolvedTarget;
}

export interface ProgressUpdate {
  stage: JobStage;
  progress: number;
  message: string;
  fileWarning?: string;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function runAnalysis(
  input: PipelineInput,
  call: StructuredCaller,
  onProgress: (u: ProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  const checkAbort = () => {
    if (signal?.aborted) throw new AnalysisError('aborted', 'Analiza je otkazana.');
  };

  // 1. Local extraction (text, images, PDF chunks). Files stay in memory only.
  onProgress({ stage: 'extracting', progress: 0.02, message: 'Čitam datoteke…' });
  const extracted: ExtractedFile[] = [];
  const warnings: string[] = [];
  for (let i = 0; i < input.files.length; i++) {
    checkAbort();
    const f = input.files[i];
    onProgress({ stage: 'extracting', progress: 0.02 + (0.13 * i) / input.files.length, message: `Čitam: ${f.name}` });
    const outcome = await extractFile(`f${i + 1}`, f);
    // Release the raw upload as soon as it has been processed.
    input.files[i] = { name: f.name, data: Buffer.alloc(0) };
    if (outcome.ok) {
      extracted.push(outcome.file);
      warnings.push(...outcome.file.warnings);
      outcome.file.warnings.forEach((w) => onProgress({ stage: 'extracting', progress: 0.15, message: 'Čitam datoteke…', fileWarning: w }));
    } else {
      const w = `${outcome.name}: ${outcome.error} Datoteka nije uključena u vodič.`;
      warnings.push(w);
      onProgress({ stage: 'extracting', progress: 0.15, message: 'Čitam datoteke…', fileWarning: w });
    }
  }
  if (extracted.length === 0) {
    throw new AnalysisError('no readable files', 'Nijedna datoteka nije mogla biti pročitana. ' + warnings.join(' '));
  }

  const sources: SourceFile[] = extracted.map((f) => ({ id: f.id, name: f.name, kind: f.kind, pageCount: f.pageCount }));

  // 2. Faithful notes per chunk.
  const units: WorkUnit[] = extracted.flatMap(buildWorkUnits);
  let done = 0;
  onProgress({ stage: 'analyzing', progress: 0.15, message: `Analiziram sadržaj (0/${units.length})…` });
  const notes = await mapLimit(units, CONCURRENCY, async (unit) => {
    checkAbort();
    let result: Notes | null = null;
    try {
      result = await call({
        system: EXTRACTION_SYSTEM,
        content: workUnitContent(unit),
        schema: NotesSchema,
        effort: 'medium',
        maxTokens: 32000,
        signal,
      });
    } catch (e) {
      if (e instanceof AnalysisError && (e.message === 'aborted' || e.message.startsWith('auth'))) throw e;
      const w = `${unit.fileName} (${unit.label}): ovaj dio nije mogao biti analiziran${e instanceof AnalysisError ? ` – ${e.userMessage}` : ''}.`;
      warnings.push(w);
      onProgress({ stage: 'analyzing', progress: 0.15, message: 'Analiziram…', fileWarning: w });
    }
    done++;
    onProgress({ stage: 'analyzing', progress: 0.15 + (0.55 * done) / units.length, message: `Analiziram sadržaj (${done}/${units.length})…` });
    return result;
  });

  const okNotes = units.map((u, i) => ({ unit: u, notes: notes[i] })).filter((x): x is { unit: WorkUnit; notes: Notes } => x.notes !== null);
  if (okNotes.length === 0) throw new AnalysisError('all units failed', 'Analiza materijala nije uspjela. Pokušaj ponovo.');

  // Useful images with fallback captions from the notes step.
  const allImages = new Map<string, CandidateImage>(extracted.flatMap((f) => f.images.map((i) => [i.id, i] as const)));
  const useful = new Map<string, { image: CandidateImage; caption: string; explanation: string }>();
  for (const { notes: n } of okNotes) {
    for (const img of n.images) {
      const c = allImages.get(img.id);
      if (c && img.useful && !useful.has(img.id)) useful.set(img.id, { image: c, caption: img.caption, explanation: img.explanation });
    }
  }

  const notesText = okNotes.map(({ unit, notes: n }) => renderNotes(unit.fileId, `${unit.fileName}, ${unit.label}`, n)).join('\n\n');
  if (notesText.length > MAX_SYNTHESIS_CHARS) {
    throw new AnalysisError('too much material', 'Materijala je previše za jedan vodič. Podijeli ga u više manjih vodiča (npr. po poglavljima).');
  }

  // 3. Synthesis into the study guide for the chosen target.
  checkAbort();
  onProgress({ stage: 'synthesizing', progress: 0.72, message: 'Slažem vodič za učenje…' });
  const modelGuide = await call({
    system: synthesisSystem(),
    content: [
      {
        type: 'text',
        text: synthesisUserText({
          subject: input.subject,
          target: input.target,
          sources,
          notesText,
          imagesText: renderImageList([...useful.values()]),
        }),
      },
    ],
    schema: ModelGuideSchema,
    effort: 'high',
    maxTokens: 64000,
    signal,
  });

  const { guide, imageData } = postprocessGuide({ guide: modelGuide, sources, usefulImages: useful, extractionWarnings: warnings });
  if (guide.sections.length === 0) {
    throw new AnalysisError('empty guide', 'U materijalima nije pronađeno dovoljno sadržaja za vodič.');
  }
  onProgress({ stage: 'done', progress: 1, message: 'Gotovo' });
  return { guide, sources, imageData };
}
