import {
  formatKoreanDateParts,
  formatLeaveDaysCount,
  formatLeaveNumber,
  LeaveApplicationForm
} from "./domain/leaveForm";
import { managerStampUrl } from "./stampAsset";

export function buildCombinedLeaveFormsPdfFileName(year: number, month: number): string {
  return `약제팀 위탁직원 휴가원 ${year}.${String(month).padStart(2, "0")}.pdf`;
}

export type JpegPage = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

/**
 * JPEG 이미지 배열을 표준 멀티페이지 A4 세로 PDF 1.4 바이너리(Uint8Array)로 패키징합니다.
 * - Gmail 미리보기, Chrome/Edge, Acrobat, 모바일 뷰어 모두에서 100% 호환됩니다.
 */
export function buildPdfFromJpegPages(pages: JpegPage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error("PDF로 변환할 휴가원이 없습니다.");
  }
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLength += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };

  // A4 portrait in points (72 pt/in)
  const pageW = 595.28;
  const pageH = 841.89;

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   pageObjId    = 3 + i * 3
  //   contentObjId = 4 + i * 3
  //   imageObjId   = 5 + i * 3
  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // 1: Catalog
  offsets[1] = byteLength;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  const kidsRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  offsets[2] = byteLength;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pages.length} >>\nendobj\n`
  );

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const imgName = `Im${i + 1}`;

    // Page object
    offsets[pageObjId] = byteLength;
    pushStr(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)} ] ` +
        `/Resources << /XObject << /${imgName} ${imageObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\n` +
        `endobj\n`
    );

    // Content stream drawing the JPEG full-bleed onto A4
    const streamStr = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/${imgName} Do\nQ\n`;
    const streamBytes = enc.encode(streamStr);
    offsets[contentObjId] = byteLength;
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`
    );
    pushBytes(streamBytes);
    pushStr("endstream\nendobj\n");

    // Image XObject (DCTDecode = JPEG)
    offsets[imageObjId] = byteLength;
    pushStr(
      `${imageObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\n` +
        `stream\n`
    );
    pushBytes(page.bytes);
    pushStr("\nendstream\nendobj\n");
  }

  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjects; id += 1) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf("base64,");
  const b64 = idx === -1 ? dataUrl : dataUrl.slice(idx + "base64,".length);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
) {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const chars = Array.from(para);
    let line = "";
    for (const ch of chars) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line || para.length === 0) lines.push(line);
  }

  const clamped = lines.slice(0, maxLines);
  if (lines.length > maxLines && clamped.length > 0) {
    let last = clamped[clamped.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    clamped[clamped.length - 1] = `${last}…`;
  }

  clamped.forEach((lineText, idx) => {
    ctx.fillText(lineText, x, y + idx * lineHeight);
  });
}

/**
 * (주) 유니에스 휴가신청서 1건을 A4 150 DPI(1240×1754) 고해상도 캔버스에 그린 뒤 JPEG로 변환합니다.
 */
function renderLeaveFormPageToJpeg(
  form: LeaveApplicationForm,
  stampImg: HTMLImageElement | null
): JpegPage {
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context를 초기화할 수 없습니다.");
  }

  const fontFamily = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", sans-serif';

  // White A4 background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Outer border box (margin ~90px)
  const bx = 92;
  const by = 110;
  const bw = W - 184; // 1056
  const bh = H - 220; // 1534

  ctx.strokeStyle = "#1f1f1f";
  ctx.fillStyle = "#111111";
  ctx.lineWidth = 2.6;
  ctx.strokeRect(bx, by, bw, bh);

  // =========================================================
  // 1. Top Header: 휴가신청서 + 결재 란
  // =========================================================
  const headerH = 198;
  const approvalW = 376;
  const approvalX = bx + bw - approvalW;
  const sideColW = 54;
  const signColW = (approvalW - sideColW) / 2; // 161
  const signHeadH = 66;

  ctx.lineWidth = 2;
  // Horizontal bottom of header
  ctx.beginPath();
  ctx.moveTo(bx, by + headerH);
  ctx.lineTo(bx + bw, by + headerH);
  ctx.stroke();

  // Vertical dividers of approval box
  ctx.beginPath();
  ctx.moveTo(approvalX, by);
  ctx.lineTo(approvalX, by + headerH);
  ctx.moveTo(approvalX + sideColW, by);
  ctx.lineTo(approvalX + sideColW, by + headerH);
  ctx.moveTo(approvalX + sideColW + signColW, by);
  ctx.lineTo(approvalX + sideColW + signColW, by + headerH);
  // Horizontal divider between sign header and stamp boxes
  ctx.moveTo(approvalX + sideColW, by + signHeadH);
  ctx.lineTo(bx + bw, by + signHeadH);
  ctx.stroke();

  // Title: 휴 가 신 청 서 (underlined)
  const titleCenterX = bx + (bw - approvalW) / 2;
  const titleY = by + 114;
  ctx.font = `800 54px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const titleText = "휴 가 신 청 서";
  ctx.fillText(titleText, titleCenterX, titleY);
  const titleWidth = ctx.measureText(titleText).width;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(titleCenterX - titleWidth / 2 - 12, titleY + 34);
  ctx.lineTo(titleCenterX + titleWidth / 2 + 12, titleY + 34);
  ctx.stroke();

  // 결 / 재 vertical label
  ctx.font = `700 24px ${fontFamily}`;
  ctx.fillText("결", approvalX + sideColW / 2, by + headerH * 0.34);
  ctx.fillText("재", approvalX + sideColW / 2, by + headerH * 0.68);

  // 승인 (부서장) / 확인 headers
  ctx.font = `700 20px ${fontFamily}`;
  ctx.fillText("승인", approvalX + sideColW + signColW / 2, by + 22);
  ctx.fillText("(부서장)", approvalX + sideColW + signColW / 2, by + 48);
  ctx.fillText("확인", approvalX + sideColW + signColW * 1.5, by + signHeadH / 2);

  // Manager transparent stamp inside 승인(부서장) box
  if (form.isApproved) {
    const boxCenterX = approvalX + sideColW + signColW / 2;
    const boxCenterY = by + signHeadH + (headerH - signHeadH) / 2;
    if (stampImg) {
      const targetH = 104;
      const aspect = stampImg.width > 0 ? stampImg.width / stampImg.height : 0.85;
      const targetW = targetH * aspect;
      ctx.drawImage(
        stampImg,
        boxCenterX - targetW / 2,
        boxCenterY - targetH / 2,
        targetW,
        targetH
      );
    }
  }

  // =========================================================
  // 2. Employee Info Section
  // =========================================================
  const infoX = bx + 48;
  let curY = by + headerH + 74;
  const rowGap = 58;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#111111";

  // 소속
  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("소 속 :", infoX, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText(form.department || "약제팀", infoX + 120, curY);

  // 성명 & 사원번호
  curY += rowGap;
  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("성 명 :", infoX, curY);
  ctx.font = `700 26px ${fontFamily}`;
  ctx.fillText(form.requesterName, infoX + 120, curY);

  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("사원번호 :", infoX + 430, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText(form.employeeNumber || "", infoX + 568, curY);

  // 입사일
  curY += rowGap;
  const hire = form.hireDate ? formatKoreanDateParts(form.hireDate) : null;
  const hireText = hire?.yearFull
    ? `${hire.yearFull}년 ${hire.month}월 ${hire.day}일`
    : form.hireDate || "-";
  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("입사일 :", infoX, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText(hireText, infoX + 120, curY);

  // 총휴가 / 사용휴가 / 잔여휴가
  curY += rowGap;
  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("총휴가 :", infoX, curY);
  ctx.font = `700 26px ${fontFamily}`;
  ctx.fillText(`${formatLeaveNumber(form.totalLeave)}`, infoX + 122, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText("개", infoX + 186, curY);

  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("사용휴가 :", infoX + 276, curY);
  ctx.font = `700 26px ${fontFamily}`;
  ctx.fillText(`${formatLeaveNumber(form.usedLeave)}`, infoX + 418, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText("개", infoX + 482, curY);

  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText("잔여휴가 :", infoX + 572, curY);
  ctx.font = `700 26px ${fontFamily}`;
  ctx.fillText(`${formatLeaveNumber(form.remainingLeave)}`, infoX + 714, curY);
  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText("개", infoX + 778, curY);

  // =========================================================
  // 3. Statement
  // =========================================================
  curY += 132;
  ctx.font = `500 26px ${fontFamily}`;
  ctx.fillText(
    "아래와 같은 사유로 휴가를 신청하오니 검토후 허락하여 주시기 바랍니다.",
    bx + 110,
    curY
  );

  // =========================================================
  // 4. Detail Table (기간 / 사유 / 긴급연락처)
  // =========================================================
  const tableY = curY + 92;
  const labelColW = 196;
  const row1H = 98;
  const row2H = 112;
  const row3H = 98;
  const tableH = row1H + row2H + row3H;

  ctx.lineWidth = 2;
  ctx.beginPath();
  // Top, inner horizontals, bottom
  ctx.moveTo(bx, tableY);
  ctx.lineTo(bx + bw, tableY);
  ctx.moveTo(bx, tableY + row1H);
  ctx.lineTo(bx + bw, tableY + row1H);
  ctx.moveTo(bx, tableY + row1H + row2H);
  ctx.lineTo(bx + bw, tableY + row1H + row2H);
  ctx.moveTo(bx, tableY + tableH);
  ctx.lineTo(bx + bw, tableY + tableH);
  // Vertical label divider
  ctx.moveTo(bx + labelColW, tableY);
  ctx.lineTo(bx + labelColW, tableY + tableH);
  ctx.stroke();

  // Table labels
  ctx.textAlign = "center";
  ctx.font = `700 25px ${fontFamily}`;
  ctx.fillText("기   간", bx + labelColW / 2, tableY + row1H / 2);
  ctx.fillText("사   유", bx + labelColW / 2, tableY + row1H + row2H / 2);
  ctx.fillText("긴급연락처", bx + labelColW / 2, tableY + row1H + row2H + row3H / 2);

  // Table values
  const valX = bx + labelColW + 30;
  ctx.textAlign = "left";
  const start = formatKoreanDateParts(form.startDateKey);
  const end = formatKoreanDateParts(form.endDateKey);
  const periodStr = `20${start.yearShort} 년  ${start.month} 월  ${start.day} 일  ~  20${end.yearShort} 년  ${end.month} 월  ${end.day} 일 까지  ( ${formatLeaveDaysCount(form.daysCount)} 일간 )`;
  ctx.font = `600 25px ${fontFamily}`;
  ctx.fillText(periodStr, valX, tableY + row1H / 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(bx + labelColW + 4, tableY + row1H + 4, bw - labelColW - 8, row2H - 8);
  ctx.clip();
  ctx.font = `500 23px ${fontFamily}`;
  const reasonStr = `[${form.requestTypeLabel}] ${form.reason}`;
  drawWrappedText(
    ctx,
    reasonStr,
    valX,
    tableY + row1H + 28,
    bw - labelColW - 60,
    30,
    3
  );
  ctx.restore();

  ctx.font = `500 25px ${fontFamily}`;
  ctx.fillText(form.emergencyContact || "", valX, tableY + row1H + row2H + row3H / 2);

  // =========================================================
  // 5. Footer: 제출일 / 제출인 / (주) 유니에스 대표이사 귀하
  // =========================================================
  const submitted = formatKoreanDateParts(form.submittedDateKey);
  const submitY = tableY + tableH + 148;

  ctx.textAlign = "right";
  ctx.font = `600 27px ${fontFamily}`;
  ctx.fillText(
    `20${submitted.yearShort} 년   ${submitted.month} 월   ${submitted.day} 일`,
    bx + bw - 108,
    submitY
  );

  ctx.font = `600 27px ${fontFamily}`;
  ctx.fillText(
    `제 출 인 :     ${form.requesterName}     (인)`,
    bx + bw - 108,
    submitY + 86
  );

  ctx.textAlign = "center";
  ctx.font = `800 44px ${fontFamily}`;
  ctx.fillText("(주) 유니에스 대표이사   귀하", bx + bw / 2, by + bh - 122);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return {
    bytes: dataUrlToUint8Array(dataUrl),
    width: W,
    height: H
  };
}

/**
 * 승인된 휴가원 목록을 멀티페이지 A4 PDF(Uint8Array)로 생성합니다.
 */
export async function buildLeaveFormsPdfBytes(
  forms: LeaveApplicationForm[]
): Promise<Uint8Array> {
  if (forms.length === 0) {
    throw new Error("PDF로 변환할 휴가원이 없습니다.");
  }
  const stampImg = await loadImage(managerStampUrl);
  if (!stampImg && forms.some(form => form.isApproved)) {
    throw new Error("부서장 도장을 불러오지 못해 휴가원 생성을 중단했습니다.");
  }
  const pages = forms.map((form) => renderLeaveFormPageToJpeg(form, stampImg));
  return buildPdfFromJpegPages(pages);
}

export async function downloadLeaveFormsPdf(
  forms: LeaveApplicationForm[],
  filename: string
): Promise<void> {
  const pdfBytes = await buildLeaveFormsPdfBytes(forms);
  const url = URL.createObjectURL(
    new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
