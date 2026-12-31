import { MonthSchedule, ScheduleDay } from "./schedule";
import {
  AttendanceCode,
  MonthWorkResultEdits,
  StaffWorkResultSheet,
  StaffWorkRole,
  staffMemberId,
  workResultCellKey,
  workResultMonthKey
} from "./workResult";

export type PortalRequesterGroup = "staff" | "pharmacist";

export type PortalRequestType =
  | "annual"
  | "half"
  | "duty_assign"
  | "duty_swap"
  | "night_change"
  | "training"
  | "sick"
  | "official"
  | "off";

export type PortalRequestStatus = "pending" | "approved" | "rejected";

export type ScheduleChangeRequest = {
  id: string;
  monthKey: string; // YYYY-MM
  group: PortalRequesterGroup;
  staffRole?: StaffWorkRole; // "N" | "D" for staff
  requesterName: string;
  swapTargetName?: string;
  dateKey: string; // YYYY-MM-DD
  requestType: PortalRequestType;
  reason: string;
  status: PortalRequestStatus;
  autoApproved?: boolean;
  createdAt: string;
  decidedAt?: string;
};

export const PORTAL_REQUEST_TYPE_LABELS: Record<PortalRequestType, string> = {
  annual: "연차 (연)",
  half: "반차 (반)",
  duty_assign: "당직 입력 (HD)",
  duty_swap: "당직 교대 (HD ↔ off)",
  night_change: "나이트 변경 (N)",
  training: "신입 교육 / 근무 (o)",
  sick: "병가 (병)",
  official: "공가 (공)",
  off: "휴무 변경 (off)"
};

export function requestTypeToAttendanceCode(type: PortalRequestType): AttendanceCode {
  switch (type) {
    case "annual":
      return "연";
    case "half":
      return "반";
    case "duty_assign":
    case "duty_swap":
      return "HD";
    case "night_change":
      return "N";
    case "training":
      return "o";
    case "sick":
      return "병";
    case "official":
      return "공";
    case "off":
      return "off";
  }
}

export function buildMonthlyPortalUrl(
  baseHref: string,
  year: number,
  month: number
): string {
  const url = new URL(baseHref);
  url.search = "";
  url.hash = "";
  url.searchParams.set("mode", "portal");
  url.searchParams.set("month", workResultMonthKey(year, month));
  return url.toString();
}

export function parsePortalParams(search: string): {
  isPortal: boolean;
  year?: number;
  month?: number;
} {
  const params = new URLSearchParams(search);
  const isPortal = params.get("mode") === "portal";
  const monthParam = params.get("month");
  if (monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
    const [year, month] = monthParam.split("-").map(Number);
    return { isPortal, year, month };
  }
  return { isPortal };
}

export function applyApprovedStaffRequestToMonthEdits(
  current: MonthWorkResultEdits,
  request: ScheduleChangeRequest
): MonthWorkResultEdits {
  if (request.group !== "staff") return current;
  const day = Number(request.dateKey.split("-")[2]);
  if (!Number.isInteger(day) || day < 1 || day > 31) return current;

  const role: StaffWorkRole =
    request.staffRole ?? (request.requestType === "night_change" ? "N" : "D");
  const requesterId = staffMemberId(role, request.requesterName);
  const code = requestTypeToAttendanceCode(request.requestType);

  const nextCells: Record<string, string> = {
    ...current.cells,
    [workResultCellKey(requesterId, day)]: code
  };

  // 당직 교대 또는 나이트 교대 시 상대방 셀도 자동 반영
  if (request.swapTargetName && request.swapTargetName.trim()) {
    const targetId = staffMemberId(role, request.swapTargetName.trim());
    if (request.requestType === "duty_swap") {
      nextCells[workResultCellKey(targetId, day)] = "off";
    } else if (request.requestType === "night_change") {
      nextCells[workResultCellKey(targetId, day)] = "";
    }
  }

  // 특이사항 메모에 승인 내역 자동 추가 (공가/신입교육/교대 등)
  const monthDayLabel = `${Number(request.dateKey.split("-")[1])}/${day}`;
  const memoLineParts = [
    `${monthDayLabel} ${request.requesterName} ${PORTAL_REQUEST_TYPE_LABELS[request.requestType]}`
  ];
  if (request.swapTargetName?.trim()) {
    memoLineParts.push(`(교대: ${request.swapTargetName.trim()})`);
  }
  if (request.reason.trim()) {
    memoLineParts.push(`- ${request.reason.trim()}`);
  }
  const memoLine = memoLineParts.join(" ");

  const existingNote = (current.note ?? "").trim();
  const shouldAppendNote =
    request.requestType === "training" ||
    request.requestType === "official" ||
    request.requestType === "duty_swap" ||
    Boolean(request.reason.trim());

  const nextNote =
    shouldAppendNote && !existingNote.includes(memoLine)
      ? existingNote
        ? `${existingNote}\n${memoLine}`
        : memoLine
      : current.note ?? "";

  return {
    ...current,
    cells: nextCells,
    note: nextNote
  };
}

export function isLeaveBlockedDay(day: ScheduleDay | undefined): {
  blocked: boolean;
  titles: string[];
} {
  if (!day) return { blocked: false, titles: [] };
  const titles = day.events
    .map((e) => e.title)
    .filter((title) => title.includes("휴가금지"));
  return { blocked: titles.length > 0, titles };
}

export type LeaveApprovalEvaluation = {
  isLeaveType: boolean;
  isBlockedDay: boolean;
  blockedTitles: string[];
  existingAnnualCount: number;
  existingHalfCount: number;
  decision: "auto_approve" | "manual_approval";
  summary: string;
};

/**
 * 휴가(연차/반차) 신청에 대해:
 * - 업무 달력상 '휴가금지' 일정이 있는 날: 자동 승인 불가 (사유 입력 시 관리자 수동 승인만 허용)
 * - 일반 날: 해당일 기존 승인된 연차 < 1명(연차 신청 시) 또는 반차 < 1명(반차 신청 시)이면 자동 승인
 * - 기본 인원(연차 1명 / 반차 1명)을 초과하면 관리자 수동 승인
 */
export function evaluatePortalRequestApproval(options: {
  schedule: MonthSchedule;
  workResultSheet: StaffWorkResultSheet;
  requests: ScheduleChangeRequest[];
  dateKey: string;
  requestType: PortalRequestType;
  group: PortalRequesterGroup;
  requesterName?: string;
}): LeaveApprovalEvaluation {
  const {
    schedule,
    workResultSheet,
    requests,
    dateKey,
    requestType,
    group,
    requesterName = ""
  } = options;

  const dayObj = schedule.days.find((d) => d.dateKey === dateKey);
  const { blocked: isBlockedDay, titles: blockedTitles } = isLeaveBlockedDay(dayObj);
  const isLeaveType = requestType === "annual" || requestType === "half";

  const dayNum = Number(dateKey.split("-")[2]);
  const annualNames = new Set<string>();
  const halfNames = new Set<string>();

  if (group === "staff" && Number.isInteger(dayNum) && dayNum >= 1) {
    for (const row of workResultSheet.rows) {
      const code = row.days[dayNum - 1];
      if (code === "연") annualNames.add(row.member.name);
      else if (code === "반") halfNames.add(row.member.name);
    }
  }

  for (const req of requests) {
    if (req.status !== "approved" || req.group !== group || req.dateKey !== dateKey) continue;
    if (req.requestType === "annual") annualNames.add(req.requesterName);
    else if (req.requestType === "half") halfNames.add(req.requesterName);
  }

  // 본인이 이미 같은 날 신청한 경우는 중복 카운트 제외
  const trimmedRequester = requesterName.trim();
  if (trimmedRequester) {
    annualNames.delete(trimmedRequester);
    halfNames.delete(trimmedRequester);
  }

  const existingAnnualCount = annualNames.size;
  const existingHalfCount = halfNames.size;

  if (!isLeaveType) {
    return {
      isLeaveType: false,
      isBlockedDay,
      blockedTitles,
      existingAnnualCount,
      existingHalfCount,
      decision: "manual_approval",
      summary: "당직·근무 변경 신청은 관리자 승인 후 반영됩니다."
    };
  }

  if (isBlockedDay) {
    return {
      isLeaveType: true,
      isBlockedDay: true,
      blockedTitles,
      existingAnnualCount,
      existingHalfCount,
      decision: "manual_approval",
      summary: `휴가 금지일(${blockedTitles.join(", ")})입니다. 기본 신청이 제한되며 사유 입력 시 관리자 수동 승인만 가능합니다.`
    };
  }

  if (requestType === "annual") {
    if (existingAnnualCount < 1) {
      return {
        isLeaveType: true,
        isBlockedDay: false,
        blockedTitles: [],
        existingAnnualCount,
        existingHalfCount,
        decision: "auto_approve",
        summary: "해당일 연차 1명 이내 기준 충족 → 즉시 자동 승인 및 결과표 반영"
      };
    }
    return {
      isLeaveType: true,
      isBlockedDay: false,
      blockedTitles: [],
      existingAnnualCount,
      existingHalfCount,
      decision: "manual_approval",
      summary: `해당일 이미 연차 ${existingAnnualCount}명 배정됨 (기본 1명 초과) → 관리자 수동 승인 필요`
    };
  }

  if (existingHalfCount < 1) {
    return {
      isLeaveType: true,
      isBlockedDay: false,
      blockedTitles: [],
      existingAnnualCount,
      existingHalfCount,
      decision: "auto_approve",
      summary: "해당일 반차 1명 이내 기준 충족 → 즉시 자동 승인 및 결과표 반영"
    };
  }
  return {
    isLeaveType: true,
    isBlockedDay: false,
    blockedTitles: [],
    existingAnnualCount,
    existingHalfCount,
    decision: "manual_approval",
    summary: `해당일 이미 반차 ${existingHalfCount}명 배정됨 (기본 1명 초과) → 관리자 수동 승인 필요`
  };
}

export type DailyPortalOverlay = {
  annualNames: string[];
  halfNames: string[];
  dutyChangesByRowId: Record<string, string[]>;
};

/**
 * 포털 근무표 각 날짜 셀에 표시할:
 * 1) 당직/나이트 수정 인원 (원 당직 하단 파란색 표기용)
 * 2) 해당일 연차 · 반차 인원 (일별 하단 행 표기용)
 */
export function buildDailyPortalOverlay(
  schedule: MonthSchedule,
  workResultSheet: StaffWorkResultSheet,
  requests: ScheduleChangeRequest[]
): Record<string, DailyPortalOverlay> {
  const monthKey = workResultMonthKey(schedule.year, schedule.month);
  const result: Record<string, DailyPortalOverlay> = {};

  for (const day of schedule.days) {
    const annualSet = new Set<string>();
    const halfSet = new Set<string>();
    const dutyChangesByRowId: Record<string, string[]> = {};

    for (const row of workResultSheet.rows) {
      const code = row.days[day.day - 1];
      if (code === "연") annualSet.add(row.member.name);
      else if (code === "반") halfSet.add(row.member.name);
    }

    const dayReqs = requests.filter(
      (r) => r.monthKey === monthKey && r.dateKey === day.dateKey && r.status === "approved"
    );

    const pushDuty = (rowId: string, label: string) => {
      if (!dutyChangesByRowId[rowId]) dutyChangesByRowId[rowId] = [];
      if (!dutyChangesByRowId[rowId].includes(label)) {
        dutyChangesByRowId[rowId].push(label);
      }
    };

    for (const req of dayReqs) {
      if (req.requestType === "annual") {
        annualSet.add(req.requesterName);
      } else if (req.requestType === "half") {
        halfSet.add(req.requesterName);
      } else if (req.requestType === "night_change") {
        const targetRow = req.group === "pharmacist" ? "nightPharmacists" : "nightStaff";
        const label = req.swapTargetName
          ? `${req.requesterName} (↔${req.swapTargetName})`
          : `${req.requesterName} (변경)`;
        pushDuty(targetRow, label);
      } else if (req.requestType === "duty_assign" || req.requestType === "duty_swap") {
        let targetRow = "lowerMorningStaff";
        if (req.group === "pharmacist") {
          targetRow = "dayPharmacists";
        } else {
          targetRow = day.weekday === 6 ? "morningStaff" : "lowerMorningStaff";
        }
        const label = req.swapTargetName
          ? `${req.requesterName} (↔${req.swapTargetName})`
          : `${req.requesterName} (당직)`;
        pushDuty(targetRow, label);
      }
    }

    result[day.dateKey] = {
      annualNames: Array.from(annualSet),
      halfNames: Array.from(halfSet),
      dutyChangesByRowId
    };
  }

  return result;
}

export function encodeRequestTransferCode(request: ScheduleChangeRequest): string {
  const payload = JSON.stringify(request);
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function decodeRequestTransferCode(code: string): ScheduleChangeRequest | null {
  try {
    const binary = atob(code.trim());
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ScheduleChangeRequest>;
    if (
      !parsed ||
      typeof parsed.id !== "string" ||
      typeof parsed.monthKey !== "string" ||
      typeof parsed.requesterName !== "string" ||
      typeof parsed.dateKey !== "string" ||
      typeof parsed.requestType !== "string"
    ) {
      return null;
    }
    return {
      id: parsed.id,
      monthKey: parsed.monthKey,
      group: parsed.group === "pharmacist" ? "pharmacist" : "staff",
      staffRole: parsed.staffRole === "N" ? "N" : parsed.staffRole === "D" ? "D" : undefined,
      requesterName: parsed.requesterName,
      swapTargetName: parsed.swapTargetName,
      dateKey: parsed.dateKey,
      requestType: parsed.requestType as PortalRequestType,
      reason: parsed.reason ?? "",
      status: "pending",
      createdAt: parsed.createdAt ?? new Date().toISOString()
    };
  } catch {
    return null;
  }
}
