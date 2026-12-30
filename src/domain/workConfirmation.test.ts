import { describe, expect, it } from "vitest";
import { buildMonthSchedule, defaultNightStaffPositions } from "./schedule";
import {
  buildStaffWorkResultSheet,
  DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
  staffMemberId,
  workResultCellKey
} from "./workResult";
import {
  computeRowConfirmationHash,
  confirmationDocId,
  findEmailByMemberId,
  findMappingByEmail,
  resolveRowConfirmationStatus,
  StaffEmailMapping,
  StaffWorkConfirmation
} from "./workConfirmation";

describe("workConfirmation", () => {
  it("computes deterministic hash and switches to needs_reconfirm when row changes", () => {
    const schedule = buildMonthSchedule(2026, 12, {
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김서훈", "김동희"]
    });
    const memberId = staffMemberId("D", "김서훈");

    const sheetBefore = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김서훈", "김동희"],
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });
    const rowBefore = sheetBefore.rows.find((r) => r.member.id === memberId)!;
    const hashBefore = computeRowConfirmationHash(rowBefore);

    const confirmation: StaffWorkConfirmation = {
      id: confirmationDocId("2026-12", memberId),
      monthKey: "2026-12",
      memberId,
      memberName: "김서훈",
      confirmedByEmail: "seohoon@gmail.com",
      confirmedByName: "김서훈",
      confirmedByUid: "uid-1",
      confirmedAt: "2026-12-30T06:00:00.000Z",
      snapshotHash: hashBefore
    };

    expect(resolveRowConfirmationStatus(rowBefore, undefined).state).toBe("unconfirmed");
    expect(resolveRowConfirmationStatus(rowBefore, confirmation).state).toBe("confirmed");

    // 관리자가 12월 10일을 연차로 수정하면 해시가 달라져 재확인 필요 상태로 전환
    const sheetAfter = buildStaffWorkResultSheet({
      schedule,
      scheduleCellEdits: {},
      nightStaffPositions: defaultNightStaffPositions,
      weekendStaff: ["김서훈", "김동희"],
      monthEdits: {
        cells: { [workResultCellKey(memberId, 10)]: "연" },
        nightOverrides: {}
      },
      profiles: DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
    });
    const rowAfter = sheetAfter.rows.find((r) => r.member.id === memberId)!;

    expect(computeRowConfirmationHash(rowAfter)).not.toBe(hashBefore);
    expect(resolveRowConfirmationStatus(rowAfter, confirmation).state).toBe("needs_reconfirm");
  });

  it("maps Google email to staff memberId case-insensitively", () => {
    const mappings: Record<string, StaffEmailMapping> = {
      "seohoon@gmail.com": {
        email: "seohoon@gmail.com",
        memberId: "D:김서훈",
        memberName: "김서훈",
        role: "D",
        linkedAt: "2026-12-30T00:00:00Z"
      }
    };

    expect(findMappingByEmail(mappings, "  SeoHoon@Gmail.com ")?.memberId).toBe("D:김서훈");
    expect(findEmailByMemberId(mappings, "D:김서훈")).toBe("seohoon@gmail.com");
  });
});
