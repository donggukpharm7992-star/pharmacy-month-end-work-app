import {
  CheckCircle2,
  Download,
  Edit3,
  FolderOutput,
  Printer,
  RotateCcw
} from "lucide-react";
import { useState } from "react";
import { MonthSchedule } from "../domain/schedule";
import {
  ATTENDANCE_CODE_OPTIONS,
  AttendanceCode,
  MonthWorkResultEdits,
  StaffAnnualLeaveProfiles,
  StaffAnnualLeaveRow,
  StaffWorkResultSheet,
  normalizeAttendanceCode,
  workResultCellKey
} from "../domain/workResult";
import { isViewerMode } from "../storage";
import {
  downloadStaffWorkResultExcel,
  isFolderSaveSupported,
  saveStaffWorkResultToFolder
} from "../workResultExcel";

export type WorkResultSubTab = "staff" | "pharmacist";
export type WorkResultPrintTarget = "both" | "result" | "leave";

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

type WorkResultTabProps = {
  schedule: MonthSchedule;
  sheet: StaffWorkResultSheet;
  leaveRows: StaffAnnualLeaveRow[];
  monthEdits: MonthWorkResultEdits;
  onUpdateMonthEdits: (updater: (current: MonthWorkResultEdits) => MonthWorkResultEdits) => void;
  leaveProfiles: StaffAnnualLeaveProfiles;
  onUpdateLeaveProfiles: (
    updater: (current: StaffAnnualLeaveProfiles) => StaffAnnualLeaveProfiles
  ) => void;
  printTarget: WorkResultPrintTarget | null;
  onPrintWorkResult: (target: WorkResultPrintTarget) => void;
};

function attendanceCellClass(code: AttendanceCode, isHolidayOrSun: boolean, isSat: boolean): string {
  const parts = ["wr-day-cell"];
  if (isHolidayOrSun) parts.push("wr-holiday");
  else if (isSat) parts.push("wr-sat");
  if (code === "N") parts.push("code-n");
  else if (code === "HD") parts.push("code-hd");
  else if (code === "연" || code === "반") parts.push("code-leave");
  else if (code === "off") parts.push("code-off");
  else if (code === "공" || code === "병" || code === "육") parts.push("code-special");
  return parts.join(" ");
}

function formatLeaveNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(1);
}

export function WorkResultTab({
  schedule,
  sheet,
  leaveRows,
  monthEdits,
  onUpdateMonthEdits,
  leaveProfiles,
  onUpdateLeaveProfiles,
  printTarget,
  onPrintWorkResult
}: WorkResultTabProps) {
  const [subTab, setSubTab] = useState<WorkResultSubTab>("staff");
  const [savingFolder, setSavingFolder] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [connectedFolderName, setConnectedFolderName] = useState("");

  const isFinalized = sheet.finalized;
  const isReadOnly = isViewerMode || isFinalized;
  const folderApiSupported = isFolderSaveSupported();

  function handleCellChange(memberId: string, day: number, rawValue: string) {
    if (isReadOnly) return;
    const key = workResultCellKey(memberId, day);
    onUpdateMonthEdits((current) => ({
      ...current,
      cells: {
        ...current.cells,
        [key]: rawValue
      }
    }));
  }

  function handleCellBlur(memberId: string, day: number, rawValue: string) {
    if (isReadOnly) return;
    const normalized = normalizeAttendanceCode(rawValue);
    const key = workResultCellKey(memberId, day);
    onUpdateMonthEdits((current) => ({
      ...current,
      cells: {
        ...current.cells,
        [key]: normalized
      }
    }));
  }

  function handleNightOverrideChange(
    memberId: string,
    field: "prevCarryover" | "overtimeHours",
    raw: string
  ) {
    if (isReadOnly) return;
    const trimmed = raw.trim();
    const parsed = trimmed === "" ? undefined : Number(trimmed);
    if (parsed !== undefined && Number.isNaN(parsed)) return;

    onUpdateMonthEdits((current) => ({
      ...current,
      nightOverrides: {
        ...current.nightOverrides,
        [memberId]: {
          ...current.nightOverrides[memberId],
          [field]: parsed
        }
      }
    }));
  }

  function handleNoteChange(note: string) {
    if (isReadOnly) return;
    onUpdateMonthEdits((current) => ({ ...current, note }));
  }

  function handleToggleFinalized(nextFinalized: boolean) {
    if (isViewerMode) return;
    onUpdateMonthEdits((current) => ({ ...current, finalized: nextFinalized }));
    setStatusMessage(
      nextFinalized
        ? "수정이 완료되었습니다. 아래 버튼으로 양식에 맞춰 인쇄하거나 폴더에 저장하세요."
        : "편집 모드로 전환되었습니다."
    );
  }

  function handleResetToSchedule() {
    if (isReadOnly) return;
    if (
      !window.confirm(
        `${sheet.year}년 ${sheet.month}월의 수기 근태 수정 내역을 초기화하고 현재 근무표 기준으로 다시 불러올까요?`
      )
    ) {
      return;
    }
    onUpdateMonthEdits((current) => ({
      ...current,
      cells: {}
    }));
    setStatusMessage("근무표 최신 내용으로 직원 근무 결과표를 다시 반영했습니다.");
  }

  function handleProfileChange(
    memberId: string,
    patch: Partial<{ hireDate: string; adjustment: number; note: string }>
  ) {
    if (isViewerMode) return;
    onUpdateLeaveProfiles((current) => ({
      ...current,
      [memberId]: {
        hireDate: current[memberId]?.hireDate ?? "",
        adjustment: current[memberId]?.adjustment ?? 0,
        note: current[memberId]?.note ?? "",
        ...patch
      }
    }));
  }

  async function handleSaveToFolder(forcePickNewFolder = false) {
    setSavingFolder(true);
    setStatusMessage("");
    try {
      const result = await saveStaffWorkResultToFolder(
        sheet,
        leaveRows,
        schedule,
        forcePickNewFolder
      );
      if (result.savedToFolder) {
        setConnectedFolderName(result.folderName ?? "");
        setStatusMessage(
          `폴더 [${result.folderName}]에 "${result.filename}" 파일을 저장했습니다.`
        );
      } else {
        setStatusMessage(
          `브라우저에서 직접 폴더 지정이 지원되지 않아 "${result.filename}" 파일을 다운로드했습니다.`
        );
      }
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") {
        setStatusMessage("폴더 선택이 취소되었습니다.");
      } else {
        setStatusMessage("폴더 저장 중 오류가 발생했습니다. 엑셀 다운로드를 이용해 주세요.");
      }
    } finally {
      setSavingFolder(false);
    }
  }

  async function handleDownloadExcel() {
    setDownloadingExcel(true);
    setStatusMessage("");
    try {
      const filename = await downloadStaffWorkResultExcel(sheet, leaveRows, schedule);
      setStatusMessage(`"${filename}" 엑셀 파일을 다운로드했습니다.`);
    } catch {
      setStatusMessage("엑셀 파일 생성 중 오류가 발생했습니다.");
    } finally {
      setDownloadingExcel(false);
    }
  }

  const showResultForPrint =
    printTarget === null || printTarget === "both" || printTarget === "result";
  const showLeaveForPrint =
    printTarget === null || printTarget === "both" || printTarget === "leave";

  return (
    <div className="work-result-container">
      <div className="subtabs no-print">
        <button
          type="button"
          className={subTab === "staff" ? "selected" : ""}
          onClick={() => setSubTab("staff")}
        >
          직원 근무 결과표
        </button>
        <button
          type="button"
          className={subTab === "pharmacist" ? "selected" : ""}
          onClick={() => setSubTab("pharmacist")}
        >
          약사 근무 결과표
        </button>
      </div>

      {subTab === "pharmacist" ? (
        <section className="panel work-result-placeholder">
          <div className="section-title">
            <h2>약사 근무 결과표</h2>
            <p>
              약사 근무 결과표는 추후 메인 프로그램과 연동되는 기준으로 구현할 예정입니다.
            </p>
          </div>
          <div className="placeholder-box">
            <strong>메인 프로그램 연동 준비 중</strong>
            <p>
              현재는 <strong>직원 근무 결과표</strong> 및 <strong>직원 연차 현황</strong> 기능을
              먼저 사용하실 수 있습니다. 메인 프로그램 연동 양식 확정 시 이 탭에 추가됩니다.
            </p>
          </div>
        </section>
      ) : (
        <>
          <div className="panel work-result-toolbar no-print">
            <div className="work-result-toolbar-head">
              <div>
                <div className="work-result-status-row">
                  <h2>
                    {sheet.year}년 {String(sheet.month).padStart(2, "0")}월 직원 근무 결과표 · 연차 현황
                  </h2>
                  <span className={`wr-badge ${isFinalized ? "finalized" : "editing"}`}>
                    {isFinalized ? "수정 완료 (인쇄·저장 가능)" : "엑셀 편집 중"}
                  </span>
                </div>
                <p className="work-result-subtitle">
                  근무표의 나이트 직원·직원 순번과 자동 연동됩니다. 엑셀 칸을 직접 수정한 뒤{" "}
                  <strong>수정 완료</strong>를 누르면 결과표와 연차 현황을 양식에 맞춰 인쇄하고 폴더에
                  저장할 수 있습니다.
                </p>
              </div>
              <div className="work-result-actions">
                {!isFinalized ? (
                  <>
                    <button
                      type="button"
                      className="quiet"
                      disabled={isViewerMode}
                      onClick={handleResetToSchedule}
                    >
                      <RotateCcw size={15} /> 근무표 기준 재반영
                    </button>
                    <button
                      type="button"
                      className="wr-primary-btn"
                      disabled={isViewerMode}
                      onClick={() => handleToggleFinalized(true)}
                    >
                      <CheckCircle2 size={16} /> 수정 완료
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="quiet"
                    disabled={isViewerMode}
                    onClick={() => handleToggleFinalized(false)}
                  >
                    <Edit3 size={15} /> 다시 수정하기
                  </button>
                )}
              </div>
            </div>

            <div className={`work-result-output-bar ${isFinalized ? "highlighted" : ""}`}>
              <div className="output-group">
                <span className="output-group-label">양식 인쇄</span>
                <button type="button" onClick={() => onPrintWorkResult("both")}>
                  <Printer size={15} /> 결과표 + 연차현황 일괄 인쇄
                </button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => onPrintWorkResult("result")}
                >
                  <Printer size={15} /> 근무 결과표만 인쇄
                </button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => onPrintWorkResult("leave")}
                >
                  <Printer size={15} /> 연차 현황만 인쇄
                </button>
              </div>
              <div className="output-group">
                <span className="output-group-label">폴더 저장 / 엑셀</span>
                <button
                  type="button"
                  className="wr-save-btn"
                  disabled={savingFolder}
                  onClick={() => handleSaveToFolder(false)}
                >
                  <FolderOutput size={15} />{" "}
                  {savingFolder
                    ? "저장 중..."
                    : connectedFolderName
                      ? `폴더에 저장 (${connectedFolderName})`
                      : "폴더에 저장 (.xlsx)"}
                </button>
                {folderApiSupported && connectedFolderName && (
                  <button
                    type="button"
                    className="quiet"
                    disabled={savingFolder}
                    onClick={() => handleSaveToFolder(true)}
                  >
                    폴더 변경
                  </button>
                )}
                <button
                  type="button"
                  className="quiet"
                  disabled={downloadingExcel}
                  onClick={handleDownloadExcel}
                >
                  <Download size={15} /> {downloadingExcel ? "생성 중..." : "엑셀 다운로드"}
                </button>
              </div>
            </div>

            {statusMessage && (
              <p className="wr-status-message" role="status">
                {statusMessage}
              </p>
            )}

            <div className="wr-code-legend">
              <span>
                <strong>입력 코드:</strong>
              </span>
              <span>
                <code>O</code> 평일근무
              </span>
              <span>
                <code>off</code> 휴무
              </span>
              <span>
                <code>HD</code> 주말/휴일당직
              </span>
              <span>
                <code>N</code> 나이트(11시간)
              </span>
              <span>
                <code>연</code> 연차(1일)
              </span>
              <span>
                <code>반</code> 반차(0.5일)
              </span>
              <span>
                <code>병</code> 병가
              </span>
              <span>
                <code>공</code> 공가
              </span>
              <span>
                <code>육</code> 육아
              </span>
            </div>
          </div>

          <datalist id="wr-attendance-codes">
            {ATTENDANCE_CODE_OPTIONS.filter(Boolean).map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>

          <section
            className={`panel print-page wr-result-sheet ${
              !showResultForPrint ? "wr-hide-on-print" : ""
            }`}
          >
            <div className="wr-sheet-header">
              <div className="wr-sheet-dept">부서명 : 약제팀</div>
              <h3 className="wr-sheet-title">
                {sheet.year}년 ({sheet.month})월중 위탁직원 근태현황 월보
              </h3>
              <div className="wr-sheet-hr">
                <div>인사팀담당 : _______________</div>
                <div>인사팀장 : _______________</div>
              </div>
            </div>

            <div className="wr-table-scroll">
              <table className="wr-excel-table">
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
                          key={day.dateKey}
                          className={`col-day ${isRed ? "wr-holiday" : isBlue ? "wr-sat" : ""}`}
                          title={day.holidayName ?? ""}
                        >
                          {day.day}
                        </th>
                      );
                    })}
                    <th colSpan={10} className="col-summary-group">월 간 근 무 현 황</th>
                    <th colSpan={6} className="col-night-group">나이트 정산 (11h / 8h 올림)</th>
                  </tr>
                  <tr>
                    {schedule.days.map((day) => {
                      const isRed = day.weekday === 0 || day.holiday;
                      const isBlue = day.weekday === 6 && !day.holiday;
                      return (
                        <th
                          key={`${day.dateKey}-w`}
                          className={`col-day-sub ${isRed ? "wr-holiday" : isBlue ? "wr-sat" : ""}`}
                        >
                          {WEEKDAY_KO[day.weekday]}
                        </th>
                      );
                    })}
                    <th className="col-sum">근</th>
                    <th className="col-sum">off</th>
                    <th className="col-sum">연</th>
                    <th className="col-sum">병</th>
                    <th className="col-sum">공</th>
                    <th className="col-sum">육</th>
                    <th className="col-sum">반</th>
                    <th className="col-sum">HD</th>
                    <th className="col-sum">N</th>
                    <th className="col-sum col-total">계</th>
                    <th className="col-night">근무시간</th>
                    <th className="col-night">전월이월</th>
                    <th className="col-night">연장</th>
                    <th className="col-night">합계</th>
                    <th className="col-night col-night-days">산정일수</th>
                    <th className="col-night">부족시간</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((row) => {
                    const isNight = row.member.role === "N";
                    const override = monthEdits.nightOverrides[row.member.id];
                    return (
                      <tr key={row.member.id} className={isNight ? "wr-row-night" : "wr-row-day"}>
                        <td className="col-no">{row.no}</td>
                        <td className="col-role">{row.member.role}</td>
                        <td className="col-name">{row.member.name}</td>
                        {schedule.days.map((day, dayIdx) => {
                          const key = workResultCellKey(row.member.id, day.day);
                          const hasRaw = Object.prototype.hasOwnProperty.call(
                            monthEdits.cells,
                            key
                          );
                          const displayCode = row.days[dayIdx] ?? "";
                          const inputVal = hasRaw ? monthEdits.cells[key] : displayCode;
                          const isRed = day.weekday === 0 || day.holiday;
                          const isBlue = day.weekday === 6 && !day.holiday;

                          return (
                            <td
                              key={key}
                              className={attendanceCellClass(displayCode, isRed, isBlue)}
                            >
                              {isReadOnly ? (
                                <span className="wr-cell-static">{displayCode}</span>
                              ) : (
                                <input
                                  type="text"
                                  list="wr-attendance-codes"
                                  className="wr-cell-input"
                                  value={inputVal}
                                  aria-label={`${row.member.name} ${day.day}일 근태`}
                                  onChange={(e) =>
                                    handleCellChange(row.member.id, day.day, e.currentTarget.value)
                                  }
                                  onBlur={(e) =>
                                    handleCellBlur(row.member.id, day.day, e.currentTarget.value)
                                  }
                                />
                              )}
                            </td>
                          );
                        })}

                        {isNight ? (
                          <>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum muted"></td>
                            <td className="col-sum bold">{row.summary.night || ""}</td>
                            <td className="col-sum col-total">{row.summary.total}</td>
                          </>
                        ) : (
                          <>
                            <td className="col-sum">{row.summary.work || "·"}</td>
                            <td className="col-sum">{row.summary.off || "·"}</td>
                            <td className="col-sum">{row.summary.annual || "·"}</td>
                            <td className="col-sum">{row.summary.sick || "·"}</td>
                            <td className="col-sum">{row.summary.official || "·"}</td>
                            <td className="col-sum">{row.summary.parental || "·"}</td>
                            <td className="col-sum">{row.summary.half || "·"}</td>
                            <td className="col-sum">{row.summary.hd || "·"}</td>
                            <td className="col-sum">{row.summary.night || "·"}</td>
                            <td className="col-sum col-total">{row.summary.total}</td>
                          </>
                        )}

                        {row.nightSettlement ? (
                          <>
                            <td className="col-night">{row.nightSettlement.workHours}</td>
                            <td className="col-night">
                              {isReadOnly ? (
                                <span>{row.nightSettlement.prevCarryover}</span>
                              ) : (
                                <input
                                  type="number"
                                  className="wr-num-input"
                                  value={
                                    override?.prevCarryover !== undefined
                                      ? override.prevCarryover
                                      : row.nightSettlement.prevCarryover
                                  }
                                  aria-label={`${row.member.name} 전월이월`}
                                  onChange={(e) =>
                                    handleNightOverrideChange(
                                      row.member.id,
                                      "prevCarryover",
                                      e.currentTarget.value
                                    )
                                  }
                                />
                              )}
                            </td>
                            <td className="col-night">
                              {isReadOnly ? (
                                <span>{row.nightSettlement.overtimeHours || ""}</span>
                              ) : (
                                <input
                                  type="number"
                                  className="wr-num-input"
                                  value={override?.overtimeHours ?? ""}
                                  placeholder="0"
                                  aria-label={`${row.member.name} 연장시간`}
                                  onChange={(e) =>
                                    handleNightOverrideChange(
                                      row.member.id,
                                      "overtimeHours",
                                      e.currentTarget.value
                                    )
                                  }
                                />
                              )}
                            </td>
                            <td className="col-night">{row.nightSettlement.totalHours}</td>
                            <td className="col-night col-night-days">
                              {row.nightSettlement.calculatedWorkDays}
                            </td>
                            <td className="col-night">
                              {row.nightSettlement.shortageHours}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="col-night muted"></td>
                            <td className="col-night muted"></td>
                            <td className="col-night muted"></td>
                            <td className="col-night muted"></td>
                            <td className="col-night muted"></td>
                            <td className="col-night muted"></td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th rowSpan={4} className="col-no">일근무현황</th>
                    <th colSpan={2}>근무자수</th>
                    {sheet.dailyHeadcounts.map((item) => (
                      <td key={`w-${item.day}`}>{item.working}</td>
                    ))}
                    <td colSpan={10} rowSpan={4} className="wr-memo-cell">
                      <div className="wr-memo-label">특이사항 / 비고</div>
                      {isReadOnly ? (
                        <div className="wr-memo-static">{sheet.note || "-"}</div>
                      ) : (
                        <textarea
                          className="wr-memo-input"
                          rows={3}
                          value={sheet.note}
                          placeholder="예: 공가(예비군), 대체공휴일 근무, 나이트 트레이닝 등 특이사항"
                          onChange={(e) => handleNoteChange(e.currentTarget.value)}
                        />
                      )}
                    </td>
                    <th rowSpan={4} className="wr-sign-head">결<br />재</th>
                    <th colSpan={2} className="wr-sign-title">유니에스</th>
                    <th colSpan={3} className="wr-sign-title">약제팀</th>
                  </tr>
                  <tr>
                    <th colSpan={2}>휴가자(OFF)수</th>
                    {sheet.dailyHeadcounts.map((item) => (
                      <td key={`o-${item.day}`}>{item.off}</td>
                    ))}
                    <td colSpan={2} rowSpan={3} className="wr-sign-box"></td>
                    <td colSpan={3} rowSpan={3} className="wr-sign-box"></td>
                  </tr>
                  <tr>
                    <th colSpan={2}>결 원 수</th>
                    {sheet.dailyHeadcounts.map((item) => (
                      <td key={`v-${item.day}`}>{item.vacant}</td>
                    ))}
                  </tr>
                  <tr>
                    <th colSpan={2}>계</th>
                    {sheet.dailyHeadcounts.map((item) => (
                      <td key={`t-${item.day}`}>{item.total}</td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section
            className={`panel print-page wr-leave-sheet ${
              !showLeaveForPrint ? "wr-hide-on-print" : ""
            }`}
          >
            <div className="wr-sheet-header">
              <div className="wr-sheet-dept">부서명 : 약제팀</div>
              <h3 className="wr-sheet-title">
                {sheet.year}년 {sheet.month}월 직원 연차 현황
              </h3>
              <div className="wr-sheet-hr">
                <div>기준일 : {sheet.year}년 {sheet.month}월 말일</div>
              </div>
            </div>

            <p className="wr-leave-rule-banner">
              <strong>연차 산정 기준:</strong> 입사 후 1개월 경과마다 1개 발생(1년 미만 최대 11개) ·
              만 1년 경과 시 15개 발생(2년 근무 기간 총 26개) · 당월 근무결과표의 <code>연</code>
              (1일) / <code>반</code>(0.5일) 자동 반영
            </p>

            <div className="wr-table-scroll">
              <table className="wr-leave-table">
                <thead>
                  <tr>
                    <th className="col-no">NO</th>
                    <th className="col-role">구분</th>
                    <th className="col-name">이 름</th>
                    <th className="col-hire">입사일</th>
                    <th>근속기간</th>
                    <th>연차 발생 기준</th>
                    <th>발생 연차</th>
                    <th>이월/조정</th>
                    <th>전월 누적 사용</th>
                    <th>당월 사용</th>
                    <th>잔여 연차</th>
                    <th>비고</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRows.map((item) => {
                    const profile = leaveProfiles[item.member.id];
                    return (
                      <tr key={item.member.id}>
                        <td className="col-no">{item.no}</td>
                        <td className="col-role">{item.member.role}</td>
                        <td className="col-name">{item.member.name}</td>
                        <td className="col-hire">
                          {isReadOnly ? (
                            <span>{item.hireDate || "-"}</span>
                          ) : (
                            <input
                              type="date"
                              className="wr-date-input"
                              value={profile?.hireDate ?? ""}
                              aria-label={`${item.member.name} 입사일`}
                              onChange={(e) =>
                                handleProfileChange(item.member.id, {
                                  hireDate: e.currentTarget.value
                                })
                              }
                            />
                          )}
                        </td>
                        <td>{item.tenureLabel}</td>
                        <td className="col-stage">{item.stageLabel}</td>
                        <td className="bold">{formatLeaveNumber(item.accruedDays)}</td>
                        <td>
                          {isReadOnly ? (
                            <span>{formatLeaveNumber(item.adjustment)}</span>
                          ) : (
                            <input
                              type="number"
                              step="0.5"
                              className="wr-num-input"
                              value={profile?.adjustment ?? 0}
                              aria-label={`${item.member.name} 이월/조정`}
                              onChange={(e) => {
                                const val = Number(e.currentTarget.value);
                                handleProfileChange(item.member.id, {
                                  adjustment: Number.isNaN(val) ? 0 : val
                                });
                              }}
                            />
                          )}
                        </td>
                        <td>{formatLeaveNumber(item.priorUsedDays)}</td>
                        <td className={item.currentMonthUsedDays > 0 ? "wr-used-highlight" : ""}>
                          {formatLeaveNumber(item.currentMonthUsedDays)}
                        </td>
                        <td
                          className={`wr-remaining-cell ${
                            item.remainingDays < 0 ? "negative" : ""
                          }`}
                        >
                          {formatLeaveNumber(item.remainingDays)}
                        </td>
                        <td className="col-note">
                          {isReadOnly ? (
                            <span>{item.note}</span>
                          ) : (
                            <input
                              type="text"
                              className="wr-text-input"
                              value={profile?.note ?? ""}
                              placeholder="비고"
                              aria-label={`${item.member.name} 연차 비고`}
                              onChange={(e) =>
                                handleProfileChange(item.member.id, {
                                  note: e.currentTarget.value
                                })
                              }
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
