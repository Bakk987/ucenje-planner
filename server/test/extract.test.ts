import { describe, expect, it } from 'vitest';
import { extractPdf } from '../src/extract/pdf';
import { extractDocx, splitBody } from '../src/extract/docx';
import { extractPptx } from '../src/extract/pptx';
import { extractFile } from '../src/extract';
import { detectFileType } from '../src/extract/fileType';
import { dedupeImages, isTooSmall } from '../src/extract/images';
import { makeDocx, makePdf, makePptx, solidJpg, solidPng } from './fixtures';

describe('detectFileType', () => {
  it('detects by magic bytes, not by extension', async () => {
    expect(detectFileType('a.pdf', Buffer.from('%PDF-1.7 xxxx')).kind).toBe('pdf');
    expect(detectFileType('photo.png', await solidJpg(10, 10)).kind).toBe('image');
    expect(detectFileType('x.docx', await makeDocx()).kind).toBe('docx');
  });
  it('rejects unsupported and mismatched files with a reason', () => {
    const r1 = detectFileType('notes.txt', Buffer.from('hello world, plain text'));
    expect(r1.kind).toBeNull();
    const r2 = detectFileType('fake.pdf', Buffer.from('not really a pdf file'));
    expect(r2).toMatchObject({ kind: null });
    expect((r2 as { reason: string }).reason).toMatch(/ekstenzij/);
    expect(detectFileType('old.doc', Buffer.from('\xd0\xcf\x11\xe0 legacy', 'latin1'))).toMatchObject({ kind: null });
  });
});

describe('extractPdf', () => {
  it('extracts per-page text, embedded images with page numbers, and a document chunk', async () => {
    const r = await extractPdf('f1', 'bio.pdf', await makePdf());
    expect(r.pageCount).toBe(2);
    expect(r.units.map((u) => [u.kind, u.number])).toEqual([['page', 1], ['page', 2]]);
    expect(r.units[0].text).toContain('Photosynthesis');
    expect(r.images.map((i) => i.location.number)).toEqual([1, 2]);
    expect(r.images[0].id).toBe('f1-i1');
    expect(r.pdfChunks).toHaveLength(1);
    expect(r.pdfChunks[0]).toMatchObject({ firstPage: 1, lastPage: 2 });
  });

  it('drops images repeated on many pages (logos) as decorative', async () => {
    const r = await extractPdf('f1', 'deck.pdf', await makePdf({ pages: 4, withLogo: true }));
    // two distinct content images (png/jpg) are each repeated twice, logo is repeated 4 times
    expect(r.images.every((i) => i.width >= 80)).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/ponavljaju/);
  });

  it('reports corrupt PDFs clearly', async () => {
    await expect(extractPdf('f1', 'bad.pdf', Buffer.from('%PDF-1.4 garbage garbage'))).rejects.toThrow(/oštećen/);
  });
});

describe('extractDocx', () => {
  it('splits body into paragraphs and tables', () => {
    const blocks = splitBody('<w:p><w:r><w:t>a</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'tbl']);
  });

  it('extracts headings, text, tables, math and images with paragraph numbers', async () => {
    const r = await extractDocx('f2', 'stanica.docx', await makeDocx());
    const texts = r.units.map((u) => u.text);
    expect(texts[0]).toBe('## Stanica');
    expect(texts).toContain('Mitohondrij je organela & elektrana stanice.');
    expect(texts.some((t) => t.includes('Ribosom | Sinteza proteina'))).toBe(true);
    expect(texts).toContain('E=mc²');
    expect(r.units[1].heading).toBe('Stanica');
    expect(r.images).toHaveLength(1);
    expect(r.images[0].location).toEqual({ kind: 'paragraph', number: 3 });
    expect(r.images[0].context).toContain('Slika 1');
  });
});

describe('extractPptx', () => {
  it('follows presentation order, reads titles and speaker notes, drops tiny icons', async () => {
    const r = await extractPptx('f3', 'fizika.pptx', await makePptx());
    expect(r.pageCount).toBe(2);
    expect(r.units[0]).toMatchObject({ kind: 'slide', number: 1 });
    expect(r.units[0].text).toContain('## Uvod');
    expect(r.units[0].text).toContain('Objasni inerciju.');
    expect(r.units[0].text).not.toMatch(/inerciju\. 1/);
    expect(r.units[1].text).toContain('F = m · a');
    expect(r.images).toHaveLength(1);
    expect(r.images[0].location).toEqual({ kind: 'slide', number: 1 });
  });
});

describe('extractFile', () => {
  it('returns an explicit error for unsupported files instead of dropping them', async () => {
    const r = await extractFile('f9', { name: 'notes.txt', data: Buffer.from('some plain text here') });
    expect(r.ok).toBe(false);
  });
  it('treats photos as primary image content', async () => {
    const r = await extractFile('f4', { name: 'tabla.jpg', data: await solidJpg(1200, 900) });
    expect(r.ok && r.file.primaryImage?.id).toBe('f4-i1');
  });
  it('warns about low-resolution photos', async () => {
    const r = await extractFile('f5', { name: 'mala.png', data: await solidPng(300, 200) });
    expect(r.ok && r.file.warnings.join(' ')).toMatch(/rezolucije/);
  });
});

describe('image helpers', () => {
  it('flags tiny images as decorative', () => {
    expect(isTooSmall(32, 32)).toBe(true);
    expect(isTooSmall(400, 300)).toBe(false);
    expect(isTooSmall(1000, 60)).toBe(true);
  });
  it('dedupes exact duplicates and drops images repeated 3+ times', () => {
    const mk = (id: string, s: string) => ({ id, fileId: 'f', location: { kind: 'page' as const, number: 1 }, mime: 'image/png' as const, data: Buffer.from(s), width: 200, height: 200, context: '' });
    const r = dedupeImages([mk('a', 'x'), mk('b', 'x'), mk('c', 'logo'), mk('d', 'logo'), mk('e', 'logo'), mk('f', 'y')]);
    expect(r.kept.map((i) => i.id)).toEqual(['a', 'f']);
    expect(r.droppedDuplicates).toBe(1);
    expect(r.droppedRepeated).toBe(3);
  });
});
