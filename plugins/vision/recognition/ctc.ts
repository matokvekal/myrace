/**
 * Greedy CTC decode over the FULL character set. Class 0 = blank, class i = dict[i-1], one extra = space.
 * By default the output is NOT restricted to digits: masking can turn banner lettering into numbers.
 * `digitsOnly` is the experimental numeric-only option, measured against that risk.
 */
export function ctcDecode(probs: Float32Array, steps: number, classes: number, dict: string[], digitsOnly = false): { text: string; confidence: number } {
  const allowed = digitsOnly ? dict.flatMap((c, i) => (/^[0-9]$/.test(c) ? [i + 1] : [])) : null;
  let text = "", sum = 0, n = 0, previous = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, bestP = probs[t * classes]!;
    for (let k = 0; k < (allowed ? allowed.length : classes - 1); k++) {
      const c = allowed ? allowed[k]! : k + 1;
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
