import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions, defaultWeekendStaff } from "./schedule";
import {
  buildAnnualLeaveRows,
  buildStaffWorkResultSheet,
  calculateAnnualLeaveEntitlement,
  calculateNightSettlement,
  DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
  resolveNightPrevCarryoverChain,
  staffMemberId,
  workResultCellKey
} from "./workResult";

describe("calculateNightSettlement", () => {
  it("matches the hospital night staff settlement formula (11h per N + prev carryover, ceil / 8)", () => {
    expect(calculateNightSettlement(16, -7, 0)).toEqual({
      nightCount: 16,
      workHours: 176,
      prevCarryover: -7,
      overtimeHours: 0,
      totalHours: 169,
      calculatedWorkDays: 22,
      shortageHours: -7
    });

    expect(calculateNightSettlement(11, -7, 0)).toEqual({
      nightCount: 11,
      workHours: 121,
      prevCarryover: -7,
      overtimeHours: 0,
      totalHours: 114,
      calculatedWorkDays: 15,
      shortageHours: -6
    });

    expect(calculateNightSettlement(1, 0, 24)).toEqual({
      nightCount: 1,
      workHours: 11,
      prevCarryover: 0,
      overtimeHours: 24,
      totalHours: 35,
      calculatedWorkDays: 5,
      shortageHours: -5
    });

    expect(calculateNightSettlement(15, -5, 0)).toEqual({
      nightCount: 15,
      workHours: 165,
      prevCarryover: -5,
      overtimeHours: 0,
      totalHours: 160,
      calculatedWorkDays: 20,
      shortageHours: 0
    });
  });
});

describe("calculateAnnualLeaveEntitlement", () => {
  it("accrues 1 day per completed month under 1 year, then 15 days at 1 year (26 total, no further accrual until resignation)", () => {
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2025, 3).accruedDays).toBe(0);
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2025, 4).accruedDays).toBe(1);
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2026, 2).accruedDays).toBe(11);
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2026, 3).accruedDays).toBe(26);
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2027, 2).accruedDays).toBe(26);
    // 2년 이후에도 추가 연차 발생 없음 (총 26개 유지)
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2027, 3).accruedDays).toBe(26);
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2028, 3).accruedDays).toBe(26);
  });
});

describe("buildStaffWorkResultSheet, annual leave baseline, sorting, and carryover chaining", () => {
  it("uses o/off/HD/N codes, sorts by earliest hire date, leaves N annual leave blank, and applies Nov baseline", () => {
    const schedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김동희", "박종연", "김지은", "김지현", "송현우", "김서훈", "박현미", "황경은"]
    });

    const kimSeohoonId = staffMemberId("D", "김서훈");
    const songHyunwooId = staffMemberId("D", "송현우");
    const kimJieunId = staffMemberId("D", "김지은");

    const sheet = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김동희", "박종연", "김지은", "김지현", "송현우", "김서훈", "박현미", "황경은"],
      monthEdits: {
        cells: {
          [workResultCellKey(kimSeohoonId, 1)]: "연",
          [workResultCellKey(kimSeohoonId, 2)]: "반"
        },
        nightOverrides: {}
      },
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    // D 그룹 내 입사일 가장 빠른 김서훈(2025-04-01)이 첫 번째 D 직원이어야 함
    const dayRows = sheet.rows.filter((r) => r.member.role === "D");
    expect(dayRows[0].member.name).toBe("김서훈");
    expect(dayRows[dayRows.length - 1].member.name).toBe("황경은");

    // 평일 근무는 소문자 o 표기
    const weekdaySample = dayRows[1].days.find((code) => code === "o");
    expect(weekdaySample).toBe("o");

    const leaveRows = buildAnnualLeaveRows({
      sheet,
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
      workResultByMonth: {}
    });

    // 전체 연차 현황도 입사일 빠른 순 (김서훈 2025-04-01 -> 고우리 2025-07-02 -> ...)
    expect(leaveRows[0].member.name).toBe("김서훈");
    expect(leaveRows[1].member.name).toBe("고우리");

    // N(나이트) 직원은 연차 수치 미표시(null)
    expect(leaveRows[1].isNight).toBe(true);
    expect(leaveRows[1].remainingDays).toBeNull();

    // 김서훈(2025-04-01): 11월 잔여 12.0, 12월 추가발생 0, 12월 사용 1.5 -> 잔여 10.5
    const kimSeohoonLeave = leaveRows.find((r) => r.member.id === kimSeohoonId)!;
    expect(kimSeohoonLeave.currentMonthUsedDays).toBe(1.5);
    expect(kimSeohoonLeave.remainingDays).toBe(10.5);

    // 송현우(2025-12-19): 11월 잔여 3.0, 12월 만1년(+15 발생), 12월 사용 0 -> 잔여 18.0
    const songLeave = leaveRows.find((r) => r.member.id === songHyunwooId)!;
    expect(songLeave.accruedDays).toBe(26);
    expect(songLeave.remainingDays).toBe(18);

    // 김지은(2026-06-26): 11월 잔여 2.0, 12월 1개월 추가(+1 발생), 12월 사용 0 -> 잔여 3.0
    const jieunLeave = leaveRows.find((r) => r.member.id === kimJieunId)!;
    expect(jieunLeave.accruedDays).toBe(6);
    expect(jieunLeave.remainingDays).toBe(3);
  });

  it("chains night shortage hours automatically from Nov 2026 -> Dec 2026 -> Jan 2027", () => {
    const buildForMonth = (y: number, m: number) =>
      buildMonthSchedule(y, m, {
        nightStaffPositions: defaultNightStaffPositions,
        weekendStaff: defaultWeekendStaff
      });

    const decCarryovers = resolveNightPrevCarryoverChain({
      targetYear: 2026,
      targetMonth: 12,
      buildScheduleForMonth: buildForMonth,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: defaultWeekendStaff,
      workResultByMonth: {},
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    // 2026-11 마감 부족시간이 2026-12 전월이월로 바로 연결됨
    expect(decCarryovers["N:고우리"]).toBe(-1);
    expect(decCarryovers["N:이현주"]).toBe(-4);
    expect(decCarryovers["N:이율경"]).toBe(-3);

    const decSheet = buildStaffWorkResultSheet({
      schedule: buildForMonth(2026, 12),
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: defaultWeekendStaff,
      prevCarryoverByMemberId: decCarryovers,
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    const janCarryovers = resolveNightPrevCarryoverChain({
      targetYear: 2027,
      targetMonth: 1,
      buildScheduleForMonth: buildForMonth,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: defaultWeekendStaff,
      workResultByMonth: {},
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    const gowooriDecShortage = decSheet.rows.find((r) => r.member.id === "N:고우리")!.nightSettlement!
      .shortageHours;
    expect(janCarryovers["N:고우리"]).toBe(gowooriDecShortage);
  });

  it("places newly added staff at the bottom and marks days before hireDate as off", () => {
    const weekendWithNew = ["김서훈", "신규직원"];
    const schedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: weekendWithNew
    });

    const newMemberId = staffMemberId("D", "신규직원");
    const profiles = {
      ...DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
      [newMemberId]: { hireDate: "2026-12-15" }
    };

    const sheet = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: weekendWithNew,
      profiles
    });

    const newRow = sheet.rows.find((r) => r.member.id === newMemberId)!;
    // 1일~14일은 모두 off
    for (let d = 0; d < 14; d += 1) {
      expect(newRow.days[d]).toBe("off");
    }
    // 2026-12-15(화)부터 평일 근무 'o'
    expect(newRow.days[14]).toBe("o");

    const leaveRows = buildAnnualLeaveRows({
      sheet,
      profiles,
      workResultByMonth: {}
    });
    const datedLeaveRows = leaveRows.filter((r) => r.hireDate !== "");
    expect(datedLeaveRows[datedLeaveRows.length - 1].member.name).toBe("신규직원");
  });

  it("flags 2-month and 11-month tenure milestones within 7 days before target date", () => {
    const scheduleDec = buildMonthSchedule(2026, 12, {
      nightStaffPositions: [["이율경", "고우리"], ["이진명", "신혜경"], ["이현주", "현경아"]],
      weekendStaff: ["김서훈", "송현우", "박현미"]
    });
    const sheetDec = buildStaffWorkResultSheet({
      schedule: scheduleDec,
      scheduleCellEdits: {},
      nightStaffPositions: [["이율경", "고우리"], ["이진명", "신혜경"], ["이현주", "현경아"]],
      weekendStaff: ["김서훈", "송현우", "박현미"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });

    // 오늘 = 2026-12-30 기준: 이진명(2026-11-04)의 2개월 시점은 2027-01-04 (D-5 -> 알림 대상!)
    const leaveOnDec30 = buildAnnualLeaveRows({
      sheet: sheetDec,
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
      workResultByMonth: {},
      today: new Date(2026, 11, 30)
    });
    const jinmyung = leaveOnDec30.find((r) => r.member.name === "이진명")!;
    expect(jinmyung.milestoneAlert).toBe("month2");
    expect(jinmyung.milestoneDaysLeft).toBe(5);
    expect(jinmyung.milestoneTargetDate).toBe("2027-01-04");

    // 오늘 = 2026-11-14 기준: 송현우(2025-12-19)의 11개월 시점은 2026-11-19 (D-5 -> 알림 대상!)
    const leaveOnNov14 = buildAnnualLeaveRows({
      sheet: sheetDec,
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
      workResultByMonth: {},
      today: new Date(2026, 10, 14)
    });
    const hyunwoo = leaveOnNov14.find((r) => r.member.name === "송현우")!;
    expect(hyunwoo.milestoneAlert).toBe("month11");
    expect(hyunwoo.milestoneDaysLeft).toBe(5);
    expect(hyunwoo.milestoneTargetDate).toBe("2026-11-19");

    // 8일 전(2026-11-11)에는 아직 알림 미표시
    const leaveOnNov11 = buildAnnualLeaveRows({
      sheet: sheetDec,
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
      workResultByMonth: {},
      today: new Date(2026, 10, 11)
    });
    expect(leaveOnNov11.find((r) => r.member.name === "송현우")?.milestoneAlert).toBeUndefined();
  });
});
