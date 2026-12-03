import type {
  GuideImage,
  GuideSection,
  LocationKind,
  SourceFile,
  SourceRef,
  StudyGuideContent,
} from '../../../shared/guide';
import type { CandidateImage } from '../extract/types';
import type { ModelGuide } from './schemas';

const KIND_FOR_FILE: Record<SourceFile['kind'], LocationKind> = {
  pdf: 'page',
  pptx: 'slide',
  docx: 'paragraph',
  image: 'image',
};

export interface PostprocessInput {
  guide: ModelGuide;
  sources: SourceFile[];
  /** Images the extraction step judged useful, with their fallback captions. */
  usefulImages: Map<string, { image: CandidateImage; caption: string; explanation: string }>;
  extractionWarnings: string[];
}

export interface PostprocessOutput {
  guide: StudyGuideContent;
  imageData: Record<string, string>;
  stats: { droppedRefs: number; droppedImageRefs: number; droppedEmptySections: number };
}

/** Makes a model-provided reference safe: known file, location kind matching the file type, number within range. */
export function sanitizeRef(ref: { fileId: string; kind: string; number: number | null }, sources: SourceFile[]): SourceRef | null {
  const src = sources.find((s) => s.id === ref.fileId);
  if (!src) return null;
  const kind = KIND_FOR_FILE[src.kind];
  let number = kind === 'image' ? null : ref.number;
  if (number !== null && (number < 1 || (src.pageCount !== null && number > src.pageCount))) number = null;
  return { fileId: src.id, kind: number === null && kind !== 'image' ? 'unknown' : kind, number };
}

function dedupeRefs(refs: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = `${r.fileId}:${r.kind}:${r.number}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Validates and normalises the model's guide: assigns stable ids, drops references to
 * unknown files/images, keeps each image in at most one section and merges warnings.
 * Never invents content — it only removes or re-labels what can't be trusted.
 */
export function postprocessGuide(input: PostprocessInput): PostprocessOutput {
  const { guide, sources, usefulImages } = input;
  const stats = { droppedRefs: 0, droppedImageRefs: 0, droppedEmptySections: 0 };
  const cleanRefs = (refs: ModelGuide['sections'][number]['sourceRefs']): SourceRef[] => {
    const out: SourceRef[] = [];
    for (const r of refs) {
      const s = sanitizeRef(r, sources);
      if (s) out.push(s);
      else stats.droppedRefs++;
    }
    return dedupeRefs(out);
  };

  const modelImageText = new Map(guide.images.map((i) => [i.id, i]));
  const usedImages = new Set<string>();
  const idMap = new Map<string, string>();
  const sections: GuideSection[] = [];

  for (const s of guide.sections) {
    const imageIds: string[] = [];
    for (const id of s.imageIds) {
      if (!usefulImages.has(id) || usedImages.has(id)) {
        stats.droppedImageRefs++;
        continue;
      }
      usedImages.add(id);
      imageIds.push(id);
    }
    const items = s.items
      .filter((it) => it.content.trim() || it.formula.trim())
      .map((it) => ({ ...it, sourceRefs: cleanRefs(it.sourceRefs) }));
    if (items.length === 0 && imageIds.length === 0) {
      stats.droppedEmptySections++;
      continue;
    }
    const newId = `s${sections.length + 1}`;
    idMap.set(s.id, newId);
    sections.push({
      id: newId,
      title: s.title.trim() || `Dio ${sections.length + 1}`,
      overview: s.overview,
      items: items.map((it, i) => ({
        id: `${newId}-${i + 1}`,
        kind: it.kind,
        term: it.term,
        content: it.content,
        formula: it.formula,
        importance: it.importance,
        sourceRefs: it.sourceRefs,
        // An item without any verifiable source is flagged rather than silently trusted.
        uncertain: it.uncertain || it.sourceRefs.length === 0,
        uncertaintyNote:
          it.uncertaintyNote || (it.sourceRefs.length === 0 ? 'Izvor nije naveden – provjeri u materijalima.' : ''),
      })),
      imageIds,
      relatedSectionIds: s.relatedSectionIds,
      sourceRefs: cleanRefs(s.sourceRefs),
    });
  }
  const mapSection = (id: string | null) => (id && idMap.has(id) ? idMap.get(id)! : null);
  for (const s of sections) {
    s.relatedSectionIds = [...new Set(s.relatedSectionIds.map(mapSection).filter((x): x is string => !!x && x !== s.id))];
  }

  const images: GuideImage[] = [];
  const imageData: Record<string, string> = {};
  for (const id of usedImages) {
    const u = usefulImages.get(id)!;
    const text = modelImageText.get(id);
    images.push({
      id,
      caption: text?.caption || u.caption,
      explanation: text?.explanation || u.explanation,
      sourceRef: sanitizeRef({ fileId: u.image.fileId, kind: u.image.location.kind, number: u.image.location.number }, sources) ?? {
        fileId: u.image.fileId,
        kind: 'unknown',
        number: null,
      },
      mimeType: u.image.mime,
      width: u.image.width,
      height: u.image.height,
    });
    imageData[id] = u.image.data.toString('base64');
  }

  const warnings = [...new Set([...input.extractionWarnings, ...guide.warnings.map((w) => w.trim()).filter(Boolean)])];

  return {
    guide: {
      title: guide.title.trim() || 'Vodič za učenje',
      language: guide.language || 'und',
      summary: guide.summary,
      coverageNote: guide.coverageNote,
      priorities: guide.priorities.filter((p) => p.text.trim()).map((p) => ({ text: p.text, sectionId: mapSection(p.sectionId) })),
      sections,
      images,
      selfCheck: guide.selfCheck.filter((q) => q.question.trim()).map((q) => ({ ...q, sectionId: mapSection(q.sectionId) })),
      warnings,
    },
    imageData,
    stats,
  };
}
