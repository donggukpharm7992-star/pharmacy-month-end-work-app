import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions, defaultWeekendStaff } from "./schedule";
import {
  buildAnnualLeaveRows,
  buildStaffWorkResultSheet,
  calculateAnnualLeaveEntitlement,
  calculateNightSettlement,
  staffMemberId,
  workResultCellKey
} from "./workResult";

describe("calculateNightSettlement", () => {
  it("matches the hospital night staff settlement formula (11h per N + prev carryover, ceil / 8)", () => {
    // 2025년 1월 이율경: N 16일 -> 176h, 전월이월 -7 -> 합계 169 -> ceil(169/8) = 22일, 부족 -7
    expect(calculateNightSettlement(16, -7, 0)).toEqual({
      nightCount: 16,
      workHours: 176,
      prevCarryover: -7,
      overtimeHours: 0,
      totalHours: 169,
      calculatedWorkDays: 22,
      shortageHours: -7
    });

    // 2025년 2월 이율경: N 11일 -> 121h, 전월이월 -7 -> 합계 114 -> ceil(114/8) = 15일, 부족 -6
    expect(calculateNightSettlement(11, -7, 0)).toEqual({
      nightCount: 11,
      workHours: 121,
      prevCarryover: -7,
      overtimeHours: 0,
      totalHours: 114,
      calculatedWorkDays: 15,
      shortageHours: -6
    });

    // 2025년 2월 채송아: N 1일 -> 11h, 연장 24h -> 합계 35 -> ceil(35/8) = 5일, 부족 -5
    expect(calculateNightSettlement(1, 0, 24)).toEqual({
      nightCount: 1,
      workHours: 11,
      prevCarryover: 0,
      overtimeHours: 24,
      totalHours: 35,
      calculatedWorkDays: 5,
      shortageHours: -5
    });

    // 2025년 3월 채송아: N 15일 -> 165h, 전월이월 -5 -> 합계 160 -> ceil(160/8) = 20일, 부족 0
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
  it("accrues 1 day per completed month under 1 year, then 15 days at 1 year (26 total over 2 years)", () => {
    // 입사 2025-03-10 -> 2025-03말: 0개월 -> 0개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2025, 3).accruedDays).toBe(0);
    // 2025-04말: 1개월 -> 1개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2025, 4).accruedDays).toBe(1);
    // 2026-02말: 11개월 -> 11개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2026, 2).accruedDays).toBe(11);
    // 2026-03말: 만 1년(12개월) -> 11 + 15 = 26개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2026, 3).accruedDays).toBe(26);
    // 2027-02말: 23개월(2년 이내) -> 26개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2027, 2).accruedDays).toBe(26);
    // 2027-03말: 만 2년(24개월, 3년차 시작) -> 15개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2027, 3).accruedDays).toBe(15);
    // 2028-03말: 만 3년(36개월, 4년차 시작) -> 16개
    expect(calculateAnnualLeaveEntitlement("2025-03-10", 2028, 3).accruedDays).toBe(16);
  });
});

describe("buildStaffWorkResultSheet and buildAnnualLeaveRows", () => {
  it("links night staff and day staff from schedule, applies edits, and deducts annual/half leave", () => {
    const schedule = buildMonthSchedule(2026, 9, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: defaultWeekendStaff
    });

    const targetDayStaffId = staffMemberId("D", defaultWeekendStaff[0]);
    const sheet = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: defaultWeekendStaff,
      monthEdits: {
        cells: {
          [workResultCellKey(targetDayStaffId, 1)]: "연",
          [workResultCellKey(targetDayStaffId, 2)]: "반"
        },
        nightOverrides: {}
      }
    });

    expect(sheet.rows.filter((r) => r.member.role === "N").length).toBe(6);
    expect(sheet.rows.filter((r) => r.member.role === "D").length).toBe(defaultWeekendStaff.length);

    const dayRow = sheet.rows.find((r) => r.member.id === targetDayStaffId)!;
    expect(dayRow.summary.annual).toBe(1);
    expect(dayRow.summary.half).toBe(1);
    expect(dayRow.summary.total).toBe(30);

    const leaveRows = buildAnnualLeaveRows({
      sheet,
      profiles: {
        [targetDayStaffId]: { hireDate: "2025-08-01", adjustment: 0 }
      },
      workResultByMonth: {
        "2026-08": {
          cells: {
            [workResultCellKey(targetDayStaffId, 3)]: "연",
            [workResultCellKey(targetDayStaffId, 4)]: "연"
          },
          nightOverrides: {}
        }
      }
    });

    const targetLeave = leaveRows.find((r) => r.member.id === targetDayStaffId)!;
    expect(targetLeave.accruedDays).toBe(26);
    expect(targetLeave.priorUsedDays).toBe(2);
    expect(targetLeave.currentMonthUsedDays).toBe(1.5);
    expect(targetLeave.remainingDays).toBe(22.5);
  });
});
