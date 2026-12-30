import { describe, expect, it } from "vitest";
import {
  applyApprovedStaffRequestToMonthEdits,
  buildMonthlyPortalUrl,
  decodeRequestTransferCode,
  encodeRequestTransferCode,
  parsePortalParams,
  ScheduleChangeRequest
} from "./schedulePortal";
import { staffMemberId, workResultCellKey } from "./workResult";

describe("schedulePortal helpers", () => {
  it("builds and parses monthly portal URLs", () => {
    const url = buildMonthlyPortalUrl(
      "https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/",
      2026,
      12
    );
    expect(url).toBe(
      "https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/?mode=portal&month=2026-12"
    );
    const parsed = parsePortalParams(new URL(url).search);
    expect(parsed).toEqual({ isPortal: true, year: 2026, month: 12 });
  });

  it("applies approved duty swap and training requests directly to staff work result edits", () => {
    const swapReq: ScheduleChangeRequest = {
      id: "req-1",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: "김서훈",
      swapTargetName: "김동희",
      dateKey: "2026-12-12",
      requestType: "duty_swap",
      reason: "개인 일정으로 당직 교대",
      status: "approved",
      createdAt: "2026-12-01T09:00:00Z"
    };

    const afterSwap = applyApprovedStaffRequestToMonthEdits(
      { cells: {}, nightOverrides: {}, note: "" },
      swapReq
    );
    expect(afterSwap.cells[workResultCellKey(staffMemberId("D", "김서훈"), 12)]).toBe("HD");
    expect(afterSwap.cells[workResultCellKey(staffMemberId("D", "김동희"), 12)]).toBe("off");
    expect(afterSwap.note).toContain("김서훈");
    expect(afterSwap.note).toContain("김동희");

    const trainingReq: ScheduleChangeRequest = {
      id: "req-2",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "N",
      requesterName: "이진명",
      dateKey: "2026-12-15",
      requestType: "training",
      reason: "신입 데이 트레이닝",
      status: "approved",
      createdAt: "2026-12-01T10:00:00Z"
    };

    const afterTraining = applyApprovedStaffRequestToMonthEdits(afterSwap, trainingReq);
    expect(afterTraining.cells[workResultCellKey(staffMemberId("N", "이진명"), 15)]).toBe("o");
    expect(afterTraining.note).toContain("신입 데이 트레이닝");
  });

  it("round-trips transfer codes for cross-device request sharing", () => {
    const req: ScheduleChangeRequest = {
      id: "req-3",
      monthKey: "2026-12",
      group: "pharmacist",
      requesterName: "최윤영",
      dateKey: "2026-12-19",
      requestType: "duty_assign",
      reason: "토요 당직 입력",
      status: "pending",
      createdAt: "2026-12-02T09:00:00Z"
    };
    const encoded = encodeRequestTransferCode(req);
    const decoded = decodeRequestTransferCode(encoded);
    expect(decoded?.requesterName).toBe("최윤영");
    expect(decoded?.group).toBe("pharmacist");
    expect(decoded?.dateKey).toBe("2026-12-19");
  });
});
