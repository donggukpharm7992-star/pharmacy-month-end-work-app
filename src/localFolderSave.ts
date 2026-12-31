export type AutoSaveTarget = "assignment" | "schedule" | "leaveForm";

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

type TargetFolderConfig = {
  rootPathLabel: string;
  handleKey: string;
  pickerId: string;
  formatYearFolder: (year: number) => string;
  yearFolderRegex: RegExp;
};

export const AUTO_SAVE_FOLDER_CONFIG: Record<AutoSaveTarget, TargetFolderConfig> = {
  assignment: {
    rootPathLabel: "H:\\조제실 총괄\\업무분장및근무표\\업무분장",
    handleKey: "assignment-root-folder",
    pickerId: "pharmacy-assignment-folder",
    formatYearFolder: (year: number) => `${year}`,
    yearFolderRegex: /^\d{4}$/
  },
  schedule: {
    rootPathLabel: "H:\\조제실 총괄\\업무분장및근무표\\근무표\\자동화",
    handleKey: "schedule-root-folder",
    pickerId: "pharmacy-schedule-folder",
    formatYearFolder: (year: number) => `${year}년`,
    yearFolderRegex: /^\d{4}년$/
  },
  leaveForm: {
    rootPathLabel: "H:\\조제실 총괄\\업무분장및근무표\\근무표\\자동화\\휴가원",
    handleKey: "leave-form-root-folder",
    pickerId: "pharmacy-leave-form-folder",
    formatYearFolder: (year: number) => `${year}년`,
    yearFolderRegex: /^\d{4}년$/
  }
};

const FOLDER_DB_NAME = "pharmacy-auto-save-folders-db";
const FOLDER_STORE_NAME = "handles";

const cachedHandles: Partial<Record<AutoSaveTarget, PermissionHandle | null>> = {};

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

async function loadSavedDirectoryHandle(target: AutoSaveTarget): Promise<PermissionHandle | null> {
  const cached = cachedHandles[target];
  if (cached) return cached;
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openFolderDb();
    const key = AUTO_SAVE_FOLDER_CONFIG[target].handleKey;
    const handle = await new Promise<PermissionHandle | null>((resolve, reject) => {
      const tx = db.transaction(FOLDER_STORE_NAME, "readonly");
      const req = tx.objectStore(FOLDER_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as PermissionHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    cachedHandles[target] = handle;
    return handle;
  } catch {
    return null;
  }
}

async function persistDirectoryHandle(target: AutoSaveTarget, handle: PermissionHandle): Promise<void> {
  cachedHandles[target] = handle;
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openFolderDb();
    const key = AUTO_SAVE_FOLDER_CONFIG[target].handleKey;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FOLDER_STORE_NAME, "readwrite");
      tx.objectStore(FOLDER_STORE_NAME).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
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

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function triggerBrowserDownload(bytes: Uint8Array, filename: string): void {
  const url = URL.createObjectURL(
    new Blob([bytes as unknown as BlobPart], {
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
}

function isLocalDevHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "127.0.0.1" || host === "localhost";
}

export function isFolderPickerSupported(): boolean {
  return typeof window !== "undefined" && typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

export function getExpectedAutoSavePath(target: AutoSaveTarget, year: number, filename: string): string {
  const config = AUTO_SAVE_FOLDER_CONFIG[target];
  return `${config.rootPathLabel}\\${config.formatYearFolder(year)}\\${filename}`;
}

export async function getConnectedAutoSaveFolderName(target: AutoSaveTarget): Promise<string> {
  const handle = await loadSavedDirectoryHandle(target);
  return handle?.name ?? "";
}

export type AutoSaveExcelResult = {
  savedToFolder: boolean;
  cancelled?: boolean;
  folderLabel?: string;
  yearFolderName: string;
  filename: string;
  mode: "local-api" | "directory-picker" | "browser-download" | "cancelled";
};

export async function saveExcelToTargetFolder(
  target: AutoSaveTarget,
  year: number,
  filename: string,
  buffer: ArrayBuffer | Uint8Array,
  options: { forcePickNewFolder?: boolean } = {}
): Promise<AutoSaveExcelResult> {
  const config = AUTO_SAVE_FOLDER_CONFIG[target];
  const yearFolderName = config.formatYearFolder(year);
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // 1. 로컬 개발 서버(127.0.0.1 / localhost)에서 실행 중인 경우 지정된 H:\ 경로에 연도 폴더 자동 생성 후 직접 저장
  if (!options.forcePickNewFolder && isLocalDevHost()) {
    try {
      const response = await fetch("/api/local-save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target,
          year,
          filename,
          base64: uint8ArrayToBase64(bytes)
        })
      });
      if (response.ok) {
        const result = (await response.json()) as {
          ok?: boolean;
          folderLabel?: string;
          yearFolderName?: string;
        };
        if (result.ok) {
          return {
            savedToFolder: true,
            folderLabel: result.folderLabel ?? `${config.rootPathLabel}\\${yearFolderName}`,
            yearFolderName: result.yearFolderName ?? yearFolderName,
            filename,
            mode: "local-api"
          };
        }
      }
    } catch {
      // Fallback to browser File System Access API
    }
  }

  // 2. Chrome/Edge File System Access API로 연결된 폴더에 연도 폴더 자동 생성 후 저장
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (typeof picker !== "function") {
    triggerBrowserDownload(bytes, filename);
    return {
      savedToFolder: false,
      yearFolderName,
      filename,
      mode: "browser-download"
    };
  }

  let rootHandle = options.forcePickNewFolder ? null : await loadSavedDirectoryHandle(target);

  // 이전에 특정 연도 폴더(예: 2026 또는 2026년)만 선택했는데 연도가 바뀐 경우 상위 폴더 재선택 유도
  if (
    rootHandle &&
    config.yearFolderRegex.test(rootHandle.name) &&
    rootHandle.name !== yearFolderName
  ) {
    rootHandle = null;
  }

  if (rootHandle) {
    const allowed = await ensureWritePermission(rootHandle);
    if (!allowed) rootHandle = null;
  }

  if (!rootHandle) {
    try {
      rootHandle = await picker({ mode: "readwrite", id: config.pickerId });
      await persistDirectoryHandle(target, rootHandle);
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") {
        return {
          savedToFolder: false,
          cancelled: true,
          yearFolderName,
          filename,
          mode: "cancelled"
        };
      }
      throw err;
    }
  }

  const targetDir =
    rootHandle.name === yearFolderName
      ? rootHandle
      : await rootHandle.getDirectoryHandle(yearFolderName, { create: true });

  const fileHandle = await targetDir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(bytes as unknown as BufferSource);
  await writable.close();

  return {
    savedToFolder: true,
    folderLabel:
      rootHandle.name === yearFolderName
        ? rootHandle.name
        : `${rootHandle.name}\\${yearFolderName}`,
    yearFolderName,
    filename,
    mode: "directory-picker"
  };
}

function triggerHtmlDownload(htmlContent: string, filename: string): void {
  const url = URL.createObjectURL(
    new Blob([htmlContent], { type: "text/html;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 휴가원(HTML)을 휴가원 폴더(H:\조제실 총괄\업무분장및근무표\근무표\자동화\휴가원\{YYYY}년\{M}월\)에 저장합니다.
 * - 로컬 개발 서버 실행 시 자동으로 폴더 생성 및 저장
 * - 일반 브라우저에서는 연결된 휴가원 폴더(File System Access API)에 저장하거나 파일 다운로드
 */
export async function saveLeaveFormHtmlToFolder(options: {
  year: number;
  month: number;
  filename: string;
  htmlContent: string;
  forcePickNewFolder?: boolean;
  silentOnlyLocal?: boolean;
}): Promise<AutoSaveExcelResult> {
  const {
    year,
    month,
    filename,
    htmlContent,
    forcePickNewFolder = false,
    silentOnlyLocal = false
  } = options;
  const config = AUTO_SAVE_FOLDER_CONFIG.leaveForm;
  const yearFolderName = config.formatYearFolder(year);
  const monthSubFolder = `${month}월`;
  const bytes = new TextEncoder().encode(htmlContent);

  if (!forcePickNewFolder && isLocalDevHost()) {
    try {
      const response = await fetch("/api/local-save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: "leaveForm",
          year,
          subFolder: monthSubFolder,
          filename,
          base64: uint8ArrayToBase64(bytes)
        })
      });
      if (response.ok) {
        const result = (await response.json()) as {
          ok?: boolean;
          folderLabel?: string;
          yearFolderName?: string;
        };
        if (result.ok) {
          return {
            savedToFolder: true,
            folderLabel:
              result.folderLabel ?? `${config.rootPathLabel}\\${yearFolderName}\\${monthSubFolder}`,
            yearFolderName: result.yearFolderName ?? yearFolderName,
            filename,
            mode: "local-api"
          };
        }
      }
    } catch {
      // fallback below
    }
  }

  if (silentOnlyLocal) {
    return {
      savedToFolder: false,
      yearFolderName,
      filename,
      mode: "cancelled"
    };
  }

  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (typeof picker !== "function") {
    triggerHtmlDownload(htmlContent, filename);
    return {
      savedToFolder: false,
      yearFolderName,
      filename,
      mode: "browser-download"
    };
  }

  let rootHandle = forcePickNewFolder ? null : await loadSavedDirectoryHandle("leaveForm");
  if (
    rootHandle &&
    config.yearFolderRegex.test(rootHandle.name) &&
    rootHandle.name !== yearFolderName
  ) {
    rootHandle = null;
  }
  if (rootHandle) {
    const allowed = await ensureWritePermission(rootHandle);
    if (!allowed) rootHandle = null;
  }

  if (!rootHandle) {
    try {
      rootHandle = await picker({ mode: "readwrite", id: config.pickerId });
      await persistDirectoryHandle("leaveForm", rootHandle);
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") {
        return {
          savedToFolder: false,
          cancelled: true,
          yearFolderName,
          filename,
          mode: "cancelled"
        };
      }
      throw err;
    }
  }

  const yearDir =
    rootHandle.name === yearFolderName
      ? rootHandle
      : await rootHandle.getDirectoryHandle(yearFolderName, { create: true });
  const monthDir = await yearDir.getDirectoryHandle(monthSubFolder, { create: true });
  const fileHandle = await monthDir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(bytes as unknown as BufferSource);
  await writable.close();

  return {
    savedToFolder: true,
    folderLabel: `${rootHandle.name}\\${yearFolderName}\\${monthSubFolder}`,
    yearFolderName,
    filename,
    mode: "directory-picker"
  };
}
