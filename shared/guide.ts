/**
 * Study-guide data model exchanged between the server and the app.
 * The server validates the model's output against an equivalent zod schema
 * (server/src/ai/schemas.ts) before it is ever sent to the app.
 */
import type { MasteryTier } from './grading';

export type SourceFileKind = 'pdf' | 'docx' | 'pptx' | 'image';

export interface SourceFile {
  /** Short stable id, e.g. "f1". */
  id: string;
  name: string;
  kind: SourceFileKind;
  /** Number of pages/slides when known. */
  pageCount: number | null;
}

export type LocationKind = 'page' | 'slide' | 'paragraph' | 'image' | 'unknown';

export interface SourceRef {
  fileId: string;
  kind: LocationKind;
  /** 1-based page/slide/paragraph number, null when not known. */
  number: number | null;
}

export type ItemKind = 'concept' | 'definition' | 'formula' | 'fact' | 'example' | 'process';
export type Importance = 'core' | 'important' | 'extra';

export interface GuideItem {
  id: string;
  kind: ItemKind;
  /** Term being defined / name of the formula / short title. May be empty. */
  term: string;
  /** Main explanation in concise study form. */
  content: string;
  /** Formula written in readable plain text / Unicode, exactly as in the source. Empty when not a formula. */
  formula: string;
  importance: Importance;
  sourceRefs: SourceRef[];
  /** True when extraction was unclear and the student should verify against the source. */
  uncertain: boolean;
  uncertaintyNote: string;
}

export interface GuideSection {
  id: string;
  title: string;
  overview: string;
  items: GuideItem[];
  imageIds: string[];
  relatedSectionIds: string[];
  sourceRefs: SourceRef[];
}

export interface GuideImage {
  id: string;
  caption: string;
  explanation: string;
  sourceRef: SourceRef;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}

export interface PriorityItem {
  text: string;
  sectionId: string | null;
}

export interface SelfCheckItem {
  question: string;
  hint: string;
  sectionId: string | null;
}

export interface StudyGuideContent {
  title: string;
  /** BCP-47 code of the source material language, e.g. "hr", "en", "de". */
  language: string;
  summary: string;
  coverageNote: string;
  priorities: PriorityItem[];
  sections: GuideSection[];
  images: GuideImage[];
  selfCheck: SelfCheckItem[];
  warnings: string[];
}

/** What the server returns when a job finishes. Image bytes are separate so they can be stored as files. */
export interface AnalysisResult {
  guide: StudyGuideContent;
  sources: SourceFile[];
  imageData: Record<string, string>; // image id -> base64
}

export interface AnalysisTargetPayload {
  subject: string;
  scaleId: string;
  value: string;
  tier?: MasteryTier;
}

export type JobStage = 'queued' | 'extracting' | 'analyzing' | 'synthesizing' | 'done' | 'error';

export interface JobStatus {
  id: string;
  stage: JobStage;
  /** 0..1 */
  progress: number;
  message: string;
  error?: string;
  /** Non-fatal problems with individual files (unreadable, too many images…). */
  fileWarnings: string[];
}
