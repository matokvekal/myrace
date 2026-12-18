/** Resizes an image in the browser before upload. Drawing it again also removes camera metadata (location). */
export async function prepareImage(file: File, maxWidth: number, maxHeight: number, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  let scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  for (let attempt = 0; attempt < 5; attempt++, scale *= 0.8) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // WebP keeps transparency (logos); where it is not supported the browser gives PNG.
    let blob = await toBlob(canvas, "image/webp", 0.85);
    if (blob.size > maxBytes) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await toBlob(canvas, "image/jpeg", 0.82);
    }
    if (blob.size <= maxBytes) return blob;
  }
  throw new Error("The image is too large");
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("Could not read the image"))), type, quality));
