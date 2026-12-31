import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions } from "./schedule";
import {
  applyApprovedStaffRequestToMonthEdits,
  buildDailyPortalOverlay,
  buildMonthlyPortalUrl,
  decodeRequestTransferCode,
  encodeRequestTransferCode,
  evaluatePortalRequestApproval,
  parsePortalParams,
  ScheduleChangeRequest
} from "./schedulePortal";
import {
  buildStaffWorkResultSheet,
  DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
  staffMemberId,
  workResultCellKey
} from "./workResult";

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

  it("auto-approves up to 1 annual and 1 half leave on normal days, requires manual approval on blocked days or excess", () => {
    const schedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김서훈", "김동희", "송현우"]
    });
    const sheet = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김서훈", "김동희", "송현우"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    const blockedDay = schedule.days.find((d) =>
      d.events.some((e) => e.title.includes("휴가금지"))
    )!;
    const normalDay = schedule.days.find(
      (d) => d.weekday >= 1 && d.weekday <= 5 && !d.holiday && d.events.length === 0
    )!;

    // 1. 휴가 금지일 -> isBlockedDay=true, manual_approval
    const onBlocked = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [],
      dateKey: blockedDay.dateKey,
      requestType: "annual",
      group: "staff",
      requesterName: "김서훈"
    });
    expect(onBlocked.isBlockedDay).toBe(true);
    expect(onBlocked.decision).toBe("manual_approval");

    // 2. 일반 날 첫 번째 연차 -> auto_approve
    const firstAnnual = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [],
      dateKey: normalDay.dateKey,
      requestType: "annual",
      group: "staff",
      requesterName: "김서훈"
    });
    expect(firstAnnual.isBlockedDay).toBe(false);
    expect(firstAnnual.decision).toBe("auto_approve");

    const approvedAnnual: ScheduleChangeRequest = {
      id: "req-auto-1",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: "김서훈",
      dateKey: normalDay.dateKey,
      requestType: "annual",
      reason: "",
      status: "approved",
      autoApproved: true,
      createdAt: "2026-12-01T00:00:00Z"
    };

    // 3. 같은 날 두 번째 연차 -> manual_approval
    const secondAnnual = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [approvedAnnual],
      dateKey: normalDay.dateKey,
      requestType: "annual",
      group: "staff",
      requesterName: "김동희"
    });
    expect(secondAnnual.existingAnnualCount).toBe(1);
    expect(secondAnnual.decision).toBe("manual_approval");

    // 4. 같은 날 첫 번째 반차 -> 여전히 auto_approve (연차 1명 + 반차 1명까지 자동 승인)
    const firstHalf = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [approvedAnnual],
      dateKey: normalDay.dateKey,
      requestType: "half",
      group: "staff",
      requesterName: "송현우"
    });
    expect(firstHalf.existingHalfCount).toBe(0);
    expect(firstHalf.decision).toBe("auto_approve");

    // 5. 포털 근무표 오버레이: 연차·당직 수정 인원 표시 (원 배정자 취소선 + 변경 인원 이름만)
    const approvedSwap: ScheduleChangeRequest = {
      id: "req-swap-1",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: "김동희",
      swapTargetName: "김서훈",
      dateKey: "2026-12-05", // 토요일
      requestType: "duty_swap",
      reason: "교대",
      status: "approved",
      createdAt: "2026-12-01T01:00:00Z"
    };
    const overlay = buildDailyPortalOverlay(schedule, sheet, [approvedAnnual, approvedSwap]);
    expect(overlay[normalDay.dateKey].annualNames).toContain("김서훈");
    expect(overlay["2026-12-05"].dutyChangesByRowId.morningStaff?.addedNames).toEqual(["김서훈"]);
    expect(overlay["2026-12-05"].dutyChangesByRowId.morningStaff?.struckNames).toEqual(["김동희"]);
  });
});
