/**
 * Commissaire broadcast branding — bumpers and stings. These belong to Commissaire, never to an advertiser:
 *   BROADCAST → pre-ad bumper → ADVERTISEMENT → post-ad bumper → BROADCAST
 * plus an optional scene-transition sting and (future) opening / closing animations.
 * A bumper is DATA (`BumperSpec`); how it looks is a renderer chosen by `kind` (CSS and video ship; anything
 * else — e.g. Lottie — registers through `registerBumperRenderer` without touching the broadcast).
 */
export type BumperRole = "preAd" | "postAd" | "sting" | "opening" | "closing";

export interface BumperSpec {
  id: string;
  role: BumperRole;
  /** "css" = logo + text with a CSS animation; "video" = a short clip; any other id = a registered renderer. */
  kind: string;
  /** Typically 1–2 s. */
  durationMs: number;
  /** Optional branded line, e.g. "COMMISSAIRE TV", "WE'LL BE RIGHT BACK", "BACK TO THE RACE". */
  text?: string;
  /** Replaceable assets (same-site path or https). Defaults to the Commissaire cube logo. */
  logoSrc?: string;
  videoSrc?: string;
  /** Turn one bumper off without removing it. */
  enabled?: boolean;
}

export interface BumperRenderProps {
  spec: BumperSpec;
  /** The renderer could not play (e.g. video failed): the sequence moves on at once. */
  onError: () => void;
}
