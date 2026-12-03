import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import type { SavedGuide } from './guideModel';
import { buildGuideHtml, pdfFileName } from './pdfHtml';
import { imageBase64 } from './storage';

/** Inline images above this total are likely to make PDF rendering slow or fail on older phones. */
export const HEAVY_IMAGE_BYTES = 25 * 1024 * 1024;

export async function totalImageBytes(g: SavedGuide): Promise<number> {
  let total = 0;
  for (const img of g.content.images) {
    const b64 = await imageBase64(g.id, img);
    if (b64) total += Math.floor((b64.length * 3) / 4);
  }
  return total;
}

/** Renders the guide to an A4 PDF in the app cache and returns its URI. */
export async function createPdf(g: SavedGuide, includeImages: boolean): Promise<string> {
  const images: Record<string, string> = {};
  if (includeImages) {
    const used = new Set(g.content.sections.flatMap((s) => s.imageIds));
    for (const img of g.content.images) {
      if (!used.has(img.id)) continue;
      const b64 = await imageBase64(g.id, img);
      if (b64) images[img.id] = b64;
    }
  }
  const html = buildGuideHtml(g, { includeImages, images });
  // A4 at 72 PPI
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  // Give the file a readable name for sharing.
  const named = new File(Paths.cache, pdfFileName(g.content.title));
  if (named.exists) named.delete();
  new File(uri).move(named);
  return named.uri;
}

export async function sharePdf(uri: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Dijeljenje nije dostupno na ovom uređaju.');
  }
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Podijeli vodič (PDF)' });
}
