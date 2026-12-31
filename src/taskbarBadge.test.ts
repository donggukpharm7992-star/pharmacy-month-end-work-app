import { afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleChangeRequest } from "./domain/schedulePortal";
import {
  DEFAULT_APP_TITLE,
  findNewlyArrivedPendingRequests,
  formatTitleWithPendingCount,
  syncTaskbarApprovalBadge
} from "./taskbarBadge";

function makeReq(id: string): ScheduleChangeRequest {
  return {
    id,
    monthKey: "2026-12",
    group: "staff",
    staffRole: "D",
    requesterName: "홍길동",
    dateKey: "2026-12-31",
    requestType: "annual",
    reason: "",
    status: "pending",
    createdAt: "2026-12-31T05:00:00.000Z"
  };
}

describe("taskbarBadge", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("formats window title with pending count", () => {
    expect(formatTitleWithPendingCount(0)).toBe(DEFAULT_APP_TITLE);
    expect(formatTitleWithPendingCount(3)).toBe(`(3) ${DEFAULT_APP_TITLE}`);
  });

  it("calls navigator.setAppBadge when pending > 0 and clearAppBadge when 0", async () => {
    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    const clearAppBadge = vi.fn().mockResolvedValue(undefined);
    const fakeDocument = {
      title: DEFAULT_APP_TITLE,
      querySelector: vi.fn().mockReturnValue(null),
      createElement: vi.fn().mockReturnValue({ rel: "", type: "", href: "" }),
      head: { appendChild: vi.fn() }
    };

    vi.stubGlobal("document", fakeDocument);
    vi.stubGlobal("navigator", { setAppBadge, clearAppBadge });

    await syncTaskbarApprovalBadge(2);
    expect(setAppBadge).toHaveBeenCalledWith(2);
    expect(fakeDocument.title).toBe(`(2) ${DEFAULT_APP_TITLE}`);

    await syncTaskbarApprovalBadge(0);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(fakeDocument.title).toBe(DEFAULT_APP_TITLE);
  });

  it("detects only newly arrived pending requests", () => {
    const prev = new Set(["req-1", "req-2"]);
    const current = [makeReq("req-1"), makeReq("req-3"), makeReq("req-4")];
    const arrived = findNewlyArrivedPendingRequests(prev, current);
    expect(arrived.map((r) => r.id)).toEqual(["req-3", "req-4"]);
  });
});
