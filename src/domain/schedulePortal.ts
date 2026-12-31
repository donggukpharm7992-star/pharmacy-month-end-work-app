import { getHolidayName, toDateKey } from "./calendar";
import { MonthSchedule, ScheduleDay } from "./schedule";
import {
  confirmationDocId,
  resolveRowConfirmationStatus,
  StaffWorkConfirmation
} from "./workConfirmation";
import {
  AttendanceCode,
  buildDefaultDayCodesForMember,
  calculateNightSettlement,
  DailyHeadcount,
  MonthWorkResultEdits,
  normalizeAttendanceCode,
  StaffAnnualLeaveRow,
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
  | "duty_cancel"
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
  emergencyContact?: string;
  status: PortalRequestStatus;
  autoApproved?: boolean;
  approvedByName?: string;
  createdAt: string;
  createdByEmail?: string;
  createdByUid?: string;
  decidedAt?: string;
};

export const PORTAL_REQUEST_TYPE_LABELS: Record<PortalRequestType, string> = {
  annual: "연차 (연)",
  half: "반차 (반)",
  leave_cancel: "휴가 취소",
  duty_assign: "당직 입력 (HD)",
  duty_cancel: "당직 취소",
  duty_swap: "당직 교대 (HD ↔ off)",
  night_change: "나이트 변경 (N)",
  training: "신입 교육 / 근무 (o)",
  sick: "병가 (병)",
  official: "공가 (공)",
  off: "휴무 변경 (off)"
};

export function isWithinAutoApproveHours(now: Date = new Date()): boolean {
  const korea = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const day = korea.getUTCDay();
  if (day === 0 || day === 6) return false;
  if (getHolidayName(toDateKey(korea.getUTCFullYear(), korea.getUTCMonth() + 1, korea.getUTCDate()))) {
    return false;
  }
  const minutes = korea.getUTCHours() * 60 + korea.getUTCMinutes();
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
    case "duty_cancel":
      return "off";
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

function dutyRow(day: ScheduleDay, req: ScheduleChangeRequest): string {
  if (req.requestType === "night_change") return req.group === "staff" ? "nightStaff" : "nightPharmacists";
  return req.group === "pharmacist" ? "dayPharmacists" : day.weekday === 6 ? "morningStaff" : "lowerMorningStaff";
}

function isDuty(req: ScheduleChangeRequest): boolean {
  return ["duty_assign", "duty_cancel", "duty_swap", "night_change"].includes(req.requestType);
}

export function requestOrder(a: ScheduleChangeRequest, b: ScheduleChangeRequest): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

// 각 근무 칸의 교대 이력을 유지하여 취소 시 직전 담당자를 복원한다.
function dutyState(day: ScheduleDay, row: string, requests: ScheduleChangeRequest[], edits?: Record<string, string>) {
  const original = getOriginalNamesForRow(day, row, edits);
  const slots = original.map(name => [name]);
  if (row === "morningStaff" && slots.length === 1) slots.push([]);
  const names = () => slots.map(slot => slot.at(-1) ?? "").filter(Boolean);
  for (const req of requests) {
    if (req.status !== "approved" || req.dateKey !== day.dateKey || !isDuty(req) || dutyRow(day, req) !== row) continue;
    const name = req.requesterName.trim();
    const other = req.swapTargetName?.trim();
    const own = slots.find(slot => slot.at(-1) === name);
    if (req.requestType === "duty_cancel") {
      if (own) {
        own.pop();
        while (own.length && names().filter(n => n === own.at(-1)).length > 1) own.pop();
      }
    } else if (other) {
      const target = slots.find(slot => slot.at(-1) === other);
      if (own && !target) own.push(other);
      else if (target && !own) target.push(name);
    } else if (!own) {
      const empty = slots.find(slot => !slot.length);
      if (empty) empty.push(name);
      else if (slots.length === 1) slots[0].push(name);
      else if (slots.length === 0 || (row === "morningStaff" && slots.length < 2)) slots.push([name]);
    }
  }
  const current = names();
  return { original, current, struckNames: original.filter(n => !current.includes(n)), addedNames: current.filter(n => !original.includes(n)) };
}

export function checkDutyRequest(req: ScheduleChangeRequest, schedule: MonthSchedule, requests: ScheduleChangeRequest[], edits?: Record<string, string>) {
  if (!isDuty(req)) return;
  const day = schedule.days.find(d => d.dateKey === req.dateKey);
  if (!day) throw new Error("해당 월의 근무표를 확인해 주세요.");
  if (req.group === "staff" && req.staffRole && req.staffRole !== (req.requestType === "night_change" ? "N" : "D")) {
    throw new Error("당직은 데이 근무자, 나이트 변경은 나이트 근무자만 신청할 수 있습니다.");
  }
  const row = dutyRow(day, req);
  const history = requests.filter(r => r.id !== req.id).sort(requestOrder);
  const before = dutyState(day, row, history, edits).current;
  const name = req.requesterName.trim();
  if (req.requestType === "duty_cancel") {
    if (!before.includes(name)) throw new Error("해당 날짜에 취소할 당직이 없습니다.");
    return;
  }
  if (req.requestType === "duty_swap" || req.requestType === "night_change") {
    const other = req.swapTargetName?.trim();
    if (!other || before.includes(name) === before.includes(other)) throw new Error("현재 근무자와 교대할 사람을 정확히 선택해 주세요.");
  } else if (before.includes(name)) {
    throw new Error("이미 해당 날짜에 당직으로 배정되어 있습니다.");
  } else if (!dutyState(day, row, [...history, { ...req, status: "approved" }], edits).current.includes(name)) {
    throw new Error("당직 인원이 모두 배정되어 있습니다. 당직 교대를 신청해 주세요.");
  }
}

export function preparePortalSubmission(
  req: ScheduleChangeRequest,
  requests: ScheduleChangeRequest[],
  schedule: MonthSchedule,
  workResultSheet: StaffWorkResultSheet,
  edits?: Record<string, string>,
  now = new Date()
): { request: ScheduleChangeRequest; withdraw?: string } {
  const sameDay = requests.filter(r => r.group === req.group && r.dateKey === req.dateKey &&
    r.requesterName.trim() === req.requesterName.trim() && (r.staffRole ?? "D") === (req.staffRole ?? "D"));
  const pending = sameDay.filter(r => r.status === "pending");
  const leaveTypes = ["annual", "half", "sick", "official", "leave_cancel"];
  if (pending.some(r => r.requestType === req.requestType || (leaveTypes.includes(req.requestType) && leaveTypes.includes(r.requestType)))) {
    throw new Error("해당 날짜에 같은 종류의 승인 대기 신청이 있습니다.");
  }
  if (req.requestType === "duty_cancel") {
    const assignments = pending.filter(r => r.requestType === "duty_assign");
    if (assignments.length > 1) throw new Error("대기 중인 당직 입력이 여러 건입니다. 관리자에게 확인해 주세요.");
    if (assignments.length) return { request: req, withdraw: assignments[0].id };
  }
  checkDutyRequest(req, schedule, requests, edits);
  const lastLeave = sameDay.filter(r => r.status === "approved" && leaveTypes.includes(r.requestType)).sort(requestOrder).at(-1);
  if (req.requestType === "leave_cancel" && (!lastLeave || lastLeave.requestType === "leave_cancel")) {
    throw new Error("해당 날짜에 취소할 휴가가 없습니다.");
  }
  if (leaveTypes.includes(req.requestType) && lastLeave?.requestType === req.requestType) {
    throw new Error("이미 승인된 휴가입니다.");
  }
  const evaluation = evaluatePortalRequestApproval({ ...req, requests, schedule, workResultSheet, now });
  if (evaluation.isLeaveType && evaluation.isBlockedDay && !req.reason.trim()) throw new Error(evaluation.summary);
  const auto = evaluation.decision === "auto_approve";
  return { request: {
    ...req, status: auto ? "approved" : "pending", autoApproved: auto || undefined,
    decidedAt: auto ? now.toISOString() : undefined
  } };
}

function resolveStaffRole(request: ScheduleChangeRequest): StaffWorkRole {
  return request.staffRole ?? (request.requestType === "night_change" ? "N" : "D");
}

export function applyApprovedStaffRequestToMonthEdits(
  current: MonthWorkResultEdits,
  request: ScheduleChangeRequest,
  schedule?: MonthSchedule,
  scheduleCellEdits?: Record<string, string>,
  prior: ScheduleChangeRequest[] = []
): MonthWorkResultEdits {
  if (request.group !== "staff") return current;
  const day = Number(request.dateKey.split("-")[2]);
  if (!Number.isInteger(day) || day < 1 || day > 31) return current;

  const role: StaffWorkRole = resolveStaffRole(request);
  const reqName = request.requesterName.trim();
  const swapName = request.swapTargetName?.trim() ?? "";
  const requesterId = staffMemberId(role, reqName);
  const code = requestTypeToAttendanceCode(request.requestType);

  const nextCells: Record<string, string> = { ...current.cells };

  // 휴가 취소: 해당 날짜의 휴가 입력을 제거하여 원래 근무표(평일 o / 휴일 off / 나이트 N)로 복원
  if (request.requestType === "leave_cancel") {
    delete nextCells[workResultCellKey(requesterId, day)];
  } else if (isDuty(request)) {
    const dayObj = schedule?.days.find(d => d.dateKey === request.dateKey);
    const off = request.requestType === "night_change" ? "" : "off";
    if (dayObj) {
      const row = dutyRow(dayObj, request);
      const before = dutyState(dayObj, row, prior, scheduleCellEdits).current;
      const after = dutyState(dayObj, row, [...prior, request], scheduleCellEdits).current;
      for (const name of new Set([...before, ...after])) {
        if (before.includes(name) === after.includes(name)) continue;
        const key = workResultCellKey(staffMemberId(role, name), day);
        if (after.includes(name)) {
          nextCells[key] = row === "nightStaff" ? "N" : "HD";
        } else if (request.requestType === "duty_cancel" && !getOriginalNamesForRow(dayObj, row, scheduleCellEdits).includes(name)) {
          nextCells[key] = dayObj.weekday === 0 || dayObj.weekday === 6 || dayObj.holiday ? "off" : "o";
        } else {
          nextCells[key] = off;
        }
      }
    } else {
      nextCells[workResultCellKey(requesterId, day)] = code;
      if (swapName) nextCells[workResultCellKey(staffMemberId(role, swapName), day)] = off;
    }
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
  const reason = request.reason.replace(/\[연락처:[^\]]*\]/g, "").trim();
  if (reason) memoLineParts.push(`- ${reason}`);
  const memoLine = memoLineParts.join(" ");

  const existingNote = (current.note ?? "").replace(/ *\[연락처:[^\]\n]*\]/g, "").trim();
  const shouldAppendNote =
    request.requestType === "training" ||
    request.requestType === "official" ||
    request.requestType === "duty_swap" ||
    request.requestType === "leave_cancel" ||
    request.requestType === "duty_cancel" ||
    Boolean(reason);

  const nextNote =
    shouldAppendNote && !existingNote.includes(memoLine)
      ? existingNote
        ? `${existingNote}\n${memoLine}`
        : memoLine
      : existingNote;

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
    .sort(requestOrder);

  let edits = baseEdits;
  const prior: ScheduleChangeRequest[] = [];
  const beforeLeave = new Map<string, string | undefined>();
  const beforeDuty = new Map<string, string | undefined>();
  for (const req of approvedStaffReqs) {
    const key = workResultCellKey(staffMemberId(resolveStaffRole(req), req.requesterName.trim()), Number(req.dateKey.slice(-2)));
    if (["annual", "half", "official", "sick"].includes(req.requestType) && !beforeLeave.has(key)) {
      beforeLeave.set(key, edits.cells[key]);
    }
    if (req.requestType === "duty_assign") beforeDuty.set(key, edits.cells[key]);
    edits = applyApprovedStaffRequestToMonthEdits(edits, req, schedule, scheduleCellEdits, prior);
    if (req.requestType === "duty_cancel" && beforeDuty.has(key)) {
      const old = beforeDuty.get(key);
      if (old !== undefined && old !== "HD") edits.cells[key] = old;
      beforeDuty.delete(key);
    }
    if (req.requestType === "leave_cancel") {
      const old = beforeLeave.get(key);
      if (old !== undefined && !["연", "반", "공", "병"].includes(old)) edits.cells[key] = old;
      beforeLeave.delete(key);
    }
    prior.push(req);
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
  const publishedAt = sheet.publishedAt;
  const approvedStaffReqs = requests
    .filter((r) => {
      if (r.monthKey !== monthKey || r.group !== "staff" || r.status !== "approved") {
        return false;
      }
      // 이미 관리자가 게시한 시점(publishedAt) 이전에 승인 완료된 요청은 게시된 결과표에
      // 이미 반영되어 있으므로 재적용하지 않습니다 (기기별 로컬 근무표 차이로 인한 교대 반전 방지).
      if (sheet.approvedRequestIds) return !sheet.approvedRequestIds.includes(r.id);
      if (publishedAt) {
        const effectiveAt = r.decidedAt || r.createdAt;
        if (effectiveAt && effectiveAt <= publishedAt) {
          return false;
        }
      }
      return true;
    })
    .sort(requestOrder);

  if (approvedStaffReqs.length === 0) return sheet;

  const affectedDates = new Set(approvedStaffReqs.map(req => req.dateKey));
  const baseCellKeys = new Set<string>();
  for (const req of requests) {
    if (req.group !== "staff" || req.status !== "approved" || !affectedDates.has(req.dateKey)) continue;
    const role = resolveStaffRole(req);
    const dayNum = Number(req.dateKey.slice(-2));
    baseCellKeys.add(workResultCellKey(staffMemberId(role, req.requesterName.trim()), dayNum));
    if (req.swapTargetName?.trim()) {
      baseCellKeys.add(workResultCellKey(staffMemberId(role, req.swapTargetName.trim()), dayNum));
    }
  }
  const syntheticEdits = applyApprovedRequestsToMonthEdits(
    {
      cells: Object.fromEntries(
        Array.from(baseCellKeys)
          .filter(key => sheet.publishedBaseCells?.[key] !== undefined)
          .map(key => [key, normalizeAttendanceCode(sheet.publishedBaseCells?.[key])])
      ),
      nightOverrides: {}, note: sheet.note
    },
    requests.filter(req => affectedDates.has(req.dateKey)),
    monthKey,
    schedule,
    scheduleCellEdits
  );

  // leave_cancel로 삭제된 셀 처리용 세트
  const cancelledKeys = new Set<string>();
  for (const req of approvedStaffReqs) {
    const day = Number(req.dateKey.split("-")[2]);
    const role: StaffWorkRole = resolveStaffRole(req);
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
        return buildDefaultDayCodesForMember(row.member, schedule, scheduleCellEdits ?? {})[dayIdx];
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
    finalized: false,
    managerApproved: false,
    managerApprovedAt: undefined,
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
    .sort(requestOrder);

  for (const req of chronologicalReqs) {
    const reqName = req.requesterName.trim();
    if (req.requestType === "annual") {
      annualNames.add(reqName);
      halfNames.delete(reqName);
    } else if (req.requestType === "half") {
      halfNames.add(reqName);
      annualNames.delete(reqName);
    } else if (["leave_cancel", "sick", "official"].includes(req.requestType)) {
      annualNames.delete(reqName);
      halfNames.delete(reqName);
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
      .split(/[\/,\n]/)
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
    const dutyRows = new Set<string>();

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
      .sort(requestOrder);

    for (const req of dayReqs) {
      const reqName = req.requesterName.trim();

      if (["annual", "half", "sick", "official"].includes(req.requestType)) {
        annualSet.delete(reqName);
        halfSet.delete(reqName);
        otherLeaveMap.delete(`병:${reqName}`);
        otherLeaveMap.delete(`공:${reqName}`);
      }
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
      } else if (isDuty(req)) {
        dutyRows.add(dutyRow(day, req));
      }
    }

    const dutyChangesByRowId: Record<string, DutyCellChange> = {};
    for (const rowId of dutyRows) {
      const { struckNames, addedNames } = dutyState(day, rowId, dayReqs, scheduleCellEdits);
      if (struckNames.length || addedNames.length) dutyChangesByRowId[rowId] = { struckNames, addedNames };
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

export function extractMonthScheduleCellEdits(
  scheduleCellEdits: Record<string, string>,
  monthKey: string
): Record<string, string> {
  const prefix = `${monthKey}-`;
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(scheduleCellEdits)) {
    if (key.startsWith(prefix)) {
      filtered[key] = value;
    }
  }
  return filtered;
}

/**
 * 직원 포털 화면에서 표시할 근무표와 셀 수정을 결정합니다.
 * 1) 관리자가 게시한 스냅샷에 publishedSchedule이 있으면 그대로 사용 (약사/직원 수동 수정·일정·부제 100% 일치).
 * 2) 이전 버전으로 게시되어 publishedSchedule이 없는 스냅샷이라도, 게시된 결과표의 HD/N 배정을 읽어
 *    포털 근무표의 직원 당직(토요 07:15-11:15, 일·공휴일 08:00-12:00, 나이트 20:00-익일07:00)을 즉시 동기화합니다.
 */
export function resolvePortalSchedule(options: {
  localSchedule: MonthSchedule;
  localScheduleCellEdits: Record<string, string>;
  localScheduleSubtitle: string;
  publishedSheet: StaffWorkResultSheet | null;
  requests: ScheduleChangeRequest[];
}): {
  schedule: MonthSchedule;
  scheduleCellEdits: Record<string, string>;
  scheduleSubtitle: string;
} {
  const {
    localSchedule,
    localScheduleCellEdits,
    localScheduleSubtitle,
    publishedSheet,
    requests
  } = options;

  if (
    !publishedSheet ||
    publishedSheet.year !== localSchedule.year ||
    publishedSheet.month !== localSchedule.month
  ) {
    return {
      schedule: localSchedule,
      scheduleCellEdits: localScheduleCellEdits,
      scheduleSubtitle: localScheduleSubtitle
    };
  }

  if (
    publishedSheet.publishedSchedule &&
    publishedSheet.publishedSchedule.year === localSchedule.year &&
    publishedSheet.publishedSchedule.month === localSchedule.month
  ) {
    return {
      schedule: publishedSheet.publishedSchedule,
      scheduleCellEdits: publishedSheet.publishedScheduleCellEdits ?? {},
      scheduleSubtitle: publishedSheet.publishedScheduleSubtitle ?? localScheduleSubtitle
    };
  }

  // 레거시 게시 스냅샷(publishedSchedule 없음): 결과표의 HD / N 배정으로 직원 당직 칸을 즉시 보정
  const monthKey = workResultMonthKey(localSchedule.year, localSchedule.month);
  const approvedStaffReqs = requests.filter(
    (r) => r.monthKey === monthKey && r.group === "staff" && r.status === "approved"
  );
  const datesWithApprovedDayDutyReq = new Set(
    approvedStaffReqs
      .filter((r) => r.requestType === "duty_swap" || r.requestType === "duty_assign" || r.requestType === "duty_cancel")
      .map((r) => r.dateKey)
  );
  const datesWithApprovedNightReq = new Set(
    approvedStaffReqs
      .filter((r) => r.requestType === "night_change")
      .map((r) => r.dateKey)
  );

  const cleanedEdits: Record<string, string> = { ...localScheduleCellEdits };
  const nextDays = localSchedule.days.map((day) => {
    let nextDay = day;

    const hdNames = publishedSheet.rows
      .filter((r) => r.member.role === "D" && r.days[day.day - 1] === "HD")
      .map((r) => r.member.name);

    if (!datesWithApprovedDayDutyReq.has(day.dateKey)) {
      if (hdNames.length > 0) {
        if (day.weekday === 6) {
          nextDay = { ...nextDay, morningStaff: hdNames };
          delete cleanedEdits[`${day.dateKey}:morningStaff`];
        } else if (day.weekday === 0 || day.holiday) {
          nextDay = { ...nextDay, lowerMorningStaff: hdNames };
          delete cleanedEdits[`${day.dateKey}:lowerMorningStaff`];
        }
      }
    } else if (hdNames.length > 0 && (day.weekday === 6 || day.weekday === 0 || day.holiday)) {
      // 승인된 당직 교대가 있는 날: 게시된 결과표의 최종 HD 인원을 기준으로 교대 전 원래 당직자를 역산하여
      // buildDailyPortalOverlay가 취소선/파란색 변경 인원을 반대로 표시하지 않도록 보정
      const daySwapReqs = approvedStaffReqs
        .filter((r) => r.dateKey === day.dateKey && r.requestType === "duty_swap" && r.swapTargetName?.trim())
        .sort(requestOrder);
      const lastSwap = daySwapReqs.at(-1);
      if (lastSwap) {
        const reqName = lastSwap.requesterName.trim();
        const swapName = lastSwap.swapTargetName!.trim();
        let preSwapNames: string[] | null = null;
        if (hdNames.includes(swapName) && !hdNames.includes(reqName)) {
          preSwapNames = hdNames.map((n) => (n === swapName ? reqName : n));
        } else if (hdNames.includes(reqName) && !hdNames.includes(swapName)) {
          preSwapNames = hdNames.map((n) => (n === reqName ? swapName : n));
        }
        if (preSwapNames) {
          if (day.weekday === 6) {
            nextDay = { ...nextDay, morningStaff: preSwapNames };
            delete cleanedEdits[`${day.dateKey}:morningStaff`];
          } else {
            nextDay = { ...nextDay, lowerMorningStaff: preSwapNames };
            delete cleanedEdits[`${day.dateKey}:lowerMorningStaff`];
          }
        }
      }
    }

    if (!datesWithApprovedNightReq.has(day.dateKey)) {
      const nightNames = publishedSheet.rows
        .filter((r) => r.member.role === "N" && r.days[day.day - 1] === "N")
        .map((r) => r.member.name);

      if (nightNames.length > 0) {
        nextDay = { ...nextDay, nightStaff: nightNames };
        delete cleanedEdits[`${day.dateKey}:nightStaff`];
      }
    }

    return nextDay;
  });

  return {
    schedule: { ...localSchedule, days: nextDays },
    scheduleCellEdits: cleanedEdits,
    scheduleSubtitle: localScheduleSubtitle
  };
}

/**
 * 직원 포털의 '신청 현황' 목록에 표시할 요청을 권한별로 필터링합니다.
 * - 관리자(isAdmin) 또는 오프라인 모드(!firebaseReady): 해당 월 전체 신청 표시
 * - 일반 로그인 사용자: 본인 신청(이름/이메일/UID 일치) 및 본인이 교대 대상자로 지정된 요청만 표시
 * - 미로그인 상태: 빈 목록 반환
 */
export function filterVisiblePortalRequests(options: {
  requests: ScheduleChangeRequest[];
  monthKey: string;
  isAdmin: boolean;
  firebaseReady: boolean;
  authUserEmail?: string | null;
  authUserUid?: string | null;
  mappedMemberName?: string | null;
}): ScheduleChangeRequest[] {
  const {
    requests,
    monthKey,
    isAdmin,
    firebaseReady,
    authUserEmail,
    authUserUid,
    mappedMemberName
  } = options;

  const monthList = requests
    .filter((r) => r.monthKey === monthKey)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (isAdmin || !firebaseReady) {
    return monthList;
  }

  const normalizedEmail = authUserEmail?.trim().toLowerCase() ?? "";
  const uid = authUserUid?.trim() ?? "";
  const myName = mappedMemberName?.trim() ?? "";

  if (!normalizedEmail && !uid && !myName) {
    return [];
  }

  return monthList.filter((req) => {
    if (myName) {
      if (req.requesterName.trim() === myName) return true;
      if (req.swapTargetName?.trim() === myName) return true;
    }
    if (uid && req.createdByUid === uid) return true;
    if (normalizedEmail && req.createdByEmail?.trim().toLowerCase() === normalizedEmail) {
      return true;
    }
    return false;
  });
}

export function filterVisibleAnnualLeaveRows(options: {
  leaveRows: StaffAnnualLeaveRow[];
  isAdmin: boolean;
  mappedMemberId?: string | null;
}): StaffAnnualLeaveRow[] {
  const { leaveRows, isAdmin, mappedMemberId } = options;
  if (isAdmin) return leaveRows;
  const targetId = mappedMemberId?.trim() ?? "";
  if (!targetId) return [];
  return leaveRows.filter((row) => row.member.id === targetId);
}

/**
 * 해당 월 근무 결과표의 모든 직원이 최신 데이터 기준으로 본인 확인을 완료했는지 판정합니다.
 */
export function areAllStaffConfirmedForSheet(
  sheet: StaffWorkResultSheet | null | undefined,
  confirmations: Record<string, StaffWorkConfirmation>
): boolean {
  if (!sheet || sheet.rows.length === 0) return false;
  const monthKey = workResultMonthKey(sheet.year, sheet.month);
  return sheet.rows.every((row) => {
    const conf = confirmations[confirmationDocId(monthKey, row.member.id)];
    return resolveRowConfirmationStatus(row, conf).state === "confirmed";
  });
}

/**
 * 기준 시점(now)이 해당 월(monthKey)의 다음달 3일(00:00) 이상인지 여부를 반환합니다.
 * 예: monthKey="2026-10" -> 2026-11-03부터 true / monthKey="2026-12" -> 2027-01-03부터 true
 */
export function isOnOrAfterNextMonthThird(
  monthKey: string,
  now: Date = new Date()
): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) return false;
  const [year, month] = monthKey.split("-").map(Number);
  // JS Date month is 0-indexed, so (year, month, 3) is the 3rd of the following month
  const cutoff = new Date(year, month, 3);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return todayStart.getTime() >= cutoff.getTime();
}

/**
 * 전월 근무표/근무결과표 자동 숨김 조건:
 * 1) 근무 결과표의 모든 직원 확인이 완료되고
 * 2) 다음달 3일 이상이 되면 자동으로 포털에서 숨김 처리
 */
export function shouldAutoHidePortalMonth(options: {
  monthKey: string;
  sheet: StaffWorkResultSheet | null | undefined;
  confirmations: Record<string, StaffWorkConfirmation>;
  now?: Date;
}): boolean {
  const { monthKey, sheet, confirmations, now = new Date() } = options;
  return (
    isOnOrAfterNextMonthThird(monthKey, now) &&
    areAllStaffConfirmedForSheet(sheet, confirmations)
  );
}

/**
 * 포털 상단 '연동 월'에서 선택·표시 가능한 월 목록을 반환합니다.
 * - 관리자가 연동 승인한 월만 포함
 * - 모든 직원 확인 완료 + 다음달 3일 도래 시 자동 제외
 */
export function resolveVisiblePortalMonths(options: {
  approvedMonthKeys: string[];
  sheetsByMonth: Record<string, StaffWorkResultSheet | undefined>;
  confirmations: Record<string, StaffWorkConfirmation>;
  now?: Date;
}): string[] {
  const { approvedMonthKeys, sheetsByMonth, confirmations, now = new Date() } = options;
  const uniqueSorted = Array.from(
    new Set(approvedMonthKeys.filter((k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k)))
  ).sort((a, b) => a.localeCompare(b));

  return uniqueSorted.filter(
    (monthKey) =>
      !shouldAutoHidePortalMonth({
        monthKey,
        sheet: sheetsByMonth[monthKey],
        confirmations,
        now
      })
  );
}

/**
 * 포털에서 기본으로 선택할 월을 결정합니다.
 */
export function pickDefaultPortalMonth(
  visibleMonthKeys: string[],
  preferredMonthKey?: string,
  now: Date = new Date()
): string | null {
  if (visibleMonthKeys.length === 0) return null;
  if (preferredMonthKey && visibleMonthKeys.includes(preferredMonthKey)) {
    return preferredMonthKey;
  }
  const todayMonthKey = workResultMonthKey(now.getFullYear(), now.getMonth() + 1);
  if (visibleMonthKeys.includes(todayMonthKey)) {
    return todayMonthKey;
  }
  return visibleMonthKeys[visibleMonthKeys.length - 1];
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
      emergencyContact: parsed.emergencyContact,
      requestType: parsed.requestType as PortalRequestType,
      reason: parsed.reason ?? "",
      status: "pending",
      createdAt: parsed.createdAt ?? new Date().toISOString()
    };
  } catch {
    return null;
  }
}
