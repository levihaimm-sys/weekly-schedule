import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

// Substitutes per city, computed live from the system on every visit (no extra table, no job).
// A substitution = a completed lesson whose instructor differs from the instructor who usually
// taught that fixed-board slot in the 4 weeks before and after it. A permanent reassignment of a
// slot is therefore not counted as substituting. Inactive instructors are left out.

export const dynamic = "force-dynamic";

type Lesson = { id: string; recurring_item_id: string | null; instructor_id: string | null; location_id: string | null; lesson_date: string };
type Stat = { city: string; instructorId: string; days: Set<string>; recentDays: Set<string>; last: string };

const DAY = 86400000;
const WINDOW_DAYS = 28;
const RECENT_DAYS = 42;

function normCity(c: string | null | undefined) {
  return (c ?? "").trim().replace("קריית", "קרית").replace('ראשל"צ', "ראשון לציון");
}
function fmtDate(d: string) {
  const [, m, day] = d.split("-");
  return `${Number(day)}.${Number(m)}`;
}
function schoolYearStart(today: Date) {
  const y = today.getMonth() >= 8 ? today.getFullYear() : today.getFullYear() - 1;
  return `${y}-09-01`;
}

async function fetchLessons(supabase: Awaited<ReturnType<typeof createClient>>, from: string, to: string) {
  const rows: Lesson[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase
      .from("lessons")
      .select("id, recurring_item_id, instructor_id, location_id, lesson_date")
      .eq("status", "completed")
      .gte("lesson_date", from)
      .lte("lesson_date", to)
      .order("id")
      .range(start, start + 999);
    if (error || !data) break;
    rows.push(...(data as Lesson[]));
    if (data.length < 1000) break;
  }
  return rows;
}

export default async function SubstitutesPage({ searchParams }: { searchParams: Promise<{ city?: string }> }) {
  const { city } = await searchParams;
  const supabase = await createClient();
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const yearStart = schoolYearStart(today);
  const recentFrom = new Date(today.getTime() - RECENT_DAYS * DAY).toISOString().slice(0, 10);

  const [lessons, { data: locations }, { data: instructors }] = await Promise.all([
    fetchLessons(supabase, yearStart, todayStr),
    supabase.from("locations").select("id, city"),
    supabase.from("instructors").select("id, full_name, classifications"),
  ]);

  const cityOf = new Map((locations ?? []).map((l) => [l.id as string, normCity(l.city as string)]));
  const inst = new Map((instructors ?? []).map((i) => [i.id as string, i as { id: string; full_name: string; classifications: string[] | null }]));

  // Group lessons by fixed-board slot
  const bySlot = new Map<string, Lesson[]>();
  for (const l of lessons) {
    if (!l.recurring_item_id || !l.instructor_id) continue;
    const arr = bySlot.get(l.recurring_item_id) ?? [];
    arr.push(l);
    bySlot.set(l.recurring_item_id, arr);
  }

  const stats = new Map<string, Stat>();
  for (const slot of bySlot.values()) {
    for (const l of slot) {
      const t = Date.parse(l.lesson_date);
      const counts = new Map<string, number>();
      for (const o of slot) {
        if (o.id === l.id || Math.abs(Date.parse(o.lesson_date) - t) > WINDOW_DAYS * DAY) continue;
        counts.set(o.instructor_id!, (counts.get(o.instructor_id!) ?? 0) + 1);
      }
      let usual: string | null = null;
      let best = 0;
      for (const [id, n] of counts) if (n > best) { best = n; usual = id; }
      if (!usual || usual === l.instructor_id) continue;
      const c = cityOf.get(l.location_id ?? "") ?? "";
      if (!c) continue;
      const key = `${c}|${l.instructor_id}`;
      const s = stats.get(key) ?? { city: c, instructorId: l.instructor_id!, days: new Set(), recentDays: new Set(), last: "" };
      s.days.add(l.lesson_date);
      if (l.lesson_date >= recentFrom) s.recentDays.add(l.lesson_date);
      if (l.lesson_date > s.last) s.last = l.lesson_date;
      stats.set(key, s);
    }
  }

  const rows = Array.from(stats.values())
    .filter((s) => !(inst.get(s.instructorId)?.classifications ?? []).includes("inactive"))
    .sort(
      (a, b) =>
        a.city.localeCompare(b.city, "he") ||
        b.recentDays.size - a.recentDays.size ||
        b.days.size - a.days.size ||
        b.last.localeCompare(a.last)
    );
  const cities = Array.from(new Set(rows.map((r) => r.city))).sort((a, b) => a.localeCompare(b, "he"));
  const shown = city ? rows.filter((r) => r.city === city) : rows;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold md:text-3xl text-[#1C1917]">מחליפים</h2>
        <p className="text-sm text-stone-500">
          מי לימד בפועל במקום המדריך הקבוע, לפי עיר. מחושב מהמערכת בכל כניסה לדף, מ {fmtDate(yearStart)}.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/substitutes" className={`rounded-full border px-3 py-1 text-sm ${!city ? "bg-[#1C1917] text-white" : "bg-white"}`}>
          כל הערים
        </Link>
        {cities.map((c) => (
          <Link key={c} href={`/substitutes?city=${encodeURIComponent(c)}`} className={`rounded-full border px-3 py-1 text-sm ${city === c ? "bg-[#1C1917] text-white" : "bg-white"}`}>
            {c}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-stone-600">
            <tr>
              <th className="p-2 text-right">עיר</th>
              <th className="p-2 text-right">מדריך</th>
              <th className="p-2 text-right">ימים ב 6 השבועות האחרונים</th>
              <th className="p-2 text-right">ימים מתחילת השנה</th>
              <th className="p-2 text-right">החלפה אחרונה</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.city}|${r.instructorId}`} className={`border-t ${r.recentDays.size === 0 ? "text-stone-400" : ""}`}>
                <td className="p-2 whitespace-nowrap">{r.city}</td>
                <td className="p-2 whitespace-nowrap">
                  <Link href={`/instructors/${r.instructorId}`} className="hover:underline">
                    {inst.get(r.instructorId)?.full_name ?? "?"}
                  </Link>
                </td>
                <td className="p-2 font-semibold">{r.recentDays.size}</td>
                <td className="p-2">{r.days.size}</td>
                <td className="p-2 whitespace-nowrap">{fmtDate(r.last)}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-stone-500">אין החלפות בעיר הזו השנה</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
