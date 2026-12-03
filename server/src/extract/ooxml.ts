/**
 * Minimal helpers for reading Office Open XML (DOCX/PPTX) parts with regular expressions.
 * We only need text runs, paragraph boundaries, styles and image relationships, so a full
 * XML DOM is unnecessary.
 */
import JSZip from 'jszip';

export function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

/** Parses a .rels part into a map of relationship id -> target path. */
export function parseRels(xml: string): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  const re = /<Relationship\b([^>]*)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
    const type = /\bType="([^"]+)"/.exec(attrs)?.[1] ?? '';
    if (id && target) map.set(id, { target: decodeXmlEntities(target), type });
  }
  return map;
}

/** Resolves a relationship target relative to the part that references it. */
export function resolvePartPath(fromPart: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const base = fromPart.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') base.pop();
    else if (seg !== '.') base.push(seg);
  }
  return base.join('/');
}

export function relsPathFor(part: string): string {
  const parts = part.split('/');
  const file = parts.pop()!;
  return [...parts, '_rels', `${file}.rels`].join('/');
}

export async function loadZip(buf: Buffer): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(buf);
  } catch {
    throw new Error('Datoteka je oštećena ili nije ispravan Office dokument.');
  }
}

export async function readText(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path);
  return f ? f.async('string') : null;
}

/** Extracts the visible text of an XML fragment: text runs (w:t / a:t / m:t), tabs and breaks. */
export function runText(fragment: string): string {
  let out = '';
  const re = /<(w|a|m):t\b[^>]*>([\s\S]*?)<\/\1:t>|<w:tab\/>|<w:br\/>|<a:br\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fragment))) {
    if (m[2] !== undefined) out += decodeXmlEntities(m[2]);
    else if (m[0].includes('tab')) out += '\t';
    else out += '\n';
  }
  return out;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|tiff?|webp)$/i;
export function isRasterImagePath(p: string): boolean {
  return IMAGE_EXT.test(p);
}
