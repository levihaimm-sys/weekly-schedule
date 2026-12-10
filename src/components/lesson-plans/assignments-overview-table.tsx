"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X, Download, Upload } from "lucide-react";
import { updateWeeklyAssignment, createWeeklyAssignment, assignAndDistributeEquipment } from "@/lib/actions/equipment";
import { updateRotationOrders, clearRotationOrder } from "@/lib/actions/instructors";
import { NO_HEADER_LESSON_PLAN_CATEGORIES } from "@/lib/utils/constants";
import type { LessonPlan } from "@/types/database";

interface Assignment {
  id: string;
  instructor_id: string;
  lesson_plan_id: string | null;
  week_start_date: string;
  is_permanent_change: boolean;
  equipment_distributed: boolean;
  instructor: { id: string; full_name: string };
  lesson_plan: { id: string; name: string; category: string; pdf_path: string | null; week_number: number } | null;
}

interface OrderedInstructor {
  id: string;
  full_name: string;
  rotation_order: number;
}

interface EditingCell {
  week: string;
  instructorId: string;
  instructorName: string;
  assignmentId: string | null;
  currentLessonPlanId: string | null;
  currentLessonPlanName: string;
  isDistributed: boolean;
}

interface EquipmentItem {
  equipment_id: string;
  equipment_name: string;
  quantity: number;
}

interface AssignmentsOverviewTableProps {
  assignments: Assignment[];
  instructorCities: Record<string, string>;
  currentWeekStart: string;
  lessonPlansByCategory: Record<string, LessonPlan[]>;
  orderedInstructors: OrderedInstructor[];
  weeks: string[];
}

export function AssignmentsOverviewTable({
  assignments: initialAssignments,
  instructorCities,
  currentWeekStart,
  lessonPlansByCategory,
  orderedInstructors,
  weeks,
}: AssignmentsOverviewTableProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Local copy so a single cell edit updates instantly instead of waiting on a full
  // server round-trip (router.refresh() re-fetches the whole multi-week table and feels
  // like a page reload). Only re-synced from the server when the prop itself changes
  // (e.g. after an import), not after our own optimistic edits.
  const [assignments, setAssignments] = useState(initialAssignments);
  useEffect(() => {
    setAssignments(initialAssignments);
  }, [initialAssignments]);
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [selectedLessonPlanId, setSelectedLessonPlanId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [replaceMode, setReplaceMode] = useState(true);
  const [importResult, setImportResult] = useState<{
    created: number;
    updated: number;
    deleted: number;
    skipped: number;
    unknownInstructors: string[];
    unknownLessonPlans: string[];
    instructorsWithoutOrder: { name: string; id: string }[];
    instructorsToRemove?: { name: string; id: string }[];
  } | null>(null);
  const [rotationDialog, setRotationDialog] = useState<{ name: string; id: string }[]>([]);
  const [rotationInputs, setRotationInputs] = useState<Record<string, string>>({});
  const [savingRotation, setSavingRotation] = useState(false);
  const [rotationError, setRotationError] = useState<string | null>(null);
  const [removeDialog, setRemoveDialog] = useState<{ name: string; id: string }[]>([]);
  const [removingFromTable, setRemovingFromTable] = useState(false);
  const [dialogEquipment, setDialogEquipment] = useState<EquipmentItem[]>([]);
  const [loadingEquipment, setLoadingEquipment] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stickyHeaderRef = useRef<HTMLTableCellElement>(null);
  const currentWeekHeaderRef = useRef<HTMLTableCellElement>(null);

  // On load, scroll horizontally so the current week is in view (with one previous
  // week visible to its right). Earlier weeks remain reachable by scrolling right,
  // later weeks by scrolling left (RTL table).
  useEffect(() => {
    const container = scrollContainerRef.current;
    const currentTh = currentWeekHeaderRef.current;
    const stickyTh = stickyHeaderRef.current;
    if (!container || !currentTh || !stickyTh) return;
    const thRect = currentTh.getBoundingClientRect();
    const targetRight = stickyTh.getBoundingClientRect().left - thRect.width;
    container.scrollBy({ left: thRect.right - targetRight });
  }, [currentWeekStart, weeks]);

  // Use ordered instructors from DB; fall back to extracting from assignments
  const instructors = useMemo(() => {
    if (orderedInstructors.length > 0) {
      return orderedInstructors.map((inst) => ({
        id: inst.id,
        name: inst.full_name,
        city: instructorCities[inst.id] ?? "",
      }));
    }
    // Fallback: extract from assignments
    const map = new Map<string, { id: string; name: string; city: string }>();
    for (const a of assignments) {
      if (!map.has(a.instructor_id)) {
        map.set(a.instructor_id, {
          id: a.instructor_id,
          name: a.instructor.full_name,
          city: instructorCities[a.instructor_id] ?? "",
        });
      }
    }
    return [...map.values()];
  }, [orderedInstructors, assignments, instructorCities]);

  const assignmentMap = useMemo(() => {
    const map: Record<string, Record<string, Assignment>> = {};
    for (const a of assignments) {
      if (!map[a.week_start_date]) map[a.week_start_date] = {};
      map[a.week_start_date][a.instructor_id] = a;
    }
    return map;
  }, [assignments]);

  // Determine which weeks are in the past (before current week) - these are read-only
  const isPastWeek = (week: string) => week < currentWeekStart;

  function formatWeekDate(dateStr: string) {
    const d = new Date(dateStr + "T00:00:00");
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  async function handleCellClick(week: string, inst: { id: string; name: string }) {
    if (isPastWeek(week)) return;
    const assignment = assignmentMap[week]?.[inst.id];
    const currentLessonPlanId = assignment?.lesson_plan_id ?? null;
    const currentLessonPlanName = assignment?.lesson_plan?.name ?? "";
    // If assignment exists but has no lesson plan → show "__none__"; if no assignment → show ""
    const initialSelection = assignment
      ? (currentLessonPlanId ?? "__none__")
      : "";
    setEditingCell({
      week,
      instructorId: inst.id,
      instructorName: inst.name,
      assignmentId: assignment?.id ?? null,
      currentLessonPlanId,
      currentLessonPlanName,
      isDistributed: assignment?.equipment_distributed ?? false,
    });
    setSelectedLessonPlanId(initialSelection);
    setDialogEquipment([]);
    if (currentLessonPlanId) {
      setLoadingEquipment(true);
      const res = await fetch(`/api/lesson-plans/${currentLessonPlanId}/equipment`);
      if (res.ok) {
        const data = await res.json();
        setDialogEquipment(data.equipment ?? []);
      }
      setLoadingEquipment(false);
    }
  }

  function findLessonPlan(id: string | null) {
    if (!id) return null;
    for (const plans of Object.values(lessonPlansByCategory)) {
      const found = plans.find((p) => p.id === id);
      if (found) {
        return {
          id: found.id,
          name: found.name,
          category: found.category,
          pdf_path: found.pdf_path,
          week_number: found.week_number,
        };
      }
    }
    return null;
  }

  async function handleSave(isPermanent: boolean) {
    if (!editingCell || selectedLessonPlanId === "") return;
    setSaving(true);

    const lessonPlanId = selectedLessonPlanId === "__none__" ? null : selectedLessonPlanId;
    const lessonPlan = findLessonPlan(lessonPlanId);

    try {
      if (editingCell.assignmentId) {
        const result = await updateWeeklyAssignment(editingCell.assignmentId, lessonPlanId, isPermanent);
        if (!result.success) {
          alert("שגיאה בשמירה: " + result.error);
          return;
        }
        const assignmentId = editingCell.assignmentId;
        setAssignments((prev) =>
          prev.map((a) =>
            a.id === assignmentId
              ? { ...a, lesson_plan_id: lessonPlanId, lesson_plan: lessonPlan, is_permanent_change: isPermanent }
              : a
          )
        );
      } else {
        const result = await createWeeklyAssignment(
          editingCell.instructorId,
          lessonPlanId,
          editingCell.week,
          isPermanent
        );
        if (!result.success || !result.data) {
          alert("שגיאה בשמירה: " + result.error);
          return;
        }
        setAssignments((prev) => [
          ...prev,
          {
            id: result.data.id,
            instructor_id: editingCell.instructorId,
            lesson_plan_id: lessonPlanId,
            week_start_date: editingCell.week,
            is_permanent_change: isPermanent,
            equipment_distributed: false,
            instructor: { id: editingCell.instructorId, full_name: editingCell.instructorName },
            lesson_plan: lessonPlan,
          },
        ]);
      }
      setEditingCell(null);
    } catch (err) {
      console.error("Error saving assignment:", err);
      alert("שגיאה בשמירה");
    } finally {
      setSaving(false);
    }
  }

  function handleExport() {
    // Same layout as the screen: dates across the top, one row per instructor
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const header = ["מדריכה", ...weeks];
    const csvRows = [header.join(",")];

    for (const inst of instructors) {
      const row = [q(inst.name)];
      for (const week of weeks) {
        const name = assignmentMap[week]?.[inst.id]?.lesson_plan?.name ?? "";
        row.push(q(name));
      }
      csvRows.push(row.join(","));
    }

    const csv = "\uFEFF" + csvRows.join("\n"); // BOM for Excel Hebrew support
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `assignments-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setImportResult(null);

    try {
      const text = await file.text();
      // Strip BOM if present
      const content = text.startsWith("\uFEFF") ? text.slice(1) : text;
      const lines = content.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) return;

      const headerCols = parseCSVLine(lines[0]);
      const bodyRows = lines.slice(1).map(parseCSVLine);
      // New layout: dates across the top, one row per instructor.
      // Old layout (still accepted): dates down the side, instructors across.
      const datesAcross = headerCols.slice(1).some((c) => normalizeDate(c.trim()));

      let instructorNames: string[];
      const rows: { date: string; assignments: { instructorName: string; lessonPlanName: string }[] }[] = [];

      if (datesAcross) {
        const valid = bodyRows.filter((cols) => (cols[0] ?? "").trim());
        instructorNames = valid.map((cols) => cols[0].trim());
        headerCols.forEach((raw, colIdx) => {
          if (colIdx === 0) return;
          const date = normalizeDate(raw.trim());
          if (!date) return;
          rows.push({
            date,
            assignments: valid.map((cols) => ({
              instructorName: cols[0].trim(),
              lessonPlanName: (cols[colIdx] ?? "").trim(),
            })),
          });
        });
      } else {
        instructorNames = headerCols.slice(1);
        for (const cols of bodyRows) {
          const date = normalizeDate(cols[0]?.trim());
          if (!date) continue;
          rows.push({
            date,
            assignments: instructorNames.map((name, idx) => ({
              instructorName: name.trim(),
              lessonPlanName: (cols[idx + 1] ?? "").trim(),
            })),
          });
        }
      }

      const res = await fetch("/api/lesson-plans/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows, replace: replaceMode, csvInstructorNames: instructorNames.map((n) => n.trim()) }),
      });

      const result = await res.json();
      setImportResult(result);

      if (result.instructorsWithoutOrder?.length > 0) {
        setRotationDialog(result.instructorsWithoutOrder);
        setRotationInputs(
          Object.fromEntries(result.instructorsWithoutOrder.map((i: { name: string; id: string }) => [i.id, ""]))
        );
      }

      if (result.instructorsToRemove?.length > 0) {
        setRemoveDialog(result.instructorsToRemove);
      }

      if (result.created > 0 || result.updated > 0 || result.deleted > 0) {
        // Delay refresh so the success message is visible before re-render
        setTimeout(() => {
          startTransition(() => router.refresh());
        }, 2000);
      }
    } finally {
      setImporting(false);
      // Reset file input so same file can be re-imported
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleLessonPlanSelect(lessonPlanId: string) {
    setSelectedLessonPlanId(lessonPlanId);
    setDialogEquipment([]);
    if (!lessonPlanId || lessonPlanId === "__none__") return;
    setLoadingEquipment(true);
    const res = await fetch(`/api/lesson-plans/${lessonPlanId}/equipment`);
    if (res.ok) {
      const data = await res.json();
      setDialogEquipment(data.equipment ?? []);
    }
    setLoadingEquipment(false);
  }

  async function handleDistribute() {
    if (!editingCell || !selectedLessonPlanId) return;
    setDistributing(true);
    try {
      const isNew = !editingCell.assignmentId;
      const planChanged = selectedLessonPlanId !== editingCell.currentLessonPlanId;
      const result = await assignAndDistributeEquipment({
        assignmentId: editingCell.assignmentId,
        instructorId: editingCell.instructorId,
        weekStartDate: editingCell.week,
        lessonPlanId: selectedLessonPlanId,
        planChanged,
      });
      if (!result.success) {
        alert("שגיאה באישור חלוקת ציוד: " + result.error);
        return;
      }
      const assignmentId = result.assignmentId;
      const lessonPlan = findLessonPlan(selectedLessonPlanId);
      if (isNew) {
        setAssignments((prev) => [
          ...prev,
          {
            id: assignmentId,
            instructor_id: editingCell.instructorId,
            lesson_plan_id: selectedLessonPlanId,
            week_start_date: editingCell.week,
            is_permanent_change: false,
            equipment_distributed: true,
            instructor: { id: editingCell.instructorId, full_name: editingCell.instructorName },
            lesson_plan: lessonPlan,
          },
        ]);
      } else {
        setAssignments((prev) =>
          prev.map((a) =>
            a.id === assignmentId
              ? { ...a, lesson_plan_id: selectedLessonPlanId, lesson_plan: lessonPlan, equipment_distributed: true }
              : a
          )
        );
      }
      setEditingCell(null);
    } finally {
      setDistributing(false);
    }
  }

  async function handleSaveRotation() {
    const updates = rotationDialog
      .map((inst) => ({
        id: inst.id,
        rotation_order: parseInt(rotationInputs[inst.id] ?? "", 10),
      }))
      .filter((u) => !isNaN(u.rotation_order));

    if (updates.length === 0) {
      setRotationError("יש להזין מיקום לפחות למדריכה אחת");
      return;
    }
    setRotationError(null);
    setSavingRotation(true);
    try {
      await updateRotationOrders(updates);
      setRotationDialog([]);
      startTransition(() => router.refresh());
    } finally {
      setSavingRotation(false);
    }
  }

  async function handleRemoveFromTable() {
    setRemovingFromTable(true);
    try {
      await clearRotationOrder(removeDialog.map((i) => i.id));
      setRemoveDialog([]);
      startTransition(() => router.refresh());
    } finally {
      setRemovingFromTable(false);
    }
  }

  // Accepts YYYY-MM-DD, DD/MM/YYYY, or DD/MM/YY → returns YYYY-MM-DD or null
  function normalizeDate(raw: string | undefined): string | null {
    if (!raw) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const slashMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slashMatch) {
      const [, d, m, y] = slashMatch;
      const year = y.length === 2 ? `20${y}` : y;
      return `${year}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
    return null;
  }

  function parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        result.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }

  if (instructors.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
        <p>אין מדריכות עם סדר רוטציה מוגדר.</p>
        <p className="text-sm mt-2">
          יש להריץ את הסקריפט <code>scripts/add-rotation-order.sql</code> ב-Supabase כדי להגדיר את סדר הרוטציה.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Export / Import toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={handleExport}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
        >
          <Download size={15} />
          ייצוא CSV
        </button>

        <label
          className={`flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
            importing ? "opacity-50 cursor-not-allowed" : "hover:bg-muted"
          }`}
        >
          <Upload size={15} />
          {importing ? "מייבא..." : "ייבוא CSV"}
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            className="hidden"
            disabled={importing}
            onChange={handleImport}
          />
        </label>

        <label className="flex items-center gap-2 cursor-pointer text-sm select-none">
          <input
            type="checkbox"
            checked={replaceMode}
            onChange={(e) => setReplaceMode(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300"
          />
          <span className={replaceMode ? "font-medium text-red-600" : "text-muted-foreground"}>
            מחק והחלף (מוחק נתונים קיימים לפני ייבוא)
          </span>
        </label>

        {importResult && (
          <div
            className={`rounded-lg border px-3 py-2 text-sm ${
              importResult.unknownInstructors.length > 0 || importResult.unknownLessonPlans.length > 0
                ? "border-yellow-300 bg-yellow-50 text-yellow-800"
                : "border-green-300 bg-green-50 text-green-800"
            }`}
          >
            <span>
              נוצרו: {importResult.created} | עודכנו: {importResult.updated}
              {importResult.deleted > 0 && ` | נמחקו: ${importResult.deleted}`}
              {" "}| דולגו: {importResult.skipped}
            </span>
            {importResult.unknownInstructors.length > 0 && (
              <div className="mt-1 text-xs">מדריכות לא נמצאו במערכת (יש להוסיף דרך דף המדריכות): {importResult.unknownInstructors.join(", ")}</div>
            )}
            {importResult.unknownLessonPlans.length > 0 && (
              <div className="mt-1 text-xs">מערכי שיעור לא מזוהים: {importResult.unknownLessonPlans.join(", ")}</div>
            )}
          </div>
        )}
      </div>

      <div ref={scrollContainerRef} className="overflow-auto rounded-lg border border-border max-h-[calc(100vh-200px)]">
        <table className="border-collapse text-sm" dir="rtl">
          <thead className="sticky top-0 z-20">
            <tr className="bg-secondary text-[#1C1917]">
              <th ref={stickyHeaderRef} className="sticky right-0 z-30 border border-secondary/70 bg-secondary px-3 py-2 text-center font-bold whitespace-nowrap">
                מדריכה
              </th>
              <th className="border border-secondary/70 px-2 py-2 text-center text-xs font-normal whitespace-nowrap">
                ישוב
              </th>
              {weeks.map((week) => {
                const isCurrentWeek = week === currentWeekStart;
                return (
                  <th
                    key={week}
                    ref={isCurrentWeek ? currentWeekHeaderRef : undefined}
                    className={`border border-secondary/60 px-2 py-1.5 text-center text-xs font-medium whitespace-nowrap ${
                      isCurrentWeek ? "bg-amber-200 text-amber-900" : ""
                    }`}
                  >
                    {formatWeekDate(week)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {instructors.map((inst) => (
              <tr key={inst.id} className="hover:bg-muted/30">
                <td className="sticky right-0 z-10 border border-border bg-background px-3 py-2 text-center font-bold whitespace-nowrap">
                  {inst.name}
                </td>
                <td className="border border-border px-2 py-1.5 text-center text-xs text-muted-foreground whitespace-nowrap">
                  {inst.city || "—"}
                </td>
                {weeks.map((week) => {
                  const isCurrentWeek = week === currentWeekStart;
                  const past = isPastWeek(week);
                  const assignment = assignmentMap[week]?.[inst.id];
                  const lessonName = assignment?.lesson_plan?.name ?? "";
                  const isEditing =
                    editingCell?.week === week && editingCell?.instructorId === inst.id;
                  return (
                    <td
                      key={week}
                      onClick={() => handleCellClick(week, inst)}
                      className={`border border-border px-2 py-1.5 text-center text-xs whitespace-nowrap transition-colors ${
                        past
                          ? "text-muted-foreground cursor-default bg-gray-50/50"
                          : "cursor-pointer"
                      } ${
                        isEditing
                          ? "bg-primary/20 ring-2 ring-primary ring-inset"
                          : isCurrentWeek
                            ? "bg-amber-50 hover:bg-amber-100"
                            : past
                              ? ""
                              : "hover:bg-primary/5"
                      } ${!lessonName ? "text-muted-foreground/50" : ""}`}
                    >
                      {lessonName || "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Rotation Order Dialog — shown after import when instructors have no rotation_order */}
      {rotationDialog.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="mx-4 w-full max-w-md rounded-xl border border-border bg-background p-6 shadow-2xl" dir="rtl">
            <h3 className="text-lg font-bold mb-2">מדריכות חדשות בטבלה</h3>
            <p className="text-sm text-muted-foreground mb-4">
              המדריכות הבאות קיימות במערכת אך לא מוגדרות בטבלת ההקצאות.
              הגדר מיקום לכל אחת כדי שתופיע בטבלה (1 = ראשונה).
            </p>
            <div className="space-y-3 mb-6">
              {rotationDialog.map((inst) => (
                <div key={inst.id} className="flex items-center justify-between gap-3">
                  <span className="font-medium text-sm">{inst.name}</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="מיקום"
                    value={rotationInputs[inst.id] ?? ""}
                    onChange={(e) =>
                      setRotationInputs((prev) => ({ ...prev, [inst.id]: e.target.value }))
                    }
                    className="w-24 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-center"
                  />
                </div>
              ))}
            </div>
            {rotationError && (
              <p className="text-sm text-red-600 mb-3">{rotationError}</p>
            )}
            <div className="flex gap-2">
              <button
                onClick={handleSaveRotation}
                disabled={savingRotation}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {savingRotation ? "שומר..." : "שמור והוסף לטבלה"}
              </button>
              <button
                onClick={() => { setRotationDialog([]); setRotationError(null); }}
                disabled={savingRotation}
                className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
              >
                דלג
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove from rotation dialog — instructors in table but not in the imported CSV */}
      {removeDialog.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="mx-4 w-full max-w-md rounded-xl border border-border bg-background p-6 shadow-2xl" dir="rtl">
            <h3 className="text-lg font-bold mb-2">מדריכות שלא נמצאו בקובץ ה-CSV</h3>
            <p className="text-sm text-muted-foreground mb-4">
              המדריכות הבאות מופיעות בטבלה אך אינן בקובץ שייבאת.
              האם להסיר אותן מהטבלה (ניתן להוסיף מחדש בהמשך)?
            </p>
            <ul className="mb-6 space-y-1">
              {removeDialog.map((inst) => (
                <li key={inst.id} className="text-sm font-medium">• {inst.name}</li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button
                onClick={handleRemoveFromTable}
                disabled={removingFromTable}
                className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {removingFromTable ? "מסיר..." : "כן, הסר מהטבלה"}
              </button>
              <button
                onClick={() => setRemoveDialog([])}
                disabled={removingFromTable}
                className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
              >
                השאר בטבלה
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Dialog */}
      {editingCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => setEditingCell(null)}
        >
          <div
            className="mx-4 w-full max-w-md rounded-xl border border-border bg-background p-6 shadow-2xl overflow-y-auto max-h-[90vh]"
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">עריכת הקצאה</h3>
              <button
                onClick={() => setEditingCell(null)}
                className="rounded-lg p-1 hover:bg-muted"
              >
                <X size={20} />
              </button>
            </div>

            {/* Info */}
            <div className="mb-4 rounded-lg bg-muted p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">מדריכה:</span>
                <span className="font-medium">{editingCell.instructorName}</span>
              </div>
              <div className="flex justify-between mt-1">
                <span className="text-muted-foreground">שבוע:</span>
                <span className="font-medium">{formatWeekDate(editingCell.week)}</span>
              </div>
              {editingCell.currentLessonPlanName && (
                <div className="flex justify-between mt-1">
                  <span className="text-muted-foreground">מערך נוכחי:</span>
                  <span className="font-medium">{editingCell.currentLessonPlanName}</span>
                </div>
              )}
            </div>

            {/* Lesson plan selector */}
            <div className="mb-4">
              <label className="block text-sm font-medium mb-2">בחר מערך שיעור</label>
              <select
                value={selectedLessonPlanId}
                onChange={(e) => handleLessonPlanSelect(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">-- בחר מערך --</option>
                <option value="__none__">ללא שיעור (לא מלמד שבוע זה)</option>
                {Object.entries(lessonPlansByCategory).map(([category, plans]) =>
                  NO_HEADER_LESSON_PLAN_CATEGORIES.includes(category) ? (
                    plans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name}
                      </option>
                    ))
                  ) : (
                    <optgroup key={category} label={category}>
                      {plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name}
                        </option>
                      ))}
                    </optgroup>
                  )
                )}
              </select>
            </div>

            {/* Equipment list */}
            {loadingEquipment && (
              <p className="mb-4 text-xs text-muted-foreground">טוען ציוד...</p>
            )}
            {!loadingEquipment && dialogEquipment.length > 0 && (
              <div className="mb-4 rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs font-medium text-muted-foreground mb-2">רשימת ציוד:</p>
                <ul className="space-y-1">
                  {dialogEquipment.map((item) => (
                    <li key={item.equipment_id} className="flex justify-between text-sm">
                      <span>{item.equipment_name}</span>
                      <span className="font-medium text-muted-foreground">{item.quantity} יח׳</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!loadingEquipment && selectedLessonPlanId && dialogEquipment.length === 0 && (
              <p className="mb-4 text-xs text-muted-foreground">אין ציוד מוגדר למערך זה.</p>
            )}

            {/* Distribution status */}
            {editingCell.isDistributed && (
              <div className="mb-4 rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-700">
                ✓ ציוד כבר חולק למדריכה זו
              </div>
            )}

            {/* Action buttons */}
            {(() => {
              const nothingSelected = selectedLessonPlanId === "";
              const effectivePlanId = selectedLessonPlanId === "__none__" ? null : (selectedLessonPlanId || null);
              // noChange only applies when an assignment already exists — without one, any selection creates a new record
              const noChange = editingCell.assignmentId !== null && effectivePlanId === editingCell.currentLessonPlanId;
              return (
              <div className="flex flex-col gap-2">
              {/* Distribute button — only for real lesson plans */}
              {selectedLessonPlanId !== "__none__" && (
              <button
                onClick={handleDistribute}
                disabled={!selectedLessonPlanId || distributing || saving}
                className="w-full rounded-lg bg-green-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {distributing ? "מאשר..." : editingCell.isDistributed ? "חלק ציוד מחדש" : "אשר חלוקת ציוד"}
              </button>
              )}
              <button
                onClick={() => handleSave(false)}
                disabled={nothingSelected || noChange || saving || distributing}
                className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "שומר..." : "שינוי חד-פעמי (ללא חלוקת ציוד)"}
              </button>
              <button
                onClick={() => handleSave(true)}
                disabled={nothingSelected || noChange || selectedLessonPlanId === "__none__" || saving || distributing}
                className="w-full rounded-lg bg-purple-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "שומר..." : "שינוי קבוע (משפיע על כל המדריכות)"}
              </button>
              <button
                onClick={() => setEditingCell(null)}
                disabled={saving || distributing}
                className="w-full rounded-lg border border-border px-4 py-2 text-sm transition-colors hover:bg-muted"
              >
                ביטול
              </button>
            </div>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}
