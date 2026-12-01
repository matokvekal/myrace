import type { AnimationPreset, Creative, CreativeKind } from "./types";

/**
 * Content safety for creatives. Advertising data will one day come from an admin screen, so nothing is trusted:
 * media only from https or this site, links only https or this site, text is text (React escapes it; it is
 * never set as HTML), and unknown kinds / presets are dropped.
 */
const KINDS: CreativeKind[] = ["text", "logo", "image", "video", "animation"];
const PRESETS: AnimationPreset[] = ["fade", "pulse", "slide", "zoom"];
const MAX_TEXT = 200;
const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i;

/** A same-site path ("/x.png", never "//host") or an https URL. */
function sameSiteOrHttps(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeMediaUrl(src: string | undefined | null, kind: CreativeKind): boolean {
  const s = String(src ?? "").trim();
  if (!s || /[\s<>"']/.test(s)) return false;
  if (s.toLowerCase().startsWith("data:")) return kind !== "video" && SAFE_DATA_IMAGE.test(s);
  return sameSiteOrHttps(s);
}

export function isSafeLink(href: string | undefined | null): boolean {
  const s = String(href ?? "").trim();
  if (!s || /[\s<>"']/.test(s)) return false;
  return sameSiteOrHttps(s);
}

/** Plain, short, single-line text. */
export const cleanText = (t: string | undefined | null) =>
  String(t ?? "")
    // eslint-disable-next-line no-control-regex -- strip control characters from admin-supplied text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_TEXT);

/** A safe copy of the creative, or null when it can't be shown safely. */
export function validateCreative<C extends Creative>(c: C): C | null {
  if (!c || !KINDS.includes(c.kind) || !c.id) return null;
  const text = c.text != null ? cleanText(c.text) : undefined;
  const needsMedia = c.kind === "logo" || c.kind === "image" || c.kind === "video";
  if (needsMedia && !isSafeMediaUrl(c.src, c.kind)) return null;
  if (c.kind === "text" && !text) return null;
  if (c.kind === "animation" && !text && !isSafeMediaUrl(c.src, "image")) return null;
  const out: C = { ...c, text };
  if (c.src != null && !isSafeMediaUrl(c.src, c.kind === "animation" ? "image" : c.kind)) delete out.src;
  if (c.href != null && !isSafeLink(c.href)) delete out.href;
  if (c.animation && !PRESETS.includes(c.animation)) delete out.animation;
  if (c.durationMs != null && !(c.durationMs > 0)) delete out.durationMs;
  return out;
}
