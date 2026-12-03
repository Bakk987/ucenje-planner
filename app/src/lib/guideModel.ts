/** Locally saved guide and pure helpers for progress and editing (unit-tested). */
import type { ResolvedTarget } from '@shared/grading';
import type { GuideItem, GuideSection, SourceFile, StudyGuideContent } from '@shared/guide';

export interface SavedGuide {
  id: string;
  version: 1;
  createdAt: string;
  updatedAt: string;
  subject: string;
  target: ResolvedTarget;
  sources: SourceFile[];
  content: StudyGuideContent;
  learnedSectionIds: string[];
  checkedSelfCheck: number[];
  /** Student's own notes per section. */
  notes: Record<string, string>;
}

export interface GuideSummary {
  id: string;
  title: string;
  subject: string;
  targetLabel: string;
  createdAt: string;
  updatedAt: string;
  sectionCount: number;
  learnedCount: number;
}

export function summarize(g: SavedGuide): GuideSummary {
  return {
    id: g.id,
    title: g.content.title,
    subject: g.subject,
    targetLabel: g.target.label,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
    sectionCount: g.content.sections.length,
    learnedCount: g.learnedSectionIds.filter((id) => g.content.sections.some((s) => s.id === id)).length,
  };
}

export function progress(g: SavedGuide): { learned: number; total: number; fraction: number } {
  const s = summarize(g);
  return { learned: s.learnedCount, total: s.sectionCount, fraction: s.sectionCount ? s.learnedCount / s.sectionCount : 0 };
}

function touch(g: SavedGuide, now: Date): SavedGuide {
  return { ...g, updatedAt: now.toISOString() };
}

export function toggleLearned(g: SavedGuide, sectionId: string, now = new Date()): SavedGuide {
  const has = g.learnedSectionIds.includes(sectionId);
  return touch({ ...g, learnedSectionIds: has ? g.learnedSectionIds.filter((x) => x !== sectionId) : [...g.learnedSectionIds, sectionId] }, now);
}

export function toggleSelfCheck(g: SavedGuide, index: number, now = new Date()): SavedGuide {
  const has = g.checkedSelfCheck.includes(index);
  return touch({ ...g, checkedSelfCheck: has ? g.checkedSelfCheck.filter((x) => x !== index) : [...g.checkedSelfCheck, index] }, now);
}

function mapSection(g: SavedGuide, sectionId: string, fn: (s: GuideSection) => GuideSection, now: Date): SavedGuide {
  if (!g.content.sections.some((s) => s.id === sectionId)) throw new Error('Dio vodiča nije pronađen.');
  return touch({ ...g, content: { ...g.content, sections: g.content.sections.map((s) => (s.id === sectionId ? fn(s) : s)) } }, now);
}

export function updateSectionText(
  g: SavedGuide,
  sectionId: string,
  patch: { title?: string; overview?: string },
  now = new Date(),
): SavedGuide {
  if (patch.title !== undefined && !patch.title.trim()) throw new Error('Naslov ne može biti prazan.');
  return mapSection(g, sectionId, (s) => ({ ...s, ...patch, title: (patch.title ?? s.title).trim() }), now);
}

export function updateItem(
  g: SavedGuide,
  sectionId: string,
  itemId: string,
  patch: Partial<Pick<GuideItem, 'term' | 'content' | 'formula' | 'importance'>>,
  now = new Date(),
): SavedGuide {
  return mapSection(
    g,
    sectionId,
    (s) => {
      if (!s.items.some((i) => i.id === itemId)) throw new Error('Stavka nije pronađena.');
      return { ...s, items: s.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) };
    },
    now,
  );
}

export function deleteItem(g: SavedGuide, sectionId: string, itemId: string, now = new Date()): SavedGuide {
  return mapSection(g, sectionId, (s) => ({ ...s, items: s.items.filter((i) => i.id !== itemId) }), now);
}

/** Adds the student's own item. It has no source, so it is labelled as the student's note. */
export function addItem(g: SavedGuide, sectionId: string, item: Pick<GuideItem, 'kind' | 'term' | 'content' | 'formula'>, now = new Date()): SavedGuide {
  if (!item.content.trim() && !item.formula.trim()) throw new Error('Upiši sadržaj stavke.');
  return mapSection(
    g,
    sectionId,
    (s) => ({
      ...s,
      items: [
        ...s.items,
        {
          ...item,
          id: `${s.id}-u${now.getTime()}`,
          importance: 'important',
          sourceRefs: [],
          uncertain: false,
          uncertaintyNote: '',
        },
      ],
    }),
    now,
  );
}

export function removeImage(g: SavedGuide, sectionId: string, imageId: string, now = new Date()): SavedGuide {
  return mapSection(g, sectionId, (s) => ({ ...s, imageIds: s.imageIds.filter((i) => i !== imageId) }), now);
}

export function setNote(g: SavedGuide, sectionId: string, text: string, now = new Date()): SavedGuide {
  const notes = { ...g.notes };
  if (text.trim()) notes[sectionId] = text;
  else delete notes[sectionId];
  return touch({ ...g, notes }, now);
}

/** True for items the student added (they have no source reference by design). */
export function isUserItem(item: GuideItem): boolean {
  return /-u\d+$/.test(item.id);
}
