import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, fixFilename } from '../src/app';
import type { Config } from '../src/config';
import type { StructuredCaller, StructuredRequest } from '../src/ai/claude';
import { AnalysisError } from '../src/ai/claude';
import { NotesSchema } from '../src/ai/schemas';
import { makeDocx, makePptx } from './fixtures';

const config: Config = {
  port: 0, host: '127.0.0.1', model: 'test', maxFileBytes: 2 * 1024 * 1024, maxTotalBytes: 3 * 1024 * 1024,
  maxFiles: 3, appAccessToken: null, jobTtlMs: 60_000, rateLimitPer15Min: 100, hasApiKey: true,
};

/** Fake model: returns notes that cite the first location, and a guide built from them. */
function fakeCaller(log: StructuredRequest<unknown>[] = []): StructuredCaller {
  return (async (req: StructuredRequest<unknown>) => {
    log.push(req);
    if (req.schema === NotesSchema) {
      const text = req.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
      const fileId = /File (f\d+)/.exec(text)![1];
      const imageIds = [...text.matchAll(/Image id (f\d+-i\d+)/g)].map((m) => m[1]);
      return {
        detectedLanguage: 'hr', summary: 'Sažetak',
        topics: [{ title: 'Tema', location: { kind: 'paragraph', number: 1 }, points: [
          { kind: 'definition', term: 'Mitohondrij', content: 'organela', formula: '', location: { kind: 'paragraph', number: 2 }, uncertain: false, uncertaintyNote: '' },
        ] }],
        images: imageIds.map((id) => ({ id, useful: true, caption: 'Građa stanice', explanation: 'x' })),
        issues: [],
        _fileId: fileId,
      };
    }
    const text = (req.content[0] as { text: string }).text;
    const imageIds = [...text.matchAll(/- (f\d+-i\d+) /g)].map((m) => m[1]);
    return {
      title: 'Vodič', language: 'hr', summary: 's', coverageNote: 'procjena',
      priorities: [{ text: 'Mitohondrij', sectionId: 's1' }],
      sections: [{ id: 's1', title: 'Stanica', overview: '', items: [
        { kind: 'definition', term: 'Mitohondrij', content: 'organela', formula: '', importance: 'core', sourceRefs: [{ fileId: 'f1', kind: 'paragraph', number: 2 }], uncertain: false, uncertaintyNote: '' },
      ], imageIds, relatedSectionIds: [], sourceRefs: [] }],
      images: [], selfCheck: [{ question: 'Što je mitohondrij?', hint: 'organela', sectionId: 's1' }], warnings: [],
    };
  }) as StructuredCaller;
}

async function waitFor(app: Parameters<typeof request>[0], id: string) {
  for (let i = 0; i < 100; i++) {
    const r = await request(app).get(`/jobs/${id}`);
    if (r.body.stage === 'done' || r.body.stage === 'error') return r.body;
    await new Promise((res) => setTimeout(res, 30));
  }
  throw new Error('timeout');
}

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));
function make(caller = fakeCaller(), cfg = config) {
  const { app, jobs } = createApp(cfg, caller);
  cleanups.push(() => jobs.close());
  return { app, jobs };
}

describe('POST /jobs validation', () => {
  it('requires files, a subject and a valid target', async () => {
    const { app } = make();
    expect((await request(app).post('/jobs').field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '5')).status).toBe(400);
    const docx = await makeDocx();
    const noSubject = await request(app).post('/jobs').attach('files', docx, 'a.docx').field('scaleId', 'school-1-5').field('value', '5');
    expect(noSubject.status).toBe(400);
    const badGrade = await request(app).post('/jobs').attach('files', docx, 'a.docx').field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '9');
    expect(badGrade.status).toBe(400);
    expect(badGrade.body.error).toMatch(/ne postoji/);
  });

  it('rejects oversized files with a clear message', async () => {
    const { app } = make();
    const r = await request(app).post('/jobs').attach('files', Buffer.alloc(2.5 * 1024 * 1024, 1), 'big.pdf')
      .field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '5');
    expect(r.status).toBe(413);
    expect(r.body.error).toMatch(/prevelika/);
  });

  it('reports unsupported files instead of silently dropping them', async () => {
    const { app } = make();
    const only = await request(app).post('/jobs').attach('files', Buffer.from('plain text file'), 'notes.txt')
      .field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '5');
    expect(only.status).toBe(415);
    expect(only.body.rejected[0].name).toBe('notes.txt');

    const mixed = await request(app).post('/jobs').attach('files', await makeDocx(), 'a.docx').attach('files', Buffer.from('plain text file'), 'notes.txt')
      .field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '5');
    expect(mixed.status).toBe(202);
    expect(mixed.body.rejected).toHaveLength(1);
    const status = await waitFor(app, mixed.body.jobId);
    expect(status.fileWarnings.join(' ')).toMatch(/notes\.txt/);
  });

  it('enforces the optional access token', async () => {
    const { app } = make(fakeCaller(), { ...config, appAccessToken: 'secret-token' });
    expect((await request(app).get('/jobs/x')).status).toBe(401);
    expect((await request(app).get('/jobs/x').set('x-app-token', 'secret-token')).status).toBe(404);
  });

  it('answers 503 when the AI key is missing', async () => {
    const { app } = make(fakeCaller(), { ...config, hasApiKey: false });
    const r = await request(app).post('/jobs').attach('files', await makeDocx(), 'a.docx').field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '5');
    expect(r.status).toBe(503);
  });
});

describe('job lifecycle', () => {
  it('runs extraction → notes → guide and returns guide, sources and image data', async () => {
    const log: StructuredRequest<unknown>[] = [];
    const { app } = make(fakeCaller(log));
    const r = await request(app).post('/jobs')
      .attach('files', await makeDocx(), 'Stanica – ćelija.docx')
      .attach('files', await makePptx(), 'fizika.pptx')
      .field('subject', 'Biologija').field('scaleId', 'uni-6-10').field('value', '10');
    expect(r.status).toBe(202);
    const status = await waitFor(app, r.body.jobId);
    expect(status.stage).toBe('done');

    const result = await request(app).get(`/jobs/${r.body.jobId}/result`);
    expect(result.status).toBe(200);
    expect(result.body.sources.map((s: { name: string }) => s.name)).toEqual(['Stanica – ćelija.docx', 'fizika.pptx']);
    expect(result.body.guide.sections[0].items[0].sourceRefs[0]).toEqual({ fileId: 'f1', kind: 'paragraph', number: 2 });
    expect(Object.keys(result.body.imageData).sort()).toEqual(['f1-i1', 'f2-i1']);
    // synthesis prompt carried the target depth
    const synth = log.find((l) => l.schema !== NotesSchema)!;
    expect((synth.content[0] as { text: string }).text).toContain('Target: the top grade');

    expect((await request(app).delete(`/jobs/${r.body.jobId}`)).status).toBe(204);
    expect((await request(app).get(`/jobs/${r.body.jobId}`)).status).toBe(404);
  });

  it('surfaces a user-readable error when analysis fails', async () => {
    const failing = (async () => { throw new AnalysisError('rate limited', 'AI servis je trenutno preopterećen.'); }) as StructuredCaller;
    const { app } = make(failing);
    const r = await request(app).post('/jobs').attach('files', await makeDocx(), 'a.docx').field('subject', 'Bio').field('scaleId', 'school-1-5').field('value', '3');
    const status = await waitFor(app, r.body.jobId);
    expect(status.stage).toBe('error');
    expect(status.error).toBeTruthy();
    expect((await request(app).get(`/jobs/${r.body.jobId}/result`)).status).toBe(409);
  });
});

describe('fixFilename', () => {
  it('restores UTF-8 names decoded as latin1', () => {
    expect(fixFilename(Buffer.from('Fizika – čvrsta tijela.pdf', 'utf8').toString('latin1'))).toBe('Fizika – čvrsta tijela.pdf');
    expect(fixFilename('plain.pdf')).toBe('plain.pdf');
  });
});
