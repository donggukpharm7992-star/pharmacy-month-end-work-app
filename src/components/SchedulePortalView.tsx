import {
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Send
} from "lucide-react";
import { useMemo, useState } from "react";
import { buildScheduleWeeks, MonthSchedule } from "../domain/schedule";
import {
  encodeRequestTransferCode,
  PORTAL_REQUEST_TYPE_LABELS,
  PortalRequesterGroup,
  PortalRequestType,
  ScheduleChangeRequest
} from "../domain/schedulePortal";
import { StaffWorkRole, workResultMonthKey } from "../domain/workResult";
import { scheduleDutyRows } from "../scheduleExcel";

type SchedulePortalViewProps = {
  schedule: MonthSchedule;
  scheduleSubtitle: string;
  scheduleCellEdits: Record<string, string>;
  nightStaffNames: string[];
  dayStaffNames: string[];
  pharmacistNames: string[];
  requests: ScheduleChangeRequest[];
  onSubmitRequest: (request: ScheduleChangeRequest) => void;
  onMoveMonth: (direction: -1 | 1) => void;
  onReturnAdmin: () => void;
};

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

export function SchedulePortalView({
  schedule,
  scheduleSubtitle,
  scheduleCellEdits,
  nightStaffNames,
  dayStaffNames,
  pharmacistNames,
  requests,
  onSubmitRequest,
  onMoveMonth,
  onReturnAdmin
}: SchedulePortalViewProps) {
  const monthKey = workResultMonthKey(schedule.year, schedule.month);
  const weeks = useMemo(() => buildScheduleWeeks(schedule, false), [schedule]);
  const defaultDate = `${monthKey}-01`;

  const [group, setGroup] = useState<PortalRequesterGroup>("staff");
  const [staffRole, setStaffRole] = useState<StaffWorkRole>("D");
  const [requesterName, setRequesterName] = useState("");
  const [swapTargetName, setSwapTargetName] = useState("");
  const [dateKey, setDateKey] = useState(defaultDate);
  const [requestType, setRequestType] = useState<PortalRequestType>("annual");
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState("");

  const nameChoices = useMemo(() => {
    if (group === "pharmacist") return pharmacistNames;
    return staffRole === "N" ? nightStaffNames : dayStaffNames;
  }, [dayStaffNames, group, nightStaffNames, pharmacistNames, staffRole]);

  const monthRequests = useMemo(
    () =>
      requests
        .filter((r) => r.monthKey === monthKey)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [monthKey, requests]
  );

  const effectiveDateKey = dateKey.startsWith(monthKey) ? dateKey : defaultDate;
  const needsSwapTarget =
    requestType === "duty_swap" || requestType === "night_change";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = requesterName.trim();
    if (!trimmedName) {
      setFeedback("신청자 이름을 선택하거나 입력해 주세요.");
      return;
    }

    const req: ScheduleChangeRequest = {
      id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      monthKey,
      group,
      staffRole: group === "staff" ? staffRole : undefined,
      requesterName: trimmedName,
      swapTargetName: needsSwapTarget ? swapTargetName.trim() || undefined : undefined,
      dateKey: effectiveDateKey,
      requestType,
      reason: reason.trim(),
      status: "pending",
      createdAt: new Date().toISOString()
    };

    onSubmitRequest(req);
    setReason("");
    setSwapTargetName("");
    setFeedback(
      `[${effectiveDateKey}] ${trimmedName}님의 "${PORTAL_REQUEST_TYPE_LABELS[requestType]}" 신청이 등록되었습니다. 관리자 승인 후 근무 결과표에 자동 반영됩니다.`
    );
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

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="portal-brand">
          <CalendarDays size={22} />
          <div>
            <h1>
              {schedule.year}년 {String(schedule.month).padStart(2, "0")}월 약제팀 근무표 · 변경/휴가/당직 신청
            </h1>
            <p>
              직원·약사가 근무표를 확인하고 휴가·당직·신입 교육 변경을 입력하면 관리자 승인 즉시 근무
              결과표에 반영됩니다.
            </p>
          </div>
        </div>
        <div className="portal-header-actions">
          <div className="month-control">
            <button type="button" onClick={() => onMoveMonth(-1)} aria-label="이전 달">
              <ChevronLeft size={16} />
            </button>
            <div>
              <span>연동 월</span>
              <strong>
                {schedule.year}년 {String(schedule.month).padStart(2, "0")}월
              </strong>
            </div>
            <button type="button" onClick={() => onMoveMonth(1)} aria-label="다음 달">
              <ChevronRight size={16} />
            </button>
          </div>
          <button type="button" className="quiet" onClick={onReturnAdmin}>
            <ArrowLeft size={15} /> 관리자 화면
          </button>
        </div>
      </header>

      <div className="portal-layout">
        <section className="panel portal-form-panel">
          <h2>휴가 · 당직 · 근무 변경 신청</h2>
          <form className="portal-form" onSubmit={handleSubmit}>
            <div className="portal-field-row">
              <label>
                <span>직군</span>
                <select
                  value={group}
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

              {group === "staff" && (
                <label>
                  <span>근무 구분</span>
                  <select
                    value={staffRole}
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
                  list="portal-name-list"
                  value={requesterName}
                  placeholder="이름 선택 또는 입력"
                  onChange={(e) => setRequesterName(e.currentTarget.value)}
                  required
                />
                <datalist id="portal-name-list">
                  {nameChoices.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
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
                  <span>교대 대상자 (선택)</span>
                  <input
                    type="text"
                    list="portal-name-list"
                    value={swapTargetName}
                    placeholder="교대할 직원/약사 이름"
                    onChange={(e) => setSwapTargetName(e.currentTarget.value)}
                  />
                </label>
              )}
            </div>

            <label>
              <span>사유 / 메모</span>
              <input
                type="text"
                value={reason}
                placeholder="예: 연차 사용, 예비군 공가, 신입 교육, 당직 교대 등"
                onChange={(e) => setReason(e.currentTarget.value)}
              />
            </label>

            <button type="submit" className="wr-primary-btn portal-submit-btn">
              <Send size={15} /> 신청 등록 (관리자 승인 요청)
            </button>
          </form>

          {feedback && (
            <p className="wr-status-message" role="status">
              {feedback}
            </p>
          )}

          <div className="portal-request-list">
            <h3>
              {schedule.year}년 {schedule.month}월 신청 현황 ({monthRequests.length}건)
            </h3>
            {monthRequests.length === 0 ? (
              <p className="portal-empty">등록된 신청 내역이 없습니다.</p>
            ) : (
              <ul>
                {monthRequests.map((req) => (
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
                      {req.reason && <small>{req.reason}</small>}
                    </div>
                    <div className="portal-req-meta">
                      <span className={`portal-status-pill ${req.status}`}>
                        {req.status === "pending"
                          ? "승인 대기"
                          : req.status === "approved"
                            ? "승인 완료"
                            : "반려"}
                      </span>
                      {req.status === "pending" && (
                        <button
                          type="button"
                          className="quiet portal-copy-btn"
                          onClick={() => handleCopyCode(req)}
                          title="다른 기기에서 신청한 경우 코드를 복사해 관리자에게 전달하세요"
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
        </section>

        <section className="panel portal-schedule-panel">
          <div className="section-title">
            <h2>
              {schedule.year}년 {String(schedule.month).padStart(2, "0")}월 약제팀 근무표
            </h2>
            <p>({scheduleSubtitle})</p>
          </div>
          <div className="schedule-weeks">
            {weeks.map((week) => (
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
                          {day ? `${schedule.month}월 ${day.day}일` : ""}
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
                          return (
                            <td
                              key={day ? `${day.dateKey}-${duty.id}` : `empty-${week.index}-${duty.id}-${idx}`}
                              className={isOff ? "off-day-cell" : ""}
                            >
                              {value}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
