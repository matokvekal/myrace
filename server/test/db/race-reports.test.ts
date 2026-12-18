/** The race report (020): who writes, who reads whose, who prepares the final report. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, api, auth, newUser, publishRace, startServer, stopServer, type TestUser } from "./helpers";

let owner: TestUser;
beforeAll(async () => {
  await startServer();
  owner = await newUser("RrOwner");
});
afterAll(stopServer);

const entry = (body: string, id = randomUUID()) => ({ id, rider: "12", location: "Bridge", body, recordedAt: new Date().toISOString() });

describe("race report", () => {
  it("officials add and see their own; the owner sees all and writes the final report; viewers add nothing", async () => {
    const { raceUuid: r } = await publishRace(owner, 1, 1);
    const judge = await newUser("RrJudge");
    const viewer = await newUser("RrViewer");
    const outsider = await newUser("RrOutsider");
    await addMember(owner, r, judge, ["approve"]);
    await addMember(owner, r, viewer, ["viewer"]);
    await api().put(`/api/v1/races/${r}/member-writes`).set(auth(owner.token)).send({ enabled: true });
    const url = `/api/v1/races/${r}/reports`;
    const add = (u: TestUser, e: ReturnType<typeof entry>) => api().post(url).set(auth(u.token)).send(e);
    const list = async (u: TestUser) => (await api().get(url).set(auth(u.token))).body;

    const mine = entry("Judge note");
    expect((await add(judge, mine)).status).toBe(201);
    expect((await add(judge, mine)).status).toBe(201); // sent again: stored once
    expect((await add(owner, entry("Owner note"))).status).toBe(201);
    expect((await add(owner, entry("Stolen id", mine.id))).status).toBe(409);
    expect((await add(viewer, entry("No"))).status).toBe(403);
    expect((await add(outsider, entry("No"))).status).toBe(404);

    expect((await list(judge)).entries.map((e: { body: string }) => e.body)).toEqual(["Judge note"]);
    expect((await list(judge)).entries[0].authorName).toBe("RrJudge");
    expect((await list(owner)).entries).toHaveLength(2);

    expect((await api().patch(`${url}/${mine.id}`).set(auth(judge.token)).send({ included: true })).status).toBe(403);
    expect((await api().put(`/api/v1/races/${r}/report-final`).set(auth(judge.token)).send({ comments: "", summary: "x" })).status).toBe(403);
    expect((await api().patch(`${url}/${mine.id}`).set(auth(owner.token)).send({ included: true })).status).toBe(200);
    expect((await api().put(`/api/v1/races/${r}/report-final`).set(auth(owner.token)).send({ comments: "Dry", summary: "Fine" })).status).toBe(200);
    expect((await list(owner)).final).toEqual({ comments: "Dry", summary: "Fine" });
    expect((await list(judge)).final).toBeNull();

    // Corrections: the author only; the replaced wording is kept; a resent correction applies once.
    const fix = { editId: randomUUID(), rider: "12", location: "Bridge", body: "Judge note, corrected", editedAt: new Date().toISOString() };
    const correct = (u: TestUser) => api().put(`${url}/${mine.id}`).set(auth(u.token)).send(fix);
    expect((await correct(owner)).status).toBe(404);
    expect((await correct(viewer)).status).toBe(403);
    expect((await correct(judge)).status).toBe(200);
    expect((await correct(judge)).status).toBe(200);
    const after = (await list(owner)).entries.find((e: { id: string }) => e.id === mine.id);
    expect(after).toMatchObject({ body: "Judge note, corrected", included: true, mine: false });
    expect(after.history.map((v: { body: string }) => v.body)).toEqual(["Judge note"]);
  });
});
