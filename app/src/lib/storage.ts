/**
 * Local persistence. Each guide lives in its own folder inside the app's private document
 * directory: guides/<id>/guide.json plus guides/<id>/images/<imageId>.(jpg|png).
 * Data is protected by the operating system's app sandbox; it is not additionally encrypted.
 * Original uploaded files are never stored by the app.
 */
import { Directory, File, Paths } from 'expo-file-system';
import type { ResolvedTarget } from '@shared/grading';
import type { AnalysisResult, GuideImage } from '@shared/guide';
import { summarize, type GuideSummary, type SavedGuide } from './guideModel';

const ROOT_NAME = 'guides';

function root(): Directory {
  const dir = new Directory(Paths.document, ROOT_NAME);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function guideDir(id: string): Directory {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('Neispravan ID vodiča.');
  return new Directory(root(), id);
}

function imageFileName(img: Pick<GuideImage, 'id' | 'mimeType'>): string {
  return `${img.id.replace(/[^a-z0-9-]/gi, '_')}.${img.mimeType === 'image/png' ? 'png' : 'jpg'}`;
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function writeJson(file: File, data: unknown): Promise<void> {
  if (!file.exists) file.create();
  await file.write(JSON.stringify(data));
}

export async function saveNewGuide(result: AnalysisResult, subject: string, target: ResolvedTarget): Promise<SavedGuide> {
  const id = newId();
  const dir = guideDir(id);
  dir.create({ intermediates: true, idempotent: true });
  try {
    const images = new Directory(dir, 'images');
    images.create({ idempotent: true });
    for (const img of result.guide.images) {
      const data = result.imageData[img.id];
      if (!data) continue;
      const f = new File(images, imageFileName(img));
      if (!f.exists) f.create();
      await f.write(data, { encoding: 'base64' });
    }
    const now = new Date().toISOString();
    const guide: SavedGuide = {
      id,
      version: 1,
      createdAt: now,
      updatedAt: now,
      subject,
      target,
      sources: result.sources,
      content: result.guide,
      learnedSectionIds: [],
      checkedSelfCheck: [],
      notes: {},
    };
    await writeJson(new File(dir, 'guide.json'), guide);
    return guide;
  } catch (e) {
    // Don't leave half-written guides behind.
    if (dir.exists) dir.delete();
    throw e;
  }
}

export async function saveGuide(guide: SavedGuide): Promise<void> {
  const dir = guideDir(guide.id);
  if (!dir.exists) throw new Error('Vodič više ne postoji.');
  await writeJson(new File(dir, 'guide.json'), guide);
}

export async function loadGuide(id: string): Promise<SavedGuide | null> {
  const f = new File(guideDir(id), 'guide.json');
  if (!f.exists) return null;
  try {
    return JSON.parse(await f.text()) as SavedGuide;
  } catch {
    return null;
  }
}

export async function listGuides(): Promise<GuideSummary[]> {
  const out: GuideSummary[] = [];
  for (const entry of root().list()) {
    if (!(entry instanceof Directory)) continue;
    const g = await loadGuide(entry.name);
    if (g) out.push(summarize(g));
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function imageUri(guideId: string, img: Pick<GuideImage, 'id' | 'mimeType'>): string | null {
  const f = new File(guideDir(guideId), 'images', imageFileName(img));
  return f.exists ? f.uri : null;
}

export async function imageBase64(guideId: string, img: Pick<GuideImage, 'id' | 'mimeType'>): Promise<string | null> {
  const f = new File(guideDir(guideId), 'images', imageFileName(img));
  return f.exists ? f.base64() : null;
}

export function deleteGuide(id: string): void {
  const dir = guideDir(id);
  if (dir.exists) dir.delete();
}

/** Deletes every saved guide and any temporary files (picked copies, exported PDFs) in the cache. */
export function deleteAllData(): void {
  const dir = new Directory(Paths.document, ROOT_NAME);
  if (dir.exists) dir.delete();
  clearCache();
}

export function clearCache(): void {
  try {
    for (const entry of Paths.cache.list()) {
      try {
        entry.delete();
      } catch {
        // Some cache entries may be in use by the system; skip them.
      }
    }
  } catch {
    // ignore
  }
}

/** Removes the temporary copies the pickers made in the app cache once they've been uploaded. */
export function deleteTemporaryCopies(uris: string[]): void {
  const cacheUri = Paths.cache.uri;
  for (const uri of uris) {
    if (!uri.startsWith(cacheUri)) continue; // never touch files outside our own cache
    try {
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch {
      // ignore
    }
  }
}
