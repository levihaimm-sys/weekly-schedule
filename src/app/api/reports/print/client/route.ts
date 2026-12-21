import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { compareCoordinators, coordinatorName, frameName, isGroupedByCoordinator, settlementName } from "@/lib/utils/client-report";
import { smartSortLessons } from "@/lib/utils/date";

const HEBREW_DAYS = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const MONTHS_HEBREW = ["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
function statusLabel(s: string) {
  return ({ scheduled:"מתוכנן", completed:"הושלם", cancelled:"בוטל", substitute:"מחליף" } as Record<string,string>)[s] ?? s;
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });

  const p = request.nextUrl.searchParams;
  const clientName = p.get("client") ?? "";
  const month = parseInt(p.get("month") ?? "1");
  const year  = parseInt(p.get("year")  ?? "2026");
  const mode     = p.get("mode") ?? "full";
  const showSigs = p.get("sigs") !== "0";
  const showInstructor = p.get("instr") !== "0";
  // by=settlement groups by the recurring row's settlement (address) instead of the location's city — the אופק report
  const bySettlement = p.get("by") === "settlement";
  const placeLabel = bySettlement ? "יישוב" : "עיר";

  const { data: recurringRows } = await supabase
    .from("recurring_schedule")
    .select("id, contact_name, group_name, address")
    .eq("client_name", clientName);
  const recurringIds = (recurringRows ?? []).map((r: any) => r.id);
  const recurringContact = new Map<string, string | null>((recurringRows ?? []).map((r: any) => [r.id, r.contact_name]));
  const recurringAddress = new Map<string, string | null>((recurringRows ?? []).map((r: any) => [r.id, r.address]));
  const recurringGroup = new Map<string, string | null>((recurringRows ?? []).map((r: any) => [r.id, r.group_name]));
  const groupByCoordinator = isGroupedByCoordinator(clientName);

  const startDate = `${year}-${String(month).padStart(2,"0")}-01`;
  const endDate   = `${year}-${String(month).padStart(2,"0")}-${new Date(year,month,0).getDate()}`;

  const lessonSelect = "id,lesson_date,start_time,status,contact_name,client_name,recurring_item_id,instructor:instructors!lessons_instructor_id_fkey(id,full_name),location:locations!lessons_location_id_fkey(name,city)";

  // A client's lessons are either generated from one of its recurring_schedule
  // rows, or one-off lessons that carry the client name directly (no recurring
  // link at all) — both need to be included.
  const [recurringLessonsRes, oneOffLessonsRes] = await Promise.all([
    recurringIds.length > 0
      ? supabase.from("lessons").select(lessonSelect).in("recurring_item_id", recurringIds)
          .gte("lesson_date", startDate).lte("lesson_date", endDate)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("lessons").select(lessonSelect).eq("client_name", clientName)
      .gte("lesson_date", startDate).lte("lesson_date", endDate),
  ]);

  const byId = new Map<string, any>();
  for (const l of [...(recurringLessonsRes.data ?? []), ...(oneOffLessonsRes.data ?? [])]) {
    byId.set(l.id, l);
  }
  // By date; within a date, the same instructor-blocks as the weekly tile board
  const byDate = new Map<string, any[]>();
  for (const l of byId.values()) {
    if (!byDate.has(l.lesson_date)) byDate.set(l.lesson_date, []);
    byDate.get(l.lesson_date)!.push(l);
  }
  const lessons = [...byDate.keys()].sort().flatMap((d) => smartSortLessons(byDate.get(d)!));

  if (!lessons.length) {
    return new NextResponse(recurringIds.length ? "אין שיעורים לתקופה זו" : "לקוח לא נמצא", { status: 404 });
  }

  const lessonIds = lessons.map((l: any) => l.id);
  const { data: sigs } = await supabase.from("signatures").select("lesson_id,signer_name,signer_role,signature_url").in("lesson_id", lessonIds);
  const sigMap = new Map((sigs ?? []).map((s: any) => [s.lesson_id, s]));

  // Build city-grouped data — or coordinator, then city, for clients that review the report per coordinator
  type CityGroup = { coordinator: string | undefined; city: string; lessons: any[]; total: number; completed: number; cancelled: number; teacherConf: number; instrConf: number };
  const groupMap = new Map<string, CityGroup>();

  for (const lesson of lessons as any[]) {
    const city = bySettlement
      ? settlementName(recurringAddress.get(lesson.recurring_item_id), lesson.location?.city)
      : lesson.location?.city ?? "";
    if (!city) continue;
    const coordinator = groupByCoordinator
      ? coordinatorName(lesson.contact_name ?? recurringContact.get(lesson.recurring_item_id))
      : undefined;
    const key = `${coordinator ?? ""}\u0000${city}`;
    if (!groupMap.has(key)) groupMap.set(key, { coordinator, city, lessons: [], total: 0, completed: 0, cancelled: 0, teacherConf: 0, instrConf: 0 });
    const d = groupMap.get(key)!;
    const sig = sigMap.get(lesson.id) as any;
    d.total++;
    if (lesson.status === "completed") d.completed++;
    if (lesson.status === "cancelled") d.cancelled++;
    if (sig?.signer_role === "teacher") d.teacherConf++;
    if (sig?.signer_role === "instructor" || sig?.signer_role === "admin") d.instrConf++;
    d.lessons.push({ lesson, sig });
  }

  const groups = [...groupMap.values()].sort((a, b) =>
    compareCoordinators(a.coordinator ?? "", b.coordinator ?? "") || a.city.localeCompare(b.city, "he")
  );
  const startsCoordinator = (i: number) =>
    groups[i].coordinator !== undefined && (i === 0 || groups[i - 1].coordinator !== groups[i].coordinator);
  const coordinatorStats = (coordinator: string) => {
    const own = groups.filter((g) => g.coordinator === coordinator);
    const sum = (f: (g: CityGroup) => number) => own.reduce((n, g) => n + f(g), 0);
    return `סה"כ: ${sum((g) => g.total)} | הושלמו: ${sum((g) => g.completed)} | בוטלו: ${sum((g) => g.cancelled)}`;
  };

  let tableHtml = "";

  if (mode === "full") {
    for (const [gi, cityData] of groups.entries()) {
      const city = cityData.city;
      if (startsCoordinator(gi)) {
        tableHtml += `
        <div style="background:#1e3a8a;color:#fff;padding:6pt 8pt;margin-top:${gi === 0 ? 0 : 20}pt;font-weight:700;font-size:12pt;border-radius:2pt">
          רכזת: ${cityData.coordinator}
          <div style="font-size:7.5pt;color:#dbeafe;margin-top:2pt;font-weight:400">${coordinatorStats(cityData.coordinator!)}</div>
        </div>`;
      }
      const rows = cityData.lessons.map(({ lesson, sig }: any, i: number) => {
        const d = new Date(lesson.lesson_date + "T12:00:00");
        const sigCell = showSigs ? (() => {
          if (sig?.signer_role === "teacher") {
            return `<td>${sig.signature_url ? `<img src="${sig.signature_url}" style="max-height:22px;max-width:60px;display:block;margin:0 auto">` : ""}<div style="font-size:7pt;color:#666">${sig.signer_name ?? ""}</div></td>`;
          } else if (sig?.signer_role) {
            return `<td style="color:#2563eb">✓ ידני</td>`;
          }
          return "<td>—</td>";
        })() : "";
        return `<tr style="${i%2===1?"background:#f9f9fb":""}">
          <td>${d.toLocaleDateString("he-IL")}</td>
          <td>${HEBREW_DAYS[d.getDay()]}</td>
          <td>${lesson.start_time.slice(0,5)}</td>
          <td>${frameName(recurringGroup.get(lesson.recurring_item_id), lesson.location?.name)}</td>
          ${showInstructor ? `<td>${lesson.instructor?.full_name ?? "—"}</td>` : ""}
          <td>${statusLabel(lesson.status)}</td>
          ${sigCell}
        </tr>`;
      }).join("");

      const cityConf = cityData.teacherConf + cityData.instrConf;
      tableHtml += `
        <div style="background:#e0e7ff;padding:5pt 8pt;margin-top:12pt;margin-bottom:3pt;font-weight:700;font-size:10pt;border-radius:2pt">
          ${city}
          <div style="font-size:7.5pt;color:#4b5563;margin-top:2pt;font-weight:400">סה"כ: ${cityData.total} | הושלמו: ${cityData.completed} | בוטלו: ${cityData.cancelled}${showSigs ? ` | מאושר: ${cityConf}` : ""}</div>
        </div>
        <table>
          <thead><tr><th>תאריך</th><th>יום</th><th>שעה</th><th>מיקום</th>${showInstructor ? "<th>מדריכה</th>" : ""}<th>סטטוס</th>${showSigs ? "<th>אישור</th>" : ""}</tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
    }
  } else {
    const summaryRows = groups.map((d, i) => `${startsCoordinator(i) ? `
      <tr style="background:#e0e7ff"><td colspan="6" style="font-weight:700;text-align:right">רכזת: ${d.coordinator} — ${coordinatorStats(d.coordinator!)}</td></tr>` : ""}
      <tr style="${i%2===1?"background:#f9f9fb":""}">
        <td style="font-weight:700">${d.city}</td>
        <td>${d.total}</td>
        <td style="color:#16a34a">${d.completed}</td>
        <td style="color:#dc2626">${d.cancelled}</td>
        <td>${d.teacherConf}</td>
        <td>${d.instrConf}</td>
      </tr>`).join("");
    tableHtml = `<table>
      <thead><tr><th>${placeLabel}</th><th>סה"כ</th><th>הושלמו</th><th>בוטלו</th><th>אישור גננת</th><th>אישור מדריכה</th></tr></thead>
      <tbody>${summaryRows}</tbody>
    </table>`;
  }

  const totalCompleted = lessons.filter((l: any) => l.status === "completed").length;
  const totalCancelled = lessons.filter((l: any) => l.status === "cancelled").length;
  const totalConf      = [...sigMap.values()].filter((s: any) => s.signer_role).length;

  const html = `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
<meta charset="UTF-8">
<title>דוח ללקוח - ${clientName}${bySettlement ? " לפי יישובים" : ""} - ${MONTHS_HEBREW[month-1]}</title>
<link href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Heebo',Arial,sans-serif;font-size:10pt;direction:rtl;color:#111;padding:20px}
@page{size:A4;margin:18mm 15mm 20mm}
h1{text-align:center;font-size:17pt;font-weight:700;margin-bottom:4pt}
.sub{text-align:center;font-size:11pt;color:#555;margin-bottom:14pt}
hr{border:none;border-top:1px solid #ddd;margin:10pt 0}
table{width:100%;border-collapse:collapse;font-size:8.5pt}
thead tr{background:#2563eb;color:#fff}
th{padding:5pt;text-align:center;font-weight:700}
td{padding:4pt 5pt;text-align:center;border-bottom:.5pt solid #e4e4e7;vertical-align:middle}
.summary{margin-top:12pt;background:#f4f4f5;padding:8pt 10pt;font-size:9pt;border-radius:3pt}
.footer{text-align:center;font-size:7.5pt;color:#aaa;margin-top:10pt}
.toolbar{display:flex;gap:10px;margin-bottom:16pt;justify-content:center}
.toolbar button{padding:8px 20px;border-radius:8px;border:none;cursor:pointer;font-family:'Heebo',Arial,sans-serif;font-size:11pt;font-weight:700}
.btn-print{background:#2563eb;color:#fff}.btn-back{background:#f4f4f5;color:#333}
@media print{.toolbar{display:none}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}thead{display:table-header-group}}
</style>
</head>
<body>
<div class="toolbar">
  <button class="btn-print" onclick="window.print()">🖨️ הדפס / שמור כ-PDF</button>
  <button class="btn-back" onclick="history.back()">← חזור</button>
</div>
<h1>חיים בתנועה - דוח לקוח חודשי</h1>
<div class="sub">${clientName}${bySettlement ? " · לפי יישובים" : ""}<br>${MONTHS_HEBREW[month-1]} ${year}</div>
<hr>
${tableHtml}
<div class="summary">סה"כ: ${lessons.length} | הושלמו: ${totalCompleted} | בוטלו: ${totalCancelled}${showSigs ? ` | מאושר: ${totalConf}` : ""}</div>
<div class="footer">הופק אוטומטית על ידי מערכת חיים בתנועה | ${new Date().toLocaleDateString("he-IL")}</div>
</body>
</html>`;

  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
