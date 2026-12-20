/**
 * TV Connect, safe to import anywhere (no live client, no account): pairing is a public call that
 * can only show a published race. The server decides everything (server/src/tv/).
 */
import { useEffect, useState } from "react";

const configured = !!import.meta.env.VITE_SERVER_URL;
const API = `${String(import.meta.env.VITE_SERVER_URL ?? "").replace(/\/$/, "")}/api/v1/tv`;

let enabled: Promise<boolean> | null = null;

const load = () =>
  (enabled ??= fetch(`${API}/config`)
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.enabled === true)
    .catch(() => {
      enabled = null; // offline now: ask again next time
      return false;
    }));

/** Feature flag on the server. False while unknown, offline, or without a server. */
export function useTvEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!configured) return;
    let off = false;
    void load().then((v) => !off && setOn(v));
    return () => {
      off = true;
    };
  }, []);
  return on;
}

/** Sends exactly a race id and the TV's code or QR token. Throws the server's plain message. */
export async function pairTv(raceId: string, by: { code: string } | { qr: string }): Promise<void> {
  const r = await fetch(`${API}/pair`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ raceId, ...by }) });
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.error?.message ?? "Could not connect the TV. Try again.");
  }
}

/** The pairing token inside a TV's QR code (…/tv/pair?t=…), or null for any other code. */
export function tvTokenFromQr(text: string): string | null {
  try {
    const u = new URL(text);
    return u.pathname.replace(/\/$/, "").endsWith("/tv/pair") ? u.searchParams.get("t") : null;
  } catch {
    return null;
  }
}

/**
 * The public race last opened in this browser: what the phone's own camera app connects a TV to
 * when nobody is signed in (/tv/pair). Kept 12 hours.
 */
const CONTEXT_KEY = "commissaire.tv.raceContext";
const CONTEXT_MS = 12 * 60 * 60 * 1000;

export interface TvRaceContext {
  raceUuid: string;
  name: string;
}

export function rememberTvRace(race: TvRaceContext, now = Date.now()) {
  try {
    localStorage.setItem(CONTEXT_KEY, JSON.stringify({ ...race, at: now }));
  } catch {
    /* no storage: the camera-app path just goes home */
  }
}

export function tvRaceContext(now = Date.now()): TvRaceContext | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONTEXT_KEY) ?? "null");
    return c?.raceUuid && now - c.at < CONTEXT_MS ? { raceUuid: c.raceUuid, name: String(c.name ?? "") } : null;
  } catch {
    return null;
  }
}
