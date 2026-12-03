import { addItem, deleteItem, isUserItem, progress, removeImage, setNote, summarize, toggleLearned, toggleSelfCheck, updateItem, updateSectionText } from '@/lib/guideModel';
import { sampleGuide } from '../__fixtures__/sampleGuide';

const now = new Date('2026-12-02T08:00:00.000Z');

describe('learning progress', () => {
  it('toggles sections and counts progress', () => {
    let g = toggleLearned(sampleGuide(), 's1', now);
    expect(progress(g)).toEqual({ learned: 1, total: 2, fraction: 0.5 });
    expect(g.updatedAt).toBe(now.toISOString());
    g = toggleLearned(g, 's1', now);
    expect(progress(g).learned).toBe(0);
  });
  it('ignores learned ids of deleted sections in the summary', () => {
    const g = { ...sampleGuide(), learnedSectionIds: ['s1', 'gone'] };
    expect(summarize(g).learnedCount).toBe(1);
  });
  it('toggles self-check questions', () => {
    expect(toggleSelfCheck(sampleGuide(), 0, now).checkedSelfCheck).toEqual([0]);
  });
});

describe('editing', () => {
  it('updates section text and rejects empty titles', () => {
    const g = updateSectionText(sampleGuide(), 's1', { title: '  Brzina i put ' }, now);
    expect(g.content.sections[0].title).toBe('Brzina i put');
    expect(() => updateSectionText(sampleGuide(), 's1', { title: ' ' })).toThrow(/prazan/);
  });
  it('edits and deletes items without touching other sections', () => {
    const original = sampleGuide();
    const g = updateItem(original, 's1', 's1-1', { formula: 'v = Δs / Δt' }, now);
    expect(g.content.sections[0].items[0].formula).toBe('v = Δs / Δt');
    expect(g.content.sections[1]).toBe(original.content.sections[1]);
    expect(deleteItem(g, 's1', 's1-2', now).content.sections[0].items).toHaveLength(1);
    expect(() => updateItem(original, 's1', 'nope', {})).toThrow();
  });
  it('labels student-added items as their own (no source)', () => {
    const g = addItem(sampleGuide(), 's2', { kind: 'example', term: 'Autobus', content: 'Kočenje', formula: '' }, now);
    const added = g.content.sections[1].items[1];
    expect(added.sourceRefs).toEqual([]);
    expect(isUserItem(added)).toBe(true);
    expect(isUserItem(g.content.sections[1].items[0])).toBe(false);
    expect(() => addItem(sampleGuide(), 's2', { kind: 'fact', term: 'x', content: ' ', formula: '' })).toThrow();
  });
  it('removes images and stores/clears notes', () => {
    expect(removeImage(sampleGuide(), 's1', 'f1-i1', now).content.sections[0].imageIds).toEqual([]);
    const g = setNote(sampleGuide(), 's1', 'pitati profesora', now);
    expect(g.notes).toEqual({ s1: 'pitati profesora' });
    expect(setNote(g, 's1', '  ', now).notes).toEqual({});
  });
});
