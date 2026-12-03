/** Picked materials and their client-side validation (pure; unit-tested). */

export interface PickedFile {
  key: string;
  uri: string;
  name: string;
  size: number | null;
  mimeType: string | null;
}

export type FileKind = 'pdf' | 'docx' | 'pptx' | 'image';

export interface FileCheck {
  file: PickedFile;
  kind: FileKind | null;
  /** Reason the file can't be uploaded; null when it's fine. */
  error: string | null;
}

export const ACCEPTED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
];

const EXT_KIND: Record<string, FileKind> = { pdf: 'pdf', docx: 'docx', pptx: 'pptx', jpg: 'image', jpeg: 'image', png: 'image' };
const MIME_KIND: Record<string, FileKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'image/jpeg': 'image',
  'image/png': 'image',
};

export function fileKind(name: string, mimeType: string | null): FileKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return EXT_KIND[ext] ?? (mimeType ? MIME_KIND[mimeType.toLowerCase()] : undefined) ?? null;
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'nepoznata veličina';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export interface Limits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

function unsupportedReason(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (ext === 'doc' || ext === 'ppt') return 'Stari Office format nije podržan – sačuvaj kao .docx/.pptx ili PDF.';
  if (ext === 'heic' || ext === 'heif') return 'HEIC slike nisu podržane – izaberi sliku preko opcije „Fotografije“ ili je sačuvaj kao JPG.';
  return 'Format nije podržan (podržani su PDF, DOCX, PPTX, JPG, PNG).';
}

/**
 * Checks every file and returns a result per file, so nothing is silently discarded:
 * invalid files stay in the list with a visible reason.
 */
export function checkFiles(files: PickedFile[], limits: Limits): { checks: FileCheck[]; totalError: string | null } {
  let validCount = 0;
  let total = 0;
  const checks = files.map((file): FileCheck => {
    const kind = fileKind(file.name, file.mimeType);
    if (!kind) return { file, kind, error: unsupportedReason(file.name) };
    if (file.size === 0) return { file, kind, error: 'Datoteka je prazna.' };
    if (file.size !== null && file.size > limits.maxFileBytes) {
      return { file, kind, error: `Prevelika datoteka (najviše ${formatBytes(limits.maxFileBytes)}).` };
    }
    if (validCount >= limits.maxFiles) return { file, kind, error: `Najviše ${limits.maxFiles} datoteka po vodiču.` };
    validCount++;
    total += file.size ?? 0;
    return { file, kind, error: null };
  });
  const totalError = total > limits.maxTotalBytes ? `Ukupna veličina (${formatBytes(total)}) prelazi ${formatBytes(limits.maxTotalBytes)}.` : null;
  return { checks, totalError };
}

/** Avoids adding the same file twice (same name and size). */
export function mergePicked(existing: PickedFile[], added: PickedFile[]): PickedFile[] {
  const seen = new Set(existing.map((f) => `${f.name}|${f.size}`));
  const out = [...existing];
  for (const f of added) {
    const k = `${f.name}|${f.size}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

export function mimeForUpload(f: PickedFile, kind: FileKind): string {
  if (f.mimeType && MIME_KIND[f.mimeType.toLowerCase()] === kind) return f.mimeType;
  switch (kind) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return ACCEPTED_MIME_TYPES[1];
    case 'pptx':
      return ACCEPTED_MIME_TYPES[2];
    case 'image':
      return /\.png$/i.test(f.name) ? 'image/png' : 'image/jpeg';
  }
}
