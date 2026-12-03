import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { CandidateImage } from './types';

export const MAX_IMAGE_EDGE = 1400;
export const MIN_IMAGE_EDGE = 80;
export const MIN_IMAGE_AREA = 120 * 120;

export interface NormalizedImage {
  data: Buffer;
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}

/**
 * Re-encodes any input image to a bounded JPEG/PNG. Re-encoding also strips EXIF metadata
 * (e.g. GPS location in phone photos) before anything is sent onwards.
 */
export async function normalizeImage(
  input: Buffer | { raw: Buffer; width: number; height: number; channels: 1 | 2 | 3 | 4 },
): Promise<NormalizedImage> {
  let img =
    Buffer.isBuffer(input)
      ? sharp(input, { failOn: 'error' })
      : sharp(input.raw, { raw: { width: input.width, height: input.height, channels: input.channels } });
  img = img.rotate(); // honour EXIF orientation of phone photos
  const meta = await img.metadata();
  const hasAlpha = Boolean(meta.hasAlpha);
  img = img.resize({ width: MAX_IMAGE_EDGE, height: MAX_IMAGE_EDGE, fit: 'inside', withoutEnlargement: true });
  const out = hasAlpha
    ? await img.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
    : await img.flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
  return { data: out.data, mime: hasAlpha ? 'image/png' : 'image/jpeg', width: out.info.width, height: out.info.height };
}

/** Tiny images (icons, bullets, spacer pixels) are treated as decorative. */
export function isTooSmall(width: number, height: number): boolean {
  return Math.min(width, height) < MIN_IMAGE_EDGE || width * height < MIN_IMAGE_AREA;
}

export function hashImage(data: Buffer): string {
  return createHash('sha1').update(data).digest('hex');
}

export interface DedupeResult {
  kept: CandidateImage[];
  droppedDuplicates: number;
  droppedRepeated: number;
}

/**
 * Removes exact duplicates and images that repeat on many pages/slides
 * (logos, slide-master backgrounds, footers), which are almost always decorative.
 */
export function dedupeImages(images: CandidateImage[], repeatThreshold = 3): DedupeResult {
  const counts = new Map<string, number>();
  const hashes = images.map((img) => hashImage(img.data));
  for (const h of hashes) counts.set(h, (counts.get(h) ?? 0) + 1);
  const seen = new Set<string>();
  const kept: CandidateImage[] = [];
  let droppedDuplicates = 0;
  let droppedRepeated = 0;
  images.forEach((img, i) => {
    const h = hashes[i];
    if ((counts.get(h) ?? 0) >= repeatThreshold) {
      droppedRepeated++;
      return;
    }
    if (seen.has(h)) {
      droppedDuplicates++;
      return;
    }
    seen.add(h);
    kept.push(img);
  });
  return { kept, droppedDuplicates, droppedRepeated };
}
