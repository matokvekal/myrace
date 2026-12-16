/** Engines are interchangeable: the worker only knows this interface. No race logic belongs here. */
export interface Box { x: number; y: number; w: number; h: number }

export interface OcrRead {
  /** Exactly what the engine read; only all-digit strings of 1-4 characters are kept as bib candidates. */
  text: string;
  confidence: number;
  /** Position inside the scanning zone, 0..1 in both axes. */
  box: Box;
}

export interface FrameResult {
  reads: OcrRead[];
  detMs: number;
  recMs: number;
  boxes: number;
}

export interface RecognitionEngine {
  readonly backend: string;
  recognize(zone: ImageBitmap): Promise<FrameResult>;
  dispose(): Promise<void>;
}

/** Leading-zero and non-digit strings are not bibs (same rule as the keypad's bibKey). */
export const isBibText = (text: string): boolean => /^[1-9]\d{0,3}$/.test(text);
