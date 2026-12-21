"use client";

import { Fragment, useState, useTransition } from "react";
import { DAYS_SHORT } from "@/lib/utils/constants";
import { getClientReportData, ClientReportData, ClientReportLesson } from "@/lib/actions/reports";
import { compareCoordinators } from "@/lib/utils/client-report";
import { Loader2, Download, Printer } from "lucide-react";

const MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatTime(t: string) {
  return t?.slice(0, 5) ?? "";
}

function getDayName(dateStr: string) {
  return DAYS_SHORT[new Date(dateStr).getDay()];
}

const statusLabel: Record<string, string> = {
  scheduled: "מתוכנן",
  completed: "הושלם",
  cancelled: "בוטל",
  substitute: "מחליף",
};

const statusColor: Record<string, string> = {
  scheduled: "bg-blue-50 text-blue-700",
  completed: "bg-green-100 text-green-700",
  cancelled: "bg-red-50 text-red-600",
  substitute: "bg-purple-50 text-purple-700",
};

export function ClientReportForm({
  clients,
  bySettlement = false,
}: {
  clients: string[];
  // Group by the frame's settlement instead of the location's city (the אופק report); the client is fixed
  bySettlement?: boolean;
}) {
  const now = new Date();
  const [client, setClient] = useState<string>(clients[0] ?? "");
  const placeLabel = bySettlement ? "יישוב" : "עיר";
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [mode, setMode] = useState<"full" | "summary">("full");
  const [showSigs, setShowSigs] = useState(true);
  const [showInstructor, setShowInstructor] = useState(true);
  const [report, setReport] = useState<ClientReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [downloading, setDownloading] = useState(false);

  function handleSubmit() {
    setError(null);
    startTransition(async () => {
      const result = await getClientReportData(client, month, year, bySettlement);
      if (result.error) {
        setError(result.error);
      } else {
        setReport(result.data!);
      }
    });
  }

  async function handleDownload() {
    setDownloading(true);
    setError(null);
    try {
      const response = await fetch("/api/reports/generate-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientName: client, month, year, mode }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.error ?? "שגיאה ביצירת הדוח");
        return;
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `דוח ללקוח - ${client} - ${MONTHS[month - 1]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setError("שגיאה בחיבור לשרת");
    } finally {
      setDownloading(false);
    }
  }

  // Group lessons by city — or by coordinator, then city, for clients that have coordinators
  type CityGroup = { coordinator: string | undefined; city: string; lessons: ClientReportLesson[] };
  const groups: CityGroup[] | null = report
    ? [
        ...report.lessons
          .reduce((acc, lesson) => {
            const key = `${lesson.coordinator ?? ""}\u0000${lesson.city}`;
            if (!acc.has(key)) acc.set(key, { coordinator: lesson.coordinator, city: lesson.city, lessons: [] });
            acc.get(key)!.lessons.push(lesson);
            return acc;
          }, new Map<string, CityGroup>())
          .values(),
      ].sort(
        (a, b) =>
          compareCoordinators(a.coordinator ?? "", b.coordinator ?? "") || a.city.localeCompare(b.city, "he")
      )
    : null;
  const startsCoordinator = (i: number) =>
    !!groups &&
    groups[i].coordinator !== undefined &&
    (i === 0 || groups[i - 1].coordinator !== groups[i].coordinator);
  const coordinatorStats = (coordinator: string) => {
    const own = (groups ?? []).filter((g) => g.coordinator === coordinator).flatMap((g) => g.lessons);
    return `${own.length} שיעורים | ${own.filter((l) => l.status === "completed").length} הושלמו | ${own.filter((l) => l.status === "cancelled").length} בוטלו`;
  };

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-end gap-3">
        {clients.length > 1 && <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">לקוח</label>
          <select
            value={client}
            onChange={(e) => { setClient(e.target.value); setReport(null); }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {clients.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>}
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">חודש</label>
          <select
            value={month}
            onChange={(e) => { setMonth(Number(e.target.value)); setReport(null); }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {MONTHS.map((m, i) => (
              <option key={i + 1} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">שנה</label>
          <select
            value={year}
            onChange={(e) => { setYear(Number(e.target.value)); setReport(null); }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {[2025, 2026, 2027].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">תצוגה</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "full" | "summary")}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="full">כולל פירוט שיעורים</option>
            <option value="summary">ללא פירוט (סיכום בלבד)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">אישורים</label>
          <select
            value={showSigs ? "yes" : "no"}
            onChange={(e) => setShowSigs(e.target.value === "yes")}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="yes">עם פירוט אישורים</option>
            <option value="no">ללא פירוט אישורים</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">מדריכה</label>
          <select
            value={showInstructor ? "yes" : "no"}
            onChange={(e) => setShowInstructor(e.target.value === "yes")}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="yes">כולל שם המדריכה</option>
            <option value="no">ללא שם המדריכה</option>
          </select>
        </div>
        <button
          onClick={handleSubmit}
          disabled={isPending}
          className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {isPending ? <Loader2 size={14} className="animate-spin" /> : null}
          הצג דוח
        </button>
        <a
          href={`/api/reports/print/client?client=${encodeURIComponent(client)}&month=${month}&year=${year}&mode=${mode}&sigs=${showSigs ? "1" : "0"}&instr=${showInstructor ? "1" : "0"}${bySettlement ? "&by=settlement" : ""}`}
          className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Printer size={14} />
          הדפס PDF
        </a>
        {!bySettlement && <button
          onClick={handleDownload}
          disabled={downloading}
          className="flex items-center gap-2 rounded-lg border border-border px-5 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
        >
          {downloading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Download size={14} />
          )}
          PDF (ישן)
        </button>}
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
      )}

      {/* Report */}
      {report && groups && (
        <div className="space-y-4">
          {/* Total summary cards */}
          <div className={`grid grid-cols-2 gap-3 ${showSigs ? "sm:grid-cols-5" : "sm:grid-cols-3"}`}>
            {[
              { label: 'סה"כ שיעורים', value: report.total, color: "text-foreground" },
              { label: "הושלמו", value: report.completed, color: "text-green-600" },
              { label: "בוטלו", value: report.cancelled, color: "text-red-500" },
              ...(showSigs
                ? [
                    { label: "אישורי גננת", value: report.teacherConfirmed, color: "text-emerald-600" },
                    { label: "אישורי מדריכה", value: report.instructorConfirmed, color: "text-blue-600" },
                  ]
                : []),
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border bg-muted/30 p-3 text-center">
                <p className={`text-2xl font-bold ${item.color}`}>{item.value}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{item.label}</p>
              </div>
            ))}
          </div>

          {mode === "summary" ? (
            // Summary mode — per-city table
            <div className="overflow-x-auto rounded-xl border border-border bg-background">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-right text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-3">{placeLabel}</th>
                    <th className="px-4 py-3 text-center">סה"כ</th>
                    <th className="px-4 py-3 text-center">הושלמו</th>
                    <th className="px-4 py-3 text-center">בוטלו</th>
                    {showSigs && <th className="px-4 py-3 text-center">אישורי גננת</th>}
                    {showSigs && <th className="px-4 py-3 text-center">אישורי מדריכה</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {groups.map(({ coordinator, city, lessons }, gi) => {
                    const cityCompleted = lessons.filter((l) => l.status === "completed").length;
                    const cityCancelled = lessons.filter((l) => l.status === "cancelled").length;
                    const cityTeacher = lessons.filter((l) => l.signerRole === "teacher").length;
                    const cityInstructor = lessons.filter((l) => l.signerRole === "instructor").length;
                    return (
                      <Fragment key={`${coordinator ?? ""}-${city}`}>
                        {startsCoordinator(gi) && (
                          <tr className="bg-indigo-900 text-white">
                            <td colSpan={showSigs ? 6 : 4} className="px-4 py-2.5">
                              <span className="font-bold">רכזת: {coordinator}</span>
                              <span className="ms-3 text-xs text-indigo-100">{coordinatorStats(coordinator!)}</span>
                            </td>
                          </tr>
                        )}
                        <tr className="hover:bg-muted/20">
                          <td className="px-4 py-2.5 font-semibold">{city}</td>
                          <td className="px-4 py-2.5 text-center">{lessons.length}</td>
                          <td className="px-4 py-2.5 text-center font-medium text-green-700">{cityCompleted}</td>
                          <td className="px-4 py-2.5 text-center font-medium text-red-600">{cityCancelled}</td>
                          {showSigs && <td className="px-4 py-2.5 text-center">{cityTeacher}</td>}
                          {showSigs && <td className="px-4 py-2.5 text-center">{cityInstructor}</td>}
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            // Full mode — per-city sections with lesson tables
            <div className="space-y-5">
              {groups.map(({ coordinator, city, lessons }, gi) => {
                const cityCompleted = lessons.filter((l) => l.status === "completed").length;
                const cityCancelled = lessons.filter((l) => l.status === "cancelled").length;
                const cityTeacher = lessons.filter((l) => l.signerRole === "teacher").length;
                const cityInstructor = lessons.filter((l) => l.signerRole === "instructor").length;

                return (
                  <Fragment key={`${coordinator ?? ""}-${city}`}>
                  {startsCoordinator(gi) && (
                    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-900 px-4 py-3 text-white ${gi > 0 ? "mt-8" : ""}`}>
                      <span className="text-lg font-bold">רכזת: {coordinator}</span>
                      <span className="text-xs text-indigo-100">{coordinatorStats(coordinator!)}</span>
                    </div>
                  )}
                  <div className="overflow-hidden rounded-xl border border-border bg-background">
                    {/* City header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-indigo-50 px-4 py-2.5">
                      <span className="font-semibold text-indigo-900">{city}</span>
                      <span className="text-xs text-muted-foreground">
                        {lessons.length} שיעורים | {cityCompleted} הושלמו | {cityCancelled} בוטלו
                        {showSigs && <> | {cityTeacher} גננת | {cityInstructor} מדריכה</>}
                      </span>
                    </div>
                    {/* Lessons table */}
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[620px] text-sm">
                        <thead>
                          <tr className="border-b border-border bg-muted/30 text-right text-xs font-medium text-muted-foreground">
                            <th className="px-3 py-2">תאריך</th>
                            <th className="px-3 py-2">יום</th>
                            <th className="px-3 py-2">שעה</th>
                            <th className="px-3 py-2">גן</th>
                            {showInstructor && <th className="px-3 py-2">מדריכה</th>}
                            <th className="px-3 py-2">סטטוס</th>
                            {showSigs && <th className="px-3 py-2">אישור</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {lessons.map((lesson) => (
                            <tr key={lesson.id} className="hover:bg-muted/20">
                              <td className="px-3 py-2">{formatDate(lesson.lesson_date)}</td>
                              <td className="px-3 py-2 text-muted-foreground">{getDayName(lesson.lesson_date)}</td>
                              <td className="px-3 py-2 text-right" dir="ltr">{formatTime(lesson.start_time)}</td>
                              <td className="px-3 py-2 font-medium">{lesson.locationName}</td>
                              {showInstructor && <td className="px-3 py-2">{lesson.instructorName}</td>}
                              <td className="px-3 py-2">
                                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[lesson.status] ?? ""}`}>
                                  {statusLabel[lesson.status] ?? lesson.status}
                                </span>
                              </td>
                              {showSigs && <td className="px-3 py-2">
                                {lesson.signerRole === "teacher" ? (
                                  <div className="flex flex-col items-start gap-0.5">
                                    {lesson.signatureUrl && (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={lesson.signatureUrl}
                                        alt="חתימה"
                                        className="h-7 w-16 object-contain"
                                      />
                                    )}
                                    <span className="text-xs text-muted-foreground">
                                      גננת: {lesson.signerName}
                                    </span>
                                  </div>
                                ) : lesson.signerRole === "instructor" ? (
                                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">✓ ידני</span>
                                ) : (
                                  <span className="text-xs text-muted-foreground/60">—</span>
                                )}
                              </td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  </Fragment>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
