import { beforeEach, describe, expect, it } from "vitest";
import { applyAction } from "../engine";
import { makeAction, makeCategory, makeRaceState, nextId, resetHarnessIds, T0 } from "../testing";

/** UCI rules, part F1: the per-category switches. OFF by default, changed only through CategoryEdited. */
beforeEach(() => resetHarnessIds());

describe("UCI rule switches on a category", () => {
  it("a category is created with both rules OFF (builders, CategoryAdded, RidersImported)", () => {
    expect(makeCategory()).toMatchObject({ rule80: false, ruleLapped: false });

    const state = makeRaceState();
    const uuid = nextId();
    const added = applyAction(state, makeAction("CategoryAdded", { category: { uuid, name: "U23", subCategory: null, laps: 4, heat: 1, startTime: "09:00", color: null, linkGroup: null, importOrder: 0 } }), T0);
    expect(added.applied).toBe(true);
    expect(state.categories[uuid]).toMatchObject({ rule80: false, ruleLapped: false });

    const uuid2 = nextId();
    applyAction(state, makeAction("RidersImported", { riders: [], categories: [{ uuid: uuid2, name: "Juniors", subCategory: null, laps: 3, heat: 1, startTime: null, color: null, linkGroup: null, importOrder: 1 }] }), T0);
    expect(state.categories[uuid2]).toMatchObject({ rule80: false, ruleLapped: false });
  });

  it("CategoryAdded may carry the switches (a copied category keeps them)", () => {
    const state = makeRaceState();
    const uuid = nextId();
    applyAction(state, makeAction("CategoryAdded", { category: { uuid, name: "Elite", subCategory: null, laps: 5, heat: 1, startTime: null, color: null, linkGroup: null, importOrder: null, rule80: true, ruleLapped: false } }), T0);
    expect(state.categories[uuid]).toMatchObject({ rule80: true, ruleLapped: false });
  });

  it("CategoryEdited sets each switch independently and never touches the other", () => {
    const cat = makeCategory({ name: "Elite", status: "running", startedAt: T0 });
    const other = makeCategory({ name: "U23", heat: 1 });
    const state = makeRaceState({ categories: [cat, other] });

    expect(applyAction(state, makeAction("CategoryEdited", { categoryUuid: cat.uuid, changes: { rule80: true } }), T0).applied).toBe(true);
    expect(state.categories[cat.uuid]).toMatchObject({ rule80: true, ruleLapped: false });

    applyAction(state, makeAction("CategoryEdited", { categoryUuid: cat.uuid, changes: { ruleLapped: true } }), T0);
    expect(state.categories[cat.uuid]).toMatchObject({ rule80: true, ruleLapped: true });

    applyAction(state, makeAction("CategoryEdited", { categoryUuid: cat.uuid, changes: { rule80: false } }), T0);
    expect(state.categories[cat.uuid]).toMatchObject({ rule80: false, ruleLapped: true });

    // Per category: the neighbour in the same wave is untouched.
    expect(state.categories[other.uuid]).toMatchObject({ rule80: false, ruleLapped: false });
  });

  it("switching a rule is allowed while the category is running or finished (laps/wave stay locked as before)", () => {
    const running = makeCategory({ status: "running", startedAt: T0 });
    const finished = makeCategory({ name: "Masters", status: "finished", startedAt: T0, finishedAt: T0 + 1 });
    const state = makeRaceState({ categories: [running, finished] });
    expect(applyAction(state, makeAction("CategoryEdited", { categoryUuid: running.uuid, changes: { ruleLapped: true } }), T0).applied).toBe(true);
    expect(applyAction(state, makeAction("CategoryEdited", { categoryUuid: finished.uuid, changes: { rule80: true } }), T0).applied).toBe(true);
    // The existing locks are unchanged.
    expect(applyAction(state, makeAction("CategoryEdited", { categoryUuid: finished.uuid, changes: { laps: 9 } }), T0)).toEqual({ applied: false, reason: "locked" });
  });
});
