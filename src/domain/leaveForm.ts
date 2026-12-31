import {
  requestOrder,
  PortalRequestStatus,
  PortalRequestType,
  ScheduleChangeRequest
} from "./schedulePortal";
import {
  DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES,
  StaffAnnualLeaveRow,
  StaffWorkRole,
  staffMemberId
} from "./workResult";

export type LeaveFormRequestType = "annual" | "half" | "sick" | "official";

export const LEAVE_FORM_TYPE_SHORT_LABELS: Record<LeaveFormRequestType, string> = {
  annual: "연차",
  half: "반차",
  sick: "병가",
  official: "공가"
};

export type StaffLeaveFormMetadata = {
  department?: string;
  employeeNumber?: string;
  emergencyContact?: string;
};

export type LeaveApplicationForm = {
  id: string;
  requestId: string;
  monthKey: string;
  requesterName: string;
  staffRole: StaffWorkRole;
  memberId: string;
  department: string;
  employeeNumber: string;
  hireDate: string;
  totalLeave: number | null;
  usedLeave: number | null;
  remainingLeave: number | null;
  startDateKey: string;
  endDateKey: string;
  daysCount: number;
  requestType: LeaveFormRequestType;
  requestTypeLabel: string;
  reason: string;
  emergencyContact: string;
  submittedDateKey: string;
  status: PortalRequestStatus;
  isCancelled: boolean;
  isApproved: boolean;
  autoApproved: boolean;
  approvedByName: string;
  decidedAt?: string;
  createdAt: string;
  createdByEmail?: string;
  createdByUid?: string;
  fileName: string;
};

const CONTACT_TAG_REGEX = /\s*\[연락처:\s*([^\]]+)\]\s*$/;

export function isLeaveFormRequestType(
  type: PortalRequestType
): type is LeaveFormRequestType {
  return (
    type === "annual" ||
    type === "half" ||
    type === "sick" ||
    type === "official"
  );
}

export function encodeLeaveReasonWithContact(
  reason: string,
  emergencyContact?: string
): string {
  const cleanReason = reason.replace(CONTACT_TAG_REGEX, "").trim();
  const cleanContact = (emergencyContact ?? "").trim();
  if (!cleanContact) return cleanReason.slice(0, 300);
  const tag = `[연락처: ${cleanContact.slice(0, 40)}]`;
  return [cleanReason.slice(0, 299 - tag.length), tag].filter(Boolean).join(" ");
}

export function parseLeaveReasonAndContact(rawReason: string): {
  reason: string;
  emergencyContact: string;
} {
  const text = (rawReason ?? "").trim();
  const match = text.match(CONTACT_TAG_REGEX);
  if (!match) {
    return { reason: text, emergencyContact: "" };
  }
  const emergencyContact = match[1].trim();
  const reason = text.replace(CONTACT_TAG_REGEX, "").trim();
  return { reason, emergencyContact };
}

export function formatKoreanDateParts(dateKey: string): {
  yearShort: string;
  yearFull: string;
  month: string;
  day: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((dateKey ?? "").trim());
  if (!match) {
    return { yearShort: "", yearFull: "", month: "", day: "" };
  }
  return {
    yearFull: match[1],
    yearShort: match[1].slice(2),
    month: String(Number(match[2])),
    day: String(Number(match[3]))
  };
}

function isoToLocalDateKey(iso: string | undefined, fallbackDateKey: string): string {
  if (!iso) return fallbackDateKey;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
    return match ? match[1] : fallbackDateKey;
  }
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatLeaveDaysCount(days: number): string {
  if (Number.isInteger(days)) return String(days);
  return String(Number(days.toFixed(1)));
}

export function formatLeaveNumber(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "";
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(1)));
}

export function buildLeaveFormFileName(options: {
  startDateKey: string;
  requesterName: string;
  requestTypeLabel: string;
}): string {
  const safeName = options.requesterName.replace(/[\\/:*?"<>|]/g, "").trim() || "직원";
  const safeType = options.requestTypeLabel.replace(/[\\/:*?"<>|]/g, "").trim() || "휴가";
  const safeDate = options.startDateKey.replace(/[\\/:*?"<>|]/g, "").trim() || "날짜미상";
  return `휴가원_${safeDate}_${safeName}_${safeType}.html`;
}

export function buildLeaveApplicationForms(options: {
  requests: ScheduleChangeRequest[];
  leaveRows: StaffAnnualLeaveRow[];
  monthKey?: string;
  metadataByMemberId?: Record<string, StaffLeaveFormMetadata>;
}): LeaveApplicationForm[] {
  const { requests, leaveRows, monthKey, metadataByMemberId = {} } = options;

  const leaveKey = (r: ScheduleChangeRequest) =>
    `${staffMemberId(r.staffRole ?? "D", r.requesterName.trim())}::${r.dateKey}`;
  const latest = new Map<string, ScheduleChangeRequest>();
  for (const req of requests) {
    if (req.group !== "staff" || req.status !== "approved" ||
        !(isLeaveFormRequestType(req.requestType) || req.requestType === "leave_cancel")) continue;
    const key = leaveKey(req);
    const prev = latest.get(key);
    if (!prev || requestOrder(prev, req) < 0) latest.set(key, req);
  }

  const leaveRowById = new Map<string, StaffAnnualLeaveRow>();
  const leaveRowByName = new Map<string, StaffAnnualLeaveRow>();
  for (const row of leaveRows) {
    leaveRowById.set(row.member.id, row);
    leaveRowByName.set(row.member.name.trim(), row);
  }

  // 1차 수집: 해당 월 직원 휴가 요청 목록
  type DraftItem = {
    req: ScheduleChangeRequest;
    requesterName: string;
    staffRole: StaffWorkRole;
    memberId: string;
    leaveRow?: StaffAnnualLeaveRow;
    meta: StaffLeaveFormMetadata;
    defaultProfile?: (typeof DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES)[string];
    isCancelled: boolean;
    isApproved: boolean;
    requestType: LeaveFormRequestType;
    requestTypeLabel: string;
    daysCount: number;
    annualDeduction: number;
  };

  const drafts: DraftItem[] = [];
  for (const req of requests) {
    if (req.group !== "staff") continue;
    if (!isLeaveFormRequestType(req.requestType)) continue;
    if (monthKey && req.monthKey !== monthKey) continue;

    const requesterName = req.requesterName.trim();
    const staffRole: StaffWorkRole = req.staffRole ?? "D";
    const memberId = staffMemberId(staffRole, requesterName);
    const leaveRow = leaveRowById.get(memberId) ?? leaveRowByName.get(requesterName);
    const meta = metadataByMemberId[memberId] ?? {};
    const defaultProfile = DEFAULT_STAFF_ANNUAL_LEAVE_PROFILES[memberId];

    const active = latest.get(leaveKey(req));
    const isCancelled = Boolean(active && requestOrder(req, active) < 0 && req.status !== "rejected");
    const isApproved = req.status === "approved" && !isCancelled;

    const requestTypeLabel = LEAVE_FORM_TYPE_SHORT_LABELS[req.requestType];
    const daysCount = req.requestType === "half" ? 0.5 : 1;
    const annualDeduction =
      req.requestType === "annual" ? 1 : req.requestType === "half" ? 0.5 : 0;

    drafts.push({
      req,
      requesterName,
      staffRole,
      memberId,
      leaveRow,
      meta,
      defaultProfile,
      isCancelled,
      isApproved,
      requestType: req.requestType,
      requestTypeLabel,
      daysCount,
      annualDeduction
    });
  }

  // 직원별·날짜순으로 보유 휴가(총휴가) → 이번 신청 개수(사용휴가: 연차 1 / 반차 0.5) → 잔여휴가 계산
  const roundHalf = (n: number) => Number(n.toFixed(1));
  const balanceByReqId = new Map<
    string,
    { totalLeave: number | null; usedLeave: number | null; remainingLeave: number | null }
  >();

  const draftsByMember = new Map<string, DraftItem[]>();
  for (const item of drafts) {
    const bucket = draftsByMember.get(item.memberId) ?? [];
    bucket.push(item);
    draftsByMember.set(item.memberId, bucket);
  }

  for (const memberDrafts of draftsByMember.values()) {
    const sampleLeaveRow = memberDrafts[0]?.leaveRow;
    const isNight = sampleLeaveRow
      ? sampleLeaveRow.isNight
      : memberDrafts[0]?.staffRole === "N";
    const endOfMonthRemaining =
      !isNight && sampleLeaveRow && sampleLeaveRow.remainingDays !== null
        ? sampleLeaveRow.remainingDays
        : null;

    // 날짜 오름차순(동일 날짜면 작성 시각 오름차순)으로 순차 차감
    const chrono = [...memberDrafts].sort((a, b) => {
      const d = a.req.dateKey.localeCompare(b.req.dateKey);
      if (d !== 0) return d;
      return a.req.createdAt.localeCompare(b.req.createdAt);
    });

    const totalApprovedDeduction = chrono
      .filter((item) => item.isApproved)
      .reduce((sum, item) => sum + item.annualDeduction, 0);

    let runningBalance =
      endOfMonthRemaining !== null
        ? roundHalf(endOfMonthRemaining + totalApprovedDeduction)
        : null;

    for (const item of chrono) {
      if (isNight || runningBalance === null) {
        balanceByReqId.set(item.req.id, {
          totalLeave: null,
          usedLeave: item.daysCount,
          remainingLeave: null
        });
        continue;
      }

      if (item.isApproved) {
        const before = runningBalance;
        const after = roundHalf(before - item.annualDeduction);
        runningBalance = after;
        balanceByReqId.set(item.req.id, {
          totalLeave: before,
          usedLeave: item.daysCount,
          remainingLeave: after
        });
      } else {
        // 승인 대기/취소/반려 건은 현재 월말 잔여 기준으로 이번 신청 개수만 미리 표시
        const before = endOfMonthRemaining ?? runningBalance;
        const after = item.isCancelled || item.req.status === "rejected"
          ? before
          : roundHalf(before - item.annualDeduction);
        balanceByReqId.set(item.req.id, {
          totalLeave: before,
          usedLeave: item.daysCount,
          remainingLeave: after
        });
      }
    }
  }

  const forms: LeaveApplicationForm[] = drafts.map((item) => {
    const { req } = item;
    const { reason: parsedReason, emergencyContact: parsedContact } =
      parseLeaveReasonAndContact(req.reason);
    const displayReason = parsedReason
      ? parsedReason
      : `${item.requestTypeLabel} 사용`;
    const balances = balanceByReqId.get(req.id) ?? {
      totalLeave: null,
      usedLeave: item.daysCount,
      remainingLeave: null
    };
    const submittedDateKey = isoToLocalDateKey(req.createdAt, req.dateKey);

    return {
      id: `leave-form-${req.id}`,
      requestId: req.id,
      monthKey: req.monthKey,
      requesterName: item.requesterName,
      staffRole: item.staffRole,
      memberId: item.memberId,
      department: item.meta.department?.trim() || "약제팀",
      employeeNumber: item.meta.employeeNumber?.trim() || "",
      hireDate: item.leaveRow?.hireDate || item.defaultProfile?.hireDate || "",
      totalLeave: balances.totalLeave,
      usedLeave: balances.usedLeave,
      remainingLeave: balances.remainingLeave,
      startDateKey: req.dateKey,
      endDateKey: req.dateKey,
      daysCount: item.daysCount,
      requestType: item.requestType,
      requestTypeLabel: item.requestTypeLabel,
      reason: displayReason,
      emergencyContact: req.emergencyContact || parsedContact || item.meta.emergencyContact?.trim() || "",
      submittedDateKey,
      status: req.status,
      isCancelled: item.isCancelled,
      isApproved: item.isApproved,
      autoApproved: Boolean(req.autoApproved),
      approvedByName: req.approvedByName?.trim() || (item.isApproved ? "부서장" : ""),
      decidedAt: req.decidedAt,
      createdAt: req.createdAt,
      createdByEmail: req.createdByEmail,
      createdByUid: req.createdByUid,
      fileName: buildLeaveFormFileName({
        startDateKey: req.dateKey,
        requesterName: item.requesterName,
        requestTypeLabel: item.requestTypeLabel
      })
    };
  });

  // 직원 이름 가나다순으로 모아서 보고, 같은 직원 내에서는 휴가 날짜순으로 정렬
  forms.sort((a, b) => {
    const nameDiff = a.requesterName.localeCompare(b.requesterName, "ko");
    if (nameDiff !== 0) return nameDiff;
    const dateDiff = a.startDateKey.localeCompare(b.startDateKey);
    if (dateDiff !== 0) return dateDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });

  return forms;
}

/**
 * 휴가원 열람 권한 필터링:
 * - 관리자(isAdmin) 또는 오프라인 모드(!firebaseReady): 모든 직원의 휴가원 전체 열람 가능
 * - 일반 직원: 로그인 + 본인 이름/계정과 일치하는 본인 휴가원만 열람 가능
 */
export function filterVisibleLeaveForms(options: {
  forms: LeaveApplicationForm[];
  isAdmin: boolean;
  firebaseReady: boolean;
  authUserEmail?: string | null;
  authUserUid?: string | null;
  mappedMemberId?: string | null;
  mappedMemberName?: string | null;
}): LeaveApplicationForm[] {
  const {
    forms,
    isAdmin,
    firebaseReady,
    authUserEmail,
    authUserUid,
    mappedMemberId,
    mappedMemberName
  } = options;

  if (isAdmin || !firebaseReady) {
    return forms;
  }

  const normalizedEmail = authUserEmail?.trim().toLowerCase() ?? "";
  const uid = authUserUid?.trim() ?? "";
  const myId = mappedMemberId?.trim() ?? "";
  const myName = mappedMemberName?.trim() ?? "";

  if (!normalizedEmail && !uid && !myId && !myName) {
    return [];
  }

  return forms.filter((form) => {
    if (myId && form.memberId === myId) return true;
    if (myName && form.requesterName.trim() === myName) return true;
    if (uid && form.createdByUid === uid) return true;
    if (normalizedEmail && form.createdByEmail?.trim().toLowerCase() === normalizedEmail) {
      return true;
    }
    return false;
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildCombinedLeaveFormsFileName(year: number, month: number): string {
  return `약제팀 위탁직원 휴가원 ${year}.${String(month).padStart(2, "0")}.html`;
}

/**
 * 해당 월 승인된 휴가원 전체를 1페이지당 1건(A4 세로)으로 합친 메일 첨부용 HTML 문서 생성
 */
export function buildCombinedLeaveFormsHtml(
  forms: LeaveApplicationForm[],
  title: string,
  stampDataUrl?: string
): string {
  const sheetsMarkup = forms
    .map((form) => {
      const single = buildStandaloneLeaveFormHtml(form, stampDataUrl);
      const bodyMatch = /<body>([\s\S]*?)<\/body>/i.exec(single);
      return bodyMatch ? bodyMatch[1].trim() : "";
    })
    .filter(Boolean)
    .join('\n<div class="page-break"></div>\n');

  const base =
    forms.length > 0
      ? buildStandaloneLeaveFormHtml(forms[0], stampDataUrl)
      : "";
  const styleMatch = /<style>([\s\S]*?)<\/style>/i.exec(base);
  const styleCss = styleMatch ? styleMatch[1] : "";

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
${styleCss}
    .sheet { margin-bottom: 24px; }
    .page-break { page-break-after: always; break-after: page; height: 0; }
    @media print {
      .sheet { margin-bottom: 0; }
    }
  </style>
</head>
<body>
${sheetsMarkup}
</body>
</html>`;
}

/**
 * 휴가원 폴더에 저장되는 독립 실행형(인쇄/보관용) HTML 문서 생성
 * - (주) 유니에스 휴가신청서 양식을 그대로 구현
 * - 승인 완료 시 부서장 승인 란에 배경 투명 도장 이미지 자동 날인
 */
export function buildStandaloneLeaveFormHtml(
  form: LeaveApplicationForm,
  stampDataUrl?: string
): string {
  const start = formatKoreanDateParts(form.startDateKey);
  const end = formatKoreanDateParts(form.endDateKey);
  const submitted = formatKoreanDateParts(form.submittedDateKey);
  const hire = form.hireDate ? formatKoreanDateParts(form.hireDate) : null;
  const hireText = hire?.yearFull
    ? `${hire.yearFull}년 ${hire.month}월 ${hire.day}일`
    : escapeHtml(form.hireDate);

  const stampMarkup =
    form.isApproved && stampDataUrl
      ? `<img src="${stampDataUrl}" alt="부서장 승인 도장" class="stamp-img" />`
      : form.isApproved
        ? `<span class="stamp-fallback">승인</span>`
        : "";

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(form.fileName.replace(/\.html$/i, ""))}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: #f5f5f5;
      font-family: "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", sans-serif;
      color: #111;
    }
    .sheet {
      width: 190mm;
      min-height: 262mm;
      margin: 0 auto;
      background: #fff;
      border: 1.5px solid #222;
      display: flex;
      flex-direction: column;
    }
    .top-header {
      display: grid;
      grid-template-columns: 1fr 240px;
      border-bottom: 1.2px solid #222;
      min-height: 112px;
    }
    .title-area {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .title-text {
      font-size: 32px;
      font-weight: 800;
      letter-spacing: 0.35em;
      padding: 0 0 6px 0.35em;
      border-bottom: 2.5px solid #222;
    }
    .approval-table {
      width: 100%;
      height: 100%;
      border-collapse: collapse;
      border-left: 1.2px solid #222;
    }
    .approval-table th,
    .approval-table td {
      border: 1px solid #222;
      border-top: none;
      border-right: none;
      text-align: center;
      vertical-align: middle;
    }
    .approval-table tr:last-child td { border-bottom: none; }
    .approval-side {
      width: 32px;
      font-weight: 700;
      font-size: 14px;
      line-height: 2.4;
      border-left: none !important;
    }
    .approval-head {
      height: 36px;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.3;
    }
    .approval-box {
      height: 76px;
      width: 104px;
      position: relative;
    }
    .stamp-img {
      width: 58px;
      height: 68px;
      object-fit: contain;
      display: inline-block;
      vertical-align: middle;
    }
    .stamp-fallback {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border: 2px solid #c62828;
      border-radius: 50%;
      color: #c62828;
      font-weight: 800;
      font-size: 13px;
    }
    .info-section {
      padding: 28px 28px 22px;
      font-size: 15px;
      line-height: 2.25;
    }
    .info-row {
      display: flex;
      align-items: baseline;
      gap: 16px;
    }
    .info-pair {
      display: inline-flex;
      align-items: baseline;
      gap: 8px;
      min-width: 240px;
    }
    .info-label {
      display: inline-block;
      min-width: 72px;
      font-weight: 600;
    }
    .leave-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 32px;
      margin-top: 2px;
    }
    .leave-summary span { font-weight: 600; }
    .leave-num {
      display: inline-block;
      min-width: 34px;
      text-align: center;
      font-weight: 700;
    }
    .statement {
      padding: 26px 32px 34px;
      font-size: 15.5px;
      line-height: 1.9;
      text-indent: 3em;
    }
    .detail-table {
      width: 100%;
      border-collapse: collapse;
      border-top: 1.2px solid #222;
      border-bottom: 1.2px solid #222;
    }
    .detail-table th,
    .detail-table td {
      border-bottom: 1px solid #222;
      padding: 15px 18px;
      font-size: 15px;
    }
    .detail-table tr:last-child th,
    .detail-table tr:last-child td { border-bottom: none; }
    .detail-table th {
      width: 120px;
      border-right: 1px solid #222;
      font-weight: 700;
      text-align: center;
      letter-spacing: 0.25em;
      padding-left: calc(18px + 0.25em);
    }
    .detail-table th.tight {
      letter-spacing: 0.05em;
      padding-left: 18px;
    }
    .footer-section {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 46px 48px 54px;
    }
    .submit-block {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 28px;
      font-size: 16px;
    }
    .submit-date {
      padding-right: 24px;
      letter-spacing: 0.12em;
    }
    .submit-person {
      display: flex;
      align-items: center;
      gap: 20px;
      padding-right: 24px;
    }
    .submit-name {
      min-width: 110px;
      text-align: center;
      font-weight: 700;
      font-size: 17px;
    }
    .company-footer {
      text-align: center;
      font-size: 26px;
      font-weight: 800;
      letter-spacing: 0.14em;
      margin-top: 48px;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { width: 100%; min-height: 262mm; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top-header">
      <div class="title-area">
        <div class="title-text">휴가신청서</div>
      </div>
      <table class="approval-table">
        <tr>
          <th rowspan="2" class="approval-side">결<br />재</th>
          <th class="approval-head">승인<br />(부서장)</th>
          <th class="approval-head">확인</th>
        </tr>
        <tr>
          <td class="approval-box">${stampMarkup}</td>
          <td class="approval-box"></td>
        </tr>
      </table>
    </div>

    <div class="info-section">
      <div class="info-row">
        <div class="info-pair">
          <span class="info-label">소 속 :</span>
          <span>${escapeHtml(form.department)}</span>
        </div>
      </div>
      <div class="info-row">
        <div class="info-pair">
          <span class="info-label">성 명 :</span>
          <strong>${escapeHtml(form.requesterName)}</strong>
        </div>
        <div class="info-pair">
          <span class="info-label">사원번호 :</span>
          <span>${escapeHtml(form.employeeNumber)}</span>
        </div>
      </div>
      <div class="info-row">
        <div class="info-pair">
          <span class="info-label">입사일 :</span>
          <span>${hireText}</span>
        </div>
      </div>
      <div class="leave-summary">
        <div><span>총휴가 :</span> <span class="leave-num">${formatLeaveNumber(form.totalLeave)}</span> 개</div>
        <div><span>사용휴가 :</span> <span class="leave-num">${formatLeaveNumber(form.usedLeave)}</span> 개</div>
        <div><span>잔여휴가 :</span> <span class="leave-num">${formatLeaveNumber(form.remainingLeave)}</span> 개</div>
      </div>
    </div>

    <div class="statement">
      아래와 같은 사유로 휴가를 신청하오니 검토후 허락하여 주시기 바랍니다.
    </div>

    <table class="detail-table">
      <tr>
        <th>기간</th>
        <td>
          20<strong>${start.yearShort}</strong> 년 <strong>${start.month}</strong> 월 <strong>${start.day}</strong> 일
          &nbsp;~&nbsp;
          20<strong>${end.yearShort}</strong> 년 <strong>${end.month}</strong> 월 <strong>${end.day}</strong> 일 까지
          (&nbsp;<strong>${formatLeaveDaysCount(form.daysCount)}</strong> 일간&nbsp;)
        </td>
      </tr>
      <tr>
        <th>사유</th>
        <td>[${escapeHtml(form.requestTypeLabel)}] ${escapeHtml(form.reason)}</td>
      </tr>
      <tr>
        <th class="tight">긴급연락처</th>
        <td>${escapeHtml(form.emergencyContact)}</td>
      </tr>
    </table>

    <div class="footer-section">
      <div class="submit-block">
        <div class="submit-date">
          20<strong>${submitted.yearShort}</strong> 년 &nbsp;<strong>${submitted.month}</strong> 월 &nbsp;<strong>${submitted.day}</strong> 일
        </div>
        <div class="submit-person">
          <span>제 출 인 :</span>
          <span class="submit-name">${escapeHtml(form.requesterName)}</span>
          <span>(인)</span>
        </div>
      </div>
      <div class="company-footer">(주) 유니에스 대표이사 &nbsp;귀하</div>
    </div>
  </div>
</body>
</html>`;
}
