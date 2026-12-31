import {
  clearCachedGmailAccessToken,
  requestGmailSendAccessToken
} from "./firebaseSync";

export type GmailAttachment = {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
};

export type SendGmailOptions = {
  to: string;
  subject: string;
  bodyText: string;
  attachments: GmailAttachment[];
  loginHintEmail?: string;
  accessToken?: string;
};

export type SendGmailResult = {
  ok: true;
  messageId: string;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function encodeMimeHeaderUtf8(value: string): string {
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

function wrapBase64(base64: string, lineLength = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += lineLength) {
    lines.push(base64.slice(i, i + lineLength));
  }
  return lines.join("\r\n");
}

function base64ToBase64Url(base64: string): string {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * 첨부파일 포함 RFC 2822 multipart/mixed MIME 원문을 생성하고 Gmail API raw 형식(base64url)으로 인코딩합니다.
 */
export function buildGmailRawMessage(options: {
  to: string;
  subject: string;
  bodyText: string;
  attachments: GmailAttachment[];
  boundary?: string;
}): { mime: string; raw: string } {
  const boundary =
    options.boundary ??
    `----pharmacy_mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const sanitizedTo = options.to.replace(/[\r\n]+/g, "").trim();
  const parts: string[] = [
    `To: ${sanitizedTo}`,
    `Subject: ${encodeMimeHeaderUtf8(options.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(utf8ToBase64(options.bodyText)),
    ""
  ];

  for (const att of options.attachments) {
    const encodedName = encodeMimeHeaderUtf8(att.filename);
    const rfc2231Name = encodeURIComponent(att.filename);
    parts.push(
      `--${boundary}`,
      `Content-Type: ${att.mimeType}; name="${encodedName}"`,
      `Content-Disposition: attachment; filename="${encodedName}"; filename*=UTF-8''${rfc2231Name}`,
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(bytesToBase64(att.bytes)),
      ""
    );
  }

  parts.push(`--${boundary}--`, "");

  const mime = parts.join("\r\n");
  const raw = base64ToBase64Url(utf8ToBase64(mime));
  return { mime, raw };
}

export class GmailApiDisabledError extends Error {
  readonly enableUrl: string;

  constructor(message: string, enableUrl: string) {
    super(message);
    this.name = "GmailApiDisabledError";
    this.enableUrl = enableUrl;
  }
}

/**
 * Gmail REST API를 통해 파일이 실제로 첨부된 메일을 바로 발송합니다.
 */
export async function sendGmailWithAttachments(
  options: SendGmailOptions
): Promise<SendGmailResult> {
  const { raw } = buildGmailRawMessage({
    to: options.to,
    subject: options.subject,
    bodyText: options.bodyText,
    attachments: options.attachments
  });

  const sendOnce = async (accessToken: string) => {
    return fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ raw })
    });
  };

  let token =
    options.accessToken || (await requestGmailSendAccessToken(options.loginHintEmail));
  let res = await sendOnce(token);

  // 만료된 토큰이면 캐시를 비우고 1회 재인증 시도
  if (res.status === 401) {
    clearCachedGmailAccessToken();
    token = await requestGmailSendAccessToken(options.loginHintEmail);
    res = await sendOnce(token);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (
      res.status === 403 &&
      (errText.includes("accessNotConfigured") ||
        errText.includes("Gmail API has not been used") ||
        errText.includes("SERVICE_DISABLED"))
    ) {
      throw new GmailApiDisabledError(
        "Google Cloud 프로젝트(pharmacy-work-app)에서 Gmail API 사용 설정이 아직 켜져 있지 않습니다. 아래 버튼으로 1회 '사용(Enable)'만 누르시면 바로 자동 첨부 발송됩니다.",
        "https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=pharmacy-work-app"
      );
    }
    throw new Error(
      `Gmail 메일 발송 실패 (HTTP ${res.status}): ${errText.slice(0, 200) || res.statusText}`
    );
  }

  const data = (await res.json()) as { id?: string };
  return {
    ok: true,
    messageId: data.id ?? ""
  };
}
