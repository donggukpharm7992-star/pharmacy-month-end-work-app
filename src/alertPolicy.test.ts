import { beforeEach, describe, expect, it } from "vitest";
import {
  ACKNOWLEDGED_ALERTS_STORAGE_KEY,
  acknowledgeAlertKey,
  buildMilestoneAlertKey,
  isAlertAcknowledged,
  loadAcknowledgedAlertKeys,
  SimpleStorage
} from "./alertPolicy";
import { StaffAnnualLeaveRow } from "./domain/workResult";

function createMemoryStorage(): SimpleStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    }
  };
}

describe("alertPolicy", () => {
  let storage: SimpleStorage;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it("persists acknowledged alert keys in storage so confirmed alerts stay dismissed", () => {
    const key = "milestone:2026-12:staff-1|month2|2027-01-04";
    expect(isAlertAcknowledged(key, storage)).toBe(false);

    acknowledgeAlertKey(key, storage);

    expect(isAlertAcknowledged(key, storage)).toBe(true);
    expect(loadAcknowledgedAlertKeys(storage)).toEqual([key]);
    expect(storage.getItem(ACKNOWLEDGED_ALERTS_STORAGE_KEY)).toContain(key);
  });

  it("deduplicates acknowledged alert keys", () => {
    const key = "milestone:2026-12:staff-1|month2|2027-01-04";
    acknowledgeAlertKey(key, storage);
    acknowledgeAlertKey(key, storage);
    expect(loadAcknowledgedAlertKeys(storage)).toEqual([key]);
  });

  it("builds a deterministic milestone alert key that changes when targets change", () => {
    const rowA = {
      member: { id: "staff-a", name: "이진명", role: "N" },
      milestoneAlert: "month2",
      milestoneTargetDate: "2027-01-04"
    } as StaffAnnualLeaveRow;
    const rowB = {
      member: { id: "staff-b", name: "송현우", role: "D" },
      milestoneAlert: "month11",
      milestoneTargetDate: "2027-01-10"
    } as StaffAnnualLeaveRow;

    expect(buildMilestoneAlertKey([])).toBeNull();
    const key1 = buildMilestoneAlertKey([rowA, rowB]);
    const key2 = buildMilestoneAlertKey([rowB, rowA]);
    const key3 = buildMilestoneAlertKey([rowA]);

    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
    expect(key1).toBe("milestone:staff-a|month2|2027-01-04,staff-b|month11|2027-01-10");
  });
});
