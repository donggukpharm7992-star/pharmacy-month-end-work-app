import { buildScheduleWeeks, MonthSchedule, ScheduleDay } from "./domain/schedule";
import { AutoSaveExcelResult, saveExcelToTargetFolder } from "./localFolderSave";

export const scheduleDutyRows = [
  { id: "nightPharmacists", label: "17:00-익일08:00", get: (day: ScheduleDay) => day.nightPharmacists.join("/") },
  { id: "nightStaff", label: "20:00-익일07:00", get: (day: ScheduleDay) => day.nightStaff.join("/") },
  { id: "morningStaff", label: "07:15-11:15", get: (day: ScheduleDay) => day.morningStaff.join("/") },
  { id: "dayPharmacists", label: "08:00-17:00", get: (day: ScheduleDay) => day.dayPharmacists.join("/") },
  { id: "upperMorningPharmacists", label: "08:00-12:00 약사", get: (day: ScheduleDay) => day.upperMorningPharmacists.join("/") },
  { id: "lowerMorningStaff", label: "08:00-12:00 직원", get: (day: ScheduleDay) => day.lowerMorningStaff.join("/") }
];

export function formatAnnualLeaveSubtitle(subtitle: string): string {
  const trimmed = subtitle.trim().replace(/^\((.*)\)$/, "$1").trim();
  if (!trimmed) return "";
  return trimmed.replace(/^휴가자\s+/, "");
}

export async function buildScheduleExcel(
  schedule: MonthSchedule,
  subtitle: string,
  edits: Record<string, string>
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("약제팀 근무표", {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      verticalCentered: false,
      showGridLines: false,
      margins: { left: 0.15, right: 0.15, top: 0.2, bottom: 0.2, header: 0, footer: 0 }
    }
  });
  sheet.columns = [{ width: 19 }, ...Array.from({ length: 7 }, () => ({ width: 22 }))];

  // Row 1: 상단 큰 제목
  sheet.mergeCells("A1:H1");
  sheet.getCell("A1").value = `${schedule.year}년 ${String(schedule.month).padStart(2, "0")}월 근무표`;
  sheet.getCell("A1").font = { name: "맑은 고딕", size: 22, bold: true };
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 32;

  // Row 2: 제목 하단 연차 인원 표시 (예: 연차 2명)
  sheet.mergeCells("A2:H2");
  sheet.getCell("A2").value = formatAnnualLeaveSubtitle(subtitle);
  sheet.getCell("A2").font = { name: "맑은 고딕", size: 13, bold: true, color: { argb: "FF334155" } };
  sheet.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(2).height = 20;

  // Row 3: 제목과 표 사이 여백
  sheet.mergeCells("A3:H3");
  sheet.getRow(3).height = 10;

  // A4 1장 출력을 위해 5주 초과(또는 4주 초과 공란 활용 가능) 월은 마지막 주 날짜를 첫째 주 앞부분 공란에 배치
  const weeks = buildScheduleWeeks(schedule, true);

  weeks.forEach((week) => {
    const header = sheet.addRow(["근무시간", "월", "화", "수", "목", "금", "토", "일"]);
    const dates = sheet.addRow([
      `${schedule.month}월 ${week.index + 1}주`,
      ...week.days.map((day) => day ? `${schedule.month}월${day.day}일` : null)
    ]);
    const duties = scheduleDutyRows.map((duty) => sheet.addRow([
      duty.label,
      ...week.days.map((day) => (day ? edits[`${day.dateKey}:${duty.id}`] ?? duty.get(day) : "") || null)
    ]));
    const events = sheet.addRow([
      "일정",
      ...week.days.map((day) => [day?.holidayName, ...day?.events.map((event) => event.title) ?? []].filter(Boolean).join("\n") || null)
    ]);
    const eventLines = Math.max(1, ...week.days.map((day) => (day?.events.length ?? 0) + (day?.holidayName ? 1 : 0)));
    const eventHeight = Math.max(20, eventLines * 13);
    for (const row of [header, dates, ...duties, events]) {
      row.height = row === events ? eventHeight : row === header || row === dates ? 19 : 18;
      for (let index = 1; index <= 8; index += 1) {
        const cell = row.getCell(index);
        const day = week.days[index - 2];
        const offDay = day && (day.weekday === 0 || day.weekday === 6 || day.holiday);
        const background = row === header ? "EEF2F4" : index === 1 ? "FAFAFA" : !day ? "F5F6F6" : offDay ? "D9DDE0" : "FFFFFF";
        cell.font = {
          name: "맑은 고딕",
          size: row === events ? 10 : 10.5,
          bold: row === header || row === dates || row === events || index === 1
        };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: row === events, shrinkToFit: row !== events };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${background}` } };
        const edge = { style: "thin" as const, color: { argb: "FF66717A" } };
        cell.border = { top: edge, bottom: edge, left: edge, right: edge };
        cell.numFmt = "@";
      }
    }
  });
  sheet.pageSetup.printArea = `A1:H${sheet.rowCount}`;
  return workbook;
}

export async function downloadScheduleExcel(
  schedule: MonthSchedule,
  subtitle: string,
  edits: Record<string, string>,
  options: { forcePickNewFolder?: boolean } = {}
): Promise<AutoSaveExcelResult> {
  const workbook = await buildScheduleExcel(schedule, subtitle, edits);
  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `약제팀_근무표_${schedule.year}-${String(schedule.month).padStart(2, "0")}.xlsx`;
  return saveExcelToTargetFolder("schedule", schedule.year, filename, buffer, options);
}
