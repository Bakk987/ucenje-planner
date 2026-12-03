import type { CandidateImage, ExtractedFile, TextUnit } from './types';
import { isRasterImagePath, loadZip, parseRels, readText, relsPathFor, resolvePartPath, runText } from './ooxml';
import { isTooSmall, normalizeImage } from './images';

const HEADING_STYLE = /heading|naslov|title|berschrift|titre|titolo|nagłówek/i;

interface Block {
  type: 'p' | 'tbl';
  xml: string;
}

/** Splits the document body into top-level paragraphs and tables (tables may nest). */
export function splitBody(bodyXml: string): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  const openP = /<w:p[\s>]/g;
  const openT = /<w:tbl[\s>]/g;
  while (i < bodyXml.length) {
    openP.lastIndex = i;
    openT.lastIndex = i;
    const p = openP.exec(bodyXml);
    const t = openT.exec(bodyXml);
    if (!p && !t) break;
    if (t && (!p || t.index < p.index)) {
      // find the matching </w:tbl>, counting nested tables
      let depth = 0;
      const re = /<w:tbl[\s>]|<\/w:tbl>/g;
      re.lastIndex = t.index;
      let m: RegExpExecArray | null;
      let end = bodyXml.length;
      while ((m = re.exec(bodyXml))) {
        depth += m[0].startsWith('</') ? -1 : 1;
        if (depth === 0) {
          end = m.index + m[0].length;
          break;
        }
      }
      blocks.push({ type: 'tbl', xml: bodyXml.slice(t.index, end) });
      i = end;
    } else if (p) {
      // self-closing empty paragraph
      const selfClose = bodyXml.indexOf('/>', p.index);
      const close = bodyXml.indexOf('</w:p>', p.index);
      const nextOpen = bodyXml.indexOf('>', p.index);
      if (selfClose !== -1 && selfClose === nextOpen - 1) {
        i = selfClose + 2;
        continue;
      }
      const end = close === -1 ? bodyXml.length : close + 6;
      blocks.push({ type: 'p', xml: bodyXml.slice(p.index, end) });
      i = end;
    }
  }
  return blocks;
}

function tableText(xml: string): string {
  const rows = xml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) ?? [];
  return rows
    .map((row) => (row.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/g) ?? []).map((c) => runText(c).trim()).join(' | '))
    .filter((r) => r.replace(/\|/g, '').trim())
    .join('\n');
}

function imageRelIds(xml: string): string[] {
  const ids: string[] = [];
  const re = /<a:blip\b[^>]*\br:embed="([^"]+)"|<v:imagedata\b[^>]*\br:id="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) ids.push(m[1] ?? m[2]);
  return ids;
}

export async function extractDocx(id: string, name: string, buf: Buffer): Promise<ExtractedFile> {
  const zip = await loadZip(buf);
  const docXml = await readText(zip, 'word/document.xml');
  if (!docXml) throw new Error('DOCX nema glavni dokument (word/document.xml).');
  const rels = parseRels((await readText(zip, relsPathFor('word/document.xml'))) ?? '');
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(docXml)?.[1] ?? docXml;

  const units: TextUnit[] = [];
  const pending: { relId: string; paraIndex: number }[] = [];
  let heading: string | undefined;
  let n = 0;

  for (const block of splitBody(body)) {
    const text = block.type === 'tbl' ? tableText(block.xml) : runText(block.xml).trim();
    const blockImages = imageRelIds(block.xml);
    if (!text && blockImages.length === 0) continue;
    n++;
    if (block.type === 'p') {
      const style = /<w:pStyle w:val="([^"]+)"/.exec(block.xml)?.[1] ?? '';
      const isHeading = HEADING_STYLE.test(style) || /<w:outlineLvl\b/.test(block.xml);
      if (isHeading && text) heading = text;
      if (text) units.push({ kind: 'paragraph', number: n, text: isHeading ? `## ${text}` : text, heading });
    } else if (text) {
      units.push({ kind: 'paragraph', number: n, text: `[Tablica]\n${text}`, heading });
    }
    for (const r of blockImages) pending.push({ relId: r, paraIndex: n });
  }

  const images: CandidateImage[] = [];
  const warnings: string[] = [];
  let skippedFormats = 0;
  for (const { relId, paraIndex } of pending) {
    const rel = rels.get(relId);
    if (!rel || !isRasterImagePath(rel.target)) {
      if (rel && /\.(emf|wmf|svg)$/i.test(rel.target)) skippedFormats++;
      continue;
    }
    const file = zip.file(resolvePartPath('word/document.xml', rel.target));
    if (!file) continue;
    try {
      const norm = await normalizeImage(await file.async('nodebuffer'));
      if (isTooSmall(norm.width, norm.height)) continue;
      const near = units.filter((u) => Math.abs(u.number - paraIndex) <= 1).map((u) => u.text);
      images.push({
        id: `${id}-i${images.length + 1}`,
        fileId: id,
        location: { kind: 'paragraph', number: paraIndex },
        mime: norm.mime,
        data: norm.data,
        width: norm.width,
        height: norm.height,
        context: near.join('\n').slice(0, 600),
      });
    } catch {
      warnings.push(`${name}: jedna slika (odlomak ${paraIndex}) nije mogla biti pročitana.`);
    }
  }
  if (skippedFormats) {
    warnings.push(`${name}: ${skippedFormats} vektorskih slika (EMF/WMF/SVG) nije moguće prikazati u vodiču.`);
  }

  return { id, name, kind: 'docx', pageCount: null, units, images, pdfChunks: [], primaryImage: null, warnings };
}
