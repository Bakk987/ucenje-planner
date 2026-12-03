import { createRequire } from 'node:module';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { CandidateImage, ExtractedFile, PdfChunk, TextUnit } from './types';
import { dedupeImages, isTooSmall, normalizeImage } from './images';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));

/** Pages per document chunk sent to the model, and the byte ceiling per chunk. */
export const PAGES_PER_CHUNK = 40;
/** Keeps each request (base64 PDF + images, ~1.37x raw) safely under the API's 32 MB request limit. */
export const MAX_CHUNK_BYTES = 14 * 1024 * 1024;
const SCANNED_TEXT_THRESHOLD = 25;

async function loadPdfjs() {
  // Legacy build is the one supported in Node.js.
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

type RawImage = { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray };

function channelsFor(img: RawImage): 1 | 3 | 4 | null {
  if (!img.data) return null;
  const px = img.width * img.height;
  if (img.data.length === px * 4) return 4;
  if (img.data.length === px * 3) return 3;
  if (img.data.length === px) return 1;
  return null;
}

/** pdfjs kind 1 = 1-bit grayscale packed; expand to 8-bit. */
function expand1bpp(img: RawImage): Buffer {
  const out = Buffer.alloc(img.width * img.height);
  const rowBytes = (img.width + 7) >> 3;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const byte = img.data![y * rowBytes + (x >> 3)];
      out[y * img.width + x] = byte & (0x80 >> (x & 7)) ? 255 : 0;
    }
  }
  return out;
}

async function getObj(objs: { get: (id: string, cb?: (v: unknown) => void) => unknown }, id: string): Promise<RawImage | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 5000);
    try {
      objs.get(id, (v: unknown) => {
        clearTimeout(timer);
        resolve((v as RawImage) ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Splits a PDF into page-range chunks small enough to send to the model. */
export async function chunkPdf(buf: Buffer, pageCount: number): Promise<{ chunks: PdfChunk[]; failedPages: number[] }> {
  const failedPages: number[] = [];
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false });
  } catch {
    // Encrypted or unusual PDFs can't be split; send whole if small enough, else rely on extracted text only.
    if (buf.length <= MAX_CHUNK_BYTES && pageCount <= 100) return { chunks: [{ firstPage: 1, lastPage: pageCount, data: buf }], failedPages };
    return { chunks: [], failedPages: Array.from({ length: pageCount }, (_, i) => i + 1) };
  }

  const chunks: PdfChunk[] = [];
  async function build(first: number, last: number): Promise<void> {
    const doc = await PDFDocument.create();
    const pages = await doc.copyPages(src, Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i));
    pages.forEach((p) => doc.addPage(p));
    const data = Buffer.from(await doc.save());
    if (data.length <= MAX_CHUNK_BYTES) {
      chunks.push({ firstPage: first, lastPage: last, data });
    } else if (first === last) {
      failedPages.push(first);
    } else {
      const mid = Math.floor((first + last) / 2);
      await build(first, mid);
      await build(mid + 1, last);
    }
  }
  if (pageCount <= PAGES_PER_CHUNK && buf.length <= MAX_CHUNK_BYTES) {
    chunks.push({ firstPage: 1, lastPage: pageCount, data: buf });
  } else {
    for (let first = 1; first <= pageCount; first += PAGES_PER_CHUNK) {
      await build(first, Math.min(pageCount, first + PAGES_PER_CHUNK - 1));
    }
  }
  return { chunks, failedPages };
}

export async function extractPdf(id: string, name: string, buf: Buffer): Promise<ExtractedFile> {
  const pdfjs = await loadPdfjs();
  let doc;
  let task: ReturnType<typeof pdfjs.getDocument> | undefined;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(buf),
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      cMapUrl: path.join(pdfjsRoot, 'cmaps') + path.sep,
      cMapPacked: true,
      standardFontDataUrl: path.join(pdfjsRoot, 'standard_fonts') + path.sep,
      wasmUrl: path.join(pdfjsRoot, 'wasm') + path.sep,
      verbosity: 0,
    });
    doc = await task.promise;
  } catch (e) {
    await task?.destroy().catch(() => undefined);
    const msg = String((e as Error)?.name ?? '');
    if (msg.includes('Password')) throw new Error('PDF je zaštićen lozinkom. Ukloni zaštitu i pokušaj ponovo.');
    throw new Error('PDF je oštećen ili se ne može otvoriti.');
  }

  const units: TextUnit[] = [];
  const raw: CandidateImage[] = [];
  const warnings: string[] = [];
  const scannedPages: number[] = [];
  const { OPS } = pdfjs;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (typeof item.str !== 'string') continue;
      text += item.str + (item.hasEOL ? '\n' : ' ');
    }
    text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const isScanned = text.length < SCANNED_TEXT_THRESHOLD;
    if (isScanned) scannedPages.push(p);
    if (text) units.push({ kind: 'page', number: p, text });

    const ops = await page.getOperatorList();
    const pageImages: RawImage[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) {
        const objId = ops.argsArray[i][0] as string;
        const objs = (objId.startsWith('g_') ? page.commonObjs : page.objs) as unknown as Parameters<typeof getObj>[0];
        const img = await getObj(objs, objId);
        if (img) pageImages.push(img);
      } else if (fn === OPS.paintInlineImageXObject) {
        pageImages.push(ops.argsArray[i][0] as RawImage);
      }
    }
    // A scanned page is one big picture of the page itself; we can't crop figures out of it,
    // and the model reads the page visually anyway, so it isn't offered as a separate image.
    const candidates = isScanned && pageImages.length <= 2 ? [] : pageImages;
    for (const img of candidates) {
      if (!img?.data || isTooSmall(img.width, img.height)) continue;
      try {
        const channels = img.kind === 1 ? 1 : channelsFor(img);
        if (!channels) continue;
        const rawBuf = img.kind === 1 ? expand1bpp(img) : Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
        const norm = await normalizeImage({ raw: rawBuf, width: img.width, height: img.height, channels });
        raw.push({
          id: '',
          fileId: id,
          location: { kind: 'page', number: p },
          mime: norm.mime,
          data: norm.data,
          width: norm.width,
          height: norm.height,
          context: text.slice(0, 600),
        });
      } catch {
        warnings.push(`${name}: slika na stranici ${p} nije mogla biti pročitana.`);
      }
    }
    page.cleanup();
  }
  const pageCount = doc.numPages;
  await task.destroy();

  const { kept, droppedRepeated } = dedupeImages(raw);
  kept.forEach((img, i) => (img.id = `${id}-i${i + 1}`));
  if (droppedRepeated) warnings.push(`${name}: ${droppedRepeated} ponavljajućih slika (logotipi, zaglavlja) izostavljeno kao dekorativno.`);
  if (scannedPages.length) {
    warnings.push(
      `${name}: ${scannedPages.length === pageCount ? 'sve stranice izgledaju' : `${scannedPages.length} stranica izgleda`} kao skenirani tekst; čitaju se optičkim prepoznavanjem pa provjeri tačnost.`,
    );
  }

  const { chunks, failedPages } = await chunkPdf(buf, pageCount);
  if (failedPages.length) {
    warnings.push(
      `${name}: ${failedPages.length} stranica nije moguće poslati na vizuelnu analizu (prevelike ili zaštićene); za njih se koristi samo izvučeni tekst.`,
    );
  }

  return { id, name, kind: 'pdf', pageCount, units, images: kept, pdfChunks: chunks, primaryImage: null, warnings };
}
