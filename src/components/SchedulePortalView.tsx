import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  LogIn,
  LogOut,
  Plus,
  Send,
  UserCheck,
  X
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { buildScheduleWeeks, MonthSchedule } from "../domain/schedule";
import {
  buildLeaveApplicationForms,
  filterVisibleLeaveForms,
  isLeaveFormRequestType,
  parseLeaveReasonAndContact
} from "../domain/leaveForm";
import {
  buildDailyPortalOverlay,
  encodeRequestTransferCode,
  evaluatePortalRequestApproval,
  filterVisibleAnnualLeaveRows,
  filterVisiblePortalRequests,
  isWithinAutoApproveHours,
  PORTAL_REQUEST_TYPE_LABELS,
  PortalRequesterGroup,
  PortalRequestType,
  ScheduleChangeRequest
} from "../domain/schedulePortal";
import {
  computeRowConfirmationHash,
  confirmationDocId,
  findMappingByEmail,
  normalizeEmail,
  resolveRowConfirmationStatus,
  StaffEmailMapping,
  StaffWorkConfirmation
} from "../domain/workConfirmation";
import {
  ROLE_LABELS,
  StaffAnnualLeaveRow,
  StaffWorkResultRow,
  StaffWorkResultSheet,
  StaffWorkRole,
  workResultMonthKey
} from "../domain/workResult";
import { AuthUserSummary } from "../firebaseSync";
import { scheduleDutyRows } from "../scheduleExcel";
import { LeaveFormPanel } from "./LeaveFormPanel";

type PortalViewTab = "schedule" | "workResult" | "annualLeave" | "leaveForms";

type SchedulePortalViewProps = {
  schedule: MonthSchedule;
  scheduleSubtitle: string;
  scheduleCellEdits: Record<string, string>;
  workResultSheet: StaffWorkResultSheet;
  leaveRows: StaffAnnualLeaveRow[];
  nightStaffNames: string[];
  dayStaffNames: string[];
  pharmacistNames: string[];
  requests: ScheduleChangeRequest[];
  onSubmitRequest: (request: ScheduleChangeRequest) => Promise<ScheduleChangeRequest["status"] | "withdrawn">;
  onApproveSwapRequest: (request: ScheduleChangeRequest, approverName: string) => Promise<void>;
  onRejectSwapRequest: (requestId: string) => Promise<void>;
  onMoveMonth: (direction: -1 | 1) => void;
  visibleMonthKeys: string[];
  monthsLoading?: boolean;
  onReturnAdmin?: () => void;
  firebaseReady: boolean;
  authUser: AuthUserSummary | null;
  authLoading?: boolean;
  isAdmin?: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  emailMappings: Record<string, StaffEmailMapping>;
  onBindEmailMapping: (mapping: StaffEmailMapping) => Promise<void>;
  confirmations: Record<string, StaffWorkConfirmation>;
  onConfirmRow: (confirmation: StaffWorkConfirmation) => Promise<void>;
};

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

export function SchedulePortalView({
  schedule,
  scheduleSubtitle,
  scheduleCellEdits,
  workResultSheet,
  leaveRows,
  nightStaffNames,
  dayStaffNames,
  pharmacistNames,
  requests,
  onSubmitRequest,
  onApproveSwapRequest,
  onRejectSwapRequest,
  onMoveMonth,
  visibleMonthKeys,
  monthsLoading = false,
  onReturnAdmin,
  firebaseReady,
  authUser,
  authLoading = false,
  isAdmin = false,
  onSignInGoogle,
  onSignOutGoogle,
  emailMappings,
  onBindEmailMapping,
  confirmations,
  onConfirmRow
}: SchedulePortalViewProps) {
  const monthKey = workResultMonthKey(schedule.year, schedule.month);
  const currentMonthIdx = visibleMonthKeys.indexOf(monthKey);
  const canMovePrev = currentMonthIdx > 0;
  const canMoveNext =
    currentMonthIdx >= 0 && currentMonthIdx < visibleMonthKeys.length - 1;
  const hasApprovedMonth =
    (!firebaseReady || (Boolean(authUser) && !monthsLoading)) &&
    currentMonthIdx >= 0;
  const weeks = useMemo(() => buildScheduleWeeks(schedule, false), [schedule]);
  const defaultDate = `${monthKey}-01`;

  const [group, setGroup] = useState<PortalRequesterGroup>("staff");
  const [staffRole, setStaffRole] = useState<StaffWorkRole>("D");
  const [requesterName, setRequesterName] = useState("");
  const [swapTargetName, setSwapTargetName] = useState("");
  const [dateKey, setDateKey] = useState(defaultDate);
  const [requestType, setRequestType] = useState<PortalRequestType>("annual");
  const [reason, setReason] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  const [deciding, setDeciding] = useState(false);
  useEffect(() => {
    setEmergencyContact("");
    setReason("");
    setFeedback("");
  }, [authUser?.uid]);
  const [feedback, setFeedback] = useState("");
  const [authError, setAuthError] = useState("");
  const [selectedBindMemberId, setSelectedBindMemberId] = useState("");
  const [confirmBusyId, setConfirmBusyId] = useState("");
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [activePortalTab, setActivePortalTab] = useState<PortalViewTab>("schedule");
  const [selectedWeekFilter, setSelectedWeekFilter] = useState<"all" | number>("all");
  const [mobileRequestSheetOpen, setMobileRequestSheetOpen] = useState(false);

  const isKakaoInApp =
    typeof navigator !== "undefined" && /KAKAOTALK/i.test(navigator.userAgent);
  const isAndroid =
    typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  const chromeIntentUrl =
    typeof window !== "undefined"
      ? `intent://${window.location.href.replace(/^https?:\/\//i, "")}#Intent;scheme=https;package=com.android.chrome;end`
      : "";

  const myMapping = useMemo(
    () => findMappingByEmail(emailMappings, authUser?.email),
    [authUser?.email, emailMappings]
  );

  // 일반 직원이 Google 로그인 + 본인 계정 연결된 경우 직군·근무구분·신청자 이름을 본인 정보로 자동 고정
  const isLockedToSelf = !isAdmin && Boolean(myMapping);
  const canPickAnyRequester = isAdmin || !firebaseReady;

  useEffect(() => {
    if (isLockedToSelf && myMapping) {
      setGroup("staff");
      setStaffRole(myMapping.role);
      setRequesterName(myMapping.memberName);
      return;
    }
    if (!authUser && firebaseReady) {
      setRequesterName("");
    }
  }, [authUser, firebaseReady, isLockedToSelf, myMapping]);

  const effectiveGroup: PortalRequesterGroup =
    isLockedToSelf ? "staff" : group;
  const effectiveStaffRole: StaffWorkRole =
    isLockedToSelf && myMapping ? myMapping.role : staffRole;
  const effectiveRequesterName =
    isLockedToSelf && myMapping ? myMapping.memberName : requesterName;

  const myWorkResultRow = useMemo(
    () =>
      myMapping
        ? workResultSheet.rows.find((r) => r.member.id === myMapping.memberId) ?? null
        : null,
    [myMapping, workResultSheet.rows]
  );

  const myLeaveRow = useMemo(
    () =>
      myMapping ? leaveRows.find((r) => r.member.id === myMapping.memberId) ?? null : null,
    [leaveRows, myMapping]
  );

  const visibleLeaveRows = useMemo(
    () =>
      filterVisibleAnnualLeaveRows({
        leaveRows,
        isAdmin,
        mappedMemberId: myMapping?.memberId
      }),
    [isAdmin, leaveRows, myMapping?.memberId]
  );

  const monthLeaveForms = useMemo(
    () =>
      buildLeaveApplicationForms({
        requests,
        leaveRows,
        monthKey
      }),
    [leaveRows, monthKey, requests]
  );

  const visibleLeaveForms = useMemo(
    () =>
      filterVisibleLeaveForms({
        forms: monthLeaveForms,
        isAdmin,
        firebaseReady,
        authUserEmail: authUser?.email,
        authUserUid: authUser?.uid,
        mappedMemberId: myMapping?.memberId,
        mappedMemberName: myMapping?.memberName
      }),
    [
      authUser?.email,
      authUser?.uid,
      firebaseReady,
      isAdmin,
      monthLeaveForms,
      myMapping?.memberId,
      myMapping?.memberName
    ]
  );

  const requestsById = useMemo(() => {
    const map: Record<string, ScheduleChangeRequest> = {};
    for (const r of requests) map[r.id] = r;
    return map;
  }, [requests]);

  const visibleWeeks = useMemo(
    () =>
      selectedWeekFilter === "all"
        ? weeks
        : weeks.filter((w) => w.index === selectedWeekFilter),
    [selectedWeekFilter, weeks]
  );

  async function handleGoogleLogin() {
    setAuthError("");
    try {
      await onSignInGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Google 로그인 중 오류가 발생했습니다."
      );
    }
  }

  async function handleBindSelf() {
    if (!authUser || !selectedBindMemberId) return;
    const row = workResultSheet.rows.find((r) => r.member.id === selectedBindMemberId);
    if (!row) return;
    setAuthError("");
    try {
      await onBindEmailMapping({
        email: normalizeEmail(authUser.email),
        memberId: row.member.id,
        memberName: row.member.name,
        role: row.member.role,
        linkedAt: new Date().toISOString(),
        linkedByUid: authUser.uid
      });
      setFeedback(`${row.member.name}님과 Google 계정(${authUser.email})이 연결되었습니다.`);
    } catch {
      setAuthError("본인 계정 연결 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  async function handleConfirmMyRow(row: StaffWorkResultRow) {
    if (!authUser || !myMapping || myMapping.memberId !== row.member.id) return;
    setConfirmBusyId(row.member.id);
    setAuthError("");
    try {
      const confirmation: StaffWorkConfirmation = {
        id: confirmationDocId(monthKey, row.member.id),
        monthKey,
        memberId: row.member.id,
        memberName: row.member.name,
        confirmedByEmail: normalizeEmail(authUser.email),
        confirmedByName: authUser.displayName,
        confirmedByUid: authUser.uid,
        confirmedAt: new Date().toISOString(),
        snapshotHash: computeRowConfirmationHash(row)
      };
      await onConfirmRow(confirmation);
      setFeedback(
        `${schedule.year}년 ${schedule.month}월 ${row.member.name}님 근무 결과표 본인 확인이 완료되었습니다.`
      );
    } catch {
      setAuthError("본인 확인 저장 중 오류가 발생했습니다.");
    } finally {
      setConfirmBusyId("");
    }
  }

  const nameChoices = useMemo(() => {
    if (effectiveGroup === "pharmacist") return pharmacistNames;
    return effectiveStaffRole === "N" ? nightStaffNames : dayStaffNames;
  }, [dayStaffNames, effectiveGroup, effectiveStaffRole, nightStaffNames, pharmacistNames]);

  const swapNameChoices = useMemo(
    () => nameChoices.filter((name) => name.trim() !== effectiveRequesterName.trim()),
    [effectiveRequesterName, nameChoices]
  );

  const monthRequests = useMemo(
    () =>
      requests
        .filter((r) => r.monthKey === monthKey)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [monthKey, requests]
  );

  const visibleMonthRequests = useMemo(
    () =>
      filterVisiblePortalRequests({
        requests,
        monthKey,
        isAdmin,
        firebaseReady,
        authUserEmail: authUser?.email,
        authUserUid: authUser?.uid,
        mappedMemberName: myMapping?.memberName
      }),
    [authUser?.email, authUser?.uid, firebaseReady, isAdmin, monthKey, myMapping?.memberName, requests]
  );

  // 로그인한 본인(연결된 직원 이름)이 대신할 사람(교대 대상자)으로 지정된 대기 중 당직/나이트 변경 요청
  const pendingSwapRequestsForMe = useMemo(() => {
    if (!myMapping) return [];
    const myName = myMapping.memberName.trim();
    return monthRequests.filter(
      (r) =>
        r.status === "pending" &&
        (r.requestType === "duty_swap" || r.requestType === "night_change") &&
        r.swapTargetName?.trim() === myName
    );
  }, [monthRequests, myMapping]);

  const effectiveDateKey = dateKey.startsWith(monthKey) ? dateKey : defaultDate;
  const needsSwapTarget =
    requestType === "duty_swap" || requestType === "night_change";

  const approvalEval = useMemo(
    () =>
      evaluatePortalRequestApproval({
        schedule,
        workResultSheet,
        requests,
        dateKey: effectiveDateKey,
        requestType,
        group: effectiveGroup,
        requesterName: effectiveRequesterName
      }),
    [
      effectiveDateKey,
      effectiveGroup,
      effectiveRequesterName,
      requestType,
      requests,
      schedule,
      workResultSheet
    ]
  );

  const dailyOverlay = useMemo(
    () => buildDailyPortalOverlay(schedule, workResultSheet, requests, scheduleCellEdits),
    [requests, schedule, scheduleCellEdits, workResultSheet]
  );

  const isBlockedWithoutReason =
    approvalEval.isLeaveType && approvalEval.isBlockedDay && reason.trim().length === 0;

  const withdrawingDuty = requestType === "duty_cancel" && monthRequests.some(req =>
    req.status === "pending" && req.requestType === "duty_assign" && req.dateKey === effectiveDateKey &&
    req.group === effectiveGroup && req.requesterName === effectiveRequesterName.trim() &&
    (req.staffRole ?? "D") === (effectiveGroup === "staff" ? effectiveStaffRole : "D"));

  async function decideSwap(req: ScheduleChangeRequest, approve: boolean) {
    if (deciding) return;
    if (approve && !isWithinAutoApproveHours()) {
      setFeedback("근무시간 외에는 관리자 승인이 필요합니다.");
      return;
    }
    setDeciding(true);
    try {
      if (approve) await onApproveSwapRequest(req, myMapping?.memberName ?? authUser?.displayName ?? "");
      else await onRejectSwapRequest(req.id);
      setFeedback(`[${req.dateKey}] 당직 변경 신청을 ${approve ? "승인" : "거절"}했습니다.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "처리하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setDeciding(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (firebaseReady && !authUser) {
      setFeedback("먼저 상단에서 'Google로 로그인'을 완료해야 관리자에게 자동 전송됩니다.");
      return;
    }
    const trimmedName = effectiveRequesterName.trim();
    if (!trimmedName) {
      setFeedback("신청자 이름을 선택하거나 입력해 주세요.");
      return;
    }

    if (approvalEval.isLeaveType && approvalEval.isBlockedDay && !reason.trim()) {
      setFeedback(
        `[${effectiveDateKey}]은 휴가 금지일(${approvalEval.blockedTitles.join(", ")})입니다. 기본 휴가 신청이 제한되며, 예외 사유를 입력해 주세요.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const isStaffLeaveForm = effectiveGroup === "staff" && isLeaveFormRequestType(requestType);
    if (needsSwapTarget && !swapNameChoices.includes(swapTargetName.trim())) {
      setFeedback("목록에서 교대 대상자를 선택해 주세요.");
      return;
    }

    const req: ScheduleChangeRequest = {
      id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      monthKey,
      group: effectiveGroup,
      staffRole: effectiveGroup === "staff" ? effectiveStaffRole : undefined,
      requesterName: trimmedName,
      swapTargetName: needsSwapTarget ? swapTargetName.trim() || undefined : undefined,
      dateKey: effectiveDateKey,
      requestType,
      reason: reason.trim(),
      emergencyContact: isStaffLeaveForm ? emergencyContact.trim() || undefined : undefined,
      status: "pending",
      createdAt: nowIso
    };

    setSubmittingRequest(true);
    try {
      const result = await onSubmitRequest(req);
      setReason("");
      setSwapTargetName("");
      setMobileRequestSheetOpen(false);
      setFeedback(result === "withdrawn"
        ? `[${effectiveDateKey}] 승인 대기 중인 당직 입력 신청을 철회했습니다.`
        : result === "approved"
          ? `[${effectiveDateKey}] ${trimmedName}님의 ${PORTAL_REQUEST_TYPE_LABELS[requestType]} 신청이 승인되어 반영되었습니다.`
          : `[${effectiveDateKey}] ${trimmedName}님의 ${PORTAL_REQUEST_TYPE_LABELS[requestType]} 신청이 승인 대기로 등록되었습니다.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setSubmittingRequest(false);
    }
  }

  async function handleCopyCode(req: ScheduleChangeRequest) {
    const code = encodeRequestTransferCode(req);
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("신청 코드를 복사했습니다. 다른 PC/모바일에서 접속한 경우 관리자에게 전달해 주세요.");
    } catch {
      window.prompt("아래 신청 코드를 복사하여 관리자에게 전달해 주세요.", code);
    }
  }

  const requestFormContent = (
    <>
      <form className="portal-form" onSubmit={handleSubmit}>
        <div className="portal-field-row">
          <label>
            <span>직군</span>
            <select
              value={effectiveGroup}
              disabled={isLockedToSelf}
              onChange={(e) => {
                const next = e.currentTarget.value as PortalRequesterGroup;
                setGroup(next);
                setRequesterName("");
              }}
            >
              <option value="staff">직원 (위탁)</option>
              <option value="pharmacist">약사</option>
            </select>
          </label>

          {effectiveGroup === "staff" && (
            <label>
              <span>근무 구분</span>
              <select
                value={effectiveStaffRole}
                disabled={isLockedToSelf}
                onChange={(e) => {
                  setStaffRole(e.currentTarget.value as StaffWorkRole);
                  setRequesterName("");
                }}
              >
                <option value="D">D (데이)</option>
                <option value="N">N (나이트)</option>
              </select>
            </label>
          )}
        </div>

        <div className="portal-field-row">
          <label>
            <span>신청자 이름</span>
            <input
              type="text"
              list={canPickAnyRequester ? "portal-name-list" : undefined}
              value={effectiveRequesterName}
              readOnly={isLockedToSelf}
              disabled={isLockedToSelf}
              placeholder={
                firebaseReady && !authUser
                  ? "로그인 후 자동 입력"
                  : "본인 이름 입력"
              }
              onChange={(e) => setRequesterName(e.currentTarget.value)}
              required
            />
            {canPickAnyRequester && (
              <datalist id="portal-name-list">
                {nameChoices.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            )}
          </label>

          <label>
            <span>적용 날짜</span>
            <input
              type="date"
              value={effectiveDateKey}
              min={`${monthKey}-01`}
              max={`${monthKey}-${String(schedule.days.length).padStart(2, "0")}`}
              onChange={(e) => setDateKey(e.currentTarget.value)}
              required
            />
          </label>
        </div>

        <div className="portal-field-row">
          <label>
            <span>변경 / 신청 유형</span>
            <select
              value={requestType}
              onChange={(e) => setRequestType(e.currentTarget.value as PortalRequestType)}
            >
              {Object.entries(PORTAL_REQUEST_TYPE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          {needsSwapTarget && (
            <label>
              <span>교대 대상자</span>
              <input
                type="text"
                required
                list="portal-swap-name-list"
                value={swapTargetName}
                placeholder="교대할 직원/약사 이름"
                onChange={(e) => setSwapTargetName(e.currentTarget.value)}
              />
              <datalist id="portal-swap-name-list">
                {swapNameChoices.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
          )}
        </div>

        <label>
          <span>
            사유 / 메모
            {approvalEval.isLeaveType && approvalEval.isBlockedDay
              ? " (휴가 금지일 예외 신청 시 필수)"
              : ""}
          </span>
          <input
            type="text"
            maxLength={300}
            value={reason}
            placeholder={
              approvalEval.isLeaveType && approvalEval.isBlockedDay
                ? "휴가 금지일 예외 사유를 입력해 주세요"
                : "예: 연차 사용, 예비군 공가, 신입 교육, 당직 교대 등"
            }
            onChange={(e) => setReason(e.currentTarget.value)}
          />
        </label>

        {effectiveGroup === "staff" && isLeaveFormRequestType(requestType) && (
          <label>
            <span>긴급연락처 (휴가원 자동 기재 · 선택)</span>
            <input
              type="tel"
              maxLength={40}
              value={emergencyContact}
              placeholder="예: 010-1234-5678"
              onChange={(e) => setEmergencyContact(e.currentTarget.value)}
            />
          </label>
        )}

        {requestType === "duty_cancel" && (
          <div className="portal-policy-notice">
            {withdrawingDuty ? "승인 대기 중인 당직 입력 신청을 즉시 철회합니다."
              : "관리자가 취소를 승인하면 근무표와 근무 결과표에 반영됩니다."}
          </div>
        )}
        {approvalEval.isLeaveType && approvalEval.isBlockedDay && (
          <div className="portal-policy-notice blocked">{approvalEval.summary}</div>
        )}

        <button
          type="submit"
          className="wr-primary-btn portal-submit-btn"
          disabled={
            submittingRequest ||
            (firebaseReady && !authUser) ||
            isBlockedWithoutReason
          }
        >
          <Send size={15} />{" "}
          {submittingRequest
            ? "처리 중..."
            : firebaseReady && !authUser
              ? "상단에서 Google 로그인 후 신청 가능"
              : isBlockedWithoutReason
                ? "휴가 금지일 — 사유 입력 후 신청 가능"
                : withdrawingDuty ? "당직 신청 철회" : requestType === "duty_cancel" ? "당직 취소 신청" : "신청 등록"}
        </button>
      </form>

      {feedback && (
        <p className="wr-status-message" role="status">
          {feedback}
        </p>
      )}
    </>
  );

  const requestHistoryList = (
    <div className="portal-request-list">
      <h3>
        {schedule.year}년 {schedule.month}월{" "}
        {isAdmin || !firebaseReady ? "신청 현황" : "내 신청 현황"} (
        {visibleMonthRequests.length}건)
      </h3>
      {firebaseReady && !authUser && !isAdmin ? (
        <p className="portal-empty">Google 로그인 후 본인 신청 내역을 확인할 수 있습니다.</p>
      ) : visibleMonthRequests.length === 0 ? (
        <p className="portal-empty">등록된 신청 내역이 없습니다.</p>
      ) : (
        <ul>
          {visibleMonthRequests.map((req) => (
            <li key={req.id} className={`portal-req-item status-${req.status}`}>
              <div className="portal-req-main">
                <strong>
                  [{req.group === "staff" ? `직원 ${req.staffRole ?? "D"}` : "약사"}]{" "}
                  {req.requesterName}
                </strong>
                <span>
                  {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                  {req.swapTargetName ? ` (교대: ${req.swapTargetName})` : ""}
                </span>
                {req.reason && (
                  <small>{parseLeaveReasonAndContact(req.reason).reason}</small>
                )}
              </div>
              <div className="portal-req-meta">
                <span className={`portal-status-pill ${req.status}`}>
                  {req.status === "pending"
                    ? req.swapTargetName &&
                      (req.requestType === "duty_swap" || req.requestType === "night_change")
                      ? `${req.swapTargetName} 승인 대기`
                      : "승인 대기"
                    : req.status === "approved"
                      ? "승인"
                      : "반려"}
                </span>
                {req.status === "pending" &&
                  myMapping &&
                  req.swapTargetName?.trim() === myMapping.memberName.trim() &&
                  (req.requestType === "duty_swap" || req.requestType === "night_change") &&
                  isWithinAutoApproveHours() && (
                    <button
                      type="button"
                      className="wr-approve-btn"
                      disabled={deciding}
                      onClick={() => void decideSwap(req, true)}
                    >
                      <CheckCircle2 size={13} /> 당직 변경 승인
                    </button>
                  )}
                {!firebaseReady && req.status === "pending" && (
                  <button
                    type="button"
                    className="quiet portal-copy-btn"
                    onClick={() => handleCopyCode(req)}
                  >
                    <Copy size={13} /> 코드 복사
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="portal-brand">
          <CalendarDays size={22} />
          <div>
            <h1>
              {hasApprovedMonth
                ? `${schedule.year}년 ${String(schedule.month).padStart(2, "0")}월 약제팀 근무표 · 변경/휴가/당직 신청`
                : "약제팀 근무표 · 변경/휴가/당직 신청"}
            </h1>
            <p>
              직원·약사가 근무표를 확인하고 휴가·당직·신입 교육 변경을 입력하면 관리자 승인 즉시 근무
              결과표에 반영됩니다.
            </p>
          </div>
        </div>
        <div className="portal-header-actions">
          <div className="month-control">
            <button
              type="button"
              onClick={() => onMoveMonth(-1)}
              disabled={!canMovePrev}
              aria-label="이전 연동 월"
            >
              <ChevronLeft size={16} />
            </button>
            <div>
              <span>연동 월</span>
              <strong>
                {hasApprovedMonth
                  ? `${schedule.year}년 ${String(schedule.month).padStart(2, "0")}월`
                  : firebaseReady && !authUser
                    ? "로그인 필요"
                    : monthsLoading
                      ? "불러오는 중"
                      : "승인 대기"}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => onMoveMonth(1)}
              disabled={!canMoveNext}
              aria-label="다음 연동 월"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {onReturnAdmin && (
            <button type="button" className="quiet" onClick={onReturnAdmin}>
              <ArrowLeft size={15} /> 관리자 화면
            </button>
          )}
        </div>
      </header>

      <section className="panel portal-auth-bar">
        {isKakaoInApp && (
          <div className="portal-kakao-banner">
            <div>
              <strong>카카오톡 안에서는 Google 로그인이 제한됩니다</strong>
              <p>
                {isAndroid
                  ? "아래 버튼을 눌러 크롬으로 열면 Google 로그인 후 자동 전송·본인 확인이 가능합니다."
                  : "우측 하단 ⋮ (또는 공유 버튼) → 'Safari/다른 브라우저로 열기'를 눌러 접속해 주세요."}
              </p>
            </div>
            {isAndroid && (
              <a href={chromeIntentUrl} className="wr-portal-link-btn">
                크롬(Chrome)으로 열기
              </a>
            )}
          </div>
        )}
        {!firebaseReady ? (
          <div className="portal-auth-info">
            <UserCheck size={18} />
            <div>
              <strong>Google 로그인 연동 대기 중</strong>
              <p>
                관리자가 Firebase 프로젝트 설정을 연결하면 각자 개인 Google 아이디로 로그인해 아래
                근무 결과표에서 본인 확인을 남길 수 있습니다.
              </p>
            </div>
          </div>
        ) : authLoading ? (
          <div className="portal-auth-info">
            <UserCheck size={18} />
            <div>
              <strong>로그인 상태 확인 중...</strong>
              <p>기존에 로그인한 계정을 불러오고 있습니다.</p>
            </div>
          </div>
        ) : !authUser ? (
          <div className="portal-auth-row">
            <div className="portal-auth-info">
              <UserCheck size={18} />
              <div>
                <strong>개인 Google 계정으로 로그인해 본인 근무 결과표를 확인하세요</strong>
                <p>
                  최초 1회 본인 이름과 연결하면 본인 행의 &lsquo;본인 확인&rsquo; 버튼만 활성화됩니다.
                </p>
              </div>
            </div>
            <button type="button" className="wr-primary-btn" onClick={handleGoogleLogin}>
              <LogIn size={15} /> Google로 로그인
            </button>
          </div>
        ) : (
          <div className="portal-auth-logged-in">
            <div className="portal-auth-row">
              <div className="portal-auth-info">
                <UserCheck size={18} />
                <div>
                  <strong>
                    {myMapping
                      ? `${myMapping.memberName} (${ROLE_LABELS[myMapping.role]})님으로 본인 확인 연결됨`
                      : `${authUser.displayName} (${authUser.email}) 로그인됨`}
                  </strong>
                  <p>
                    {myMapping
                      ? `연결 계정: ${authUser.email} · 하단 직원 근무 결과표에서 본인 행의 '본인 확인' 버튼을 눌러주세요.`
                      : "최초 1회 본인 이름을 선택해 Google 계정과 연결해 주세요."}
                  </p>
                </div>
              </div>
              <button type="button" className="quiet" onClick={() => void onSignOutGoogle()}>
                <LogOut size={14} /> 로그아웃
              </button>
            </div>

            {!myMapping && (
              <div className="portal-bind-row">
                <select
                  value={selectedBindMemberId}
                  onChange={(e) => setSelectedBindMemberId(e.currentTarget.value)}
                >
                  <option value="">본인 이름을 선택하세요</option>
                  {workResultSheet.rows.map((row) => (
                    <option key={row.member.id} value={row.member.id}>
                      {row.member.name} ({ROLE_LABELS[row.member.role]})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="wr-approve-btn"
                  disabled={!selectedBindMemberId}
                  onClick={() => void handleBindSelf()}
                >
                  <CheckCircle2 size={14} /> 내 Google 계정과 연결
                </button>
              </div>
            )}
          </div>
        )}
        {authError && (
          <p className="portal-auth-error" role="alert">
            {authError}
          </p>
        )}
      </section>

      {!hasApprovedMonth ? (
        <section className="panel portal-work-result-panel">
          <div className="section-title">
            <h2>
              {firebaseReady && !authUser
                ? "Google 로그인 후 연동된 근무표를 확인할 수 있습니다"
                : monthsLoading
                  ? "연동 승인된 월 정보를 불러오는 중입니다..."
                  : "현재 연동 승인된 월이 없습니다"}
            </h2>
            <p>
              {firebaseReady && !authUser
                ? "상단의 'Google로 로그인' 버튼을 눌러 로그인하면 관리자가 연동 승인한 월의 근무표와 근무결과표가 표시됩니다."
                : monthsLoading
                  ? "잠시만 기다려 주세요."
                  : "관리자가 근무결과표 화면에서 연동할 월을 승인하면 해당 월의 근무표·근무결과표·신청 화면이 표시됩니다. (직원 확인이 모두 완료된 전월은 다음달 3일부터 자동으로 숨겨집니다.)"}
            </p>
          </div>
        </section>
      ) : (
      <>
      {pendingSwapRequestsForMe.length > 0 && (
        <section className="panel portal-swap-inbox" role="region" aria-label="나에게 온 당직 변경 승인 요청">
          <div className="portal-swap-inbox-head">
            <strong>
              나에게 온 당직·나이트 변경 승인 요청 ({pendingSwapRequestsForMe.length}건)
            </strong>
            <span>아래에서 &lsquo;당직 변경 승인&rsquo;을 누르면 즉시 근무표와 결과표에 반영됩니다.</span>
          </div>
          <ul className="portal-swap-inbox-list">
            {pendingSwapRequestsForMe.map((req) => (
              <li key={`swap-me-${req.id}`} className="portal-swap-inbox-item">
                <div>
                  <strong>
                    {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                  </strong>
                  <span>
                    {req.requesterName} → <strong>{req.swapTargetName}</strong>
                    {req.reason ? ` (${req.reason})` : ""}
                  </span>
                </div>
                <div className="portal-swap-inbox-actions">
                  <button
                    type="button"
                    className="wr-approve-btn"
                    disabled={deciding || !isWithinAutoApproveHours()}
                    title={
                      isWithinAutoApproveHours()
                        ? "당직 변경 승인"
                        : "평일 08:00~17:00 외 시간대·휴일에는 관리자 승인 후 반영됩니다."
                    }
                    onClick={() => void decideSwap(req, true)}
                  >
                    <CheckCircle2 size={14} />{" "}
                    {isWithinAutoApproveHours() ? "당직 변경 승인" : "관리자 승인 대기"}
                  </button>
                  <button
                    type="button"
                    className="wr-reject-btn"
                    disabled={deciding}
                    onClick={() => void decideSwap(req, false)}
                  >
                    거절
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="portal-view-bar">
        <div className="portal-view-tabs" role="tablist" aria-label="포털 화면 전환">
          <button
            type="button"
            role="tab"
            aria-selected={activePortalTab === "schedule"}
            className={`portal-view-tab-btn ${activePortalTab === "schedule" ? "active" : ""}`}
            onClick={() => setActivePortalTab("schedule")}
          >
            근무표
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePortalTab === "workResult"}
            className={`portal-view-tab-btn ${activePortalTab === "workResult" ? "active" : ""}`}
            onClick={() => setActivePortalTab("workResult")}
          >
            근무결과표
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePortalTab === "annualLeave"}
            className={`portal-view-tab-btn ${activePortalTab === "annualLeave" ? "active" : ""}`}
            onClick={() => setActivePortalTab("annualLeave")}
          >
            연차 현황
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePortalTab === "leaveForms"}
            className={`portal-view-tab-btn ${activePortalTab === "leaveForms" ? "active" : ""}`}
            onClick={() => setActivePortalTab("leaveForms")}
          >
            휴가원
            {visibleLeaveForms.length > 0 ? ` (${visibleLeaveForms.length})` : ""}
          </button>
        </div>

        <button
          type="button"
          className="wr-primary-btn portal-mobile-request-btn"
          onClick={() => setMobileRequestSheetOpen(true)}
        >
          <Plus size={15} /> 신청
        </button>
      </div>

      {feedback && (
        <p className="wr-status-message portal-mobile-feedback" role="status">
          {feedback}
        </p>
      )}

      {activePortalTab === "schedule" && (
      <div className="portal-layout">
        <section className="panel portal-form-panel portal-pc-only">
          <h2>휴가 · 당직 · 근무 변경 신청</h2>
          {requestFormContent}
          {requestHistoryList}
        </section>

        <section className="panel portal-schedule-panel">
          <div className="section-title portal-schedule-head">
            <div>
              <h2>
                {schedule.year}년 {String(schedule.month).padStart(2, "0")}월 약제팀 근무표
              </h2>
              <p>({scheduleSubtitle})</p>
            </div>
            <div className="portal-week-chips" role="group" aria-label="주차 선택">
              <button
                type="button"
                className={`portal-week-chip ${selectedWeekFilter === "all" ? "active" : ""}`}
                onClick={() => setSelectedWeekFilter("all")}
              >
                전체 월
              </button>
              {weeks.map((week) => (
                <button
                  key={`wk-chip-${week.index}`}
                  type="button"
                  className={`portal-week-chip ${selectedWeekFilter === week.index ? "active" : ""}`}
                  onClick={() => setSelectedWeekFilter(week.index)}
                >
                  {week.index + 1}주
                </button>
              ))}
            </div>
          </div>
          <div className="schedule-weeks">
            {visibleWeeks.map((week) => (
              <div className="wide-table schedule-week" key={week.index}>
                <table className="schedule-week-table">
                  <thead>
                    <tr>
                      <th className="time-col">근무시간</th>
                      {WEEKDAYS.map((weekday) => (
                        <th key={weekday}>{weekday}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="date-row">
                      <td className="time-col">
                        {schedule.month}월 {week.index + 1}주
                      </td>
                      {week.days.map((day, idx) => (
                        <td
                          key={day ? day.dateKey : `empty-${week.index}-${idx}`}
                          className={
                            day?.holiday || day?.weekday === 0
                              ? "sun"
                              : day?.weekday === 6
                                ? "sat"
                                : ""
                          }
                        >
                          {day ? (
                            <>
                              <span className="portal-date-month">{schedule.month}월 </span>
                              {day.day}일
                            </>
                          ) : (
                            ""
                          )}
                        </td>
                      ))}
                    </tr>
                    {scheduleDutyRows.map((duty) => (
                      <tr key={duty.id}>
                        <td className="time-col">{duty.label}</td>
                        {week.days.map((day, idx) => {
                          const value = day
                            ? scheduleCellEdits[`${day.dateKey}:${duty.id}`] ?? duty.get(day)
                            : "";
                          const isOff = day && (day.weekday === 0 || day.weekday === 6 || day.holiday);
                          const dutyChange = day
                            ? dailyOverlay[day.dateKey]?.dutyChangesByRowId[duty.id]
                            : undefined;
                          const struckSet = new Set(dutyChange?.struckNames ?? []);
                          const parts = value ? value.split("/") : [];
                          return (
                            <td
                              key={day ? `${day.dateKey}-${duty.id}` : `empty-${week.index}-${duty.id}-${idx}`}
                              className={isOff ? "off-day-cell" : ""}
                            >
                              {value && (
                                <div className="portal-duty-names">
                                  {parts.map((part, pIdx) => {
                                    const trimmed = part.trim();
                                    const isStruck = struckSet.has(trimmed);
                                    return (
                                      <span key={`${pIdx}-${part}`} className="portal-duty-part">
                                        {pIdx > 0 && <span className="portal-duty-sep">/</span>}
                                        {isStruck ? (
                                          <span className="duty-name-struck">{trimmed}</span>
                                        ) : (
                                          trimmed
                                        )}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                              {dutyChange?.addedNames.length ? (
                                <div className="portal-duty-changed">
                                  {dutyChange.addedNames.map((n, nIdx) => (
                                    <span key={`add-${nIdx}-${n}`} className="portal-duty-part">
                                      {nIdx > 0 && <span className="portal-duty-sep">/</span>}
                                      {n}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <tr className="portal-leave-row">
                      <td className="time-col">휴가</td>
                      {week.days.map((day, idx) => {
                        const ov = day ? dailyOverlay[day.dateKey] : undefined;
                        return (
                          <td
                            key={day ? `${day.dateKey}-leave` : `empty-${week.index}-leave-${idx}`}
                            className="portal-leave-cell"
                          >
                            {ov?.annualNames.map((name) => (
                              <span key={`a-${name}`} className="portal-leave-chip annual">
                                연: {name}
                              </span>
                            ))}
                            {ov?.halfNames.map((name) => (
                              <span key={`h-${name}`} className="portal-leave-chip half">
                                반: {name}
                              </span>
                            ))}
                            {ov?.otherLeaves.map((item) => (
                              <span key={`o-${item.code}-${item.name}`} className="portal-leave-chip other">
                                {item.code}: {item.name}
                              </span>
                            ))}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="portal-event-row">
                      <td className="time-col">일정 / 휴가금지</td>
                      {week.days.map((day, idx) => {
                        const titles = day
                          ? [day.holidayName, ...day.events.map((ev) => ev.title)].filter(Boolean)
                          : [];
                        return (
                          <td
                            key={day ? `${day.dateKey}-ev` : `empty-${week.index}-ev-${idx}`}
                            className={
                              titles.some((t) => t?.includes("휴가금지"))
                                ? "portal-blocked-cell"
                                : ""
                            }
                          >
                            {titles.map((title) => (
                              <div
                                key={title}
                                className={
                                  title?.includes("휴가금지") ? "portal-blocked-label" : "portal-event-label"
                                }
                              >
                                {title}
                              </div>
                            ))}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>

        <section className="panel portal-mobile-history-panel">
          {requestHistoryList}
        </section>
      </div>
      )}

      {/* 근무결과표 탭: 본인 요약 카드 + (나이트 직원) 나이트 정산 카드 + 나이트 정산 제외 직원 근무 결과표 */}
      {activePortalTab === "workResult" && (
      <section className="panel portal-work-result-panel">
        {myWorkResultRow && (() => {
          const myConf = confirmations[confirmationDocId(monthKey, myWorkResultRow.member.id)];
          const myStatus = resolveRowConfirmationStatus(myWorkResultRow, myConf);
          const isNight = myWorkResultRow.member.role === "N";
          const myNightDays = isNight
            ? schedule.days
                .filter((_, idx) => myWorkResultRow.days[idx] === "N")
                .map((d) => `${d.day}(${WEEKDAY_KO[d.weekday]})`)
            : [];
          return (
            <>
              <div className="portal-self-summary-card">
                <div className="portal-self-summary-head">
                  <div>
                    <span className="portal-self-summary-sub">
                      내 {workResultSheet.month}월 근태 요약
                    </span>
                    <strong>
                      {myWorkResultRow.member.name} ({ROLE_LABELS[myWorkResultRow.member.role]})
                    </strong>
                  </div>
                  {myStatus.state !== "confirmed" ? (
                    <button
                      type="button"
                      className={
                        myStatus.state === "needs_reconfirm"
                          ? "wr-reconfirm-btn"
                          : "wr-confirm-btn"
                      }
                      disabled={confirmBusyId === myWorkResultRow.member.id}
                      onClick={() => void handleConfirmMyRow(myWorkResultRow)}
                    >
                      <CheckCircle2 size={14} />{" "}
                      {confirmBusyId === myWorkResultRow.member.id
                        ? "저장 중"
                        : myStatus.state === "needs_reconfirm"
                          ? "재확인"
                          : "본인 확인"}
                    </button>
                  ) : (
                    <span className="wr-confirm-badge confirmed">
                      확인 완료{myStatus.confirmedAtLabel ? ` (${myStatus.confirmedAtLabel})` : ""}
                    </span>
                  )}
                </div>
                {isNight ? (
                  <div className="portal-self-night-work">
                    <div className="portal-self-night-count">
                      <span>N 횟수</span>
                      <strong>{myWorkResultRow.summary.night}회</strong>
                    </div>
                    <div className="portal-self-night-dates">
                      <span>나이트 근무일</span>
                      <strong>
                        {myNightDays.length > 0 ? myNightDays.join(", ") : "배정 없음"}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div className="portal-self-stat-grid">
                    <div><span>근무</span><strong>{myWorkResultRow.summary.work}</strong></div>
                    <div><span>off</span><strong>{myWorkResultRow.summary.off}</strong></div>
                    <div><span>연차</span><strong>{myWorkResultRow.summary.annual}</strong></div>
                    <div><span>반차</span><strong>{myWorkResultRow.summary.half}</strong></div>
                    <div><span>HD</span><strong>{myWorkResultRow.summary.hd}</strong></div>
                  </div>
                )}
              </div>

              {isNight && myWorkResultRow.nightSettlement && (
                <div className="portal-night-settlement-card">
                  <div className="portal-night-settlement-head">
                    <strong>{myWorkResultRow.member.name}님 나이트 정산</strong>
                    <span className="portal-night-settlement-rule">11h / ÷8 올림</span>
                  </div>
                  <div className="portal-self-stat-grid night">
                    <div>
                      <span>근무시간</span>
                      <strong>{myWorkResultRow.nightSettlement.workHours}h</strong>
                    </div>
                    <div>
                      <span>전월이월</span>
                      <strong>{myWorkResultRow.nightSettlement.prevCarryover}h</strong>
                    </div>
                    <div>
                      <span>연장</span>
                      <strong>{myWorkResultRow.nightSettlement.overtimeHours}h</strong>
                    </div>
                    <div>
                      <span>합계</span>
                      <strong>{myWorkResultRow.nightSettlement.totalHours}h</strong>
                    </div>
                    <div className="highlight">
                      <span>산정일수</span>
                      <strong>{myWorkResultRow.nightSettlement.calculatedWorkDays}일</strong>
                    </div>
                    <div>
                      <span>부족시간</span>
                      <strong>{myWorkResultRow.nightSettlement.shortageHours}h</strong>
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}
        <div className="section-title">
          <h2>
            {workResultSheet.year}년 ({workResultSheet.month})월 직원 근무 결과표 · 본인 확인
          </h2>
          <p>
            본인 근태 내역
            {myWorkResultRow?.member.role === "N" ? " 및 상단 나이트 정산 내역" : ""}을 확인한 뒤
            상단 요약 카드 또는 우측 <strong>직원 확인</strong> 칸에서{" "}
            <strong>본인 확인</strong>을 눌러주세요. 확인 후 근무 내용이 수정되면 자동으로{" "}
            <strong>재확인 필요</strong>로 표시됩니다.
          </p>
        </div>

        <div className="wr-table-scroll">
          <table className="wr-excel-table portal-result-table">
            <thead>
              <tr>
                <th rowSpan={2} className="col-no">NO</th>
                <th rowSpan={2} className="col-role">구분</th>
                <th rowSpan={2} className="col-name">이 름</th>
                {schedule.days.map((day) => {
                  const isRed = day.weekday === 0 || day.holiday;
                  const isBlue = day.weekday === 6 && !day.holiday;
                  return (
                    <th
                      key={`pr-${day.dateKey}`}
                      className={`col-day ${isRed ? "wr-holiday" : isBlue ? "wr-sat" : ""}`}
                    >
                      {day.day}
                    </th>
                  );
                })}
                <th rowSpan={2} className="col-sum">근</th>
                <th rowSpan={2} className="col-sum">off</th>
                <th rowSpan={2} className="col-sum">연</th>
                <th rowSpan={2} className="col-sum">반</th>
                <th rowSpan={2} className="col-sum">HD</th>
                <th rowSpan={2} className="col-sum">N</th>
                <th rowSpan={2} className="col-confirm">직원 확인</th>
              </tr>
              <tr>
                {schedule.days.map((day) => {
                  const isRed = day.weekday === 0 || day.holiday;
                  const isBlue = day.weekday === 6 && !day.holiday;
                  return (
                    <th
                      key={`prw-${day.dateKey}`}
                      className={`col-day-sub ${isRed ? "wr-holiday" : isBlue ? "wr-sat" : ""}`}
                    >
                      {WEEKDAY_KO[day.weekday]}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {workResultSheet.rows.map((row) => {
                const isNight = row.member.role === "N";
                const conf = confirmations[confirmationDocId(monthKey, row.member.id)];
                const status = resolveRowConfirmationStatus(row, conf);
                const isMyRow = Boolean(myMapping && myMapping.memberId === row.member.id);

                return (
                  <tr
                    key={`pr-row-${row.member.id}`}
                    className={isMyRow ? "wr-my-row" : ""}
                  >
                    <td className="col-no">{row.no}</td>
                    <td className="col-role">{row.member.role}</td>
                    <td className="col-name">{row.member.name}</td>
                    {schedule.days.map((day, dayIdx) => {
                      const code = row.days[dayIdx] ?? "";
                      const isRed = day.weekday === 0 || day.holiday;
                      const isBlue = day.weekday === 6 && !day.holiday;
                      const cls = [
                        isRed ? "wr-holiday" : isBlue ? "wr-sat" : "",
                        code === "N" ? "code-n" : "",
                        code === "HD" ? "code-hd" : "",
                        code === "연" || code === "반" ? "code-leave" : "",
                        code === "off" ? "code-off" : ""
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <td key={`pr-c-${row.member.id}-${day.day}`} className={cls}>
                          {code}
                        </td>
                      );
                    })}
                    <td className="col-sum">{isNight ? "" : row.summary.work || "·"}</td>
                    <td className="col-sum">{isNight ? "" : row.summary.off || "·"}</td>
                    <td className="col-sum">{isNight ? "" : row.summary.annual || "·"}</td>
                    <td className="col-sum">{isNight ? "" : row.summary.half || "·"}</td>
                    <td className="col-sum">{isNight ? "" : row.summary.hd || "·"}</td>
                    <td className="col-sum bold">{row.summary.night || (isNight ? "" : "·")}</td>
                    <td className="col-confirm">
                      {isMyRow && status.state !== "confirmed" ? (
                        <button
                          type="button"
                          className={
                            status.state === "needs_reconfirm"
                              ? "wr-reconfirm-btn"
                              : "wr-confirm-btn"
                          }
                          disabled={confirmBusyId === row.member.id}
                          onClick={() => void handleConfirmMyRow(row)}
                        >
                          <CheckCircle2 size={13} />{" "}
                          {confirmBusyId === row.member.id
                            ? "저장 중"
                            : status.state === "needs_reconfirm"
                              ? "재확인"
                              : "본인 확인"}
                        </button>
                      ) : status.state === "confirmed" ? (
                        <span className="wr-confirm-badge confirmed">
                          확인 완료
                          {status.confirmedAtLabel ? ` (${status.confirmedAtLabel})` : ""}
                        </span>
                      ) : status.state === "needs_reconfirm" ? (
                        <span className="wr-confirm-badge reconfirm">재확인 필요</span>
                      ) : (
                        <span className="wr-confirm-badge pending">미확인</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* 연차 현황 탭 */}
      {activePortalTab === "annualLeave" && (
      <section className="panel portal-work-result-panel">
        {myLeaveRow && !myLeaveRow.isNight && (
          <div className="portal-self-summary-card leave">
            <div className="portal-self-summary-head">
              <div>
                <span className="portal-self-summary-sub">
                  내 연차 현황 (입사 {myLeaveRow.hireDate || "-"})
                </span>
                <strong>
                  {myLeaveRow.member.name} · {myLeaveRow.tenureLabel || "-"}
                </strong>
              </div>
              <span className="wr-badge finalized">
                잔여 {myLeaveRow.remainingDays ?? 0}일
              </span>
            </div>
            <div className="portal-self-stat-grid three">
              <div><span>발생 연차</span><strong>{myLeaveRow.accruedDays ?? 0}</strong></div>
              <div><span>당월 사용</span><strong>{myLeaveRow.currentMonthUsedDays ?? 0}</strong></div>
              <div><span>잔여 연차</span><strong>{myLeaveRow.remainingDays ?? 0}</strong></div>
            </div>
          </div>
        )}
        <div className="section-title">
          <h2>
            {workResultSheet.year}년 {workResultSheet.month}월{" "}
            {isAdmin ? "직원 연차 현황" : "내 연차 현황"}
          </h2>
          <p>
            {isAdmin
              ? "관리자 계정으로 전체 직원 연차 현황을 표시합니다. 입사 1개월마다 1개 발생(1년 미만 최대 11개), 1년 경과 시 15개 발생(퇴사 시까지 총 26개 고정)."
              : "로그인한 본인 연차 현황만 표시됩니다. 입사 1개월마다 1개 발생(1년 미만 최대 11개), 1년 경과 시 15개 발생(퇴사 시까지 총 26개 고정)."}
          </p>
        </div>

        {!isAdmin && firebaseReady && !authUser ? (
          <p className="portal-empty">
            Google 로그인 후 본인 연차 현황만 확인할 수 있습니다.
          </p>
        ) : !isAdmin && !myMapping ? (
          <p className="portal-empty">
            상단에서 본인 이름을 Google 계정과 연결하면 본인 연차 현황을 확인할 수 있습니다.
          </p>
        ) : visibleLeaveRows.length === 0 ? (
          <p className="portal-empty">표시할 본인 연차 정보가 없습니다.</p>
        ) : (
        <div className="wr-table-scroll">
          <table className="wr-leave-table">
            <thead>
              <tr>
                <th>NO</th>
                <th>구분</th>
                <th>이 름</th>
                <th>입사일</th>
                <th>근속</th>
                <th>발생 기준</th>
                <th>발생 연차</th>
                <th>전월 누적사용</th>
                <th>당월 사용</th>
                <th>잔여 연차</th>
              </tr>
            </thead>
            <tbody>
              {visibleLeaveRows.map((row) => {
                const isNight = row.isNight;
                const isMyRow = Boolean(myMapping && myMapping.memberId === row.member.id);
                const rowClass = [
                  isMyRow ? "wr-my-row" : "",
                  row.milestoneAlert === "month2" ? "wr-milestone-month2" : "",
                  row.milestoneAlert === "month11" ? "wr-milestone-month11" : ""
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <tr key={`pl-${row.member.id}`} className={rowClass}>
                    <td className="center">{row.no}</td>
                    <td className="center">{ROLE_LABELS[row.member.role]}</td>
                    <td className="center bold">{row.member.name}</td>
                    <td className="center">{row.hireDate || "-"}</td>
                    <td className="center">{row.tenureLabel || "-"}</td>
                    <td className="left">{isNight ? "" : row.stageLabel}</td>
                    <td className="center bold">{isNight ? "" : (row.accruedDays ?? "")}</td>
                    <td className="center">{isNight ? "" : (row.priorUsedDays ?? "")}</td>
                    <td
                      className={`center ${!isNight && (row.currentMonthUsedDays ?? 0) > 0 ? "wr-used-cell" : ""}`}
                    >
                      {isNight ? "" : (row.currentMonthUsedDays ?? 0)}
                    </td>
                    <td className="center bold wr-remaining-cell">
                      {isNight ? "" : (row.remainingDays ?? "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </section>
      )}

      {/* 휴가원 탭 */}
      {activePortalTab === "leaveForms" && (
        <LeaveFormPanel
          year={workResultSheet.year}
          month={workResultSheet.month}
          forms={visibleLeaveForms}
          isAdmin={isAdmin}
          firebaseReady={firebaseReady}
          isLoggedIn={Boolean(authUser)}
          hasMapping={Boolean(myMapping)}
          requestsById={requestsById}
          onApproveLeaveRequest={
            isAdmin
              ? (rawReq) =>
                  onApproveSwapRequest(rawReq, authUser?.displayName ?? "관리자")
              : undefined
          }
        />
      )}

      {/* 모바일 전용 하단 플로팅 신청 버튼 */}
      <button
        type="button"
        className="portal-mobile-fab"
        onClick={() => setMobileRequestSheetOpen(true)}
      >
        <Plus size={16} /> 휴가 · 당직 신청
      </button>

      {/* 모바일 전용 신청 바텀시트 */}
      {mobileRequestSheetOpen && (
        <div
          className="portal-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="휴가 · 당직 · 근무 변경 신청"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileRequestSheetOpen(false);
          }}
        >
          <div className="portal-sheet-card">
            <div className="portal-sheet-head">
              <strong>휴가 · 당직 · 근무 변경 신청</strong>
              <button
                type="button"
                className="quiet"
                onClick={() => setMobileRequestSheetOpen(false)}
                aria-label="닫기"
              >
                <X size={16} /> 닫기
              </button>
            </div>
            {requestFormContent}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
