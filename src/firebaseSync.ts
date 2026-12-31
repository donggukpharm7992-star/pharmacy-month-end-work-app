import { FirebaseApp, getApps, initializeApp } from "firebase/app";
import {
  Auth,
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getFirestore,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
  onSnapshot,
  setDoc
} from "firebase/firestore";
import { checkDutyRequest, preparePortalSubmission, ScheduleChangeRequest } from "./domain/schedulePortal";
import { MonthSchedule } from "./domain/schedule";
import {
  normalizeEmail,
  StaffEmailMapping,
  StaffWorkConfirmation
} from "./domain/workConfirmation";
import { StaffWorkResultSheet } from "./domain/workResult";

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
};

export type AuthUserSummary = {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
};

const FIREBASE_CONFIG_STORAGE_KEY = "pharmacy-app-firebase-web-config";

const DEFAULT_FIREBASE_WEB_CONFIG: FirebaseWebConfig = {
  apiKey: "AIzaSyBDnmMUtYiMZrZ_u44dHoH02Ik7ypnA4DU",
  authDomain: "pharmacy-work-app.firebaseapp.com",
  projectId: "pharmacy-work-app",
  storageBucket: "pharmacy-work-app.firebasestorage.app",
  messagingSenderId: "234753827739",
  appId: "1:234753827739:web:07bef4973005d8a5de373e"
};

function readEnvFirebaseConfig(): FirebaseWebConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID as string | undefined;
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) || undefined,
    messagingSenderId:
      (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined) || undefined,
    appId
  };
}

export function getSavedFirebaseConfig(): FirebaseWebConfig | null {
  const envCfg = readEnvFirebaseConfig();
  if (envCfg) return envCfg;
  try {
    const raw = window.localStorage.getItem(FIREBASE_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FirebaseWebConfig>;
      if (parsed.apiKey && parsed.authDomain && parsed.projectId && parsed.appId) {
        return parsed as FirebaseWebConfig;
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FIREBASE_WEB_CONFIG;
}

export function saveFirebaseConfig(config: FirebaseWebConfig): void {
  window.localStorage.setItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function isFirebaseConfigured(): boolean {
  return getSavedFirebaseConfig() !== null;
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  const cfg = getSavedFirebaseConfig();
  if (!cfg) return null;
  if (!cachedApp) {
    cachedApp = getApps()[0] ?? initializeApp(cfg);
    cachedAuth = getAuth(cachedApp);
    cachedDb = getFirestore(cachedApp);
  }
  return { app: cachedApp, auth: cachedAuth!, db: cachedDb! };
}

function toUserSummary(user: User | null): AuthUserSummary | null {
  if (!user || !user.email) return null;
  return {
    uid: user.uid,
    email: normalizeEmail(user.email),
    displayName: user.displayName ?? user.email.split("@")[0],
    photoURL: user.photoURL ?? ""
  };
}

export function subscribeAuthUser(
  callback: (user: AuthUserSummary | null) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    callback(null);
    return () => {};
  }
  void setPersistence(fb.auth, browserLocalPersistence).catch(() => {});
  void getRedirectResult(fb.auth).catch(() => {});
  return onAuthStateChanged(fb.auth, (user) => {
    callback(toUserSummary(user));
  });
}

export async function signInWithGoogle(): Promise<AuthUserSummary | null> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error("Firebase가 아직 연결되지 않았습니다.");
  }
  await setPersistence(fb.auth, browserLocalPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const result = await signInWithPopup(fb.auth, provider);
    return toUserSummary(result.user);
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      await signInWithRedirect(fb.auth, provider);
      return null;
    }
    throw err;
  }
}

let cachedGmailAccessToken: { token: string; email: string; expiresAt: number } | null = null;

/**
 * Gmail API(파일 첨부 자동 발송) 호출용 OAuth Access Token을 획득합니다.
 * - 기존 Firebase Google 로그인에 gmail.send 권한을 추가 요청합니다.
 * - 이미 로그인된 세션이 있으면 reauthenticateWithPopup을 우선 사용해 계정이 임의로 교체되지 않도록 보호합니다.
 */
export async function requestGmailSendAccessToken(
  loginHintEmail?: string
): Promise<string> {
  const normalizedHint = loginHintEmail?.trim() ? normalizeEmail(loginHintEmail) : "";
  if (
    cachedGmailAccessToken &&
    Date.now() < cachedGmailAccessToken.expiresAt &&
    (!normalizedHint || cachedGmailAccessToken.email === normalizedHint)
  ) {
    return cachedGmailAccessToken.token;
  }
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error("Firebase가 연결되지 않았습니다.");
  }
  await setPersistence(fb.auth, browserLocalPersistence);
  const provider = new GoogleAuthProvider();
  provider.addScope("https://www.googleapis.com/auth/gmail.send");
  const hint = normalizedHint || (fb.auth.currentUser?.email ? normalizeEmail(fb.auth.currentUser.email) : "");
  if (hint) {
    provider.setCustomParameters({ login_hint: hint });
  }
  const result = fb.auth.currentUser
    ? await reauthenticateWithPopup(fb.auth.currentUser, provider)
    : await signInWithPopup(fb.auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error("Google 메일 전송 권한 토큰을 받지 못했습니다. 다시 시도해 주세요.");
  }
  cachedGmailAccessToken = {
    token: accessToken,
    email: normalizeEmail(result.user.email ?? hint),
    expiresAt: Date.now() + 45 * 60 * 1000
  };
  return accessToken;
}

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

export async function signOutGoogle(): Promise<void> {
  cachedGmailAccessToken = null;
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export function subscribeAdminEmails(
  callback: (adminEmails: string[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    doc(fb.db, "appConfig", "admins"),
    (docSnap) => {
      if (!docSnap.exists()) {
        callback([]);
        return;
      }
      const data = docSnap.data() as { adminEmails?: unknown };
      const emails = Array.isArray(data?.adminEmails)
        ? data.adminEmails
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .map((email) => normalizeEmail(email))
        : [];
      callback(emails);
    },
    () => {
      callback([]);
    }
  );
}

export function subscribeConfirmations(
  callback: (confirmations: Record<string, StaffWorkConfirmation>) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  return onSnapshot(
    collection(fb.db, "workConfirmations"),
    (snap) => {
      const next: Record<string, StaffWorkConfirmation> = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data() as StaffWorkConfirmation;
        if (data?.id) next[data.id] = data;
      });
      callback(next);
    },
    () => {
      // ignore permission/offline errors gracefully
    }
  );
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export async function writeConfirmationToCloud(
  confirmation: StaffWorkConfirmation
): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  await setDoc(
    doc(fb.db, "workConfirmations", confirmation.id),
    stripUndefined(confirmation)
  );
  return true;
}

export function subscribeEmailMappings(
  callback: (mappings: Record<string, StaffEmailMapping>) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  return onSnapshot(
    collection(fb.db, "staffEmailMappings"),
    (snap) => {
      const next: Record<string, StaffEmailMapping> = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data() as StaffEmailMapping;
        if (data?.email) next[normalizeEmail(data.email)] = data;
      });
      callback(next);
    },
    () => {}
  );
}

export async function writeEmailMappingToCloud(
  mapping: StaffEmailMapping
): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  const emailKey = normalizeEmail(mapping.email);
  await setDoc(
    doc(fb.db, "staffEmailMappings", emailKey),
    stripUndefined({
      ...mapping,
      email: emailKey
    })
  );
  return true;
}

export async function deleteEmailMappingFromCloud(email: string): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  await deleteDoc(doc(fb.db, "staffEmailMappings", normalizeEmail(email)));
  return true;
}

export function subscribePortalRequests(
  callback: (requests: ScheduleChangeRequest[]) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  return onSnapshot(
    collection(fb.db, "portalRequests"),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (snap.metadata.fromCache && snap.empty) return;
      const list: ScheduleChangeRequest[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as ScheduleChangeRequest;
        if (data?.id) list.push(data);
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callback(list);
    },
    () => {}
  );
}

export function subscribePortalContacts(uid: string, admin: boolean, callback: (values: Record<string, string>) => void) {
  const fb = ensureFirebase();
  if (!fb) return () => {};
  const contacts = collection(fb.db, "portalContacts");
  return onSnapshot(admin ? contacts : query(contacts, where("uid", "==", uid)), snap => {
    callback(Object.fromEntries(snap.docs.map(item => [item.id, item.data().contact])));
  }, () => callback({}));
}

export async function writePortalRequestToCloud(
  request: ScheduleChangeRequest,
  action: "submit" | "decide",
  schedule: MonthSchedule,
  sheet: StaffWorkResultSheet,
  edits: Record<string, string>
) {
  const fb = ensureFirebase();
  if (!fb) throw new Error("클라우드 연결을 확인해 주세요.");
  const { db } = fb;
  const revision = doc(db, "portalDayRevisions", request.dateKey);
  const ref = doc(db, "portalRequests", request.id);
  return runTransaction(db, async tx => {
    // 같은 날짜에 다른 신청이 먼저 저장되면 트랜잭션 전체를 재시도한다.
    await tx.get(revision);
    const month = await tx.get(doc(db, "workResultMonths", request.monthKey));
    const published = month.data()?.sheet as StaffWorkResultSheet | undefined;
    const latestSchedule = published?.publishedSchedule ?? schedule;
    const latestEdits = published?.publishedScheduleCellEdits ?? edits;
    const daily = await getDocsFromServer(query(collection(db, "portalRequests"), where("dateKey", "==", request.dateKey)));
    const requests = daily.docs.map(item => item.data() as ScheduleChangeRequest);
    const existing = await tx.get(ref);
    if (action === "decide") {
      if (!existing.exists() || existing.data().status !== "pending") {
        throw new Error("이미 처리되었거나 철회된 신청입니다.");
      }
      if (request.status === "approved") checkDutyRequest(request, latestSchedule, requests, latestEdits);
      tx.update(ref, stripUndefined({ status: request.status, decidedAt: request.decidedAt, approvedByName: request.approvedByName }));
      tx.set(revision, { updatedAt: serverTimestamp() });
      return { request, withdraw: undefined };
    }
    if (existing.exists()) throw new Error("이미 등록된 신청입니다.");
    if (!published?.portalApproved) throw new Error("관리자가 게시한 월의 신청만 가능합니다.");
    const result = preparePortalSubmission(request, requests, latestSchedule, published ?? sheet, latestEdits);
    if (result.withdraw) {
      const target = doc(db, "portalRequests", result.withdraw);
      const current = (await tx.get(target)).data();
      if (current?.status !== "pending" || current.requestType !== "duty_assign" ||
          current.createdByUid !== request.createdByUid) throw new Error("본인이 등록한 대기 신청만 철회할 수 있습니다.");
      tx.delete(target);
    } else {
      const { emergencyContact, ...data } = result.request;
      tx.set(ref, stripUndefined(data));
      if (emergencyContact) {
        tx.set(doc(db, "portalContacts", request.id), { uid: request.createdByUid, contact: emergencyContact });
      }
    }
    tx.set(revision, { updatedAt: serverTimestamp() });
    return result;
  });
}

export async function publishWorkResultMonthToCloud(
  monthKey: string,
  sheet: StaffWorkResultSheet,
  updatedByEmail: string
): Promise<boolean> {
  const fb = ensureFirebase();
  if (!fb) return false;
  // JSON round-trip strips any nested undefined fields before writing to Firestore
  const cleanSheet = JSON.parse(JSON.stringify(sheet)) as StaffWorkResultSheet;
  await setDoc(doc(fb.db, "workResultMonths", monthKey), {
    monthKey,
    year: sheet.year,
    month: sheet.month,
    sheet: cleanSheet,
    updatedAt: new Date().toISOString(),
    updatedByEmail: normalizeEmail(updatedByEmail)
  });
  return true;
}

export function subscribePublishedWorkResultMonth(
  monthKey: string,
  callback: (sheet: StaffWorkResultSheet | null) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    callback(null);
    return () => {};
  }
  return onSnapshot(
    doc(fb.db, "workResultMonths", monthKey),
    (docSnap) => {
      if (!docSnap.exists()) {
        callback(null);
        return;
      }
      const data = docSnap.data() as { sheet?: StaffWorkResultSheet; updatedAt?: string };
      if (!data?.sheet) {
        callback(null);
        return;
      }
      callback({
        ...data.sheet,
        publishedAt: data.updatedAt ?? data.sheet.publishedAt
      });
    },
    () => {
      callback(null);
    }
  );
}

export function subscribePublishedWorkResultMonths(
  callback: (sheetsByMonth: Record<string, StaffWorkResultSheet>) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    callback({});
    return () => {};
  }
  return onSnapshot(
    collection(fb.db, "workResultMonths"),
    (snap) => {
      const next: Record<string, StaffWorkResultSheet> = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data() as {
          monthKey?: string;
          sheet?: StaffWorkResultSheet;
          updatedAt?: string;
        };
        const key = data?.monthKey ?? docSnap.id;
        if (key && data?.sheet) {
          next[key] = {
            ...data.sheet,
            publishedAt: data.updatedAt ?? data.sheet.publishedAt
          };
        }
      });
      callback(next);
    },
    () => {
      callback({});
    }
  );
}
