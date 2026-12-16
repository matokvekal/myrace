/** Engines are interchangeable: the worker only knows this interface. No race logic belongs here. */
export interface Box { x: number; y: number; w: number; h: number }

export interface OcrRead {
  /** Exactly what the engine read; only all-digit strings of 1-4 characters are kept as bib candidates. */
  text: string;
  confidence: number;
  /** Position inside the scanning zone, 0..1 in both axes. */
  box: Box;
  /** The same crop decoded with only digits allowed (numeric-only recognition). */
  digits?: string;
  digitsConfidence?: number;
}

export interface FrameResult {
  reads: OcrRead[];
  detMs: number;
  recMs: number;
  boxes: number;
  /** The boxes that were read. */
  found: Box[];
}

export interface RecognitionEngine {
  readonly backend: string;
  /** Detector then recognizer on everything found. */
  recognize(zone: ImageBitmap): Promise<FrameResult>;
  /** Detector only: where text is, without reading it. */
  detect(zone: ImageBitmap): Promise<{ found: Box[]; ms: number }>;
  /** Recognizer only: one read per box, in order; the text may be empty. */
  read(zone: ImageBitmap, boxes: Box[]): Promise<{ reads: OcrRead[]; ms: number }>;
  dispose(): Promise<void>;
}

/** Leading-zero and non-digit strings are not bibs (same rule as the keypad's bibKey). */
export const isBibText = (text: string): boolean => /^[1-9]\d{0,3}$/.test(text);
