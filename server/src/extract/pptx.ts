import type { CandidateImage, ExtractedFile, TextUnit } from './types';
import { isRasterImagePath, loadZip, parseRels, readText, relsPathFor, resolvePartPath, runText } from './ooxml';
import { dedupeImages, isTooSmall, normalizeImage } from './images';

/** Returns slide part paths in presentation order. */
async function slideOrder(zip: Awaited<ReturnType<typeof loadZip>>): Promise<string[]> {
  const pres = await readText(zip, 'ppt/presentation.xml');
  const presRels = parseRels((await readText(zip, 'ppt/_rels/presentation.xml.rels')) ?? '');
  const ordered: string[] = [];
  if (pres) {
    const re = /<p:sldId\b[^>]*\br:id="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pres))) {
      const rel = presRels.get(m[1]);
      if (rel) ordered.push(resolvePartPath('ppt/presentation.xml', rel.target));
    }
  }
  if (ordered.length) return ordered;
  // Fallback: numeric order of slide files
  return Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
}

function paragraphs(xml: string): string[] {
  return (xml.match(/<a:p>[\s\S]*?<\/a:p>|<a:p\b[^/]*?>[\s\S]*?<\/a:p>/g) ?? [])
    .map((p) => runText(p).trim())
    .filter(Boolean);
}

function slideTitle(xml: string): string | null {
  const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g) ?? [];
  for (const sp of shapes) {
    if (/<p:ph\b[^>]*type="(title|ctrTitle)"/.test(sp)) {
      const t = paragraphs(sp).join(' ').trim();
      if (t) return t;
    }
  }
  return null;
}

export async function extractPptx(id: string, name: string, buf: Buffer): Promise<ExtractedFile> {
  const zip = await loadZip(buf);
  const slides = await slideOrder(zip);
  if (slides.length === 0) throw new Error('PPTX ne sadrži nijedan slajd.');

  const units: TextUnit[] = [];
  const raw: CandidateImage[] = [];
  const warnings: string[] = [];
  let vectorSkipped = 0;

  for (let i = 0; i < slides.length; i++) {
    const slidePath = slides[i];
    const num = i + 1;
    const xml = (await readText(zip, slidePath)) ?? '';
    const rels = parseRels((await readText(zip, relsPathFor(slidePath))) ?? '');
    const title = slideTitle(xml);
    const body = paragraphs(xml);

    // Speaker notes often contain the actual explanation.
    let notes: string[] = [];
    for (const rel of rels.values()) {
      if (rel.type.endsWith('/notesSlide')) {
        const notesXml = await readText(zip, resolvePartPath(slidePath, rel.target));
        if (notesXml) notes = paragraphs(notesXml).filter((t) => !/^\d+$/.test(t));
      }
    }
    const textParts = [title ? `## ${title}` : '', ...body.filter((t) => t !== title)];
    if (notes.length) textParts.push(`[Bilješke predavača] ${notes.join(' ')}`);
    const text = textParts.filter(Boolean).join('\n');
    if (text) units.push({ kind: 'slide', number: num, text });

    const blipRe = /<a:blip\b[^>]*\br:embed="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = blipRe.exec(xml))) {
      const rel = rels.get(m[1]);
      if (!rel) continue;
      if (!isRasterImagePath(rel.target)) {
        if (/\.(emf|wmf|svg)$/i.test(rel.target)) vectorSkipped++;
        continue;
      }
      const f = zip.file(resolvePartPath(slidePath, rel.target));
      if (!f) continue;
      try {
        const norm = await normalizeImage(await f.async('nodebuffer'));
        if (isTooSmall(norm.width, norm.height)) continue;
        raw.push({
          id: '',
          fileId: id,
          location: { kind: 'slide', number: num },
          mime: norm.mime,
          data: norm.data,
          width: norm.width,
          height: norm.height,
          context: text.slice(0, 600),
        });
      } catch {
        warnings.push(`${name}: slika na slajdu ${num} nije mogla biti pročitana.`);
      }
    }
  }

  const { kept, droppedRepeated } = dedupeImages(raw);
  kept.forEach((img, i) => (img.id = `${id}-i${i + 1}`));
  if (droppedRepeated) warnings.push(`${name}: ${droppedRepeated} ponavljajućih slika (logotipi, pozadine) izostavljeno kao dekorativno.`);
  if (vectorSkipped) warnings.push(`${name}: ${vectorSkipped} vektorskih slika (EMF/WMF/SVG) nije moguće prikazati u vodiču.`);

  return { id, name, kind: 'pptx', pageCount: slides.length, units, images: kept, pdfChunks: [], primaryImage: null, warnings };
}
