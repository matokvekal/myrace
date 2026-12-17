import { describe, expect, it } from "vitest";
import { toDelete } from "../evidence/retention";

const day = 86_400_000;
const rec = (id: string, ageDays: number, mb = 1) => ({ id, createdAt: 100 * day - ageDays * day, sizeBytes: mb * 1e6 });
const NOW = 100 * day;

describe("evidence limits", () => {
  it("drops what is older than the retention period", () => {
    expect(toDelete([rec("a", 20), rec("b", 5)], { maxItems: 100, maxBytes: 1e9, retentionDays: 7 }, NOW)).toEqual(["a"]);
  });
  it("keeps the newest when there are too many, oldest first", () => {
    expect(toDelete([rec("a", 3), rec("b", 2), rec("c", 1)], { maxItems: 2, maxBytes: 1e9, retentionDays: 0 }, NOW)).toEqual(["a"]);
  });
  it("keeps the newest under a size limit", () => {
    expect(toDelete([rec("a", 3, 5), rec("b", 2, 5), rec("c", 1, 5)], { maxItems: 100, maxBytes: 11e6, retentionDays: 0 }, NOW)).toEqual(["a"]);
  });
  it("a limit of nothing to delete deletes nothing", () => {
    expect(toDelete([rec("a", 1)], { maxItems: 10, maxBytes: 1e9, retentionDays: 14 }, NOW)).toEqual([]);
  });
});
