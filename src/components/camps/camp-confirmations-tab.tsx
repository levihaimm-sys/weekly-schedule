"use client";

import { useRef, useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { saveCampConfirmation } from "@/lib/actions/camp-confirmations";

export interface CampConfirmationDayItem {
  client: string;
  city: string;
  count: number;
}

export interface CampConfirmationRow {
  instructorId: string;
  name: string;
  days: Record<string, CampConfirmationDayItem[]>; // date -> places that day
}

export interface CampConfirmationRecord {
  instructor_id: string;
  day_key: string;
  status: "approved" | "rejected" | null;
  note: string | null;
}

interface Props {
  sessionId: string;
  dates: string[];
  rows: CampConfirmationRow[];
  confirmations: CampConfirmationRecord[];
  isArchived: boolean;
}

type Entry = { status: "approved" | "rejected" | null; note: string };

const HEB_DAYS = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];

function dayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${HEB_DAYS[dow]} ${d}.${m}`;
}

export function CampConfirmationsTab({ sessionId, dates, rows, confirmations, isArchived }: Props) {
  const [entries, setEntries] = useState<Record<string, Entry>>(() => {
    const map: Record<string, Entry> = {};
    for (const c of confirmations) {
      map[`${c.instructor_id}|${c.day_key}`] = { status: c.status, note: c.note ?? "" };
    }
    return map;
  });
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function get(instructorId: string, dayKey: string): Entry {
    return entries[`${instructorId}|${dayKey}`] ?? { status: null, note: "" };
  }

  function persist(instructorId: string, dayKey: string, next: Entry) {
    setEntries((prev) => ({ ...prev, [`${instructorId}|${dayKey}`]: next }));
    startTransition(async () => {
      const res = await saveCampConfirmation({
        sessionId,
        instructorId,
        dayKey,
        status: next.status,
        note: next.note,
      });
      setError(res?.error ?? null);
    });
  }

  function toggleStatus(instructorId: string, dayKey: string, status: "approved" | "rejected") {
    const cur = get(instructorId, dayKey);
    persist(instructorId, dayKey, { ...cur, status: cur.status === status ? null : status });
  }

  function setNoteLocal(instructorId: string, dayKey: string, note: string) {
    const cur = get(instructorId, dayKey);
    setEntries((prev) => ({ ...prev, [`${instructorId}|${dayKey}`]: { ...cur, note } }));
  }

  // Note value when the field got focus — save on blur only if it changed.
  const noteAtFocus = useRef("");

  function saveNote(instructorId: string, dayKey: string) {
    const cur = get(instructorId, dayKey);
    if (cur.note.trim() === noteAtFocus.current.trim()) return;
    persist(instructorId, dayKey, cur);
  }

  // Summary counts over all instructor workdays
  let totalDays = 0;
  let approved = 0;
  let rejected = 0;
  let fullyApproved = 0;
  for (const r of rows) {
    const workDates = Object.keys(r.days);
    let allOk = workDates.length > 0;
    for (const d of workDates) {
      totalDays++;
      const s = get(r.instructorId, d).status;
      if (s === "approved") approved++;
      else {
        allOk = false;
        if (s === "rejected") rejected++;
      }
    }
    if (allOk) fullyApproved++;
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
        אין שיעורים משובצים למדריכים בתאריכי הקייטנה
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-lg border border-border bg-background px-3 py-1.5">
          {rows.length} מדריכים · {fullyApproved} אישרו הכל
        </span>
        <span className="rounded-lg border border-green-200 bg-green-50 px-3 py-1.5 text-green-700">
          ✓ {approved} ימים אושרו
        </span>
        <span className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-red-700">
          ✕ {rejected} ימים נדחו
        </span>
        <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-700">
          {totalDays - approved - rejected} ממתינים
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[900px] border-collapse text-sm">
          <thead>
            <tr className="bg-muted/50">
              <th className="sticky right-0 z-10 bg-muted px-3 py-2 text-right font-semibold">מדריך</th>
              {dates.map((d) => (
                <th key={d} className="border-r border-border px-3 py-2 text-right font-semibold">
                  {dayLabel(d)}
                </th>
              ))}
              <th className="border-r border-border px-3 py-2 text-right font-semibold">הערה כללית</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const workDates = Object.keys(r.days);
              const allOk = workDates.every((d) => get(r.instructorId, d).status === "approved");
              const anyRejected = workDates.some((d) => get(r.instructorId, d).status === "rejected");
              const general = get(r.instructorId, "general");
              return (
                <tr key={r.instructorId} className="border-t border-border align-top">
                  <td
                    className={`sticky right-0 z-10 whitespace-nowrap px-3 py-2 font-medium ${
                      allOk ? "bg-green-50" : anyRejected ? "bg-red-50" : "bg-background"
                    }`}
                  >
                    {r.name}
                  </td>
                  {dates.map((d) => {
                    const items = r.days[d];
                    if (!items) {
                      return <td key={d} className="border-r border-border bg-muted/20 px-3 py-2" />;
                    }
                    const e = get(r.instructorId, d);
                    return (
                      <td
                        key={d}
                        className={`border-r border-border px-3 py-2 ${
                          e.status === "approved" ? "bg-green-50" : e.status === "rejected" ? "bg-red-50" : ""
                        }`}
                      >
                        <div className="space-y-0.5">
                          {items.map((it, i) => (
                            <div key={i} className="text-xs leading-snug">
                              <span className="font-semibold">{it.count} שיעורים</span> · {it.city}
                              {it.client && <span className="text-muted-foreground"> ({it.client})</span>}
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isArchived}
                            onClick={() => toggleStatus(r.instructorId, d, "approved")}
                            title="אישר"
                            className={`rounded-md border p-1 transition-colors disabled:opacity-50 ${
                              e.status === "approved"
                                ? "border-green-600 bg-green-600 text-white"
                                : "border-border text-green-700 hover:bg-green-50"
                            }`}
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={isArchived}
                            onClick={() => toggleStatus(r.instructorId, d, "rejected")}
                            title="לא אישר"
                            className={`rounded-md border p-1 transition-colors disabled:opacity-50 ${
                              e.status === "rejected"
                                ? "border-red-600 bg-red-600 text-white"
                                : "border-border text-red-700 hover:bg-red-50"
                            }`}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={e.note}
                          disabled={isArchived}
                          placeholder="הערה"
                          onFocus={() => (noteAtFocus.current = e.note)}
                          onChange={(ev) => setNoteLocal(r.instructorId, d, ev.target.value)}
                          onBlur={() => saveNote(r.instructorId, d)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                          }}
                          className="mt-1.5 w-full rounded-md border border-border bg-background px-2 py-1 text-xs"
                        />
                      </td>
                    );
                  })}
                  <td className="border-r border-border px-3 py-2">
                    <textarea
                      value={general.note}
                      disabled={isArchived}
                      placeholder="הערה כללית למדריך"
                      rows={3}
                      onFocus={() => (noteAtFocus.current = general.note)}
                      onChange={(ev) => setNoteLocal(r.instructorId, "general", ev.target.value)}
                      onBlur={() => saveNote(r.instructorId, "general")}
                      className="w-full min-w-[160px] rounded-md border border-border bg-background px-2 py-1 text-xs"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
