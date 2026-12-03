import { timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { resolveTarget, type GradeTarget } from '../../shared/grading';
import type { Config } from './config';
import { JobStore } from './jobs';
import { detectFileType } from './extract/fileType';
import { runAnalysis } from './ai/pipeline';
import { AnalysisError, type StructuredCaller } from './ai/claude';

/** multer decodes multipart filenames as latin1; restore UTF-8 names such as "Biologija – ćelija.pdf". */
export function fixFilename(name: string): string {
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('�') ? name : utf8;
}

export function createApp(config: Config, call: StructuredCaller, jobs = new JobStore(config.jobTtlMs)) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const requireToken = (req: Request, res: Response, next: NextFunction) => {
    if (!config.appAccessToken) return next();
    const given = Buffer.from(String(req.header('x-app-token') ?? ''));
    const expected = Buffer.from(config.appAccessToken);
    if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
    res.status(401).json({ error: 'Pristup odbijen.' });
  };

  app.get('/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: config.hasApiKey, maxFileMb: config.maxFileBytes / 1048576, maxTotalMb: config.maxTotalBytes / 1048576, maxFiles: config.maxFiles });
  });

  const upload = multer({
    storage: multer.memoryStorage(), // never written to disk
    limits: { fileSize: config.maxFileBytes, files: config.maxFiles, fields: 10, fieldSize: 10_000 },
  });

  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.rateLimitPer15Min, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Previše zahtjeva. Pokušaj ponovo za nekoliko minuta.' } });

  app.post('/jobs', requireToken, limiter, (req, res, next) => {
    upload.array('files', config.maxFiles)(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        const messages: Record<string, string> = {
          LIMIT_FILE_SIZE: `Datoteka je prevelika (najviše ${config.maxFileBytes / 1048576} MB po datoteci).`,
          LIMIT_FILE_COUNT: `Previše datoteka (najviše ${config.maxFiles}).`,
          LIMIT_UNEXPECTED_FILE: `Previše datoteka (najviše ${config.maxFiles}).`,
        };
        res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: messages[err.code] ?? 'Neispravan zahtjev.' });
        return;
      }
      if (err) return next(err);

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Dodaj barem jednu datoteku.' });
        return;
      }
      const total = files.reduce((s, f) => s + f.size, 0);
      if (total > config.maxTotalBytes) {
        res.status(413).json({ error: `Ukupna veličina datoteka je prevelika (najviše ${config.maxTotalBytes / 1048576} MB).` });
        return;
      }
      const subject = String(req.body?.subject ?? '').trim();
      if (!subject || subject.length > 120) {
        res.status(400).json({ error: 'Upiši predmet ili kurs (do 120 znakova).' });
        return;
      }
      let target;
      try {
        target = resolveTarget({ scaleId: String(req.body?.scaleId ?? ''), value: String(req.body?.value ?? ''), tier: req.body?.tier } as GradeTarget);
      } catch (e) {
        res.status(400).json({ error: (e as Error).message });
        return;
      }
      if (!config.hasApiKey) {
        res.status(503).json({ error: 'Server nema podešen AI ključ (ANTHROPIC_API_KEY).' });
        return;
      }

      const accepted: { name: string; data: Buffer }[] = [];
      const rejected: { name: string; reason: string }[] = [];
      for (const f of files) {
        const name = fixFilename(f.originalname);
        const type = detectFileType(name, f.buffer);
        if (type.kind === null) rejected.push({ name, reason: type.reason });
        else accepted.push({ name, data: f.buffer });
      }
      if (accepted.length === 0) {
        res.status(415).json({ error: 'Nijedna datoteka nije podržana.', rejected });
        return;
      }

      const { id, signal } = jobs.create();
      for (const r of rejected) jobs.update(id, { fileWarning: `${r.name}: ${r.reason} Datoteka nije uključena u vodič.` });
      res.status(202).json({ jobId: id, rejected });

      runAnalysis({ files: accepted, subject, target }, call, (u) => jobs.update(id, u), signal)
        .then((result) => jobs.finish(id, result))
        .catch((e) => {
          const userMessage = e instanceof AnalysisError ? e.userMessage : 'Neočekivana greška pri analizi.';
          // Log only the job id and error class, never document content.
          console.error(`[job ${id}] failed: ${e instanceof AnalysisError ? e.message.slice(0, 200) : (e as Error)?.name}`);
          jobs.fail(id, userMessage);
        });
    });
  });

  app.get('/jobs/:id', requireToken, (req, res) => {
    const job = jobs.get(String(req.params.id));
    if (!job) {
      res.status(404).json({ error: 'Analiza nije pronađena (možda je istekla). Pokreni je ponovo.' });
      return;
    }
    res.json(job.status);
  });

  app.get('/jobs/:id/result', requireToken, (req, res) => {
    const job = jobs.get(String(req.params.id));
    if (!job) {
      res.status(404).json({ error: 'Rezultat nije pronađen (možda je istekao).' });
      return;
    }
    if (!job.result) {
      res.status(409).json({ error: 'Analiza još nije završena.' });
      return;
    }
    res.json(job.result);
  });

  app.delete('/jobs/:id', requireToken, (req, res) => {
    jobs.delete(String(req.params.id));
    res.status(204).end();
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', (err as Error)?.name);
    res.status(500).json({ error: 'Greška na serveru.' });
  });

  return { app, jobs };
}
