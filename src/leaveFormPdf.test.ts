import { describe, expect, it } from "vitest";
import {
  buildCombinedLeaveFormsPdfFileName,
  buildPdfFromJpegPages
} from "./leaveFormPdf";

describe("leaveFormPdf", () => {
  it("formats combined PDF filename with YYYY.MM", () => {
    expect(buildCombinedLeaveFormsPdfFileName(2026, 12)).toBe(
      "약제팀 위탁직원 휴가원 2026.12.pdf"
    );
    expect(buildCombinedLeaveFormsPdfFileName(2027, 2)).toBe(
      "약제팀 위탁직원 휴가원 2027.02.pdf"
    );
  });

  it("generates a valid multi-page PDF 1.4 binary with xref and EOF", () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdf = buildPdfFromJpegPages([
      { bytes: fakeJpeg, width: 1240, height: 1754 },
      { bytes: fakeJpeg, width: 1240, height: 1754 }
    ]);

    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain("/MediaBox [ 0 0 595.28 841.89 ]");
    expect(text).toContain("xref\n");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });

  it("rejects empty page list instead of producing a 0-page PDF", () => {
    expect(() => buildPdfFromJpegPages([])).toThrow();
  });
});
