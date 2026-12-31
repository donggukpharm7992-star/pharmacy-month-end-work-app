import { PORTAL_REQUEST_TYPE_LABELS, ScheduleChangeRequest } from "./domain/schedulePortal";

export const DEFAULT_APP_TITLE = "약제팀 월말 업무 및 일정 관리";
export const DEFAULT_APP_ICON_HREF = "./app-icon-v2.png";

type BadgeCapableNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

let cachedBaseIconPromise: Promise<HTMLImageElement | null> | null = null;
let cachedBadgeIconCount: number | null = null;
let cachedBadgeDataUrl: string | null = null;

function loadBaseIconImage(iconHref: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  if (!cachedBaseIconPromise) {
    cachedBaseIconPromise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => {
        cachedBaseIconPromise = null;
        resolve(null);
      };
      img.src = iconHref;
    });
  }
  return cachedBaseIconPromise;
}

function getFaviconLink(): HTMLLinkElement | null {
  if (typeof document === "undefined") return null;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/png";
    document.head.appendChild(link);
  }
  return link;
}

async function renderBadgedFaviconDataUrl(
  count: number,
  baseIconHref: string
): Promise<string | null> {
  if (typeof document === "undefined") return null;
  if (cachedBadgeIconCount === count && cachedBadgeDataUrl) {
    return cachedBadgeDataUrl;
  }

  const canvas = document.createElement("canvas");
  if (typeof canvas.getContext !== "function") return null;
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const baseImg = await loadBaseIconImage(baseIconHref);
  if (baseImg) {
    ctx.drawImage(baseImg, 0, 0, 64, 64);
  } else {
    ctx.fillStyle = "#f38f49";
    ctx.fillRect(0, 0, 64, 64);
  }

  const label = count > 99 ? "99+" : String(count);
  const radius = label.length >= 3 ? 21 : 18;
  const cx = 64 - radius - 1;
  const cy = radius + 1;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#dc2626";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${label.length >= 3 ? 16 : label.length === 2 ? 20 : 23}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, cy + 1);

  try {
    const dataUrl = canvas.toDataURL("image/png");
    cachedBadgeIconCount = count;
    cachedBadgeDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return null;
  }
}

export function formatTitleWithPendingCount(
  pendingCount: number,
  baseTitle: string = DEFAULT_APP_TITLE
): string {
  const safeCount = Math.max(0, Math.floor(pendingCount));
  return safeCount > 0 ? `(${safeCount}) ${baseTitle}` : baseTitle;
}

/**
 * Windows 작업 표시줄 PWA 아이콘 배지(Badging API), 파비콘 배지, 창 제목을
 * 승인 대기 건수에 맞춰 동기화합니다.
 */
export async function syncTaskbarApprovalBadge(
  pendingCount: number,
  options?: { baseTitle?: string; baseIconHref?: string }
): Promise<void> {
  const safeCount = Math.max(0, Math.floor(pendingCount));
  const baseTitle = options?.baseTitle ?? DEFAULT_APP_TITLE;
  const baseIconHref = options?.baseIconHref ?? DEFAULT_APP_ICON_HREF;

  if (typeof document !== "undefined") {
    document.title = formatTitleWithPendingCount(safeCount, baseTitle);
  }

  const nav =
    typeof navigator !== "undefined" ? (navigator as BadgeCapableNavigator) : undefined;
  if (nav) {
    try {
      if (safeCount > 0 && typeof nav.setAppBadge === "function") {
        await nav.setAppBadge(safeCount);
      } else if (safeCount === 0 && typeof nav.clearAppBadge === "function") {
        await nav.clearAppBadge();
      }
    } catch {
      // Badging API unavailable or blocked in current context
    }
  }

  const link = getFaviconLink();
  if (!link) return;

  if (safeCount === 0) {
    link.href = baseIconHref;
    return;
  }

  const badgedDataUrl = await renderBadgedFaviconDataUrl(safeCount, baseIconHref);
  if (badgedDataUrl) {
    link.href = badgedDataUrl;
  }
}

/**
 * 이전에 확인한 대기 목록 ID 집합과 비교해 새로 도착한 승인 대기 건만 반환합니다.
 */
export function findNewlyArrivedPendingRequests(
  previousPendingIds: Set<string>,
  currentPendingRequests: ScheduleChangeRequest[]
): ScheduleChangeRequest[] {
  return currentPendingRequests.filter((req) => !previousPendingIds.has(req.id));
}

/**
 * 브라우저 알림 권한이 이미 허용된 경우 새 승인 요청 도착을 Windows 알림으로 표시합니다.
 */
export function notifyNewApprovalRequests(
  newRequests: ScheduleChangeRequest[],
  onFocusApp?: () => void
): void {
  if (newRequests.length === 0) return;
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;

  const first = newRequests[0];
  const typeLabel = PORTAL_REQUEST_TYPE_LABELS[first.requestType] ?? first.requestType;
  const title =
    newRequests.length === 1
      ? "새 승인 요청이 도착했습니다"
      : `새 승인 요청 ${newRequests.length}건이 도착했습니다`;
  const body =
    newRequests.length === 1
      ? `${first.requesterName} · ${first.dateKey} ${typeLabel}`
      : `${first.requesterName} (${typeLabel}) 외 ${newRequests.length - 1}건`;

  try {
    const notification = new Notification(title, {
      body,
      icon: DEFAULT_APP_ICON_HREF,
      badge: DEFAULT_APP_ICON_HREF,
      tag: "pharmacy-pending-approval"
    });
    notification.onclick = () => {
      window.focus();
      onFocusApp?.();
      notification.close();
    };
  } catch {
    // Ignore notification errors in restricted contexts
  }
}
