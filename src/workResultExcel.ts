import { MonthSchedule } from "./domain/schedule";
import { StaffAnnualLeaveRow, StaffWorkResultSheet } from "./domain/workResult";

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

export function workResultExcelFilename(year: number, month: number): string {
  return `위탁직원_근무결과표_연차현황_${year}년_${String(month).padStart(2, "0")}월.xlsx`;
}

export async function buildStaffWorkResultWorkbook(
  sheet: StaffWorkResultSheet,
  leaveRows: StaffAnnualLeaveRow[],
  schedule: MonthSchedule
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const thinEdge = { style: "thin" as const, color: { argb: "FF66717A" } };
  const borderAll = { top: thinEdge, bottom: thinEdge, left: thinEdge, right: thinEdge };

  // =========================================================
  // Sheet 1: 직원 근무 결과표 (위탁직원 근태현황 월보)
  // =========================================================
  const ws = workbook.addWorksheet("직원 근무 결과표", {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: { left: 0.2, right: 0.2, top: 0.25, bottom: 0.25, header: 0, footer: 0 }
    }
  });

  const totalDayCols = 31;
  // Columns:
  // 1: NO, 2: 구분, 3: 이름
  // 4..34: day 1..31 (31 cols)
  // 35..44: 근, off, 연, 병, 공, 육, 반, HD, N, 계 (10 cols)
  // 45..50: 나이트 정산 (근무시간, 전월이월, 연장, 합계, 산정근무일수, 부족시간) (6 cols)
  ws.columns = [
    { width: 4.5 },
    { width: 4.5 },
    { width: 9.5 },
    ...Array.from({ length: totalDayCols }, () => ({ width: 3.6 })),
    ...Array.from({ length: 10 }, () => ({ width: 4.2 })),
    { width: 7.5 },
    { width: 7.5 },
    { width: 6.5 },
    { width: 7 },
    { width: 8.5 },
    { width: 7.5 }
  ];

  // Row 1: Title + 인사팀담당
  ws.mergeCells(1, 1, 1, 38);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${sheet.year}년 (${sheet.month})월중 위탁직원 근태현황 월보`;
  titleCell.font = { name: "맑은 고딕", size: 15, bold: true };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };

  ws.mergeCells(1, 39, 1, 50);
  const hrStaffCell = ws.getCell(1, 39);
  hrStaffCell.value = "인사팀담당 :";
  hrStaffCell.font = { name: "맑은 고딕", size: 10, bold: true };
  hrStaffCell.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(1).height = 24;

  // Row 2: 부서명 + 인사팀장
  ws.mergeCells(2, 1, 2, 38);
  const deptCell = ws.getCell(2, 1);
  deptCell.value = "부서명 : 약제팀";
  deptCell.font = { name: "맑은 고딕", size: 10, bold: true };
  deptCell.alignment = { horizontal: "left", vertical: "middle" };

  ws.mergeCells(2, 39, 2, 50);
  const hrLeadCell = ws.getCell(2, 39);
  hrLeadCell.value = "인사팀장 :";
  hrLeadCell.font = { name: "맑은 고딕", size: 10, bold: true };
  hrLeadCell.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(2).height = 19;

  // Row 3 & Row 4: Table headers
  ws.mergeCells(3, 1, 4, 1);
  ws.mergeCells(3, 2, 4, 2);
  ws.mergeCells(3, 3, 4, 3);
  ws.getCell(3, 1).value = "NO";
  ws.getCell(3, 2).value = "구분";
  ws.getCell(3, 3).value = "이 름";

  for (let d = 1; d <= totalDayCols; d += 1) {
    const col = 3 + d;
    const dayObj = schedule.days[d - 1];
    ws.getCell(3, col).value = d <= sheet.daysCount ? d : "";
    ws.getCell(4, col).value = dayObj ? WEEKDAY_KO[dayObj.weekday] : "";
  }

  ws.mergeCells(3, 35, 3, 44);
  ws.getCell(3, 35).value = "월 간 근 무 현 황";
  const summaryHeaders = ["근", "off", "연", "병", "공", "육", "반", "HD", "N", "계"];
  summaryHeaders.forEach((label, idx) => {
    ws.getCell(4, 35 + idx).value = label;
  });

  ws.mergeCells(3, 45, 3, 50);
  ws.getCell(3, 45).value = "나이트 정산 (11h / 8h 올림)";
  const nightHeaders = ["근무시간", "전월이월", "연장", "합계", "산정근무일수", "부족시간"];
  nightHeaders.forEach((label, idx) => {
    ws.getCell(4, 45 + idx).value = label;
  });

  ws.getRow(3).height = 18;
  ws.getRow(4).height = 18;

  for (let r = 3; r <= 4; r += 1) {
    for (let c = 1; c <= 50; c += 1) {
      const cell = ws.getCell(r, c);
      let bg = "EEF2F4";
      if (c >= 4 && c <= 34) {
        const dayObj = schedule.days[c - 4];
        if (dayObj?.holiday || dayObj?.weekday === 0) bg = "FFE9E2";
        else if (dayObj?.weekday === 6) bg = "E8F1F8";
      } else if (c >= 45) {
        bg = "FDF3EB";
      }
      cell.font = { name: "맑은 고딕", size: 8.5, bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${bg}` } };
      cell.border = borderAll;
    }
  }

  // Staff rows
  sheet.rows.forEach((row) => {
    const dayValues = Array.from({ length: totalDayCols }, (_, idx) => row.days[idx] ?? "");
    const sumValues =
      row.member.role === "N"
        ? ["", "", "", "", "", "", "", "", row.summary.night || "", row.summary.total]
        : [
            row.summary.work || "·",
            row.summary.off || "·",
            row.summary.annual || "·",
            row.summary.sick || "·",
            row.summary.official || "·",
            row.summary.parental || "·",
            row.summary.half || "·",
            row.summary.hd || "·",
            row.summary.night || "·",
            row.summary.total
          ];
    const nightValues = row.nightSettlement
      ? [
          row.nightSettlement.workHours,
          row.nightSettlement.prevCarryover,
          row.nightSettlement.overtimeHours || "",
          row.nightSettlement.totalHours,
          row.nightSettlement.calculatedWorkDays,
          row.nightSettlement.shortageHours
        ]
      : ["", "", "", "", "", ""];

    const excelRow = ws.addRow([
      row.no,
      row.member.role,
      row.member.name,
      ...dayValues,
      ...sumValues,
      ...nightValues
    ]);
    excelRow.height = 17.5;

    for (let c = 1; c <= 50; c += 1) {
      const cell = excelRow.getCell(c);
      let bg = "FFFFFF";
      if (c >= 4 && c <= 34) {
        const dayObj = schedule.days[c - 4];
        const code = dayValues[c - 4];
        if (code === "연" || code === "반") bg = "FFF0E8";
        else if (code === "HD") bg = "E6F2FA";
        else if (code === "N") bg = "EEF0FA";
        else if (dayObj?.holiday || dayObj?.weekday === 0) bg = "FFF6F3";
        else if (dayObj?.weekday === 6) bg = "F4F8FB";
      } else if (c >= 45 && row.member.role === "N") {
        bg = "FFFDF9";
      }
      cell.font = {
        name: "맑은 고딕",
        size: 8.5,
        bold: c <= 3 || c === 44 || c === 49
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${bg}` } };
      cell.border = borderAll;
    }
  });

  // Footer: 일근무현황 (4 rows)
  const footerStart = ws.rowCount + 1;
  const footerLabels = [
    { label: "근무자수", get: (d: number) => sheet.dailyHeadcounts[d]?.working ?? "" },
    { label: "휴가자(OFF)수", get: (d: number) => sheet.dailyHeadcounts[d]?.off ?? "" },
    { label: "결 원 수", get: (d: number) => sheet.dailyHeadcounts[d]?.vacant ?? "" },
    { label: "계", get: (d: number) => sheet.dailyHeadcounts[d]?.total ?? "" }
  ];

  footerLabels.forEach((item, idx) => {
    const r = ws.addRow([
      idx === 0 ? "일근무\n현황" : "",
      item.label,
      "",
      ...Array.from({ length: totalDayCols }, (_, d) => (d < sheet.daysCount ? item.get(d) : ""))
    ]);
    r.height = 17;
    ws.mergeCells(footerStart + idx, 2, footerStart + idx, 3);
    for (let c = 1; c <= 34; c += 1) {
      const cell = r.getCell(c);
      cell.font = { name: "맑은 고딕", size: 8, bold: c <= 3 };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: c === 1 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7F8F8" } };
      cell.border = borderAll;
    }
  });
  ws.mergeCells(footerStart, 1, footerStart + 3, 1);

  // Memo + Approval box on the right of footer (cols 35..50)
  ws.mergeCells(footerStart, 35, footerStart + 3, 44);
  const memoCell = ws.getCell(footerStart, 35);
  memoCell.value = sheet.note ? `특이사항:\n${sheet.note}` : "특이사항:";
  memoCell.font = { name: "맑은 고딕", size: 8 };
  memoCell.alignment = { horizontal: "left", vertical: "top", wrapText: true };
  memoCell.border = borderAll;

  ws.mergeCells(footerStart, 45, footerStart + 3, 45);
  const signLabel = ws.getCell(footerStart, 45);
  signLabel.value = "결\n재";
  signLabel.font = { name: "맑은 고딕", size: 8.5, bold: true };
  signLabel.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  signLabel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F4" } };
  signLabel.border = borderAll;

  ws.mergeCells(footerStart, 46, footerStart, 47);
  ws.getCell(footerStart, 46).value = "유니에스";
  ws.mergeCells(footerStart, 48, footerStart, 50);
  ws.getCell(footerStart, 48).value = "약제팀";

  ws.mergeCells(footerStart + 1, 46, footerStart + 3, 47);
  ws.mergeCells(footerStart + 1, 48, footerStart + 3, 50);

  for (let r = footerStart; r <= footerStart + 3; r += 1) {
    for (let c = 46; c <= 50; c += 1) {
      const cell = ws.getCell(r, c);
      cell.font = { name: "맑은 고딕", size: 8.5, bold: r === footerStart };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (r === footerStart) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F4" } };
      }
      cell.border = borderAll;
    }
  }

  ws.pageSetup.printArea = `A1:AX${ws.rowCount}`;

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
      margins: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.3, header: 0, footer: 0 }
    }
  });

  wsLeave.columns = [
    { width: 6 },
    { width: 7 },
    { width: 12 },
    { width: 14 },
    { width: 12 },
    { width: 28 },
    { width: 11 },
    { width: 11 },
    { width: 13 },
    { width: 13 },
    { width: 11 },
    { width: 24 }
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
    "산정 기준: 입사 후 1개월 경과마다 1개 발생(1년 미만 최대 11개) · 1년 경과 시 15개 발생(2년 근무 기간 총 26개) · 당월 연차(1일)/반차(0.5일) 반영";
  leaveSub.font = { name: "맑은 고딕", size: 9, color: { argb: "FF556068" } };
  leaveSub.alignment = { horizontal: "left", vertical: "middle" };
  wsLeave.getRow(2).height = 18;

  const leaveHeaderRow = wsLeave.addRow([
    "NO",
    "구분",
    "이 름",
    "입사일",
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
      item.member.role,
      item.member.name,
      item.hireDate || "-",
      item.tenureLabel,
      item.stageLabel,
      item.accruedDays,
      item.adjustment,
      item.priorUsedDays,
      item.currentMonthUsedDays,
      item.remainingDays,
      item.note
    ]);
    r.height = 20;
    r.eachCell((cell, colNumber) => {
      cell.font = {
        name: "맑은 고딕",
        size: 9.5,
        bold: colNumber === 3 || colNumber === 11
      };
      cell.alignment = {
        horizontal: colNumber === 6 || colNumber === 12 ? "left" : "center",
        vertical: "middle"
      };
      if (colNumber === 11) {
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
  schedule: MonthSchedule
): Promise<string> {
  const workbook = await buildStaffWorkResultWorkbook(sheet, leaveRows, schedule);
  const buffer = await workbook.xlsx.writeBuffer();
  const filename = workResultExcelFilename(sheet.year, sheet.month);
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

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
    id?: string;
  }) => Promise<FileSystemDirectoryHandle>;
};

let cachedDirectoryHandle: FileSystemDirectoryHandle | null = null;

export function isFolderSaveSupported(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

export async function saveStaffWorkResultToFolder(
  sheet: StaffWorkResultSheet,
  leaveRows: StaffAnnualLeaveRow[],
  schedule: MonthSchedule,
  forcePickNewFolder = false
): Promise<{ savedToFolder: boolean; folderName?: string; filename: string }> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  const filename = workResultExcelFilename(sheet.year, sheet.month);

  if (typeof picker !== "function") {
    await downloadStaffWorkResultExcel(sheet, leaveRows, schedule);
    return { savedToFolder: false, filename };
  }

  const dirHandle =
    !forcePickNewFolder && cachedDirectoryHandle
      ? cachedDirectoryHandle
      : await picker({ mode: "readwrite", id: "pharmacy-work-result-folder" });

  cachedDirectoryHandle = dirHandle;

  const workbook = await buildStaffWorkResultWorkbook(sheet, leaveRows, schedule);
  const buffer = await workbook.xlsx.writeBuffer();
  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Uint8Array(buffer));
  await writable.close();

  return {
    savedToFolder: true,
    folderName: dirHandle.name,
    filename
  };
}
