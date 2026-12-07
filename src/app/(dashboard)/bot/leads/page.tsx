import { redirect } from "next/navigation";
import { AppShell, PageBody } from "@/bot/components/AppShell";
import { AutoRefresh } from "@/bot/components/AutoRefresh";
import { CopyPhone } from "@/bot/components/CopyPhone";
import { formatWhen, KIND_LABELS } from "@/bot/lib/format";
import { getAdLeads } from "@/bot/lib/leads";
import { requireSpace } from "@/bot/lib/space";
import { leadHandled, leadTeach } from "@/bot/actions/feedback";
import { HandledButton, TeachForm } from "@/bot/components/Teach";

export const dynamic = "force-dynamic";

// "3 שעות", "יומיים", "25 דק'"
function waited(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} דק'`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  const d = Math.floor(h / 24);
  return d === 1 ? "יום" : d === 2 ? "יומיים" : `${d} ימים`;
}

export default async function LeadsPage() {
  const { supabase, space } = await requireSpace();
  if (space !== "business") redirect("/bot");
  const { waiting, handled, closedByThem } = await getAdLeads(supabase);
  const never = waiting.filter((l) => !l.answeredBefore);
  const owe = waiting.filter((l) => l.answeredBefore);

  return (
    <AppShell current="/bot/leads">
      <AutoRefresh seconds={60} />
      <PageBody
        title="פניות גיוס"
        subtitle="מועמדים (מהמודעה בפייסבוק ומכל מקום אחר) שמחכים לתשובה שלנו. מי שכבר ענינו לו והכדור אצלו לא מופיע כאן. טיפלת בטלפון? &quot;טופל&quot; מוריד אותו עד שיכתוב שוב."
      >
        {waiting.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">
            אין אף פונה שמחכה לנו. 🎉
          </section>
        ) : (
          [
            { title: "לא קיבלו מענה בכלל", list: never },
            { title: "כתבו שוב ומחכים לתשובה שלנו", list: owe },
          ]
            .filter((g) => g.list.length > 0)
            .map((g) => (
              <section key={g.title} className="space-y-2">
                <h2 className="font-bold">
                  {g.title} <span className="font-normal text-muted">({g.list.length})</span>
                </h2>
                <ul className="divide-y divide-line rounded-2xl bg-card border border-line">
                  {g.list.map((l) => {
                    const hours = (Date.now() - new Date(l.waitingSince).getTime()) / 3_600_000;
                    const late = hours >= 4;
                    const shown = l.pending.slice(-3);
                    return (
                      <li key={l.jid} className="p-3 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{l.name ?? l.phone ?? "איש קשר לא מזוהה"}</p>
                          {l.name && l.phone && <span className="text-xs text-muted" dir="ltr">{l.phone}</span>}
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              late ? "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300" : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                            }`}
                          >
                            מחכה {waited(l.waitingSince)}
                          </span>
                          {l.waPhone && (
                            <span className="ms-auto">
                              <CopyPhone phone={l.waPhone} className="rounded-xl bg-accent text-background px-3 py-1 text-sm font-medium" />
                            </span>
                          )}
                        </div>
                        <ul className="space-y-1 text-sm">
                          {l.pending.length > shown.length && <li className="text-xs text-muted">ועוד {l.pending.length - shown.length} הודעות קודמות…</li>}
                          {shown.map((m) => (
                            <li key={m.id} className="rounded-xl bg-sub px-3 py-1.5">
                              <span className="whitespace-pre-line line-clamp-3">{m.body?.trim() || KIND_LABELS[m.kind] || "הודעה"}</span>
                              <span className="block text-xs text-muted">{formatWhen(m.sent_at)}</span>
                            </li>
                          ))}
                        </ul>
                        {l.answeredBefore && <p className="text-xs text-muted">פנה לראשונה {formatWhen(l.firstAt)}</p>}
                        <div className="flex flex-wrap items-start gap-1.5">
                          <HandledButton action={leadHandled} fields={{ jid: l.jid, name: l.name ?? l.phone ?? "" }} />
                          <TeachForm
                            action={leadTeach}
                            fields={{ jid: l.jid, name: l.name ?? l.phone ?? "" }}
                            good="מועמד/ת אמיתי/ת"
                            bad="זה לא מועמד"
                            placeholder="למשל: זו לקוחה שמבקשת חוג, לא מועמדת / מתאים רק לגבעתיים / כבר דיברתי איתו בטלפון"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
        )}
        {handled > 0 && <p className="text-xs text-muted">עוד {handled} מועמדים קיבלו מאיתנו תשובה או סומנו &quot;טופל&quot;, והכדור אצלם.</p>}
        {closedByThem > 0 && (
          <p className="text-xs text-muted">עוד {closedByThem} ענו תשובה שסוגרת את העניין (למשל &quot;לא פנוי, תודה&quot;) ולא צריך לחזור אליהם.</p>
        )}
      </PageBody>
    </AppShell>
  );
}
