/**
 * Greedy CTC decode over the FULL character set. Class 0 = blank, class i = dict[i-1], one extra = space.
 * The output is NOT restricted to digits on purpose: masking would turn banner lettering into numbers.
 */
export function ctcDecode(probs: Float32Array, steps: number, classes: number, dict: string[]): { text: string; confidence: number } {
  let text = "", sum = 0, n = 0, previous = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, bestP = probs[t * classes]!;
    for (let c = 1; c < classes; c++) {
      const p = probs[t * classes + c]!;
      if (p > bestP) { bestP = p; best = c; }
    }
    if (best !== 0 && best !== previous) {
      text += dict[best - 1] ?? " ";
      sum += bestP;
      n++;
    }
    previous = best;
  }
  return { text: text.trim(), confidence: n ? sum / n : 0 };
}
