import { describe, expect, it } from "vitest";
import { buildGmailRawMessage } from "./gmailSend";

describe("gmailSend MIME builder", () => {
  it("builds valid multipart/mixed MIME with UTF-8 Korean subject and attachments", () => {
    const excelBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const htmlBytes = new TextEncoder().encode("<html><body>휴가원</body></html>");

    const { mime, raw } = buildGmailRawMessage({
      to: "seun@unies.com",
      subject: "[동국대일산병원 약제팀] 2026년 12월 위탁직원 근무 결과표 및 휴가원 송부",
      bodyText: "안녕하세요, 근무 결과표와 휴가원을 첨부하여 송부드립니다.",
      attachments: [
        {
          filename: "약제팀 위탁직원 근무 결과표 2026.12.xlsx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          bytes: excelBytes
        },
        {
          filename: "약제팀 위탁직원 휴가원 2026.12.html",
          mimeType: "text/html; charset=UTF-8",
          bytes: htmlBytes
        }
      ],
      boundary: "test-boundary-123"
    });

    expect(mime).toContain("To: seun@unies.com");
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain('Content-Type: multipart/mixed; boundary="test-boundary-123"');
    expect(mime).toContain("Content-Disposition: attachment; filename=\"=?UTF-8?B?");
    expect(mime).toContain("filename*=UTF-8''");
    expect(mime).toContain("UEsDBA=="); // base64 of [0x50, 0x4b, 0x03, 0x04]
    expect(mime).toContain("--test-boundary-123--");

    // raw must be valid base64url (no +, /, or = padding)
    expect(raw).not.toMatch(/[+/=]/);
    expect(raw.length).toBeGreaterThan(50);
  });
});
