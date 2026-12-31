import { MonthSchedule } from "./domain/schedule";
import { ROLE_LABELS, StaffAnnualLeaveRow, StaffWorkResultSheet } from "./domain/workResult";
import { getManagerStampBase64 } from "./stampAsset";

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

export function workResultExcelFilename(year: number, month: number): string {
  return `위탁직원_근태현황_월보_${year}년_${String(month).padStart(2, "0")}월.xlsx`;
}

export function workResultApprovalExcelFilename(year: number, month: number): string {
  return `약제팀 위탁직원 근무 결과표 ${year}.${String(month).padStart(2, "0")}.xlsx`;
}

export async function buildStaffWorkResultWorkbook(
  sheet: StaffWorkResultSheet,
  leaveRows: StaffAnnualLeaveRow[],
  schedule: MonthSchedule,
  options?: { workResultOnly?: boolean }
) {
  const workResultOnly = Boolean(options?.workResultOnly);
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const thinEdge = { style: "thin" as const, color: { argb: "FF000000" } };
  const borderAll = { top: thinEdge, bottom: thinEdge, left: thinEdge, right: thinEdge };

  // =========================================================
  // Sheet 1: 원본 양식과 동일한 위탁직원 근태현황 월보 ({YYYY}{MM})
  // A: NO, B: 사번(N/D), C: 이 름, D..AH: 1..31일
  // AI..AR: 월간근무현황(근, off, 연, 병, 공, 육, 반, HD, N, 계)
  // AS: 비고(=BG), AT: 나이트 근무시간(=AQ*11), AU..BA: 여백
  // BB..BH: 나이트 정산표(이름, 근무시간, 전월이월, 연장, 합계, 산정 근무일수, 부족 시간)
  // =========================================================
  const sheetName = `${sheet.year}${String(sheet.month).padStart(2, "0")}`;
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      verticalCentered: false,
      showGridLines: false,
      margins: { left: 0.25, right: 0.25, top: 0.95, bottom: 0.45, header: 0, footer: 0 }
    }
  });

  // Columns 1..60 (A..BH)
  const colWidths: Array<{ width: number }> = [];
  colWidths.push({ width: 4.5 }); // A: NO
  colWidths.push({ width: 4.5 }); // B: 사번 (N/D)
  colWidths.push({ width: 10 }); // C: 이 름
  for (let i = 0; i < 31; i += 1) colWidths.push({ width: 3.6 }); // D..AH (4..34)
  for (let i = 0; i < 10; i += 1) colWidths.push({ width: 4.0 }); // AI..AR (35..44)
  colWidths.push({ width: 6.0 }); // AS (45): 비고
  if (!workResultOnly) {
    colWidths.push({ width: 5.5 }); // AT (46): 11*N
    for (let i = 0; i < 7; i += 1) colWidths.push({ width: 2.5 }); // AU..BA (47..53)
    colWidths.push({ width: 8.5 }); // BB (54): 이름
    colWidths.push({ width: 8.5 }); // BC (55): 근무시간
    colWidths.push({ width: 8.5 }); // BD (56): 전월이월
    colWidths.push({ width: 6.5 }); // BE (57): 연장
    colWidths.push({ width: 7.5 }); // BF (58): 합계
    colWidths.push({ width: 10.5 }); // BG (59): 산정 근무일수
    colWidths.push({ width: 8.5 }); // BH (60): 부족 시간
  }
  ws.columns = colWidths;

  // Row 1: 상단 여백
  ws.getRow(1).height = 20;

  // Row 2: 제목 + 인사팀담당 (원본 M2 / AI2 위치)
  ws.mergeCells("D2:AH2");
  const titleCell = ws.getCell("D2");
  titleCell.value = `${sheet.year}년 (${sheet.month})월중 위탁직원 근태현황 월보`;
  titleCell.font = { name: "맑은 고딕", size: 16, bold: true };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };

  ws.mergeCells("AI2:AS2");
  const hrStaff = ws.getCell("AI2");
  hrStaff.value = "인사팀담당 : ";
  hrStaff.font = { name: "맑은 고딕", size: 10 };
  hrStaff.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(2).height = 32;

  // Row 3: 부서명 + 인사팀장 (원본 A3 / AI3 위치)
  ws.mergeCells("A3:H3");
  const deptCell = ws.getCell("A3");
  deptCell.value = "부서명 : 약제팀";
  deptCell.font = { name: "맑은 고딕", size: 10.5, bold: true };
  deptCell.alignment = { horizontal: "left", vertical: "middle" };

  ws.mergeCells("AI3:AS3");
  const hrLead = ws.getCell("AI3");
  hrLead.value = "인사팀장 : ";
  hrLead.font = { name: "맑은 고딕", size: 10 };
  hrLead.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(3).height = 26;

  // Row 4 & Row 5: 테이블 헤더 (원본 A4:AS5 + BB5:BH5)
  ws.mergeCells("A4:A5");
  ws.mergeCells("B4:B5");
  ws.mergeCells("C4:C5");
  ws.mergeCells("AI4:AR4");
  ws.mergeCells("AS4:AS5");

  ws.getCell("A4").value = "NO";
  ws.getCell("B4").value = "사번";
  ws.getCell("C4").value = "이 름";
  ws.getCell("AI4").value = "월 간 근 무 현 황";
  ws.getCell("AS4").value = "비고";

  for (let d = 1; d <= 31; d += 1) {
    const col = 3 + d;
    const dayObj = schedule.days[d - 1];
    ws.getCell(4, col).value = d <= sheet.daysCount ? d : "";
    ws.getCell(5, col).value = dayObj ? WEEKDAY_KO[dayObj.weekday] : "";
  }

  const summaryLabels = ["근", "off", "연", "병", "공", "육", "반", "HD", "N", "계"];
  summaryLabels.forEach((label, idx) => {
    ws.getCell(5, 35 + idx).value = label;
  });

  if (!workResultOnly) {
    // 우측 나이트 정산 헤더 (BC5:BH5)
    ws.getCell("BC5").value = "근무시간";
    ws.getCell("BD5").value = "전월이월";
    ws.getCell("BE5").value = "연장";
    ws.getCell("BF5").value = "합계";
    ws.getCell("BG5").value = "산정 근무일수";
    ws.getCell("BH5").value = "부족 시간 ";
  }

  ws.getRow(4).height = 20;
  ws.getRow(5).height = 20;

  for (let r = 4; r <= 5; r += 1) {
    for (let c = 1; c <= 45; c += 1) {
      const cell = ws.getCell(r, c);
      cell.font = { name: "맑은 고딕", size: 9.5, bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle", shrinkToFit: c >= 4 };
      cell.border = borderAll;
    }
  }
  if (!workResultOnly) {
    for (let c = 55; c <= 60; c += 1) {
      const cell = ws.getCell(5, c);
      cell.font = { name: "맑은 고딕", size: 9, bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderAll;
    }
  }

  // Row 6..: 직원 데이터 행 (A4 한 페이지 가독성에 맞춰 행 높이 자동 조절)
  const dataStartRow = 6;
  const dataRowHeight = Math.max(
    18.5,
    Math.min(23, Math.floor(330 / Math.max(sheet.rows.length, 1)))
  );
  sheet.rows.forEach((row, idx) => {
    const r = dataStartRow + idx;
    const isNight = row.member.role === "N";
    const excelRow = ws.getRow(r);
    excelRow.height = dataRowHeight;

    ws.getCell(r, 1).value = row.no;
    ws.getCell(r, 2).value = row.member.role;
    ws.getCell(r, 3).value = row.member.name;

    for (let d = 1; d <= 31; d += 1) {
      const col = 3 + d;
      const dayObj = schedule.days[d - 1];
      const code = row.days[d - 1] ?? "";
      const cell = ws.getCell(r, col);
      cell.value = code || null;
      if (dayObj && (dayObj.weekday === 0 || dayObj.weekday === 6 || dayObj.holiday)) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFBFBFBF" }
        };
      }
    }

    if (isNight && row.nightSettlement) {
      // N 행: AQ(N 개수), AR(말일), AS(산정 근무일수)
      ws.getCell(`AQ${r}`).value = {
        formula: `IF(COUNTIF(D${r}:AH${r},"N*")=0,"·",COUNTIF(D${r}:AH${r},"N*"))`,
        result: row.summary.night || "·"
      };
      ws.getCell(`AR${r}`).value = sheet.daysCount;
      if (workResultOnly) {
        ws.getCell(`AS${r}`).value = row.nightSettlement.calculatedWorkDays;
      } else {
        ws.getCell(`AS${r}`).value = {
          formula: `BG${r}`,
          result: row.nightSettlement.calculatedWorkDays
        };
        ws.getCell(`AT${r}`).value = {
          formula: `IF(ISNUMBER(AQ${r}),AQ${r}*11,0)`,
          result: row.nightSettlement.workHours
        };

        // 우측 정산표 BB..BH
        ws.getCell(`BB${r}`).value = row.member.name;
        ws.getCell(`BC${r}`).value = {
          formula: `AT${r}`,
          result: row.nightSettlement.workHours
        };
        ws.getCell(`BD${r}`).value = row.nightSettlement.prevCarryover;
        ws.getCell(`BE${r}`).value = row.nightSettlement.overtimeHours || null;
        ws.getCell(`BF${r}`).value = {
          formula: `BC${r}+BD${r}+BE${r}`,
          result: row.nightSettlement.totalHours
        };
        ws.getCell(`BG${r}`).value = {
          formula: `IF(BF${r}>0,ROUNDUP(BF${r}/8,0),0)`,
          result: row.nightSettlement.calculatedWorkDays
        };
        ws.getCell(`BH${r}`).value = {
          formula: `-(BG${r}*8-BF${r})`,
          result: row.nightSettlement.shortageHours
        };

        for (let c = 54; c <= 60; c += 1) {
          const cell = ws.getCell(r, c);
          cell.font = { name: "맑은 고딕", size: 9, bold: c === 59 };
          cell.alignment = { horizontal: "center", vertical: "middle" };
          cell.border = borderAll;
        }
      }
    } else {
      // D 행: AI(근), AJ..AQ(off, 연, 병, 공, 육, 반, HD, N), AR(말일)
      const countCols: Array<{ col: string; val: number }> = [
        { col: "AJ", val: row.summary.off },
        { col: "AK", val: row.summary.annual },
        { col: "AL", val: row.summary.sick },
        { col: "AM", val: row.summary.official },
        { col: "AN", val: row.summary.parental },
        { col: "AO", val: row.summary.half },
        { col: "AP", val: row.summary.hd },
        { col: "AQ", val: row.summary.night }
      ];
      countCols.forEach(({ col, val }) => {
        ws.getCell(`${col}${r}`).value = {
          formula: `IF(COUNTIF($D${r}:$AH${r},${col}$5&"*")=0,"·",COUNTIF($D${r}:$AH${r},${col}$5&"*"))`,
          result: val === 0 ? "·" : val
        };
      });
      ws.getCell(`AR${r}`).value = sheet.daysCount;
      ws.getCell(`AI${r}`).value = {
        formula: `IF(SUM(AR${r})=SUM(AJ${r}:AQ${r}),"·",SUM(AR${r})-SUM(AJ${r}:AQ${r}))`,
        result: row.summary.work === 0 ? "·" : row.summary.work
      };
    }

    for (let c = 1; c <= 45; c += 1) {
      const cell = ws.getCell(r, c);
      cell.font = {
        name: "맑은 고딕",
        size: 9.5,
        bold: c <= 3 || c === 44 || (isNight && c === 45)
      };
      cell.alignment = { horizontal: "center", vertical: "middle", shrinkToFit: c >= 4 };
      cell.border = borderAll;
    }
  });

  // Footer (원본 A20:AS23 구조 동일 — 하단 반차/연차 등 승인 메모는 인쇄 제외)
  const footerStart = dataStartRow + sheet.rows.length;
  ws.mergeCells(`A${footerStart}:A${footerStart + 3}`);
  ws.mergeCells(`B${footerStart}:C${footerStart}`);
  ws.mergeCells(`B${footerStart + 1}:C${footerStart + 1}`);
  ws.mergeCells(`B${footerStart + 2}:C${footerStart + 2}`);
  ws.mergeCells(`B${footerStart + 3}:C${footerStart + 3}`);
  ws.mergeCells(`D${footerStart}:AH${footerStart + 2}`);
  ws.mergeCells(`AI${footerStart}:AJ${footerStart + 3}`);
  ws.mergeCells(`AK${footerStart}:AP${footerStart}`);
  ws.mergeCells(`AK${footerStart + 1}:AP${footerStart + 3}`);
  ws.mergeCells(`AQ${footerStart}:AS${footerStart}`);
  ws.mergeCells(`AQ${footerStart + 1}:AS${footerStart + 3}`);

  ws.getCell(`A${footerStart}`).value = "일근무현황";
  ws.getCell(`B${footerStart}`).value = "근무자수";
  ws.getCell(`B${footerStart + 1}`).value = "휴가자(OFF)수";
  ws.getCell(`B${footerStart + 2}`).value = "결 원 수";
  ws.getCell(`B${footerStart + 3}`).value = "계";
  ws.getCell(`D${footerStart}`).value = "";
  ws.getCell(`AI${footerStart}`).value = "결 재";
  ws.getCell(`AK${footerStart}`).value = "유니에스";
  ws.getCell(`AQ${footerStart}`).value = "약제팀";

  for (let r = footerStart; r <= footerStart + 3; r += 1) {
    ws.getRow(r).height = 21;
    for (let c = 1; c <= 45; c += 1) {
      const cell = ws.getCell(r, c);
      cell.font = { name: "맑은 고딕", size: 9.5, bold: c <= 3 || c >= 35 };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true
      };
      cell.border = borderAll;
    }
  }

  // 결재 확인 완료 시 하단 '약제팀' 결재란(AQ{footerStart+1}:AS{footerStart+3})에 투명 도장 삽입
  if (sheet.managerApproved) {
    const stampBase64 = await getManagerStampBase64();
    if (!stampBase64) throw new Error("부서장 도장을 불러오지 못해 결재본 생성을 중단했습니다.");
    const imageId = workbook.addImage({
      base64: stampBase64,
      extension: "png"
    });
    ws.addImage(imageId, {
      tl: { col: 42.65, row: footerStart + 0.12 },
      ext: { width: 52, height: 61 }
    });
  }

  // 인쇄 영역은 원본 양식과 동일하게 A1:AS{마지막행}
  ws.pageSetup.printArea = `A1:AS${footerStart + 3}`;

  // 결재·메일 전송용(근무 결과표만 인쇄 내용 전용)일 경우 연차 현황 시트 생략
  if (workResultOnly) {
    return workbook;
  }

  // =========================================================
  // Sheet 2: 직원 연차 현황
  // =========================================================
  const wsLeave = workbook.addWorksheet("직원 연차 현황", {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: { left: 0.3, right: 0.3, top: 0.7, bottom: 0.4, header: 0, footer: 0 }
    }
  });

  wsLeave.columns = [
    { width: 6 },
    { width: 12 },
    { width: 11 },
    { width: 14 },
    { width: 12 },
    { width: 28 },
    { width: 11 },
    { width: 11 },
    { width: 13 },
    { width: 13 },
    { width: 11 },
    { width: 22 }
  ];

  wsLeave.mergeCells("A1:L1");
  const leaveTitle = wsLeave.getCell("A1");
  leaveTitle.value = `${sheet.year}년 ${sheet.month}월 약제팀 직원 연차 현황`;
  leaveTitle.font = { name: "맑은 고딕", size: 15, bold: true };
  leaveTitle.alignment = { horizontal: "center", vertical: "middle" };
  wsLeave.getRow(1).height = 26;

  wsLeave.mergeCells("A2:L2");
  const leaveSub = wsLeave.getCell("A2");
  leaveSub.value =
    "산정 기준: 1년 미만 월 1개 발생(총 11개) · 만 1년 경과 시 15개 발생(총 26개 · 이후 퇴사 시까지 추가 발생 없음) · N(나이트) 직원은 연차 미표기";
  leaveSub.font = { name: "맑은 고딕", size: 9, color: { argb: "FF556068" } };
  leaveSub.alignment = { horizontal: "left", vertical: "middle" };
  wsLeave.getRow(2).height = 18;

  const leaveHeaderRow = wsLeave.addRow([
    "NO",
    "근무 구분",
    "이 름",
    "입사일자",
    "근속기간",
    "연차 발생 기준",
    "발생 연차",
    "이월/조정",
    "전월 누적 사용",
    "당월 사용",
    "잔여 연차",
    "비고"
  ]);
  leaveHeaderRow.height = 22;
  leaveHeaderRow.eachCell((cell) => {
    cell.font = { name: "맑은 고딕", size: 9.5, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F4" } };
    cell.border = borderAll;
  });

  leaveRows.forEach((item) => {
    const r = wsLeave.addRow([
      item.no,
      ROLE_LABELS[item.member.role],
      item.member.name,
      item.hireDate || "-",
      item.tenureLabel,
      item.isNight ? "" : item.stageLabel,
      item.isNight ? "" : item.accruedDays,
      item.isNight ? "" : item.adjustment,
      item.isNight ? "" : item.priorUsedDays,
      item.isNight ? "" : item.currentMonthUsedDays,
      item.isNight ? "" : item.remainingDays,
      item.note
    ]);
    r.height = 20;
    r.eachCell((cell, colNumber) => {
      cell.font = {
        name: "맑은 고딕",
        size: 9.5,
        bold: colNumber === 3 || (!item.isNight && colNumber === 11)
      };
      cell.alignment = {
        horizontal: colNumber === 6 || colNumber === 12 ? "left" : "center",
        vertical: "middle"
      };
      if (!item.isNight && colNumber === 11 && item.remainingDays !== null) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: item.remainingDays < 0 ? "FFFFE4E0" : "FFF3F8FC" }
        };
      }
      cell.border = borderAll;
    });
  });

  wsLeave.pageSetup.printArea = `A1:L${wsLeave.rowCount}`;
  return workbook;
}

export async function downloadStaffWorkResultExcel(
  sheet: StaffWorkResultSheet,
  leaveRows: StaffAnnualLeaveRow[],
  schedule: MonthSchedule,
  options?: { workResultOnly?: boolean; customFilename?: string }
): Promise<string> {
  const workResultOnly = Boolean(options?.workResultOnly);
  const workbook = await buildStaffWorkResultWorkbook(sheet, leaveRows, schedule, {
    workResultOnly
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const filename =
    options?.customFilename ??
    (workResultOnly
      ? workResultApprovalExcelFilename(sheet.year, sheet.month)
      : workResultExcelFilename(sheet.year, sheet.month));
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
    id?: string;
  }) => Promise<PermissionHandle>;
};

export const WORK_RESULT_ROOT_FOLDER_PATH = "H:\\조제실 총괄\\업무분장및근무표\\근무표";

const FOLDER_DB_NAME = "pharmacy-work-result-folder-db";
const FOLDER_STORE_NAME = "handles";
const FOLDER_HANDLE_KEY = "root-folder";

let cachedDirectoryHandle: PermissionHandle | null = null;

function openFolderDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FOLDER_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(FOLDER_STORE_NAME)) {
        req.result.createObjectStore(FOLDER_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadSavedDirectoryHandle(): Promise<PermissionHandle | null> {
  if (cachedDirectoryHandle) return cachedDirectoryHandle;
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openFolderDb();
    const handle = await new Promise<PermissionHandle | null>((resolve, reject) => {
      const tx = db.transaction(FOLDER_STORE_NAME, "readonly");
      const req = tx.objectStore(FOLDER_STORE_NAME).get(FOLDER_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as PermissionHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    cachedDirectoryHandle = handle;
    return handle;
  } catch {
    return null;
  }
}

async function persistDirectoryHandle(handle: PermissionHandle): Promise<void> {
  cachedDirectoryHandle = handle;
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openFolderDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FOLDER_STORE_NAME, "readwrite");
      tx.objectStore(FOLDER_STORE_NAME).put(handle, FOLDER_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function getConnectedWorkResultFolderName(): Promise<string> {
  const handle = await loadSavedDirectoryHandle();
  return handle?.name ?? "";
}

export function isFolderSaveSupported(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

export function expectedWorkResultSavePath(year: number, month: number): string {
  return `${WORK_RESULT_ROOT_FOLDER_PATH}\\${year}년\\${workResultExcelFilename(year, month)}`;
}

async function ensureWritePermission(handle: PermissionHandle): Promise<boolean> {
  if (typeof handle.queryPermission === "function") {
    const status = await handle.queryPermission({ mode: "readwrite" });
    if (status === "granted") return true;
  }
  if (typeof handle.requestPermission === "function") {
    const status = await handle.requestPermission({ mode: "readwrite" });
    return status === "granted";
  }
  return true;
}

export async function saveStaffWorkResultToFolder(
  sheet: StaffWorkResultSheet,
  leaveRows: StaffAnnualLeaveRow[],
  schedule: MonthSchedule,
  forcePickNewFolder = false
): Promise<{
  savedToFolder: boolean;
  folderName?: string;
  yearFolderName: string;
  filename: string;
}> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  const filename = workResultExcelFilename(sheet.year, sheet.month);
  const yearFolderName = `${sheet.year}년`;

  if (typeof picker !== "function") {
    await downloadStaffWorkResultExcel(sheet, leaveRows, schedule);
    return { savedToFolder: false, yearFolderName, filename };
  }

  let rootHandle = forcePickNewFolder ? null : await loadSavedDirectoryHandle();

  // 이전에 특정 연도 폴더(예: 2026년)만 선택했는데 다른 연도(예: 2027년)를 저장하려는 경우 상위 '근무표' 폴더 재선택 유도
  if (
    rootHandle &&
    /^\d{4}년$/.test(rootHandle.name) &&
    rootHandle.name !== yearFolderName
  ) {
    rootHandle = null;
  }

  if (rootHandle) {
    const allowed = await ensureWritePermission(rootHandle);
    if (!allowed) rootHandle = null;
  }

  if (!rootHandle) {
    rootHandle = await picker({ mode: "readwrite", id: "pharmacy-work-result-folder" });
    await persistDirectoryHandle(rootHandle);
  }

  // 선택한 폴더가 이미 '{YYYY}년'이면 그 폴더에 바로 저장, 상위 '근무표' 폴더이면 '{YYYY}년' 하위 폴더 자동 생성/진입
  const targetDir =
    rootHandle.name === yearFolderName
      ? rootHandle
      : await rootHandle.getDirectoryHandle(yearFolderName, { create: true });

  const workbook = await buildStaffWorkResultWorkbook(sheet, leaveRows, schedule);
  const buffer = await workbook.xlsx.writeBuffer();
  const fileHandle = await targetDir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Uint8Array(buffer));
  await writable.close();

  return {
    savedToFolder: true,
    folderName:
      rootHandle.name === yearFolderName
        ? rootHandle.name
        : `${rootHandle.name}\\${yearFolderName}`,
    yearFolderName,
    filename
  };
}
