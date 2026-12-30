import { daysInMonth } from "./calendar";
import { MonthSchedule } from "./schedule";

export type StaffWorkRole = "N" | "D";

export type AttendanceCode =
  | ""
  | "N"
  | "O"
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
};

export type WorkResultByMonth = Record<string, MonthWorkResultEdits>;

export type StaffAnnualLeaveProfile = {
  hireDate: string;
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
};

export type StaffAnnualLeaveRow = {
  no: number;
  member: StaffWorkResultMember;
  hireDate: string;
  tenureLabel: string;
  stageLabel: string;
  accruedDays: number;
  adjustment: number;
  priorUsedDays: number;
  currentMonthUsedDays: number;
  remainingDays: number;
  note: string;
};

export const NIGHT_SHIFT_HOURS = 11;
export const STANDARD_DAY_HOURS = 8;

export const ATTENDANCE_CODE_OPTIONS: AttendanceCode[] = [
  "",
  "O",
  "off",
  "HD",
  "N",
  "연",
  "반",
  "병",
  "공",
  "육"
];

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
  if (upper === "O") return "O";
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

export function extractScheduleMembers(
  schedule: MonthSchedule,
  scheduleCellEdits: Record<string, string>,
  nightStaffPositions: string[][],
  weekendStaff: string[]
): StaffWorkResultMember[] {
  const members: StaffWorkResultMember[] = [];
  const seen = new Set<string>();

  const pushUnique = (role: StaffWorkRole, rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    const id = staffMemberId(role, name);
    if (seen.has(id)) return;
    seen.add(id);
    members.push({ id, role, name });
  };

  for (const pair of nightStaffPositions) {
    for (const name of pair) {
      pushUnique("N", name);
    }
  }

  for (const day of schedule.days) {
    const nightRaw =
      scheduleCellEdits[`${day.dateKey}:nightStaff`] ?? day.nightStaff.join("/");
    for (const name of parseDutyNames(nightRaw)) {
      pushUnique("N", name);
    }
  }

  for (const name of weekendStaff) {
    pushUnique("D", name);
  }

  for (const day of schedule.days) {
    const morningRaw =
      scheduleCellEdits[`${day.dateKey}:morningStaff`] ?? day.morningStaff.join("/");
    const lowerRaw =
      scheduleCellEdits[`${day.dateKey}:lowerMorningStaff`] ?? day.lowerMorningStaff.join("/");
    for (const name of [...parseDutyNames(morningRaw), ...parseDutyNames(lowerRaw)]) {
      pushUnique("D", name);
    }
  }

  return members;
}

export function buildDefaultDayCodesForMember(
  member: StaffWorkResultMember,
  schedule: MonthSchedule,
  scheduleCellEdits: Record<string, string>
): AttendanceCode[] {
  return schedule.days.map((day) => {
    if (member.role === "N") {
      const nightRaw =
        scheduleCellEdits[`${day.dateKey}:nightStaff`] ?? day.nightStaff.join("/");
      const nightNames = parseDutyNames(nightRaw);
      return nightNames.includes(member.name) ? "N" : "";
    }

    const isOffDay = day.weekday === 0 || day.weekday === 6 || day.holiday;
    if (!isOffDay) return "O";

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
    if (code === "O") counts.work += 1;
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

export function buildStaffWorkResultSheet(options: {
  schedule: MonthSchedule;
  scheduleCellEdits: Record<string, string>;
  nightStaffPositions: string[][];
  weekendStaff: string[];
  monthEdits?: MonthWorkResultEdits;
  prevCarryoverByMemberId?: Record<string, number>;
}): StaffWorkResultSheet {
  const {
    schedule,
    scheduleCellEdits,
    nightStaffPositions,
    weekendStaff,
    monthEdits,
    prevCarryoverByMemberId = {}
  } = options;

  const members = extractScheduleMembers(
    schedule,
    scheduleCellEdits,
    nightStaffPositions,
    weekendStaff
  );
  const daysCount = daysInMonth(schedule.year, schedule.month);

  const rows: StaffWorkResultRow[] = members.map((member, index) => {
    const baseCodes = buildDefaultDayCodesForMember(member, schedule, scheduleCellEdits);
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
      if (code === "O" || code === "HD" || code === "N" || code === "반") {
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
    year: schedule.year,
    month: schedule.month,
    daysCount,
    rows,
    dailyHeadcounts,
    note: monthEdits?.note ?? "",
    finalized: Boolean(monthEdits?.finalized)
  };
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

  if (completedMonths < 24) {
    return {
      completedMonths,
      tenureLabel,
      stageLabel: "2년 이내 (월차 11 + 1년차 15 = 26개)",
      accruedDays: 26,
      cycleStartYearMonth: workResultMonthKey(hYear, hMonth)
    };
  }

  const accruedDays = Math.min(25, 15 + Math.floor((years - 1) / 2));
  return {
    completedMonths,
    tenureLabel,
    stageLabel: `${years + 1}년차 (${accruedDays}개)`,
    accruedDays,
    cycleStartYearMonth: workResultMonthKey(hYear + years, hMonth)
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

export function buildAnnualLeaveRows(options: {
  sheet: StaffWorkResultSheet;
  profiles: StaffAnnualLeaveProfiles;
  workResultByMonth: WorkResultByMonth;
}): StaffAnnualLeaveRow[] {
  const { sheet, profiles, workResultByMonth } = options;
  const currentKey = workResultMonthKey(sheet.year, sheet.month);

  return sheet.rows.map((row) => {
    const profile = profiles[row.member.id];
    const hireDate = profile?.hireDate ?? "";
    const adjustment = profile?.adjustment ?? 0;
    const note = profile?.note ?? "";

    const entitlement = calculateAnnualLeaveEntitlement(
      hireDate,
      sheet.year,
      sheet.month
    );

    const currentMonthUsedDays = row.summary.annual + row.summary.half * 0.5;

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
      no: row.no,
      member: row.member,
      hireDate,
      tenureLabel: entitlement.tenureLabel,
      stageLabel: entitlement.stageLabel,
      accruedDays: entitlement.accruedDays,
      adjustment,
      priorUsedDays,
      currentMonthUsedDays,
      remainingDays,
      note
    };
  });
}
