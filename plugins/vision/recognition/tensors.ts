/**
 * RGBA pixels -> NCHW float tensor in BGR channel order (the PaddleOCR export convention:
 * mean/std are applied by channel position to the BGR image).
 */
export function toTensorData(rgba: Uint8ClampedArray, width: number, height: number, mean: number[], std: number[], outWidth = width): Float32Array {
  const out = new Float32Array(3 * height * outWidth); // columns past `width` stay 0 (rec padding)
  const plane = height * outWidth;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const o = y * outWidth + x;
      out[o] = (rgba[i + 2]! / 255 - mean[0]!) / std[0]!;
      out[plane + o] = (rgba[i + 1]! / 255 - mean[1]!) / std[1]!;
      out[2 * plane + o] = (rgba[i]! / 255 - mean[2]!) / std[2]!;
    }
  }
  return out;
}

/**
 * Detector input: long side scaled to maxSide (upscaling at most 2x), both sides multiples of 32.
 * Upscaling matters: in the 720p clip, ~14 px digits were detected only in scattered frames without it.
 */
export function detectorSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(2, maxSide / Math.max(width, height));
  const snap = (v: number) => Math.max(32, Math.round((v * scale) / 32) * 32);
  return { width: snap(width), height: snap(height) };
}

/** RGBA -> one luminance channel in -1..1, padded with 0: the input of the dedicated numeric model. */
export function toGrayTensor(rgba: Uint8ClampedArray, width: number, height: number, outWidth: number): Float32Array {
  const out = new Float32Array(height * outWidth);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      out[y * outWidth + x] = (rgba[i]! * 0.299 + rgba[i + 1]! * 0.587 + rgba[i + 2]! * 0.114) / 127.5 - 1;
    }
  }
  return out;
}
