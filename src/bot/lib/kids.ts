import { israelDay } from "@/bot/lib/format";

// The kids' school calendar, built by the worker (kids.js) from the school
// and after-school chats (chats.kid). Shared by the kids page and the strip
// on the personal day page.

export type KidsItem = {
  id: string;
  chat_jid: string;
  source_message_id: string;
  kid: string | null;
  day: string | null;
  time: string | null;
  title: string;
  details: string | null;
  kind: string;
  needs_parent: boolean;
  chats: { name: string | null } | null;
};

export const KIDS_COLS = "id, chat_jid, source_message_id, kid, day, time, title, details, kind, needs_parent, chats(name)";

export const KIND_LABELS: Record<string, string> = {
  event: "אירוע",
  bring: "להביא",
  wear: "לבוש",
  homework: "שיעורי בית",
  test: "מבחן",
  no_school: "אין לימודים",
  change: "שינוי",
  pay: "תשלום",
  sign: "לחתום",
  parents: "הורים",
  other: "",
};

// A steady color per child (by name), so each one is easy to spot.
const COLORS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
];
export function kidColor(kid: string | null): string {
  if (!kid || kid === "כולם") return "bg-sub text-muted";
  let h = 0;
  for (const ch of kid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

// "2026-12-03" -> "היום" / "מחר" / "יום ה' 3.12".
export function kidsDayLabel(day: string): string {
  const today = israelDay(new Date());
  const tomorrow = israelDay(new Date(Date.now() + 86_400_000));
  if (day === today) return "היום";
  if (day === tomorrow) return "מחר";
  const d = new Date(`${day}T12:00:00Z`);
  const wd = d.toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "long" });
  return `${wd} ${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}

// Time first ("08:00"), untimed after.
export function byTime(a: KidsItem, b: KidsItem): number {
  return (a.time ?? "99").localeCompare(b.time ?? "99");
}
