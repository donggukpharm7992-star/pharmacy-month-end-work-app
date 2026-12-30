import { StaffWorkResultRow, StaffWorkRole } from "./workResult";

export type StaffWorkConfirmation = {
  id: string; // `${monthKey}__${memberId}`
  monthKey: string; // YYYY-MM
  memberId: string; // e.g. "D:김서훈"
  memberName: string;
  confirmedByEmail: string;
  confirmedByName: string;
  confirmedByUid: string;
  confirmedAt: string; // ISO string
  snapshotHash: string;
};

export type StaffEmailMapping = {
  email: string; // normalized lowercase email
  memberId: string;
  memberName: string;
  role: StaffWorkRole;
  linkedAt: string;
  linkedByUid?: string;
};

export type ConfirmationState = "unconfirmed" | "confirmed" | "needs_reconfirm";

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function confirmationDocId(monthKey: string, memberId: string): string {
  return `${monthKey}__${memberId}`;
}

/**
 * 직원 1명의 해당 월 근무 결과 행 내용을 결정적(deterministic) 해시 문자열로 계산.
 * 확인 후 관리자가 해당 직원의 날짜별 근태 또는 나이트 정산(전월이월/연장)을 수정하면
 * 해시가 달라져 자동으로 "재확인 필요" 상태가 됩니다.
 */
export function computeRowConfirmationHash(row: StaffWorkResultRow): string {
  const payload = JSON.stringify({
    id: row.member.id,
    days: row.days,
    night: row.nightSettlement
      ? {
          w: row.nightSettlement.workHours,
          p: row.nightSettlement.prevCarryover,
          o: row.nightSettlement.overtimeHours,
          d: row.nightSettlement.calculatedWorkDays,
          s: row.nightSettlement.shortageHours
        }
      : null
  });

  // Simple deterministic 32-bit FNV-1a hash (fast, pure JS, browser/Node identical)
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function resolveRowConfirmationStatus(
  row: StaffWorkResultRow,
  confirmation: StaffWorkConfirmation | undefined
): {
  state: ConfirmationState;
  currentHash: string;
  confirmedAtLabel: string;
} {
  const currentHash = computeRowConfirmationHash(row);
  if (!confirmation) {
    return { state: "unconfirmed", currentHash, confirmedAtLabel: "" };
  }

  const confirmedAtLabel = formatConfirmedAt(confirmation.confirmedAt);
  if (confirmation.snapshotHash !== currentHash) {
    return { state: "needs_reconfirm", currentHash, confirmedAtLabel };
  }

  return { state: "confirmed", currentHash, confirmedAtLabel };
}

export function formatConfirmedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${m}/${d} ${hh}:${mm}`;
}

export function findMappingByEmail(
  mappings: Record<string, StaffEmailMapping>,
  email: string | null | undefined
): StaffEmailMapping | undefined {
  if (!email) return undefined;
  return mappings[normalizeEmail(email)];
}

export function findEmailByMemberId(
  mappings: Record<string, StaffEmailMapping>,
  memberId: string
): string {
  const found = Object.values(mappings).find((m) => m.memberId === memberId);
  return found?.email ?? "";
}
