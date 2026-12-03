import { describe, expect, it } from 'vitest';
import { toStructuredOutputSchema, ModelGuideSchema, NotesSchema, type ModelGuide } from '../src/ai/schemas';
import { postprocessGuide, sanitizeRef } from '../src/ai/postprocess';
import { buildWorkUnits, groupImages, workUnitContent, MAX_IMAGES_PER_UNIT, MAX_IMAGE_BYTES_PER_UNIT } from '../src/ai/workUnits';
import { renderNotes } from '../src/ai/prompts';
import type { SourceFile } from '../../shared/guide';
import type { CandidateImage, ExtractedFile } from '../src/extract/types';

function walk(node: unknown, visit: (o: Record<string, unknown>) => void) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, visit));
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((v) => walk(v, visit));
  }
}

describe('structured output schema', () => {
  it.each([['notes', NotesSchema], ['guide', ModelGuideSchema]])('%s schema only uses supported features', (_n, schema) => {
    const json = toStructuredOutputSchema(schema);
    walk(json, (o) => {
      for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', '$schema', 'minItems']) expect(o).not.toHaveProperty(k);
      if (o.type === 'object') {
        expect(o.additionalProperties).toBe(false);
        expect(o.required).toEqual(Object.keys(o.properties as object));
      }
    });
  });
});

const sources: SourceFile[] = [
  { id: 'f1', name: 'a.pdf', kind: 'pdf', pageCount: 10 },
  { id: 'f2', name: 'b.pptx', kind: 'pptx', pageCount: 5 },
  { id: 'f3', name: 'c.jpg', kind: 'image', pageCount: 1 },
];

function img(id: string, fileId = 'f1', page: number | null = 2): CandidateImage {
  return { id, fileId, location: { kind: 'page', number: page }, mime: 'image/png', data: Buffer.from(id), width: 400, height: 300, context: '' };
}

describe('sanitizeRef', () => {
  it('drops unknown files, fixes kind by file type and clamps numbers', () => {
    expect(sanitizeRef({ fileId: 'zz', kind: 'page', number: 1 }, sources)).toBeNull();
    expect(sanitizeRef({ fileId: 'f2', kind: 'page', number: 3 }, sources)).toEqual({ fileId: 'f2', kind: 'slide', number: 3 });
    expect(sanitizeRef({ fileId: 'f1', kind: 'page', number: 99 }, sources)).toEqual({ fileId: 'f1', kind: 'unknown', number: null });
    expect(sanitizeRef({ fileId: 'f3', kind: 'page', number: 4 }, sources)).toEqual({ fileId: 'f3', kind: 'image', number: null });
  });
});

describe('postprocessGuide', () => {
  const item = (o: Partial<ModelGuide['sections'][number]['items'][number]> = {}) => ({
    kind: 'definition' as const, term: 'T', content: 'C', formula: '', importance: 'core' as const,
    sourceRefs: [{ fileId: 'f1', kind: 'page' as const, number: 2 }], uncertain: false, uncertaintyNote: '', ...o,
  });
  const base: ModelGuide = {
    title: 'Biologija', language: 'hr', summary: 'S', coverageNote: 'N',
    priorities: [{ text: 'Prvo ovo', sectionId: 'x2' }, { text: ' ', sectionId: null }],
    sections: [
      { id: 'x1', title: 'Empty', overview: '', items: [], imageIds: ['ghost'], relatedSectionIds: [], sourceRefs: [] },
      { id: 'x2', title: 'Stanica', overview: 'O', items: [item(), item({ sourceRefs: [{ fileId: 'nope', kind: 'page', number: 1 }] })], imageIds: ['f1-i1', 'ghost'], relatedSectionIds: ['x3', 'x2', 'x1'], sourceRefs: [] },
      { id: 'x3', title: 'Dioba', overview: '', items: [item()], imageIds: ['f1-i1', 'f1-i2'], relatedSectionIds: ['x2'], sourceRefs: [] },
    ],
    images: [{ id: 'f1-i1', caption: 'Model caption', explanation: '' }],
    selfCheck: [{ question: 'Što je stanica?', hint: 'h', sectionId: 'x2' }],
    warnings: ['Stranica 4 je nečitka'],
  };
  const useful = new Map([
    ['f1-i1', { image: img('f1-i1'), caption: 'notes caption', explanation: 'notes expl' }],
    ['f1-i2', { image: img('f1-i2', 'f1', 3), caption: 'second', explanation: 'e2' }],
  ]);

  it('renumbers sections, remaps links and drops empty sections', () => {
    const { guide, stats } = postprocessGuide({ guide: base, sources, usefulImages: useful, extractionWarnings: ['w1'] });
    expect(guide.sections.map((s) => [s.id, s.title])).toEqual([['s1', 'Stanica'], ['s2', 'Dioba']]);
    expect(guide.sections[0].relatedSectionIds).toEqual(['s2']);
    expect(guide.priorities).toEqual([{ text: 'Prvo ovo', sectionId: 's1' }]);
    expect(guide.selfCheck[0].sectionId).toBe('s1');
    expect(stats.droppedEmptySections).toBe(1);
    expect(guide.warnings).toEqual(['w1', 'Stranica 4 je nečitka']);
  });

  it('flags items whose sources could not be verified instead of trusting them', () => {
    const { guide, stats } = postprocessGuide({ guide: base, sources, usefulImages: useful, extractionWarnings: [] });
    const [ok, bad] = guide.sections[0].items;
    expect(ok.uncertain).toBe(false);
    expect(bad.uncertain).toBe(true);
    expect(bad.uncertaintyNote).toMatch(/Izvor/);
    expect(stats.droppedRefs).toBe(1);
  });

  it('only uses known useful images, each at most once, with caption fallback', () => {
    const { guide, imageData } = postprocessGuide({ guide: base, sources, usefulImages: useful, extractionWarnings: [] });
    expect(guide.sections[0].imageIds).toEqual(['f1-i1']);
    expect(guide.sections[1].imageIds).toEqual(['f1-i2']);
    expect(guide.images.find((i) => i.id === 'f1-i1')?.caption).toBe('Model caption');
    expect(guide.images.find((i) => i.id === 'f1-i2')).toMatchObject({ caption: 'second', sourceRef: { fileId: 'f1', kind: 'page', number: 3 } });
    expect(Object.keys(imageData).sort()).toEqual(['f1-i1', 'f1-i2']);
    expect(Buffer.from(imageData['f1-i1'], 'base64').toString()).toBe('f1-i1');
  });
});

function pdfFile(over: Partial<ExtractedFile> = {}): ExtractedFile {
  return {
    id: 'f1', name: 'a.pdf', kind: 'pdf', pageCount: 80,
    units: Array.from({ length: 80 }, (_, i) => ({ kind: 'page' as const, number: i + 1, text: `page ${i + 1}` })),
    images: [], pdfChunks: [
      { firstPage: 1, lastPage: 40, data: Buffer.from('a') },
      { firstPage: 41, lastPage: 80, data: Buffer.from('b') },
    ],
    primaryImage: null, warnings: [], ...over,
  };
}

describe('buildWorkUnits', () => {
  it('assigns PDF images to the chunk containing their page', () => {
    const units = buildWorkUnits(pdfFile({ images: [img('f1-i1', 'f1', 5), img('f1-i2', 'f1', 50)] }));
    expect(units.map((u) => [u.label, u.images.map((i) => i.id)])).toEqual([
      ['pages 1–40', ['f1-i1']],
      ['pages 41–80', ['f1-i2']],
    ]);
  });

  it('falls back to extracted text for pages that could not be chunked', () => {
    const units = buildWorkUnits(pdfFile({ pdfChunks: [{ firstPage: 1, lastPage: 40, data: Buffer.from('a') }] }));
    expect(units[1].label).toBe('pages 41–80 (text only)');
    expect(units[1].textUnits).toHaveLength(40);
  });

  it('never drops images: overflow goes to extra image-only requests', () => {
    const many = Array.from({ length: MAX_IMAGES_PER_UNIT * 2 + 3 }, (_, i) => img(`f1-i${i + 1}`, 'f1', 3));
    const units = buildWorkUnits(pdfFile({ images: many }));
    expect(units.flatMap((u) => u.images.map((i) => i.id)).sort()).toEqual(many.map((i) => i.id).sort());
    expect(Math.max(...units.map((u) => u.images.length))).toBeLessThanOrEqual(MAX_IMAGES_PER_UNIT);
  });

  it('splits images by total bytes so requests stay under the size limit', () => {
    const big = (id: string) => ({ ...img(id), data: Buffer.alloc(Math.ceil(MAX_IMAGE_BYTES_PER_UNIT / 2.5)) });
    const groups = groupImages([big('a'), big('b'), big('c'), big('d'), big('e')]);
    expect(groups.map((g) => g.length)).toEqual([2, 2, 1]);
  });

  it('sends photos as the primary content', () => {
    const p = { ...img('f3-i1', 'f3', null), location: { kind: 'image' as const, number: null } };
    const units = buildWorkUnits({ id: 'f3', name: 'c.jpg', kind: 'image', pageCount: 1, units: [], images: [p], pdfChunks: [], primaryImage: p, warnings: [] });
    const content = workUnitContent(units[0]);
    expect(content[0].type).toBe('image');
    expect(content.filter((b) => b.type === 'image')).toHaveLength(1);
  });

  it('tells the model the page offset of later PDF chunks', () => {
    const units = buildWorkUnits(pdfFile());
    const text = workUnitContent(units[1]).find((b) => b.type === 'text') as { text: string };
    expect(text.text).toContain('add 40');
  });
});

describe('renderNotes', () => {
  it('keeps locations and uncertainty markers for the synthesis step', () => {
    const out = renderNotes('f1', 'a.pdf', {
      detectedLanguage: 'hr', summary: 'Sažetak',
      topics: [{ title: 'Kinematika', location: { kind: 'page', number: 3 }, points: [
        { kind: 'formula', term: 'Brzina', content: 'put kroz vrijeme', formula: 'v = s / t', location: { kind: 'page', number: 3 }, uncertain: true, uncertaintyNote: 'mutno' },
      ] }],
      images: [], issues: [{ location: { kind: 'page', number: 7 }, description: 'nečitko' }],
    });
    expect(out).toContain('formula: v = s / t (f1, p. 3) | UNCERTAIN: mutno');
    expect(out).toContain('(f1, p. 7) nečitko');
  });
});
