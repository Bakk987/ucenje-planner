import type { ExtractedFile } from './types';
import { detectFileType } from './fileType';
import { extractPdf } from './pdf';
import { extractDocx } from './docx';
import { extractPptx } from './pptx';
import { normalizeImage } from './images';

export const MAX_IMAGES_PER_FILE = 60;

export interface IncomingFile {
  name: string;
  data: Buffer;
}

export type ExtractOutcome = { ok: true; file: ExtractedFile } | { ok: false; name: string; error: string };

async function extractPhoto(id: string, name: string, buf: Buffer): Promise<ExtractedFile> {
  let norm;
  try {
    // Photos of notes/whiteboards: keep a bit more resolution for reading small handwriting.
    norm = await normalizeImage(buf);
  } catch {
    throw new Error('Slika je oštećena ili se ne može pročitati.');
  }
  const img = {
    id: `${id}-i1`,
    fileId: id,
    location: { kind: 'image' as const, number: null },
    mime: norm.mime,
    data: norm.data,
    width: norm.width,
    height: norm.height,
    context: '',
  };
  const warnings = norm.width < 600 && norm.height < 600 ? [`${name}: slika je male rezolucije, tekst možda neće biti pouzdano pročitan.`] : [];
  return { id, name, kind: 'image', pageCount: 1, units: [], images: [img], pdfChunks: [], primaryImage: img, warnings };
}

export async function extractFile(id: string, file: IncomingFile): Promise<ExtractOutcome> {
  const type = detectFileType(file.name, file.data);
  if (type.kind === null) return { ok: false, name: file.name, error: type.reason };
  try {
    let result: ExtractedFile;
    switch (type.kind) {
      case 'pdf':
        result = await extractPdf(id, file.name, file.data);
        break;
      case 'docx':
        result = await extractDocx(id, file.name, file.data);
        break;
      case 'pptx':
        result = await extractPptx(id, file.name, file.data);
        break;
      case 'image':
        result = await extractPhoto(id, file.name, file.data);
        break;
    }
    if (result.images.length > MAX_IMAGES_PER_FILE) {
      const extra = result.images.length - MAX_IMAGES_PER_FILE;
      // Keep the largest images; they're the most likely to be diagrams rather than icons.
      const keep = new Set(
        [...result.images].sort((a, b) => b.width * b.height - a.width * a.height).slice(0, MAX_IMAGES_PER_FILE).map((i) => i.id),
      );
      result.images = result.images.filter((i) => keep.has(i.id));
      result.warnings.push(`${file.name}: dokument ima previše slika; ${extra} manjih slika nije analizirano.`);
    }
    const hasContent = result.units.length > 0 || result.pdfChunks.length > 0 || result.primaryImage !== null;
    if (!hasContent) return { ok: false, name: file.name, error: 'U datoteci nije pronađen nikakav tekst ni sadržaj.' };
    return { ok: true, file: result };
  } catch (e) {
    return { ok: false, name: file.name, error: (e as Error).message || 'Datoteku nije moguće obraditi.' };
  }
}
