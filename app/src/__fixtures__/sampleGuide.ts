import type { SavedGuide } from '@/lib/guideModel';

export function sampleGuide(): SavedGuide {
  return {
    id: 'g1',
    version: 1,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    subject: 'Fizika',
    target: { scaleId: 'school-1-5', scaleName: 'Ocjene 1–5', value: '5', label: '5 – odličan', tier: 'excellent' },
    sources: [
      { id: 'f1', name: 'skripta.pdf', kind: 'pdf', pageCount: 20 },
      { id: 'f2', name: 'predavanje.pptx', kind: 'pptx', pageCount: 12 },
    ],
    content: {
      title: 'Kinematika <i>&</i> dinamika',
      language: 'hr',
      summary: 'Gibanje tijela.',
      coverageNote: 'Pokriva poglavlja 1–3.',
      priorities: [{ text: 'Newtonovi zakoni', sectionId: 's2' }],
      sections: [
        {
          id: 's1',
          title: 'Brzina',
          overview: 'Uvod\n- prva stavka\n- druga stavka',
          items: [
            { id: 's1-1', kind: 'formula', term: 'Srednja brzina', content: 'Put kroz vrijeme.', formula: 'v = s / t', importance: 'core', sourceRefs: [{ fileId: 'f1', kind: 'page', number: 3 }, { fileId: 'f1', kind: 'page', number: 5 }], uncertain: false, uncertaintyNote: '' },
            { id: 's1-2', kind: 'fact', term: '', content: 'Mutna tablica', formula: '', importance: 'extra', sourceRefs: [{ fileId: 'f2', kind: 'slide', number: 4 }], uncertain: true, uncertaintyNote: 'nečitko' },
          ],
          imageIds: ['f1-i1'],
          relatedSectionIds: ['s2'],
          sourceRefs: [],
        },
        {
          id: 's2',
          title: 'Newtonovi zakoni',
          overview: '',
          items: [{ id: 's2-1', kind: 'definition', term: 'Inercija', content: 'Tijelo miruje…', formula: '', importance: 'important', sourceRefs: [{ fileId: 'f2', kind: 'slide', number: 2 }], uncertain: false, uncertaintyNote: '' }],
          imageIds: [],
          relatedSectionIds: [],
          sourceRefs: [],
        },
      ],
      images: [{ id: 'f1-i1', caption: 'Graf s-t', explanation: 'Nagib je brzina.', sourceRef: { fileId: 'f1', kind: 'page', number: 4 }, mimeType: 'image/png', width: 800, height: 600 }],
      selfCheck: [{ question: 'Što je inercija?', hint: 'Dio 2', sectionId: 's2' }],
      warnings: ['skripta.pdf: 2 stranice izgledaju kao skenirani tekst'],
    },
    learnedSectionIds: [],
    checkedSelfCheck: [],
    notes: {},
  };
}
