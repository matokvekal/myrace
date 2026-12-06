/**
 * How a simulated arrival reaches the race engine: exactly as a judge's does, through the LIVE
 * screen (tap the rider's card, or type the bib on the keypad). The simulator never writes laps.
 */
export function liveWave(hash: string): number | null {
  const m = /\/heat\/(\d+)/.exec(hash);
  return m ? Number(m[1]) : null;
}

/** False when the screen cannot take this rider now (filtered out, not shown). */
export function recordOnLiveScreen(bib: number, doc: Document = document): boolean {
  const mode = doc.querySelector("[data-entry-mode]")?.getAttribute("data-entry-mode");
  if (mode === "keypad") {
    const press = (key: string) => doc.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    for (const digit of String(bib)) press(digit);
    press("Enter");
    return true;
  }
  const card = doc.querySelector<HTMLElement>(`[data-testid="racing-rider-${bib}"]`);
  if (!card) return false;
  card.click();
  return true;
}
