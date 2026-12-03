# Vodič za učenje — study-guide app

A mobile app (iOS + Android) that turns a student's own course materials into a focused study guide for the grade they're aiming for, and exports it as a PDF.

- **app/** — Expo (SDK 58) + React Native + TypeScript, Expo Router. UI in Bosnian/Croatian/Serbian (Latin script).
- **server/** — Node.js + Express + TypeScript. Extracts text and images from uploads and calls Claude (Anthropic API) to build the guide. The API key lives only here.
- **shared/** — TypeScript used by both: the grading model (`grading.ts`) and the guide data model (`guide.ts`).

## How it works

1. **Upload.** The student picks PDF, DOCX, PPTX, JPG or PNG files (files, photo library or camera), enters the subject and picks a target grade. The app checks type, size and count, and lists any rejected file with its reason.
2. **Grade → depth.** `shared/grading.ts` maps grades from several systems (1–5 school, 6–10 university, A–F, German 1–6 where 1 is best, UK classes, percentage, pass/fail, or a custom grade with an explicit depth) onto five mastery tiers. Each tier sets the depth and breadth of the guide.
3. **Extraction (server, in memory).**
   - **PDF:** `pdfjs-dist` reads the text and embedded raster images page by page. The PDF is split with `pdf-lib` into chunks of up to 40 pages and 14 MB. Each chunk is sent to Claude as a document, so Claude also reads scanned pages, formulas and diagrams visually. This is the OCR step.
   - **DOCX:** the OOXML is parsed directly. You get headings, paragraphs (numbered so they can be cited), tables, equation text (OMML) and inline images.
   - **PPTX:** slides are read in presentation order, with titles, text, speaker notes and images.
   - **JPG/PNG:** the photo is sent to Claude, which reads it (handwriting included).
   - **Images:** every image is re-encoded with `sharp`, which also strips EXIF/GPS data. Tiny images are dropped as decorative, and so are images repeated on 3 or more pages (logos, backgrounds). Exact duplicates are removed.
4. **Analysis (two passes with Claude Opus 5.5, structured JSON output).**
   - *Notes pass*, one request per chunk, 3 at a time. It records topics, definitions, formulas, facts, examples and processes, each with its page, slide or paragraph. Unclear readings are flagged. Each image is classified as useful or decorative and gets a caption.
   - *Synthesis pass:* merges the notes into a guide for the target tier. The guide has a "learn this first" list, sections, items with source references, chosen images, a self-check and a coverage note. The model is told to use only the notes and never invent facts.
   - *Post-processing* (`server/src/ai/postprocess.ts`): drops references to unknown files or images and pins page/slide numbers to real ranges. An item with no usable source is flagged "provjeri u izvoru" (check in the source) and never shown as verified. Every image is used at most once. Extraction warnings are merged in.
5. **Review.** The app shows the guide. Sections can be opened and closed and marked "naučeno" (learned), with a progress bar. Definitions, formulas and examples are visually distinct, and each item shows its source. There is a self-check list and a "napomene" (notes) panel listing files or pages that couldn't be read reliably. Sections can be edited: title, intro, items, removing images, adding your own items (labelled as your notes) and a personal note.
6. **PDF.** `expo-print` renders an A4 PDF, which is shared with `expo-sharing`. It contains the title, subject, target grade, date, disclaimer, priorities, a table of contents (4+ sections), visually distinct definitions and formulas, inline images with captions and sources, source references, a self-check, a review checklist and the source list. Images can be left out for very image-heavy guides.

## Setup

Requirements: Node.js 20+ (developed with Node 26), npm, an Anthropic API key, and Expo Go or a development build on a phone or simulator.

### 1. Server

```bash
cd server
npm install
cp .env.example .env        # then set ANTHROPIC_API_KEY=...
npm run dev                 # or: npm start
# → Study guide server listening on http://0.0.0.0:8787
curl http://localhost:8787/health
```

Environment variables (`server/.env`):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | **yes** | – | Anthropic API key. Server only; never put it in the app. |
| `ANTHROPIC_MODEL` | no | `claude-opus-5-5` | Model for both analysis passes. |
| `PORT` / `HOST` | no | `8787` / `0.0.0.0` | Listen address. |
| `MAX_FILE_MB` / `MAX_TOTAL_MB` / `MAX_FILES` | no | `25` / `60` / `10` | Upload limits (also mirrored in `app/src/lib/config.ts`). |
| `APP_ACCESS_TOKEN` | no | – | If set, every `/jobs` request must send `x-app-token`. Note: the app embeds this value, so it is **not a secret**. It only keeps casual traffic out. |
| `JOB_TTL_MINUTES` | no | `15` | How long an unfinished or uncollected job stays in memory. |
| `RATE_LIMIT_PER_15MIN` | no | `20` | New analyses per IP per 15 minutes. |

Requests use the beta `server-side-fallback-2026-07-01` with `fallbacks: "default"`. If Claude Opus 5.5 declines a request, the API retries it on Anthropic's recommended fallback model. To turn this off, remove `betas` and `fallbacks` in `server/src/ai/claude.ts`.

### 2. App

```bash
cd app
npm install
cp .env.example .env        # set EXPO_PUBLIC_API_URL
npx expo start              # press i / a, or scan the QR code with Expo Go
```

`EXPO_PUBLIC_API_URL` must be reachable from the phone:
- iOS simulator: `http://localhost:8787`
- Android emulator: `http://10.0.2.2:8787`
- Physical phone on the same Wi-Fi: `http://<your-computer-LAN-IP>:8787`

All the native modules used (document picker, image picker, file system, print, sharing) ship with Expo Go, so no custom native build is needed for development. For store builds, use EAS (`npx eas-cli@latest build`). **Production builds need an HTTPS server URL**: iOS App Transport Security and Android block plain HTTP by default in release builds.

### 3. Tests and checks

```bash
cd server && npm test        # vitest: 40 tests (extractors on generated PDF/DOCX/PPTX/images, grading, schema, post-processing, work units, API lifecycle with a fake model)
cd server && npm run typecheck
cd app && npm test           # jest-expo: 24 tests (file validation, guide editing/progress, PDF HTML, source formatting, shared grading)
cd app && npm run typecheck && npm run lint
```

The server tests don't call the real API; they inject a fake model caller. GitHub Actions (`.github/workflows/ci.yml`) runs all of these on every push and pull request.

## API (server)

| Method | Path | Description |
|---|---|---|
| GET | `/health` | `{ ok, aiConfigured, maxFileMb, maxTotalMb, maxFiles }` |
| POST | `/jobs` | multipart: `files[]`, `subject`, `scaleId`, `value`, optional `tier`. Returns `202 { jobId, rejected[] }`. 400/413/415/503 come with a readable `error`. |
| GET | `/jobs/:id` | `{ stage, progress, message, fileWarnings[], error? }` |
| GET | `/jobs/:id/result` | `{ guide, sources, imageData }` once done (409 before) |
| DELETE | `/jobs/:id` | Cancels the job and deletes all its data |

## Privacy: what is actually implemented

- **Server:** uploads are kept in memory only (`multer.memoryStorage`) and never written to disk. Raw upload buffers are released after extraction. Extracted data and results stay in an in-memory job. The job is deleted when the app calls `DELETE` (right after saving the guide, or when the student cancels or leaves), when it expires (`JOB_TTL_MINUTES`), or when the server restarts. Logs contain only job ids and error classes, never document content.
- **Third party:** extracted content is sent to the Anthropic API. Anthropic keeps it according to its API data policy, which this app does not control. The app's privacy screen says so.
- **Device:** only the finished guide (JSON) and the images it uses are stored, in the app's private document directory. Original files are not kept, and the pickers' temporary cache copies are deleted after upload. The OS sandbox is the only protection; there is no extra encryption. Students can delete one guide, clear temporary files, or delete all app data.
- **No** accounts, analytics or ads. Transport is HTTPS only if you deploy the server behind HTTPS.

## Limitations

- **No authentication.** Anyone who can reach the server can use it (and spend your API credit). Before a public release, put it behind HTTPS and add real user auth or a gateway. `APP_ACCESS_TOKEN` and the IP rate limit only discourage casual abuse.
- **Jobs live in one process's memory.** A restart loses running jobs, and you can't run several instances without a shared store.
- **Image extraction is limited:**
  - Only embedded raster images are extracted from PDFs. Vector drawings and figures that are part of a scanned page can't be cut out (Claude still reads them while analysing the page).
  - EMF/WMF/SVG images in DOCX/PPTX are skipped, with a warning.
  - At most 60 images per file are analysed (the largest ones), with a warning.
- **Formats:** `.doc`, `.ppt` and HEIC are rejected with a message. The iOS photo picker asks for JPEG ("compatible" mode).
- **Formulas** are kept as readable Unicode text, not typeset LaTeX.
- **Very large material** (well over a few hundred pages) may hit the output limit of the synthesis step. The app then asks the student to split it into several guides.
- **Analysis takes time.** It can take several minutes, and the student has to keep the progress screen open: leaving cancels the job.
- **Not tested end to end here:** the analysis code was tested against a fake model, not against the real Anthropic API, because no API key was available in the development environment. The app bundles for iOS and Android (`expo export`) and passes typecheck, lint, `expo-doctor` and unit tests. The UI flows still need a manual check on real devices.
