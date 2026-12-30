import {
  AttendanceCode,
  MonthWorkResultEdits,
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
