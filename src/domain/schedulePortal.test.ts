import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions } from "./schedule";
import {
  applyApprovedRequestsToMonthEdits,
  applyApprovedRequestsToSheet,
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
  it("builds clean permanent /p/ portal URLs and parses both /p/ and legacy query params", () => {
    const url = buildMonthlyPortalUrl(
      "https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/",
      2026,
      12
    );
    expect(url).toBe(
      "https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/p/"
    );
    expect(
      buildMonthlyPortalUrl(
        "https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/p/"
      )
    ).toBe("https://donggukpharm7992-star.github.io/pharmacy-month-end-work-app/p/");

    const parsedNew = parsePortalParams(new URL(url).search, new URL(url).pathname);
    expect(parsedNew).toEqual({ isPortal: true });

    const parsedLegacy = parsePortalParams("?mode=portal&month=2026-12", "/pharmacy-month-end-work-app/");
    expect(parsedLegacy).toEqual({ isPortal: true, year: 2026, month: 12 });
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

    const weekdayWorkHour = new Date(2026, 11, 10, 10, 0, 0); // 목요일 10:00 (근무시간)
    const afterWorkHour = new Date(2026, 11, 10, 18, 0, 0); // 목요일 18:00 (근무시간 외)
    const weekendHour = new Date(2026, 11, 12, 10, 0, 0); // 토요일 10:00 (주말)

    // 1. 휴가 금지일 -> isBlockedDay=true, manual_approval
    const onBlocked = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [],
      dateKey: blockedDay.dateKey,
      requestType: "annual",
      group: "staff",
      requesterName: "김서훈",
      now: weekdayWorkHour
    });
    expect(onBlocked.isBlockedDay).toBe(true);
    expect(onBlocked.decision).toBe("manual_approval");

    // 2. 일반 날 첫 번째 연차 (평일 10:00) -> auto_approve
    const firstAnnual = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [],
      dateKey: normalDay.dateKey,
      requestType: "annual",
      group: "staff",
      requesterName: "김서훈",
      now: weekdayWorkHour
    });
    expect(firstAnnual.isBlockedDay).toBe(false);
    expect(firstAnnual.decision).toBe("auto_approve");

    // 2-1. 평일 18:00 또는 주말 -> 수동 승인 전환
    expect(
      evaluatePortalRequestApproval({
        schedule,
        workResultSheet: sheet,
        requests: [],
        dateKey: normalDay.dateKey,
        requestType: "annual",
        group: "staff",
        requesterName: "김서훈",
        now: afterWorkHour
      }).decision
    ).toBe("manual_approval");
    expect(
      evaluatePortalRequestApproval({
        schedule,
        workResultSheet: sheet,
        requests: [],
        dateKey: normalDay.dateKey,
        requestType: "annual",
        group: "staff",
        requesterName: "김서훈",
        now: weekendHour
      }).decision
    ).toBe("manual_approval");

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
      requesterName: "김동희",
      now: weekdayWorkHour
    });
    expect(secondAnnual.existingAnnualCount).toBe(1);
    expect(secondAnnual.decision).toBe("manual_approval");

    // 4. 같은 날 첫 번째 반차 (평일 10:00) -> auto_approve
    const firstHalf = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [approvedAnnual],
      dateKey: normalDay.dateKey,
      requestType: "half",
      group: "staff",
      requesterName: "송현우",
      now: weekdayWorkHour
    });
    expect(firstHalf.existingHalfCount).toBe(0);
    expect(firstHalf.decision).toBe("auto_approve");

    // 4-1. 휴가 취소: 평일 10:00 자동 승인 & 결과표/오버레이 복원
    const cancelEval = evaluatePortalRequestApproval({
      schedule,
      workResultSheet: sheet,
      requests: [approvedAnnual],
      dateKey: normalDay.dateKey,
      requestType: "leave_cancel",
      group: "staff",
      requesterName: "김서훈",
      now: weekdayWorkHour
    });
    expect(cancelEval.decision).toBe("auto_approve");

    const approvedCancel: ScheduleChangeRequest = {
      id: "req-cancel-1",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: "김서훈",
      dateKey: normalDay.dateKey,
      requestType: "leave_cancel",
      reason: "일정 변경",
      status: "approved",
      autoApproved: true,
      createdAt: "2026-12-01T02:00:00Z"
    };
    const afterLeave = applyApprovedStaffRequestToMonthEdits(
      { cells: {}, nightOverrides: {}, note: "" },
      approvedAnnual
    );
    const dayNum = Number(normalDay.dateKey.split("-")[2]);
    expect(afterLeave.cells[workResultCellKey(staffMemberId("D", "김서훈"), dayNum)]).toBe("연");
    const afterCancel = applyApprovedStaffRequestToMonthEdits(afterLeave, approvedCancel);
    expect(afterCancel.cells[workResultCellKey(staffMemberId("D", "김서훈"), dayNum)]).toBeUndefined();

    const overlayAfterCancel = buildDailyPortalOverlay(schedule, sheet, [
      approvedAnnual,
      approvedCancel
    ]);
    expect(overlayAfterCancel[normalDay.dateKey].annualNames).not.toContain("김서훈");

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

    // 6. 원래 배정자가 대신할 사람을 지정해 당직 교대 승인 시:
    //    근무 결과표에서 원래 배정자는 off로 빠지고 대체 인원이 HD로 반영됨 (게시 스냅샷에도 즉시 반영)
    const sundayDay = schedule.days.find(
      (d) => d.weekday === 0 && d.lowerMorningStaff.length > 0
    )!;
    const originalSundayStaff = sundayDay.lowerMorningStaff[0];
    const replacementStaff = originalSundayStaff === "김서훈" ? "송현우" : "김서훈";
    const songToKimSwap: ScheduleChangeRequest = {
      id: "req-song-to-kim",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: originalSundayStaff,
      swapTargetName: replacementStaff,
      dateKey: sundayDay.dateKey,
      requestType: "duty_swap",
      reason: "당직 교대",
      status: "approved",
      createdAt: "2026-12-01T03:00:00Z"
    };

    const replayedEdits = applyApprovedRequestsToMonthEdits(
      { cells: {}, nightOverrides: {}, note: "" },
      [songToKimSwap],
      "2026-12",
      schedule
    );
    expect(
      replayedEdits.cells[workResultCellKey(staffMemberId("D", originalSundayStaff), sundayDay.day)]
    ).toBe("off");
    expect(
      replayedEdits.cells[workResultCellKey(staffMemberId("D", replacementStaff), sundayDay.day)]
    ).toBe("HD");

    const updatedSheet = applyApprovedRequestsToSheet(sheet, [songToKimSwap], schedule);
    const originalRow = updatedSheet.rows.find((r) => r.member.name === originalSundayStaff)!;
    const replacementRow = updatedSheet.rows.find((r) => r.member.name === replacementStaff)!;
    expect(originalRow.days[sundayDay.day - 1]).toBe("off");
    expect(replacementRow.days[sundayDay.day - 1]).toBe("HD");
  });
});
