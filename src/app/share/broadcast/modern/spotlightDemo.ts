/**
 * DEVELOPMENT ONLY (`?spotlight=demo` in `npm run dev`): placeholder photo, biography and achievements to preview the
 * with-photo design. Plainly labelled SAMPLE, never real claims; loaded only behind `import.meta.env.DEV`.
 */
import type { SpotlightSource } from "./spotlightModel";

const silhouette =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520"><rect width="400" height="520" fill="#262b2f"/><circle cx="200" cy="190" r="86" fill="#57616a"/><path d="M52 520c0-108 66-188 148-188s148 80 148 188z" fill="#57616a"/><text x="200" y="60" fill="#bec8d2" font-family="sans-serif" font-size="30" text-anchor="middle">SAMPLE PHOTO</text></svg>',
  );

let turn = 0;
const seen = new Map<string, boolean>();

export const demoSpotlightSource: SpotlightSource = (rider) => {
  const key = rider.uuid ?? "";
  if (!seen.has(key)) seen.set(key, turn++ % 2 === 0);
  if (!seen.get(key)) return null; // every second rider shows the real, no-photo layout
  return {
    sample: true,
    photoUrl: silhouette,
    biography: "Sample biography text. A real one would come from a future rider profile.",
    achievements: [{ title: "Sample achievement line", year: "0000" }, { title: "Second sample achievement line", year: "0000" }],
  };
};
