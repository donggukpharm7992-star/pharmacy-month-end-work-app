import { describe, expect, it } from "vitest";
import {
  buildLeaveApplicationForms,
  buildStandaloneLeaveFormHtml,
  encodeLeaveReasonWithContact,
  filterVisibleLeaveForms,
  parseLeaveReasonAndContact
} from "./leaveForm";
import { ScheduleChangeRequest } from "./schedulePortal";
import { StaffAnnualLeaveRow } from "./workResult";

const SAMPLE_LEAVE_ROWS: StaffAnnualLeaveRow[] = [
  {
    no: 1,
    member: { id: "D:김서훈", role: "D", name: "김서훈" },
    hireDate: "2025-04-01",
    tenureLabel: "1년 8개월",
    stageLabel: "1년 이상 (15개 부여)",
    isNight: false,
    accruedDays: 26,
    adjustment: 0,
    priorUsedDays: 14,
    currentMonthUsedDays: 1,
    remainingDays: 11,
    note: ""
  },
  {
    no: 2,
    member: { id: "D:김지현", role: "D", name: "김지현" },
    hireDate: "2025-07-11",
    tenureLabel: "1년 5개월",
    stageLabel: "1년 이상 (15개 부여)",
    isNight: false,
    accruedDays: 26,
    adjustment: 0,
    priorUsedDays: 13.5,
    currentMonthUsedDays: 0.5,
    remainingDays: 12,
    note: ""
  }
];

const SAMPLE_REQUESTS: ScheduleChangeRequest[] = [
  {
    id: "req-1",
    monthKey: "2026-12",
    group: "staff",
    staffRole: "D",
    requesterName: "김서훈",
    dateKey: "2026-12-15",
    requestType: "annual",
    reason: encodeLeaveReasonWithContact("개인 사정", "010-1234-5678"),
    status: "approved",
    autoApproved: true,
    createdAt: "2026-12-10T09:00:00.000Z",
    decidedAt: "2026-12-10T09:00:00.000Z",
    createdByEmail: "shkim@example.com",
    createdByUid: "uid-1"
  },
  {
    id: "req-2",
    monthKey: "2026-12",
    group: "staff",
    staffRole: "D",
    requesterName: "김지현",
    dateKey: "2026-12-18",
    requestType: "half",
    reason: "병원 진료",
    status: "pending",
    createdAt: "2026-12-11T10:00:00.000Z",
    createdByEmail: "jhkim@example.com",
    createdByUid: "uid-2"
  },
  {
    id: "req-3",
    monthKey: "2026-12",
    group: "staff",
    staffRole: "D",
    requesterName: "김서훈",
    dateKey: "2026-12-20",
    requestType: "duty_swap",
    swapTargetName: "송현우",
    reason: "당직 교대",
    status: "approved",
    createdAt: "2026-12-11T11:00:00.000Z"
  }
];

describe("leaveForm domain", () => {
  it("encodes and parses reason with emergency contact cleanly", () => {
    const encoded = encodeLeaveReasonWithContact("가족 행사", "010-9999-8888");
    expect(encoded).toBe("가족 행사 [연락처: 010-9999-8888]");
    expect(parseLeaveReasonAndContact(encoded)).toEqual({
      reason: "가족 행사",
      emergencyContact: "010-9999-8888"
    });
  });

  it("builds leave application forms only for staff leave requests and populates leave counts", () => {
    const forms = buildLeaveApplicationForms({
      requests: SAMPLE_REQUESTS,
      leaveRows: SAMPLE_LEAVE_ROWS,
      monthKey: "2026-12"
    });

    expect(forms).toHaveLength(2);
    // sorted by requesterName (가나다순): 김서훈 -> 김지현
    expect(forms[0].requesterName).toBe("김서훈");
    expect(forms[0].daysCount).toBe(1);
    expect(forms[0].isApproved).toBe(true);
    expect(forms[0].hireDate).toBe("2025-04-01");
    expect(forms[0].totalLeave).toBe(12);
    expect(forms[0].usedLeave).toBe(1);
    expect(forms[0].remainingLeave).toBe(11);
    expect(forms[0].reason).toBe("개인 사정");
    expect(forms[0].emergencyContact).toBe("010-1234-5678");
    expect(forms[0].fileName).toBe("휴가원_2026-12-15_김서훈_연차.html");

    expect(forms[1].requesterName).toBe("김지현");
    expect(forms[1].daysCount).toBe(0.5);
    expect(forms[1].usedLeave).toBe(0.5);
    expect(forms[1].totalLeave).toBe(12);
    expect(forms[1].remainingLeave).toBe(11.5);
    expect(forms[1].isApproved).toBe(false);
  });

  it("restricts employee visibility to their own leave forms while admin sees all", () => {
    const forms = buildLeaveApplicationForms({
      requests: SAMPLE_REQUESTS,
      leaveRows: SAMPLE_LEAVE_ROWS,
      monthKey: "2026-12"
    });

    const adminVisible = filterVisibleLeaveForms({
      forms,
      isAdmin: true,
      firebaseReady: true,
      authUserEmail: "admin@example.com"
    });
    expect(adminVisible).toHaveLength(2);

    const selfVisible = filterVisibleLeaveForms({
      forms,
      isAdmin: false,
      firebaseReady: true,
      authUserEmail: "shkim@example.com",
      authUserUid: "uid-1",
      mappedMemberId: "D:김서훈",
      mappedMemberName: "김서훈"
    });
    expect(selfVisible).toHaveLength(1);
    expect(selfVisible[0].requesterName).toBe("김서훈");

    const anonVisible = filterVisibleLeaveForms({
      forms,
      isAdmin: false,
      firebaseReady: true
    });
    expect(anonVisible).toHaveLength(0);
  });

  it("embeds stamp in standalone HTML only when approved", () => {
    const forms = buildLeaveApplicationForms({
      requests: SAMPLE_REQUESTS,
      leaveRows: SAMPLE_LEAVE_ROWS,
      monthKey: "2026-12"
    });
    const approvedHtml = buildStandaloneLeaveFormHtml(forms[0], "data:image/png;base64,AAA");
    expect(approvedHtml).toContain("data:image/png;base64,AAA");
    expect(approvedHtml).toContain("(주) 유니에스 대표이사");

    const pendingHtml = buildStandaloneLeaveFormHtml(forms[1], "data:image/png;base64,AAA");
    expect(pendingHtml).not.toContain("data:image/png;base64,AAA");
  });

  it("preserves negative remaining leave instead of clamping to 0", () => {
    const negativeRow: StaffAnnualLeaveRow = {
      ...SAMPLE_LEAVE_ROWS[0],
      remainingDays: -0.5
    };
    const forms = buildLeaveApplicationForms({
      requests: [SAMPLE_REQUESTS[0]],
      leaveRows: [negativeRow],
      monthKey: "2026-12"
    });
    expect(forms[0].totalLeave).toBe(0.5);
    expect(forms[0].usedLeave).toBe(1);
    expect(forms[0].remainingLeave).toBe(-0.5);
  });
});
