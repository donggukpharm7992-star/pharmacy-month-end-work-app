import { formatAnnualLeaveSubtitle } from "./scheduleExcel";

export type AssignmentExcelCell = {
  value: string;
  colSpan?: number;
  highlightRed?: boolean;
};

export type AssignmentExcelOptions = {
  filename: string;
  sheetName: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | AssignmentExcelCell>>;
  columnWidths?: number[];
};

function colIndexToLetter(index: number): string {
  let num = index;
  let result = "";
  while (num > 0) {
    const rem = (num - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    num = Math.floor((num - 1) / 26);
  }
  return result;
}

function estimateWrappedLineCount(text: string, effectiveColWidth: number): number {
  const cleaned = text.trim();
  if (!cleaned) return 1;
  // 한글 기준 한 줄에 들어가는 대략적 글자 수 계산 (여유 있게 산정)
  const charsPerLine = Math.max(4, Math.floor(effectiveColWidth * 0.52));
  return cleaned
    .split(/\r?\n/)
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
}

export async function buildAssignmentExcel(options: AssignmentExcelOptions) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const colCount = options.headers.length;
  const lastCol = colIndexToLetter(colCount);

  const sheet = workbook.addWorksheet(options.sheetName, {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      showGridLines: false,
      printTitlesRow: "4:4",
      margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0, footer: 0 }
    }
  });

  const widths =
    options.columnWidths && options.columnWidths.length === colCount
      ? options.columnWidths
      : Array.from({ length: colCount }, () => 16);
  sheet.columns = widths.map((width) => ({ width }));

  // Row 1: 상단 큰 제목
  sheet.mergeCells(`A1:${lastCol}1`);
  const titleCell = sheet.getCell("A1");
  titleCell.value = options.title;
  titleCell.font = { name: "맑은 고딕", size: 22, bold: true };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 36;

  // Row 2: 제목 하단 연차 인원 표시 (예: 연차 2명)
  sheet.mergeCells(`A2:${lastCol}2`);
  const subtitleText = formatAnnualLeaveSubtitle(options.subtitle ?? "");
  const subtitleCell = sheet.getCell("A2");
  subtitleCell.value = subtitleText;
  subtitleCell.font = { name: "맑은 고딕", size: 13, bold: true, color: { argb: "FF334155" } };
  subtitleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(2).height = subtitleText ? 22 : 8;

  // Row 3: 제목과 표 사이 여백
  sheet.mergeCells(`A3:${lastCol}3`);
  sheet.getRow(3).height = 14;

  const thinEdge = { style: "thin" as const, color: { argb: "FF525B63" } };
  const borderAll = { top: thinEdge, bottom: thinEdge, left: thinEdge, right: thinEdge };

  // Row 4: 테이블 헤더 (페이지 분할 시 매 페이지 상단 자동 반복)
  const headerRow = sheet.addRow(options.headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: "맑은 고딕", size: 11, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F4" } };
    cell.border = borderAll;
  });

  // Row 5+: 데이터 행 (행 높이 자동 조절 및 병합 셀 유지)
  options.rows.forEach((rowCells) => {
    const excelRow = sheet.addRow([]);
    let colCursor = 1;
    let maxLines = 1;

    rowCells.forEach((rawCell) => {
      const cellDef: AssignmentExcelCell =
        typeof rawCell === "string" ? { value: rawCell } : rawCell;
      const span = Math.max(1, Math.min(cellDef.colSpan ?? 1, colCount - colCursor + 1));
      const startCol = colCursor;
      const endCol = colCursor + span - 1;

      if (span > 1) {
        sheet.mergeCells(excelRow.number, startCol, excelRow.number, endCol);
      }

      const combinedWidth = widths
        .slice(startCol - 1, endCol)
        .reduce((acc, w) => acc + w, 0);
      const lineCount = estimateWrappedLineCount(cellDef.value, combinedWidth);
      if (lineCount > maxLines) maxLines = lineCount;

      const cell = excelRow.getCell(startCol);
      cell.value = cellDef.value;
      cell.font = {
        name: "맑은 고딕",
        size: 10.5,
        bold: startCol === 1 || Boolean(cellDef.highlightRed),
        color: cellDef.highlightRed ? { argb: "FFB91C1C" } : { argb: "FF111827" }
      };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true
      };
      if (cellDef.highlightRed) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF2F2" } };
      } else if (startCol === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
      }

      for (let c = startCol; c <= endCol; c += 1) {
        excelRow.getCell(c).border = borderAll;
      }

      colCursor = endCol + 1;
    });

    excelRow.height = Math.max(26, maxLines * 16 + 8);
  });

  sheet.pageSetup.printArea = `A1:${lastCol}${sheet.rowCount}`;
  return workbook;
}

export async function downloadAssignmentExcel(options: AssignmentExcelOptions): Promise<void> {
  const workbook = await buildAssignmentExcel(options);
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = options.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
