import { daysInMonth } from "./calendar";
import { MonthSchedule } from "./schedule";

export type StaffWorkRole = "N" | "D";

export type AttendanceCode =
  | ""
  | "N"
  | "o"
  | "off"
  | "연"
  | "병"
  | "공"
  | "육"
  | "반"
  | "HD";

export type StaffWorkResultMember = {
  id: string;
  role: StaffWorkRole;
  name: string;
};

export type NightSettlementOverride = {
  prevCarryover?: number;
  overtimeHours?: number;
};

export type MonthWorkResultEdits = {
  cells: Record<string, string>;
  nightOverrides: Record<string, NightSettlementOverride>;
  note?: string;
  finalized?: boolean;
  managerApproved?: boolean;
  managerApprovedAt?: string;
  approvalContent?: string;
  mailHistory?: {
    messageId: string;
    sentAt: string;
    approvedAt: string;
    excelLabel: string;
    leaveFilename: string;
    leaveCount: number;
  }[];
};

export type WorkResultByMonth = Record<string, MonthWorkResultEdits>;

export type StaffAnnualLeaveProfile = {
  hireDate: string;
  baselineMonth?: string;
  baselineRemaining?: number;
  adjustment?: number;
  note?: string;
};

export type StaffAnnualLeaveProfiles = Record<string, StaffAnnualLeaveProfile>;

export type StaffSummaryCounts = {
  work: number;
  off: number;
  annual: number;
  sick: number;
  official: number;
  parental: number;
  half: number;
  hd: number;
  night: number;
  total: number;
};

export type NightSettlement = {
  nightCount: number;
  workHours: number;
  prevCarryover: number;
  overtimeHours: number;
  totalHours: number;
  calculatedWorkDays: number;
  shortageHours: number;
};

export type StaffWorkResultRow = {
  no: number;
  member: StaffWorkResultMember;
  days: AttendanceCode[];
  summary: StaffSummaryCounts;
  nightSettlement?: NightSettlement;
};

export type DailyHeadcount = {
  day: number;
  working: number;
  off: number;
  vacant: number;
  total: number;
};

export type StaffWorkResultSheet = {
  year: number;
  month: number;
  daysCount: number;
  rows: StaffWorkResultRow[];
  dailyHeadcounts: DailyHeadcount[];
  note: string;
  finalized: boolean;
  managerApproved?: boolean;
  managerApprovedAt?: string;
  approvedRequestIds?: string[];
  publishedBaseCells?: Record<string, string>;
  publishedAt?: string;
  publishedSchedule?: MonthSchedule;
  publishedScheduleCellEdits?: Record<string, string>;
  publishedScheduleSubtitle?: string;
  publishedLeaveRows?: StaffAnnualLeaveRow[];
  publishedNightStaffNames?: string[];
  publishedDayStaffNames?: string[];
  publishedPharmacistNames?: string[];
  portalApproved?: boolean;
  portalApprovedAt?: string;
};

export type LeaveMilestoneAlert = "month2" | "month11";

export type StaffAnnualLeaveRow = {
  no: number;
  member: StaffWorkResultMember;
  hireDate: string;
  tenureLabel: string;
  stageLabel: string;
  isNight: boolean;
  milestoneAlert?: LeaveMilestoneAlert;
  milestoneTargetDate?: string;
  milestoneDaysLeft?: number;
  milestoneLabel?: string;
  accruedDays: number | null;
  adjustment: number;
  priorUsedDays: number | null;
  currentMonthUsedDays: number | null;
  remainingDays: number | null;
  note: string;
};

export const NIGHT_SHIFT_HOURS = 11;
export const STANDARD_DAY_HOURS = 8;

export const ROLE_LABELS: Record<StaffWorkRole, string> = {
  N: "N (나이트)",
  D: "D (데이)"
};

export const ATTENDANCE_CODE_OPTIONS: AttendanceCode[] = [
  "",
  "o",
  "off",
  "HD",
  "N",
  "연",
  "반",
  "병",
  "공",
  "육"
];

/**
 * 유니에스 직원 입사일 및 2026년 11월 잔여연차 기본값 (원본 명단 기준)
 * - N(나이트) 직원은 입사일만 관리하며 연차는 별도 표기하지 않음
 */
export const DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES: StaffAnnualLeaveProfiles = {
  "D:김서훈": { hireDate: "2025-04-01", baselineMonth: "2026-11", baselineRemaining: 12.0 },
  "N:고우리": { hireDate: "2025-07-02" },
  "D:김지현": { hireDate: "2025-07-11", baselineMonth: "2026-11", baselineRemaining: 12.5 },
  "D:김동희": { hireDate: "2025-07-28", baselineMonth: "2026-11", baselineRemaining: 14.0 },
  "N:이현주": { hireDate: "2025-09-04" },
  "N:현경아": { hireDate: "2025-11-06" },
  "D:송현우": { hireDate: "2025-12-19", baselineMonth: "2026-11", baselineRemaining: 3.0 },
  "D:박종연": { hireDate: "2025-12-23", baselineMonth: "2026-11", baselineRemaining: 4.0 },
  "N:신혜경": { hireDate: "2026-05-18" },
  "N:이율경": { hireDate: "2026-05-26" },
  "D:김지은": { hireDate: "2026-06-26", baselineMonth: "2026-11", baselineRemaining: 2.0 },
  "D:박현미": { hireDate: "2026-09-01", baselineMonth: "2026-11", baselineRemaining: 1.5 },
  "D:황경은": { hireDate: "2026-09-28", baselineMonth: "2026-11", baselineRemaining: 1.5 },
  "N:이진명": { hireDate: "2026-11-04" }
};

/**
 * 2026년 11월 마감 기준 나이트 직원 부족시간 (2026년 12월 전월이월 기본값)
 */
export const DEFAULT_NOV_2026_NIGHT_SHORTAGE: Record<string, number> = {
  "N:고우리": -1,
  "N:이현주": -4,
  "N:현경아": -2,
  "N:신혜경": -5,
  "N:이율경": -3,
  "N:이진명": -4
};

export function mergeWithDefaultLeaveProfiles(
  saved: StaffAnnualLeaveProfiles
): StaffAnnualLeaveProfiles {
  const merged: StaffAnnualLeaveProfiles = {};
  for (const [id, def] of Object.entries(DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES)) {
    merged[id] = { ...def };
  }
  for (const [id, profile] of Object.entries(saved)) {
    merged[id] = {
      ...merged[id],
      ...profile,
      hireDate: profile.hireDate || merged[id]?.hireDate || ""
    };
  }
  return merged;
}

export function workResultMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function staffMemberId(role: StaffWorkRole, name: string): string {
  return `${role}:${name.trim()}`;
}

export function workResultCellKey(memberId: string, day: number): string {
  return `${memberId}:${day}`;
}

export function normalizeAttendanceCode(raw: string | undefined): AttendanceCode {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const upper = trimmed.toUpperCase();
  if (upper === "N") return "N";
  if (upper === "O") return "o";
  if (upper === "OFF") return "off";
  if (upper === "HD") return "HD";
  if (trimmed === "연") return "연";
  if (trimmed === "병") return "병";
  if (trimmed === "공" || trimmed === "청") return "공";
  if (trimmed === "육") return "육";
  if (trimmed === "반") return "반";
  return "";
}

function parseDutyNames(value: string): string[] {
  return value
    .split(/[\/,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function compareByHireDateAsc(
  left: StaffWorkResultMember,
  right: StaffWorkResultMember,
  profiles: StaffAnnualLeaveProfiles
): number {
  const leftDate = profiles[left.id]?.hireDate ?? "";
  const rightDate = profiles[right.id]?.hireDate ?? "";
  if (leftDate && rightDate && leftDate !== rightDate) {
    return leftDate.localeCompare(rightDate);
  }
  if (leftDate && !rightDate) return -1;
  if (!leftDate && rightDate) return 1;
  return 0;
}

export function extractScheduleMembers(
  _schedule: MonthSchedule,
  _scheduleCellEdits: Record<string, string>,
  nightStaffPositions: string[][],
  weekendStaff: string[],
  profiles: StaffAnnualLeaveProfiles = DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
): StaffWorkResultMember[] {
  const nightMembers: StaffWorkResultMember[] = [];
  const dayMembers: StaffWorkResultMember[] = [];
  const seen = new Set<string>();

  const pushUnique = (role: StaffWorkRole, rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    const id = staffMemberId(role, name);
    if (seen.has(id)) return;
    seen.add(id);
    if (role === "N") nightMembers.push({ id, role, name });
    else dayMembers.push({ id, role, name });
  };

  // 근무표의 나이트 직원 순번에 등록된 인원만 포함
  for (const pair of nightStaffPositions) {
    for (const name of pair) {
      pushUnique("N", name);
    }
  }

  // 근무표의 직원 순번에 등록된 인원만 포함
  for (const name of weekendStaff) {
    pushUnique("D", name);
  }

  // N(나이트) 그룹, D(데이) 그룹 각각 입사일 빠른 순 정렬
  nightMembers.sort((a, b) => compareByHireDateAsc(a, b, profiles));
  dayMembers.sort((a, b) => compareByHireDateAsc(a, b, profiles));

  return [...nightMembers, ...dayMembers];
}

export function buildDefaultDayCodesForMember(
  member: StaffWorkResultMember,
  schedule: MonthSchedule,
  scheduleCellEdits: Record<string, string>,
  hireDate?: string
): AttendanceCode[] {
  const validHireDate = hireDate && /^\d{4}-\d{2}-\d{2}$/.test(hireDate) ? hireDate : "";

  return schedule.days.map((day) => {
    if (validHireDate && day.dateKey < validHireDate) {
      return member.role === "D" ? "off" : "";
    }

    if (member.role === "N") {
      const nightRaw =
        scheduleCellEdits[`${day.dateKey}:nightStaff`] ?? day.nightStaff.join("/");
      const nightNames = parseDutyNames(nightRaw);
      return nightNames.includes(member.name) ? "N" : "";
    }

    const isOffDay = day.weekday === 0 || day.weekday === 6 || day.holiday;
    if (!isOffDay) return "o";

    const morningRaw =
      scheduleCellEdits[`${day.dateKey}:morningStaff`] ?? day.morningStaff.join("/");
    const lowerRaw =
      scheduleCellEdits[`${day.dateKey}:lowerMorningStaff`] ?? day.lowerMorningStaff.join("/");
    const dutyNames = [...parseDutyNames(morningRaw), ...parseDutyNames(lowerRaw)];
    return dutyNames.includes(member.name) ? "HD" : "off";
  });
}

export function calculateNightSettlement(
  nightCount: number,
  prevCarryover = 0,
  overtimeHours = 0
): NightSettlement {
  const workHours = nightCount * NIGHT_SHIFT_HOURS;
  const totalHours = workHours + prevCarryover + overtimeHours;
  const calculatedWorkDays =
    totalHours > 0 ? Math.ceil(totalHours / STANDARD_DAY_HOURS) : 0;
  const shortageHours = totalHours - calculatedWorkDays * STANDARD_DAY_HOURS;

  return {
    nightCount,
    workHours,
    prevCarryover,
    overtimeHours,
    totalHours,
    calculatedWorkDays,
    shortageHours
  };
}

export function summarizeAttendanceCodes(
  role: StaffWorkRole,
  days: AttendanceCode[]
): StaffSummaryCounts {
  const counts: StaffSummaryCounts = {
    work: 0,
    off: 0,
    annual: 0,
    sick: 0,
    official: 0,
    parental: 0,
    half: 0,
    hd: 0,
    night: 0,
    total: 0
  };

  for (const code of days) {
    if (code === "o") counts.work += 1;
    else if (code === "off") counts.off += 1;
    else if (code === "연") counts.annual += 1;
    else if (code === "병") counts.sick += 1;
    else if (code === "공") counts.official += 1;
    else if (code === "육") counts.parental += 1;
    else if (code === "반") counts.half += 1;
    else if (code === "HD") counts.hd += 1;
    else if (code === "N") counts.night += 1;
  }

  counts.total =
    role === "N"
      ? days.length
      : counts.work +
        counts.off +
        counts.annual +
        counts.sick +
        counts.official +
        counts.parental +
        counts.half +
        counts.hd +
        counts.night;

  return counts;
}

export function workResultApprovalContent(sheet: StaffWorkResultSheet): string {
  return JSON.stringify([sheet.year, sheet.month, sheet.rows.map(row => [
    row.member.id, row.days, row.nightSettlement
  ]), sheet.note, sheet.approvedRequestIds ?? []]);
}

export function buildStaffWorkResultSheet(options: {
  approvedRequestIds?: string[];
  schedule: MonthSchedule;
  scheduleCellEdits: Record<string, string>;
  nightStaffPositions: string[][];
  weekendStaff: string[];
  monthEdits?: MonthWorkResultEdits;
  prevCarryoverByMemberId?: Record<string, number>;
  profiles?: StaffAnnualLeaveProfiles;
}): StaffWorkResultSheet {
  const {
    schedule,
    scheduleCellEdits,
    nightStaffPositions,
    weekendStaff,
    monthEdits,
    prevCarryoverByMemberId = {},
    profiles = DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES
  } = options;

  const members = extractScheduleMembers(
    schedule,
    scheduleCellEdits,
    nightStaffPositions,
    weekendStaff,
    profiles
  );
  const daysCount = daysInMonth(schedule.year, schedule.month);

  const rows: StaffWorkResultRow[] = members.map((member, index) => {
    const hireDate = profiles[member.id]?.hireDate;
    const baseCodes = buildDefaultDayCodesForMember(
      member,
      schedule,
      scheduleCellEdits,
      hireDate
    );
    const days = baseCodes.map((baseCode, dayIdx) => {
      const key = workResultCellKey(member.id, dayIdx + 1);
      if (monthEdits && Object.prototype.hasOwnProperty.call(monthEdits.cells, key)) {
        return normalizeAttendanceCode(monthEdits.cells[key]);
      }
      return baseCode;
    });

    const summary = summarizeAttendanceCodes(member.role, days);
    let nightSettlement: NightSettlement | undefined;

    if (member.role === "N") {
      const override = monthEdits?.nightOverrides?.[member.id];
      const prevCarryover =
        override?.prevCarryover !== undefined
          ? override.prevCarryover
          : (prevCarryoverByMemberId[member.id] ?? 0);
      const overtimeHours = override?.overtimeHours ?? 0;
      nightSettlement = calculateNightSettlement(summary.night, prevCarryover, overtimeHours);
    }

    return {
      no: index + 1,
      member,
      days,
      summary,
      nightSettlement
    };
  });

  const dailyHeadcounts: DailyHeadcount[] = Array.from({ length: daysCount }, (_, dayIdx) => {
    let working = 0;
    let off = 0;
    let vacant = 0;

    for (const row of rows) {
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

  const sheet: StaffWorkResultSheet = {
    approvedRequestIds: options.approvedRequestIds,
    year: schedule.year,
    month: schedule.month,
    daysCount,
    rows,
    dailyHeadcounts,
    note: monthEdits?.note ?? "",
    finalized: Boolean(monthEdits?.finalized),
    managerApproved: Boolean(monthEdits?.managerApproved),
    managerApprovedAt: monthEdits?.managerApprovedAt
  };
  if (sheet.managerApproved && monthEdits?.approvalContent !== workResultApprovalContent(sheet)) {
    return { ...sheet, finalized: false, managerApproved: false, managerApprovedAt: undefined };
  }
  return sheet;
}

/**
 * 이전 달의 부족 시간을 다음 달 전월이월로 연속 연계 계산
 * - 2026년 11월 부족시간 기본값(DEFAULT_NOV_2026_NIGHT_SHORTAGE)에서 시작하여
 *   대상 월 직전 달까지 월별로 자동 누적 계산
 */
export function resolveNightPrevCarryoverChain(options: {
  targetYear: number;
  targetMonth: number;
  buildScheduleForMonth: (year: number, month: number) => MonthSchedule;
  scheduleCellEdits: Record<string, string>;
  nightStaffPositions: string[][];
  weekendStaff: string[];
  workResultByMonth: WorkResultByMonth;
  profiles: StaffAnnualLeaveProfiles;
}): Record<string, number> {
  const {
    targetYear,
    targetMonth,
    buildScheduleForMonth,
    scheduleCellEdits,
    nightStaffPositions,
    weekendStaff,
    workResultByMonth,
    profiles
  } = options;

  const targetSerial = targetYear * 12 + (targetMonth - 1);
  const nov2026Serial = 2026 * 12 + 10; // 2026-11

  if (targetSerial <= nov2026Serial) {
    // 2026-11 이전은 저장된 직전 월이 있으면 계산
    const prevDate = new Date(targetYear, targetMonth - 2, 1);
    const prevKey = workResultMonthKey(prevDate.getFullYear(), prevDate.getMonth() + 1);
    const prevEdits = workResultByMonth[prevKey];
    if (!prevEdits) return {};
    const prevSheet = buildStaffWorkResultSheet({
      schedule: buildScheduleForMonth(prevDate.getFullYear(), prevDate.getMonth() + 1),
      scheduleCellEdits,
      nightStaffPositions,
      weekendStaff,
      monthEdits: prevEdits,
      profiles
    });
    const out: Record<string, number> = {};
    for (const row of prevSheet.rows) {
      if (row.nightSettlement) out[row.member.id] = row.nightSettlement.shortageHours;
    }
    return out;
  }

  // 2026-11 마감 부족시간을 시작점으로 2026-12 .. (target - 1)까지 연쇄 계산
  let carryovers: Record<string, number> = { ...DEFAULT_NOV_2026_NIGHT_SHORTAGE };

  // 2026-11에 사용자가 수기 수정한 내역이 있으면 그 결과를 우선 반영
  const novEdits = workResultByMonth["2026-11"];
  if (novEdits && (Object.keys(novEdits.cells).length > 0 || Object.keys(novEdits.nightOverrides).length > 0)) {
    const novSheet = buildStaffWorkResultSheet({
      schedule: buildScheduleForMonth(2026, 11),
      scheduleCellEdits,
      nightStaffPositions,
      weekendStaff,
      monthEdits: novEdits,
      profiles
    });
    for (const row of novSheet.rows) {
      if (row.nightSettlement) carryovers[row.member.id] = row.nightSettlement.shortageHours;
    }
  }

  // 2026-12부터 대상 월 직전 달까지 순차 계산 (최대 36개월 안전 상한)
  const maxSteps = Math.min(36, targetSerial - (nov2026Serial + 1));
  for (let step = 0; step < maxSteps; step += 1) {
    const serial = nov2026Serial + 1 + step;
    const y = Math.floor(serial / 12);
    const m = (serial % 12) + 1;
    const key = workResultMonthKey(y, m);
    const monthSheet = buildStaffWorkResultSheet({
      schedule: buildScheduleForMonth(y, m),
      scheduleCellEdits,
      nightStaffPositions,
      weekendStaff,
      monthEdits: workResultByMonth[key],
      prevCarryoverByMemberId: carryovers,
      profiles
    });
    const nextCarryovers: Record<string, number> = { ...carryovers };
    for (const row of monthSheet.rows) {
      if (row.nightSettlement) {
        nextCarryovers[row.member.id] = row.nightSettlement.shortageHours;
      }
    }
    carryovers = nextCarryovers;
  }

  return carryovers;
}

export function getCompletedMonths(hireDateStr: string, refDate: Date): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDateStr)) return -1;
  const [hYear, hMonth, hDay] = hireDateStr.split("-").map(Number);
  const hireDate = new Date(hYear, hMonth - 1, hDay);
  if (Number.isNaN(hireDate.getTime()) || hireDate > refDate) return -1;

  let months =
    (refDate.getFullYear() - hYear) * 12 + (refDate.getMonth() - (hMonth - 1));
  if (refDate.getDate() < hDay) {
    months -= 1;
  }
  return Math.max(0, months);
}

export function calculateAnnualLeaveEntitlement(
  hireDateStr: string,
  year: number,
  month: number
): {
  completedMonths: number;
  tenureLabel: string;
  stageLabel: string;
  accruedDays: number;
  cycleStartYearMonth: string | null;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDateStr)) {
    return {
      completedMonths: -1,
      tenureLabel: "-",
      stageLabel: "입사일 미입력",
      accruedDays: 0,
      cycleStartYearMonth: null
    };
  }

  const refDate = new Date(year, month, 0);
  const completedMonths = getCompletedMonths(hireDateStr, refDate);

  if (completedMonths < 0) {
    return {
      completedMonths: -1,
      tenureLabel: "입사 전",
      stageLabel: "입사 전",
      accruedDays: 0,
      cycleStartYearMonth: null
    };
  }

  const years = Math.floor(completedMonths / 12);
  const remMonths = completedMonths % 12;
  const tenureLabel =
    years === 0
      ? `${remMonths}개월`
      : remMonths === 0
        ? `${years}년`
        : `${years}년 ${remMonths}개월`;

  const [hYear, hMonth] = hireDateStr.split("-").map(Number);

  if (completedMonths < 12) {
    return {
      completedMonths,
      tenureLabel,
      stageLabel: `1년 미만 (월 1개 · ${completedMonths}개)`,
      accruedDays: completedMonths,
      cycleStartYearMonth: workResultMonthKey(hYear, hMonth)
    };
  }

  // 1년 경과 시 15개 발생(월차 11 + 1년차 15 = 총 26개) 후 퇴사 시까지 추가 발생 없음
  return {
    completedMonths,
    tenureLabel,
    stageLabel: "1년 경과 (11+15=26개 · 추가발생 없음)",
    accruedDays: 26,
    cycleStartYearMonth: workResultMonthKey(hYear, hMonth)
  };
}

export function usedLeaveDaysFromMonthEdits(
  monthEdits: MonthWorkResultEdits | undefined,
  memberId: string
): number {
  if (!monthEdits) return 0;
  let used = 0;
  const prefix = `${memberId}:`;
  for (const [key, rawValue] of Object.entries(monthEdits.cells)) {
    if (!key.startsWith(prefix)) continue;
    const code = normalizeAttendanceCode(rawValue);
    if (code === "연") used += 1;
    else if (code === "반") used += 0.5;
  }
  return used;
}

function addCalendarMonths(year: number, month: number, day: number, monthsToAdd: number): Date {
  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  return new Date(targetYear, targetMonth - 1, Math.min(day, maxDay));
}

function formatYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

/**
 * 현재일(today)이 입사일 기준 2개월 또는 11개월 도래일의 7일 전 ~ 당일(0 <= D-day <= 7)인지 판별
 */
export function evaluateTenureMilestone(
  hireDateStr: string,
  today: Date = new Date()
): {
  milestoneAlert?: LeaveMilestoneAlert;
  milestoneTargetDate?: string;
  milestoneDaysLeft?: number;
  milestoneLabel?: string;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDateStr)) return {};
  const [hYear, hMonth, hDay] = hireDateStr.split("-").map(Number);
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const DAY_MS = 24 * 60 * 60 * 1000;

  const checks: Array<{ key: LeaveMilestoneAlert; months: number; title: string }> = [
    { key: "month2", months: 2, title: "입사 2개월" },
    { key: "month11", months: 11, title: "입사 11개월" }
  ];

  for (const item of checks) {
    const target = addCalendarMonths(hYear, hMonth, hDay, item.months);
    const daysLeft = Math.round((target.getTime() - todayMidnight.getTime()) / DAY_MS);
    if (daysLeft >= 0 && daysLeft <= 7) {
      const targetStr = formatYmd(target);
      const dLabel = daysLeft === 0 ? "D-Day" : `D-${daysLeft}`;
      return {
        milestoneAlert: item.key,
        milestoneTargetDate: targetStr,
        milestoneDaysLeft: daysLeft,
        milestoneLabel: `${item.title} ${dLabel} (${targetStr})`
      };
    }
  }

  return {};
}

export function buildAnnualLeaveRows(options: {
  sheet: StaffWorkResultSheet;
  profiles: StaffAnnualLeaveProfiles;
  workResultByMonth: WorkResultByMonth;
  today?: Date;
}): StaffAnnualLeaveRow[] {
  const { sheet, profiles, workResultByMonth, today = new Date() } = options;
  const currentKey = workResultMonthKey(sheet.year, sheet.month);

  // 입사일 빠른 순으로 전체 직원 정렬
  const sortedRows = [...sheet.rows].sort((a, b) =>
    compareByHireDateAsc(a.member, b.member, profiles)
  );

  return sortedRows.map((row, idx) => {
    const profile = profiles[row.member.id];
    const hireDate = profile?.hireDate ?? "";
    const adjustment = profile?.adjustment ?? 0;
    const note = profile?.note ?? "";
    const isNight = row.member.role === "N";

    const entitlement = calculateAnnualLeaveEntitlement(
      hireDate,
      sheet.year,
      sheet.month
    );

    const {
      milestoneAlert,
      milestoneTargetDate,
      milestoneDaysLeft,
      milestoneLabel
    } = evaluateTenureMilestone(hireDate, today);

    if (isNight) {
      return {
        no: idx + 1,
        member: row.member,
        hireDate,
        tenureLabel: entitlement.tenureLabel,
        stageLabel: "-",
        isNight: true,
        milestoneAlert,
        milestoneTargetDate,
        milestoneDaysLeft,
        milestoneLabel,
        accruedDays: null,
        adjustment: 0,
        priorUsedDays: null,
        currentMonthUsedDays: null,
        remainingDays: null,
        note
      };
    }

    const currentMonthUsedDays = row.summary.annual + row.summary.half * 0.5;
    const baselineMonth = profile?.baselineMonth;
    const baselineRemaining = profile?.baselineRemaining;

    // 11월 잔여연차 기준값이 있고, 현재 월이 기준월 이상이며 동일 연차 주기 이내인 경우
    if (
      baselineMonth &&
      baselineRemaining !== undefined &&
      /^\d{4}-\d{2}$/.test(baselineMonth) &&
      currentKey >= baselineMonth
    ) {
      const [bYear, bMonth] = baselineMonth.split("-").map(Number);
      const baselineEntitlement = calculateAnnualLeaveEntitlement(hireDate, bYear, bMonth);

      // 동일 연차 주기(cycleStartYearMonth 동일)면 기준월 잔여연차 + 추가발생 - 이후사용
      if (
        baselineEntitlement.cycleStartYearMonth &&
        entitlement.cycleStartYearMonth === baselineEntitlement.cycleStartYearMonth
      ) {
        const accruedDelta = entitlement.accruedDays - baselineEntitlement.accruedDays;
        let usedBetweenBaselineAndCurrent = 0;
        for (const [mKey, edits] of Object.entries(workResultByMonth)) {
          if (mKey > baselineMonth && mKey < currentKey) {
            usedBetweenBaselineAndCurrent += usedLeaveDaysFromMonthEdits(edits, row.member.id);
          }
        }
        const priorUsedUpToBaseline = Math.max(
          0,
          baselineEntitlement.accruedDays - baselineRemaining
        );
        const priorUsedDays = priorUsedUpToBaseline + usedBetweenBaselineAndCurrent;
        const remainingDays =
          baselineRemaining +
          accruedDelta +
          adjustment -
          usedBetweenBaselineAndCurrent -
          currentMonthUsedDays;

        return {
          no: idx + 1,
          member: row.member,
          hireDate,
          tenureLabel: entitlement.tenureLabel,
          stageLabel: entitlement.stageLabel,
          isNight: false,
          milestoneAlert,
          milestoneTargetDate,
          milestoneDaysLeft,
          milestoneLabel,
          accruedDays: entitlement.accruedDays,
          adjustment,
          priorUsedDays,
          currentMonthUsedDays,
          remainingDays,
          note
        };
      }
    }

    let priorUsedDays = 0;
    if (entitlement.cycleStartYearMonth) {
      for (const [mKey, edits] of Object.entries(workResultByMonth)) {
        if (mKey >= entitlement.cycleStartYearMonth && mKey < currentKey) {
          priorUsedDays += usedLeaveDaysFromMonthEdits(edits, row.member.id);
        }
      }
    }

    const remainingDays =
      entitlement.accruedDays + adjustment - priorUsedDays - currentMonthUsedDays;

    return {
      no: idx + 1,
      member: row.member,
      hireDate,
      tenureLabel: entitlement.tenureLabel,
      stageLabel: entitlement.stageLabel,
      isNight: false,
      milestoneAlert,
      milestoneTargetDate,
      milestoneDaysLeft,
      milestoneLabel,
      accruedDays: entitlement.accruedDays,
      adjustment,
      priorUsedDays,
      currentMonthUsedDays,
      remainingDays,
      note
    };
  });
}
