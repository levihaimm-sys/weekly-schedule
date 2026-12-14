"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { DAYS_SHORT, LESSON_STATUS, INSTRUCTOR_REQUEST_TYPES } from "@/lib/utils/constants";
import { formatTime, lessonGroupKey, smartSortLessons } from "@/lib/utils/date";
import { LessonEditDialog } from "./lesson-edit-dialog";
import { AddLessonDialog, type WeeklyLessonSeed } from "./add-lesson-dialog";
import { MultiSelectFilter } from "@/components/ui/multi-select-filter";
import { AlertTriangle, CheckCircle, Plus, X, Loader2, Search, ChevronDown, CheckSquare, Square, MousePointerClick } from "lucide-react";
import { bulkUpdateLessons, bulkDeleteLessons, bulkMarkAbsence, createLocation, setClientNotified } from "@/lib/actions/schedule";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { resolveFrameworkName } from "@/lib/utils/framework-label";
import { ClientInfo } from "./client-info";

interface WeeklyLesson {
  id: string;
  recurring_item_id?: string | null;
  group_name?: string | null;
  address?: string | null;
  client_name?: string | null;
  contact_name?: string | null;
  manager_name?: string | null;
  manager_phone?: string | null;
  framework?: string | null;
  framework_name?: string | null;
  field?: string | null;
  lesson_duration?: number | null;
  lessons_count?: number | null;
  notes?: string | null;
  lesson_date: string;
  start_time: string;
  status: string;
  change_notes: string | null;
  instructor_absence_request?: boolean;
  instructor_request_handled?: boolean;
  instructor_request_type?: string | null;
  instructor_notes?: string | null;
  client_notified?: boolean;
  instructor: { id: string; full_name: string } | null;
  substitute_instructor?: { id: string; full_name: string } | null;
  original_instructor?: { id: string; full_name: string } | null;
  location: {
    id: string;
    name: string;
    city: string;
    street?: string | null;
    age_group?: string | null;
    notes?: string | null;
    hide_notes_from_instructor?: boolean;
  } | null;
}

interface WeeklyGridProps {
  weekDates: string[];
  allLessons: WeeklyLesson[];
  instructors: { id: string; full_name: string }[];
  locations: { id: string; name: string; city: string; street?: string | null }[];
  cities?: string[];
  currentFilters?: { cities?: string[]; instructors?: string[]; changesOnly?: boolean };
}

// An absence that was resolved (substitute assigned / moved) — a make-up lesson.
function isMakeup(lesson: WeeklyLesson) {
  return (
    !!lesson.instructor_absence_request &&
    !!lesson.instructor_request_handled &&
    (!lesson.instructor_request_type || lesson.instructor_request_type === "absence")
  );
}

// The fixed-schedule instructor, when this week's lesson is taught by someone else.
function changedOriginalInstructor(lesson: WeeklyLesson) {
  const original = lesson.original_instructor;
  if (!original || original.id === lesson.instructor?.id) return null;
  return original;
}

function OriginalInstructorName({ lesson }: { lesson: WeeklyLesson }) {
  const original = changedOriginalInstructor(lesson);
  if (!original) return null;
  return <span className="font-medium text-muted-foreground"> ({original.full_name})</span>;
}

function MakeupTag() {
  return (
    <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-xs font-medium text-violet-700">
      השלמת חיסור
    </span>
  );
}

function getLessonBorderClass(lesson: WeeklyLesson, selected?: boolean) {
  if (selected) return "border-blue-400 bg-blue-50/60 ring-2 ring-blue-300";
  if (isMakeup(lesson)) return "border-violet-300 bg-violet-50/40";
  if (lesson.instructor_absence_request && lesson.instructor_request_handled) {
    return "border-yellow-300 bg-yellow-50/50";
  }
  if (lesson.instructor_absence_request) {
    return "border-red-300 bg-red-50/50";
  }
  if (!lesson.instructor) {
    return "border-red-200 bg-red-50/30";
  }
  return "border-border bg-background";
}

function RequestBadge({ lesson }: { lesson: WeeklyLesson }) {
  if (!lesson.instructor_absence_request || isMakeup(lesson)) return null;
  const reqType = lesson.instructor_request_type as keyof typeof INSTRUCTOR_REQUEST_TYPES | null;
  const handled = lesson.instructor_request_handled;

  return (
    <div className={`mt-1 flex items-center gap-1 text-[10px] ${handled ? "text-yellow-600" : "text-red-600"}`}>
      {handled ? <CheckCircle size={10} /> : <AlertTriangle size={10} />}
      {reqType ? INSTRUCTOR_REQUEST_TYPES[reqType] : "בקשה"}
      {handled && " - טופל"}
    </div>
  );
}

// Checkbox on an absence tile: did the client/manager get told? Toggles in place without
// opening the edit dialog.
function ClientNotifiedToggle({ lesson }: { lesson: WeeklyLesson }) {
  const router = useRouter();
  const [checked, setChecked] = useState(!!lesson.client_notified);
  const [saving, setSaving] = useState(false);

  useEffect(() => setChecked(!!lesson.client_notified), [lesson.client_notified]);

  if (!lesson.instructor_absence_request) return null;

  async function toggle(next: boolean) {
    setChecked(next);
    setSaving(true);
    const result = await setClientNotified(lesson.id, next);
    setSaving(false);
    if (result.error) {
      setChecked(!next);
      return;
    }
    router.refresh();
  }

  return (
    <label
      onClick={(e) => e.stopPropagation()}
      className={`mt-1 flex w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium ${
        checked ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={saving}
        onChange={(e) => toggle(e.target.checked)}
        className="h-3.5 w-3.5 accent-green-600"
      />
      לקוח קיבל עדכון
      {saving && <Loader2 size={10} className="animate-spin" />}
    </label>
  );
}

export function WeeklyGrid({ weekDates, allLessons, instructors, locations, cities, currentFilters }: WeeklyGridProps) {
  const router = useRouter();
  const [editingLesson, setEditingLesson] = useState<WeeklyLesson | null>(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const [addingToDate, setAddingToDate] = useState<string | null>(null);
  const [duplicateSeed, setDuplicateSeed] = useState<WeeklyLessonSeed | null>(null);
  const [localCities, setLocalCities] = usePersistedState<string[]>("weekly-tiles-cities", currentFilters?.cities ?? []);
  const [localInstructors, setLocalInstructors] = usePersistedState<string[]>("weekly-tiles-instructors", currentFilters?.instructors ?? []);
  const [localClients, setLocalClients] = usePersistedState<string[]>("weekly-tiles-clients", []);
  const [localChangesOnly, setLocalChangesOnly] = usePersistedState<boolean>("weekly-tiles-changes-only", currentFilters?.changesOnly ?? false);
  const [localMakeupsOnly, setLocalMakeupsOnly] = usePersistedState<boolean>("weekly-tiles-makeups-only", false);  const [showClient, setShowClient] = usePersistedState<boolean>("weekly-tiles-show-client", false);
  const [hideInstructor, setHideInstructor] = usePersistedState<boolean>("weekly-tiles-hide-instructor", false);
  const [showOriginalInstructor, setShowOriginalInstructor] = usePersistedState<boolean>("weekly-tiles-show-original-instructor", false);
  const [showNotes, setShowNotes] = usePersistedState<boolean>("weekly-tiles-show-notes", true);

  const clientOptions = useMemo(
    () => Array.from(new Set(allLessons.map((l) => l.client_name).filter((c): c is string => !!c))).sort(),
    [allLessons]
  );

  // Only offer instructors who actually have a lesson this week — not the full instructor
  // roster (which includes people with nothing scheduled).
  const instructorFilterOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const lesson of allLessons) {
      if (lesson.instructor) byId.set(lesson.instructor.id, lesson.instructor.full_name);
    }
    return instructors.filter((inst) => byId.has(inst.id));
  }, [allLessons, instructors]);

  const hasActiveFilters =
    localCities.length > 0 || localInstructors.length > 0 || localClients.length > 0 || localChangesOnly || localMakeupsOnly;

  function clearFilters() {
    setLocalCities([]);
    setLocalInstructors([]);
    setLocalClients([]);
    setLocalChangesOnly(false);
    setLocalMakeupsOnly(false);
  }

  // Multi-select state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<"absence" | "instructor" | "location" | "status" | "time" | "notes" | "date" | "delete" | null>(null);
  const [bulkAbsenceNote, setBulkAbsenceNote] = useState("");
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkInstructorId, setBulkInstructorId] = useState("");
  const [bulkLocationId, setBulkLocationId] = useState("");
  const [bulkStatus, setBulkStatus] = useState("cancelled");
  const [bulkTime, setBulkTime] = useState("");
  const [bulkNotes, setBulkNotes] = useState("");
  const [bulkDate, setBulkDate] = useState("");

  function toggleSelectMode() {
    setSelectMode((prev) => !prev);
    setSelectedIds(new Set());
    setBulkAction(null);
  }

  function toggleLesson(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setBulkAction(null);
  }

  function toggleDay(dateStr: string) {
    const dayIds = (lessonsByDay[dateStr] ?? []).map((l) => l.id);
    const allSelected = dayIds.length > 0 && dayIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        dayIds.forEach((id) => next.delete(id));
      } else {
        dayIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  async function executeBulkAction() {
    if (selectedIds.size === 0) return;
    setBulkLoading(true);
    const ids = Array.from(selectedIds);

    if (bulkAction === "delete") {
      const result = await bulkDeleteLessons(ids);
      setBulkLoading(false);
      if (!result.error) {
        clearSelection();
        setSelectMode(false);
        router.refresh();
      }
      return;
    }

    if (bulkAction === "absence") {
      const result = await bulkMarkAbsence(ids, bulkAbsenceNote);
      setBulkLoading(false);
      if (!result.error) {
        setBulkAbsenceNote("");
        clearSelection();
        setSelectMode(false);
        router.refresh();
      }
      return;
    }

    let updates: Parameters<typeof bulkUpdateLessons>[1] = {};
    if (bulkAction === "instructor") {
      updates = { instructor_id: bulkInstructorId || null };
    } else if (bulkAction === "location") {
      if (!bulkLocationId) { setBulkLoading(false); return; }
      updates = { location_id: bulkLocationId };
    } else if (bulkAction === "status") {
      updates = { status: bulkStatus };
    } else if (bulkAction === "time") {
      if (!bulkTime) { setBulkLoading(false); return; }
      updates = { start_time: `${bulkTime}:00` };
    } else if (bulkAction === "notes") {
      updates = { change_notes: bulkNotes };
    } else if (bulkAction === "date") {
      if (!bulkDate) { setBulkLoading(false); return; }
      updates = { lesson_date: bulkDate };
    }

    const result = await bulkUpdateLessons(ids, updates);
    setBulkLoading(false);
    if (!result.error) {
      clearSelection();
      setSelectMode(false);
      router.refresh();
    }
  }

  const lessonsByDay = useMemo(() => {
    let filtered = allLessons;
    if (localCities.length > 0) {
      filtered = filtered.filter((l) => localCities.includes(l.location?.city ?? ""));
    }
    if (localInstructors.length > 0) {
      const wantNoInstructor = localInstructors.includes("__no_instructor__");
      const instructorIds = localInstructors.filter((id) => id !== "__no_instructor__");
      filtered = filtered.filter((l) => {
        if (wantNoInstructor && !l.instructor) return true;
        return instructorIds.includes(l.instructor?.id ?? "");
      });
    }
    if (localClients.length > 0) {
      filtered = filtered.filter((l) => localClients.includes(l.client_name ?? ""));
    }
    // "שינויים" and "השלמות" are additive layers: each one alone shows only its own lessons
    // (never the regular ones), and turning on both shows the union.
    if (localChangesOnly || localMakeupsOnly) {
      // Pending absences that still need a make-up — resolved ones already carry the
      // "השלמת חיסור" tag on the board. A lesson with no instructor is treated like an
      // absent one: nobody is teaching it, so it also needs covering.
      const isMissing = (l: WeeklyLesson) =>
        !l.instructor ||
        (!!l.instructor_absence_request &&
          !l.instructor_request_handled &&
          (!l.instructor_request_type || l.instructor_request_type === "absence"));
      // A lesson that changed this week — excluding open absences, which belong to "השלמות".
      // "completed" is just an instructor confirmation, not a change, so it doesn't count.
      const isChanged = (l: WeeklyLesson) =>
        !(l.instructor_absence_request && !l.instructor_request_handled) &&
        (!!l.change_notes ||
          !!l.instructor_absence_request ||
          (l.status !== "scheduled" && l.status !== "completed"));
      filtered = filtered.filter(
        (l) => (localChangesOnly && isChanged(l)) || (localMakeupsOnly && isMissing(l))
      );
    }
    const byDay: Record<string, WeeklyLesson[]> = {};
    for (const dateStr of weekDates) byDay[dateStr] = [];
    for (const lesson of filtered) {
      if (byDay[lesson.lesson_date]) byDay[lesson.lesson_date].push(lesson);
    }
    return byDay;
  }, [allLessons, weekDates, localCities, localInstructors, localClients, localChangesOnly, localMakeupsOnly]);

  return (
    <>
      {/* Dropdown filters — first row */}
      {cities && cities.length > 0 && (
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1">
          <MultiSelectFilter
            wrapperClassName="relative w-36 shrink-0 sm:w-40"
            options={cities.map((city) => ({ value: city, label: city }))}
            selected={localCities}
            onChange={setLocalCities}
            placeholder="כל הערים"
          />
          <MultiSelectFilter
            wrapperClassName="relative w-36 shrink-0 sm:w-40"
            options={[
              { value: "__no_instructor__", label: "ללא מדריך" },
              ...instructorFilterOptions.map((inst) => ({ value: inst.id, label: inst.full_name })),
            ]}
            selected={localInstructors}
            onChange={setLocalInstructors}
            placeholder="כל המדריכים"
          />
          <MultiSelectFilter
            wrapperClassName="relative w-36 shrink-0 sm:w-40"
            options={clientOptions.map((client) => ({ value: client, label: client }))}
            selected={localClients}
            onChange={setLocalClients}
            placeholder="כל הלקוחות"
          />
        </div>
      )}
      {/* Toggle buttons — second row, below the dropdown filters */}
      {cities && cities.length > 0 && (
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setShowClient((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              showClient
                ? "border-teal-300 bg-teal-50 text-teal-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            הצג לקוח
          </button>
          <button
            type="button"
            onClick={() => setHideInstructor((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              hideInstructor
                ? "border-slate-400 bg-slate-100 text-slate-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            הסתר מדריך
          </button>
          <button
            type="button"
            onClick={() => setShowOriginalInstructor((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              showOriginalInstructor
                ? "border-sky-300 bg-sky-50 text-sky-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            מדריך מקורי
          </button>
          <button
            type="button"
            onClick={() => setShowNotes((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              showNotes
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            הצג הערות
          </button>
          <button
            type="button"
            onClick={() => setLocalChangesOnly((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              localChangesOnly
                ? "border-orange-300 bg-orange-50 text-orange-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            השלמות
          </button>
          <button
            type="button"
            onClick={() => setLocalMakeupsOnly((prev) => !prev)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              localMakeupsOnly
                ? "border-violet-300 bg-violet-50 text-violet-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            חיסורים
          </button>
          {/* Multi-select toggle */}
          <button
            type="button"
            onClick={toggleSelectMode}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              selectMode
                ? "border-blue-400 bg-blue-50 text-blue-700"
                : "border-border bg-background hover:bg-muted"
            }`}
          >
            <MousePointerClick size={14} />
            בחירה מרובה
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-100"
            >
              <X size={14} />
              נקה סינון
            </button>
          )}
        </div>
      )}

      {/* Bulk action bar */}
      {selectMode && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5">
          <span className="text-sm font-medium text-blue-700">
            {selectedIds.size} שיעורים נבחרו
          </span>
          <div className="flex flex-wrap gap-2 mr-auto">
            {selectedIds.size > 0 && (
              <>
                <button
                  onClick={() => setBulkAction("absence")}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    bulkAction === "absence"
                      ? "border-orange-400 bg-orange-100 text-orange-700"
                      : "border-orange-300 bg-background text-orange-600 hover:bg-orange-50"
                  }`}
                >
                  סמן חיסור
                </button>
                {(["instructor", "location", "status", "time", "date", "notes"] as const).map((action) => (
                  <button
                    key={action}
                    onClick={() => setBulkAction(action)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      bulkAction === action
                        ? "border-blue-400 bg-blue-100 text-blue-700"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {{ instructor: "שנה מדריך", location: "שנה מיקום", status: "שנה סטטוס", time: "שנה שעה", date: "שנה תאריך", notes: "הערות" }[action]}
                  </button>
                ))}
                <button
                  onClick={() => setBulkAction("delete")}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    bulkAction === "delete"
                      ? "border-red-400 bg-red-100 text-red-700"
                      : "border-red-200 bg-background text-red-600 hover:bg-red-50"
                  }`}
                >
                  מחק שיעורים
                </button>
                <button
                  onClick={clearSelection}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors"
                >
                  נקה בחירה
                </button>
              </>
            )}
          </div>

          {/* Bulk action controls */}
          {bulkAction === "absence" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <input
                type="text"
                value={bulkAbsenceNote}
                onChange={(e) => setBulkAbsenceNote(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") executeBulkAction(); }}
                placeholder="סיבה (לא חובה)..."
                autoFocus
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "instructor" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <div className="flex-1">
                <InstructorSearchSelect instructors={instructors} value={bulkInstructorId} onChange={setBulkInstructorId} />
              </div>
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "location" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <div className="flex-1">
                <LocationSearchSelect locations={locations} value={bulkLocationId} onChange={setBulkLocationId} />
              </div>
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} disabled={!bulkLocationId} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "status" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="scheduled">מתוכנן</option>
                <option value="completed">הושלם</option>
                <option value="cancelled">בוטל</option>
                <option value="substitute">מחליף</option>
              </select>
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "time" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <input
                type="time"
                value={bulkTime}
                onChange={(e) => setBulkTime(e.target.value)}
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} disabled={!bulkTime} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "notes" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <input
                type="text"
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                placeholder="הערה לשיעורים..."
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "date" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <BulkApplyButton loading={bulkLoading} onClick={executeBulkAction} disabled={!bulkDate} />
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}

          {bulkAction === "delete" && (
            <div className="flex w-full items-center gap-2 mt-2">
              <span className="flex-1 text-sm text-red-700">
                האם למחוק {selectedIds.size} שיעורים? פעולה זו בלתי הפיכה.
              </span>
              <button
                onClick={executeBulkAction}
                disabled={bulkLoading}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {bulkLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "מחק"}
              </button>
              <BulkCancelButton onClick={() => setBulkAction(null)} />
            </div>
          )}
        </div>
      )}

      {/* Mobile: Day tabs + single day list */}
      <div className="md:hidden">
        <div className="flex border-b border-border">
          {weekDates.map((dateStr, dayIndex) => {
            const date = new Date(dateStr + "T00:00:00");
            const dayLessons = lessonsByDay[dateStr] ?? [];
            const isSelected = dayIndex === selectedDay;
            return (
              <button
                key={dateStr}
                onClick={() => setSelectedDay(dayIndex)}
                className={`flex-1 py-3 text-center transition-colors relative ${
                  isSelected
                    ? "bg-secondary text-[#1C1917] font-bold"
                    : "hover:bg-muted"
                }`}
              >
                <p className="text-base font-bold">{DAYS_SHORT[dayIndex]}</p>
                <p className={`text-sm font-medium ${isSelected ? "text-[#1C1917]" : "text-[#1C1917]/80"}`}>
                  {format(date, "dd/MM")}
                </p>
                <p className={`text-sm ${isSelected ? "text-[#1C1917]/70" : "text-muted-foreground"}`}>
                  {dayLessons.length}
                </p>
              </button>
            );
          })}
        </div>

        <div className="space-y-2 p-3">
          {(() => {
            const dateStr = weekDates[selectedDay];
            const dayLessons = smartSortLessons(lessonsByDay[dateStr] ?? []);
            const allDaySelected = dayLessons.length > 0 && dayLessons.every((l) => selectedIds.has(l.id));
            return (
              <>
                {selectMode && dayLessons.length > 0 && (
                  <button
                    onClick={() => toggleDay(dateStr)}
                    className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                      allDaySelected
                        ? "border-blue-400 bg-blue-50 text-blue-700"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {allDaySelected ? <CheckSquare size={15} /> : <Square size={15} />}
                    {allDaySelected ? "בטל בחירת יום" : "בחר את כל היום"}
                  </button>
                )}
                {dayLessons.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground">
                    אין שיעורים ליום זה
                  </div>
                ) : (
                  dayLessons.map((lesson, index) => {
                    const prevLesson = index > 0 ? dayLessons[index - 1] : null;
                    const showSeparator = prevLesson && lessonGroupKey(prevLesson) !== lessonGroupKey(lesson);
                    const isSelected = selectedIds.has(lesson.id);
                    return (
                      <div key={lesson.id}>
                        {showSeparator && <div className="border-t-[3px] border-green-500 mb-2" />}
                        <MobileLessonCard
                          lesson={lesson}
                          onEdit={() => {
                            if (selectMode) toggleLesson(lesson.id);
                            else setEditingLesson(lesson);
                          }}
                          selectMode={selectMode}
                          selected={isSelected}
                          showClient={showClient}
                          hideInstructor={hideInstructor}
                          showOriginalInstructor={showOriginalInstructor}
                          showNotes={showNotes}
                        />
                      </div>
                    );
                  })
                )}
                <button
                  onClick={() => setAddingToDate(dateStr)}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border py-3 text-sm font-medium text-muted-foreground hover:border-foreground/30 hover:text-foreground transition-colors"
                >
                  <Plus size={16} />
                  הוסף שיעור
                </button>
              </>
            );
          })()}
        </div>
      </div>

      {/* Desktop: 5-column grid (Sun-Thu) */}
      <div className="hidden md:grid md:grid-cols-5 md:gap-3">
        {weekDates.map((dateStr, dayIndex) => {
          const dayLessons = smartSortLessons(lessonsByDay[dateStr] ?? []);
          const date = new Date(dateStr + "T00:00:00");
          return (
            <div key={dateStr} className="space-y-2">
              <div className="rounded-lg bg-secondary py-2 text-center relative">
                <p className="text-sm font-bold text-[#1C1917]">
                  {DAYS_SHORT[dayIndex]}
                </p>
                <p className="text-sm font-medium text-[#1C1917]">
                  {format(date, "dd/MM")}
                </p>
                {!selectMode && (
                  <button
                    onClick={() => setAddingToDate(dateStr)}
                    title="הוסף שיעור"
                    className="absolute top-1 left-1 rounded p-0.5 text-[#1C1917]/50 hover:bg-black/10 hover:text-[#1C1917] transition-colors"
                  >
                    <Plus size={15} />
                  </button>
                )}
                {selectMode && (lessonsByDay[dateStr] ?? []).length > 0 && (() => {
                  const dayIds = (lessonsByDay[dateStr] ?? []).map((l) => l.id);
                  const allSelected = dayIds.every((id) => selectedIds.has(id));
                  return (
                    <button
                      onClick={() => toggleDay(dateStr)}
                      title={allSelected ? "בטל בחירת יום" : "בחר יום"}
                      className="absolute top-1 left-1 rounded p-0.5 text-blue-600 hover:bg-black/10 transition-colors"
                    >
                      {allSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                    </button>
                  );
                })()}
              </div>
              <div className="space-y-2">
                {dayLessons.length === 0 ? (
                  <div
                    onClick={() => setAddingToDate(dateStr)}
                    className="cursor-pointer rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground hover:border-foreground/30 hover:text-foreground transition-colors"
                  >
                    אין שיעורים
                  </div>
                ) : (
                  dayLessons.map((lesson, index) => {
                    const prevLesson = index > 0 ? dayLessons[index - 1] : null;
                    const showSeparator = prevLesson && lessonGroupKey(prevLesson) !== lessonGroupKey(lesson);
                    const isSelected = selectedIds.has(lesson.id);
                    return (
                      <div key={lesson.id}>
                        {showSeparator && <div className="border-t-[3px] border-green-500 mb-2" />}
                        <div
                          onClick={() => {
                            if (selectMode) toggleLesson(lesson.id);
                            else setEditingLesson(lesson);
                          }}
                          className={`cursor-pointer rounded-lg border p-3 transition-shadow hover:shadow-md hover:border-secondary/30 ${getLessonBorderClass(lesson, isSelected)}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-[#1C1917]">
                              {formatTime(lesson.start_time)}
                              {lesson.lesson_duration ? (
                                <span className="font-medium text-muted-foreground"> · {lesson.lesson_duration} דק׳</span>
                              ) : null}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${
                                  lesson.status === "completed"
                                    ? "bg-green-50 text-green-700"
                                    : lesson.status === "cancelled"
                                      ? "bg-red-50 text-red-700"
                                      : "bg-blue-50 text-blue-700"
                                }`}
                              >
                                {LESSON_STATUS[lesson.status as keyof typeof LESSON_STATUS] ?? lesson.status}
                              </span>
                              {isMakeup(lesson) && <MakeupTag />}
                              {selectMode && (
                                isSelected
                                  ? <CheckSquare size={14} className="text-blue-600 shrink-0" />
                                  : <Square size={14} className="text-muted-foreground shrink-0" />
                              )}
                            </div>
                          </div>
                          {!hideInstructor && (
                            <p className="mt-1 text-base font-extrabold text-[#1C1917]">
                              {lesson.instructor?.full_name ?? (
                                <span className="text-red-600 font-medium">ללא מדריך</span>
                              )}
                              {showOriginalInstructor && <OriginalInstructorName lesson={lesson} />}
                            </p>
                          )}
                          <p className="mt-1 text-sm leading-tight">
                            {frameworkLabel(lesson)}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {(lesson.address || lesson.location?.street) && `${lesson.address || lesson.location?.street}, `}
                            {lesson.location?.city}
                          </p>
                          {showNotes && lesson.location?.notes && (
                            <p className={`mt-0.5 text-xs font-medium ${lesson.location.hide_notes_from_instructor ? "text-purple-600" : "text-amber-700"}`}>
                              📌 {lesson.location.notes}
                              {lesson.location.hide_notes_from_instructor && " 🔒"}
                            </p>
                          )}
                          {showNotes && lesson.notes && (
                            <p className="mt-0.5 whitespace-pre-line rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-900">
                              📝 {lesson.notes}
                            </p>
                          )}
                          {showClient && <ClientInfo item={lesson} />}
                          <RequestBadge lesson={lesson} />
                          {!selectMode && <ClientNotifiedToggle lesson={lesson} />}
                          {lesson.change_notes && (
                            <p className="mt-1 whitespace-pre-line rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-900">
                              📝 {lesson.change_notes}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Dialog */}
      {editingLesson && (
        <LessonEditDialog
          item={editingLesson}
          instructors={instructors}
          locations={locations}
          mode="lesson"
          open={!!editingLesson}
          onClose={() => setEditingLesson(null)}
          onDuplicate={() => {
            setDuplicateSeed({
              instructor: editingLesson.instructor,
              location: editingLesson.location,
              address: editingLesson.address,
              client_name: editingLesson.client_name,
              contact_name: editingLesson.contact_name,
              manager_name: editingLesson.manager_name,
              manager_phone: editingLesson.manager_phone,
              framework: editingLesson.framework,
              framework_name: editingLesson.group_name || editingLesson.framework_name,
              field: editingLesson.field,
              lesson_duration: editingLesson.lesson_duration,
              lessons_count: editingLesson.lessons_count,
              lesson_date: editingLesson.lesson_date,
              start_time: editingLesson.start_time,
              status: editingLesson.status,
            });
            setEditingLesson(null);
          }}
        />
      )}

      {/* Add / Duplicate Lesson Dialog */}
      {(addingToDate || duplicateSeed) && (
        <AddLessonDialog
          date={addingToDate ?? duplicateSeed!.lesson_date}
          seed={duplicateSeed}
          instructors={instructors}
          locations={locations}
          onClose={() => {
            setAddingToDate(null);
            setDuplicateSeed(null);
          }}
        />
      )}
    </>
  );
}

function BulkApplyButton({ loading, onClick, disabled }: { loading: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={loading || disabled}
      className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
    >
      {loading && <Loader2 size={13} className="animate-spin" />}
      החל
    </button>
  );
}

function BulkCancelButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted shrink-0">
      <X size={14} />
    </button>
  );
}

function frameworkLabel(lesson: WeeklyLesson): string {
  return resolveFrameworkName(lesson) || "—";
}

function MobileLessonCard({
  lesson,
  onEdit,
  selectMode,
  selected,
  showClient,
  hideInstructor,
  showOriginalInstructor,
  showNotes,
}: {
  lesson: WeeklyLesson;
  onEdit: () => void;
  selectMode?: boolean;
  selected?: boolean;
  showClient?: boolean;
  hideInstructor?: boolean;
  showOriginalInstructor?: boolean;
  showNotes?: boolean;
}) {
  return (
    <div
      onClick={onEdit}
      className={`cursor-pointer rounded-lg border p-4 transition-shadow active:shadow-md ${getLessonBorderClass(lesson, selected)}`}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-bold text-[#1C1917]">
            {formatTime(lesson.start_time)}
            {lesson.lesson_duration ? (
              <span className="font-medium text-muted-foreground"> · {lesson.lesson_duration} דק׳</span>
            ) : null}
          </p>
          {!hideInstructor && (
            <p className="mt-1 text-lg font-extrabold text-[#1C1917]">
              {lesson.instructor?.full_name ?? (
                <span className="font-medium text-red-600">ללא מדריך</span>
              )}
              {showOriginalInstructor && <OriginalInstructorName lesson={lesson} />}
            </p>
          )}
          <p className="mt-1 text-base leading-tight">
            {frameworkLabel(lesson)}
          </p>
          <p className="text-base text-muted-foreground">
            {(lesson.address || lesson.location?.street) && `${lesson.address || lesson.location?.street}, `}
            {lesson.location?.city}
          </p>
          {showNotes && lesson.location?.notes && (
            <p className={`mt-0.5 text-sm font-medium ${lesson.location.hide_notes_from_instructor ? "text-purple-600" : "text-amber-700"}`}>
              📌 {lesson.location.notes}
              {lesson.location.hide_notes_from_instructor && " 🔒"}
            </p>
          )}
          {showNotes && lesson.notes && (
            <p className="mt-0.5 whitespace-pre-line rounded bg-amber-100 px-2 py-1 text-sm font-bold text-amber-900">
              📝 {lesson.notes}
            </p>
          )}
          {showClient && <ClientInfo item={lesson} size="base" />}
        </div>
        <div className="flex items-center gap-2 self-start">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              lesson.status === "completed"
                ? "bg-green-50 text-green-700"
                : lesson.status === "cancelled"
                  ? "bg-red-50 text-red-700"
                  : "bg-blue-50 text-blue-700"
            }`}
          >
            {LESSON_STATUS[lesson.status as keyof typeof LESSON_STATUS] ?? lesson.status}
          </span>
          {isMakeup(lesson) && <MakeupTag />}
          {selectMode && (
            selected
              ? <CheckSquare size={18} className="text-blue-600 shrink-0" />
              : <Square size={18} className="text-muted-foreground shrink-0" />
          )}
        </div>
      </div>
      <RequestBadge lesson={lesson} />
      {!selectMode && <ClientNotifiedToggle lesson={lesson} />}
      {lesson.change_notes && (
        <p className="mt-1 whitespace-pre-line rounded bg-amber-100 px-2 py-1 text-sm font-bold text-amber-900">
          📝 {lesson.change_notes}
        </p>
      )}
    </div>
  );
}

// ─── Shared search-select components ─────────────────────────────────────────
// Exported for reuse by add-lesson-dialog.tsx (the add/duplicate lesson dialog).

export function InstructorSearchSelect({
  instructors,
  value,
  onChange,
}: {
  instructors: { id: string; full_name: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      setTimeout(() => searchInputRef.current?.focus(), 0);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [open]);

  const filtered = useMemo(() => {
    if (!search.trim()) return instructors;
    const term = search.trim().toLowerCase();
    return instructors.filter((i) => i.full_name.toLowerCase().includes(term));
  }, [instructors, search]);

  const selectedLabel = value
    ? instructors.find((i) => i.id === value)?.full_name ?? ""
    : "ללא מדריך";

  return (
    <div>
      <label className="mb-1 block text-sm font-medium">מדריך</label>
      <div ref={ref} className="relative">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
        >
          <span className={value ? "" : "text-muted-foreground"}>{selectedLabel}</span>
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div className="absolute top-full z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Search size={14} className="text-muted-foreground shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="חיפוש מדריך..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="max-h-48 overflow-y-auto">
              <button
                type="button"
                onClick={() => { onChange(""); setOpen(false); setSearch(""); }}
                className={`w-full px-3 py-2 text-sm text-right hover:bg-muted ${value === "" ? "bg-muted font-medium" : ""}`}
              >
                ללא מדריך
              </button>
              {filtered.length === 0 ? (
                <div className="px-3 py-3 text-sm text-muted-foreground text-center">לא נמצאו מדריכים</div>
              ) : (
                filtered.map((inst) => (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => { onChange(inst.id); setOpen(false); setSearch(""); }}
                    className={`w-full px-3 py-2 text-sm text-right hover:bg-muted ${value === inst.id ? "bg-muted font-medium" : ""}`}
                  >
                    {inst.full_name}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function LocationSearchSelect({
  locations,
  value,
  onChange,
}: {
  locations: { id: string; name: string; city: string; street?: string | null }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [newCity, setNewCity] = useState("");
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
        setCreating(false);
        setCreateError(null);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      setTimeout(() => searchInputRef.current?.focus(), 0);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [open]);

  const filtered = useMemo(() => {
    if (!search.trim()) return locations;
    const term = search.trim().toLowerCase();
    return locations.filter(
      (l) =>
        l.name.toLowerCase().includes(term) ||
        l.city.toLowerCase().includes(term) ||
        (l.street ?? "").toLowerCase().includes(term)
    );
  }, [locations, search]);

  const selected = locations.find((l) => l.id === value);
  const selectedLabel = selected
    ? `${selected.name} — ${selected.city}`
    : "בחר גן / מיקום";

  async function handleCreate() {
    if (!search.trim() || !newCity.trim()) return;
    setCreateLoading(true);
    setCreateError(null);
    const result = await createLocation({ name: search.trim(), city: newCity.trim() });
    setCreateLoading(false);
    if (result.error) {
      setCreateError(result.error);
      return;
    }
    onChange(result.id!);
    setOpen(false);
    setSearch("");
    setCreating(false);
    setNewCity("");
  }

  return (
    <div>
      <label className="mb-1 block text-sm font-medium">
        גן / מיקום <span className="text-destructive">*</span>
      </label>
      <div ref={ref} className="relative">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
        >
          <span className={value ? "" : "text-muted-foreground"}>{selectedLabel}</span>
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div className="absolute top-full z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Search size={14} className="text-muted-foreground shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setCreating(false); setCreateError(null); }}
                placeholder="חיפוש לפי שם גן, עיר..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="max-h-56 overflow-y-auto">
              {filtered.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => { onChange(loc.id); setOpen(false); setSearch(""); }}
                  className={`w-full px-3 py-2 text-sm text-right hover:bg-muted ${value === loc.id ? "bg-muted font-medium" : ""}`}
                >
                  <span className="font-medium">{loc.name}</span>
                  <span className="text-muted-foreground"> — {loc.city}</span>
                </button>
              ))}
              {/* Add new location option */}
              {search.trim() && !creating && (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="w-full px-3 py-2 text-sm text-right text-primary hover:bg-muted border-t border-border"
                >
                  + הוסף גן חדש &quot;{search.trim()}&quot;
                </button>
              )}
              {filtered.length === 0 && !search.trim() && (
                <div className="px-3 py-3 text-sm text-muted-foreground text-center">לא נמצאו מיקומים</div>
              )}
            </div>
            {/* Inline create form */}
            {creating && search.trim() && (
              <div className="border-t border-border p-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground">גן חדש: {search.trim()}</p>
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="עיר..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
                  onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
                  autoFocus
                />
                {createError && <p className="text-xs text-destructive">{createError}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCreate}
                    disabled={createLoading || !newCity.trim()}
                    className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
                  >
                    {createLoading ? "..." : "הוסף"}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCreating(false); setCreateError(null); }}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
                  >
                    ביטול
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
