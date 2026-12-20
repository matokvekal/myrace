/**
 * TV Connect: temporary pairing sessions, IN MEMORY (production runs exactly one API process:
 * server/deploy/ecosystem.config.cjs, instances: 1). A restart drops every session; the TV then
 * reads EXPIRED and shows Refresh. Nothing here touches the database.
 *
 * A session lives `sessionTtlMs` (never extended). Its six-digit code rotates every `codeTtlMs`;
 * the QR token stays for the session. Pairing is single-use: `claim` checks and marks in one
 * synchronous step. A paired session is kept until its original deadline, so a TV that lost its
 * connection still gets the race link when it comes back.
 */
import { randomBytes, randomInt } from "node:crypto";

export const CODE_TTL_MS = 60_000;
export const SESSION_TTL_MS = 120_000;
export const HEARTBEAT_MS = 30_000;

export type TvStatus = "WAITING" | "PAIRED" | "EXPIRED";

/** The TV's open SSE connection. */
export interface TvSink {
  send(event: "pairing-code" | "paired" | "expired", data: unknown): void;
  ping(): void;
  close(): void;
}

export interface TvSession {
  readonly token: string;
  readonly qrToken: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly ip: string;
  status: TvStatus;
  code: string;
  codeExpiresAt: number;
  url: string | null;
}

interface Entry extends TvSession {
  sink: TvSink | null;
  rotate?: NodeJS.Timeout;
  expire?: NodeJS.Timeout;
  heartbeat?: NodeJS.Timeout;
}

export interface TvStoreOptions {
  maxSessions: number;
  maxPerIp: number;
  codeTtlMs?: number;
  sessionTtlMs?: number;
  heartbeatMs?: number;
}

const secret = () => randomBytes(24).toString("base64url");

export class TvStore {
  private readonly byToken = new Map<string, Entry>();
  private readonly byCode = new Map<string, Entry>();
  private readonly byQr = new Map<string, Entry>();
  private readonly perIp = new Map<string, number>();
  private readonly codeTtl: number;
  private readonly sessionTtl: number;
  private readonly heartbeatMs: number;

  constructor(private readonly opts: TvStoreOptions) {
    this.codeTtl = opts.codeTtlMs ?? CODE_TTL_MS;
    this.sessionTtl = opts.sessionTtlMs ?? SESSION_TTL_MS;
    this.heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  }

  get size() {
    return this.byToken.size;
  }

  get listeners() {
    let n = 0;
    for (const e of this.byToken.values()) if (e.sink) n++;
    return n;
  }

  create(ip: string): TvSession | "capacity" | "per_ip" {
    if (this.byToken.size >= this.opts.maxSessions) return "capacity";
    if ((this.perIp.get(ip) ?? 0) >= this.opts.maxPerIp) return "per_ip";
    const now = Date.now();
    const e: Entry = { token: secret(), qrToken: secret(), createdAt: now, expiresAt: now + this.sessionTtl, ip, status: "WAITING", code: "", codeExpiresAt: 0, url: null, sink: null };
    this.newCode(e);
    this.byToken.set(e.token, e);
    this.byQr.set(e.qrToken, e);
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);
    e.expire = setTimeout(() => this.drop(e), this.sessionTtl).unref();
    return e;
  }

  /** The live session, or undefined when unknown or past its deadline. */
  get(token: string): TvSession | undefined {
    return this.live(this.byToken.get(token));
  }

  /** What the TV needs to know now (SSE and polling answer the same facts). */
  view(s: TvSession) {
    const now = Date.now();
    return {
      status: s.status,
      expiresInMs: Math.max(0, s.expiresAt - now),
      ...(s.status === "PAIRED" ? { url: s.url } : { code: s.code, codeExpiresInMs: Math.max(0, s.codeExpiresAt - now) }),
    };
  }

  /** One connection per session: a new one replaces the old. Returns the detach function. */
  attach(token: string, sink: TvSink): (() => void) | null {
    const e = this.live(this.byToken.get(token));
    if (!e) return null;
    this.detach(e, true);
    e.sink = sink;
    if (e.status === "PAIRED") {
      this.send(e, "paired");
      this.detach(e, true);
      return () => {};
    }
    this.send(e, "pairing-code");
    e.heartbeat = setInterval(() => sink.ping(), this.heartbeatMs).unref();
    return () => {
      if (e.sink === sink) this.detach(e, false);
    };
  }

  /** Associates a WAITING session with a race, once. */
  claim(by: { code: string } | { qr: string }, url: string): "ok" | "invalid" | "used" {
    const e = this.live("code" in by ? this.byCode.get(by.code) : this.byQr.get(by.qr));
    if (!e) return "invalid";
    if (e.status !== "WAITING") return "used";
    e.status = "PAIRED";
    e.url = url;
    clearTimeout(e.rotate);
    this.send(e, "paired");
    this.detach(e, true);
    return "ok";
  }

  clear() {
    for (const e of [...this.byToken.values()]) this.drop(e);
  }

  private live(e: Entry | undefined): Entry | undefined {
    if (!e) return undefined;
    if (Date.now() < e.expiresAt) return e;
    this.drop(e);
    return undefined;
  }

  private newCode(e: Entry) {
    let code: string;
    do code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    while (this.byCode.has(code));
    if (e.code) this.byCode.delete(e.code);
    e.code = code;
    e.codeExpiresAt = Math.min(Date.now() + this.codeTtl, e.expiresAt);
    this.byCode.set(code, e);
    clearTimeout(e.rotate);
    if (e.codeExpiresAt < e.expiresAt) {
      e.rotate = setTimeout(() => {
        this.newCode(e);
        this.send(e, "pairing-code");
      }, this.codeTtl).unref();
    }
  }

  private send(e: Entry, event: "pairing-code" | "paired") {
    e.sink?.send(event, this.view(e));
  }

  private detach(e: Entry, close: boolean) {
    clearInterval(e.heartbeat);
    const sink = e.sink;
    e.sink = null;
    if (close) sink?.close();
  }

  private drop(e: Entry) {
    if (!this.byToken.delete(e.token)) return;
    clearTimeout(e.expire);
    clearTimeout(e.rotate);
    this.byCode.delete(e.code);
    this.byQr.delete(e.qrToken);
    const n = (this.perIp.get(e.ip) ?? 1) - 1;
    if (n > 0) this.perIp.set(e.ip, n);
    else this.perIp.delete(e.ip);
    const unpaired = e.status === "WAITING";
    e.status = "EXPIRED";
    if (unpaired) e.sink?.send("expired", { status: "EXPIRED" });
    this.detach(e, true);
  }
}
