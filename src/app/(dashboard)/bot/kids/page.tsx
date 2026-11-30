import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/bot/components/AppShell";
import { AutoRefresh } from "@/bot/components/AutoRefresh";
import { btn } from "@/bot/components/Inbox";
import { israelDay, israelDayFromToday } from "@/bot/lib/format";
import { byTime, KIDS_COLS, KIND_LABELS, kidColor, kidsDayLabel, type KidsItem } from "@/bot/lib/kids";
import { getSpace } from "@/bot/lib/space";
import { setChatKid, setKidsItemStatus } from "@/bot/actions/kids";

// The kids: one calendar from all the school and after-school chats, so a
// teacher's weekly overview never gets lost in the group. Each practical
// thing (an event, what to bring or wear, a test, a payment, a form) is its
// own item on its own day.

type Chat = { jid: string; name: string | null; is_group: boolean; kid: string | null };

export default async function KidsPage({ searchParams }: { searchParams: Promise<{ kid?: string }> }) {
  const { supabase, allowed, space } = await getSpace();
  if (!allowed.includes("personal")) redirect("/bot");
  if (space !== "personal") redirect("/bot/kids?space=personal");
  const { kid: kidFilter } = await searchParams;

  const today = israelDay(new Date());
  const until = israelDayFromToday(14);
  const [{ data: itemRows }, { data: chatRows }] = await Promise.all([
    supabase
      .from("kids_items")
      .select(KIDS_COLS)
      .eq("account_id", "personal")
      .eq("status", "open")
      .or(`day.is.null,and(day.gte.${today},day.lte.${until})`)
      .order("day", { ascending: true, nullsFirst: false })
      .limit(300),
    supabase.from("chats").select("jid, name, is_group, kid").eq("account_id", "personal").neq("priority", "ignore").order("last_message_at", { ascending: false, nullsFirst: false }).limit(400),
  ]);

  const chats = (chatRows ?? []) as Chat[];
  const kidsChats = chats.filter((c) => c.kid);
  const otherChats = chats.filter((c) => !c.kid && c.name);
  const kids = [...new Set(kidsChats.map((c) => c.kid!).filter((k) => k !== "כולם"))];
  const all = (itemRows ?? []) as unknown as KidsItem[];
  // "כולם" items (the whole school) show under every child.
  const items = kidFilter ? all.filter((i) => i.kid === kidFilter || i.kid === "כולם") : all;

  const dated = items.filter((i) => i.day);
  const days = [...new Set(dated.map((i) => i.day!))].sort();
  const undated = items.filter((i) => !i.day);
  const tomorrow = israelDayFromToday(1);

  return (
    <AppShell current="/bot/kids">
      <AutoRefresh seconds={120} />
      <main className="mx-auto max-w-3xl px-4 md:px-8 py-6 md:py-10 space-y-8">
        <header className="space-y-3">
          <h1 className="text-3xl font-bold text-balance">ילדים</h1>
          <p className="text-sm text-muted">
            כל מה שהמורות, בית הספר והחוגים כתבו, מסודר לפי ימים: אירועים, מה להביא ומה ללבוש, מבחנים, תשלומים וטפסים. מגיע מ{kidsChats.length} קבוצות, כולל מה שהבוט קרא בתמונות ובמסמכים.
          </p>
          {kids.length > 1 && (
            <nav className="flex flex-wrap gap-1.5">
              <FilterLink href="/bot/kids" on={!kidFilter} label="כולם" />
              {kids.map((k) => (
                <FilterLink key={k} href={`/bot/kids?kid=${encodeURIComponent(k)}`} on={kidFilter === k} label={k} color={kidColor(k)} />
              ))}
            </nav>
          )}
        </header>

        {items.length === 0 && (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-muted">אין כרגע שום דבר בלוח בשבועיים הקרובים.</p>
        )}

        {days.map((day) => {
          const list = dated.filter((i) => i.day === day).sort(byTime);
          const soon = day === today || day === tomorrow;
          return (
            <section key={day} className="space-y-2">
              <h2 className={`flex items-center gap-2 font-bold ${soon ? "text-xl text-accent" : "text-lg"}`}>
                {soon && <span aria-hidden className="h-6 w-1.5 rounded-full bg-accent" />}
                {kidsDayLabel(day)}
                {soon && <span className="text-sm font-normal text-muted">{dateOnly(day)}</span>}
              </h2>
              <ItemList items={list} />
            </section>
          );
        })}

        {undated.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-bold">בלי תאריך</h2>
            <ItemList items={undated} />
          </section>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground w-fit">הקבוצות של הילדים ({kidsChats.length})</summary>
          <div className="mt-3 rounded-2xl border border-line bg-card p-4 space-y-3">
            <p className="text-muted">
              מהקבוצות האלה הכול מגיע לכאן ולא לדף &quot;סוף היום&quot;. &quot;כולם&quot; = קבוצה של כל בית הספר. אפשר לשנות לאיזה ילד שייכת קבוצה.
            </p>
            <datalist id="kid-names">
              {[...kids, "כולם"].map((k) => (
                <option key={k} value={k} />
              ))}
            </datalist>
            <ul className="divide-y divide-line">
              {kidsChats.map((c) => (
                <li key={c.jid} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    {c.is_group ? "👥 " : "👤 "}
                    {c.name ?? c.jid.split("@")[0]}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <form action={setChatKid} className="flex items-center gap-1.5">
                      <input type="hidden" name="jid" value={c.jid} />
                      <input name="kid" list="kid-names" defaultValue={c.kid ?? ""} className="w-24 rounded-lg border border-line bg-card px-2 py-1" aria-label="שם הילד" />
                      <button className={btn.quiet}>לשמור</button>
                    </form>
                    <form action={setChatKid}>
                      <input type="hidden" name="jid" value={c.jid} />
                      <input type="hidden" name="kid" value="" />
                      <button className={btn.quiet}>להוציא</button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
            <form action={setChatKid} className="flex flex-wrap items-center gap-2">
              <select name="jid" required className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2 py-1.5">
                <option value="">להוסיף קבוצה…</option>
                {otherChats.map((c) => (
                  <option key={c.jid} value={c.jid}>
                    {c.is_group ? "👥 " : "👤 "}
                    {c.name}
                  </option>
                ))}
              </select>
              <input name="kid" list="kid-names" required placeholder="של מי?" className="w-28 rounded-lg border border-line bg-card px-2 py-1.5" />
              <button className={btn.plain}>להוסיף</button>
            </form>
          </div>
        </details>
      </main>
    </AppShell>
  );
}

function dateOnly(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}

function FilterLink({ href, on, label, color }: { href: string; on: boolean; label: string; color?: string }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`rounded-full px-3 py-1 text-sm ${on ? "ring-2 ring-accent font-semibold" : ""} ${color ?? "bg-sub text-foreground"}`}
    >
      {label}
    </Link>
  );
}

function ItemList({ items }: { items: KidsItem[] }) {
  return (
    <ul className="rounded-2xl border border-line bg-card overflow-hidden divide-y divide-line">
      {items.map((i) => (
        <li key={i.id} className={`flex items-start gap-3 px-4 py-3 ${i.needs_parent ? "bg-red-50/50 dark:bg-red-950/20" : ""}`}>
          <span className={`mt-0.5 shrink-0 rounded-full px-2 text-xs leading-5 font-medium ${kidColor(i.kid)}`}>{i.kid ?? "?"}</span>
          <div className="min-w-0 flex-1">
            <p className="leading-snug">
              {i.time && <b className="tabular-nums">{i.time} · </b>}
              {i.title}
              {i.needs_parent && <span className="ms-1.5 rounded bg-red-100 px-1.5 text-xs text-red-700 dark:bg-red-900/50 dark:text-red-300">צריך אותך</span>}
            </p>
            {i.details && <p className="text-sm text-muted mt-0.5 leading-snug">{i.details}</p>}
            <p className="text-xs text-muted mt-0.5">{[KIND_LABELS[i.kind], i.chats?.name].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex shrink-0 gap-0.5">
            <StatusButton id={i.id} status="done" label="✓" title="בוצע" />
            <StatusButton id={i.id} status="dismissed" label="✕" title="לא רלוונטי" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function StatusButton({ id, status, label, title }: { id: string; status: string; label: string; title: string }) {
  return (
    <form action={setKidsItemStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={btn.quiet} title={title} aria-label={title}>
        {label}
      </button>
    </form>
  );
}
