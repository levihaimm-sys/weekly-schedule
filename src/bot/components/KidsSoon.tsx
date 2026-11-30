import Link from "next/link";
import { createClient } from "@/bot/lib/db";
import { israelDay } from "@/bot/lib/format";
import { byTime, KIDS_COLS, kidColor, kidsDayLabel, type KidsItem } from "@/bot/lib/kids";

type Db = Awaited<ReturnType<typeof createClient>>;
export type KidsDay = { day: string; items: KidsItem[] };

// The personal day page: a short look at the kids' today (until early
// afternoon) and tomorrow. The full calendar is in /bot/kids.
export async function loadKidsSoon(supabase: Db): Promise<KidsDay[]> {
  const today = israelDay(new Date());
  const tomorrow = israelDay(new Date(Date.now() + 86_400_000));
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hour12: false }));
  const days = hour < 14 ? [today, tomorrow] : [tomorrow];
  const { data } = await supabase.from("kids_items").select(KIDS_COLS).eq("account_id", "personal").eq("status", "open").in("day", days).limit(60);
  const items = (data ?? []) as unknown as KidsItem[];
  return days.map((day) => ({ day, items: items.filter((i) => i.day === day).sort(byTime) })).filter((d) => d.items.length > 0);
}

export function KidsSoon({ days }: { days: KidsDay[] }) {
  if (!days.length) return null;
  return (
    <section className="rounded-2xl border border-line bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">אצל הילדים</h2>
        <Link href="/bot/kids" className="text-sm text-accent hover:underline">
          ללוח המלא ←
        </Link>
      </div>
      {days.map((d) => (
        <div key={d.day} className="space-y-1.5">
          <p className="text-sm font-semibold text-muted">{kidsDayLabel(d.day)}</p>
          <ul className="space-y-1">
            {d.items.map((i) => (
              <li key={i.id} className="flex items-start gap-2 text-sm">
                <span className={`shrink-0 rounded-full px-2 text-xs leading-5 ${kidColor(i.kid)}`}>{i.kid ?? "?"}</span>
                <span className="min-w-0">
                  {i.time && <b className="tabular-nums">{i.time} </b>}
                  {i.title}
                  {i.needs_parent && <span className="ms-1.5 rounded bg-red-100 px-1 text-xs text-red-700 dark:bg-red-900/50 dark:text-red-300">צריך אותך</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
