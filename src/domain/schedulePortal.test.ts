import { buildLeaveApplicationForms } from "./leaveForm";
import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions } from "./schedule";
import {
  applyApprovedRequestsToMonthEdits,
  applyApprovedRequestsToSheet,
  applyApprovedStaffRequestToMonthEdits,
  areAllStaffConfirmedForSheet,
  buildDailyPortalOverlay,
  buildMonthlyPortalUrl,
  decodeRequestTransferCode,
  encodeRequestTransferCode,
  evaluatePortalRequestApproval,
  extractMonthScheduleCellEdits,
  filterVisibleAnnualLeaveRows,
  filterVisiblePortalRequests,
  isOnOrAfterNextMonthThird,
  parsePortalParams,
  preparePortalSubmission,
  PORTAL_REQUEST_TYPE_LABELS,
  pickDefaultPortalMonth,
  resolvePortalSchedule,
  resolveVisiblePortalMonths,
  ScheduleChangeRequest,
  shouldAutoHidePortalMonth
} from "./schedulePortal";
import { computeRowConfirmationHash, confirmationDocId, StaffWorkConfirmation } from "./workConfirmation";
import {
  buildStaffWorkResultSheet,
  DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
  staffMemberId,
  workResultApprovalContent,
  workResultCellKey
} from "./workResult";

describe("schedulePortal helpers", () => {
  it("restores the displaced HD after cancellation and handles a second swap", () => {
    const opts = { nightStaffPositions: defaultNightStaffPositions, weekendStaff: ["A", "B", "C"] };
    const schedule = buildMonthSchedule(2027, 1, opts);
    const edits = { "2027-01-01:lowerMorningStaff": "A" };
    const base = buildStaffWorkResultSheet({ ...opts, schedule, scheduleCellEdits: edits });
    const req: ScheduleChangeRequest = {
      id: "a", monthKey: "2027-01", dateKey: "2027-01-01", group: "staff", staffRole: "D",
      requesterName: "B", requestType: "duty_assign", status: "approved", reason: "", createdAt: "2026-12-01"
    };
    const cancel: ScheduleChangeRequest = { ...req, id: "b", requestType: "duty_cancel", createdAt: "2026-12-03" };
    const types = Object.keys(PORTAL_REQUEST_TYPE_LABELS);
    expect(types[types.indexOf("duty_assign") + 1]).toBe("duty_cancel");
    expect(preparePortalSubmission(cancel, [{ ...req, status: "pending" }], schedule, base, edits).withdraw).toBe("a");
    expect(preparePortalSubmission(cancel, [req], schedule, base, edits).request.status).toBe("pending");
    expect(() => preparePortalSubmission(cancel, [], schedule, base, edits)).toThrow("취소할 당직");
    const changed = applyApprovedRequestsToSheet(base, [req], schedule, edits);
    const hd = (sheet: typeof base) => sheet.rows.filter(r => r.days[0] === "HD").map(r => r.member.name);
    expect(hd(changed)).toEqual(["B"]);
    const published = { ...changed, publishedAt: "2026-12-02" };
    expect(hd(applyApprovedRequestsToSheet(published, [req, { ...cancel, status: "pending" }], schedule, edits))).toEqual(["B"]);
    const restored = applyApprovedRequestsToSheet(published, [cancel, req], schedule, edits);
    expect(hd(restored)).toEqual(["A"]);
    expect(restored.dailyHeadcounts).toEqual(base.dailyHeadcounts);
    expect(buildDailyPortalOverlay(schedule, restored, [cancel, req], edits)[req.dateKey].dutyChangesByRowId).toEqual({});
    const replay = applyApprovedRequestsToMonthEdits({ cells: {}, nightOverrides: {} }, [cancel, req], req.monthKey, schedule, edits);
    expect(hd(buildStaffWorkResultSheet({ ...opts, schedule, scheduleCellEdits: edits, monthEdits: replay }))).toEqual(["A"]);
    const swap: ScheduleChangeRequest = { ...cancel, requestType: "duty_swap", swapTargetName: "C" };
    expect(hd(applyApprovedRequestsToSheet(base, [swap, req], schedule, edits))).toEqual(["C"]);
    expect(hd(applyApprovedRequestsToSheet(base, [{ ...cancel, requesterName: "A" }], schedule, edits))).toEqual([]);
  });

  it("checks hours and capacity again at submission and invalidates changed approvals", () => {
    const opts = { nightStaffPositions: defaultNightStaffPositions, weekendStaff: ["A", "B", "C"] };
    const schedule = buildMonthSchedule(2027, 1, opts);
    const base = { ...opts, schedule, scheduleCellEdits: {} };
    const sheet = buildStaffWorkResultSheet(base);
    const req: ScheduleChangeRequest = {
      id: "a", monthKey: "2027-01", dateKey: "2027-01-04", group: "staff", staffRole: "D",
      requesterName: "B", requestType: "annual", status: "pending", reason: "", createdAt: "2026-12-01"
    };
    const before = new Date("2026-12-10T16:59:00+09:00");
    const after = new Date("2026-12-10T17:01:00+09:00");
    const first = preparePortalSubmission(req, [], schedule, sheet, {}, before).request;
    expect(first.status).toBe("approved");
    expect(preparePortalSubmission(req, [], schedule, sheet, {}, after).request.status).toBe("pending");
    expect(preparePortalSubmission({ ...req, requesterName: "A" }, [first], schedule, sheet, {}, before).request.status).toBe("pending");
    expect(() => preparePortalSubmission(req, [first], schedule, sheet, {}, before)).toThrow("이미 승인");
    const signed = { cells: {}, nightOverrides: {}, managerApproved: true, finalized: true, approvalContent: workResultApprovalContent(sheet) };
    expect(buildStaffWorkResultSheet({ ...base, monthEdits: signed }).managerApproved).toBe(true);
    const edited = applyApprovedRequestsToMonthEdits(signed, [first], req.monthKey, schedule);
    expect(buildStaffWorkResultSheet({ ...base, monthEdits: edited }).managerApproved).toBe(false);
    const cancel = { ...first, id: "z", requestType: "leave_cancel" as const, createdAt: "2026-12-02" };
    expect(applyApprovedRequestsToMonthEdits(edited, [cancel, first], req.monthKey, schedule).cells).toEqual({});
  });

  it("keeps the other Saturday duty and restores the applicant's previous work code", () => {
    const opts = { nightStaffPositions: defaultNightStaffPositions, weekendStaff: ["A", "B", "C"] };
    const schedule = buildMonthSchedule(2027, 1, opts);
    const edits = { "2027-01-02:morningStaff": "A/B" };
    const req: ScheduleChangeRequest = {
      id: "1", monthKey: "2027-01", dateKey: "2027-01-02", group: "staff", staffRole: "D",
      requesterName: "A", requestType: "duty_cancel", status: "approved", reason: "", createdAt: "2026-12-01"
    };
    const assign: ScheduleChangeRequest = { ...req, id: "2", requesterName: "C", requestType: "duty_assign", createdAt: "2026-12-02" };
    const cancel = { ...req, id: "3", requesterName: "C", createdAt: "2026-12-03" };
    const cells = { "D:C:2": "공" };
    const base = buildStaffWorkResultSheet({ ...opts, schedule, scheduleCellEdits: edits, monthEdits: { cells, nightOverrides: {} } });
    const published = applyApprovedRequestsToSheet(base, [assign, req], schedule, edits);
    const result = applyApprovedRequestsToSheet({
      ...published, approvedRequestIds: ["1", "2"], publishedBaseCells: cells
    }, [cancel, assign, req], schedule, edits);
    expect(result.rows.filter(row => row.days[1] === "HD").map(row => row.member.name)).toEqual(["B"]);
    expect(result.rows.find(row => row.member.name === "C")?.days[1]).toBe("공");
    const changes = buildDailyPortalOverlay(schedule, result, [cancel, assign, req], edits);
    expect(changes[req.dateKey].dutyChangesByRowId.morningStaff).toEqual({ struckNames: ["A"], addedNames: [] });
  });

  it("uses one active form and restores HD and N after leave cancellation", () => {
    const opts = { nightStaffPositions: defaultNightStaffPositions, weekendStaff: ["A", "B", "C"] };
    const schedule = buildMonthSchedule(2027, 1, opts);
    const sheet = buildStaffWorkResultSheet({ ...opts, schedule, scheduleCellEdits: {} });
    for (const code of ["HD", "N"] as const) {
      const row = sheet.rows.find(r => r.days.includes(code))!;
      const index = row.days.indexOf(code);
      const req: ScheduleChangeRequest = {
        id: "a", monthKey: "2027-01", dateKey: schedule.days[index].dateKey, group: "staff",
        staffRole: row.member.role, requesterName: row.member.name, requestType: "annual",
        status: "approved", reason: "", createdAt: "2026-12-01"
      };
      const half: ScheduleChangeRequest = { ...req, id: "b", requestType: "half", createdAt: "2026-12-02" };
      const cancel: ScheduleChangeRequest = { ...req, id: "c", requestType: "leave_cancel", createdAt: "2026-12-03" };
      const forms = buildLeaveApplicationForms({ requests: [half, req], leaveRows: [] });
      expect(forms.filter(f => f.isApproved).map(f => f.usedLeave)).toEqual([0.5]);
      const changed = applyApprovedRequestsToSheet(sheet, [half, req], schedule);
      const restored = applyApprovedRequestsToSheet({ ...changed, publishedAt: "2026-12-02" }, [cancel, half, req], schedule);
      expect(restored.rows.find(r => r.member.id === row.member.id)?.days[index]).toBe(code);
    }
  });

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

    const weekdayWorkHour = new Date("2026-12-10T10:00:00+09:00"); // 목요일 10:00 (근무시간)
    const afterWorkHour = new Date("2026-12-10T18:00:00+09:00"); // 목요일 18:00 (근무시간 외)
    const weekendHour = new Date("2026-12-12T10:00:00+09:00"); // 토요일 10:00 (주말)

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

  it("reconciles portal schedule with admin-edited published sheet for both new and legacy snapshots", () => {
    const localSchedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김동희", "박종연", "김지은", "김지현", "강승원", "박현미", "송현우", "김서훈"]
    });

    // 관리자가 12월 25일(성탄절) 당직자를 박종연으로 수동 수정하여 결과표를 게시한 상황 시뮬레이션
    const adminEdits: Record<string, string> = {
      "2026-12-25:lowerMorningStaff": "박종연",
      "2026-11-15:lowerMorningStaff": "김동희"
    };
    const publishedLegacySheet = buildStaffWorkResultSheet({
      schedule: localSchedule,
      scheduleCellEdits: adminEdits,
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김동희", "박종연", "김지은", "김지현", "강승원", "박현미", "송현우", "김서훈"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    // 1. 레거시 게시 스냅샷(publishedSchedule 미포함)에서도 직원 포털 근무표 12/25가 박종연으로 즉시 동기화
    const resolvedLegacy = resolvePortalSchedule({
      localSchedule,
      localScheduleCellEdits: {},
      localScheduleSubtitle: "휴가자 연차 2명",
      publishedSheet: publishedLegacySheet,
      requests: []
    });
    const dec25Legacy = resolvedLegacy.schedule.days.find((d) => d.dateKey === "2026-12-25")!;
    expect(dec25Legacy.lowerMorningStaff).toEqual(["박종연"]);

    // 2. 신규 게시 스냅샷(publishedSchedule + publishedScheduleCellEdits 포함)은 관리자 편집본을 그대로 사용
    const monthOnlyEdits = extractMonthScheduleCellEdits(adminEdits, "2026-12");
    expect(monthOnlyEdits).toEqual({ "2026-12-25:lowerMorningStaff": "박종연" });

    const resolvedPublished = resolvePortalSchedule({
      localSchedule,
      localScheduleCellEdits: {},
      localScheduleSubtitle: "휴가자 연차 2명",
      publishedSheet: {
        ...publishedLegacySheet,
        publishedSchedule: localSchedule,
        publishedScheduleCellEdits: monthOnlyEdits,
        publishedScheduleSubtitle: "12월 수정본"
      },
      requests: []
    });
    expect(resolvedPublished.scheduleCellEdits["2026-12-25:lowerMorningStaff"]).toBe("박종연");
    expect(resolvedPublished.scheduleSubtitle).toBe("12월 수정본");

    // 3. 이미 게시된 결과표(publishedAt 포함)에 게시 이전 승인된 duty_swap 요청이 있어도
    //    직원 기기의 로컬 근무표 차이로 HD/off가 반전되지 않아야 함
    const publishedWithTimestamp = {
      ...publishedLegacySheet,
      publishedAt: "2026-12-31T02:00:00.000Z"
    };
    const priorSwapReq: ScheduleChangeRequest = {
      id: "req-dec25-swap",
      monthKey: "2026-12",
      group: "staff",
      staffRole: "D",
      requesterName: "김지은",
      swapTargetName: "박종연",
      dateKey: "2026-12-25",
      requestType: "duty_swap",
      reason: "성탄절 당직 교대",
      status: "approved",
      createdAt: "2026-12-20T01:00:00.000Z",
      decidedAt: "2026-12-20T02:00:00.000Z"
    };

    const staffResolved = resolvePortalSchedule({
      localSchedule,
      localScheduleCellEdits: {},
      localScheduleSubtitle: "휴가자 연차 2명",
      publishedSheet: publishedWithTimestamp,
      requests: [priorSwapReq]
    });
    const staffSheet = applyApprovedRequestsToSheet(
      publishedWithTimestamp,
      [priorSwapReq],
      staffResolved.schedule,
      staffResolved.scheduleCellEdits
    );
    const parkRow = staffSheet.rows.find((r) => r.member.name === "박종연")!;
    const kimRow = staffSheet.rows.find((r) => r.member.name === "김지은")!;
    expect(parkRow.days[24]).toBe("HD");
    expect(kimRow.days[24]).toBe("off");

    const staffOverlay = buildDailyPortalOverlay(
      staffResolved.schedule,
      staffSheet,
      [priorSwapReq],
      staffResolved.scheduleCellEdits
    );
    expect(staffOverlay["2026-12-25"].dutyChangesByRowId.lowerMorningStaff?.struckNames).toEqual([
      "김지은"
    ]);
    expect(staffOverlay["2026-12-25"].dutyChangesByRowId.lowerMorningStaff?.addedNames).toEqual([
      "박종연"
    ]);
  });

  it("shows only own requests to non-admin employees and all requests to admins", () => {
    const reqs: ScheduleChangeRequest[] = [
      {
        id: "r1",
        monthKey: "2026-12",
        group: "staff",
        staffRole: "D",
        requesterName: "박종연",
        dateKey: "2026-12-10",
        requestType: "annual",
        reason: "개인 연차",
        status: "approved",
        createdAt: "2026-12-01T09:00:00Z",
        createdByEmail: "park@example.com",
        createdByUid: "uid-park"
      },
      {
        id: "r2",
        monthKey: "2026-12",
        group: "staff",
        staffRole: "D",
        requesterName: "김지은",
        dateKey: "2026-12-11",
        requestType: "half",
        reason: "반차",
        status: "approved",
        createdAt: "2026-12-02T09:00:00Z",
        createdByEmail: "kim@example.com",
        createdByUid: "uid-kim"
      },
      {
        id: "r3",
        monthKey: "2026-12",
        group: "staff",
        staffRole: "D",
        requesterName: "김서훈",
        swapTargetName: "박종연",
        dateKey: "2026-12-25",
        requestType: "duty_swap",
        reason: "당직 교대",
        status: "pending",
        createdAt: "2026-12-03T09:00:00Z",
        createdByEmail: "seo@example.com",
        createdByUid: "uid-seo"
      }
    ];

    // 일반 직원(박종연): 본인 신청(r1) + 본인이 교대 대상자인 요청(r3)만 표시, 타인 연차(r2) 숨김
    const staffVisible = filterVisiblePortalRequests({
      requests: reqs,
      monthKey: "2026-12",
      isAdmin: false,
      firebaseReady: true,
      authUserEmail: "park@example.com",
      authUserUid: "uid-park",
      mappedMemberName: "박종연"
    });
    expect(staffVisible.map((r) => r.id)).toEqual(["r3", "r1"]);

    // 관리자: 전체 표시
    const adminVisible = filterVisiblePortalRequests({
      requests: reqs,
      monthKey: "2026-12",
      isAdmin: true,
      firebaseReady: true,
      authUserEmail: "admin@example.com",
      authUserUid: "uid-admin"
    });
    expect(adminVisible.map((r) => r.id)).toEqual(["r3", "r2", "r1"]);

    // 미로그인: 숨김
    const anonVisible = filterVisiblePortalRequests({
      requests: reqs,
      monthKey: "2026-12",
      isAdmin: false,
      firebaseReady: true
    });
    expect(anonVisible).toEqual([]);
  });

  it("shows only the logged-in staff member's annual leave row to non-admins and all rows to admins", () => {
    const leaveRows = [
      {
        no: 1,
        member: { id: "D:김서훈", name: "김서훈", role: "D" as const },
        isNight: false,
        hireDate: "2025-01-01",
        tenureLabel: "1년 11개월",
        stageLabel: "1년 이상 (15일)",
        accruedDays: 26,
        adjustment: 0,
        priorUsedDays: 5,
        currentMonthUsedDays: 1,
        remainingDays: 20,
        note: ""
      },
      {
        no: 2,
        member: { id: "D:박종연", name: "박종연", role: "D" as const },
        isNight: false,
        hireDate: "2026-03-01",
        tenureLabel: "9개월",
        stageLabel: "1년 미만 (월 1일)",
        accruedDays: 9,
        adjustment: 0,
        priorUsedDays: 2,
        currentMonthUsedDays: 0,
        remainingDays: 7,
        note: ""
      }
    ];

    expect(
      filterVisibleAnnualLeaveRows({ leaveRows, isAdmin: true }).map((r) => r.member.name)
    ).toEqual(["김서훈", "박종연"]);

    expect(
      filterVisibleAnnualLeaveRows({
        leaveRows,
        isAdmin: false,
        mappedMemberId: "D:박종연"
      }).map((r) => r.member.name)
    ).toEqual(["박종연"]);

    expect(
      filterVisibleAnnualLeaveRows({
        leaveRows,
        isAdmin: false,
        mappedMemberId: null
      })
    ).toEqual([]);
  });

  it("shows only admin-approved months and auto-hides previous month on/after the 3rd of next month once all staff confirmed", () => {
    const octSchedule = buildMonthSchedule(2026, 10, {
      nightStaffPositions: [["고우리"]],
      weekendStaff: ["김서훈", "박종연"]
    });
    const octSheet = buildStaffWorkResultSheet({
      schedule: octSchedule,
      scheduleCellEdits: {},
      nightStaffPositions: [["고우리"]],
      weekendStaff: ["김서훈", "박종연"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    const decSchedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: [["고우리"]],
      weekendStaff: ["김서훈", "박종연"]
    });
    const decSheet = buildStaffWorkResultSheet({
      schedule: decSchedule,
      scheduleCellEdits: {},
      nightStaffPositions: [["고우리"]],
      weekendStaff: ["김서훈", "박종연"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    const makeAllConfirmed = (monthKey: string, sheet: typeof octSheet): Record<string, StaffWorkConfirmation> => {
      const map: Record<string, StaffWorkConfirmation> = {};
      for (const row of sheet.rows) {
        const id = confirmationDocId(monthKey, row.member.id);
        map[id] = {
          id,
          monthKey,
          memberId: row.member.id,
          memberName: row.member.name,
          confirmedByEmail: `${row.member.name}@example.com`,
          confirmedByName: row.member.name,
          confirmedByUid: `uid-${row.member.id}`,
          confirmedAt: "2026-11-01T10:00:00Z",
          snapshotHash: computeRowConfirmationHash(row)
        };
      }
      return map;
    };

    const allOctConfirmed = makeAllConfirmed("2026-10", octSheet);
    const partialOctConfirmed = { ...allOctConfirmed };
    delete partialOctConfirmed[confirmationDocId("2026-10", octSheet.rows[0].member.id)];

    expect(areAllStaffConfirmedForSheet(octSheet, allOctConfirmed)).toBe(true);
    expect(areAllStaffConfirmedForSheet(octSheet, partialOctConfirmed)).toBe(false);

    // Date boundary checks including Dec -> Jan year rollover
    expect(isOnOrAfterNextMonthThird("2026-10", new Date(2026, 10, 2, 23, 59))).toBe(false);
    expect(isOnOrAfterNextMonthThird("2026-10", new Date(2026, 10, 3, 0, 0))).toBe(true);
    expect(isOnOrAfterNextMonthThird("2026-12", new Date(2027, 0, 2, 18, 0))).toBe(false);
    expect(isOnOrAfterNextMonthThird("2026-12", new Date(2027, 0, 3, 8, 0))).toBe(true);

    // Before 3rd of next month: stays visible even when all confirmed
    expect(
      shouldAutoHidePortalMonth({
        monthKey: "2026-10",
        sheet: octSheet,
        confirmations: allOctConfirmed,
        now: new Date(2026, 10, 2, 12, 0)
      })
    ).toBe(false);

    // On/after 3rd of next month, but NOT all confirmed: stays visible
    expect(
      shouldAutoHidePortalMonth({
        monthKey: "2026-10",
        sheet: octSheet,
        confirmations: partialOctConfirmed,
        now: new Date(2026, 10, 3, 9, 0)
      })
    ).toBe(false);

    // On/after 3rd of next month AND all confirmed: auto-hidden
    expect(
      shouldAutoHidePortalMonth({
        monthKey: "2026-10",
        sheet: octSheet,
        confirmations: allOctConfirmed,
        now: new Date(2026, 10, 3, 9, 0)
      })
    ).toBe(true);

    // Year rollover: 2026-12 all confirmed -> hidden on 2027-01-03
    const allDecConfirmed = makeAllConfirmed("2026-12", decSheet);
    expect(
      shouldAutoHidePortalMonth({
        monthKey: "2026-12",
        sheet: decSheet,
        confirmations: allDecConfirmed,
        now: new Date(2027, 0, 3, 9, 0)
      })
    ).toBe(true);

    // Visible portal months filtering & default picking
    const visibleOnNov2 = resolveVisiblePortalMonths({
      approvedMonthKeys: ["2026-11", "2026-10"],
      sheetsByMonth: { "2026-10": octSheet },
      confirmations: allOctConfirmed,
      now: new Date(2026, 10, 2, 12, 0)
    });
    expect(visibleOnNov2).toEqual(["2026-10", "2026-11"]);

    const visibleOnNov3 = resolveVisiblePortalMonths({
      approvedMonthKeys: ["2026-11", "2026-10"],
      sheetsByMonth: { "2026-10": octSheet },
      confirmations: allOctConfirmed,
      now: new Date(2026, 10, 3, 9, 0)
    });
    expect(visibleOnNov3).toEqual(["2026-11"]);
    expect(pickDefaultPortalMonth(visibleOnNov3, "2026-10", new Date(2026, 10, 3))).toBe("2026-11");
    expect(pickDefaultPortalMonth([], "2026-10", new Date(2026, 10, 3))).toBeNull();
  });
});
