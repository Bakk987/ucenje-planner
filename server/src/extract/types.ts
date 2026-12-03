import type { LocationKind, SourceFileKind } from '../../../shared/guide';

/** A chunk of text tied to a location in the source (a page, slide or paragraph). */
export interface TextUnit {
  kind: LocationKind;
  number: number;
  text: string;
  /** For DOCX: the nearest preceding heading, to keep context. */
  heading?: string;
}

/** An image found in a source document that may be useful for learning. */
export interface CandidateImage {
  /** Globally unique id within the job, e.g. "f1-i3". */
  id: string;
  fileId: string;
  location: { kind: LocationKind; number: number | null };
  mime: 'image/jpeg' | 'image/png';
  data: Buffer;
  width: number;
  height: number;
  /** Text around the image (slide text, page text excerpt, preceding paragraph) for caption context. */
  context: string;
}

export interface PdfChunk {
  /** 1-based first page of this chunk within the original PDF. */
  firstPage: number;
  lastPage: number;
  data: Buffer;
}

export interface ExtractedFile {
  id: string;
  name: string;
  kind: SourceFileKind;
  pageCount: number | null;
  units: TextUnit[];
  images: CandidateImage[];
  /** For PDFs: page ranges sent to the model as documents so scanned pages, formulas and diagrams are read visually. */
  pdfChunks: PdfChunk[];
  /** For photo uploads: the (normalized) photo itself is the primary content. */
  primaryImage: CandidateImage | null;
  /** Non-fatal problems detected during extraction. */
  warnings: string[];
}
