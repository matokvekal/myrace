/** The dedicated numeric model: grayscale, small, digits only (training/train_digits.py). */
export interface RecModel { name: string; gray?: { height: number; width: number } }

/** Model pairs under test. Thresholds are each model's own inference.yml values. */
export const MODEL_SETS = {
  "v6-tiny": {
    label: "PP-OCRv6 tiny (6 MB)",
    det: { name: "PP-OCRv6_tiny_det", db: { thresh: 0.2, boxThresh: 0.4, unclipRatio: 1.4 } },
    rec: { name: "PP-OCRv6_tiny_rec" },
  },
  "v5-mobile-en": {
    label: "PP-OCRv5 mobile, English (13 MB)",
    det: { name: "PP-OCRv5_mobile_det", db: { thresh: 0.3, boxThresh: 0.6, unclipRatio: 1.5 } },
    rec: { name: "en_PP-OCRv5_mobile_rec" },
  },
  "digits-crnn": {
    label: "Dedicated numeric (digits only), v6 detector",
    det: { name: "PP-OCRv6_tiny_det", db: { thresh: 0.2, boxThresh: 0.4, unclipRatio: 1.4 } },
    rec: { name: "digits-crnn", gray: { height: 32, width: 128 } },
  },
} as const;

export type ModelSetId = keyof typeof MODEL_SETS;
