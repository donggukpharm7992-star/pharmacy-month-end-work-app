import {
  BellRing,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  CloudUpload,
  Download,
  Edit3,
  ExternalLink,
  FolderOutput,
  Link2,
  LogIn,
  LogOut,
  Mail,
  Printer,
  RotateCcw,
  Stamp,
  X
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { buildMilestoneAlertKey, usePersistentAlertPopup } from "../alertPolicy";
import {
  buildLeaveApplicationForms,
  formatLeaveDaysCount
} from "../domain/leaveForm";
import {
  buildCombinedLeaveFormsPdfFileName,
  buildLeaveFormsPdfBytes,
  downloadLeaveFormsPdf
} from "../leaveFormPdf";
import { MonthSchedule } from "../domain/schedule";
import {
  buildMonthlyPortalUrl,
  decodeRequestTransferCode,
  PORTAL_REQUEST_TYPE_LABELS,
  ScheduleChangeRequest
} from "../domain/schedulePortal";
import {
  confirmationDocId,
  findEmailByMemberId,
  normalizeEmail,
  resolveRowConfirmationStatus,
  StaffEmailMapping,
  StaffWorkConfirmation
} from "../domain/workConfirmation";
import { AuthUserSummary } from "../firebaseSync";
import {
  GmailApiDisabledError,
  GmailAttachment,
  sendGmailWithAttachments
} from "../gmailSend";
import {
  ATTENDANCE_CODE_OPTIONS,
  AttendanceCode,
  MonthWorkResultEdits,
  ROLE_LABELS,
  StaffAnnualLeaveProfiles,
  StaffAnnualLeaveRow,
  StaffWorkResultSheet,
  normalizeAttendanceCode,
  workResultCellKey
} from "../domain/workResult";
import { managerStampUrl } from "../stampAsset";
import { isViewerMode } from "../storage";
import {
  buildStaffWorkResultWorkbook,
  downloadStaffWorkResultExcel,
  expectedWorkResultSavePath,
  getConnectedWorkResultFolderName,
  isFolderSaveSupported,
  saveStaffWorkResultToFolder,
  WORK_RESULT_ROOT_FOLDER_PATH,
  workResultApprovalExcelFilename
} from "../workResultExcel";
import { LeaveFormPanel } from "./LeaveFormPanel";

export type WorkResultSubTab = "staff" | "pharmacist";
export type WorkResultPrintTarget = "both" | "result" | "leave";

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];
const UNIES_REPORT_EMAIL = "seun@unies.com";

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
  portalRequests: ScheduleChangeRequest[];
  onApproveRequest: (request: ScheduleChangeRequest) => void;
  onRejectRequest: (requestId: string) => void;
  onImportRequest: (request: ScheduleChangeRequest) => void;
  pharmacistFinalized: boolean;
  onTogglePharmacistFinalized: (next: boolean) => void;
  firebaseReady: boolean;
  authUser: AuthUserSummary | null;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  confirmations: Record<string, StaffWorkConfirmation>;
  emailMappings: Record<string, StaffEmailMapping>;
  onUpdateEmailMapping: (
    memberId: string,
    memberName: string,
    role: "N" | "D",
    email: string
  ) => Promise<void>;
  onPublishMonthToCloud: () => Promise<void>;
  isPortalMonthApproved: boolean;
  isPortalMonthAutoHidden: boolean;
  onTogglePortalMonthApproval: (nextApproved: boolean) => Promise<void>;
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

function formatLeaveNumber(value: number | null): string {
  if (value === null) return "";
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
  onPrintWorkResult,
  portalRequests,
  onApproveRequest,
  onRejectRequest,
  onImportRequest,
  pharmacistFinalized,
  onTogglePharmacistFinalized,
  firebaseReady,
  authUser,
  onSignInGoogle,
  onSignOutGoogle,
  confirmations,
  emailMappings,
  onUpdateEmailMapping,
  onPublishMonthToCloud,
  isPortalMonthApproved,
  isPortalMonthAutoHidden,
  onTogglePortalMonthApproval
}: WorkResultTabProps) {
  const [subTab, setSubTab] = useState<WorkResultSubTab>("staff");
  const [savingFolder, setSavingFolder] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [approvingAndMailing, setApprovingAndMailing] = useState(false);
  const [mailDispatchInfo, setMailDispatchInfo] = useState<{
    sentDirectly: boolean;
    sentAtLabel?: string;
    enableGmailApiUrl?: string;
    errorDetail?: string;
    mailtoUrl: string;
    gmailUrl: string;
    excelLabel: string;
    leaveFilename: string;
    leaveCount: number;
  } | null>(null);
  const [publishingCloud, setPublishingCloud] = useState(false);
  const [togglingApproval, setTogglingApproval] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [connectedFolderName, setConnectedFolderName] = useState("");
  const [staffApprovalOpen, setStaffApprovalOpen] = useState(true);
  const [staffProcessedOpen, setStaffProcessedOpen] = useState(false);
  const [outputAccordionOpen, setOutputAccordionOpen] = useState(false);
  const [pharmacistApprovalOpen, setPharmacistApprovalOpen] = useState(true);
  const [pharmacistProcessedOpen, setPharmacistProcessedOpen] = useState(false);

  const currentMonthKey = `${sheet.year}-${String(sheet.month).padStart(2, "0")}`;
  const milestoneRows = useMemo(
    () => leaveRows.filter((r) => Boolean(r.milestoneAlert)),
    [leaveRows]
  );
  const month2Rows = milestoneRows.filter((r) => r.milestoneAlert === "month2");
  const month11Rows = milestoneRows.filter((r) => r.milestoneAlert === "month11");
  const milestoneAlertKey = useMemo(
    () => buildMilestoneAlertKey(milestoneRows),
    [milestoneRows]
  );
  const {
    isOpen: milestoneModalOpen,
    closeTemporarily: closeMilestoneTemporarily,
    confirmPermanently: confirmMilestonePermanently,
    openManually: openMilestoneManually
  } = usePersistentAlertPopup(milestoneAlertKey, subTab === "staff" && milestoneRows.length > 0);
  const confirmStats = sheet.rows.reduce(
    (acc, row) => {
      const st = resolveRowConfirmationStatus(
        row,
        confirmations[confirmationDocId(currentMonthKey, row.member.id)]
      ).state;
      if (st === "confirmed") acc.confirmed += 1;
      else if (st === "needs_reconfirm") acc.reconfirm += 1;
      else acc.unconfirmed += 1;
      return acc;
    },
    { confirmed: 0, reconfirm: 0, unconfirmed: 0 }
  );

  useEffect(() => {
    void getConnectedWorkResultFolderName().then((name) => {
      if (name) setConnectedFolderName(name);
    });
  }, []);

  const portalUrl = buildMonthlyPortalUrl(window.location.href, sheet.year, sheet.month);
  const staffMonthRequests = portalRequests.filter(
    (r) => r.monthKey === currentMonthKey && r.group === "staff"
  );
  const staffPendingRequests = staffMonthRequests.filter((r) => r.status === "pending");
  const staffProcessedRequests = staffMonthRequests.filter((r) => r.status !== "pending");
  const staffPendingCount = staffPendingRequests.length;
  const pharmacistMonthRequests = portalRequests.filter(
    (r) => r.monthKey === currentMonthKey && r.group === "pharmacist"
  );
  const pharmacistPendingRequests = pharmacistMonthRequests.filter((r) => r.status === "pending");
  const pharmacistProcessedRequests = pharmacistMonthRequests.filter((r) => r.status !== "pending");
  const pharmacistPendingCount = pharmacistPendingRequests.length;

  function handleImportTransferCode() {
    const raw = window.prompt(
      "직원/약사가 전달한 신청 코드를 붙여넣어 주세요."
    );
    if (!raw) return;
    const decoded = decodeRequestTransferCode(raw);
    if (!decoded) {
      setStatusMessage("유효하지 않은 신청 코드입니다. 다시 확인해 주세요.");
      return;
    }
    onImportRequest(decoded);
    setStatusMessage(
      `${decoded.requesterName}님의 "${PORTAL_REQUEST_TYPE_LABELS[decoded.requestType]}" 신청을 가져왔습니다. 승인 버튼을 누르면 결과표에 반영됩니다.`
    );
  }

  const isFinalized = sheet.finalized;
  const isManagerApproved = Boolean(sheet.managerApproved);
  const isReadOnly = isViewerMode || isFinalized;

  const monthLeaveForms = useMemo(
    () =>
      buildLeaveApplicationForms({
        requests: portalRequests,
        leaveRows,
        monthKey: currentMonthKey
      }),
    [currentMonthKey, leaveRows, portalRequests]
  );

  const approvedLeaveForms = useMemo(
    () => monthLeaveForms.filter((f) => f.isApproved),
    [monthLeaveForms]
  );

  const requestsById = useMemo(() => {
    const map: Record<string, ScheduleChangeRequest> = {};
    for (const r of portalRequests) map[r.id] = r;
    return map;
  }, [portalRequests]);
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
        const savedRoot = await getConnectedWorkResultFolderName();
        setConnectedFolderName(savedRoot || result.folderName || "");
        setStatusMessage(
          `[${result.folderName}] 폴더에 "${result.filename}" 파일을 자동 저장했습니다.`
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
      setStatusMessage(
        `"${filename}" 엑셀 파일을 다운로드했습니다. 엑셀에서 바로 인쇄하시면 A4 한 페이지에 맞춰 출력됩니다.`
      );
    } catch {
      setStatusMessage("엑셀 파일 생성 중 오류가 발생했습니다.");
    } finally {
      setDownloadingExcel(false);
    }
  }

  function buildUniesMailContent(excelFilename: string, leaveFilename: string): {
    subject: string;
    body: string;
    mailtoUrl: string;
    gmailUrl: string;
  } {
    const subject = `[동국대일산병원 약제팀] ${sheet.year}년 ${sheet.month}월 위탁직원 근무 결과표 및 휴가원 송부`;
    const leaveSummaryLines =
      approvedLeaveForms.length > 0
        ? approvedLeaveForms.map(
            (form, idx) =>
              `  ${idx + 1}. ${form.requesterName} (${form.startDateKey}, ${form.requestTypeLabel} ${formatLeaveDaysCount(form.daysCount)}일)`
          )
        : ["  (해당 월 승인된 휴가원 없음)"];

    const body = [
      "안녕하세요, 동국대학교일산병원 약제팀입니다.",
      "",
      `${sheet.year}년 ${sheet.month}월 위탁직원 근무 결과표(약제팀 부서장 날인 완료) 및 승인된 휴가원 ${approvedLeaveForms.length}건을 첨부하여 송부드립니다.`,
      "",
      "■ 첨부 파일",
      `- 근무 결과표: ${excelFilename}`,
      ...(approvedLeaveForms.length > 0
        ? [`- 휴가원 (${approvedLeaveForms.length}건 통합본): ${leaveFilename}`, ...leaveSummaryLines]
        : ["- 휴가원: 해당 월 승인 건 없음"]),
      "",
      "감사합니다."
    ].join("\n");

    const encodedSubject = encodeURIComponent(subject);
    const encodedBody = encodeURIComponent(body);
    return {
      subject,
      body,
      mailtoUrl: `mailto:${UNIES_REPORT_EMAIL}?subject=${encodedSubject}&body=${encodedBody}`,
      gmailUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(UNIES_REPORT_EMAIL)}&su=${encodedSubject}&body=${encodedBody}`
    };
  }

  async function handleApproveAndSendWorkResult() {
    if (isViewerMode) return;
    setApprovingAndMailing(true);
    setStatusMessage("");
    const nowIso = new Date().toISOString();

    onUpdateMonthEdits((current) => ({
      ...current,
      finalized: true,
      managerApproved: true,
      managerApprovedAt: nowIso
    }));

    const stampedSheet: StaffWorkResultSheet = {
      ...sheet,
      finalized: true,
      managerApproved: true,
      managerApprovedAt: nowIso
    };

    const excelFilename = workResultApprovalExcelFilename(sheet.year, sheet.month);
    const leaveFilename =
      approvedLeaveForms.length > 0
        ? buildCombinedLeaveFormsPdfFileName(sheet.year, sheet.month)
        : "";

    const { subject, body, mailtoUrl, gmailUrl } = buildUniesMailContent(
      excelFilename,
      leaveFilename
    );

    try {
      // 1. '근무 결과표만 인쇄' 내용 + 약제팀 도장이 포함된 결재본 엑셀 바이트 생성
      const workbook = await buildStaffWorkResultWorkbook(
        stampedSheet,
        leaveRows,
        schedule,
        { workResultOnly: true }
      );
      const excelBuffer = await workbook.xlsx.writeBuffer();
      const attachments: GmailAttachment[] = [
        {
          filename: excelFilename,
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          bytes: new Uint8Array(excelBuffer)
        }
      ];

      // 2. 승인된 휴가원 통합본 PDF(A4 · 직원 이름순 · 부서장 도장 날인 포함) 바이트 생성
      if (approvedLeaveForms.length > 0 && leaveFilename) {
        const pdfBytes = await buildLeaveFormsPdfBytes(approvedLeaveForms);
        attachments.push({
          filename: leaveFilename,
          mimeType: "application/pdf",
          bytes: pdfBytes
        });
      }

      // 3. Gmail API로 파일 2개를 실제 첨부하여 seun@unies.com으로 자동 발송
      await sendGmailWithAttachments({
        to: UNIES_REPORT_EMAIL,
        subject,
        bodyText: body,
        attachments,
        loginHintEmail: authUser?.email
      });

      const sentAtLabel = new Date().toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit"
      });
      setMailDispatchInfo({
        sentDirectly: true,
        sentAtLabel,
        mailtoUrl,
        gmailUrl,
        excelLabel: excelFilename,
        leaveFilename,
        leaveCount: approvedLeaveForms.length
      });
      setStatusMessage(
        `근무 결과표 하단 '약제팀' 란에 도장을 날인하고, "${excelFilename}"${leaveFilename ? ` 및 "${leaveFilename}"` : ""} 파일을 자동 첨부하여 ${UNIES_REPORT_EMAIL}으로 발송 완료했습니다.`
      );
    } catch (err) {
      if (err instanceof GmailApiDisabledError) {
        setMailDispatchInfo({
          sentDirectly: false,
          enableGmailApiUrl: err.enableUrl,
          errorDetail: err.message,
          mailtoUrl,
          gmailUrl,
          excelLabel: excelFilename,
          leaveFilename,
          leaveCount: approvedLeaveForms.length
        });
        setStatusMessage(err.message);
      } else {
        const detail =
          err instanceof Error ? err.message : "Gmail 자동 발송 중 오류가 발생했습니다.";
        setMailDispatchInfo({
          sentDirectly: false,
          errorDetail: detail,
          mailtoUrl,
          gmailUrl,
          excelLabel: excelFilename,
          leaveFilename,
          leaveCount: approvedLeaveForms.length
        });
        setStatusMessage(`결재 도장은 날인되었으나 자동 메일 발송에 실패했습니다: ${detail}`);
      }
    } finally {
      setApprovingAndMailing(false);
    }
  }

  function handleClearManagerApproval() {
    if (isViewerMode) return;
    onUpdateMonthEdits((current) => ({
      ...current,
      managerApproved: false,
      managerApprovedAt: undefined
    }));
    setMailDispatchInfo(null);
    setStatusMessage("근무 결과표 결재 확인(약제팀 도장)을 해제했습니다.");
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
          {staffPendingCount > 0 && (
            <span className="wr-pending-dot">{staffPendingCount}</span>
          )}
        </button>
        <button
          type="button"
          className={subTab === "pharmacist" ? "selected" : ""}
          onClick={() => setSubTab("pharmacist")}
        >
          약사 근무 결과표
          {pharmacistPendingCount > 0 && (
            <span className="wr-pending-dot">{pharmacistPendingCount}</span>
          )}
        </button>
      </div>

      {/* 월별 근무표 신청 링크 연결 바 (직원·약사 공통) */}
      <section className="panel wr-portal-bar no-print">
        <div className="wr-portal-bar-info">
          <div className="wr-portal-bar-title">
            <Link2 size={16} />
            <strong>
              직원·약사 전용 근무표 변경 · 휴가 · 당직 신청 링크 (고정 주소)
            </strong>
          </div>
          <p>
            매월 바뀌지 않는 전용 링크(<code>/p/</code>)입니다. 관리자가 연동 승인한 월만 신청 화면에
            표시되며, 직원 확인이 모두 완료된 전월은 다음달 3일부터 자동으로 숨겨집니다.
          </p>
        </div>
        <div className="wr-portal-bar-actions">
          <span className="wr-confirm-summary-pill">
            직원 확인 {confirmStats.confirmed}/{sheet.rows.length}명
            {confirmStats.reconfirm > 0 ? ` · 재확인 ${confirmStats.reconfirm}명` : ""}
          </span>
          {isPortalMonthAutoHidden && (
            <span className="wr-confirm-summary-pill">
              전월 자동 숨김됨
            </span>
          )}
          {(!firebaseReady || authUser) && (
            <button
              type="button"
              className={isPortalMonthApproved ? "wr-approve-btn" : "wr-primary-btn"}
              disabled={isViewerMode || togglingApproval}
              onClick={async () => {
                const nextApproved = !isPortalMonthApproved;
                setTogglingApproval(true);
                try {
                  await onTogglePortalMonthApproval(nextApproved);
                  setStatusMessage(
                    nextApproved
                      ? `${sheet.year}년 ${sheet.month}월을 휴가·당직 신청 링크 연동 월로 승인했습니다.`
                      : `${sheet.year}년 ${sheet.month}월의 휴가·당직 신청 링크 연동을 해제했습니다.`
                  );
                } catch {
                  setStatusMessage("연동 월 승인 처리 중 오류가 발생했습니다. 관리자 계정 권한을 확인해 주세요.");
                } finally {
                  setTogglingApproval(false);
                }
              }}
            >
              <CalendarCheck size={15} />{" "}
              {togglingApproval
                ? "처리 중..."
                : isPortalMonthApproved
                  ? `${sheet.month}월 연동 승인됨 (해제)`
                  : `${sheet.month}월 신청 링크 연동 승인`}
            </button>
          )}
          {firebaseReady &&
            (authUser ? (
              <>
                <button
                  type="button"
                  className="wr-save-btn"
                  disabled={publishingCloud}
                  onClick={async () => {
                    setPublishingCloud(true);
                    try {
                      await onPublishMonthToCloud();
                      setStatusMessage(
                        `${sheet.year}년 ${sheet.month}월 직원 근무 결과표를 공유 링크에 최신 반영했습니다.`
                      );
                    } catch {
                      setStatusMessage("클라우드 반영 중 오류가 발생했습니다. 관리자 계정 권한을 확인해 주세요.");
                    } finally {
                      setPublishingCloud(false);
                    }
                  }}
                >
                  <CloudUpload size={15} /> {publishingCloud ? "반영 중..." : "공유 링크에 결과표 게시"}
                </button>
                <button type="button" className="quiet" onClick={() => void onSignOutGoogle()}>
                  <LogOut size={14} /> {authUser.displayName} 로그아웃
                </button>
              </>
            ) : (
              <button
                type="button"
                className="wr-primary-btn"
                onClick={async () => {
                  try {
                    await onSignInGoogle();
                  } catch {
                    setStatusMessage("Google 로그인에 실패했습니다.");
                  }
                }}
              >
                <LogIn size={15} /> 관리자 Google 로그인
              </button>
            ))}
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="wr-portal-link-btn"
          >
            <ExternalLink size={15} /> 직원 전용 링크 열기
          </a>
          {!firebaseReady && (
            <button
              type="button"
              className="quiet"
              disabled={isViewerMode}
              onClick={handleImportTransferCode}
            >
              <ClipboardPaste size={15} /> 신청 코드 가져오기
            </button>
          )}
        </div>
      </section>

      {subTab === "pharmacist" ? (
        <>
          <section className="panel work-result-toolbar no-print">
            <div className="work-result-toolbar-head">
              <div>
                <div className="work-result-status-row">
                  <h2>
                    {sheet.year}년 {String(sheet.month).padStart(2, "0")}월 약사 근무 결과표
                  </h2>
                  <span
                    className={`wr-badge ${pharmacistFinalized ? "finalized" : "editing"}`}
                  >
                    {pharmacistFinalized ? "최종본 저장 완료" : "메인 프로그램 연동 준비 · 사전 승인 가능"}
                  </span>
                </div>
                <p className="work-result-subtitle">
                  약사 근무 결과표는 추후 메인 프로그램 연동 예정이며, 월별 신청 링크를 통한 당직·휴가
                  승인 및 최종본 확정 기능은 미리 사용하실 수 있습니다.
                </p>
              </div>
              <div className="work-result-actions">
                {!pharmacistFinalized ? (
                  <button
                    type="button"
                    className="wr-primary-btn"
                    disabled={isViewerMode}
                    onClick={() => onTogglePharmacistFinalized(true)}
                  >
                    <CheckCircle2 size={16} /> 수정 완료 (최종본 저장)
                  </button>
                ) : (
                  <button
                    type="button"
                    className="quiet"
                    disabled={isViewerMode}
                    onClick={() => onTogglePharmacistFinalized(false)}
                  >
                    <Edit3 size={15} /> 다시 수정하기
                  </button>
                )}
                <button type="button" onClick={() => onPrintWorkResult("result")}>
                  <Printer size={15} /> 약사 결과표 인쇄
                </button>
              </div>
            </div>

            {statusMessage && (
              <p className="wr-status-message" role="status">
                {statusMessage}
              </p>
            )}

            {mailDispatchInfo && (
              <div className="wr-mail-dispatch-bar">
                <div>
                  <strong>
                    <Mail size={14} />{" "}
                    {mailDispatchInfo.sentDirectly
                      ? `${UNIES_REPORT_EMAIL} 파일 첨부 자동 발송 완료 (${mailDispatchInfo.sentAtLabel ?? ""})`
                      : `${UNIES_REPORT_EMAIL} 자동 발송 설정 확인 필요`}
                  </strong>
                  <span>
                    첨부 파일: <code>{mailDispatchInfo.excelLabel}</code>
                    {mailDispatchInfo.leaveCount > 0 && mailDispatchInfo.leaveFilename
                      ? <> + <code>{mailDispatchInfo.leaveFilename}</code> (승인 휴가원 {mailDispatchInfo.leaveCount}건)</>
                      : " (승인된 휴가원 없음)"}
                  </span>
                </div>
                <div className="wr-mail-dispatch-actions">
                  {mailDispatchInfo.enableGmailApiUrl && (
                    <a
                      href={mailDispatchInfo.enableGmailApiUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="wr-approve-stamp-btn"
                    >
                      <ExternalLink size={14} /> Gmail API 1회 활성화하기
                    </a>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    onClick={() =>
                      void downloadStaffWorkResultExcel(
                        { ...sheet, managerApproved: true },
                        leaveRows,
                        schedule,
                        {
                          workResultOnly: true,
                          customFilename: mailDispatchInfo.excelLabel
                        }
                      )
                    }
                  >
                    <Download size={14} /> 결재본 엑셀 내려받기
                  </button>
                  {mailDispatchInfo.leaveCount > 0 && mailDispatchInfo.leaveFilename && (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() =>
                        void downloadLeaveFormsPdf(
                          approvedLeaveForms,
                          mailDispatchInfo.leaveFilename
                        )
                      }
                    >
                      <Download size={14} /> 휴가원 PDF 내려받기
                    </button>
                  )}
                  {!mailDispatchInfo.sentDirectly && (
                    <button
                      type="button"
                      className="wr-approve-btn"
                      disabled={approvingAndMailing}
                      onClick={() => void handleApproveAndSendWorkResult()}
                    >
                      <Mail size={14} /> 다시 자동 발송
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="panel wr-approval-panel no-print">
            <button
              type="button"
              className="wr-approval-accordion-toggle"
              aria-expanded={pharmacistApprovalOpen}
              onClick={() => setPharmacistApprovalOpen((open) => !open)}
            >
              <span className="wr-approval-title-group">
                {pharmacistApprovalOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span>
                  약사 변경·당직·휴가 승인 관리 (대기 {pharmacistPendingCount}건 / 전체{" "}
                  {pharmacistMonthRequests.length}건)
                </span>
              </span>
              <span className="wr-approval-toggle-hint">
                {pharmacistApprovalOpen ? "접기" : "펼치기"}
              </span>
            </button>
            {pharmacistApprovalOpen && (
              <>
                {pharmacistPendingRequests.length === 0 ? (
                  <p className="portal-empty">승인 대기 중인 약사 신청 건이 없습니다.</p>
                ) : (
                  <ul className="wr-approval-list">
                    {pharmacistPendingRequests.map((req) => (
                      <li key={req.id} className={`portal-req-item status-${req.status}`}>
                        <div className="portal-req-main">
                          <strong>{req.requesterName}</strong>
                          <span>
                            {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                            {req.swapTargetName ? ` (교대: ${req.swapTargetName})` : ""}
                          </span>
                          {req.reason && <small>{req.reason}</small>}
                        </div>
                        <div className="portal-req-meta">
                          <button
                            type="button"
                            className="wr-approve-btn"
                            disabled={isViewerMode}
                            onClick={() => {
                              onApproveRequest(req);
                              setStatusMessage(
                                `${req.requesterName}님의 ${req.dateKey} 신청을 승인하여 약사 근무 결과표에 반영했습니다.`
                              );
                            }}
                          >
                            <Check size={14} /> 승인 (즉시 반영)
                          </button>
                          <button
                            type="button"
                            className="quiet"
                            disabled={isViewerMode}
                            onClick={() => onRejectRequest(req.id)}
                          >
                            <X size={14} /> 반려
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {pharmacistProcessedRequests.length > 0 && (
                  <div className="wr-processed-accordion">
                    <button
                      type="button"
                      className="wr-processed-accordion-toggle"
                      aria-expanded={pharmacistProcessedOpen}
                      onClick={() => setPharmacistProcessedOpen((open) => !open)}
                    >
                      <span>
                        {pharmacistProcessedOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        승인·처리 완료 내역 ({pharmacistProcessedRequests.length}건)
                      </span>
                      <span className="wr-approval-toggle-hint">
                        {pharmacistProcessedOpen ? "접기" : "펼치기"}
                      </span>
                    </button>
                    {pharmacistProcessedOpen && (
                      <ul className="wr-approval-list">
                        {pharmacistProcessedRequests.map((req) => (
                          <li key={req.id} className={`portal-req-item status-${req.status}`}>
                            <div className="portal-req-main">
                              <strong>{req.requesterName}</strong>
                              <span>
                                {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                                {req.swapTargetName ? ` (교대: ${req.swapTargetName})` : ""}
                              </span>
                              {req.reason && <small>{req.reason}</small>}
                            </div>
                            <div className="portal-req-meta">
                              <span className={`portal-status-pill ${req.status}`}>
                                {req.status === "approved" ? "승인·반영 완료" : "반려됨"}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="panel print-page wr-leave-sheet">
            <div className="wr-sheet-header">
              <div className="wr-sheet-dept">부서명 : 약제팀</div>
              <h3 className="wr-sheet-title">
                {sheet.year}년 {sheet.month}월 약사 근무 변경·당직 승인 내역 (메인 프로그램 연동 예정)
              </h3>
              <div className="wr-sheet-hr">
                <div>상태 : {pharmacistFinalized ? "최종본 확정" : "작성 중"}</div>
              </div>
            </div>
            <div className="wr-table-scroll">
              <table className="wr-leave-table">
                <thead>
                  <tr>
                    <th>NO</th>
                    <th>날짜</th>
                    <th>약사명</th>
                    <th>구분</th>
                    <th>교대 대상</th>
                    <th>사유 / 메모</th>
                    <th>승인 상태</th>
                  </tr>
                </thead>
                <tbody>
                  {pharmacistMonthRequests.filter((r) => r.status === "approved").length === 0 ? (
                    <tr>
                      <td colSpan={7}>승인 반영된 약사 변경 내역이 아직 없습니다.</td>
                    </tr>
                  ) : (
                    pharmacistMonthRequests
                      .filter((r) => r.status === "approved")
                      .map((req, idx) => (
                        <tr key={req.id}>
                          <td>{idx + 1}</td>
                          <td>{req.dateKey}</td>
                          <td className="bold">{req.requesterName}</td>
                          <td>{PORTAL_REQUEST_TYPE_LABELS[req.requestType]}</td>
                          <td>{req.swapTargetName || "-"}</td>
                          <td>{req.reason || "-"}</td>
                          <td>승인 완료</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {milestoneModalOpen && milestoneRows.length > 0 && (
            <div
              className="wr-modal-backdrop no-print"
              role="dialog"
              aria-modal="true"
              aria-labelledby="wr-milestone-modal-title"
            >
              <div className="wr-modal-card">
                <div className="wr-modal-head">
                  <div className="wr-modal-title-wrap">
                    <BellRing size={18} />
                    <h3 id="wr-milestone-modal-title">
                      입사 2개월 · 11개월 도래 알림 (7일 전 안내)
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="quiet"
                    onClick={closeMilestoneTemporarily}
                  >
                    <X size={15} /> 닫기
                  </button>
                </div>

                <div className="wr-modal-body">
                  {month2Rows.length > 0 && (
                    <div className="wr-milestone-group month2">
                      <h4>입사 2개월 시점 ({month2Rows.length}명)</h4>
                      <ul>
                        {month2Rows.map((item) => (
                          <li key={`m2-${item.member.id}`}>
                            <strong>
                              {item.member.name} ({ROLE_LABELS[item.member.role]})
                            </strong>
                            <span>
                              입사일 {item.hireDate} ·{" "}
                              {item.milestoneAlert === "month2" ? "2개월" : "11개월"} 시점{" "}
                              {item.milestoneTargetDate} (
                              {item.milestoneDaysLeft === 0
                                ? "오늘 도래"
                                : `${item.milestoneDaysLeft}일 전`}
                              )
                              {!item.isNight && item.remainingDays !== null
                                ? ` · 잔여연차 ${formatLeaveNumber(item.remainingDays)}개`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {month11Rows.length > 0 && (
                    <div className="wr-milestone-group month11">
                      <h4>입사 11개월 시점 · 다음 달 만 1년 도래 예정 ({month11Rows.length}명)</h4>
                      <ul>
                        {month11Rows.map((item) => (
                          <li key={`m11-${item.member.id}`}>
                            <strong>
                              {item.member.name} ({ROLE_LABELS[item.member.role]})
                            </strong>
                            <span>
                              입사일 {item.hireDate} ·{" "}
                              {item.milestoneAlert === "month2" ? "2개월" : "11개월"} 시점{" "}
                              {item.milestoneTargetDate} (
                              {item.milestoneDaysLeft === 0
                                ? "오늘 도래"
                                : `${item.milestoneDaysLeft}일 전`}
                              )
                              {!item.isNight && item.remainingDays !== null
                                ? ` · 잔여연차 ${formatLeaveNumber(item.remainingDays)}개`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="wr-modal-footer">
                  <button
                    type="button"
                    className="wr-primary-btn"
                    onClick={confirmMilestonePermanently}
                  >
                    확인했습니다
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <section className="panel wr-approval-panel no-print">
            <button
              type="button"
              className="wr-approval-accordion-toggle"
              aria-expanded={staffApprovalOpen}
              onClick={() => setStaffApprovalOpen((open) => !open)}
            >
              <span className="wr-approval-title-group">
                {staffApprovalOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span>
                  직원 변경·휴가·당직·신입교육 승인 관리 (대기 {staffPendingCount}건 / 전체{" "}
                  {staffMonthRequests.length}건)
                </span>
              </span>
              <span className="wr-approval-toggle-hint">
                {staffApprovalOpen ? "접기" : "펼치기"}
              </span>
            </button>
            {staffApprovalOpen && (
              <>
                {staffPendingRequests.length === 0 ? (
                  <p className="portal-empty">
                    {firebaseReady && authUser
                      ? "승인 대기 중인 신청 건이 없습니다. (실시간 연동 중)"
                      : "승인 대기 중인 직원 신청 건이 없습니다."}
                  </p>
                ) : (
                  <ul className="wr-approval-list">
                    {staffPendingRequests.map((req) => (
                      <li key={req.id} className={`portal-req-item status-${req.status}`}>
                        <div className="portal-req-main">
                          <strong>
                            [{req.staffRole === "N" ? "N 나이트" : "D 데이"}] {req.requesterName}
                          </strong>
                          <span>
                            {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                            {req.swapTargetName ? ` (교대: ${req.swapTargetName})` : ""}
                          </span>
                          {req.reason && <small>{req.reason}</small>}
                        </div>
                        <div className="portal-req-meta">
                          <button
                            type="button"
                            className="wr-approve-btn"
                            disabled={isViewerMode}
                            onClick={() => {
                              onApproveRequest(req);
                              setStatusMessage(
                                `${req.requesterName}님의 ${req.dateKey} "${PORTAL_REQUEST_TYPE_LABELS[req.requestType]}" 신청을 승인하여 근무 결과표·연차 현황에 즉시 반영했습니다.`
                              );
                            }}
                          >
                            <Check size={14} /> 승인 (결과표 반영)
                          </button>
                          <button
                            type="button"
                            className="quiet"
                            disabled={isViewerMode}
                            onClick={() => onRejectRequest(req.id)}
                          >
                            <X size={14} /> 반려
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {staffProcessedRequests.length > 0 && (
                  <div className="wr-processed-accordion">
                    <button
                      type="button"
                      className="wr-processed-accordion-toggle"
                      aria-expanded={staffProcessedOpen}
                      onClick={() => setStaffProcessedOpen((open) => !open)}
                    >
                      <span>
                        {staffProcessedOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        승인·처리 완료 내역 ({staffProcessedRequests.length}건)
                      </span>
                      <span className="wr-approval-toggle-hint">
                        {staffProcessedOpen ? "접기" : "펼치기"}
                      </span>
                    </button>
                    {staffProcessedOpen && (
                      <ul className="wr-approval-list">
                        {staffProcessedRequests.map((req) => (
                          <li key={req.id} className={`portal-req-item status-${req.status}`}>
                            <div className="portal-req-main">
                              <strong>
                                [{req.staffRole === "N" ? "N 나이트" : "D 데이"}] {req.requesterName}
                              </strong>
                              <span>
                                {req.dateKey} · {PORTAL_REQUEST_TYPE_LABELS[req.requestType]}
                                {req.swapTargetName ? ` (교대: ${req.swapTargetName})` : ""}
                              </span>
                              {req.reason && <small>{req.reason}</small>}
                            </div>
                            <div className="portal-req-meta">
                              <span className={`portal-status-pill ${req.status}`}>
                                {req.status === "approved" ? "승인·반영 완료" : "반려됨"}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
          <div className="panel work-result-toolbar no-print">
            <div className="work-result-toolbar-head">
              <div>
                <div className="work-result-status-row">
                  <h2>
                    {sheet.year}년 {String(sheet.month).padStart(2, "0")}월 직원 근무 결과표 · 연차 현황
                  </h2>
                  <span className={`wr-badge ${isFinalized ? "finalized" : "editing"}`}>
                    {isManagerApproved
                      ? "결재 확인 완료 (도장 날인됨)"
                      : isFinalized
                        ? "수정 완료 (인쇄·저장 가능)"
                        : "엑셀 편집 중"}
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
                      ? `${sheet.year}년 폴더에 저장 (${connectedFolderName})`
                      : `${sheet.year}년 폴더에 저장`}
                </button>
                <button
                  type="button"
                  className="wr-approve-stamp-btn"
                  disabled={isViewerMode || approvingAndMailing}
                  onClick={() => void handleApproveAndSendWorkResult()}
                  title={`근무 결과표 하단 약제팀 란에 도장을 날인하고 휴가원 PDF와 함께 ${UNIES_REPORT_EMAIL}으로 자동 발송`}
                >
                  <Stamp size={15} />{" "}
                  {approvingAndMailing
                    ? "발송 중..."
                    : isManagerApproved
                      ? "결재 재전송 (seun@unies.com)"
                      : "근무 결과표 결재 확인"}
                </button>
                {mailDispatchInfo?.sentDirectly && (
                  <span
                    className="wr-mail-sent-pill"
                    title={`${mailDispatchInfo.excelLabel}${mailDispatchInfo.leaveFilename ? ` + ${mailDispatchInfo.leaveFilename}` : ""}`}
                  >
                    <CheckCircle2 size={14} /> 메일 발송 완료
                    {mailDispatchInfo.sentAtLabel ? ` (${mailDispatchInfo.sentAtLabel})` : ""}
                  </span>
                )}
                {mailDispatchInfo && !mailDispatchInfo.sentDirectly && mailDispatchInfo.enableGmailApiUrl && (
                  <a
                    href={mailDispatchInfo.enableGmailApiUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="wr-approve-btn"
                  >
                    <ExternalLink size={14} /> Gmail API 활성화
                  </a>
                )}
                {mailDispatchInfo && !mailDispatchInfo.sentDirectly && (
                  <button
                    type="button"
                    className="wr-approve-btn"
                    disabled={approvingAndMailing}
                    onClick={() => void handleApproveAndSendWorkResult()}
                  >
                    <Mail size={14} /> 다시 발송
                  </button>
                )}
                {isManagerApproved && !isViewerMode && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={handleClearManagerApproval}
                  >
                    도장 해제
                  </button>
                )}
                <button
                  type="button"
                  className="quiet wr-output-accordion-btn"
                  aria-expanded={outputAccordionOpen}
                  onClick={() => setOutputAccordionOpen((open) => !open)}
                >
                  {outputAccordionOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  인쇄 · 엑셀 설정
                </button>
              </div>
            </div>

            {outputAccordionOpen && (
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
                  <span className="output-group-label">엑셀 / 저장 설정</span>
                  {folderApiSupported && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={savingFolder}
                      onClick={() => handleSaveToFolder(true)}
                    >
                      {connectedFolderName ? "저장 폴더 변경" : "근무표 폴더 연결"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    disabled={downloadingExcel}
                    onClick={handleDownloadExcel}
                  >
                    <Download size={15} /> {downloadingExcel ? "생성 중..." : "엑셀 다운로드 후 인쇄"}
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() =>
                      void downloadStaffWorkResultExcel(
                        { ...sheet, managerApproved: true },
                        leaveRows,
                        schedule,
                        {
                          workResultOnly: true,
                          customFilename: workResultApprovalExcelFilename(sheet.year, sheet.month)
                        }
                      )
                    }
                  >
                    <Download size={15} /> 결재본 엑셀 내려받기
                  </button>
                  {approvedLeaveForms.length > 0 && (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() =>
                        void downloadLeaveFormsPdf(
                          approvedLeaveForms,
                          buildCombinedLeaveFormsPdfFileName(sheet.year, sheet.month)
                        )
                      }
                    >
                      <Download size={15} /> 휴가원 PDF 내려받기
                    </button>
                  )}
                </div>
                <div className="wr-folder-hint">
                  <strong>자동 저장 경로:</strong>{" "}
                  <code>{expectedWorkResultSavePath(sheet.year, sheet.month)}</code>{" "}
                  <span>
                    (최초 1회 상위 <code>{WORK_RESULT_ROOT_FOLDER_PATH}</code> 폴더를 연결하면 연도 변경 시{" "}
                    <code>2026년 · 2027년 · 2028년</code> 하위 폴더가 자동 생성되어 저장됩니다.)
                  </span>
                </div>
              </div>
            )}

            {statusMessage && (
              <p className="wr-status-message" role="status">
                {statusMessage}
              </p>
            )}

            <div className="wr-code-legend">
              <span>
                <strong>구분:</strong> <code>N</code> 나이트 · <code>D</code> 데이
              </span>
              <span>
                <strong>근태 코드:</strong>
              </span>
              <span>
                <code>o</code> 근무
              </span>
              <span>
                <code>HD</code> 당직
              </span>
              <span>
                <code>off</code> 휴무(근무 안하는 날)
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
                    <th rowSpan={2} className="col-confirm">직원 확인</th>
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

                        {(() => {
                          const conf =
                            confirmations[confirmationDocId(currentMonthKey, row.member.id)];
                          const st = resolveRowConfirmationStatus(row, conf);
                          return (
                            <td className="col-confirm">
                              {st.state === "confirmed" ? (
                                <span
                                  className="wr-confirm-badge confirmed"
                                  title={`${conf?.confirmedByEmail ?? ""} · ${st.confirmedAtLabel}`}
                                >
                                  확인 완료
                                  {st.confirmedAtLabel ? ` (${st.confirmedAtLabel})` : ""}
                                </span>
                              ) : st.state === "needs_reconfirm" ? (
                                <span className="wr-confirm-badge reconfirm">재확인 필요</span>
                              ) : (
                                <span className="wr-confirm-badge pending">미확인</span>
                              )}
                            </td>
                          );
                        })()}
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
                      <div className="wr-memo-label no-print">특이사항 / 비고 (인쇄 미포함)</div>
                      {isReadOnly ? (
                        <div className="wr-memo-static no-print">{sheet.note || "-"}</div>
                      ) : (
                        <textarea
                          className="wr-memo-input no-print"
                          rows={3}
                          value={sheet.note}
                          placeholder="예: 공가(예비군), 대체공휴일 근무, 나이트 트레이닝 등 특이사항"
                          onChange={(e) => handleNoteChange(e.currentTarget.value)}
                        />
                      )}
                    </td>
                    <th rowSpan={4} className="wr-sign-head">결<br />재</th>
                    <th colSpan={2} className="wr-sign-title">유니에스</th>
                    <th colSpan={4} className="wr-sign-title">약제팀</th>
                  </tr>
                  <tr>
                    <th colSpan={2}>휴가자(OFF)수</th>
                    {sheet.dailyHeadcounts.map((item) => (
                      <td key={`o-${item.day}`}>{item.off}</td>
                    ))}
                    <td colSpan={2} rowSpan={3} className="wr-sign-box"></td>
                    <td colSpan={4} rowSpan={3} className="wr-sign-box wr-sign-box-pharmacy">
                      {isManagerApproved && (
                        <img
                          src={managerStampUrl}
                          alt="약제팀 부서장 승인 도장"
                          className="wr-sign-stamp"
                        />
                      )}
                    </td>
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
                {milestoneRows.length > 0 && (
                  <button
                    type="button"
                    className="wr-milestone-trigger no-print"
                    onClick={openMilestoneManually}
                  >
                    <BellRing size={14} /> 입사 2·11개월 알림 ({milestoneRows.length}명)
                  </button>
                )}
              </div>
            </div>

            <p className="wr-leave-rule-banner">
              <strong>연차 산정 기준:</strong> 입사일 빠른 순 정렬 · 1년 미만 월 1개 발생(총 11개) ·
              만 1년 경과 시 15개 발생(총 26개 · 이후 퇴사 시까지 추가 발생 없음) ·{" "}
              <strong>N(나이트) 직원은 연차 미표기</strong> · 현재일 기준{" "}
              <span className="wr-milestone-pill month2">입사 2개월</span>{" "}
              <span className="wr-milestone-pill month11">입사 11개월</span> 도래{" "}
              <strong>7일 전~당일</strong> 직원은 유색 표시 및 팝업으로 안내됩니다.
            </p>

            <div className="wr-table-scroll">
              <table className="wr-leave-table">
                <thead>
                  <tr>
                    <th className="col-no">NO</th>
                    <th className="col-role">근무 구분</th>
                    <th className="col-name">이 름</th>
                    <th className="col-hire">입사일 (근무 시작일)</th>
                    <th>근속기간</th>
                    <th>연차 발생 기준</th>
                    <th>발생 연차</th>
                    <th>이월/조정</th>
                    <th>전월 누적 사용</th>
                    <th>당월 사용</th>
                    <th>잔여 연차</th>
                    <th className="no-print">Google 이메일 (확인 매핑)</th>
                    <th>비고</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRows.map((item) => {
                    const profile = leaveProfiles[item.member.id];
                    const rowClasses = [
                      item.isNight ? "wr-leave-row-night" : "",
                      item.milestoneAlert === "month2" ? "wr-leave-row-month2" : "",
                      item.milestoneAlert === "month11" ? "wr-leave-row-month11" : ""
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <tr key={item.member.id} className={rowClasses}>
                        <td className="col-no">{item.no}</td>
                        <td className="col-role">{ROLE_LABELS[item.member.role]}</td>
                        <td className="col-name">
                          <div>{item.member.name}</div>
                          {item.milestoneAlert && (
                            <span
                              className={`wr-milestone-pill ${item.milestoneAlert}`}
                              title={item.milestoneLabel}
                            >
                              {item.milestoneAlert === "month2" ? "2개월" : "11개월"}{" "}
                              {item.milestoneDaysLeft === 0
                                ? "D-Day"
                                : `D-${item.milestoneDaysLeft}`}
                            </span>
                          )}
                        </td>
                        <td className="col-hire">
                          {isReadOnly ? (
                            <span>{item.hireDate || "-"}</span>
                          ) : (
                            <input
                              type="date"
                              className={`wr-date-input ${!item.hireDate ? "wr-date-missing" : ""}`}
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
                        <td className="col-stage">{item.isNight ? "" : item.stageLabel}</td>
                        <td className="bold">
                          {item.isNight ? "" : formatLeaveNumber(item.accruedDays)}
                        </td>
                        <td>
                          {item.isNight ? (
                            ""
                          ) : isReadOnly ? (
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
                        <td>{item.isNight ? "" : formatLeaveNumber(item.priorUsedDays)}</td>
                        <td
                          className={
                            !item.isNight && (item.currentMonthUsedDays ?? 0) > 0
                              ? "wr-used-highlight"
                              : ""
                          }
                        >
                          {item.isNight ? "" : formatLeaveNumber(item.currentMonthUsedDays)}
                        </td>
                        <td
                          className={
                            item.isNight
                              ? ""
                              : `wr-remaining-cell ${(item.remainingDays ?? 0) < 0 ? "negative" : ""}`
                          }
                        >
                          {item.isNight ? "" : formatLeaveNumber(item.remainingDays)}
                        </td>
                        <td className="col-email no-print">
                          {isReadOnly ? (
                            <span>{findEmailByMemberId(emailMappings, item.member.id) || "-"}</span>
                          ) : (
                            <input
                              type="email"
                              className="wr-text-input"
                              defaultValue={findEmailByMemberId(emailMappings, item.member.id)}
                              key={`${item.member.id}-${findEmailByMemberId(emailMappings, item.member.id)}`}
                              placeholder="example@gmail.com"
                              aria-label={`${item.member.name} Google 이메일`}
                              onBlur={(e) => {
                                const nextEmail = normalizeEmail(e.currentTarget.value);
                                const prevEmail = findEmailByMemberId(emailMappings, item.member.id);
                                if (nextEmail !== prevEmail) {
                                  void onUpdateEmailMapping(
                                    item.member.id,
                                    item.member.name,
                                    item.member.role,
                                    nextEmail
                                  );
                                }
                              }}
                            />
                          )}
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

          {milestoneModalOpen && milestoneRows.length > 0 && (
            <div
              className="wr-modal-backdrop no-print"
              role="dialog"
              aria-modal="true"
              aria-labelledby="wr-milestone-modal-title"
            >
              <div className="wr-modal-card">
                <div className="wr-modal-head">
                  <div className="wr-modal-title-wrap">
                    <BellRing size={18} />
                    <h3 id="wr-milestone-modal-title">
                      입사 2개월 · 11개월 도래 알림 (7일 전 안내)
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="quiet"
                    onClick={closeMilestoneTemporarily}
                  >
                    <X size={15} /> 닫기
                  </button>
                </div>

                <div className="wr-modal-body">
                  {month2Rows.length > 0 && (
                    <div className="wr-milestone-group month2">
                      <h4>입사 2개월 시점 ({month2Rows.length}명)</h4>
                      <ul>
                        {month2Rows.map((item) => (
                          <li key={`m2-${item.member.id}`}>
                            <strong>
                              {item.member.name} ({ROLE_LABELS[item.member.role]})
                            </strong>
                            <span>
                              입사일 {item.hireDate} ·{" "}
                              {item.milestoneAlert === "month2" ? "2개월" : "11개월"} 시점{" "}
                              {item.milestoneTargetDate} (
                              {item.milestoneDaysLeft === 0
                                ? "오늘 도래"
                                : `${item.milestoneDaysLeft}일 전`}
                              )
                              {!item.isNight && item.remainingDays !== null
                                ? ` · 잔여연차 ${formatLeaveNumber(item.remainingDays)}개`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {month11Rows.length > 0 && (
                    <div className="wr-milestone-group month11">
                      <h4>입사 11개월 시점 · 다음 달 만 1년 도래 예정 ({month11Rows.length}명)</h4>
                      <ul>
                        {month11Rows.map((item) => (
                          <li key={`m11-${item.member.id}`}>
                            <strong>
                              {item.member.name} ({ROLE_LABELS[item.member.role]})
                            </strong>
                            <span>
                              입사일 {item.hireDate} ·{" "}
                              {item.milestoneAlert === "month2" ? "2개월" : "11개월"} 시점{" "}
                              {item.milestoneTargetDate} (
                              {item.milestoneDaysLeft === 0
                                ? "오늘 도래"
                                : `${item.milestoneDaysLeft}일 전`}
                              )
                              {!item.isNight && item.remainingDays !== null
                                ? ` · 잔여연차 ${formatLeaveNumber(item.remainingDays)}개`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="wr-modal-footer">
                  <button
                    type="button"
                    className="wr-primary-btn"
                    onClick={confirmMilestonePermanently}
                  >
                    확인했습니다
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="no-print">
            <LeaveFormPanel
              year={sheet.year}
              month={sheet.month}
              forms={monthLeaveForms}
              isAdmin={true}
              firebaseReady={firebaseReady}
              isLoggedIn={Boolean(authUser)}
              hasMapping={true}
              requestsById={requestsById}
              onApproveLeaveRequest={
                isViewerMode ? undefined : (rawReq) => onApproveRequest(rawReq)
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
