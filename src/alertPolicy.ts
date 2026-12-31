import { useCallback, useEffect, useState } from "react";
import { StaffAnnualLeaveRow } from "./domain/workResult";
import { appStorage } from "./storage";

export const ACKNOWLEDGED_ALERTS_STORAGE_KEY = "pharmacy-app-acknowledged-alerts";

export type SimpleStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

export function loadAcknowledgedAlertKeys(storage: SimpleStorage = appStorage): string[] {
  const raw = storage.getItem(ACKNOWLEDGED_ALERTS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export function saveAcknowledgedAlertKeys(
  keys: string[],
  storage: SimpleStorage = appStorage
): void {
  const unique = Array.from(new Set(keys.filter((item) => item.length > 0)));
  storage.setItem(ACKNOWLEDGED_ALERTS_STORAGE_KEY, JSON.stringify(unique));
}

export function isAlertAcknowledged(
  alertKey: string,
  storage: SimpleStorage = appStorage
): boolean {
  if (!alertKey) return false;
  return loadAcknowledgedAlertKeys(storage).includes(alertKey);
}

export function acknowledgeAlertKey(
  alertKey: string,
  storage: SimpleStorage = appStorage
): string[] {
  if (!alertKey) return loadAcknowledgedAlertKeys(storage);
  const next = Array.from(new Set([...loadAcknowledgedAlertKeys(storage), alertKey]));
  saveAcknowledgedAlertKeys(next, storage);
  return next;
}

/**
 * 입사 2개월·11개월 도래 알림의 고유 키를 생성합니다.
 * 대상 직원이나 도래 시점이 바뀌면 새로운 키가 되어 알림이 다시 표시됩니다.
 */
export function buildMilestoneAlertKey(
  monthKey: string,
  milestoneRows: StaffAnnualLeaveRow[]
): string | null {
  if (milestoneRows.length === 0) return null;
  const signature = milestoneRows
    .map(
      (row) =>
        `${row.member.id}|${row.milestoneAlert ?? ""}|${row.milestoneTargetDate ?? ""}`
    )
    .sort()
    .join(",");
  return `milestone:${monthKey}:${signature}`;
}

/**
 * 앱 전역 알림 팝업 공통 정책 훅:
 * - closeTemporarily ("닫기"): 현재 세션에서만 닫히고, 다음번에 화면을 다시 열면 팝업으로 다시 표시됨
 * - confirmPermanently ("확인했습니다"): localStorage에 영구 저장되어 다시 뜨지 않음
 * - openManually: 알림 버튼 클릭 시 언제든 수동으로 다시 열 수 있음
 */
export function usePersistentAlertPopup(alertKey: string | null, enabled: boolean) {
  const [acknowledgedKeys, setAcknowledgedKeys] = useState<string[]>(() =>
    loadAcknowledgedAlertKeys()
  );
  const [sessionClosedKeys, setSessionClosedKeys] = useState<string[]>([]);
  const [manualOpen, setManualOpen] = useState(false);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === ACKNOWLEDGED_ALERTS_STORAGE_KEY) {
        setAcknowledgedKeys(loadAcknowledgedAlertKeys());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const isAcknowledged = Boolean(alertKey && acknowledgedKeys.includes(alertKey));
  const isSessionClosed = Boolean(alertKey && sessionClosedKeys.includes(alertKey));
  const isOpen = Boolean(
    alertKey && (manualOpen || (enabled && !isAcknowledged && !isSessionClosed))
  );

  const closeTemporarily = useCallback(() => {
    setManualOpen(false);
    if (!alertKey) return;
    setSessionClosedKeys((current) =>
      current.includes(alertKey) ? current : [...current, alertKey]
    );
  }, [alertKey]);

  const confirmPermanently = useCallback(() => {
    setManualOpen(false);
    if (!alertKey) return;
    const next = acknowledgeAlertKey(alertKey);
    setAcknowledgedKeys(next);
  }, [alertKey]);

  const openManually = useCallback(() => {
    if (!alertKey) return;
    setManualOpen(true);
  }, [alertKey]);

  return {
    isOpen,
    isAcknowledged,
    closeTemporarily,
    confirmPermanently,
    openManually
  };
}
