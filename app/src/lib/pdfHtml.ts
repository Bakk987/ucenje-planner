/**
 * Builds the printable HTML for a guide (pure; unit-tested). expo-print turns it into a PDF.
 * Images must be inlined as data URIs (local file URLs don't work in iOS print rendering).
 */
import type { GuideItem, GuideSection } from '@shared/guide';
import { COVERAGE_DISCLAIMER, formatDate, formatSourceRef, formatSourceRefs, IMPORTANCE_LABELS, KIND_LABELS } from './format';
import type { SavedGuide } from './guideModel';

export interface PdfOptions {
  includeImages: boolean;
  /** image id -> base64 (without data: prefix) */
  images: Record<string, string>;
  generatedAt?: Date;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Escapes text and keeps the line breaks and simple "- " lists the model writes. */
export function richText(s: string): string {
  const lines = s.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      if (!inList) out.push('<ul>');
      inList = true;
      out.push(`<li>${escapeHtml(bullet[1])}</li>`);
      continue;
    }
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
    if (line.trim()) out.push(`<p>${escapeHtml(line)}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

const CSS = `
@page { size: A4; margin: 16mm 14mm 18mm 14mm; }
* { box-sizing: border-box; }
body { font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif; color: #1B1F2A; font-size: 11.5pt; line-height: 1.45; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 4pt; line-height: 1.2; }
h2 { font-size: 15pt; margin: 18pt 0 6pt; padding-bottom: 3pt; border-bottom: 2px solid #2F4FD8; break-after: avoid; page-break-after: avoid; }
h3 { font-size: 12pt; margin: 10pt 0 4pt; break-after: avoid; page-break-after: avoid; }
p { margin: 0 0 4pt; }
ul { margin: 2pt 0 4pt 16pt; padding: 0; }
.meta { color: #4F5668; font-size: 10pt; margin-bottom: 10pt; }
.meta b { color: #1B1F2A; }
.box { border-radius: 6pt; padding: 8pt 10pt; margin: 8pt 0; break-inside: avoid; page-break-inside: avoid; }
.disclaimer { background: #FFF1DC; border-left: 4pt solid #8A4B00; font-size: 10pt; }
.priority { background: #E8ECFD; border-left: 4pt solid #2F4FD8; }
.priority ol { margin: 4pt 0 0 16pt; padding: 0; }
.toc ol { margin: 4pt 0 0 16pt; padding: 0; }
.toc li { margin: 1pt 0; }
.section-overview { color: #4F5668; margin-bottom: 6pt; }
.item { margin: 6pt 0; padding: 6pt 8pt; border-radius: 5pt; break-inside: avoid; page-break-inside: avoid; border-left: 3pt solid #D9DDE8; }
.item.definition { background: #E7F0FB; border-left-color: #1F5FA8; }
.item.formula { background: #F1EAFB; border-left-color: #6B3FA0; }
.item.example { background: #EAF6EF; border-left-color: #1E7A46; }
.kind { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .5pt; color: #4F5668; font-weight: 600; }
.term { font-weight: 700; }
.formula-text { font-family: 'Cambria Math', 'STIX Two Math', 'Times New Roman', serif; font-size: 13pt; padding: 4pt 0; white-space: pre-wrap; word-break: break-word; }
.src { font-size: 8.5pt; color: #4F5668; margin-top: 2pt; }
.uncertain { font-size: 9pt; color: #8A4B00; background: #FFF1DC; padding: 2pt 5pt; border-radius: 3pt; margin-top: 3pt; display: inline-block; }
.user-note { background: #F6F7FB; border: 1px dashed #4F5668; }
figure { margin: 8pt 0; text-align: center; break-inside: avoid; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 110mm; object-fit: contain; border: 1px solid #D9DDE8; border-radius: 4pt; }
figcaption { font-size: 9.5pt; color: #4F5668; margin-top: 3pt; text-align: left; }
.check li { list-style: none; margin: 4pt 0; break-inside: avoid; }
.check { margin-left: 0; }
.cb { display: inline-block; width: 10pt; height: 10pt; border: 1.2pt solid #1B1F2A; border-radius: 2pt; margin-right: 6pt; vertical-align: -1pt; text-align: center; font-size: 8pt; line-height: 9pt; }
.hint { color: #4F5668; font-size: 9.5pt; margin-left: 16pt; }
.learned { color: #1E7A46; font-size: 9pt; font-weight: 600; }
.warnings { background: #FCE8E6; border-left: 4pt solid #B3261E; font-size: 10pt; }
.footer { margin-top: 18pt; font-size: 8.5pt; color: #4F5668; border-top: 1px solid #D9DDE8; padding-top: 6pt; }
.page-break { break-before: page; page-break-before: always; }
`;

function itemHtml(item: GuideItem, g: SavedGuide): string {
  const kindClass = item.kind === 'definition' || item.kind === 'formula' || item.kind === 'example' ? item.kind : '';
  const importance = item.importance === 'core' ? ` · ${IMPORTANCE_LABELS.core}` : '';
  const userAdded = item.sourceRefs.length === 0 && /-u\d+$/.test(item.id);
  return `<div class="item ${kindClass}">
<div class="kind">${escapeHtml(KIND_LABELS[item.kind])}${importance}</div>
${item.term ? `<div class="term">${escapeHtml(item.term)}</div>` : ''}
${item.formula ? `<div class="formula-text">${escapeHtml(item.formula)}</div>` : ''}
${item.content ? richText(item.content) : ''}
${item.sourceRefs.length ? `<div class="src">Izvor: ${escapeHtml(formatSourceRefs(item.sourceRefs, g.sources))}</div>` : ''}
${userAdded ? '<div class="src">Tvoja bilješka</div>' : ''}
${item.uncertain ? `<div class="uncertain">⚠ Provjeri u izvoru${item.uncertaintyNote ? `: ${escapeHtml(item.uncertaintyNote)}` : ''}</div>` : ''}
</div>`;
}

function sectionHtml(s: GuideSection, index: number, g: SavedGuide, opts: PdfOptions): string {
  const learned = g.learnedSectionIds.includes(s.id) ? ' <span class="learned">✓ naučeno</span>' : '';
  const images = opts.includeImages
    ? s.imageIds
        .map((id) => {
          const meta = g.content.images.find((i) => i.id === id);
          const data = opts.images[id];
          if (!meta || !data) return '';
          const caption = [meta.caption, meta.explanation].filter(Boolean).map(escapeHtml).join(' – ');
          return `<figure><img src="data:${meta.mimeType};base64,${data}" alt="${escapeHtml(meta.caption)}"/><figcaption>${caption}<br/><span class="src">Izvor: ${escapeHtml(
            formatSourceRef(meta.sourceRef, g.sources),
          )}</span></figcaption></figure>`;
        })
        .join('')
    : '';
  const note = g.notes[s.id] ? `<div class="box user-note"><div class="kind">Moja bilješka</div>${richText(g.notes[s.id])}</div>` : '';
  return `<section id="${escapeHtml(s.id)}">
<h2>${index + 1}. ${escapeHtml(s.title)}${learned}</h2>
${s.overview ? `<div class="section-overview">${richText(s.overview)}</div>` : ''}
${s.items.map((i) => itemHtml(i, g)).join('')}
${images}
${note}
${s.sourceRefs.length ? `<div class="src">Izvori za ovaj dio: ${escapeHtml(formatSourceRefs(s.sourceRefs, g.sources))}</div>` : ''}
</section>`;
}

export function buildGuideHtml(g: SavedGuide, opts: PdfOptions): string {
  const c = g.content;
  const sectionTitle = (id: string | null) => {
    const i = c.sections.findIndex((s) => s.id === id);
    return i >= 0 ? ` <span class="src">(→ ${i + 1}. ${escapeHtml(c.sections[i].title)})</span>` : '';
  };
  const toc =
    c.sections.length >= 4
      ? `<div class="box toc"><b>Sadržaj</b><ol>${c.sections.map((s) => `<li>${escapeHtml(s.title)}</li>`).join('')}</ol></div>`
      : '';
  const priorities = c.priorities.length
    ? `<div class="box priority"><b>Prvo nauči ovo</b><ol>${c.priorities.map((p) => `<li>${escapeHtml(p.text)}${sectionTitle(p.sectionId)}</li>`).join('')}</ol></div>`
    : '';
  const selfCheck = c.selfCheck.length
    ? `<h2>Provjeri svoje znanje</h2><ul class="check">${c.selfCheck
        .map(
          (q, i) =>
            `<li><span class="cb">${g.checkedSelfCheck.includes(i) ? '✓' : ''}</span>${escapeHtml(q.question)}${
              q.hint ? `<div class="hint">Pomoć: ${escapeHtml(q.hint)}</div>` : ''
            }</li>`,
        )
        .join('')}</ul>`
    : '';
  const reviewList = `<h2>Kontrolna lista za ponavljanje</h2><ul class="check">${c.sections
    .map((s) => `<li><span class="cb">${g.learnedSectionIds.includes(s.id) ? '✓' : ''}</span>${escapeHtml(s.title)}</li>`)
    .join('')}</ul>`;
  const warnings = c.warnings.length
    ? `<div class="box warnings"><b>Napomene o obradi materijala</b><ul>${c.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`
    : '';
  const sources = `<h3>Izvori</h3><ul>${g.sources.map((s) => `<li>${escapeHtml(s.name)}</li>`).join('')}</ul>`;
  const generated = formatDate((opts.generatedAt ?? new Date()).toISOString());

  return `<!DOCTYPE html>
<html lang="${escapeHtml(c.language || 'und')}">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${escapeHtml(c.title)}</title><style>${CSS}</style></head>
<body>
<h1>${escapeHtml(c.title)}</h1>
<div class="meta"><b>Predmet:</b> ${escapeHtml(g.subject)} &nbsp;·&nbsp; <b>Cilj:</b> ${escapeHtml(g.target.label)} (${escapeHtml(g.target.scaleName)}) &nbsp;·&nbsp; ${generated}</div>
${c.summary ? richText(c.summary) : ''}
<div class="box disclaimer">${escapeHtml(c.coverageNote ? `${c.coverageNote} ` : '')}${escapeHtml(COVERAGE_DISCLAIMER)}</div>
${priorities}
${toc}
${warnings}
${c.sections.map((s, i) => sectionHtml(s, i, g, opts)).join('\n')}
${selfCheck}
${reviewList}
${sources}
<div class="footer">Izrađeno aplikacijom Vodič za učenje na osnovu učitanih materijala. Stavke označene s ⚠ provjeri u izvoru.</div>
</body></html>`;
}

/** File-system-safe PDF name from the guide title. */
export function pdfFileName(title: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'vodic'}.pdf`;
}
