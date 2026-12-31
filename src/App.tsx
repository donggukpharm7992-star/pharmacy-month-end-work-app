import {
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  Printer,
  Save,
  Users
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import appIcon from "./assets/app-icon.png";
import palette from "./assets/palette.png";
import { buildMonthDays, CalendarEvent, dateKeyToDate, getHolidayName, isWeekend, toDateKey } from "./domain/calendar";
import {
  applyScheduleDutyEditContinuations,
  buildDefaultScheduleEventDates,
  buildMonthSchedule,
  buildNightPharmacistTurnEvents,
  buildScheduleWeeks,
  DEFAULT_NIGHT_PHARMACIST_TURN_DATE,
  defaultNightPharmacists,
  defaultNightStaffPositions,
  defaultWeekendPharmacists,
  defaultWeekendStaff,
  normalizeNightStaffPositions,
  EventDateKey,
  scheduleNameDensityClass,
  ScheduleEventDates
} from "./domain/schedule";
import {
  buildChecklistMonthDays,
  checklistPrintGroups,
  ChecklistMonthDay,
  DocumentEquipment,
  MonthEndDocumentGroup,
  MonthEndPrintItem,
  monthEndDocumentGroups,
  notebookChecklistGroups,
  staffChecklistSections
} from "./domain/documents";
import {
  defaultStaffEarlyNames,
  FinalizedStaffAssignments,
  latestStaffAssignmentAnchor,
  resolveStaffAssignmentEdits,
  rotateFinalizedStaffAssignments,
  defaultStaffTimeNames,
  rotateStaffAssignments,
  staffAssignmentMonthOffset,
  staffAssignmentColumns,
  StaffAssignmentColumnKey,
  staffAssignmentTemplate
} from "./domain/taskRotation";
import {
  assignmentPrintViews,
  AssignmentViewId
} from "./domain/assignmentViews";
import {
  buildPharmacistAssignment,
  defaultAfternoonFixedPharmacistNames,
  defaultAfternoonRotatingGroupNames,
  defaultAllDayFixedPharmacistNames,
  defaultAllDayRotatingPharmacistNames,
  defaultFixedWorkPharmacistNames,
  defaultMorningFixedPharmacistNames,
  defaultMorningRotatingGroupNames,
  defaultPharmacistNameList,
  PharmacistAssignment,
  PharmacistAssignmentBaseline,
  PharmacistAssignmentColumnKey
} from "./domain/pharmacistAssignment";
import {
  capturePharmacistAssignmentSnapshot,
  latestPharmacistRotationAnchor,
  pharmacistRowCellValue,
  pharmacistMonthlyEditKey
} from "./domain/pharmacistAssignmentEdits";
import { appStorage, isViewerMode, useLocalStorageState } from "./storage";
import {
  downloadScheduleExcel,
  formatAnnualLeaveSubtitle,
  scheduleDutyRows
} from "./scheduleExcel";
import {
  AssignmentExcelCell,
  AssignmentExcelOptions,
  downloadAssignmentExcel,
  printAssignmentExcelLayout
} from "./assignmentExcel";
import { AUTO_SAVE_FOLDER_CONFIG, isFolderPickerSupported } from "./localFolderSave";
import { WorkResultPrintTarget, WorkResultTab } from "./components/WorkResultTab";
import { SchedulePortalView } from "./components/SchedulePortalView";
import {
  applyApprovedRequestsToMonthEdits,
  applyApprovedRequestsToSheet,
  checkDutyRequest,
  preparePortalSubmission,
  buildDailyPortalOverlay,
  DailyPortalOverlay,
  extractMonthScheduleCellEdits,
  parsePortalParams,
  pickDefaultPortalMonth,
  resolvePortalSchedule,
  resolveVisiblePortalMonths,
  ScheduleChangeRequest,
  shouldAutoHidePortalMonth
} from "./domain/schedulePortal";
import {
  normalizeEmail,
  StaffEmailMapping,
  StaffWorkConfirmation
} from "./domain/workConfirmation";
import {
  AuthUserSummary,
  deleteEmailMappingFromCloud,
  isFirebaseConfigured,
  publishWorkResultMonthToCloud,
  signInWithGoogle,
  signOutGoogle,
  subscribeAdminEmails,
  subscribeAuthUser,
  subscribeConfirmations,
  subscribeEmailMappings,
  subscribePortalContacts,
  subscribePortalRequests,
  subscribePublishedWorkResultMonths,
  writeConfirmationToCloud,
  writeEmailMappingToCloud,
  writePortalRequestToCloud
} from "./firebaseSync";
import {
  buildAnnualLeaveRows,
  buildStaffWorkResultSheet,
  mergeWithDefaultLeaveProfiles,
  MonthWorkResultEdits,
  resolveNightPrevCarryoverChain,
  StaffAnnualLeaveProfiles,
  WorkResultByMonth,
  workResultMonthKey
} from "./domain/workResult";
import {
  findNewlyArrivedPendingRequests,
  notifyNewApprovalRequests,
  syncTaskbarApprovalBadge
} from "./taskbarBadge";
import { buildMilestoneAlertKey, useAcknowledgedAlertKeys } from "./alertPolicy";

type MainTab = "schedule" | "workResult" | "assignment" | "documents" | "checklists";
type PrintOrientation = "portrait" | "landscape";
type DocumentPrintMode = PrintOrientation | "all";
type DocumentColumnEdits = Record<string, string[]>;

type EditableLists = {
  nightPharmacists: string[];
  nightStaffPositions: string[][];
  weekendStaff: string[];
  weekendPharmacists: string[];
};

type AssignmentNameLists = {
  staffTimeNames: string[];
  staffEarlyNames: string[];
  pharmacistNames: string[];
  allDayFixedPharmacistNames: string[];
  morningFixedPharmacistNames: string[];
  afternoonFixedPharmacistNames: string[];
  allDayRotatingPharmacistNames: string[];
  morningRotatingPharmacistNames: string[];
  afternoonRotatingPharmacistNames: string[];
  fixedPharmacistNames?: string[];
  rotatingPharmacistNames?: string[];
};

type AnticancerSubPeriod = {
  name: string;
  startYear: number;
  startMonth: number;
  endYear?: number;
  endMonth?: number;
};

type ScheduleEventDatesByMonth = Record<string, ScheduleEventDates>;

const legacyNightPharmacistOrder = ["윤주원", "정순미", "송유희", "이상훈", "장소희", "김동신"];
const nightPharmacistAugustRuleMigrationKey = "pharmacy-app-night-pharmacist-august-2026-rule";
const legacyWeekendStaffOrder = ["김동희", "박종연", "김지은", "김지현", "강승원", "박지숙", "송현우", "김서훈"];
const weekendStaffSeptemberRuleMigrationKey = "pharmacy-app-weekend-staff-september-2026-rule";
const staffRosterNov2026MigrationKey = "pharmacy-app-staff-roster-nov-2026-v1";
const legacyWeekendPharmacistOrder = ["최윤영", "이지은", "오아라", "이정화", "안혜정", "박현영", "김연지", "이호연", "김경원", "김수빈", "박주영"];
const weekendPharmacistSeptemberAnchorMigrationKey = "pharmacy-app-weekend-pharmacist-september-2026-anchor";
const weekendPharmacistOrderWithKimGyeongwon = ["김지혜", "최윤영", "이지은", "오아라", "이정화", "안혜정", "박현영", "김연지", "이호연", "김경원", "김수빈", "박주영"];
const weekendPharmacistKimGyeongwonRemovalMigrationKey = "pharmacy-app-weekend-pharmacist-remove-kim-gyeongwon";
const legacyStaffTimeNameOrder = ["박종연", "송현우", "강승원", "박지숙", "김동희", "지현", "예은", "김서훈"];
const staffTimeAssignmentOrderMigrationKey = "pharmacy-app-staff-time-order-august-2026-v2";
const legacyStaffEarlyNameOrder = ["지현", "김동희", "지숙"];
const staffAssignmentAugustRuleMigrationKey = "pharmacy-app-staff-assignment-august-2026-rule";
const staffEarlyAssignmentOrderMigrationKey = "pharmacy-app-staff-early-order-august-2026";
const legacyStaffEarlyAssignmentOrder = ["김지현", "김동희", "박지숙"];
const staffHelperDuplicateCleanupMigrationKey = "pharmacy-app-staff-helper-duplicate-cleanup-v2";
const pharmacistHalfDayGroupMigrationKey = "pharmacy-app-pharmacist-half-day-groups-v1";
const pharmacistFixedWorkGroupMigrationKey = "pharmacy-app-pharmacist-fixed-work-group-v2";
const legacyPharmacistFixedWorkGroup = ["김옥선", "송은호", "최윤영", "김지혜", "신진영", "오아라", "이정화", "안혜정", "김연지", "이호연", "박윤선"];
const legacyPharmacistRotatingGroup = ["이지은", "송예리", "박혜정", "김경원", "김수빈", "박주영 / (~5시 30분)"];
const pharmacistParkHyunyoungRuleMigrationKey = "pharmacy-app-pharmacist-park-hyunyoung-rules-v1";
const pharmacistFixedLunchPairMigrationKey = "pharmacy-app-pharmacist-fixed-lunch-pair-v1";
const pharmacistOctoberRotationBaselineMigrationKey = "pharmacy-app-pharmacist-october-2026-rotation-baseline-v1";
const staffTaskDetailMigrationKey = "pharmacy-app-staff-task-detail-swap";
const documentColumnEditsStorageKey = "pharmacy-app-document-column-edits";
const legacyStaffTaskCellValues: Record<string, string> = {
  "3:inventoryTask": "냉장약/ 수액",
  "4:deepCleanTask": "주사장 청소 / (앰플, 바이알 한달씩 / 번갈아 가며 하기)",
  "4:inventoryTask": "주사",
  "4:medicineRefillTask": "주사/수액",
  "5:deepCleanTask": "PTP 약장 정리",
  "5:inventoryTask": "PTP",
  "5:medicineRefillTask": "PTP"
};

const eventLabels: Record<EventDateKey, string> = {
  expiryReview: "유효기간조사/휴가금지",
  monthlyMeeting: "월례회의",
  deepClean: "대청소_휴가금지",
  oralInventory: "재고조사_경구/휴가금지",
  injectionInventory: "재고조사/주사-휴가금지",
  staffTaskChange: "직원업무 변경"
};

function listToText(list: string[]) {
  return list.join("\n");
}

function textToList(text: string) {
  return text
    .split(/\r?\n|→|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function monthSerial(year: number, month: number) {
  return year * 12 + month;
}

function pharmacistAssignmentMonthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function assignmentMonthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function effectivePharmacistNames(
  defaultNames: string[],
  changes: Record<string, string[]>,
  year: number,
  month: number
) {
  const currentSerial = monthSerial(year, month);
  const applicable = Object.entries(changes)
    .filter(([key]) => {
      const [changeYear, changeMonth] = key.split("-").map(Number);
      return monthSerial(changeYear, changeMonth) <= currentSerial;
    })
    .sort(([left], [right]) => left.localeCompare(right));
  return applicable.at(-1)?.[1] ?? defaultNames;
}

function activeAnticancerSubNames(
  periods: AnticancerSubPeriod[],
  year: number,
  month: number
) {
  const current = monthSerial(year, month);
  return periods
    .filter((period) => {
      const start = monthSerial(period.startYear, period.startMonth);
      const automaticEnd = start + 2;
      const manualEnd =
        period.endYear && period.endMonth
          ? monthSerial(period.endYear, period.endMonth)
          : automaticEnd;
      return start <= current && current <= Math.min(automaticEnd, manualEnd);
    })
    .map((period) => period.name);
}

function positionTextToList(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line
      .split("/")
      .map((item) => item.trim())
      .filter(Boolean))
    .filter((line) => line.length > 0);
}

function readLegacyEventDatesByMonth(): ScheduleEventDatesByMonth {
  try {
    const stored = appStorage.getItem("pharmacy-app-event-dates");
    if (stored == null) return {};
    const legacyDates = JSON.parse(stored) as ScheduleEventDates;

    return Object.entries(legacyDates).reduce<ScheduleEventDatesByMonth>((result, [type, date]) => {
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return result;
      const monthKey = date.slice(0, 7);
      result[monthKey] = {
        ...result[monthKey],
        [type]: date
      };
      return result;
    }, {});
  } catch {
    return {};
  }
}

function pharmacistCellDisplayValue(_columnKey: PharmacistAssignmentColumnKey, value: string) {
  return value;
}

function isBlankPharmacistCell(value: string) {
  return value.trim() === "";
}

function scheduleCellEditKey(dateKey: string, rowId: string) {
  return `${dateKey}:${rowId}`;
}

function staffAssignmentEditKey(
  year: number,
  month: number,
  rowIndex: number,
  columnKey: StaffAssignmentColumnKey
) {
  return `${year}-${String(month).padStart(2, "0")}:${rowIndex}:${columnKey}`;
}

function staffCellValue(
  row: ReturnType<typeof rotateStaffAssignments>[number],
  columnKey: StaffAssignmentColumnKey
) {
  return row[columnKey] ?? "";
}

export default function App({ lockedPortal = false }: { lockedPortal?: boolean } = {}) {
  const initialPortal = useMemo(
    () => parsePortalParams(window.location.search, window.location.pathname),
    []
  );
  const [isPortalMode, setIsPortalMode] = useState(lockedPortal || initialPortal.isPortal);
  const isPortalActive = lockedPortal || isPortalMode;
  const [activeTab, setActiveTab] = useState<MainTab>("schedule");
  const [selectedDate, setSelectedDate] = useState(() => {
    if (initialPortal.year && initialPortal.month) {
      return new Date(initialPortal.year, initialPortal.month - 1, 1);
    }
    if (lockedPortal || initialPortal.isPortal) {
      const today = new Date();
      return new Date(today.getFullYear(), today.getMonth(), 1);
    }
    const stored = appStorage.getItem("pharmacy-app-selected-month");
    if (stored && /^\d{4}-(0[1-9]|1[0-2])$/.test(stored)) {
      const [year, month] = stored.split("-").map(Number);
      return new Date(year, month - 1, 1);
    }
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [printOrientation, setPrintOrientation] = useState<PrintOrientation>("landscape");
  const [printCalendar, setPrintCalendar] = useState(false);
  const [printSchedule, setPrintSchedule] = useState(false);
  const [printAllDocumentsMode, setPrintAllDocumentsMode] = useState<DocumentPrintMode | null>(null);
  const [printAllChecklists, setPrintAllChecklists] = useState(false);
  const [printWorkResultTarget, setPrintWorkResultTarget] = useState<WorkResultPrintTarget | null>(null);
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth() + 1;

  useEffect(() => {
    appStorage.setItem("pharmacy-app-selected-month", `${year}-${String(month).padStart(2, "0")}`);
  }, [year, month]);

  const [lists, setLists] = useLocalStorageState<EditableLists>("pharmacy-app-lists", {
    nightPharmacists: defaultNightPharmacists,
    nightStaffPositions: defaultNightStaffPositions,
    weekendStaff: defaultWeekendStaff,
    weekendPharmacists: defaultWeekendPharmacists
  });

  const initialEventDatesByMonth = useMemo(readLegacyEventDatesByMonth, []);
  const [eventDatesByMonth, setEventDatesByMonth] = useLocalStorageState<ScheduleEventDatesByMonth>(
    "pharmacy-app-event-dates-by-month",
    initialEventDatesByMonth
  );
  const eventDateMonthKey = `${year}-${String(month).padStart(2, "0")}`;
  const defaultEventDates = useMemo(() => buildDefaultScheduleEventDates(year, month), [month, year]);
  const eventDates = useMemo(
    () => ({ ...defaultEventDates, ...(eventDatesByMonth[eventDateMonthKey] ?? {}) }),
    [defaultEventDates, eventDateMonthKey, eventDatesByMonth]
  );

  function setEventDates(value: ScheduleEventDates) {
    setEventDatesByMonth((current) => ({ ...current, [eventDateMonthKey]: value }));
  }

  const [nightPharmacistTurnDate, setNightPharmacistTurnDate] = useLocalStorageState(
    "pharmacy-app-night-pharmacist-turn-date",
    DEFAULT_NIGHT_PHARMACIST_TURN_DATE
  );
  const [scheduleSubtitle, setScheduleSubtitle] = useLocalStorageState(
    "pharmacy-app-schedule-subtitle",
    "연차 2명"
  );
  const [staffAssignmentSubtitle, setStaffAssignmentSubtitle] = useLocalStorageState(
    "pharmacy-app-staff-assignment-subtitle",
    "연차 1명 반차 1명"
  );
  const [pharmacistAssignmentSubtitle, setPharmacistAssignmentSubtitle] = useLocalStorageState(
    "pharmacy-app-pharmacist-assignment-subtitle",
    "연차 2명"
  );
  const [scheduleCellEdits, setScheduleCellEdits] = useLocalStorageState<Record<string, string>>(
    "pharmacy-app-schedule-cell-edits",
    {}
  );
  const [manualResults, setWorkResultByMonth] = useLocalStorageState<WorkResultByMonth>(
    "pharmacy-app-work-result-by-month",
    {}
  );
  const [staffAnnualLeaveProfiles, setStaffAnnualLeaveProfiles] =
    useLocalStorageState<StaffAnnualLeaveProfiles>(
      "pharmacy-app-staff-annual-leave-profiles",
      {}
    );
  const [storedRequests, setPortalRequests] = useLocalStorageState<ScheduleChangeRequest[]>(
    "pharmacy-app-portal-requests",
    []
  );
  const [workConfirmations, setWorkConfirmations] = useLocalStorageState<
    Record<string, StaffWorkConfirmation>
  >("pharmacy-app-work-confirmations", {});
  const [staffEmailMappings, setStaffEmailMappings] = useLocalStorageState<
    Record<string, StaffEmailMapping>
  >("pharmacy-app-staff-email-mappings", {});
  const [pharmacistFinalizedByMonth, setPharmacistFinalizedByMonth] = useLocalStorageState<
    Record<string, boolean>
  >("pharmacy-app-pharmacist-result-finalized", {});
  const [localPortalApprovedMonths, setLocalPortalApprovedMonths] = useLocalStorageState<
    Record<string, boolean>
  >("pharmacy-app-portal-approved-months", {});
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [adminEmails, setAdminEmails] = useState<string[]>([]);
  const [authLoading, setAuthLoading] = useState(() => isFirebaseConfigured());
  const [publishedWorkResultMonths, setPublishedWorkResultMonths] = useState<
    Record<string, ReturnType<typeof buildStaffWorkResultSheet>>
  >({});
  const [publishedMonthsLoaded, setPublishedMonthsLoaded] = useState(false);
  const firebaseReady = isFirebaseConfigured();

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (!firebaseReady && event.key === "pharmacy-app-portal-requests" && event.newValue) {
        try {
          setPortalRequests(JSON.parse(event.newValue) as ScheduleChangeRequest[]);
        } catch {
          // ignore malformed storage
        }
      }
      if (event.key === "pharmacy-app-work-confirmations" && event.newValue) {
        try {
          setWorkConfirmations(
            JSON.parse(event.newValue) as Record<string, StaffWorkConfirmation>
          );
        } catch {
          // ignore malformed storage
        }
      }
      if (event.key === "pharmacy-app-staff-email-mappings" && event.newValue) {
        try {
          setStaffEmailMappings(
            JSON.parse(event.newValue) as Record<string, StaffEmailMapping>
          );
        } catch {
          // ignore malformed storage
        }
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [firebaseReady, setPortalRequests, setStaffEmailMappings, setWorkConfirmations]);

  useEffect(() => {
    if (!firebaseReady) {
      setAuthLoading(false);
      return;
    }
    const unsubAuth = subscribeAuthUser((user) => {
      setAuthUser(user);
      setAuthLoading(false);
    });
    return () => unsubAuth();
  }, [firebaseReady]);

  useEffect(() => {
    if (!firebaseReady || !authUser) {
      setAdminEmails([]);
      return;
    }
    const unsubAdmins = subscribeAdminEmails(setAdminEmails);
    const unsubConf = subscribeConfirmations((cloudConfirmations) => {
      setWorkConfirmations((current) => ({ ...current, ...cloudConfirmations }));
    });
    const unsubMappings = subscribeEmailMappings((cloudMappings) => {
      setStaffEmailMappings((current) => ({ ...current, ...cloudMappings }));
    });
    const unsubReqs = subscribePortalRequests((cloudReqs) => {
      setPortalRequests((current) => {
        const byId = new Map<string, ScheduleChangeRequest>();
        for (const item of current) if (!item.createdByUid && !item.createdByEmail) byId.set(item.id, item);
        for (const item of cloudReqs) byId.set(item.id, item);
        return Array.from(byId.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
      });
    });
    return () => {
      unsubAdmins();
      unsubConf();
      unsubMappings();
      unsubReqs();
    };
  }, [authUser, firebaseReady, setPortalRequests, setStaffEmailMappings, setWorkConfirmations]);

  const isAdminUser = Boolean(
    authUser && adminEmails.includes(normalizeEmail(authUser.email))
  );

  const [contacts, setContacts] = useState<Record<string, string>>({});
  useEffect(() => {
    setContacts({});
    if (!authUser || !firebaseReady) return;
    return subscribePortalContacts(authUser.uid, isAdminUser, setContacts);
  }, [authUser, firebaseReady, isAdminUser]);
  const portalRequests = useMemo(() => storedRequests.map(req =>
    contacts[req.id] ? { ...req, emergencyContact: contacts[req.id] } : req
  ), [storedRequests, contacts]);

  const pendingPortalRequests = useMemo(
    () => portalRequests.filter((req) => req.status === "pending"),
    [portalRequests]
  );
  const pendingApprovalCount = pendingPortalRequests.length;
  const knownPendingRequestIdsRef = useRef<Set<string> | null>(null);
  const acknowledgedAlertKeys = useAcknowledgedAlertKeys();

  useEffect(() => {
    if (isPortalActive) {
      knownPendingRequestIdsRef.current = null;
      return;
    }

    const currentIds = new Set(pendingPortalRequests.map((req) => req.id));
    if (knownPendingRequestIdsRef.current === null) {
      knownPendingRequestIdsRef.current = currentIds;
      return;
    }

    const newlyArrived = findNewlyArrivedPendingRequests(
      knownPendingRequestIdsRef.current,
      pendingPortalRequests
    );
    knownPendingRequestIdsRef.current = currentIds;

    if (newlyArrived.length > 0) {
      notifyNewApprovalRequests(newlyArrived, () => setActiveTab("workResult"));
    }
  }, [isPortalActive, pendingPortalRequests]);

  useEffect(() => {
    if (appStorage.getItem(nightPharmacistAugustRuleMigrationKey) === "applied") return;

    const usesLegacyOrder =
      lists.nightPharmacists.length === legacyNightPharmacistOrder.length &&
      lists.nightPharmacists.every((name, index) => name === legacyNightPharmacistOrder[index]);

    if (usesLegacyOrder) {
      setLists((current) => ({ ...current, nightPharmacists: defaultNightPharmacists }));
    }
    if (nightPharmacistTurnDate === "2026-09-21") {
      setNightPharmacistTurnDate(DEFAULT_NIGHT_PHARMACIST_TURN_DATE);
    }

    appStorage.setItem(nightPharmacistAugustRuleMigrationKey, "applied");
  }, [lists.nightPharmacists, nightPharmacistTurnDate, setLists, setNightPharmacistTurnDate]);

  useEffect(() => {
    if (appStorage.getItem(weekendStaffSeptemberRuleMigrationKey) === "applied") return;

    const usesLegacyOrder =
      lists.weekendStaff.length === legacyWeekendStaffOrder.length &&
      lists.weekendStaff.every((name, index) => name === legacyWeekendStaffOrder[index]);

    if (usesLegacyOrder) {
      setLists((current) => ({ ...current, weekendStaff: defaultWeekendStaff }));
    }

    appStorage.setItem(weekendStaffSeptemberRuleMigrationKey, "applied");
  }, [lists.weekendStaff, setLists]);

  // 퇴사·변경 직원(전다은→이진명, 신혜정→신혜경, 박지숙→박현미, 심관석→황경은) 1회 자동 현행화
  useEffect(() => {
    if (appStorage.getItem(staffRosterNov2026MigrationKey) === "applied") return;

    const nightRename: Record<string, string> = {
      전다은: "이진명",
      신혜정: "신혜경"
    };
    const dayRename: Record<string, string> = {
      박지숙: "박현미",
      심관석: "황경은"
    };

    const nextNight = lists.nightStaffPositions.map((pair) =>
      pair.map((name) => nightRename[name.trim()] ?? name)
    );
    const nextWeekend = lists.weekendStaff.map((name) => dayRename[name.trim()] ?? name);

    const changed =
      JSON.stringify(nextNight) !== JSON.stringify(lists.nightStaffPositions) ||
      JSON.stringify(nextWeekend) !== JSON.stringify(lists.weekendStaff);

    if (changed) {
      setLists((current) => ({
        ...current,
        nightStaffPositions: nextNight,
        weekendStaff: nextWeekend
      }));
    }

    appStorage.setItem(staffRosterNov2026MigrationKey, "applied");
  }, [lists.nightStaffPositions, lists.weekendStaff, setLists]);

  useEffect(() => {
    if (appStorage.getItem(weekendPharmacistSeptemberAnchorMigrationKey) === "applied") return;

    const usesLegacyOrder =
      lists.weekendPharmacists.length === legacyWeekendPharmacistOrder.length &&
      lists.weekendPharmacists.every((name, index) => name === legacyWeekendPharmacistOrder[index]);

    if (usesLegacyOrder) {
      setLists((current) => ({ ...current, weekendPharmacists: defaultWeekendPharmacists }));
    }

    appStorage.setItem(weekendPharmacistSeptemberAnchorMigrationKey, "applied");
  }, [lists.weekendPharmacists, setLists]);

  useEffect(() => {
    if (appStorage.getItem(weekendPharmacistKimGyeongwonRemovalMigrationKey) === "applied") return;

    const usesPreviousDefaultOrder =
      lists.weekendPharmacists.length === weekendPharmacistOrderWithKimGyeongwon.length &&
      lists.weekendPharmacists.every((name, index) => name === weekendPharmacistOrderWithKimGyeongwon[index]);

    if (usesPreviousDefaultOrder) {
      setLists((current) => ({ ...current, weekendPharmacists: defaultWeekendPharmacists }));
    }

    appStorage.setItem(weekendPharmacistKimGyeongwonRemovalMigrationKey, "applied");
  }, [lists.weekendPharmacists, setLists]);

  const [pharmacistCellEdits, setPharmacistCellEdits] = useLocalStorageState<Record<string, string>>(
    "pharmacy-app-pharmacist-assignment-edits",
    {}
  );
  const [staffCellEdits, setStaffCellEdits] = useLocalStorageState<Record<string, string>>(
    "pharmacy-app-staff-assignment-edits",
    {}
  );
  const [finalizedStaffAssignments, setFinalizedStaffAssignments] = useLocalStorageState<FinalizedStaffAssignments>(
    "pharmacy-app-staff-assignment-finalized",
    {}
  );

  useEffect(() => {
    if (appStorage.getItem(pharmacistParkHyunyoungRuleMigrationKey) === "applied") return;

    const resetKeys = new Set(
      ["early", "morningSupport", "morningMain", "lunchEarly", "lunchLate", "afternoonA", "afternoonB"].map(
        (key) => `park-hyunyoung:${key}`
      )
    );
    setPharmacistCellEdits((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !resetKeys.has(key)))
    );
    appStorage.setItem(pharmacistParkHyunyoungRuleMigrationKey, "applied");
  }, [setPharmacistCellEdits]);

  useEffect(() => {
    if (appStorage.getItem(pharmacistFixedLunchPairMigrationKey) === "applied") return;

    const resetKeys = new Set(["kim-jihye:lunchLate", "kim-yeonji:lunchLate"]);
    setPharmacistCellEdits((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !resetKeys.has(key)))
    );
    appStorage.setItem(pharmacistFixedLunchPairMigrationKey, "applied");
  }, [setPharmacistCellEdits]);

  useEffect(() => {
    if (appStorage.getItem(staffTaskDetailMigrationKey) === "applied") return;

    setStaffCellEdits((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([key, value]) => {
          const suffix = key.split(":").slice(-2).join(":");
          return legacyStaffTaskCellValues[suffix] !== value;
        })
      )
    );
    appStorage.setItem(staffTaskDetailMigrationKey, "applied");
  }, [setStaffCellEdits]);

  useEffect(() => {
    if (appStorage.getItem(staffHelperDuplicateCleanupMigrationKey) === "applied") return;

    setStaffCellEdits((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !/:5:helperName$/.test(key)))
    );
    appStorage.setItem(staffHelperDuplicateCleanupMigrationKey, "applied");
  }, [setStaffCellEdits]);

  const [assignmentNameLists, setAssignmentNameLists] = useLocalStorageState<AssignmentNameLists>(
    "pharmacy-app-assignment-name-lists",
    {
      staffTimeNames: defaultStaffTimeNames,
      staffEarlyNames: defaultStaffEarlyNames,
      pharmacistNames: defaultPharmacistNameList,
      allDayFixedPharmacistNames: defaultAllDayFixedPharmacistNames,
      morningFixedPharmacistNames: defaultMorningFixedPharmacistNames,
      afternoonFixedPharmacistNames: defaultAfternoonFixedPharmacistNames,
      allDayRotatingPharmacistNames: defaultAllDayRotatingPharmacistNames.filter((name) => !name.startsWith("박현영")),
      morningRotatingPharmacistNames: defaultMorningRotatingGroupNames,
      afternoonRotatingPharmacistNames: defaultAfternoonRotatingGroupNames
    }
  );
  const [pharmacistNameChanges, setPharmacistNameChanges] = useLocalStorageState<Record<string, string[]>>(
    "pharmacy-app-pharmacist-name-changes",
    {}
  );
  const [pharmacistOctoberRotationBaseline, setPharmacistOctoberRotationBaseline] = useLocalStorageState<PharmacistAssignmentBaseline>(
    "pharmacy-app-pharmacist-october-2026-rotation-baseline",
    {}
  );
  const [finalizedPharmacistAssignments, setFinalizedPharmacistAssignments] = useLocalStorageState<
    Record<string, PharmacistAssignmentBaseline>
  >("pharmacy-app-pharmacist-assignment-finalized", {});
  const [anticancerSubPeriods, setAnticancerSubPeriods] = useLocalStorageState<AnticancerSubPeriod[]>(
    "pharmacy-app-anticancer-sub-periods",
    [
      { name: "오아라", startYear: 2026, startMonth: 7 },
      { name: "김수빈", startYear: 2026, startMonth: 10 }
    ]
  );
  const [mergeBlankPharmacistCells, setMergeBlankPharmacistCells] = useLocalStorageState(
    "pharmacy-app-pharmacist-merge-blank-cells",
    true
  );

  useEffect(() => {
    if (appStorage.getItem(pharmacistHalfDayGroupMigrationKey) === "applied") return;

    setAssignmentNameLists((current) => {
      if (Array.isArray(current.allDayFixedPharmacistNames)) return current;
      const previousFixed = current.fixedPharmacistNames ?? defaultFixedWorkPharmacistNames;
      const previousRotating = current.rotatingPharmacistNames ?? defaultAllDayRotatingPharmacistNames;
      const allDayFixed =
        previousFixed.length === legacyPharmacistFixedWorkGroup.length &&
        previousFixed.every((name, index) => name === legacyPharmacistFixedWorkGroup[index]) &&
        appStorage.getItem(pharmacistFixedWorkGroupMigrationKey) !== "applied"
          ? defaultAllDayFixedPharmacistNames
          : previousFixed;
      const allDayRotating =
        previousRotating.length === legacyPharmacistRotatingGroup.length &&
        previousRotating.every((name, index) => name === legacyPharmacistRotatingGroup[index])
          ? defaultAllDayRotatingPharmacistNames
          : previousRotating;
      return {
        ...current,
        allDayFixedPharmacistNames: allDayFixed,
        morningFixedPharmacistNames: defaultMorningFixedPharmacistNames,
        afternoonFixedPharmacistNames: defaultAfternoonFixedPharmacistNames,
        allDayRotatingPharmacistNames: allDayRotating.filter((name) => !name.startsWith("박현영")),
        morningRotatingPharmacistNames: defaultMorningRotatingGroupNames,
        afternoonRotatingPharmacistNames: defaultAfternoonRotatingGroupNames
      };
    });
    appStorage.setItem(pharmacistHalfDayGroupMigrationKey, "applied");
  }, [setAssignmentNameLists]);

  useEffect(() => {
    if (appStorage.getItem(staffAssignmentAugustRuleMigrationKey) === "applied") return;

    const usesLegacyTimeOrder =
      assignmentNameLists.staffTimeNames.length === legacyStaffTimeNameOrder.length &&
      assignmentNameLists.staffTimeNames.every((name, index) => name === legacyStaffTimeNameOrder[index]);
    const usesLegacyEarlyOrder =
      assignmentNameLists.staffEarlyNames.length === legacyStaffEarlyNameOrder.length &&
      assignmentNameLists.staffEarlyNames.every((name, index) => name === legacyStaffEarlyNameOrder[index]);

    if (usesLegacyTimeOrder || usesLegacyEarlyOrder) {
      setAssignmentNameLists((current) => ({
        ...current,
        staffTimeNames: usesLegacyTimeOrder ? defaultStaffTimeNames : current.staffTimeNames,
        staffEarlyNames: usesLegacyEarlyOrder ? defaultStaffEarlyNames : current.staffEarlyNames
      }));
    }

    appStorage.setItem(staffAssignmentAugustRuleMigrationKey, "applied");
  }, [assignmentNameLists.staffEarlyNames, assignmentNameLists.staffTimeNames, setAssignmentNameLists]);

  useEffect(() => {
    if (appStorage.getItem(staffEarlyAssignmentOrderMigrationKey) === "applied") return;

    const usesLegacyEarlyAssignmentOrder =
      assignmentNameLists.staffEarlyNames.length === legacyStaffEarlyAssignmentOrder.length &&
      assignmentNameLists.staffEarlyNames.every((name, index) => name === legacyStaffEarlyAssignmentOrder[index]);

    if (usesLegacyEarlyAssignmentOrder) {
      setAssignmentNameLists((current) => ({
        ...current,
        staffEarlyNames: defaultStaffEarlyNames
      }));
    }

    appStorage.setItem(staffEarlyAssignmentOrderMigrationKey, "applied");
  }, [assignmentNameLists.staffEarlyNames, setAssignmentNameLists]);

  useEffect(() => {
    if (appStorage.getItem(staffTimeAssignmentOrderMigrationKey) === "applied") return;

    const usesLegacyTimeAssignmentOrder =
      assignmentNameLists.staffTimeNames.length === legacyStaffTimeNameOrder.length &&
      assignmentNameLists.staffTimeNames.every((name, index) => name === legacyStaffTimeNameOrder[index]);

    if (usesLegacyTimeAssignmentOrder) {
      setAssignmentNameLists((current) => ({
        ...current,
        staffTimeNames: defaultStaffTimeNames
      }));
    }

    appStorage.setItem(staffTimeAssignmentOrderMigrationKey, "applied");
  }, [assignmentNameLists.staffTimeNames, setAssignmentNameLists]);

  const octoberPharmacistAssignmentOptions = {
    pharmacistNames: effectivePharmacistNames(defaultPharmacistNameList, pharmacistNameChanges, 2026, 10),
    allDayFixedNames: assignmentNameLists.allDayFixedPharmacistNames,
    morningFixedNames: assignmentNameLists.morningFixedPharmacistNames,
    afternoonFixedNames: assignmentNameLists.afternoonFixedPharmacistNames,
    allDayRotatingNames: assignmentNameLists.allDayRotatingPharmacistNames,
    morningRotatingNames: assignmentNameLists.morningRotatingPharmacistNames,
    afternoonRotatingNames: assignmentNameLists.afternoonRotatingPharmacistNames,
    anticancerSubNames: activeAnticancerSubNames(anticancerSubPeriods, 2026, 10)
  };

  useEffect(() => {
    const groupsReady =
      Array.isArray(assignmentNameLists.allDayFixedPharmacistNames) &&
      Array.isArray(assignmentNameLists.allDayRotatingPharmacistNames);
    if (!groupsReady) return;
    if (
      appStorage.getItem(pharmacistOctoberRotationBaselineMigrationKey) === "applied" &&
      Object.keys(pharmacistOctoberRotationBaseline).length > 0
    ) return;

    const octoberAssignment = buildPharmacistAssignment(2026, 10, octoberPharmacistAssignmentOptions);
    const baseline = capturePharmacistAssignmentSnapshot(2026, 10, octoberAssignment, pharmacistCellEdits);
    setPharmacistOctoberRotationBaseline(baseline);
    appStorage.setItem(pharmacistOctoberRotationBaselineMigrationKey, "applied");
  }, [
    anticancerSubPeriods,
    assignmentNameLists.allDayFixedPharmacistNames,
    assignmentNameLists.afternoonFixedPharmacistNames,
    assignmentNameLists.afternoonRotatingPharmacistNames,
    assignmentNameLists.morningFixedPharmacistNames,
    assignmentNameLists.morningRotatingPharmacistNames,
    assignmentNameLists.allDayRotatingPharmacistNames,
    pharmacistCellEdits,
    pharmacistNameChanges,
    pharmacistOctoberRotationBaseline,
    setPharmacistOctoberRotationBaseline
  ]);

  const schedule = useMemo(
    () => {
      const generatedSchedule = buildMonthSchedule(year, month, {
        eventDates,
        nightPharmacists: lists.nightPharmacists,
        nightPharmacistTurnDate,
        nightStaffPositions: lists.nightStaffPositions,
        weekendStaff: lists.weekendStaff,
        weekendPharmacists: lists.weekendPharmacists
      });
      return applyScheduleDutyEditContinuations(generatedSchedule, scheduleCellEdits, {
        weekendStaff: lists.weekendStaff,
        weekendPharmacists: lists.weekendPharmacists
      });
    },
    [eventDates, lists, month, nightPharmacistTurnDate, scheduleCellEdits, year]
  );

  const calendarEvents: CalendarEvent[] = schedule.events;
  const calendarCells = buildMonthDays(year, month, calendarEvents);
  const staffRotationOptions = {
    timeNames: assignmentNameLists.staffTimeNames,
    earlyNames: assignmentNameLists.staffEarlyNames
  };
  const staffAnchor = latestStaffAssignmentAnchor(finalizedStaffAssignments, year, month);
  const generatedStaffAssignments = staffAnchor
    ? rotateFinalizedStaffAssignments(staffAnchor, year, month)
    : rotateStaffAssignments(staffAssignmentTemplate, staffAssignmentMonthOffset(year, month), staffRotationOptions);
  const staffAssignments = resolveStaffAssignmentEdits(
    generatedStaffAssignments,
    staffCellEdits,
    year,
    month,
    assignmentNameLists.staffEarlyNames,
    staffAnchor
  );
  const pharmacistAssignment = useMemo(
    () => buildPharmacistAssignment(year, month, {
      pharmacistNames: effectivePharmacistNames(defaultPharmacistNameList, pharmacistNameChanges, year, month),
      allDayFixedNames: assignmentNameLists.allDayFixedPharmacistNames,
      morningFixedNames: assignmentNameLists.morningFixedPharmacistNames,
      afternoonFixedNames: assignmentNameLists.afternoonFixedPharmacistNames,
      allDayRotatingNames: assignmentNameLists.allDayRotatingPharmacistNames,
      morningRotatingNames: assignmentNameLists.morningRotatingPharmacistNames,
      afternoonRotatingNames: assignmentNameLists.afternoonRotatingPharmacistNames,
      anticancerSubNames: activeAnticancerSubNames(anticancerSubPeriods, year, month),
      rotationAnchor: latestPharmacistRotationAnchor(
        finalizedPharmacistAssignments,
        pharmacistOctoberRotationBaseline,
        year,
        month
      )
    }),
    [
      assignmentNameLists.allDayFixedPharmacistNames,
      assignmentNameLists.morningFixedPharmacistNames,
      assignmentNameLists.afternoonFixedPharmacistNames,
      assignmentNameLists.allDayRotatingPharmacistNames,
      assignmentNameLists.morningRotatingPharmacistNames,
      assignmentNameLists.afternoonRotatingPharmacistNames,
      anticancerSubPeriods,
      finalizedPharmacistAssignments,
      pharmacistOctoberRotationBaseline,
      pharmacistNameChanges,
      month,
      year
    ]
  );

  function updatePharmacistCell(
    rowId: string,
    columnKey: PharmacistAssignmentColumnKey,
    value: string
  ) {
    setPharmacistCellEdits((current) => ({
      ...current,
      [pharmacistMonthlyEditKey(year, month, rowId, columnKey)]: value
    }));
  }

  function finalizePharmacistAssignment() {
    setFinalizedPharmacistAssignments((current) => ({
      ...current,
      [pharmacistAssignmentMonthKey(year, month)]: capturePharmacistAssignmentSnapshot(
        year,
        month,
        pharmacistAssignment,
        pharmacistCellEdits
      )
    }));
  }

  function resetFinalizedPharmacistAssignment() {
    const monthKey = pharmacistAssignmentMonthKey(year, month);
    setFinalizedPharmacistAssignments((current) => {
      const next = { ...current };
      delete next[monthKey];
      return next;
    });
  }

  function finalizeStaffAssignment() {
    setFinalizedStaffAssignments((current) => ({
      ...current,
      [assignmentMonthKey(year, month)]: staffAssignments.map((row) => ({ ...row }))
    }));
  }

  const currentWorkResultMonthKey = workResultMonthKey(year, month);
  // 수기 입력은 별도로 보존하고 이전 달 이월·연차에도 같은 순서로 승인 내역을 적용한다.
  const workResultByMonth = useMemo(() => {
    const results = { ...manualResults };
    const groups = new Map<string, ScheduleChangeRequest[]>();
    for (const req of storedRequests) {
      if (req.status !== "approved" || req.group !== "staff") continue;
      const group = groups.get(req.monthKey) ?? [];
      group.push(req);
      groups.set(req.monthKey, group);
    }
    for (const [key, requests] of groups) {
      const [y, m] = key.split("-").map(Number);
      const published = isPortalActive ? publishedWorkResultMonths[key] : undefined;
      const baseSchedule = published?.publishedSchedule ?? (key === currentWorkResultMonthKey ? schedule :
        applyScheduleDutyEditContinuations(buildMonthSchedule(y, m, {
          ...lists, nightPharmacistTurnDate
        }), scheduleCellEdits, lists));
      results[key] = applyApprovedRequestsToMonthEdits(
        manualResults[key] ?? { cells: {}, nightOverrides: {} }, requests, key,
        baseSchedule, published?.publishedScheduleCellEdits ?? scheduleCellEdits
      );
    }
    return results;
  }, [manualResults, storedRequests, isPortalActive, publishedWorkResultMonths, currentWorkResultMonthKey,
    schedule, scheduleCellEdits, lists, nightPharmacistTurnDate]);

  const currentMonthWorkResultEdits: MonthWorkResultEdits = useMemo(
    () =>
      workResultByMonth[currentWorkResultMonthKey] ?? {
        cells: {},
        nightOverrides: {},
        note: "",
        finalized: false
      },
    [currentWorkResultMonthKey, workResultByMonth]
  );

  const mergedStaffLeaveProfiles = useMemo(
    () => mergeWithDefaultLeaveProfiles(staffAnnualLeaveProfiles),
    [staffAnnualLeaveProfiles]
  );

  const prevCarryoverByMemberId = useMemo(
    () =>
      resolveNightPrevCarryoverChain({
        targetYear: year,
        targetMonth: month,
        buildScheduleForMonth: (targetY, targetM) =>
          buildMonthSchedule(targetY, targetM, {
            nightPharmacists: lists.nightPharmacists,
            nightPharmacistTurnDate,
            nightStaffPositions: lists.nightStaffPositions,
            weekendStaff: lists.weekendStaff,
            weekendPharmacists: lists.weekendPharmacists
          }),
        scheduleCellEdits,
        nightStaffPositions: lists.nightStaffPositions,
        weekendStaff: lists.weekendStaff,
        workResultByMonth,
        profiles: mergedStaffLeaveProfiles
      }),
    [
      lists.nightPharmacists,
      lists.nightStaffPositions,
      lists.weekendPharmacists,
      lists.weekendStaff,
      mergedStaffLeaveProfiles,
      month,
      nightPharmacistTurnDate,
      scheduleCellEdits,
      workResultByMonth,
      year
    ]
  );

  const approvedRequestIds = useMemo(() => storedRequests.filter(req =>
    req.monthKey === currentWorkResultMonthKey && req.group === "staff" && req.status === "approved"
  ).map(req => req.id).sort(), [storedRequests, currentWorkResultMonthKey]);

  const staffWorkResultSheet = useMemo(
    () =>
      buildStaffWorkResultSheet({
        schedule,
        scheduleCellEdits,
        nightStaffPositions: lists.nightStaffPositions,
        weekendStaff: lists.weekendStaff,
        monthEdits: currentMonthWorkResultEdits,
        approvedRequestIds,
        prevCarryoverByMemberId,
        profiles: mergedStaffLeaveProfiles
      }),
    [
      currentMonthWorkResultEdits,
      approvedRequestIds,
      lists.nightStaffPositions,
      lists.weekendStaff,
      mergedStaffLeaveProfiles,
      prevCarryoverByMemberId,
      schedule,
      scheduleCellEdits
    ]
  );

  useEffect(() => {
    if (isPortalActive || !currentMonthWorkResultEdits.managerApproved || staffWorkResultSheet.managerApproved) return;
    setWorkResultByMonth(current => {
      const saved = current[currentWorkResultMonthKey];
      if (!saved?.managerApproved || saved.managerApprovedAt !== currentMonthWorkResultEdits.managerApprovedAt) return current;
      return { ...current, [currentWorkResultMonthKey]: {
        ...saved, finalized: false, managerApproved: false, managerApprovedAt: undefined, approvalContent: undefined
      } };
    });
  }, [isPortalActive, currentMonthWorkResultEdits, currentWorkResultMonthKey, staffWorkResultSheet, setWorkResultByMonth]);

  const staffAnnualLeaveRows = useMemo(
    () =>
      buildAnnualLeaveRows({
        sheet: staffWorkResultSheet,
        profiles: mergedStaffLeaveProfiles,
        workResultByMonth
      }),
    [mergedStaffLeaveProfiles, staffWorkResultSheet, workResultByMonth]
  );

  const unacknowledgedMilestoneCount = useMemo(() => {
    const milestoneRows = staffAnnualLeaveRows.filter((row) => Boolean(row.milestoneAlert));
    const alertKey = buildMilestoneAlertKey(milestoneRows);
    if (!alertKey || acknowledgedAlertKeys.includes(alertKey)) return 0;
    return milestoneRows.length;
  }, [acknowledgedAlertKeys, staffAnnualLeaveRows]);

  const totalTaskbarAlertCount = pendingApprovalCount + unacknowledgedMilestoneCount;

  useEffect(() => {
    if (isPortalActive) {
      void syncTaskbarApprovalBadge(0);
      return;
    }
    void syncTaskbarApprovalBadge(totalTaskbarAlertCount);
  }, [isPortalActive, totalTaskbarAlertCount]);

  useEffect(() => {
    return () => {
      void syncTaskbarApprovalBadge(0);
    };
  }, []);

  const publishedPortalSheet = publishedWorkResultMonths[currentWorkResultMonthKey] ?? null;

  const portalScheduleState = useMemo(
    () =>
      resolvePortalSchedule({
        localSchedule: schedule,
        localScheduleCellEdits: scheduleCellEdits,
        localScheduleSubtitle: scheduleSubtitle,
        publishedSheet: publishedPortalSheet,
        requests: portalRequests
      }),
    [portalRequests, publishedPortalSheet, schedule, scheduleCellEdits, scheduleSubtitle]
  );

  const portalWorkResultSheet = useMemo(
    () =>
      publishedPortalSheet
        ? applyApprovedRequestsToSheet(
            publishedPortalSheet,
            portalRequests,
            portalScheduleState.schedule,
            portalScheduleState.scheduleCellEdits
          )
        : staffWorkResultSheet,
    [portalRequests, portalScheduleState, publishedPortalSheet, staffWorkResultSheet]
  );

  const approvedPortalMonthKeys = useMemo(() => {
    if (firebaseReady) {
      return Object.entries(publishedWorkResultMonths)
        .filter(([, sheet]) => sheet.portalApproved === true)
        .map(([key]) => key);
    }
    return Object.entries(localPortalApprovedMonths)
      .filter(([, approved]) => approved === true)
      .map(([key]) => key);
  }, [firebaseReady, localPortalApprovedMonths, publishedWorkResultMonths]);

  const effectivePortalSheetsByMonth = useMemo(() => {
    const map: Record<string, ReturnType<typeof buildStaffWorkResultSheet> | undefined> = {};
    for (const [mKey, sheet] of Object.entries(publishedWorkResultMonths)) {
      if (mKey === currentWorkResultMonthKey) {
        map[mKey] = portalWorkResultSheet;
      } else if (sheet.publishedSchedule) {
        map[mKey] = applyApprovedRequestsToSheet(
          sheet,
          portalRequests,
          sheet.publishedSchedule,
          sheet.publishedScheduleCellEdits
        );
      } else {
        map[mKey] = sheet;
      }
    }
    if (!map[currentWorkResultMonthKey]) {
      map[currentWorkResultMonthKey] = staffWorkResultSheet;
    }
    return map;
  }, [
    currentWorkResultMonthKey,
    portalRequests,
    portalWorkResultSheet,
    publishedWorkResultMonths,
    staffWorkResultSheet
  ]);

  const visiblePortalMonths = useMemo(
    () =>
      resolveVisiblePortalMonths({
        approvedMonthKeys: approvedPortalMonthKeys,
        sheetsByMonth: effectivePortalSheetsByMonth,
        confirmations: workConfirmations
      }),
    [approvedPortalMonthKeys, effectivePortalSheetsByMonth, workConfirmations]
  );

  const isCurrentMonthPortalApproved = firebaseReady
    ? Boolean(publishedWorkResultMonths[currentWorkResultMonthKey]?.portalApproved)
    : Boolean(localPortalApprovedMonths[currentWorkResultMonthKey]);

  const isCurrentMonthPortalAutoHidden =
    isCurrentMonthPortalApproved &&
    shouldAutoHidePortalMonth({
      monthKey: currentWorkResultMonthKey,
      sheet: effectivePortalSheetsByMonth[currentWorkResultMonthKey] ?? staffWorkResultSheet,
      confirmations: workConfirmations
    });
  const portalAnnualLeaveRows = useMemo(() => {
    const publishedRows = publishedPortalSheet?.publishedLeaveRows;
    if (publishedRows && publishedRows.length > 0) {
      const currentRowsById = new Map(
        portalWorkResultSheet.rows.map((row) => [row.member.id, row])
      );
      return publishedRows.map((leaveRow) => {
        if (leaveRow.isNight || leaveRow.remainingDays === null || leaveRow.currentMonthUsedDays === null) {
          return leaveRow;
        }
        const liveRow = currentRowsById.get(leaveRow.member.id);
        if (!liveRow) return leaveRow;
        const liveUsed = liveRow.summary.annual + liveRow.summary.half * 0.5;
        const delta = liveUsed - leaveRow.currentMonthUsedDays;
        if (delta === 0) return leaveRow;
        return {
          ...leaveRow,
          currentMonthUsedDays: liveUsed,
          remainingDays: Number((leaveRow.remainingDays - delta).toFixed(1))
        };
      });
    }
    return buildAnnualLeaveRows({
      sheet: portalWorkResultSheet,
      profiles: mergedStaffLeaveProfiles,
      workResultByMonth
    });
  }, [
    mergedStaffLeaveProfiles,
    portalWorkResultSheet,
    publishedPortalSheet,
    workResultByMonth
  ]);

  const dailyScheduleOverlay = useMemo(
    () =>
      buildDailyPortalOverlay(
        schedule,
        staffWorkResultSheet,
        portalRequests,
        scheduleCellEdits
      ),
    [portalRequests, schedule, scheduleCellEdits, staffWorkResultSheet]
  );

  function updateCurrentMonthWorkResultEdits(
    updater: (current: MonthWorkResultEdits) => MonthWorkResultEdits
  ) {
    setWorkResultByMonth((current) => {
      const existing = current[currentWorkResultMonthKey] ?? {
        cells: {},
        nightOverrides: {},
        note: "",
        finalized: false
      };
      return {
        ...current,
        [currentWorkResultMonthKey]: updater(existing)
      };
    });
  }

  function printWorkResult(target: WorkResultPrintTarget) {
    setPrintWorkResultTarget(target);
    setPrintOrientation("landscape");
    window.setTimeout(() => window.print(), 50);
  }

  useEffect(() => {
    if (!firebaseReady || !authUser) {
      setPublishedWorkResultMonths({});
      setPublishedMonthsLoaded(false);
      return;
    }
    return subscribePublishedWorkResultMonths((next) => {
      setPublishedWorkResultMonths(next);
      setPublishedMonthsLoaded(true);
    });
  }, [authUser, firebaseReady]);

  useEffect(() => {
    if (!isPortalActive) return;
    if (firebaseReady && (!authUser || !publishedMonthsLoaded)) return;
    if (visiblePortalMonths.length === 0) return;
    if (!visiblePortalMonths.includes(currentWorkResultMonthKey)) {
      const fallback = pickDefaultPortalMonth(visiblePortalMonths);
      if (fallback) {
        const [y, m] = fallback.split("-").map(Number);
        setSelectedDate(new Date(y, m - 1, 1));
      }
    }
  }, [
    authUser,
    currentWorkResultMonthKey,
    firebaseReady,
    isPortalActive,
    publishedMonthsLoaded,
    visiblePortalMonths
  ]);

  async function handleSubmitPortalRequest(request: ScheduleChangeRequest) {
    const enrichedRequest = authUser
      ? { ...request, createdByEmail: normalizeEmail(authUser.email), createdByUid: authUser.uid }
      : request;
    if (firebaseReady && !authUser) throw new Error("로그인 후 다시 시도해 주세요.");
    const result = firebaseReady
      ? await writePortalRequestToCloud(enrichedRequest, "submit", portalScheduleState.schedule,
          portalWorkResultSheet, portalScheduleState.scheduleCellEdits)
      : preparePortalSubmission(enrichedRequest, portalRequests, schedule, staffWorkResultSheet, scheduleCellEdits);
    const { emergencyContact, ...saved } = result.request;
    setPortalRequests(current => result.withdraw
      ? current.filter(item => item.id !== result.withdraw)
      : [firebaseReady ? saved : result.request, ...current.filter(item => item.id !== saved.id)]);
    return result.withdraw ? "withdrawn" : result.request.status;
  }

  async function handleSignInGoogle() {
    await signInWithGoogle();
  }

  async function handleSignOutGoogle() {
    await signOutGoogle();
  }

  async function handleBindEmailMapping(mapping: StaffEmailMapping) {
    const emailKey = normalizeEmail(mapping.email);
    const normalized: StaffEmailMapping = { ...mapping, email: emailKey };
    if (firebaseReady && authUser) {
      await writeEmailMappingToCloud(normalized);
    }
    setStaffEmailMappings((current) => ({ ...current, [emailKey]: normalized }));
  }

  async function handleAdminUpdateEmailMapping(
    memberId: string,
    memberName: string,
    role: "N" | "D",
    nextEmailRaw: string
  ) {
    const nextEmail = normalizeEmail(nextEmailRaw);
    const prevEmails = Object.values(staffEmailMappings)
      .filter((m) => m.memberId === memberId && m.email !== nextEmail)
      .map((m) => m.email);

    setStaffEmailMappings((current) => {
      const next = { ...current };
      for (const oldEmail of prevEmails) delete next[oldEmail];
      if (nextEmail) {
        next[nextEmail] = {
          email: nextEmail,
          memberId,
          memberName,
          role,
          linkedAt: new Date().toISOString(),
          linkedByUid: authUser?.uid
        };
      }
      return next;
    });

    if (firebaseReady && authUser) {
      for (const oldEmail of prevEmails) {
        await deleteEmailMappingFromCloud(oldEmail);
      }
      if (nextEmail) {
        await writeEmailMappingToCloud({
          email: nextEmail,
          memberId,
          memberName,
          role,
          linkedAt: new Date().toISOString(),
          linkedByUid: authUser.uid
        });
      }
    }
  }

  async function handleConfirmWorkRow(confirmation: StaffWorkConfirmation) {
    if (firebaseReady && authUser) await writeConfirmationToCloud(confirmation);
    setWorkConfirmations((current) => ({ ...current, [confirmation.id]: confirmation }));
  }

  function buildPublishRosterPayload() {
    const publishedNightStaffNames = normalizeNightStaffPositions(lists.nightStaffPositions)
      .flat()
      .filter(Boolean);
    const publishedDayStaffNames = lists.weekendStaff.map((n) => n.trim()).filter(Boolean);
    const publishedPharmacistNames = Array.from(
      new Set([...lists.nightPharmacists, ...lists.weekendPharmacists].map((n) => n.trim()).filter(Boolean))
    );
    return {
      publishedLeaveRows: staffAnnualLeaveRows,
      publishedNightStaffNames,
      publishedDayStaffNames,
      publishedPharmacistNames
    };
  }

  async function pruneRemovedStaffEmailMappings() {
    if (!firebaseReady || !authUser || !isAdminUser) return;
    const activeIds = new Set(staffWorkResultSheet.rows.map((row) => row.member.id));
    if (activeIds.size === 0) return;
    const orphanedEmails = Object.values(staffEmailMappings)
      .filter((mapping) => !activeIds.has(mapping.memberId))
      .map((mapping) => mapping.email);
    if (orphanedEmails.length === 0) return;
    for (const email of orphanedEmails) {
      await deleteEmailMappingFromCloud(email);
    }
    setStaffEmailMappings((current) => {
      const next = { ...current };
      for (const email of orphanedEmails) delete next[email];
      return next;
    });
  }

  async function handlePublishMonthToCloud() {
    if (!firebaseReady || !authUser) return;
    const existingCloud = publishedWorkResultMonths[currentWorkResultMonthKey];
    await publishWorkResultMonthToCloud(
      currentWorkResultMonthKey,
      {
        ...staffWorkResultSheet,
        ...buildPublishRosterPayload(),
        publishedBaseCells: manualResults[currentWorkResultMonthKey]?.cells,
        publishedSchedule: schedule,
        publishedScheduleCellEdits: extractMonthScheduleCellEdits(
          scheduleCellEdits,
          currentWorkResultMonthKey
        ),
        publishedScheduleSubtitle: scheduleSubtitle,
        portalApproved: existingCloud?.portalApproved,
        portalApprovedAt: existingCloud?.portalApprovedAt
      },
      authUser.email
    );
    await pruneRemovedStaffEmailMappings();
  }

  async function handleTogglePortalMonthApproval(nextApproved: boolean) {
    if (!firebaseReady) {
      setLocalPortalApprovedMonths(current => ({ ...current, [currentWorkResultMonthKey]: nextApproved }));
      return;
    }
    if (!authUser) throw new Error("관리자로 로그인해 주세요.");
    await publishWorkResultMonthToCloud(
      currentWorkResultMonthKey,
      {
        ...staffWorkResultSheet,
        ...buildPublishRosterPayload(),
        publishedBaseCells: manualResults[currentWorkResultMonthKey]?.cells,
        publishedSchedule: schedule,
        publishedScheduleCellEdits: extractMonthScheduleCellEdits(
          scheduleCellEdits,
          currentWorkResultMonthKey
        ),
        publishedScheduleSubtitle: scheduleSubtitle,
        portalApproved: nextApproved,
        portalApprovedAt: nextApproved ? new Date().toISOString() : undefined
      },
      authUser.email
    );
    if (nextApproved) {
      await pruneRemovedStaffEmailMappings();
    }
  }

  function handleImportPortalRequest(request: ScheduleChangeRequest) {
    setPortalRequests((current) => {
      if (current.some((item) => item.id === request.id)) return current;
      return [request, ...current];
    });
  }

  async function decidePortalRequest(requestId: string, status: "approved" | "rejected", approvedByName?: string) {
    const target = storedRequests.find(item => item.id === requestId);
    if (!target || target.status !== "pending") throw new Error("이미 처리된 신청입니다.");
    const updated: ScheduleChangeRequest = {
      ...target, status, decidedAt: new Date().toISOString(),
      approvedByName: status === "approved" ? approvedByName || authUser?.displayName || "관리자" : undefined
    };
    if (firebaseReady && (target.createdByUid || target.createdByEmail)) {
      if (!authUser) throw new Error("로그인 후 다시 시도해 주세요.");
      // 게시본은 원본으로 유지하고 모든 기기에서 동일한 승인 이력을 겹쳐 반영한다.
      await writePortalRequestToCloud(updated, "decide", schedule, staffWorkResultSheet, scheduleCellEdits);
    } else if (status === "approved") {
      checkDutyRequest(updated, schedule, portalRequests, scheduleCellEdits);
    }
    setPortalRequests(current => current.map(item => item.id === requestId ? updated : item));
  }

  function handleApprovePortalRequest(request: ScheduleChangeRequest, approvedByName?: string) {
    return decidePortalRequest(request.id, "approved", approvedByName);
  }

  function handleRejectPortalRequest(requestId: string) {
    return decidePortalRequest(requestId, "rejected");
  }

  function moveMonth(direction: -1 | 1) {
    setSelectedDate(new Date(year, month - 1 + direction, 1));
  }

  function movePortalMonth(direction: -1 | 1) {
    if (visiblePortalMonths.length === 0) return;
    const currentIdx = visiblePortalMonths.indexOf(currentWorkResultMonthKey);
    const nextIdx =
      currentIdx === -1
        ? direction > 0
          ? 0
          : visiblePortalMonths.length - 1
        : currentIdx + direction;
    const targetKey = visiblePortalMonths[nextIdx];
    if (!targetKey) return;
    const [y, m] = targetKey.split("-").map(Number);
    setSelectedDate(new Date(y, m - 1, 1));
  }

  function printCurrent(orientation: PrintOrientation = printOrientation) {
    setPrintSchedule(true);
    setPrintOrientation(orientation);
    window.setTimeout(() => window.print(), 50);
  }

  function printCalendarOnly() {
    setPrintCalendar(true);
    printCurrent("landscape");
  }

  function printAllDocuments(mode: DocumentPrintMode) {
    setPrintAllDocumentsMode(mode);
    setPrintOrientation(mode === "portrait" ? "portrait" : "landscape");
    window.setTimeout(() => window.print(), 50);
  }

  function printAllChecklistPages() {
    setPrintAllChecklists(true);
    setPrintOrientation("portrait");
    window.setTimeout(() => window.print(), 50);
  }

  useEffect(() => {
    const finishPrinting = () => {
      setPrintCalendar(false);
      setPrintSchedule(false);
      setPrintAllDocumentsMode(null);
      setPrintAllChecklists(false);
      setPrintWorkResultTarget(null);
    };
    window.addEventListener("afterprint", finishPrinting);
    return () => window.removeEventListener("afterprint", finishPrinting);
  }, []);

  if (isPortalActive) {
    const nightStaffNames =
      publishedPortalSheet?.publishedNightStaffNames?.length
        ? publishedPortalSheet.publishedNightStaffNames
        : publishedPortalSheet
          ? publishedPortalSheet.rows.filter((r) => r.member.role === "N").map((r) => r.member.name)
          : lists.nightStaffPositions.flat().filter(Boolean);
    const dayStaffNames =
      publishedPortalSheet?.publishedDayStaffNames?.length
        ? publishedPortalSheet.publishedDayStaffNames
        : publishedPortalSheet
          ? publishedPortalSheet.rows.filter((r) => r.member.role === "D").map((r) => r.member.name)
          : lists.weekendStaff;
    const allPharmacistNames =
      publishedPortalSheet?.publishedPharmacistNames?.length
        ? publishedPortalSheet.publishedPharmacistNames
        : publishedPortalSheet?.publishedSchedule
          ? Array.from(
              new Set(
                publishedPortalSheet.publishedSchedule.days.flatMap((d) => [
                  ...d.nightPharmacists,
                  ...d.dayPharmacists
                ]).filter(Boolean)
              )
            )
          : Array.from(new Set([...lists.nightPharmacists, ...lists.weekendPharmacists]));
    return (
      <SchedulePortalView
        schedule={portalScheduleState.schedule}
        scheduleSubtitle={portalScheduleState.scheduleSubtitle}
        scheduleCellEdits={portalScheduleState.scheduleCellEdits}
        workResultSheet={portalWorkResultSheet}
        leaveRows={portalAnnualLeaveRows}
        nightStaffNames={nightStaffNames}
        dayStaffNames={dayStaffNames}
        pharmacistNames={allPharmacistNames}
        requests={portalRequests}
        onSubmitRequest={handleSubmitPortalRequest}
        onApproveSwapRequest={(req, approverName) =>
          handleApprovePortalRequest(req, approverName)
        }
        onRejectSwapRequest={handleRejectPortalRequest}
        onMoveMonth={movePortalMonth}
        visibleMonthKeys={visiblePortalMonths}
        monthsLoading={firebaseReady && Boolean(authUser) && !publishedMonthsLoaded}
        onReturnAdmin={
          lockedPortal
            ? undefined
            : () => {
                const url = new URL(window.location.href);
                url.searchParams.delete("mode");
                url.searchParams.delete("month");
                window.history.replaceState({}, "", url.toString());
                setIsPortalMode(false);
                setActiveTab("workResult");
              }
        }
        firebaseReady={firebaseReady}
        authUser={authUser}
        authLoading={authLoading}
        isAdmin={isAdminUser}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        emailMappings={staffEmailMappings}
        onBindEmailMapping={handleBindEmailMapping}
        confirmations={workConfirmations}
        onConfirmRow={handleConfirmWorkRow}
      />
    );
  }

  return (
    <div className={`app print-${printOrientation} ${printCalendar ? "printing-calendar" : ""} ${printAllDocumentsMode ? "printing-all-documents" : ""} ${printAllChecklists ? "printing-all-checklists" : ""} ${printWorkResultTarget ? "printing-work-result" : ""}`}>
      <aside className="sidebar no-print">
        <div className="brand">
          <img src={appIcon} alt="약제팀 업무 앱 아이콘" />
          <div>
            <strong>약제팀 월말 업무</strong>
            <span>근무표 · 결재 · 체크리스트</span>
          </div>
        </div>
        <nav className="nav-tabs">
          <TabButton active={activeTab === "schedule"} onClick={() => setActiveTab("schedule")} icon={<CalendarDays />} label="근무표" />
          <TabButton
            active={activeTab === "workResult"}
            onClick={() => setActiveTab("workResult")}
            icon={<ClipboardList />}
            label="근무결과표"
            badge={totalTaskbarAlertCount}
          />
          <TabButton active={activeTab === "assignment"} onClick={() => setActiveTab("assignment")} icon={<Users />} label="업무 분장" />
          <TabButton active={activeTab === "documents"} onClick={() => setActiveTab("documents")} icon={<FileText />} label="월말 결재 서류" />
          <TabButton active={activeTab === "checklists"} onClick={() => setActiveTab("checklists")} icon={<CheckSquare />} label="체크리스트" />
        </nav>
        <div className="palette-card">
          <span>적용 팔레트</span>
          <img src={palette} alt="색상 팔레트" />
        </div>
      </aside>

      <main className="workspace">
        {isViewerMode && (
          <div className="viewer-notice no-print" role="status">
            <strong>학술제 제출용 · 열람 전용</strong>
            <span>탭과 월을 이동하여 자동 배정 및 문서 내용을 확인하고 출력할 수 있습니다. 내용 수정과 저장은 제한됩니다.</span>
          </div>
        )}
        <header className="topbar no-print">
          <div className="month-control">
            <button type="button" onClick={() => moveMonth(-1)} aria-label="이전 달">
              <ChevronLeft size={18} />
            </button>
            <div>
              <span>선택 월</span>
              <strong>{year}년 {String(month).padStart(2, "0")}월</strong>
            </div>
            <button type="button" onClick={() => moveMonth(1)} aria-label="다음 달">
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="top-actions">
            <button type="button" onClick={printCalendarOnly}>
              <Printer size={17} /> 월간 달력 출력
            </button>
            <button type="button" onClick={printAllChecklistPages}>
              <Printer size={17} /> 체크리스트 전체 출력
            </button>
            <button type="button" onClick={() => printAllDocuments("landscape")}>
              <Printer size={17} /> 가로 출력
            </button>
            <button type="button" onClick={() => printAllDocuments("portrait")}>
              <Printer size={17} /> 세로 출력
            </button>
          </div>
        </header>

        <section className={`calendar-panel print-page ${printCalendar ? "print-calendar" : ""}`}>
          <div className="section-title">
            <h1>{year}년 {month}월 업무 달력</h1>
            <p>토요일, 일요일, 공휴일, 수기 입력 일정 및 승인된 휴가 현황이 표시됩니다.</p>
          </div>
          <CalendarGrid cells={calendarCells} dailyOverlay={dailyScheduleOverlay} />
        </section>

        {activeTab === "schedule" && (
          <ScheduleTab
            compactForPrint={printSchedule}
            schedule={schedule}
            lists={lists}
            setLists={setLists}
            eventDates={eventDates}
            setEventDates={setEventDates}
            scheduleSubtitle={scheduleSubtitle}
            setScheduleSubtitle={setScheduleSubtitle}
            scheduleCellEdits={scheduleCellEdits}
            setScheduleCellEdits={setScheduleCellEdits}
            nightPharmacistTurnDate={nightPharmacistTurnDate}
            setNightPharmacistTurnDate={setNightPharmacistTurnDate}
            dailyOverlay={dailyScheduleOverlay}
            onPrint={() => printCurrent("landscape")}
          />
        )}

        {activeTab === "workResult" && (
          <WorkResultTab
            key={currentWorkResultMonthKey}
            canApprove={!firebaseReady || isAdminUser}
            schedule={schedule}
            sheet={staffWorkResultSheet}
            leaveRows={staffAnnualLeaveRows}
            monthEdits={currentMonthWorkResultEdits}
            onUpdateMonthEdits={updateCurrentMonthWorkResultEdits}
            leaveProfiles={mergedStaffLeaveProfiles}
            onUpdateLeaveProfiles={setStaffAnnualLeaveProfiles}
            printTarget={printWorkResultTarget}
            onPrintWorkResult={printWorkResult}
            portalRequests={portalRequests}
            onApproveRequest={handleApprovePortalRequest}
            onRejectRequest={handleRejectPortalRequest}
            onImportRequest={handleImportPortalRequest}
            pharmacistFinalized={Boolean(pharmacistFinalizedByMonth[currentWorkResultMonthKey])}
            onTogglePharmacistFinalized={(next) =>
              setPharmacistFinalizedByMonth((current) => ({
                ...current,
                [currentWorkResultMonthKey]: next
              }))
            }
            firebaseReady={firebaseReady}
            authUser={authUser}
            onSignInGoogle={handleSignInGoogle}
            onSignOutGoogle={handleSignOutGoogle}
            confirmations={workConfirmations}
            emailMappings={staffEmailMappings}
            onUpdateEmailMapping={handleAdminUpdateEmailMapping}
            onPublishMonthToCloud={handlePublishMonthToCloud}
            isPortalMonthApproved={isCurrentMonthPortalApproved}
            isPortalMonthAutoHidden={isCurrentMonthPortalAutoHidden}
            onTogglePortalMonthApproval={handleTogglePortalMonthApproval}
          />
        )}

        {activeTab === "assignment" && (
          <AssignmentTab
            year={year}
            month={month}
            staffSubtitle={staffAssignmentSubtitle}
            setStaffSubtitle={setStaffAssignmentSubtitle}
            pharmacistSubtitle={pharmacistAssignmentSubtitle}
            setPharmacistSubtitle={setPharmacistAssignmentSubtitle}
            staffAssignments={staffAssignments}
            staffCellEdits={staffCellEdits}
            setStaffCellEdits={setStaffCellEdits}
            onStaffExport={finalizeStaffAssignment}
            pharmacistAssignment={pharmacistAssignment}
            pharmacistCellEdits={pharmacistCellEdits}
            onPharmacistCellChange={updatePharmacistCell}
            onPharmacistExport={finalizePharmacistAssignment}
            onPrint={() => printCurrent("landscape")}
            hasFinalizedPharmacistAssignment={Boolean(finalizedPharmacistAssignments[pharmacistAssignmentMonthKey(year, month)])}
            onPharmacistFinalReset={resetFinalizedPharmacistAssignment}
            assignmentNameLists={assignmentNameLists}
            setAssignmentNameLists={setAssignmentNameLists}
            pharmacistNamesForMonth={effectivePharmacistNames(defaultPharmacistNameList, pharmacistNameChanges, year, month)}
            anticancerSubNames={activeAnticancerSubNames(anticancerSubPeriods, year, month)}
            onAnticancerSubToggle={(name, checked) => {
              const currentSerial = monthSerial(year, month);
              setAnticancerSubPeriods((current) => {
                if (checked) {
                  return [
                    ...current,
                    { name, startYear: year, startMonth: month }
                  ];
                }

                return current.flatMap((period) => {
                  const startSerial = monthSerial(period.startYear, period.startMonth);
                  const automaticEnd = startSerial + 2;
                  const endSerial =
                    period.endYear && period.endMonth
                      ? monthSerial(period.endYear, period.endMonth)
                      : automaticEnd;
                  if (
                    period.name !== name ||
                    currentSerial < startSerial ||
                    currentSerial > Math.min(automaticEnd, endSerial)
                  ) {
                    return [period];
                  }
                  if (startSerial === currentSerial) return [];
                  const previous = new Date(year, month - 2, 1);
                  return [{
                    ...period,
                    endYear: previous.getFullYear(),
                    endMonth: previous.getMonth() + 1
                  }];
                });
              });
            }}
            onPharmacistNamesChange={(names) => {
              setPharmacistNameChanges({
                ...pharmacistNameChanges,
                [`${year}-${String(month).padStart(2, "0")}`]: names
              });
            }}
            mergeBlankPharmacistCells={mergeBlankPharmacistCells}
            setMergeBlankPharmacistCells={setMergeBlankPharmacistCells}
          />
        )}

        {activeTab === "documents" && <DocumentsTab year={year} month={month} onPrint={printCurrent} onPrintAll={() => printAllDocuments("all")} />}

        {activeTab === "checklists" && <ChecklistsTab year={year} month={month} onPrint={printCurrent} />}

        {printAllDocumentsMode && <GlobalDocumentPrint year={year} month={month} mode={printAllDocumentsMode} />}
        {printAllChecklists && <GlobalChecklistPrint year={year} month={month} />}
      </main>
    </div>
  );
}

function TabButton({
  active,
  icon,
  label,
  badge = 0,
  onClick
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button type="button" className={active ? "active" : ""} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {badge > 0 && (
        <span className="nav-tab-badge" aria-label={`승인 대기 ${badge}건`}>
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}

function CalendarGrid({
  cells,
  dailyOverlay
}: {
  cells: ReturnType<typeof buildMonthDays>;
  dailyOverlay: Record<string, DailyPortalOverlay>;
}) {
  return (
    <div className="calendar-grid">
      {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
        <div className="weekday" key={day}>{day}</div>
      ))}
      {cells.map((cell, index) => {
        if (cell.kind === "blank") return <div className="calendar-cell blank" key={`blank-${index}`} />;
        const classes = [
          "calendar-cell",
          cell.weekday === 0 ? "sun" : "",
          cell.weekday === 6 ? "sat" : "",
          cell.holidayName ? "holiday" : ""
        ].join(" ");
        const ov = cell.dateKey ? dailyOverlay[cell.dateKey] : undefined;
        const hasLeaves = Boolean(
          ov &&
            (ov.annualNames.length > 0 ||
              ov.halfNames.length > 0 ||
              ov.otherLeaves.length > 0)
        );
        return (
          <div className={classes} key={cell.dateKey}>
            <strong>{cell.day}</strong>
            {cell.holidayName && <span className="holiday-label">{cell.holidayName}</span>}
            {cell.events.map((event) => (
              <span className="event-pill" key={`${event.date}-${event.title}`}>{event.title}</span>
            ))}
            {hasLeaves && ov && (
              <div className="calendar-leave-row no-print">
                {ov.annualNames.map((name) => (
                  <span key={`cal-a-${name}`} className="portal-leave-chip annual">
                    연: {name}
                  </span>
                ))}
                {ov.halfNames.map((name) => (
                  <span key={`cal-h-${name}`} className="portal-leave-chip half">
                    반: {name}
                  </span>
                ))}
                {ov.otherLeaves.map((item) => (
                  <span key={`cal-o-${item.code}-${item.name}`} className="portal-leave-chip other">
                    {item.code}: {item.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ScheduleTab({
  compactForPrint,
  schedule,
  lists,
  setLists,
  eventDates,
  setEventDates,
  scheduleSubtitle,
  setScheduleSubtitle,
  scheduleCellEdits,
  setScheduleCellEdits,
  nightPharmacistTurnDate,
  setNightPharmacistTurnDate,
  dailyOverlay,
  onPrint
}: {
  compactForPrint: boolean;
  schedule: ReturnType<typeof buildMonthSchedule>;
  lists: EditableLists;
  setLists: (value: EditableLists) => void;
  eventDates: ScheduleEventDates;
  setEventDates: (value: ScheduleEventDates) => void;
  scheduleSubtitle: string;
  setScheduleSubtitle: (value: string) => void;
  scheduleCellEdits: Record<string, string>;
  setScheduleCellEdits: (value: Record<string, string>) => void;
  nightPharmacistTurnDate: string;
  setNightPharmacistTurnDate: (value: string) => void;
  dailyOverlay: Record<string, DailyPortalOverlay>;
  onPrint: () => void;
}) {
  const [showLists, setShowLists] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [excelExportError, setExcelExportError] = useState("");
  const [excelExportStatus, setExcelExportStatus] = useState("");
  const weeks = buildScheduleWeeks(schedule, compactForPrint);
  const weekdays = ["월", "화", "수", "목", "금", "토", "일"];
  const rows = scheduleDutyRows;
  const currentMonthTurnDate =
    buildNightPharmacistTurnEvents(schedule.year, schedule.month, nightPharmacistTurnDate)[0]?.date ?? "";

  async function handleExportScheduleExcel(forcePickNewFolder = false) {
    setExportingExcel(true);
    setExcelExportError("");
    setExcelExportStatus("");
    try {
      const exportEdits = { ...scheduleCellEdits };
      for (const day of schedule.days) {
        for (const row of rows) {
          const change = dailyOverlay[day.dateKey]?.dutyChangesByRowId[row.id];
          if (!change) continue;
          const key = `${day.dateKey}:${row.id}`;
          const names = (scheduleCellEdits[key] ?? row.get(day)).split(/[\/,\n]/).map(n => n.trim());
          exportEdits[key] = [...names.filter(n => n && !change.struckNames.includes(n)), ...change.addedNames].join("/");
        }
      }
      const result = await downloadScheduleExcel(schedule, scheduleSubtitle, exportEdits, {
        forcePickNewFolder
      });
      if (result.cancelled) {
        setExcelExportStatus("폴더 선택이 취소되었습니다.");
      } else if (result.savedToFolder) {
        setExcelExportStatus(
          `[${result.folderLabel}] 폴더에 "${result.filename}" 파일을 자동 저장했습니다.`
        );
      } else {
        setExcelExportStatus(`"${result.filename}" 파일을 다운로드했습니다.`);
      }
    } catch {
      setExcelExportError("엑셀 파일을 저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setExportingExcel(false);
    }
  }

  function changeCurrentMonthTurnDate(nextDate: string) {
    if (!nextDate) return;
    if (!currentMonthTurnDate) {
      setNightPharmacistTurnDate(nextDate);
      return;
    }

    const shiftDays = Math.round(
      (dateKeyToDate(nextDate).getTime() - dateKeyToDate(currentMonthTurnDate).getTime()) /
      (24 * 60 * 60 * 1000)
    );
    const anchor = dateKeyToDate(nightPharmacistTurnDate);
    anchor.setDate(anchor.getDate() + shiftDays);
    setNightPharmacistTurnDate(
      toDateKey(anchor.getFullYear(), anchor.getMonth() + 1, anchor.getDate())
    );
  }

  return (
    <section className="print-page panel schedule-print-page" data-week-count={weeks.length}>
      <div className="section-title row-title schedule-section-title">
        <div className="schedule-title-copy">
          <h2>{schedule.year}년 {String(schedule.month).padStart(2, "0")}월 근무표</h2>
          <p className="schedule-subtitle-display">{formatAnnualLeaveSubtitle(scheduleSubtitle)}</p>
          <p className="schedule-description no-print">나이트 약사, 나이트 직원, 주말/공휴일 근무와 지정 일정을 주 단위로 표시합니다.</p>
          <label className="schedule-subtitle-editor no-print">
            <span>연차 인원 표시</span>
            <input readOnly={isViewerMode}
              type="text"
              placeholder="예: 연차 2명"
              value={scheduleSubtitle}
              onChange={(event) => setScheduleSubtitle(event.currentTarget.value)}
            />
          </label>
        </div>
        <div className="top-actions no-print">
          <button type="button" className="quiet" onClick={() => setShowLists((open) => !open)}>
            <Save size={16} /> 이름 리스트 편집
          </button>
          <button type="button" onClick={onPrint}>
            <Printer size={16} /> 근무표 출력
          </button>
          <button
            type="button"
            className="quiet"
            disabled={exportingExcel}
            title={`자동 저장 폴더: ${AUTO_SAVE_FOLDER_CONFIG.schedule.rootPathLabel}\\${schedule.year}년`}
            onClick={() => handleExportScheduleExcel(false)}
          >
            <Save size={16} /> {exportingExcel ? "엑셀 생성 중" : "근무표 엑셀 다운로드"}
          </button>
          {isFolderPickerSupported() && (
            <button
              type="button"
              className="quiet"
              disabled={exportingExcel}
              title={`권장 폴더: ${AUTO_SAVE_FOLDER_CONFIG.schedule.rootPathLabel}`}
              onClick={() => handleExportScheduleExcel(true)}
            >
              저장 폴더 변경
            </button>
          )}
        </div>
      </div>
      {excelExportStatus && <p className="autosave-status-bar no-print">{excelExportStatus}</p>}
      {excelExportError && <p className="no-print" role="alert">{excelExportError}</p>}

      <div className="schedule-weeks">
        {weeks.map((week) => (
          <div className="wide-table schedule-week" key={week.index}>
            <table className="schedule-week-table">
              <thead>
                <tr>
                  <th className="time-col">근무시간</th>
                  {weekdays.map((weekday) => (
                    <th key={weekday}>{weekday}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="date-row">
                  <td className="time-col">{schedule.month}월 {week.index + 1}주</td>
                  {week.days.map((day, index) => (
                    <td
                      key={`date-${week.index}-${index}`}
                      className={day == null ? "blank-day" : day.weekday === 0 || day.holiday || day.weekday === 6 ? "date-highlight" : ""}
                    >
                      {day ? `${schedule.month}월${day.day}일` : ""}
                    </td>
                  ))}
                </tr>
                {rows.map((row) => (
                  <tr key={`${week.index}-${row.id}`}>
                    <td className="time-col">{row.label}</td>
                    {week.days.map((day, index) => {
                      const generatedValue = day ? row.get(day) : "";
                      const editKey = day ? scheduleCellEditKey(day.dateKey, row.id) : "";
                      const hasManualEdit = Boolean(day) && Object.prototype.hasOwnProperty.call(scheduleCellEdits, editKey);
                      const value = hasManualEdit ? scheduleCellEdits[editKey] : generatedValue;
                      const editable = Boolean(day) && (Boolean(generatedValue) || hasManualEdit);
                      const weekendClass = value && day?.weekday === 6
                        ? "blue-day weekend-duty-cell"
                        : value && day?.weekday === 0
                          ? "red-day weekend-duty-cell"
                          : "";
                      const cellClasses = [
                        day == null ? "blank-day" : weekendClass,
                        day && (day.weekday === 0 || day.weekday === 6 || day.holiday) ? "date-highlight" : "",
                        value ? scheduleNameDensityClass(value) : ""
                      ].filter(Boolean).join(" ");
                      const dutyChange = day
                        ? dailyOverlay[day.dateKey]?.dutyChangesByRowId[row.id]
                        : undefined;
                      const struckSet = new Set(dutyChange?.struckNames ?? []);
                      const hasDutyChange = Boolean(
                        dutyChange &&
                          (dutyChange.struckNames.length > 0 || dutyChange.addedNames.length > 0)
                      );
                      const parts = value ? value.split("/") : [];
                      return (
                        <td
                          key={`${week.index}-${row.id}-${index}`}
                          className={cellClasses}
                        >
                          {hasDutyChange ? (
                            <>
                              {value && (
                                <div>
                                  {parts.map((part, pIdx) => (
                                    <span key={`${pIdx}-${part}`}>
                                      {pIdx > 0 ? "/" : ""}
                                      {struckSet.has(part.trim()) ? (
                                        <span className="duty-name-struck">{part}</span>
                                      ) : (
                                        part
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {dutyChange?.addedNames.length ? (
                                <div className="portal-duty-changed">
                                  {dutyChange.addedNames.join("/")}
                                </div>
                              ) : null}
                            </>
                          ) : editable ? (
                            <>
                              <input readOnly={isViewerMode}
                                className="schedule-cell-input no-print"
                                value={value}
                                onChange={(event) =>
                                  setScheduleCellEdits({
                                    ...scheduleCellEdits,
                                    [editKey]: event.currentTarget.value
                                  })
                                }
                              />
                              <span className="schedule-cell-print-value">{value}</span>
                            </>
                          ) : value}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="portal-leave-row">
                  <td className="time-col">휴가</td>
                  {week.days.map((day, index) => {
                    const ov = day ? dailyOverlay[day.dateKey] : undefined;
                    return (
                      <td
                        key={`leave-${week.index}-${index}`}
                        className={
                          day == null
                            ? "blank-day"
                            : `portal-leave-cell ${day.weekday === 0 || day.weekday === 6 || day.holiday ? "date-highlight" : ""}`
                        }
                      >
                        {ov?.annualNames.map((name) => (
                          <span key={`sa-${name}`} className="portal-leave-chip annual">
                            연: {name}
                          </span>
                        ))}
                        {ov?.halfNames.map((name) => (
                          <span key={`sh-${name}`} className="portal-leave-chip half">
                            반: {name}
                          </span>
                        ))}
                        {ov?.otherLeaves.map((item) => (
                          <span key={`so-${item.code}-${item.name}`} className="portal-leave-chip other">
                            {item.code}: {item.name}
                          </span>
                        ))}
                      </td>
                    );
                  })}
                </tr>
                <tr className="schedule-event-row">
                  <td className="time-col">일정</td>
                  {week.days.map((day, index) => (
                    <td key={`event-${week.index}-${index}`} className={day == null ? "blank-day" : day.weekday === 0 || day.weekday === 6 || day.holiday ? "date-highlight" : ""}>
                      {day?.holidayName && <span className="schedule-chip holiday-chip">{day.holidayName}</span>}
                      {day?.events.map((event) => (
                        <span className="schedule-chip" key={`${event.date}-${event.title}`}>{event.title}</span>
                      ))}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="event-editor no-print">
        {Object.entries(eventLabels).map(([key, label]) => (
          <label key={key}>
            <span>{label}</span>
            <input readOnly={isViewerMode}
              type="date"
              value={eventDates[key as EventDateKey] ?? ""}
              onChange={(event) =>
                setEventDates({ ...eventDates, [key]: event.currentTarget.value })
              }
            />
          </label>
        ))}
        <label>
          <span>나이트 턴 변경일(해당 월·6주 주기)</span>
          <input readOnly={isViewerMode}
            type="date"
            value={currentMonthTurnDate}
            onChange={(event) => changeCurrentMonthTurnDate(event.currentTarget.value)}
          />
        </label>
      </div>

      {showLists && (
        <div className="list-editor no-print">
          <TextListEditor
            title="나이트 약사 리스트"
            value={listToText(lists.nightPharmacists)}
            onChange={(value) => setLists({ ...lists, nightPharmacists: textToList(value) })}
          />
          <TextListEditor
            title="나이트 직원 포지션"
            value={normalizeNightStaffPositions(lists.nightStaffPositions).map((row) => row.join("/")).join("\n")}
            onChange={(value) => setLists({ ...lists, nightStaffPositions: normalizeNightStaffPositions(positionTextToList(value)) })}
          />
          <TextListEditor
            title="직원 이름 순번"
            value={listToText(lists.weekendStaff)}
            onChange={(value) => setLists({ ...lists, weekendStaff: textToList(value) })}
          />
          <TextListEditor
            title="주말 약사 이름 리스트"
            value={listToText(lists.weekendPharmacists)}
            onChange={(value) => setLists({ ...lists, weekendPharmacists: textToList(value) })}
          />
        </div>
      )}
    </section>
  );
}

function AssignmentTab({
  year,
  month,
  staffSubtitle,
  setStaffSubtitle,
  pharmacistSubtitle,
  setPharmacistSubtitle,
  staffAssignments,
  staffCellEdits,
  setStaffCellEdits,
  onStaffExport,
  pharmacistAssignment,
  pharmacistCellEdits,
  onPharmacistCellChange,
  onPharmacistExport,
  hasFinalizedPharmacistAssignment,
  onPharmacistFinalReset,
  assignmentNameLists,
  setAssignmentNameLists,
  pharmacistNamesForMonth,
  onPharmacistNamesChange,
  anticancerSubNames,
  onAnticancerSubToggle,
  mergeBlankPharmacistCells,
  setMergeBlankPharmacistCells,
  onPrint
}: {
  year: number;
  month: number;
  staffSubtitle: string;
  setStaffSubtitle: (value: string) => void;
  pharmacistSubtitle: string;
  setPharmacistSubtitle: (value: string) => void;
  staffAssignments: ReturnType<typeof rotateStaffAssignments>;
  staffCellEdits: Record<string, string>;
  setStaffCellEdits: (value: Record<string, string>) => void;
  onStaffExport: () => void;
  pharmacistAssignment: PharmacistAssignment;
  pharmacistCellEdits: Record<string, string>;
  onPharmacistCellChange: (rowId: string, columnKey: PharmacistAssignmentColumnKey, value: string) => void;
  onPharmacistExport: () => void;
  hasFinalizedPharmacistAssignment: boolean;
  onPharmacistFinalReset: () => void;
  assignmentNameLists: AssignmentNameLists;
  setAssignmentNameLists: (value: AssignmentNameLists) => void;
  pharmacistNamesForMonth: string[];
  onPharmacistNamesChange: (names: string[]) => void;
  anticancerSubNames: string[];
  onAnticancerSubToggle: (name: string, checked: boolean) => void;
  mergeBlankPharmacistCells: boolean;
  setMergeBlankPharmacistCells: (value: boolean) => void;
  onPrint: () => void;
}) {
  const [selectedView, setSelectedView] = useState<AssignmentViewId>("staff");
  const [exportingExcel, setExportingExcel] = useState(false);
  const [excelExportError, setExcelExportError] = useState("");
  const [excelExportStatus, setExcelExportStatus] = useState("");
  const selectedPrintView =
    assignmentPrintViews.find((view) => view.id === selectedView) ?? assignmentPrintViews[0];
  const pharmacistGroupLists: AssignmentNameLists = {
    ...assignmentNameLists,
    allDayFixedPharmacistNames:
      assignmentNameLists.allDayFixedPharmacistNames ?? defaultAllDayFixedPharmacistNames,
    morningFixedPharmacistNames:
      assignmentNameLists.morningFixedPharmacistNames ?? defaultMorningFixedPharmacistNames,
    afternoonFixedPharmacistNames:
      assignmentNameLists.afternoonFixedPharmacistNames ?? defaultAfternoonFixedPharmacistNames,
    allDayRotatingPharmacistNames:
      assignmentNameLists.allDayRotatingPharmacistNames ?? defaultAllDayRotatingPharmacistNames.filter((name) => !name.startsWith("박현영")),
    morningRotatingPharmacistNames:
      assignmentNameLists.morningRotatingPharmacistNames ?? defaultMorningRotatingGroupNames,
    afternoonRotatingPharmacistNames:
      assignmentNameLists.afternoonRotatingPharmacistNames ?? defaultAfternoonRotatingGroupNames
  };
  const pharmacistBaseName = (name: string) => name.split("/")[0].trim();
  const allDayFixedNames = new Set(pharmacistGroupLists.allDayFixedPharmacistNames.map(pharmacistBaseName));
  const morningFixedNames = new Set(pharmacistGroupLists.morningFixedPharmacistNames.map(pharmacistBaseName));
  const afternoonFixedNames = new Set(pharmacistGroupLists.afternoonFixedPharmacistNames.map(pharmacistBaseName));
  const anticancerSubNameSet = new Set(anticancerSubNames);
  const uniqueGroupNames = (names: string[]) => names.filter((name, index) => names.indexOf(name) === index);
  const effectiveMorningRotatingNames = uniqueGroupNames([
    ...pharmacistGroupLists.allDayRotatingPharmacistNames,
    ...pharmacistGroupLists.morningRotatingPharmacistNames,
    ...pharmacistGroupLists.afternoonFixedPharmacistNames
  ]).filter((name) =>
    !allDayFixedNames.has(pharmacistBaseName(name)) &&
    !morningFixedNames.has(pharmacistBaseName(name)) &&
    !anticancerSubNameSet.has(pharmacistBaseName(name))
  );
  const effectiveAfternoonRotatingNames = uniqueGroupNames([
    ...pharmacistGroupLists.allDayRotatingPharmacistNames,
    ...pharmacistGroupLists.afternoonRotatingPharmacistNames,
    ...pharmacistGroupLists.morningFixedPharmacistNames
  ]).filter((name) =>
    !allDayFixedNames.has(pharmacistBaseName(name)) &&
    !afternoonFixedNames.has(pharmacistBaseName(name)) &&
    !anticancerSubNameSet.has(pharmacistBaseName(name))
  );

  function getStaffEditValue(
    row: ReturnType<typeof rotateStaffAssignments>[number],
    _rowIndex: number,
    columnKey: StaffAssignmentColumnKey
  ) {
    return staffCellValue(row, columnKey);
  }

  function getPharmacistCellValue(
    row: PharmacistAssignment["rows"][number],
    columnKey: PharmacistAssignmentColumnKey
  ) {
    return pharmacistRowCellValue(year, month, pharmacistCellEdits, row, columnKey);
  }

  function renderPharmacistCells(row: PharmacistAssignment["rows"][number]) {
    const cells = [];
    for (let index = 0; index < pharmacistAssignment.columns.length; index += 1) {
      const column = pharmacistAssignment.columns[index];
      const cell = row.cells[column.key];
      const value = getPharmacistCellValue(row, column.key);
      const displayValue = pharmacistCellDisplayValue(column.key, value);
      let colSpan = 1;

      if (
        mergeBlankPharmacistCells &&
        !["name", "code", "duty"].includes(column.key) &&
        !isBlankPharmacistCell(value) &&
        value.trim() !== "식사"
      ) {
        while (index + colSpan < pharmacistAssignment.columns.length) {
          const nextColumn = pharmacistAssignment.columns[index + colSpan];
          if (nextColumn.key === "duty") break;
          const nextValue = getPharmacistCellValue(row, nextColumn.key);
          if (!isBlankPharmacistCell(nextValue) && !(column.key === "lunchLate" && nextColumn.key === "afternoonA" && nextValue === value)) break;
          colSpan += 1;
        }
      }

      const isRedLunch =
        (column.key === "lunchEarly" || column.key === "lunchLate") &&
        !value.includes("추가/긴급") &&
        /(7988|외래\/퇴원)/.test(value);
      const isShortShift = column.key === "name" && value.includes("~5시 30분");
      cells.push(
        <td
          key={`${row.id}-${column.key}`}
          colSpan={colSpan}
          className={`${cell.editable ? "editable-cell" : ""}${isRedLunch ? " pharmacist-lunch-alert" : ""}${isShortShift ? " pharmacist-short-shift" : ""}`}
        >
          {cell.editable ? (
            column.key === "name" ? (
              <>
                <input readOnly={isViewerMode}
                  className="cell-input"
                  value={value}
                  onChange={(event) =>
                    onPharmacistCellChange(row.id, column.key, event.currentTarget.value)
                  }
                />
                <span className="assignment-print-value">{value}</span>
              </>
            ) : (
              <>
                <textarea readOnly={isViewerMode}
                  className="cell-textarea"
                  value={displayValue}
                  onChange={(event) =>
                    onPharmacistCellChange(row.id, column.key, event.currentTarget.value)
                  }
                />
                <span className="assignment-print-value">{displayValue}</span>
              </>
            )
          ) : (
            displayValue
          )}
        </td>
      );
      index += colSpan - 1;
    }
    return cells;
  }

  function buildCurrentAssignmentExcelOptions(
    forcePickNewFolder = false
  ): AssignmentExcelOptions {
    if (selectedView === "staff") {
      return {
        year,
        filename: `직원_업무분장_${year}-${String(month).padStart(2, "0")}.xlsx`,
        sheetName: "직원 업무분장",
        title: `${year}년 ${month}월 직원 업무 분장`,
        subtitle: staffSubtitle,
        headers: staffAssignmentColumns.map((column) => column.label),
        rows: staffAssignments.map((row, rowIndex) =>
          staffAssignmentColumns.map((column) => getStaffEditValue(row, rowIndex, column.key))
        ),
        columnWidths: [10.5, 8, 9.5, 32, 9.5, 9.5, 32, 16, 22, 14, 10],
        fitToOnePage: true,
        titleFontSize: 25,
        headerFontSize: 10.5,
        bodyFontSize: 10,
        minRowHeight: 24,
        lineHeight: 14.5,
        forcePickNewFolder
      };
    }

    const excelRows = pharmacistAssignment.rows.map((row) => {
      if (row.merged) {
        const value = getPharmacistCellValue(row, "name");
        return [{ value, colSpan: pharmacistAssignment.columns.length }];
      }

      const cells: AssignmentExcelCell[] = [];
      for (let index = 0; index < pharmacistAssignment.columns.length; index += 1) {
        const column = pharmacistAssignment.columns[index];
        const value = getPharmacistCellValue(row, column.key);
        let colSpan = 1;
        if (
          mergeBlankPharmacistCells &&
          !["name", "code", "duty"].includes(column.key) &&
          !isBlankPharmacistCell(value) &&
          value.trim() !== "식사"
        ) {
          while (index + colSpan < pharmacistAssignment.columns.length) {
            const nextColumn = pharmacistAssignment.columns[index + colSpan];
            if (nextColumn.key === "duty") break;
            const nextValue = getPharmacistCellValue(row, nextColumn.key);
            if (!isBlankPharmacistCell(nextValue) && !(column.key === "lunchLate" && nextColumn.key === "afternoonA" && nextValue === value)) break;
            colSpan += 1;
          }
        }

        const isRedLunch =
          (column.key === "lunchEarly" || column.key === "lunchLate") &&
          !value.includes("추가/긴급") &&
          /(7988|외래\/퇴원)/.test(value);

        cells.push({
          value: pharmacistCellDisplayValue(column.key, value),
          colSpan,
          highlightRed: isRedLunch
        });
        index += colSpan - 1;
      }
      return cells;
    });

    return {
      year,
      filename: `약사_업무분장_${year}-${String(month).padStart(2, "0")}.xlsx`,
      sheetName: "약사 업무분장",
      title: pharmacistAssignment.title,
      subtitle: pharmacistSubtitle,
      headers: pharmacistAssignment.columns.map((column) => column.label),
      rows: excelRows,
      columnWidths: [13, 10, 30, 27, 15, 15, 30, 15, 25],
      fitToOnePage: true,
      titleFontSize: 25,
      headerFontSize: 10.5,
      bodyFontSize: 9.5,
      minRowHeight: 19,
      lineHeight: 13.5,
      forcePickNewFolder
    };
  }

  function handlePrintAssignmentExcel() {
    const opened = printAssignmentExcelLayout(buildCurrentAssignmentExcelOptions(false));
    if (!opened) {
      onPrint();
    }
  }

  async function exportAssignmentExcel(forcePickNewFolder = false) {
    setExportingExcel(true);
    setExcelExportError("");
    setExcelExportStatus("");
    try {
      const result = await downloadAssignmentExcel(
        buildCurrentAssignmentExcelOptions(forcePickNewFolder)
      );
      if (result.cancelled) {
        setExcelExportStatus("폴더 선택이 취소되었습니다.");
        return;
      }
      if (result.savedToFolder) {
        setExcelExportStatus(
          `[${result.folderLabel}] 폴더에 "${result.filename}" 파일을 자동 저장했습니다.`
        );
      } else {
        setExcelExportStatus(`"${result.filename}" 파일을 다운로드했습니다.`);
      }
      if (!isViewerMode) {
        if (selectedView === "staff") onStaffExport();
        else onPharmacistExport();
      }
    } catch {
      setExcelExportError("엑셀 파일을 저장하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.");
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <section className={`panel print-page assignment-print-page ${selectedPrintView.id}`}>
      <div className="section-title row-title">
        <div>
          <h2>업무 분장</h2>
          <p>직원 업무 분장과 약사 업무 분장을 하위 탭으로 분리하고, 모든 칸을 저장 가능한 수기 입력으로 관리합니다.</p>
        </div>
        <div className="top-actions no-print">
          <button
            type="button"
            onClick={handlePrintAssignmentExcel}
          >
            <Printer size={16} /> {selectedPrintView.title} 인쇄
          </button>
          <button
            type="button"
            className="quiet"
            disabled={exportingExcel}
            title={`자동 저장 폴더: ${AUTO_SAVE_FOLDER_CONFIG.assignment.rootPathLabel}\\${year}`}
            onClick={() => exportAssignmentExcel(false)}
          >
            <Save size={16} /> {exportingExcel ? "엑셀 저장 중" : `${selectedPrintView.title} 엑셀 저장`}
          </button>
          {isFolderPickerSupported() && (
            <button
              type="button"
              className="quiet"
              disabled={exportingExcel}
              title={`권장 폴더: ${AUTO_SAVE_FOLDER_CONFIG.assignment.rootPathLabel}`}
              onClick={() => exportAssignmentExcel(true)}
            >
              저장 폴더 변경
            </button>
          )}
        </div>
      </div>
      {excelExportStatus && <p className="autosave-status-bar no-print">{excelExportStatus}</p>}
      {excelExportError && <p className="no-print" role="alert">{excelExportError}</p>}

      <div className="subtabs assignment-subtabs no-print">
        {assignmentPrintViews.map((view) => (
          <button
            key={view.id}
            type="button"
            className={view.id === selectedView ? "selected" : ""}
            onClick={() => setSelectedView(view.id)}
          >
            {view.title}
          </button>
        ))}
      </div>

      {selectedView === "staff" && (
        <div className="assignment-single-panel staff-assignment-panel">
          <div className="assignment-print-header">
            <h3>{year}년 {month}월 직원 업무 분장</h3>
            {formatAnnualLeaveSubtitle(staffSubtitle) && (
              <p className="assignment-leave-subtitle">
                ({formatAnnualLeaveSubtitle(staffSubtitle)})
              </p>
            )}
            <label className="assignment-subtitle-editor no-print">
              <span>연차 명수 기재</span>
              <input
                readOnly={isViewerMode}
                type="text"
                placeholder="예: 연차 1명 반차 1명"
                value={staffSubtitle}
                onChange={(event) => setStaffSubtitle(event.currentTarget.value)}
              />
            </label>
          </div>
          <p className="assignment-source-note no-print">식사시간은 시 간 이름과 7:15~8:00 이름 목록에 따라 자동 배정됩니다.</p>
          <table className="assignment-table staff-assignment-table">
            <thead>
              <tr>
                {staffAssignmentColumns.map((column) => (
                  <th key={column.key}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staffAssignments.map((row, rowIndex) => (
                <tr key={`${row.task}-${rowIndex}`}>
                  {staffAssignmentColumns.map((column) => {
                    const editKey = staffAssignmentEditKey(year, month, rowIndex, column.key);
                    const value = getStaffEditValue(row, rowIndex, column.key);
                    const compact = column.key === "task" || column.key.includes("Name") || column.key.includes("lunch");
                    const lunchColumn = column.key === "lunchEarly" || column.key === "lunchLate";
                    return (
                      <td key={`${rowIndex}-${column.key}`} className="editable-cell staff-task-text">
                        {lunchColumn ? value : compact ? (
                          <>
                            <input readOnly={isViewerMode}
                              className="cell-input"
                              value={value}
                              onChange={(event) =>
                                setStaffCellEdits({
                                  ...staffCellEdits,
                                  [editKey]: event.currentTarget.value
                                })
                              }
                            />
                            <span className="assignment-print-value">{value}</span>
                          </>
                        ) : (
                          <>
                            <textarea readOnly={isViewerMode}
                              className="cell-textarea assignment-textarea"
                              value={value}
                              onChange={(event) =>
                                setStaffCellEdits({
                                  ...staffCellEdits,
                                  [editKey]: event.currentTarget.value
                                })
                              }
                            />
                            <span className="assignment-print-value">{value}</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="assignment-list-panel no-print">
            <TextListEditor
              title="시 간 이름 목록"
              value={listToText(assignmentNameLists.staffTimeNames)}
              onChange={(value) =>
                setAssignmentNameLists({
                  ...assignmentNameLists,
                  staffTimeNames: textToList(value)
                })
              }
            />
            <TextListEditor
              title="7:15~8:00 이름 목록"
              value={listToText(assignmentNameLists.staffEarlyNames)}
              onChange={(value) =>
                setAssignmentNameLists({
                  ...assignmentNameLists,
                  staffEarlyNames: textToList(value)
                })
              }
            />
          </div>
        </div>
      )}

      {selectedView === "pharmacist" && (
        <div className="assignment-single-panel pharmacist-assignment-panel">
          <div className="section-title row-title pharmacist-title-row">
            <div className="assignment-print-header">
              <h3>{pharmacistAssignment.title}</h3>
              {formatAnnualLeaveSubtitle(pharmacistSubtitle) && (
                <p className="assignment-leave-subtitle">
                  ({formatAnnualLeaveSubtitle(pharmacistSubtitle)})
                </p>
              )}
              <label className="assignment-subtitle-editor no-print">
                <span>연차 명수 기재</span>
                <input
                  readOnly={isViewerMode}
                  type="text"
                  placeholder="예: 연차 2명"
                  value={pharmacistSubtitle}
                  onChange={(event) => setPharmacistSubtitle(event.currentTarget.value)}
                />
              </label>
            </div>
            <div className="row-actions no-print">
              {(isViewerMode || hasFinalizedPharmacistAssignment) && (
                <button
                  type="button"
                  className="quiet"
                  disabled={isViewerMode}
                  onClick={() => {
                    if (window.confirm("이달 약사 업무 분장의 최종본을 해제하고 현재 그룹 규칙으로 다시 계산하시겠습니까? 수기 수정값은 유지됩니다.")) {
                      onPharmacistFinalReset();
                    }
                  }}
                >
                  이달 최종본 해제 후 자동 재계산
                </button>
              )}
              <button
                type="button"
                className="quiet"
                onClick={() => setMergeBlankPharmacistCells(!mergeBlankPharmacistCells)}
              >
                {mergeBlankPharmacistCells ? "공란 칸 나누기" : "공란 칸 통합"}
              </button>
            </div>
          </div>
          <p className="assignment-source-note">
            약제팀 업무분장_2026.xlsx 틀을 기준으로 구성했습니다. 오전·오후 고정 그룹은 해당 시간대 업무를 유지하고 반대 시간대만 순환합니다. 안혜정·박현영의 점심시간은 항상 11:30-12:30입니다. 수기 수정은 해당 월에만 저장되며, 엑셀 출력 시 그달 최종본을 기준으로 다음 달 업무가 자동 배정됩니다.
          </p>
          <table className="assignment-table pharmacist-assignment-table">
            <thead>
              <tr>
                {pharmacistAssignment.columns.map((column) => (
                  <th key={column.key}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pharmacistAssignment.rows.map((row) => (
                <tr key={row.id} className={row.kind === "note" ? "note-row" : ""}>
                  {row.merged ? (
                    <td colSpan={pharmacistAssignment.columns.length} className="editable-cell merged-note-cell">
                      <input readOnly={isViewerMode}
                        className="cell-input"
                        value={getPharmacistCellValue(row, "name")}
                        onChange={(event) =>
                          onPharmacistCellChange(row.id, "name", event.currentTarget.value)
                        }
                      />
                      <span className="assignment-print-value">{getPharmacistCellValue(row, "name")}</span>
                    </td>
                  ) : renderPharmacistCells(row)}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="assignment-list-panel no-print pharmacist-list-panel">
            <TextListEditor
              title="약사 이름 목록"
              value={listToText(pharmacistNamesForMonth)}
              onChange={(value) => onPharmacistNamesChange(textToList(value))}
            />
            <TextListEditor
              title="업무 고정 약사 그룹 · 종일"
              value={listToText(pharmacistGroupLists.allDayFixedPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, allDayFixedPharmacistNames: textToList(value) })
              }
            />
            <TextListEditor
              title="업무 고정 약사 그룹 · 오전"
              value={listToText(pharmacistGroupLists.morningFixedPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, morningFixedPharmacistNames: textToList(value) })
              }
            />
            <TextListEditor
              title="업무 고정 약사 그룹 · 오후"
              value={listToText(pharmacistGroupLists.afternoonFixedPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, afternoonFixedPharmacistNames: textToList(value) })
              }
            />
            <TextListEditor
              title="업무 순환 약사 그룹 · 종일"
              value={listToText(pharmacistGroupLists.allDayRotatingPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, allDayRotatingPharmacistNames: textToList(value) })
              }
            />
            <TextListEditor
              title="업무 순환 약사 그룹 · 오전"
              value={listToText(pharmacistGroupLists.morningRotatingPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, morningRotatingPharmacistNames: textToList(value) })
              }
            />
            <TextListEditor
              title="업무 순환 약사 그룹 · 오후"
              value={listToText(pharmacistGroupLists.afternoonRotatingPharmacistNames)}
              onChange={(value) =>
                setAssignmentNameLists({ ...assignmentNameLists, afternoonRotatingPharmacistNames: textToList(value) })
              }
            />
            <div className="text-list-editor">
              <strong>자동 적용 순환 그룹</strong>
              <small>오전: {effectiveMorningRotatingNames.join(", ") || "없음"}</small>
              <small>오후: {effectiveAfternoonRotatingNames.join(", ") || "없음"}</small>
              <small>종일 고정이 우선하며, 오전·오후 고정 약사는 반대 시간대 순환 그룹에 자동 포함됩니다. 점심 업무는 기존 규칙을 유지합니다.</small>
            </div>
            <div className="text-list-editor anticancer-sub-group">
              <strong>항암제 서브 약사 그룹</strong>
              <div className="anticancer-sub-options">
                {pharmacistNamesForMonth.map((name) => {
                  const baseName = name.split("/")[0].trim();
                  return (
                    <label key={name}>
                      <input readOnly={isViewerMode}
                        type="checkbox"
                        disabled={isViewerMode} checked={anticancerSubNames.includes(baseName)}
                        onChange={(event) =>
                          onAnticancerSubToggle(baseName, event.currentTarget.checked)
                        }
                      />
                      <span>{baseName}</span>
                    </label>
                  );
                })}
              </div>
              <small>체크한 달부터 3개월간 업무를 고정하고 순환에서 제외합니다.</small>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function getDocumentColumns(item: MonthEndPrintItem, edits: DocumentColumnEdits) {
  const savedColumns = edits[item.id];
  if (item.id === "compounding-powder") {
    const addedColumnIndex = item.columns.length - 2;
    if (savedColumns?.length === item.columns.length - 1) {
      return [...savedColumns.slice(0, addedColumnIndex), item.columns[addedColumnIndex], ...savedColumns.slice(addedColumnIndex)];
    }
    if (savedColumns?.length === item.columns.length && ["필터 교체", "필터교체", "필터교체(월1회)"].includes(savedColumns[addedColumnIndex])) {
      return savedColumns.map((column, index) => index === addedColumnIndex ? item.columns[index] : column);
    }
  }
  const removedColumnIndex = item.legacyRemovedColumnIndex;
  if (removedColumnIndex !== undefined && savedColumns?.length === item.columns.length + 1) {
    return savedColumns.filter((_, index) => index !== removedColumnIndex);
  }
  return savedColumns?.length === item.columns.length ? savedColumns : item.columns;
}

function EquipmentDocumentTable({
  days,
  equipment,
  interactive = false,
  selectedEquipmentAssetNo = "",
  className = ""
}: {
  days: ChecklistMonthDay[];
  equipment: DocumentEquipment[];
  interactive?: boolean;
  selectedEquipmentAssetNo?: string;
  className?: string;
}) {
  return (
    <table className={`equipment-document-table ${className}`.trim()}>
      <thead>
        <tr>
          <th>자산번호</th>
          <th>장비명</th>
          {days.map((day) => (
            <th className={day.offDay ? "date-highlight" : ""} key={day.dateKey}>
              {day.day}
              <span>{day.weekdayLabel}</span>
              {day.holidayName && <small>{day.holidayName}</small>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {equipment.map((equipmentItem) => (
          <tr
            className={interactive && equipmentItem.assetNo === selectedEquipmentAssetNo ? "selected-equipment-row" : ""}
            key={equipmentItem.assetNo}
          >
            <td>{interactive ? <input readOnly={isViewerMode} className="cell-input compact-input" defaultValue={equipmentItem.assetNo} /> : equipmentItem.assetNo}</td>
            <td>{interactive ? <input readOnly={isViewerMode} className="cell-input compact-input" defaultValue={equipmentItem.name} /> : equipmentItem.name}</td>
            {days.map((day) => <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={day.dateKey}></td>)}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th colSpan={2}>점검자</th>
          {days.map((day) => <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={day.dateKey}></td>)}
        </tr>
      </tfoot>
    </table>
  );
}

function DocumentsTab({
  year,
  month,
  onPrint,
  onPrintAll
}: {
  year: number;
  month: number;
  onPrint: (orientation: PrintOrientation) => void;
  onPrintAll: () => void;
}) {
  const [selected, setSelected] = useState(monthEndDocumentGroups[0].title);
  const [selectedItemId, setSelectedItemId] = useState(monthEndDocumentGroups[0].printItems[0].id);
  const [selectedPrintItemIds, setSelectedPrintItemIds] = useState<string[]>([monthEndDocumentGroups[0].printItems[0].id]);
  const [selectedEquipmentAssetNo, setSelectedEquipmentAssetNo] = useState("");
  const [isPrinting, setIsPrinting] = useState(false);
  const [savedDocumentColumns, setSavedDocumentColumns] = useLocalStorageState<DocumentColumnEdits>(documentColumnEditsStorageKey, {});
  const group = monthEndDocumentGroups.find((item) => item.title === selected) ?? monthEndDocumentGroups[0];
  const selectedItem = group.printItems.find((item) => item.id === selectedItemId) ?? group.printItems[0];
  const savedColumns = getDocumentColumns(selectedItem, savedDocumentColumns);
  const [draftColumns, setDraftColumns] = useState(savedColumns);
  const days = buildChecklistMonthDays(year, month);

  useEffect(() => {
    setDraftColumns(getDocumentColumns(selectedItem, savedDocumentColumns));
  }, [selectedItem.id, savedDocumentColumns]);

  function selectGroup(nextGroupTitle: string) {
    const nextGroup = monthEndDocumentGroups.find((item) => item.title === nextGroupTitle) ?? monthEndDocumentGroups[0];
    setSelected(nextGroup.title);
    setSelectedItemId(nextGroup.printItems[0].id);
    setSelectedPrintItemIds([nextGroup.printItems[0].id]);
    setSelectedEquipmentAssetNo("");
  }

  function selectPrintItem(nextItemId: string) {
    setSelectedItemId(nextItemId);
    setSelectedEquipmentAssetNo("");
  }

  function togglePrintItem(itemId: string) {
    setSelectedPrintItemIds((ids) => ids.includes(itemId) ? ids.filter((id) => id !== itemId) : [...ids, itemId]);
  }

  function saveDocumentColumns() {
    if (isViewerMode) return;
    setSavedDocumentColumns((current) => ({ ...current, [selectedItem.id]: draftColumns }));
  }

  function printSelectedItems() {
    if (selectedPrintItemIds.length === 0) return;
    setIsPrinting(true);
    window.setTimeout(() => onPrint(group.orientation), 50);
  }

  useEffect(() => {
    const finishPrinting = () => setIsPrinting(false);
    window.addEventListener("afterprint", finishPrinting);
    return () => window.removeEventListener("afterprint", finishPrinting);
  }, []);

  return (
    <section className="panel print-page">
      <div className="section-title document-section-title">
        <div>
          <h2>월말 결재 서류</h2>
          <p>원본 엑셀 서류의 시트와 장비 목록을 선택해 낱장으로 출력합니다.</p>
        </div>
        <button type="button" className="no-print" onClick={onPrintAll}>
          <Printer size={16} /> 전체 서류 출력
        </button>
      </div>
      <div className="subtabs no-print">
        {monthEndDocumentGroups.map((item) => (
          <button
            key={item.title}
            type="button"
            className={item.title === selected ? "selected" : ""}
            onClick={() => selectGroup(item.title)}
          >
            {item.title}
          </button>
        ))}
      </div>

      <div className={`document-sheet ${selectedItem.id}`}>
        <div className="document-sheet-title">
          <div>
            <h3>{year}년 {month}월 {selectedItem.title}</h3>
            <p>원본 파일: {group.sourceFile} / 시트: {selectedItem.sourceSheet}</p>
          </div>
          <button type="button" className="no-print" onClick={printSelectedItems} disabled={selectedPrintItemIds.length === 0}>
            <Printer size={16} /> 선택 서류 출력
          </button>
        </div>
        <div className="editable-fields no-print">
          {draftColumns.map((field, index) => (
            <label key={`${selectedItem.id}-${index}`}>
              <span>{field}</span>
              <input readOnly={isViewerMode} value={field} onChange={(event) => setDraftColumns((columns) => columns.map((column, columnIndex) => columnIndex === index ? event.target.value : column))} />
            </label>
          ))}
        </div>
        <div className="document-print-actions no-print">
          <button type="button" disabled={isViewerMode} onClick={saveDocumentColumns}>수정 저장</button>
          {savedDocumentColumns[selectedItem.id] && <span>최종본 저장됨</span>}
        </div>
        {selectedItem.notes?.map((note) => (
          <p className="document-note" key={note}>{note}</p>
        ))}

        {selectedItem.equipment ? (
          <EquipmentDocumentTable
            days={days}
            equipment={selectedItem.equipment}
            interactive
            selectedEquipmentAssetNo={selectedEquipmentAssetNo}
          />
        ) : (
          <table className="document-data-table">
            <thead>
              <tr>
                <th>날짜</th>
                <th>요일</th>
                {savedColumns.map((field) => (
                  <th key={field}>{field}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map(({ day, weekdayLabel, holidayName, offDay }) => (
                <tr className={offDay ? "date-highlight" : ""} key={day}>
                  <td>{day}일</td>
                  <td>
                    {weekdayLabel}
                    {holidayName && <small className="holiday-inline">{holidayName}</small>}
                  </td>
                  {savedColumns.map((field, index) => (
                    <td className="empty-write-cell" key={index}></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="document-item-list no-print">
          <div>
            <h4>출력 항목 목록</h4>
            <div className="document-print-actions">
              <button type="button" onClick={() => setSelectedPrintItemIds(group.printItems.map((item) => item.id))}>전체 선택</button>
              <button type="button" onClick={() => setSelectedPrintItemIds([])}>선택 해제</button>
            </div>
            <div className="document-item-buttons">
              {group.printItems.map((item) => (
                <label key={item.id} className={item.id === selectedItem.id ? "selected" : ""}>
                  <input type="checkbox" checked={selectedPrintItemIds.includes(item.id)} onChange={() => togglePrintItem(item.id)} />
                  <button type="button" onClick={() => selectPrintItem(item.id)}>
                    <strong>{item.title}</strong>
                    <span>{item.sourceSheet}</span>
                  </button>
                </label>
              ))}
            </div>
          </div>

          {selectedItem.equipment && (
            <div>
              <h4>장비 목록</h4>
              <div className="equipment-list">
                {selectedItem.equipment.map((equipment) => (
                  <button
                    key={equipment.assetNo}
                    type="button"
                    className={equipment.assetNo === selectedEquipmentAssetNo ? "selected" : ""}
                    onClick={() => setSelectedEquipmentAssetNo(equipment.assetNo)}
                  >
                    <span>{equipment.assetNo}</span>
                    <strong>{equipment.name}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {isPrinting && (
        <div className="print-document-sheets">
          {group.printItems
            .filter((item) => selectedPrintItemIds.includes(item.id))
            .map((item) => <PrintDocumentSheet key={item.id} year={year} month={month} group={group} item={item} columns={getDocumentColumns(item, savedDocumentColumns)} />)}
        </div>
      )}
    </section>
  );
}

function PrintDocumentSheet({
  year,
  month,
  group,
  item,
  columns = item.columns
}: {
  year: number;
  month: number;
  group: MonthEndDocumentGroup;
  item: MonthEndPrintItem;
  columns?: string[];
}) {
  const days = buildChecklistMonthDays(year, month);
  return (
    <section className={`print-document-sheet print-document-${item.orientation} ${item.id}`}>
      <h3>{group.title} - {item.title}</h3>
      <div className="print-approval-box">
        <div>담당자</div><div>파트장</div><div>팀장</div>
        <div className="approval-signature"></div><div className="approval-signature"></div><div className="approval-signature"></div>
      </div>
      <div className="print-document-meta">
        <span>{year}년 {month}월</span>
      </div>
      {item.notes?.map((note) => <p className="print-document-note" key={note}>{note}</p>)}
      {item.equipment ? (
        <EquipmentDocumentTable days={days} equipment={item.equipment} className="document-data-table" />
      ) : (
        <table className="document-data-table">
          <thead><tr><th>일자</th><th>요일</th>{columns.map((field, index) => <th key={index}>{field}</th>)}</tr></thead>
          <tbody>{days.map((day) => {
            return <tr className={day.offDay ? "date-highlight" : ""} key={day.dateKey}><td>{day.day}일</td><td>{day.weekdayLabel}{day.holidayName && <small className="holiday-inline">{day.holidayName}</small>}</td>{columns.map((field, index) => <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={index}></td>)}</tr>;
          })}</tbody>
        </table>
      )}
    </section>
  );
}

function GlobalDocumentPrint({
  year,
  month,
  mode
}: {
  year: number;
  month: number;
  mode: DocumentPrintMode;
}) {
  const [savedDocumentColumns] = useLocalStorageState<DocumentColumnEdits>(documentColumnEditsStorageKey, {});
  return (
    <div className="global-document-print">
      {monthEndDocumentGroups
        .filter((group) => mode === "all" || group.orientation === mode)
        .flatMap((group) => group.printItems.map((item) => (
          <PrintDocumentSheet key={item.id} year={year} month={month} group={group} item={item} columns={getDocumentColumns(item, savedDocumentColumns)} />
        )))}
    </div>
  );
}

function GlobalChecklistPrint({ year, month }: { year: number; month: number }) {
  const monthDays = buildChecklistMonthDays(year, month);
  return (
    <div className="global-checklist-print">
      {checklistPrintGroups.map((group) => (
        <article className="global-checklist-page" key={group.title}>
          <h3>{year}년 {month}월 {group.title}</h3>
          {group.sections.map((section) => (
            <table className="monthly-checklist-table" key={section}>
              <thead>
                <tr><th rowSpan={2}>번호</th><th rowSpan={2}>체크 항목</th><th rowSpan={2}>기준</th>{monthDays.map((day) => <th className={day.offDay ? "date-highlight" : ""} key={day.dateKey}>{day.day}</th>)}</tr>
                <tr>{monthDays.map((day) => <th className={`${day.offDay ? "date-highlight " : ""}checklist-weekday-cell`} key={`${day.dateKey}-weekday`}>{day.weekdayLabel}{day.holidayName && <small>{day.holidayName}</small>}</th>)}</tr>
              </thead>
              <tbody>{(staffChecklistSections[section] ?? []).map((item, index) => (
                <tr key={item}><td>{index + 1}</td><td>{item}</td><td></td>{monthDays.map((day) => <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={day.dateKey}></td>)}</tr>
              ))}</tbody>
            </table>
          ))}
        </article>
      ))}
      {notebookChecklistGroups.map((group) => (
        <article className="global-checklist-page notebook-checklist-page" key={group.title}>
          <h3>{year}년 {month}월 {group.title}</h3>
          <NotebookSourceTable group={group} monthDays={monthDays} month={month} />
        </article>
      ))}
    </div>
  );
}

function NotebookSourceTable({
  group,
  monthDays,
  month
}: {
  group: (typeof notebookChecklistGroups)[number];
  monthDays: ReturnType<typeof buildChecklistMonthDays>;
  month: number;
}) {
  const columns = group.columns ?? [];
  return (
    <table className="notebook-source-table">
      <thead>
        <tr>
          {columns.map((column) => <th key={column}>{column}</th>)}
        </tr>
      </thead>
      <tbody>
        {monthDays.map((day) => (
          <tr className={day.offDay ? "date-highlight" : ""} key={day.dateKey}>
            <td className={day.offDay ? "date-highlight" : ""}>{month}/{day.day}</td>
            <td className={day.offDay ? "date-highlight" : ""}>{day.weekdayLabel}</td>
            {columns.slice(2).map((column) => <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={column}></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ChecklistsTab({
  year,
  month,
  onPrint
}: {
  year: number;
  month: number;
  onPrint: (orientation: PrintOrientation) => void;
}) {
  const [selected, setSelected] = useState("staff");
  const [selectedNotebook, setSelectedNotebook] = useState("1");
  const [selectedStaffPrintGroups, setSelectedStaffPrintGroups] = useState<string[]>(checklistPrintGroups.map((group) => group.title));
  const [isPrintingStaff, setIsPrintingStaff] = useState(false);
  const monthDays = buildChecklistMonthDays(year, month);
  const notebookGroups =
    selectedNotebook === "all"
      ? notebookChecklistGroups
      : notebookChecklistGroups.filter((_, index) => String(index + 1) === selectedNotebook);

  function checklistStandard(section: string, item: string) {
    if (section === "PTP 업무" && item.includes("칼시오")) return "60포";
    return "";
  }

  function toggleStaffPrintGroup(title: string) {
    setSelectedStaffPrintGroups((titles) => titles.includes(title) ? titles.filter((item) => item !== title) : [...titles, title]);
  }

  function printSelectedStaffGroups() {
    if (selectedStaffPrintGroups.length === 0) return;
    setIsPrintingStaff(true);
    window.setTimeout(() => onPrint("landscape"), 50);
  }

  useEffect(() => {
    const finishPrinting = () => setIsPrintingStaff(false);
    window.addEventListener("afterprint", finishPrinting);
    return () => window.removeEventListener("afterprint", finishPrinting);
  }, []);

  return (
    <section className="panel print-page">
      <div className="section-title row-title">
        <div>
          <h2>체크리스트</h2>
          <p>직원 업무 체크리스트는 가로, 노트북 체크리스트는 세로 출력입니다.</p>
        </div>
        <div className="segmented no-print">
          <button type="button" className={selected === "staff" ? "selected" : ""} onClick={() => setSelected("staff")}>
            직원 업무
          </button>
          <button type="button" className={selected === "notebook" ? "selected" : ""} onClick={() => setSelected("notebook")}>
            노트북
          </button>
        </div>
      </div>

      {selected === "staff" && (
        <div className={`checklist-pages ${isPrintingStaff ? "printing-staff" : ""}`}>
          <div className="staff-print-actions no-print">
            <button type="button" onClick={() => setSelectedStaffPrintGroups(checklistPrintGroups.map((group) => group.title))}>전체 선택</button>
            <button type="button" onClick={() => setSelectedStaffPrintGroups([])}>선택 해제</button>
            <button type="button" onClick={printSelectedStaffGroups} disabled={selectedStaffPrintGroups.length === 0}>
              <Printer size={16} /> 선택 항목 출력
            </button>
          </div>
          {checklistPrintGroups.map((group) => (
            <article className={`checklist-page ${group.orientation} ${selectedStaffPrintGroups.includes(group.title) ? "staff-print-selected" : ""}`} key={group.title}>
              <div className="checklist-title">
                <h3>{year}년 {month}월 {group.title}</h3>
                <label className="staff-print-select no-print">
                  <input type="checkbox" checked={selectedStaffPrintGroups.includes(group.title)} onChange={() => toggleStaffPrintGroup(group.title)} />
                  선택
                </label>
                <button type="button" className="no-print" onClick={() => {
                  setSelectedStaffPrintGroups([group.title]);
                  setIsPrintingStaff(true);
                  window.setTimeout(() => onPrint("landscape"), 50);
                }}>
                  <Printer size={16} /> 이 장 출력
                </button>
              </div>
              {group.sections.map((section) => (
                <div key={section} className="checklist-table-wrap">
                  <h4>{section}</h4>
                  <table className="monthly-checklist-table">
                    <thead>
                      <tr>
                        <th rowSpan={2}>번호</th>
                        <th rowSpan={2}>체크 항목</th>
                        <th rowSpan={2}>기준</th>
                        {monthDays.map((day) => (
                          <th className={day.offDay ? "date-highlight" : ""} key={day.dateKey}>{month}/{day.day}</th>
                        ))}
                      </tr>
                      <tr>
                        {monthDays.map((day) => (
                          <th
                            className={[
                              "checklist-weekday-cell",
                              day.offDay ? "date-highlight" : ""
                            ].filter(Boolean).join(" ")}
                            key={`${day.dateKey}-weekday`}
                          >
                            {day.weekdayLabel}
                            {day.holidayName && <small>{day.holidayName}</small>}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(staffChecklistSections[section] ?? []).map((item, index) => (
                        <tr key={item}>
                          <td>{index + 1}</td>
                          <td className="checklist-item-cell">{item}</td>
                          <td>{checklistStandard(section, item)}</td>
                          {monthDays.map((day) => (
                            <td className={`empty-write-cell ${day.offDay ? "date-highlight" : ""}`} key={day.dateKey}></td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </article>
          ))}
        </div>
      )}

      {selected === "notebook" && (
        <div className="checklist-pages">
          <div className="notebook-selector no-print">
            {notebookChecklistGroups.map((group, index) => (
              <button
                key={group.title}
                type="button"
                className={selectedNotebook === String(index + 1) ? "selected" : ""}
                onClick={() => setSelectedNotebook(String(index + 1))}
              >
                {index + 1}번
              </button>
            ))}
            <button
              type="button"
              className={selectedNotebook === "all" ? "selected" : ""}
              onClick={() => setSelectedNotebook("all")}
            >
              전체
            </button>
            <button type="button" className="quiet" onClick={() => onPrint("portrait")}>
              <Printer size={16} /> {selectedNotebook === "all" ? "전체 출력" : "선택 출력"}
            </button>
          </div>
          {notebookGroups.map((group) => (
            <article className="checklist-page portrait notebook-checklist-page" key={group.title}>
              <div className="checklist-title">
                <h3>{year}년 {month}월 {group.title}</h3>
              </div>
              <NotebookSourceTable group={group} monthDays={monthDays} month={month} />
              <table className="notebook-month-table legacy-notebook-month-table">
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>요일</th>
                    <th>전원</th>
                    <th>인터넷</th>
                    <th>충전기</th>
                    <th>보관 위치</th>
                    <th>비고</th>
                    <th>확인</th>
                  </tr>
                </thead>
                <tbody>
                  {monthDays.map((day) => (
                    <tr className={day.offDay ? "date-highlight" : ""} key={day.dateKey}>
                      <td>{month}/{day.day}</td>
                      <td>
                        {day.weekdayLabel}
                        {day.holidayName && <small className="holiday-inline">{day.holidayName}</small>}
                      </td>
                      <td className="empty-write-cell"></td>
                      <td className="empty-write-cell"></td>
                      <td className="empty-write-cell"></td>
                      <td className="empty-write-cell"></td>
                      <td className="empty-write-cell"></td>
                      <td className="empty-write-cell"></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function TextListEditor({
  title,
  value,
  onChange
}: {
  title: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-list-editor">
      <span>{title}</span>
      <textarea readOnly={isViewerMode} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}


