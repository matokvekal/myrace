/**
 * TV Connect pairing against real races: no account, published races only, the server builds the
 * link, single use, and code guessing is limited per address.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tvStore } from "../../src/tv/routes";
import { raceUuidFromShareToken } from "../../src/public/shareToken";
import { api, auth, newUser, publishRace, startServer, stopServer, type TestUser } from "./helpers";

let owner: TestUser;
let one = "", two = "";

beforeAll(async () => {
  await startServer();
  owner = await newUser("TvOwner");
  one = (await publishRace(owner, 1, 1, 1)).raceUuid;
  two = (await publishRace(owner, 1, 1, 1)).raceUuid;
});
afterAll(async () => {
  tvStore.clear();
  await stopServer();
});

const tv = async () => (await api().post("/api/v1/tv/sessions")).body as { token: string; code: string };
const pair = (body: Record<string, unknown>) => api().post("/api/v1/tv/pair").send(body);
const link = async (token: string) => (await api().get(`/api/v1/tv/sessions/${token}/status`)).body as { status: string; url?: string };
const publish = (race: string) => api().put(`/api/v1/races/${race}/publication`).set(auth(owner.token)).send({ published: true });
const raceOfUrl = (url: string) => raceUuidFromShareToken(url.split("/share/")[1].split("?")[0]);

describe("TV pairing", () => {
  it("shows only public races: unpublished and unknown answer alike", async () => {
    const s = await tv();
    for (const raceId of [one, "472d3fa0-d2cd-47bf-8d79-7cba480fd0fc"]) {
      const r = await pair({ raceId, code: s.code });
      expect([r.status, r.body.error.code]).toEqual([404, "race_not_public"]);
    }
    expect((await link(s.token)).status).toBe("WAITING");
    await publish(one);
    await publish(two);
  });

  it("connects by code and by QR token without an account; several TVs, two races; first one wins", async () => {
    const [a, b, c] = [await tv(), await tv(), await tv()];
    expect((await pair({ raceId: one, code: a.code })).status).toBe(200);
    expect((await pair({ raceId: one, code: b.code })).status).toBe(200);
    expect((await pair({ raceId: two, qr: tvStore.get(c.token)!.qrToken })).status).toBe(200);
    for (const [s, race] of [[a, one], [b, one], [c, two]] as const) {
      const state = await link(s.token);
      expect(state.status).toBe("PAIRED");
      expect(state.url).toMatch(/^\/share\/[^/?]+\?view=tv&connected=1$/);
      expect(raceOfUrl(state.url!)).toBe(race);
    }
    const again = await pair({ raceId: two, code: a.code });
    expect([again.status, again.body.error.code]).toEqual([409, "tv_already_paired"]);
  });

  it("tells the public page that TV Connect is on", async () => {
    const token = (await publish(one)).body.token as string;
    expect((await api().get(`/api/v1/public/races/${token}`)).body.tvConnect).toBe(true);
  });

  it("limits code guessing", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await pair({ raceId: one, code: "999999" })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
