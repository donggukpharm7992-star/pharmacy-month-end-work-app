import { getHolidayName, toDateKey } from "./calendar";
import { MonthSchedule, ScheduleDay } from "./schedule";
import {
  AttendanceCode,
  calculateNightSettlement,
  DailyHeadcount,
  MonthWorkResultEdits,
  StaffWorkResultSheet,
  StaffWorkRole,
  staffMemberId,
  summarizeAttendanceCodes,
  workResultCellKey,
  workResultMonthKey
} from "./workResult";

export type PortalRequesterGroup = "staff" | "pharmacist";

export type PortalRequestType =
  | "annual"
  | "half"
  | "leave_cancel"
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
  approvedByName?: string;
  createdAt: string;
  decidedAt?: string;
};

export const PORTAL_REQUEST_TYPE_LABELS: Record<PortalRequestType, string> = {
  annual: "연차 (연)",
  half: "반차 (반)",
  leave_cancel: "휴가 취소",
  duty_assign: "당직 입력 (HD)",
  duty_swap: "당직 교대 (HD ↔ off)",
  night_change: "나이트 변경 (N)",
  training: "신입 교육 / 근무 (o)",
  sick: "병가 (병)",
  official: "공가 (공)",
  off: "휴무 변경 (off)"
};

export function isWithinAutoApproveHours(now: Date = new Date()): boolean {
  const day = now.getDay();
  if (day === 0 || day === 6) return false;
  if (getHolidayName(toDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate()))) {
    return false;
  }
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 8 * 60 && minutes <= 17 * 60;
}

export function requestTypeToAttendanceCode(type: PortalRequestType): AttendanceCode {
  switch (type) {
    case "annual":
      return "연";
    case "half":
      return "반";
    case "leave_cancel":
      return "o";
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
  _year?: number,
  _month?: number
): string {
  const url = new URL(baseHref);
  url.search = "";
  url.hash = "";
  const normalizedPath = url.pathname
    .replace(/\/index\.html$/i, "/")
    .replace(/\/p\/?$/i, "/");
  url.pathname = normalizedPath.endsWith("/")
    ? `${normalizedPath}p/`
    : `${normalizedPath}/p/`;
  return url.toString();
}

export function parsePortalParams(
  search: string,
  pathname: string = ""
): {
  isPortal: boolean;
  year?: number;
  month?: number;
} {
  const params = new URLSearchParams(search);
  const isPortalPath = /\/p(?:\/(?:index\.html)?)?$/i.test(pathname);
  const isPortal = isPortalPath || params.get("mode") === "portal";
  const monthParam = params.get("month");
  if (monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
    const [year, month] = monthParam.split("-").map(Number);
    return { isPortal, year, month };
  }
  return { isPortal };
}

export function applyApprovedStaffRequestToMonthEdits(
  current: MonthWorkResultEdits,
  request: ScheduleChangeRequest,
  schedule?: MonthSchedule,
  scheduleCellEdits?: Record<string, string>
): MonthWorkResultEdits {
  if (request.group !== "staff") return current;
  const day = Number(request.dateKey.split("-")[2]);
  if (!Number.isInteger(day) || day < 1 || day > 31) return current;

  const role: StaffWorkRole =
    request.staffRole ?? (request.requestType === "night_change" ? "N" : "D");
  const reqName = request.requesterName.trim();
  const swapName = request.swapTargetName?.trim() ?? "";
  const requesterId = staffMemberId(role, reqName);
  const code = requestTypeToAttendanceCode(request.requestType);

  const nextCells: Record<string, string> = { ...current.cells };

  // 휴가 취소: 해당 날짜의 휴가 입력을 제거하여 원래 근무표(평일 o / 휴일 off / 나이트 N)로 복원
  if (request.requestType === "leave_cancel") {
    delete nextCells[workResultCellKey(requesterId, day)];
  } else if (swapName && (request.requestType === "duty_swap" || request.requestType === "night_change")) {
    const targetId = staffMemberId(role, swapName);
    let requesterIsOriginal = false;
    if (schedule) {
      const dayObj = schedule.days.find((d) => d.dateKey === request.dateKey);
      if (dayObj) {
        const originalNames =
          request.requestType === "night_change"
            ? getOriginalNamesForRow(dayObj, "nightStaff", scheduleCellEdits)
            : [
                ...getOriginalNamesForRow(dayObj, "morningStaff", scheduleCellEdits),
                ...getOriginalNamesForRow(dayObj, "lowerMorningStaff", scheduleCellEdits)
              ];
        if (originalNames.includes(reqName) && !originalNames.includes(swapName)) {
          requesterIsOriginal = true;
        }
      }
    }

    if (requesterIsOriginal) {
      // 원래 배정자(reqName)가 대신할 사람(swapName)을 지정한 경우: reqName -> off/빈칸, swapName -> HD/N
      nextCells[workResultCellKey(requesterId, day)] =
        request.requestType === "duty_swap" ? "off" : "";
      nextCells[workResultCellKey(targetId, day)] = code;
    } else {
      // 대체 근무자(reqName)가 원래 배정자(swapName)와 교대 신청한 경우: reqName -> HD/N, swapName -> off/빈칸
      nextCells[workResultCellKey(requesterId, day)] = code;
      nextCells[workResultCellKey(targetId, day)] =
        request.requestType === "duty_swap" ? "off" : "";
    }
  } else if (request.requestType === "duty_assign" && schedule) {
    // 교대 대상자 없이 단독 당직 칸(예: 일요일 1명)에 새 인원을 당직 입력한 경우 기존 배정자도 off로 정리
    const dayObj = schedule.days.find((d) => d.dateKey === request.dateKey);
    if (dayObj) {
      const targetRow = dayObj.weekday === 6 ? "morningStaff" : "lowerMorningStaff";
      const originalNames = getOriginalNamesForRow(dayObj, targetRow, scheduleCellEdits);
      if (originalNames.length === 1 && originalNames[0] !== reqName) {
        nextCells[workResultCellKey(staffMemberId(role, originalNames[0]), day)] = "off";
      }
    }
    nextCells[workResultCellKey(requesterId, day)] = code;
  } else {
    nextCells[workResultCellKey(requesterId, day)] = code;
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
    request.requestType === "leave_cancel" ||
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

/**
 * 해당 월의 승인된 직원 요청 전체를 시간순으로 MonthWorkResultEdits에 일관되게 반영
 */
export function applyApprovedRequestsToMonthEdits(
  baseEdits: MonthWorkResultEdits,
  requests: ScheduleChangeRequest[],
  monthKey: string,
  schedule?: MonthSchedule,
  scheduleCellEdits?: Record<string, string>
): MonthWorkResultEdits {
  const approvedStaffReqs = requests
    .filter((r) => r.monthKey === monthKey && r.group === "staff" && r.status === "approved")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let edits = baseEdits;
  for (const req of approvedStaffReqs) {
    edits = applyApprovedStaffRequestToMonthEdits(edits, req, schedule, scheduleCellEdits);
  }
  return edits;
}

/**
 * 게시된(published) 결과표 스냅샷에도 최신 승인된 요청을 실시간으로 반영
 * (직원이 본인 폰에서 당직 변경 승인하거나 자동 승인된 경우 즉시 결과표에 표시)
 */
export function applyApprovedRequestsToSheet(
  sheet: StaffWorkResultSheet,
  requests: ScheduleChangeRequest[],
  schedule: MonthSchedule,
  scheduleCellEdits?: Record<string, string>
): StaffWorkResultSheet {
  const monthKey = workResultMonthKey(sheet.year, sheet.month);
  const approvedStaffReqs = requests
    .filter((r) => r.monthKey === monthKey && r.group === "staff" && r.status === "approved")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (approvedStaffReqs.length === 0) return sheet;

  const syntheticEdits = applyApprovedRequestsToMonthEdits(
    { cells: {}, nightOverrides: {}, note: sheet.note },
    approvedStaffReqs,
    monthKey,
    schedule,
    scheduleCellEdits
  );

  // leave_cancel로 삭제된 셀 처리용 세트
  const cancelledKeys = new Set<string>();
  for (const req of approvedStaffReqs) {
    const day = Number(req.dateKey.split("-")[2]);
    const role: StaffWorkRole =
      req.staffRole ?? (req.requestType === "night_change" ? "N" : "D");
    const key = workResultCellKey(staffMemberId(role, req.requesterName.trim()), day);
    if (req.requestType === "leave_cancel") {
      cancelledKeys.add(key);
    } else {
      cancelledKeys.delete(key);
    }
  }

  const nextRows = sheet.rows.map((row) => {
    const nextDays = row.days.map((code, dayIdx) => {
      const day = dayIdx + 1;
      const key = workResultCellKey(row.member.id, day);
      if (Object.prototype.hasOwnProperty.call(syntheticEdits.cells, key)) {
        return syntheticEdits.cells[key] as AttendanceCode;
      }
      if (cancelledKeys.has(key)) {
        const dayObj = schedule.days[dayIdx];
        const isOffDay = dayObj && (dayObj.weekday === 0 || dayObj.weekday === 6 || dayObj.holiday);
        return row.member.role === "N" ? "" : isOffDay ? "off" : "o";
      }
      return code;
    });

    const summary = summarizeAttendanceCodes(row.member.role, nextDays);
    const nightSettlement =
      row.member.role === "N" && row.nightSettlement
        ? calculateNightSettlement(
            summary.night,
            row.nightSettlement.prevCarryover,
            row.nightSettlement.overtimeHours
          )
        : row.nightSettlement;

    return {
      ...row,
      days: nextDays,
      summary,
      nightSettlement
    };
  });

  const dailyHeadcounts: DailyHeadcount[] = Array.from({ length: sheet.daysCount }, (_, dayIdx) => {
    let working = 0;
    let off = 0;
    let vacant = 0;
    for (const row of nextRows) {
      const code = row.days[dayIdx];
      if (code === "o" || code === "HD" || code === "N" || code === "반") {
        working += 1;
      } else if (
        code === "off" ||
        code === "연" ||
        code === "병" ||
        code === "공" ||
        code === "육"
      ) {
        off += 1;
      } else if (row.member.role === "D") {
        vacant += 1;
      }
    }
    return {
      day: dayIdx + 1,
      working,
      off,
      vacant,
      total: working + off + vacant
    };
  });

  return {
    ...sheet,
    rows: nextRows,
    dailyHeadcounts,
    note: syntheticEdits.note ?? sheet.note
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
  now?: Date;
}): LeaveApprovalEvaluation {
  const {
    schedule,
    workResultSheet,
    requests,
    dateKey,
    requestType,
    group,
    requesterName = "",
    now = new Date()
  } = options;

  const dayObj = schedule.days.find((d) => d.dateKey === dateKey);
  const { blocked: isBlockedDay, titles: blockedTitles } = isLeaveBlockedDay(dayObj);
  const isLeaveType = requestType === "annual" || requestType === "half";
  const withinHours = isWithinAutoApproveHours(now);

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

  const chronologicalReqs = requests
    .filter((req) => req.status === "approved" && req.group === group && req.dateKey === dateKey)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const req of chronologicalReqs) {
    if (req.requestType === "annual") {
      annualNames.add(req.requesterName);
      halfNames.delete(req.requesterName);
    } else if (req.requestType === "half") {
      halfNames.add(req.requesterName);
      annualNames.delete(req.requesterName);
    } else if (req.requestType === "leave_cancel") {
      annualNames.delete(req.requesterName);
      halfNames.delete(req.requesterName);
    }
  }

  // 본인이 이미 같은 날 신청한 경우는 중복 카운트 제외
  const trimmedRequester = requesterName.trim();
  if (trimmedRequester) {
    annualNames.delete(trimmedRequester);
    halfNames.delete(trimmedRequester);
  }

  const existingAnnualCount = annualNames.size;
  const existingHalfCount = halfNames.size;

  if (requestType === "leave_cancel") {
    return {
      isLeaveType: false,
      isBlockedDay,
      blockedTitles,
      existingAnnualCount,
      existingHalfCount,
      decision: withinHours ? "auto_approve" : "manual_approval",
      summary: ""
    };
  }

  if (!isLeaveType) {
    return {
      isLeaveType: false,
      isBlockedDay,
      blockedTitles,
      existingAnnualCount,
      existingHalfCount,
      decision: "manual_approval",
      summary: ""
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
      summary: `휴가 금지일(${blockedTitles.join(", ")})입니다. 기본 신청이 제한되며 예외 사유를 입력해 주세요.`
    };
  }

  if (!withinHours) {
    return {
      isLeaveType: true,
      isBlockedDay: false,
      blockedTitles: [],
      existingAnnualCount,
      existingHalfCount,
      decision: "manual_approval",
      summary: ""
    };
  }

  if (requestType === "annual") {
    return {
      isLeaveType: true,
      isBlockedDay: false,
      blockedTitles: [],
      existingAnnualCount,
      existingHalfCount,
      decision: existingAnnualCount < 1 ? "auto_approve" : "manual_approval",
      summary: ""
    };
  }

  return {
    isLeaveType: true,
    isBlockedDay: false,
    blockedTitles: [],
    existingAnnualCount,
    existingHalfCount,
    decision: existingHalfCount < 1 ? "auto_approve" : "manual_approval",
    summary: ""
  };
}

export type DutyCellChange = {
  /** 원래 배정된 이름 중 취소선(가운데 가로줄)을 그어야 할 이름들 */
  struckNames: string[];
  /** 하단에 파란색으로 표시할 변경 인원 이름들 (이름만 깔끔하게) */
  addedNames: string[];
};

export type DailyPortalOverlay = {
  annualNames: string[];
  halfNames: string[];
  otherLeaves: { code: string; name: string }[];
  dutyChangesByRowId: Record<string, DutyCellChange>;
};

function getOriginalNamesForRow(
  day: ScheduleDay,
  rowId: string,
  scheduleCellEdits?: Record<string, string>
): string[] {
  const editKey = `${day.dateKey}:${rowId}`;
  if (scheduleCellEdits && Object.prototype.hasOwnProperty.call(scheduleCellEdits, editKey)) {
    return scheduleCellEdits[editKey]
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  switch (rowId) {
    case "nightPharmacists":
      return day.nightPharmacists.filter(Boolean);
    case "nightStaff":
      return day.nightStaff.filter(Boolean);
    case "morningStaff":
      return day.morningStaff.filter(Boolean);
    case "dayPharmacists":
      return day.dayPharmacists.filter(Boolean);
    case "upperMorningPharmacists":
      return day.upperMorningPharmacists.filter(Boolean);
    case "lowerMorningStaff":
      return day.lowerMorningStaff.filter(Boolean);
    default:
      return [];
  }
}

/**
 * 근무표 각 날짜 셀에 표시할:
 * 1) 당직/나이트 수정 인원 (원래 배정자 취소선 + 하단 파란색 변경 인원 이름만)
 * 2) 해당일 휴가 인원 (연차·반차·병가·공가·육아휴직)
 */
export function buildDailyPortalOverlay(
  schedule: MonthSchedule,
  workResultSheet: StaffWorkResultSheet,
  requests: ScheduleChangeRequest[],
  scheduleCellEdits?: Record<string, string>
): Record<string, DailyPortalOverlay> {
  const monthKey = workResultMonthKey(schedule.year, schedule.month);
  const result: Record<string, DailyPortalOverlay> = {};

  for (const day of schedule.days) {
    const annualSet = new Set<string>();
    const halfSet = new Set<string>();
    const otherLeaveMap = new Map<string, { code: string; name: string }>();
    const dutyChangeSets: Record<string, { struck: Set<string>; added: Set<string> }> = {};

    for (const row of workResultSheet.rows) {
      const code = row.days[day.day - 1];
      if (code === "연") annualSet.add(row.member.name);
      else if (code === "반") halfSet.add(row.member.name);
      else if (code === "병" || code === "공" || code === "육") {
        otherLeaveMap.set(`${code}:${row.member.name}`, { code, name: row.member.name });
      }
    }

    const dayReqs = requests
      .filter((r) => r.monthKey === monthKey && r.dateKey === day.dateKey && r.status === "approved")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const ensureDutySet = (rowId: string) => {
      if (!dutyChangeSets[rowId]) {
        dutyChangeSets[rowId] = { struck: new Set<string>(), added: new Set<string>() };
      }
      return dutyChangeSets[rowId];
    };

    for (const req of dayReqs) {
      const reqName = req.requesterName.trim();
      const swapName = req.swapTargetName?.trim() ?? "";

      if (req.requestType === "annual") {
        annualSet.add(reqName);
        halfSet.delete(reqName);
      } else if (req.requestType === "half") {
        halfSet.add(reqName);
        annualSet.delete(reqName);
      } else if (req.requestType === "leave_cancel") {
        annualSet.delete(reqName);
        halfSet.delete(reqName);
        otherLeaveMap.delete(`병:${reqName}`);
        otherLeaveMap.delete(`공:${reqName}`);
        otherLeaveMap.delete(`육:${reqName}`);
      } else if (req.requestType === "sick") {
        otherLeaveMap.set(`병:${reqName}`, { code: "병", name: reqName });
      } else if (req.requestType === "official") {
        otherLeaveMap.set(`공:${reqName}`, { code: "공", name: reqName });
      } else if (
        req.requestType === "night_change" ||
        req.requestType === "duty_assign" ||
        req.requestType === "duty_swap"
      ) {
        let targetRow = "lowerMorningStaff";
        if (req.requestType === "night_change") {
          targetRow = req.group === "pharmacist" ? "nightPharmacists" : "nightStaff";
        } else if (req.group === "pharmacist") {
          targetRow = "dayPharmacists";
        } else {
          targetRow = day.weekday === 6 ? "morningStaff" : "lowerMorningStaff";
        }

        const originalNames = getOriginalNamesForRow(day, targetRow, scheduleCellEdits);
        const bucket = ensureDutySet(targetRow);

        if (swapName) {
          if (originalNames.includes(reqName) && !originalNames.includes(swapName)) {
            // 원래 배정자 본인이 교대 대상자를 지정해 신청한 경우 (예: 송현우 -> 김서훈)
            bucket.struck.add(reqName);
            bucket.added.add(swapName);
          } else if (originalNames.includes(swapName) && !originalNames.includes(reqName)) {
            // 대체 근무자가 원래 배정자를 지정해 신청한 경우 (예: 김서훈 -> 송현우)
            bucket.struck.add(swapName);
            bucket.added.add(reqName);
          } else {
            bucket.struck.add(swapName);
            bucket.added.add(reqName);
          }
        } else {
          // 교대 대상자 미지정 당직 입력/변경
          if (originalNames.length === 1 && originalNames[0] !== reqName) {
            bucket.struck.add(originalNames[0]);
          }
          if (!originalNames.includes(reqName)) {
            bucket.added.add(reqName);
          }
        }
      }
    }

    const dutyChangesByRowId: Record<string, DutyCellChange> = {};
    for (const [rowId, sets] of Object.entries(dutyChangeSets)) {
      const struckNames = Array.from(sets.struck);
      const addedNames = Array.from(sets.added).filter((name) => !sets.struck.has(name));
      if (struckNames.length > 0 || addedNames.length > 0) {
        dutyChangesByRowId[rowId] = { struckNames, addedNames };
      }
    }

    result[day.dateKey] = {
      annualNames: Array.from(annualSet),
      halfNames: Array.from(halfSet),
      otherLeaves: Array.from(otherLeaveMap.values()),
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
