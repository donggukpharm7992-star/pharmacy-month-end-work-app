import managerStampUrl from "./assets/manager-stamp.png";

export { managerStampUrl };

let cachedStampDataUrl: string | null = null;

/**
 * 배경 투명 처리된 관리자(부서장) 도장 PNG를 data URL(base64)로 변환하여 캐시합니다.
 * - 독립 저장 HTML 휴가원 및 ExcelJS 근무결과표 약제팀 결재란에 직접 삽입할 때 사용합니다.
 */
export async function getManagerStampDataUrl(): Promise<string> {
  if (cachedStampDataUrl) return cachedStampDataUrl;
  if (managerStampUrl.startsWith("data:image/")) {
    cachedStampDataUrl = managerStampUrl;
    return cachedStampDataUrl;
  }
  if (typeof fetch !== "function") {
    return managerStampUrl;
  }
  try {
    const res = await fetch(managerStampUrl);
    if (!res.ok) return managerStampUrl;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : managerStampUrl);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    cachedStampDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return managerStampUrl;
  }
}

export async function getManagerStampBase64(): Promise<string | null> {
  const dataUrl = await getManagerStampDataUrl();
  const idx = dataUrl.indexOf("base64,");
  if (idx === -1) return null;
  return dataUrl.slice(idx + "base64,".length);
}
