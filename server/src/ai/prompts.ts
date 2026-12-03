import type { ResolvedTarget } from '../../../shared/grading';
import { depthInstructions } from '../../../shared/grading';
import type { SourceFile } from '../../../shared/guide';
import type { CandidateImage } from '../extract/types';
import type { Notes } from './schemas';

export const EXTRACTION_SYSTEM = `You read a student's course material (lecture notes, slides, textbook pages, scans or photos of notes) and record faithful study notes from it. A later step turns your notes into a study guide, so completeness and accuracy matter more than brevity.

What to record:
- Every heading/topic, and under it the key concepts, definitions, formulas, important facts, examples and processes/procedures.
- Keep definitions and formulas exactly as the source states them. Write formulas in readable plain text with Unicode symbols (e.g. "v = s / t", "x = (−b ± √(b² − 4ac)) / 2a", "∫₀¹ x² dx = 1/3"); keep the source's symbols and explain them briefly when the source does.
- Keep relationships between concepts (cause/effect, part-of, comparisons) in the content of the points.
- Write in the language of the source material. Do not translate.
- For each topic and point, give its location: the page number for PDFs (use the page numbers stated in the message, which refer to the original document), the slide number for presentations, the paragraph number [¶n] for Word documents, or kind "image" for a photo. Use kind "unknown" with number null if you can't tell.

Accuracy rules:
- Only record what the material actually says. Never add facts, definitions or formulas from your own knowledge, even if the source seems incomplete.
- If text is blurry, handwritten and hard to read, cut off, or a formula is ambiguous, still record your best reading but set uncertain=true and say what is unclear in uncertaintyNote. Also list unreadable or missing parts in issues.
- Skip administrative content (course schedules, contact info, grading rules) unless it states what will be examined.

Images: for each image listed by id, decide whether it helps learning (diagrams, charts, labelled figures, worked examples, tables as images, maps) or is decorative (logos, stock photos, backgrounds, icons, portraits without content). Give a short caption (use the source's own caption if it has one) and a one or two sentence explanation of what the student should notice, grounded in the image and its nearby text. Return one entry for every listed image id, and do not invent ids.`;

export function synthesisSystem(): string {
  return `You turn faithful notes from a student's course material into a focused study guide for a specific target grade.

Principles:
- Use only the information in the notes. Do not add facts, definitions, formulas or examples that the notes do not contain. If something important seems to be missing or contradictory in the material, say so in warnings rather than filling the gap.
- Carry over every uncertain flag from the notes (uncertain=true with the note) and never present an uncertain reading as certain.
- Write in the language of the source material. If sources use several languages, use the main one and keep technical terms as they appear in the sources.
- Make it a study guide, not a copy: group related points into well-named sections in a logical learning order, merge duplicates across files, write concise explanations, keep definitions and formulas exactly as in the notes, and note the relationships between sections with relatedSectionIds.
- Every item needs at least one sourceRef pointing to where it came from (fileId plus the location kind and number from the notes), so the student can check it.
- importance: "core" = must know for the target, "important" = expected, "extra" = useful detail. Choose depth and breadth to fit the target described below, but never drop something the material presents as fundamental.
- Images: pick from the listed useful images only those that genuinely help understanding a section; reference them by id in that section's imageIds (each image in at most one section) and give each chosen image a caption and short explanation in images.
- priorities: 3 to 8 short, concrete "learn this first" points, each linked to a section id where possible.
- selfCheck: questions that check the key points of the guide (roughly 1–3 per section), each with a short hint pointing to the answer in the guide; the questions must be answerable from the guide.
- coverageNote: one or two sentences saying what the guide covers relative to the uploaded material and that it is an estimate based only on the uploaded material, not a guarantee of any grade.
- Section ids: "s1", "s2", … in order.`;
}

export function synthesisUserText(args: {
  subject: string;
  target: ResolvedTarget;
  sources: SourceFile[];
  notesText: string;
  imagesText: string;
}): string {
  const { subject, target, sources, notesText, imagesText } = args;
  const files = sources
    .map((s) => `- ${s.id}: "${s.name}" (${s.kind}${s.pageCount ? `, ${s.pageCount} ${s.kind === 'pptx' ? 'slides' : 'pages'}` : ''})`)
    .join('\n');
  return `Subject / course: ${subject}
Target grade: ${target.label} on the scale "${target.scaleName}".
${depthInstructions(target.tier)}

Source files:
${files}

<notes>
${notesText}
</notes>

<useful_images>
${imagesText || '(none)'}
</useful_images>

Write the study guide.`;
}

function loc(l: { kind: string; number: number | null }): string {
  if (l.kind === 'unknown' || l.number === null) return l.kind === 'image' ? 'image' : '?';
  const short: Record<string, string> = { page: 'p.', slide: 'slide', paragraph: '¶', image: 'image' };
  return `${short[l.kind] ?? l.kind} ${l.number}`;
}

/** Renders the per-chunk notes compactly for the synthesis step. */
export function renderNotes(fileId: string, label: string, notes: Notes): string {
  const lines: string[] = [`## ${fileId} — ${label} [language: ${notes.detectedLanguage}]`, notes.summary];
  for (const t of notes.topics) {
    lines.push(`### ${t.title} (${fileId}, ${loc(t.location)})`);
    for (const p of t.points) {
      const head = `- [${p.kind}] ${p.term ? `${p.term}: ` : ''}${p.content}`;
      const formula = p.formula ? ` | formula: ${p.formula}` : '';
      const unc = p.uncertain ? ` | UNCERTAIN: ${p.uncertaintyNote || 'unclear in source'}` : '';
      lines.push(`${head}${formula} (${fileId}, ${loc(p.location)})${unc}`);
    }
  }
  if (notes.issues.length) {
    lines.push('Extraction issues:');
    for (const i of notes.issues) lines.push(`- (${fileId}, ${loc(i.location)}) ${i.description}`);
  }
  return lines.join('\n');
}

export function renderImageList(images: { image: CandidateImage; caption: string; explanation: string }[]): string {
  return images
    .map(({ image, caption, explanation }) => `- ${image.id} (${image.fileId}, ${loc(image.location)}): ${caption}${explanation ? ` — ${explanation}` : ''}`)
    .join('\n');
}

export function imageLabel(img: CandidateImage): string {
  const context = img.context ? ` Nearby text: "${img.context.replace(/\s+/g, ' ').slice(0, 300)}"` : '';
  return `Image id ${img.id} (${loc(img.location)}).${context}`;
}
