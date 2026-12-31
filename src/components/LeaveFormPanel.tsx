import {
  CheckCircle2,
  FileText,
  FolderDown,
  Printer,
  Stamp
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  buildStandaloneLeaveFormHtml,
  formatKoreanDateParts,
  formatLeaveDaysCount,
  formatLeaveNumber,
  LeaveApplicationForm
} from "../domain/leaveForm";
import { ScheduleChangeRequest } from "../domain/schedulePortal";
import {
  AUTO_SAVE_FOLDER_CONFIG,
  saveLeaveFormHtmlToFolder
} from "../localFolderSave";
import { getManagerStampDataUrl, managerStampUrl } from "../stampAsset";

type LeaveFormPanelProps = {
  year: number;
  month: number;
  forms: LeaveApplicationForm[];
  isAdmin: boolean;
  firebaseReady: boolean;
  isLoggedIn: boolean;
  hasMapping: boolean;
  requestsById?: Record<string, ScheduleChangeRequest>;
  onApproveLeaveRequest?: (request: ScheduleChangeRequest) => Promise<void>;
};

export function LeaveFormPanel({
  year,
  month,
  forms,
  isAdmin,
  firebaseReady,
  isLoggedIn,
  hasMapping,
  requestsById,
  onApproveLeaveRequest
}: LeaveFormPanelProps) {
  const [selectedFormId, setSelectedFormId] = useState<string>("");
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "approved" | "pending">("all");
  const [savingBusy, setSavingBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const staffNames = useMemo(
    () => Array.from(new Set(forms.map((f) => f.requesterName))).sort((a, b) => a.localeCompare(b, "ko")),
    [forms]
  );

  const filteredForms = useMemo(() => {
    return forms.filter((form) => {
      if (isAdmin && staffFilter !== "all" && form.requesterName !== staffFilter) {
        return false;
      }
      if (statusFilter === "approved" && !form.isApproved) return false;
      if (statusFilter === "pending" && form.status !== "pending") return false;
      return true;
    });
  }, [forms, isAdmin, staffFilter, statusFilter]);

  useEffect(() => {
    if (filteredForms.length === 0) {
      setSelectedFormId("");
      return;
    }
    if (!filteredForms.some((f) => f.id === selectedFormId)) {
      setSelectedFormId(filteredForms[0].id);
    }
  }, [filteredForms, selectedFormId]);

  const selectedForm = useMemo(
    () => filteredForms.find((f) => f.id === selectedFormId) ?? filteredForms[0] ?? null,
    [filteredForms, selectedFormId]
  );

  const approvedForms = useMemo(
    () => filteredForms.filter((f) => f.isApproved),
    [filteredForms]
  );

  async function handlePrintForm(form: LeaveApplicationForm) {
    const stampDataUrl = form.isApproved ? await getManagerStampDataUrl() : undefined;
    const html = buildStandaloneLeaveFormHtml(form, stampDataUrl);
    const win = window.open("", "_blank", "width=840,height=1040");
    if (!win) {
      setNotice("팝업이 차단되어 인쇄 창을 열 수 없습니다. 브라우저 팝업 허용 후 다시 시도해 주세요.");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    window.setTimeout(() => {
      win.focus();
      win.print();
    }, 250);
  }

  async function handleSaveSingleToFolder(form: LeaveApplicationForm) {
    setSavingBusy(true);
    setNotice("");
    try {
      const stampDataUrl = form.isApproved ? await getManagerStampDataUrl() : undefined;
      const html = buildStandaloneLeaveFormHtml(form, stampDataUrl);
      const [yStr, mStr] = form.monthKey.split("-");
      const res = await saveLeaveFormHtmlToFolder({
        year: Number(yStr) || year,
        month: Number(mStr) || month,
        filename: form.fileName,
        htmlContent: html
      });
      if (res.cancelled) {
        setNotice("휴가원 폴더 저장이 취소되었습니다.");
      } else if (res.savedToFolder) {
        setNotice(`휴가원 폴더에 저장 완료: ${res.folderLabel}\\${res.filename}`);
      } else {
        setNotice(`휴가원 파일을 다운로드했습니다: ${res.filename}`);
      }
    } catch {
      setNotice("휴가원 저장 중 오류가 발생했습니다.");
    } finally {
      setSavingBusy(false);
    }
  }

  async function handleSaveAllApprovedToFolder() {
    if (approvedForms.length === 0) {
      setNotice("승인 완료된 휴가원이 없습니다.");
      return;
    }
    setSavingBusy(true);
    setNotice("");
    try {
      const stampDataUrl = await getManagerStampDataUrl();
      let savedCount = 0;
      let lastFolderLabel = "";
      for (const form of approvedForms) {
        const html = buildStandaloneLeaveFormHtml(form, stampDataUrl);
        const [yStr, mStr] = form.monthKey.split("-");
        const res = await saveLeaveFormHtmlToFolder({
          year: Number(yStr) || year,
          month: Number(mStr) || month,
          filename: form.fileName,
          htmlContent: html
        });
        if (res.cancelled) break;
        savedCount += 1;
        if (res.folderLabel) lastFolderLabel = res.folderLabel;
      }
      if (savedCount > 0) {
        setNotice(
          lastFolderLabel
            ? `승인 완료 휴가원 ${savedCount}건을 휴가원 폴더(${lastFolderLabel})에 일괄 저장했습니다.`
            : `승인 완료 휴가원 ${savedCount}건을 다운로드했습니다.`
        );
      }
    } catch {
      setNotice("휴가원 일괄 저장 중 오류가 발생했습니다.");
    } finally {
      setSavingBusy(false);
    }
  }

  return (
    <section className="panel portal-work-result-panel leave-form-panel">
      <div className="section-title leave-form-header-row">
        <div>
          <h2>
            {year}년 {month}월 {isAdmin ? "직원 휴가원 보관함 (전체)" : "내 휴가원"}
          </h2>
          <p>
            {isAdmin
              ? `관리자 권한으로 전체 직원의 휴가신청서를 열람·인쇄·폴더 저장할 수 있습니다. 승인 시 부서장 도장이 자동 날인되어 휴가원 폴더(${AUTO_SAVE_FOLDER_CONFIG.leaveForm.rootPathLabel}\\${year}년\\${month}월)에 저장됩니다.`
              : "본인이 신청한 휴가원만 확인할 수 있습니다. 승인 완료 시 부서장 승인 란에 도장이 자동으로 날인됩니다."}
          </p>
        </div>

        {isAdmin && approvedForms.length > 0 && (
          <button
            type="button"
            className="wr-save-btn"
            disabled={savingBusy}
            onClick={() => void handleSaveAllApprovedToFolder()}
          >
            <FolderDown size={15} />{" "}
            {savingBusy
              ? "저장 중..."
              : `승인 휴가원 ${approvedForms.length}건 폴더 일괄 저장`}
          </button>
        )}
      </div>

      {notice && (
        <p className="wr-status-message" role="status">
          {notice}
        </p>
      )}

      {!isAdmin && firebaseReady && !isLoggedIn ? (
        <p className="portal-empty">
          Google 로그인 후 본인 휴가원만 확인할 수 있습니다.
        </p>
      ) : !isAdmin && firebaseReady && !hasMapping ? (
        <p className="portal-empty">
          상단에서 본인 이름을 Google 계정과 연결하면 본인 휴가원을 확인할 수 있습니다.
        </p>
      ) : (
        <>
          <div className="leave-form-filters">
            {isAdmin && (
              <label>
                <span>직원</span>
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.currentTarget.value)}
                >
                  <option value="all">전체 직원 ({forms.length}건)</option>
                  {staffNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span>결재 상태</span>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.currentTarget.value as "all" | "approved" | "pending")
                }
              >
                <option value="all">전체 ({forms.length}건)</option>
                <option value="approved">승인 완료 (도장 날인)</option>
                <option value="pending">승인 대기</option>
              </select>
            </label>
          </div>

          {filteredForms.length === 0 ? (
            <p className="portal-empty">
              {year}년 {month}월에 작성된 휴가원이 없습니다. 근무표 탭에서 휴가(연차·반차·병가·공가)를
              신청하면 신청자 이름으로 휴가신청서가 자동 작성됩니다.
            </p>
          ) : (
            <div className="leave-form-workspace">
              <aside className="leave-form-list" aria-label="휴가원 목록">
                {filteredForms.map((form) => {
                  const active = selectedForm?.id === form.id;
                  return (
                    <button
                      key={form.id}
                      type="button"
                      className={`leave-form-list-item ${active ? "active" : ""}`}
                      onClick={() => setSelectedFormId(form.id)}
                    >
                      <div className="leave-form-list-top">
                        <strong>
                          <FileText size={14} /> {form.requesterName}
                        </strong>
                        <span
                          className={`portal-status-pill ${
                            form.isCancelled
                              ? "rejected"
                              : form.isApproved
                                ? "approved"
                                : form.status
                          }`}
                        >
                          {form.isCancelled
                            ? "취소됨"
                            : form.isApproved
                              ? "승인·날인"
                              : form.status === "pending"
                                ? "승인 대기"
                                : "반려"}
                        </span>
                      </div>
                      <div className="leave-form-list-meta">
                        <span>
                          {form.startDateKey} · {form.requestTypeLabel} (
                          {formatLeaveDaysCount(form.daysCount)}일)
                        </span>
                        <small>{form.reason}</small>
                      </div>
                    </button>
                  );
                })}
              </aside>

              {selectedForm && (
                <div className="leave-form-preview-wrap">
                  <div className="leave-form-action-bar">
                    <div className="leave-form-file-badge">
                      <strong>{selectedForm.fileName}</strong>
                      {selectedForm.isApproved ? (
                        <span className="leave-stamp-done-tag">
                          <Stamp size={13} /> 부서장 도장 날인 완료
                        </span>
                      ) : selectedForm.isCancelled ? (
                        <span className="portal-status-pill rejected">휴가 취소됨</span>
                      ) : (
                        <span className="portal-status-pill pending">승인 대기 (미날인)</span>
                      )}
                    </div>

                    <div className="leave-form-action-btns">
                      {isAdmin &&
                        selectedForm.status === "pending" &&
                        !selectedForm.isCancelled &&
                        onApproveLeaveRequest &&
                        requestsById?.[selectedForm.requestId] && (
                          <button
                            type="button"
                            className="wr-approve-btn"
                            disabled={savingBusy}
                            onClick={async () => {
                              setSavingBusy(true);
                              try {
                                await onApproveLeaveRequest(requestsById[selectedForm.requestId]);
                                setNotice(`${selectedForm.requesterName}님의 휴가원을 승인했습니다.`);
                              } catch (error) {
                                setNotice(error instanceof Error ? error.message : "승인에 실패했습니다. 다시 시도해 주세요.");
                              } finally {
                                setSavingBusy(false);
                              }
                            }}
                          >
                            <CheckCircle2 size={14} /> 승인 및 도장 날인
                          </button>
                        )}
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => void handlePrintForm(selectedForm)}
                      >
                        <Printer size={14} /> 인쇄 / PDF 저장
                      </button>
                      <button
                        type="button"
                        className="wr-primary-btn"
                        disabled={savingBusy}
                        onClick={() => void handleSaveSingleToFolder(selectedForm)}
                      >
                        <FolderDown size={14} /> 휴가원 폴더에 저장
                      </button>
                    </div>
                  </div>

                  <LeaveApplicationSheetView form={selectedForm} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function LeaveApplicationSheetView({ form }: { form: LeaveApplicationForm }) {
  const start = formatKoreanDateParts(form.startDateKey);
  const end = formatKoreanDateParts(form.endDateKey);
  const submitted = formatKoreanDateParts(form.submittedDateKey);
  const hire = form.hireDate ? formatKoreanDateParts(form.hireDate) : null;
  const hireText = hire?.yearFull
    ? `${hire.yearFull}년 ${hire.month}월 ${hire.day}일`
    : form.hireDate || "-";

  return (
    <div className="leave-doc-sheet" aria-label={`${form.requesterName} 휴가신청서`}>
      <div className="leave-doc-top">
        <div className="leave-doc-title-area">
          <div className="leave-doc-title">휴가신청서</div>
        </div>
        <table className="leave-doc-approval">
          <tbody>
            <tr>
              <th rowSpan={2} className="leave-doc-approval-side">
                결<br />재
              </th>
              <th className="leave-doc-approval-head">
                승인
                <br />
                (부서장)
              </th>
              <th className="leave-doc-approval-head">확인</th>
            </tr>
            <tr>
              <td className="leave-doc-approval-box">
                {form.isApproved ? (
                  <img
                    src={managerStampUrl}
                    alt="부서장 승인 도장"
                    className="leave-doc-stamp"
                  />
                ) : (
                  <span className="leave-doc-stamp-pending">
                    {form.isCancelled ? "취소" : "대기"}
                  </span>
                )}
              </td>
              <td className="leave-doc-approval-box" />
            </tr>
          </tbody>
        </table>
      </div>

      <div className="leave-doc-info">
        <div className="leave-doc-info-row">
          <div className="leave-doc-pair">
            <span className="leave-doc-label">소 속 :</span>
            <span>{form.department}</span>
          </div>
        </div>
        <div className="leave-doc-info-row">
          <div className="leave-doc-pair">
            <span className="leave-doc-label">성 명 :</span>
            <strong>{form.requesterName}</strong>
          </div>
          <div className="leave-doc-pair">
            <span className="leave-doc-label">사원번호 :</span>
            <span>{form.employeeNumber}</span>
          </div>
        </div>
        <div className="leave-doc-info-row">
          <div className="leave-doc-pair">
            <span className="leave-doc-label">입사일 :</span>
            <span>{hireText}</span>
          </div>
        </div>
        <div className="leave-doc-leave-summary">
          <div>
            <span>총휴가 :</span>{" "}
            <strong className="leave-doc-num">{formatLeaveNumber(form.totalLeave)}</strong> 개
          </div>
          <div>
            <span>사용휴가 :</span>{" "}
            <strong className="leave-doc-num">{formatLeaveNumber(form.usedLeave)}</strong> 개
          </div>
          <div>
            <span>잔여휴가 :</span>{" "}
            <strong className="leave-doc-num">{formatLeaveNumber(form.remainingLeave)}</strong> 개
          </div>
        </div>
      </div>

      <div className="leave-doc-statement">
        아래와 같은 사유로 휴가를 신청하오니 검토후 허락하여 주시기 바랍니다.
      </div>

      <table className="leave-doc-detail-table">
        <tbody>
          <tr>
            <th>기 간</th>
            <td>
              20<strong>{start.yearShort}</strong> 년 <strong>{start.month}</strong> 월{" "}
              <strong>{start.day}</strong> 일 &nbsp;~&nbsp; 20<strong>{end.yearShort}</strong> 년{" "}
              <strong>{end.month}</strong> 월 <strong>{end.day}</strong> 일 까지 (&nbsp;
              <strong>{formatLeaveDaysCount(form.daysCount)}</strong> 일간&nbsp;)
            </td>
          </tr>
          <tr>
            <th>사 유</th>
            <td>
              [{form.requestTypeLabel}] {form.reason}
            </td>
          </tr>
          <tr>
            <th className="tight">긴급연락처</th>
            <td>{form.emergencyContact}</td>
          </tr>
        </tbody>
      </table>

      <div className="leave-doc-footer">
        <div className="leave-doc-submit">
          <div className="leave-doc-submit-date">
            20<strong>{submitted.yearShort}</strong> 년 &nbsp;
            <strong>{submitted.month}</strong> 월 &nbsp;
            <strong>{submitted.day}</strong> 일
          </div>
          <div className="leave-doc-submit-person">
            <span>제 출 인 :</span>
            <strong className="leave-doc-submit-name">{form.requesterName}</strong>
            <span>(인)</span>
          </div>
        </div>
        <div className="leave-doc-company">(주) 유니에스 대표이사 &nbsp;귀하</div>
      </div>
    </div>
  );
}
