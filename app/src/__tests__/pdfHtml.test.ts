import { buildGuideHtml, escapeHtml, pdfFileName, richText } from '@/lib/pdfHtml';
import { formatSourceRef, formatSourceRefs } from '@/lib/format';
import { toggleLearned } from '@/lib/guideModel';
import { sampleGuide } from '../__fixtures__/sampleGuide';

describe('format', () => {
  it('formats source references by file type and groups pages', () => {
    const g = sampleGuide();
    expect(formatSourceRef({ fileId: 'f2', kind: 'slide', number: 4 }, g.sources)).toBe('predavanje.pptx, slajd 4');
    expect(formatSourceRef({ fileId: 'zz', kind: 'page', number: 1 }, g.sources)).toBe('nepoznat izvor, str. 1');
    expect(
      formatSourceRefs(
        [{ fileId: 'f1', kind: 'page', number: 5 }, { fileId: 'f1', kind: 'page', number: 3 }, { fileId: 'f2', kind: 'slide', number: 1 }],
        g.sources,
      ),
    ).toBe('skripta.pdf, str. 3, 5; predavanje.pptx, slajd 1');
  });
});

describe('buildGuideHtml', () => {
  const g = toggleLearned(sampleGuide(), 's2');
  const html = buildGuideHtml(g, { includeImages: true, images: { 'f1-i1': 'QUJD' }, generatedAt: new Date('2026-12-02T10:00:00Z') });

  it('is a complete, escaped HTML document with the source language', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="hr">');
    expect(html).toContain('Kinematika &lt;i&gt;&amp;&lt;/i&gt; dinamika');
    expect(html).not.toContain('<i>&</i>');
  });

  it('includes title, subject, target, priorities, disclaimer and self-check', () => {
    expect(html).toContain('<b>Predmet:</b> Fizika');
    expect(html).toContain('5 – odličan');
    expect(html).toContain('Prvo nauči ovo');
    expect(html).toContain('(→ 2. Newtonovi zakoni)');
    expect(html).toContain('Ne garantuje određenu ocjenu');
    expect(html).toContain('Provjeri svoje znanje');
    expect(html).toContain('Kontrolna lista za ponavljanje');
  });

  it('renders formulas, definitions, sources, uncertainty and learned state', () => {
    expect(html).toContain('<div class="formula-text">v = s / t</div>');
    expect(html).toContain('class="item definition"');
    expect(html).toContain('Izvor: skripta.pdf, str. 3, 5');
    expect(html).toContain('⚠ Provjeri u izvoru: nečitko');
    expect(html).toMatch(/Newtonovi zakoni <span class="learned">✓ naučeno/);
    expect(html).toContain('<ul><li>prva stavka</li><li>druga stavka</li></ul>');
  });

  it('inlines images as data URIs with caption and source, or omits them', () => {
    expect(html).toContain('src="data:image/png;base64,QUJD"');
    expect(html).toContain('Graf s-t – Nagib je brzina.');
    expect(html).toContain('Izvor: skripta.pdf, str. 4');
    const noImg = buildGuideHtml(g, { includeImages: false, images: { 'f1-i1': 'QUJD' } });
    expect(noImg).not.toContain('data:image');
  });

  it('adds a table of contents only for longer guides and lists warnings', () => {
    expect(html).not.toContain('<b>Sadržaj</b>');
    const long = sampleGuide();
    long.content.sections = [...long.content.sections, ...long.content.sections.map((s) => ({ ...s, id: `${s.id}b` }))];
    expect(buildGuideHtml(long, { includeImages: false, images: {} })).toContain('<b>Sadržaj</b>');
    expect(html).toContain('Napomene o obradi materijala');
  });
});

describe('helpers', () => {
  it('escapes HTML and keeps lists', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(richText('a\n1. b\n2. c\nd')).toBe('<p>a</p><ul><li>b</li><li>c</li></ul><p>d</p>');
  });
  it('makes safe PDF file names from local titles', () => {
    expect(pdfFileName('Đaci: Čvrsta tijela / ćelija')).toBe('Djaci-Cvrsta-tijela-celija.pdf');
    expect(pdfFileName('???')).toBe('vodic.pdf');
  });
});
