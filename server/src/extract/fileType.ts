import type { SourceFileKind } from '../../../shared/guide';

/**
 * Detects the real file type from magic bytes (never trusts the client's MIME type alone).
 * Returns null for unsupported files so the caller can report them explicitly.
 */
export type DetectedType = { kind: SourceFileKind; mime: string } | { kind: null; reason: string };

const EXT_HINT: Record<string, SourceFileKind> = {
  pdf: 'pdf',
  docx: 'docx',
  pptx: 'pptx',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
};

function ext(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

export function detectFileType(name: string, buf: Buffer): DetectedType {
  const e = ext(name);
  if (buf.length < 8) return { kind: null, reason: 'Datoteka je prazna ili oštećena.' };

  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'pdf', mime: 'application/pdf' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: 'image', mime: 'image/png' };
  }
  // ZIP container (DOCX/PPTX). The extension disambiguates; the extractor verifies the internal structure.
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    if (e === 'docx') return { kind: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    if (e === 'pptx') return { kind: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    return { kind: null, reason: 'ZIP datoteka koja nije DOCX ili PPTX nije podržana.' };
  }
  if (e === 'doc' || e === 'ppt') {
    return { kind: null, reason: 'Stari format (.doc/.ppt) nije podržan. Sačuvaj datoteku kao .docx/.pptx ili PDF.' };
  }
  if (e === 'heic' || e === 'heif') {
    return { kind: null, reason: 'HEIC slike nisu podržane. Pošalji sliku kao JPG ili PNG.' };
  }
  if (EXT_HINT[e]) return { kind: null, reason: 'Sadržaj datoteke ne odgovara njenoj ekstenziji ili je datoteka oštećena.' };
  return { kind: null, reason: 'Format nije podržan. Podržani su PDF, DOCX, PPTX, JPG i PNG.' };
}
