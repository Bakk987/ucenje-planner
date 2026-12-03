import type { CandidateImage, ExtractedFile, PdfChunk, TextUnit } from '../extract/types';
import type { ContentBlock } from './claude';
import { imageLabel } from './prompts';

export const MAX_TEXT_CHARS_PER_UNIT = 120_000;
export const MAX_IMAGES_PER_UNIT = 20;
/** Raw image bytes per request; together with a PDF chunk this stays under the 32 MB request limit. */
export const MAX_IMAGE_BYTES_PER_UNIT = 5 * 1024 * 1024;

export interface WorkUnit {
  fileId: string;
  fileName: string;
  /** Human-readable label, e.g. "pages 41–80". */
  label: string;
  pdfChunk?: PdfChunk;
  textUnits: TextUnit[];
  images: CandidateImage[];
  /** For uploaded photos: the photo is the content itself. */
  photo?: CandidateImage;
}

function chunkText(units: TextUnit[]): TextUnit[][] {
  const out: TextUnit[][] = [];
  let cur: TextUnit[] = [];
  let size = 0;
  for (const u of units) {
    if (cur.length && size + u.text.length > MAX_TEXT_CHARS_PER_UNIT) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(u);
    size += u.text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function groupImages(images: CandidateImage[]): CandidateImage[][] {
  const groups: CandidateImage[][] = [];
  let cur: CandidateImage[] = [];
  let bytes = 0;
  for (const img of images) {
    if (cur.length && (cur.length >= MAX_IMAGES_PER_UNIT || bytes + img.data.length > MAX_IMAGE_BYTES_PER_UNIT)) {
      groups.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(img);
    bytes += img.data.length;
  }
  if (cur.length) groups.push(cur);
  return groups;
}

function inRange(img: CandidateImage, first: number, last: number): boolean {
  const n = img.location.number;
  return n !== null && n >= first && n <= last;
}

/**
 * Splits an extracted file into model requests of bounded size. Images that don't fit
 * in the request they belong to are sent in extra image-only requests so none is silently skipped.
 */
export function buildWorkUnits(file: ExtractedFile): WorkUnit[] {
  const base = { fileId: file.id, fileName: file.name };
  const units: WorkUnit[] = [];

  if (file.kind === 'image' && file.primaryImage) {
    return [{ ...base, label: 'photo', textUnits: [], images: [file.primaryImage], photo: file.primaryImage }];
  }

  if (file.kind === 'pdf') {
    const covered = new Set<number>();
    for (const chunk of file.pdfChunks) {
      for (let p = chunk.firstPage; p <= chunk.lastPage; p++) covered.add(p);
      units.push({
        ...base,
        label: `pages ${chunk.firstPage}–${chunk.lastPage}`,
        pdfChunk: chunk,
        textUnits: [],
        images: file.images.filter((i) => inRange(i, chunk.firstPage, chunk.lastPage)),
      });
    }
    // Pages that could not be sent as a document fall back to their extracted text.
    const leftover = file.units.filter((u) => !covered.has(u.number));
    for (const group of chunkText(leftover)) {
      const first = group[0].number;
      const last = group[group.length - 1].number;
      units.push({
        ...base,
        label: `pages ${first}–${last} (text only)`,
        textUnits: group,
        images: file.images.filter((i) => !covered.has(i.location.number ?? -1) && inRange(i, first, last)),
      });
    }
    const assigned = new Set(units.flatMap((u) => u.images.map((i) => i.id)));
    const orphan = file.images.filter((i) => !assigned.has(i.id));
    if (orphan.length) units.push({ ...base, label: 'images', textUnits: [], images: orphan });
  } else {
    const groups = chunkText(file.units);
    for (const group of groups) {
      const first = group[0].number;
      const last = group[group.length - 1].number;
      const what = file.kind === 'pptx' ? 'slides' : 'paragraphs';
      units.push({
        ...base,
        label: groups.length === 1 ? 'whole document' : `${what} ${first}–${last}`,
        textUnits: group,
        images: [],
      });
    }
    // Attach images to the text group covering their location.
    for (const img of file.images) {
      const target = units.find((u) => inRange(img, u.textUnits[0].number, u.textUnits[u.textUnits.length - 1].number)) ?? units[0];
      if (target) target.images.push(img);
      else units.push({ ...base, label: 'images', textUnits: [], images: [img] });
    }
  }

  // Enforce the per-request image count/byte limits by moving overflow into image-only requests.
  const result: WorkUnit[] = [];
  for (const u of units) {
    const groups = groupImages(u.images);
    result.push({ ...u, images: groups[0] ?? [] });
    for (const g of groups.slice(1)) result.push({ ...base, label: `${u.label}, more images`, textUnits: [], images: g });
  }
  return result;
}

function locationTag(u: TextUnit): string {
  if (u.kind === 'page') return `[page ${u.number}]`;
  if (u.kind === 'slide') return `[slide ${u.number}]`;
  return `[¶${u.number}]`;
}

export function workUnitContent(u: WorkUnit): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  const header = `File ${u.fileId}: "${u.fileName}" — ${u.label}.`;

  if (u.photo) {
    blocks.push({ type: 'image', source: { type: 'base64', media_type: u.photo.mime, data: u.photo.data.toString('base64') } });
    blocks.push({
      type: 'text',
      text: `${header} This is a photo or scan of study material (it may be handwritten). Use location kind "image" with number null. It is also listed as ${u.photo.id}; judge whether the photo itself is useful as an illustration (a photographed diagram is; a photographed page of plain text is not).`,
    });
  } else if (u.pdfChunk) {
    blocks.push({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: u.pdfChunk.data.toString('base64') },
    });
    const offset = u.pdfChunk.firstPage - 1;
    blocks.push({
      type: 'text',
      text: `${header} The attached PDF contains pages ${u.pdfChunk.firstPage}–${u.pdfChunk.lastPage} of the original document${
        offset ? `: page 1 of the attachment is page ${u.pdfChunk.firstPage} of the original, so add ${offset} to attachment page numbers` : ''
      }. Always report original page numbers.`,
    });
  } else if (u.textUnits.length) {
    const body = u.textUnits.map((t) => `${locationTag(t)}\n${t.text}`).join('\n\n');
    blocks.push({ type: 'text', text: `${header} Extracted text with location markers:\n\n${body}` });
  } else {
    blocks.push({ type: 'text', text: `${header} Only images are attached in this part; classify them. You may return empty topics unless an image itself contains study content (e.g. a formula or labelled diagram).` });
  }

  const extra = u.photo ? [] : u.images;
  for (const img of extra) {
    blocks.push({ type: 'text', text: imageLabel(img) });
    blocks.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data.toString('base64') } });
  }
  if (!u.photo && extra.length === 0) blocks.push({ type: 'text', text: 'No images are listed for this part; return an empty images array.' });
  return blocks;
}
