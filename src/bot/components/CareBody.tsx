import { AutoRefresh } from "@/bot/components/AutoRefresh";
import { btn, Section } from "@/bot/components/Inbox";
import { isToRemember, RememberRow, SnoozeButton, TASK_COLS, type Task } from "@/bot/components/TaskRow";
import { CareMoveButton } from "@/bot/components/CareMove";
import { CareTracks } from "@/bot/components/CareTracks";
import { CareTracksRead } from "@/bot/components/CareTracksRead";
import { CopyLink } from "@/bot/components/CopyLink";
import { formatWhen, israelDay } from "@/bot/lib/format";
import type { Db } from "@/bot/lib/db";
import { setCareViewLink, setChatCare, type CareCard, type CareTask, type CareTrack } from "@/bot/actions/care";
import { setTopicStatus } from "@/bot/actions/topics";
import { careHandled, careTeach, deleteBotFeedback } from "@/bot/actions/feedback";
import { HandledButton, TeachForm } from "@/bot/components/Teach";

// Mom's care: everything about Haim's mother and her treatment, apart from
// the rest of his private WhatsApp. Built from the care chats (the siblings'
// forum, Netanel, the family group with Netanel) and mom-related messages
// anywhere else, including what the bot read in images and PDFs.
//
// The same page serves Haim (/bot/care, everything editable) and the family
// (/care-view/<token>, read only: no buttons, no teaching, no chat settings).

// The manager's view the bot rewrites on every update.
type Dashboard = {
  headline: string;
  attention: { title: string; detail: string | null; owner: string | null; when: string | null; urgent: boolean }[];
  week: { date: string | null; time: string | null; what: string; where: string | null; who_goes: string | null; prep: string | null; issue: string | null }[];
  decisions: { question: string; when: string | null; who: string | null }[];
  set_aside: { title: string; why: string }[];
};

type CareData = {
  dashboard?: Dashboard;
  overview?: string;
  diagnosis?: string | null;
  treatment?: string | null;
  next_up?: string | null;
  appointments?: { date: string | null; time: string | null; what: string; where: string | null; who_goes: string | null; notes: string | null }[];
  medications?: { name: string; how: string | null; notes: string | null }[];
  care_team?: { name: string; role: string; contact: string | null }[];
  family?: { who: string; does: string }[];
  waiting_on_others?: { who: string; what: string }[];
  open_questions?: string[];
  documents?: { date: string | null; title: string; gist: string }[];
  updates?: { date: string; text: string }[];
};

type Topic = {
  id: string;
  title: string;
  summary: string;
  waiting_on_me: string[];
  next_step: string | null;
  last_activity_at: string | null;
  care: boolean | null;
};

type Taught = { id: number; kind: string; item: string; verdict: "good" | "bad" | "note"; note: string | null; created_at: string };

const CARE_TRACK_COLS = "id, title, goal, stage, status_line, next_step, next_owner, depends_on, updates, sort, updated_at, state, state_reason";
const CARE_CARD_COLS = "id, track_id, kind, name, subtitle, status, fields, notes, sources, sort, updated_at";
const CARE_TASK_COLS = "id, track_id, title, details, topic, owner, due, priority, status, waiting_on, updates, source, deleted_at, created_at, updated_at";

export type CareView = Awaited<ReturnType<typeof loadCare>>;

// Everything the page shows. Read only; the personal account only.
export async function loadCare(supabase: Db, { readOnly = false } = {}) {
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const freshSince = new Date(now.getTime() - 2 * 86_400_000).toISOString();
  const none = Promise.resolve({ data: [] as unknown[] });
  const [{ data: file }, { data: taskRows }, { data: topicRows }, { data: chatRows }, { data: careRows }, { data: deletedRows }, { data: trackRows }, { data: cardRows }, { data: taughtRows }] = await Promise.all([
    supabase.from("care_file").select("data, history, updated_at, covered_until, view_token").eq("account_id", "personal").maybeSingle(),
    supabase.from("tasks").select(TASK_COLS).eq("account_id", "personal").eq("status", "open").eq("care", true).order("message_at", { ascending: false }).limit(200),
    supabase
      .from("topics")
      .select("id, title, summary, waiting_on_me, next_step, last_activity_at, care")
      .eq("account_id", "personal")
      .eq("status", "active")
      .eq("care", true)
      .order("last_activity_at", { ascending: false, nullsFirst: false })
      .limit(30),
    // The family sees which chats feed the page, not the rest of Haim's chats.
    readOnly
      ? supabase.from("chats").select("jid, name, is_group, care, priority, last_message_at").eq("account_id", "personal").eq("care", true).neq("priority", "ignore")
      : supabase.from("chats").select("jid, name, is_group, care, priority, last_message_at").eq("account_id", "personal").neq("priority", "ignore").order("last_message_at", { ascending: false, nullsFirst: false }).limit(400),
    // Open tasks, and what was done in the last month (shown on request).
    supabase
      .from("care_tasks")
      .select(CARE_TASK_COLS)
      .eq("account_id", "personal")
      .is("deleted_at", null)
      .or(`status.neq.done,done_at.gte.${monthAgo}`)
      .limit(500),
    readOnly ? none : supabase.from("care_tasks").select(CARE_TASK_COLS).eq("account_id", "personal").gte("deleted_at", monthAgo).order("deleted_at", { ascending: false }).limit(100),
    supabase.from("care_tracks").select(CARE_TRACK_COLS).eq("account_id", "personal").is("deleted_at", null).order("sort").order("created_at"),
    supabase.from("care_entities").select(CARE_CARD_COLS).eq("account_id", "personal").is("deleted_at", null).order("sort").order("created_at").limit(500),
    readOnly ? none : supabase.from("bot_feedback").select("id, kind, item, verdict, note, created_at").eq("account_id", "personal").eq("area", "care").neq("verdict", "handled").order("created_at", { ascending: false }).limit(30),
  ]);
  return {
    file: file as { data: CareData | null; history: { at: string; change: string }[] | null; updated_at: string | null; view_token: string | null } | null,
    tasks: (taskRows ?? []) as unknown as Task[],
    topics: (topicRows ?? []) as Topic[],
    chats: (chatRows ?? []) as { jid: string; name: string | null; is_group: boolean; care: boolean | null }[],
    careTasks: (careRows ?? []) as CareTask[],
    deletedTasks: (deletedRows ?? []) as CareTask[],
    tracks: (trackRows ?? []) as CareTrack[],
    cards: (cardRows ?? []) as CareCard[],
    taught: (taughtRows ?? []) as Taught[],
    freshSince,
  };
}

export function CareBody({ view, readOnly = false, viewUrl = null }: { view: CareView; readOnly?: boolean; viewUrl?: string | null }) {
  const { file, taught, careTasks, deletedTasks, topics, chats, cards, freshSince } = view;
  const now = new Date();
  const data = (file?.data ?? {}) as CareData;
  const history = file?.history ?? [];
  const nowIso = now.toISOString();
  const isSnoozed = (t: Task) => Boolean(t.snoozed_until && t.snoozed_until > nowIso);
  const open = view.tasks.filter((t) => !isSnoozed(t));
  const remember = open.filter(isToRemember).sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const careChats = chats.filter((c) => c.care === true);
  const otherChats = chats.filter((c) => c.care !== true && c.name);

  const today = israelDay(now);
  const appointments = (data.appointments ?? []).filter((a) => !a.date || a.date >= today);
  const allTracks = view.tracks;
  const tracks = allTracks.filter((t) => (t.state ?? "active") === "active");
  const asideTracks = allTracks.filter((t) => (t.state ?? "active") !== "active");
  const dash = data.dashboard;
  const trackName = new Map(allTracks.map((t) => [t.id, t.title]));
  const tomorrow = israelDay(new Date(now.getTime() + 86_400_000));
  const in10 = israelDay(new Date(now.getTime() + 10 * 86_400_000));
  const urgentSteps = careTasks
    .filter((t) => t.status !== "done" && (t.priority === 1 || (t.due && t.due <= tomorrow)))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.priority - b.priority);
  const soon = appointments.filter((a) => a.date && a.date <= in10).sort((a, b) => `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`));
  const hasFile = Boolean(file?.data && Object.keys(file.data).length);
  const Tracks = readOnly ? CareTracksRead : CareTracks;

  return (
    <>
      <AutoRefresh seconds={120} />
      <main className="mx-auto max-w-5xl px-4 md:px-8 py-6 md:py-10 space-y-10">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold text-balance">אמא מבריאה</h1>
          <p className="text-sm text-muted">
            הכול על הטיפול באמא במקום אחד, מתוך {careChats.length ? careChats.map((c) => c.name).join(", ") : "השיחות שסימנת"}, כולל מה שהבוט קרא בתמונות ובמסמכים ושמע בהקלטות.
            {file?.updated_at && <> עודכן {formatWhen(file.updated_at)}.</>}
          </p>
        </header>

        {!hasFile && (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-muted">
            הבוט בונה עכשיו את התיק של אמא מכל ההודעות בשיחות האלה. זה לוקח כמה דקות, והעמוד יתעדכן לבד.
          </p>
        )}

        {dash && <DashboardView dash={dash} appointments={data.appointments} today={today} lastChange={history[0]?.change ?? null} readOnly={readOnly} />}

        {!readOnly && <TeachCare taught={taught} />}

        {/* Before the bot wrote a dashboard: the old summary. */}
        {!dash && (
        <section className="rounded-2xl border border-line bg-card p-5 space-y-4">
          <h2 className="text-xl font-bold">תמונת מצב</h2>
          {data.next_up && (
            <p className="rounded-xl bg-accent-soft px-3 py-2 leading-relaxed">
              <b>הכי חשוב עכשיו:</b> {data.next_up}
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <h3 className="font-semibold text-red-700 dark:text-red-400">דחוף עכשיו ({urgentSteps.length})</h3>
              {urgentSteps.length === 0 ? (
                <p className="text-sm text-muted">אין כרגע משהו דחוף.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {urgentSteps.map((t) => (
                    <li key={t.id} className="leading-snug">
                      • {t.title}
                      <span className="text-muted">
                        {" "}
                        · {t.owner ?? <span className="text-amber-700 dark:text-amber-400">לא שובץ</span>}
                        {t.due && ` · ${dayLabel(t.due)}`}
                        {t.track_id && trackName.get(t.track_id) && ` · ${trackName.get(t.track_id)}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-1.5">
              <h3 className="font-semibold">ביומן, 10 הימים הקרובים</h3>
              {soon.length === 0 ? (
                <p className="text-sm text-muted">אין תורים ידועים.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {soon.map((a, i) => (
                    <li key={i} className="leading-snug">
                      <b>{[a.date ? dayLabel(a.date) : "", a.time].filter(Boolean).join(" ")}</b> · {a.what}
                      {a.who_goes && <b className="text-accent"> · 🚗 {a.who_goes}</b>}
                      {a.where && <span className="text-muted"> · {a.where}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {data.overview && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted hover:text-foreground w-fit">התמונה המלאה</summary>
              <p className="mt-2 leading-relaxed">{data.overview}</p>
              {history[0]?.change && (
                <p className="mt-2 text-muted">
                  <b>עדכון אחרון:</b> {history[0].change}
                </p>
              )}
            </details>
          )}
        </section>
        )}

        {/* The detail layers: the tracks on the table, their steps and cards, and the sources. */}
        <details className="rounded-2xl border border-line bg-card p-4" open={!dash}>
          <summary className="cursor-pointer font-bold">
            מה שעל הפרק בפירוט: {tracks.map((t) => t.title).join(" · ") || "מסלולים"}
          </summary>
          <p className="mt-2 text-sm text-muted">
            כל מסלול: איפה הוא עומד, הצעד הבא, הצעדים, הכרטיסים (רופאים, תורים, אנשי קשר) וההודעות שמהן זה הגיע.{!readOnly && " אפשר לערוך הכול."}
          </p>
          <div className="mt-4">
            <Tracks tracks={tracks} cards={cards.filter((c) => !c.track_id || tracks.some((t) => t.id === c.track_id))} tasks={careTasks.filter((t) => !t.track_id || tracks.some((x) => x.id === t.track_id))} deletedTasks={deletedTasks} today={today} freshSince={freshSince} />
          </div>
        </details>

        {asideTracks.length > 0 && (
          <details className="rounded-2xl border border-dashed border-line p-4">
            <summary className="cursor-pointer font-bold text-muted">בהמתנה או שירדו מהפרק ({asideTracks.length})</summary>
            <ul className="mt-3 space-y-1 text-sm">
              {asideTracks.map((t) => (
                <li key={t.id}>
                  <b>{t.title}</b>
                  <span className="text-muted"> · {t.state === "closed" ? "ירד מהפרק" : "בהמתנה"}{t.state_reason && `: ${t.state_reason}`}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <Tracks tracks={asideTracks} cards={cards.filter((c) => c.track_id && asideTracks.some((t) => t.id === c.track_id))} tasks={careTasks.filter((t) => t.track_id && asideTracks.some((x) => x.id === t.track_id))} deletedTasks={[]} today={today} freshSince={freshSince} />
            </div>
          </details>
        )}

        <details className="rounded-2xl border border-line bg-card p-4">
          <summary className="cursor-pointer font-bold">רקע: המחלה, תרופות, מסמכים, שאלות פתוחות וציר זמן</summary>
          <div className="mt-6 space-y-10">
        {appointments.length > 0 && (
          <Section title="תורים וטיפולים" tone="remember" count={appointments.length}>
            <Box>
              {appointments.map((a, i) => (
                <Row
                  key={i}
                  main={
                    <>
                      <b>{[a.date ? dayLabel(a.date) : "בלי תאריך", a.time].filter(Boolean).join(" ")}</b> · {a.what}
                      {a.who_goes && <b className="text-accent"> · 🚗 {a.who_goes}</b>}
                    </>
                  }
                  sub={[a.where, a.notes].filter(Boolean).join(" · ") || null}
                />
              ))}
            </Box>
          </Section>
        )}

        {remember.length > 0 && (
          <Section title="לזכור" tone="remember" count={remember.length}>
            {readOnly ? (
              <Box>
                {remember.map((t) => (
                  <Row key={t.id} main={t.summary} sub={[t.chats?.is_group ? t.chats?.name : t.sender_name, t.due_at && formatWhen(t.due_at)].filter(Boolean).join(" · ") || null} />
                ))}
              </Box>
            ) : (
              <ul className="rounded-2xl border border-line bg-card overflow-hidden divide-y divide-line">
                {remember.map((t) => (
                  <RememberRow key={t.id} t={t} />
                ))}
              </ul>
            )}
          </Section>
        )}

        {((data.waiting_on_others?.length ?? 0) > 0 || (data.open_questions?.length ?? 0) > 0) && (
          <Section title="פתוח">
            {(data.waiting_on_others?.length ?? 0) > 0 && (
              <Card title="מחכים לאחרים">
                {data.waiting_on_others!.map((w, i) => (
                  <li key={i}>
                    <b>{w.who}</b>: {w.what}
                  </li>
                ))}
              </Card>
            )}
            {(data.open_questions?.length ?? 0) > 0 && (
              <Card title="שאלות והחלטות פתוחות">
                {data.open_questions!.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </Card>
            )}
          </Section>
        )}

        {(data.diagnosis || data.treatment) && (
          <Section title="המחלה והטיפול">
            <div className="rounded-2xl border border-line bg-card p-5 space-y-3 leading-relaxed">
              {data.diagnosis && (
                <p>
                  <b>מה ידוע:</b> {data.diagnosis}
                </p>
              )}
              {data.treatment && (
                <p>
                  <b>הטיפול:</b> {data.treatment}
                </p>
              )}
            </div>
          </Section>
        )}

        {(data.medications?.length ?? 0) > 0 && (
          <Section title="תרופות">
            <Box>
              {data.medications!.map((m, i) => (
                <Row key={i} main={<b>{m.name}</b>} sub={[m.how, m.notes].filter(Boolean).join(" · ") || null} />
              ))}
            </Box>
          </Section>
        )}

        {((data.care_team?.length ?? 0) > 0 || (data.family?.length ?? 0) > 0) && (
          <Section title="אנשים">
            {(data.care_team?.length ?? 0) > 0 && (
              <Card title="צוות מטפל ואנשי קשר">
                {data.care_team!.map((p, i) => (
                  <li key={i}>
                    <b>{p.name}</b> · {p.role}
                    {p.contact && <> · <Contact value={p.contact} /></>}
                  </li>
                ))}
              </Card>
            )}
            {(data.family?.length ?? 0) > 0 && (
              <Card title="מי במשפחה עושה מה">
                {data.family!.map((f, i) => (
                  <li key={i}>
                    <b>{f.who}</b>: {f.does}
                  </li>
                ))}
              </Card>
            )}
          </Section>
        )}

        {(data.documents?.length ?? 0) > 0 && (
          <Section title="מסמכים ותמונות" hint="מה שהבוט קרא במסמכים ובתמונות שנשלחו לשיחות.">
            <Box>
              {data.documents!.map((d, i) => (
                <Row key={i} main={<b>{d.title}</b>} sub={[d.date && dayLabel(d.date), d.gist].filter(Boolean).join(" · ")} />
              ))}
            </Box>
          </Section>
        )}

        {topics.length > 0 && (
          <Section title="נושאים" hint="כרטיס לכל עניין מתמשך סביב אמא." count={topics.length}>
            <ul className="space-y-3">
              {topics.map((t) => (
                <li key={t.id} className="rounded-2xl border border-line bg-card p-4 space-y-2">
                  <h3 className="font-bold text-accent">{t.title}</h3>
                  <p className="text-sm leading-relaxed">{t.summary}</p>
                  {t.waiting_on_me?.length > 0 && (
                    <ul className="list-disc pr-5 text-sm">
                      {t.waiting_on_me.map((w, i) => (
                        <li key={i}>
                          <b>{readOnly ? "מחכה לחיים:" : "מחכה לך:"}</b> {w}
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.next_step && (
                    <p className="text-sm">
                      <b>הצעד הבא:</b> {t.next_step}
                    </p>
                  )}
                  {!readOnly && (
                    <div className="flex flex-wrap gap-1.5">
                      <TopicButton id={t.id} status="resolved" label="העניין הסתיים" className={btn.plain} />
                      <SnoozeButton table="topics" id={t.id} />
                      <CareMoveButton table="topics" id={t.id} care={t.care} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(data.updates?.length ?? 0) > 0 && (
          <details className="rounded-2xl border border-line bg-card p-4">
            <summary className="cursor-pointer font-bold">ציר זמן ({data.updates!.length})</summary>
            <ul className="mt-3 space-y-1.5 text-sm">
              {data.updates!.map((u, i) => (
                <li key={i}>
                  <span className="text-muted">{dayLabel(u.date)}</span> · {u.text}
                </li>
              ))}
            </ul>
          </details>
        )}
          </div>
        </details>

        {!readOnly && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted hover:text-foreground w-fit">השיחות של אמא ({careChats.length})</summary>
            <div className="mt-3 rounded-2xl border border-line bg-card p-4 space-y-3">
              <p className="text-muted">כל מה שנכתב בשיחות האלה מגיע לכאן, והבוט קורא בהן גם תמונות ומסמכים. מהשיחות האחרות מגיע לכאן רק מה שקשור לאמא.</p>
              <ul className="divide-y divide-line">
                {careChats.map((c) => (
                  <li key={c.jid} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      {c.is_group ? "👥 " : "👤 "}
                      {c.name ?? c.jid.split("@")[0]}
                    </span>
                    <ChatCareButton jid={c.jid} care={false} label="להוציא" />
                  </li>
                ))}
              </ul>
              <form action={setChatCare} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="care" value="true" />
                <select name="jid" required className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2 py-1.5">
                  <option value="">להוסיף שיחה…</option>
                  {otherChats.map((c) => (
                    <option key={c.jid} value={c.jid}>
                      {c.is_group ? "👥 " : "👤 "}
                      {c.name}
                    </option>
                  ))}
                </select>
                <button className={btn.plain}>להוסיף</button>
              </form>
            </div>
          </details>
        )}

        {!readOnly && <ShareView url={viewUrl} />}
      </main>
    </>
  );
}

// The family's view-only link: make one, copy it, replace it, turn it off.
function ShareView({ url }: { url: string | null }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted hover:text-foreground w-fit">קישור צפייה למשפחה{url ? " (פעיל)" : ""}</summary>
      <div className="mt-3 rounded-2xl border border-line bg-card p-4 space-y-3">
        <p className="text-muted">
          דף צפייה בלבד, בדיוק כמו הדף הזה, בלי כפתורים, בלי &quot;ללמד את הבוט&quot; ובלי רשימת השיחות. לא צריך להתחבר: כל מי שמחזיק בקישור רואה את הדף, ורק אותו.
        </p>
        {url ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-line bg-sub px-2.5 py-1.5 text-xs">
                {url}
              </code>
              <CopyLink url={url} />
            </div>
            <div className="flex flex-wrap gap-2">
              <form action={setCareViewLink}>
                <input type="hidden" name="on" value="true" />
                <button className={btn.plain}>קישור חדש (הישן יפסיק לעבוד)</button>
              </form>
              <form action={setCareViewLink}>
                <input type="hidden" name="on" value="false" />
                <button className={`${btn.quiet} text-red-600`}>לבטל את הקישור</button>
              </form>
            </div>
          </>
        ) : (
          <form action={setCareViewLink}>
            <input type="hidden" name="on" value="true" />
            <button className={btn.primary}>ליצור קישור צפייה</button>
          </form>
        )}
      </div>
    </details>
  );
}

// "2026-12-03" -> "ד' 3/12"; today/tomorrow by name, still with the date.
function dayLabel(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(day)) return day;
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  const today = israelDay(new Date());
  const tomorrow = israelDay(new Date(Date.now() + 86_400_000));
  const wd = d.toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "short" });
  const date = d.toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" });
  if (day.slice(0, 10) === today) return `היום ${date}`;
  if (day.slice(0, 10) === tomorrow) return `מחר ${date}`;
  return `${wd} ${date}`;
}

// Who takes mom, as a badge that stands out.
function WhoGoes({ who }: { who: string | null }) {
  if (!who) return null;
  if (/^(הולכת\s*)?לבד/.test(who.trim())) return <span className="inline-block rounded-full bg-sub px-2.5 py-0.5 text-sm font-medium">🚶 הולכת לבד</span>;
  // Older files put the problem in this field; show it as a warning, not a person.
  if (/חסר|אין מלווה|לא סוכם|לא ידוע/.test(who)) return <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">⚠ {who}</span>;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-sm font-bold text-white">
      🚗 לוקח/ת: {who}
    </span>
  );
}

type Visit = { date: string | null; time: string | null; what: string; where: string | null; who_goes: string | null; prep: string | null; issue: string | null };

// The dashboard's coming days, plus every later appointment from the file,
// so the list holds all known appointments, not just the next few days.
function allVisits(week: Visit[], appointments: CareData["appointments"], today: string): Visit[] {
  const out = week.filter((w) => !w.date || w.date >= today);
  const seen = new Set(out.map((w) => `${w.date ?? ""}|${(w.time ?? "").slice(0, 5)}`));
  for (const a of appointments ?? []) {
    if (a.date && a.date < today) continue;
    const key = `${a.date ?? ""}|${(a.time ?? "").slice(0, 5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: a.date, time: a.time, what: a.what, where: a.where, who_goes: a.who_goes, prep: a.notes, issue: null });
  }
  return out.sort((a, b) => `${a.date ?? "9999"}${a.time ?? ""}`.localeCompare(`${b.date ?? "9999"}${b.time ?? ""}`));
}

// The top of the page: where things stand in a sentence, what needs someone
// now, the coming days with their logistics and problems, the open decisions,
// and what was put aside.
function DashboardView({ dash, appointments, today, lastChange, readOnly }: { dash: Dashboard; appointments: CareData["appointments"]; today: string; lastChange: string | null; readOnly: boolean }) {
  const week = allVisits(dash.week ?? [], appointments, today);
  const attention = dash.attention ?? [];
  const decisions = dash.decisions ?? [];
  const aside = dash.set_aside ?? [];
  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-accent-soft px-5 py-4">
        <p className="text-lg font-semibold leading-relaxed text-balance">{dash.headline}</p>
        {lastChange && <p className="mt-1.5 text-sm text-muted">מה חדש: {lastChange}</p>}
      </section>

      <div className="grid gap-5 md:grid-cols-5">
        <section className="md:col-span-3 rounded-2xl border border-line bg-card p-5 space-y-3">
          <h2 className="text-lg font-bold">תורים וטיפולים ({week.length})</h2>
          {week.length === 0 ? (
            <p className="text-sm text-muted">אין תורים ידועים.</p>
          ) : (
            <ol className="space-y-3">
              {week.map((w, i) => (
                <li key={i} className="flex gap-3">
                  <div className="w-20 shrink-0 text-center">
                    <p className={`font-bold leading-tight ${w.date === today ? "text-accent" : ""}`}>{w.date ? dayLabel(w.date) : "בלי תאריך"}</p>
                    {w.time && <p className="text-sm tabular-nums text-muted">{w.time}</p>}
                  </div>
                  <div className="min-w-0 flex-1 border-s-2 border-line ps-3 space-y-1">
                    <p className="font-semibold leading-snug">{w.what}</p>
                    <WhoGoes who={w.who_goes} />
                    {w.where && <p className="text-sm text-muted leading-snug">{w.where}</p>}
                    {w.prep && <p className="text-sm leading-snug">להכין: {w.prep}</p>}
                    {w.issue && (
                      <p className="rounded-lg bg-amber-100 px-2 py-1 text-sm font-medium leading-snug text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">⚠ {w.issue}</p>
                    )}
                    {!readOnly && (
                      <div className="flex flex-wrap items-start gap-1.5 pt-0.5">
                        {w.issue && <HandledButton action={careHandled} fields={{ kind: "appointment", item: w.issue }} label="✓ הבעיה נפתרה" />}
                        <TeachForm
                          action={careTeach}
                          fields={{ kind: "appointment", item: [w.date, w.time, w.what].filter(Boolean).join(" ") }}
                          good="נכון"
                          bad="יש פה טעות"
                          placeholder="מה נכון? למשל: נובי לוקחת אותה, לא נילוס / התור הזה בוטל"
                        />
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="md:col-span-2 rounded-2xl border border-line bg-card p-5 space-y-3">
          <h2 className="text-lg font-bold">מה צריך לקרות</h2>
          {attention.length === 0 ? (
            <p className="text-sm text-muted">אין כרגע משהו שמחכה לפעולה.</p>
          ) : (
            <ul className="space-y-3">
              {attention.map((a, i) => (
                <li key={i} className={`rounded-xl border px-3 py-2.5 ${a.urgent ? "border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30" : "border-line"}`}>
                  <p className="font-semibold leading-snug">{a.title}</p>
                  {a.detail && <p className="mt-0.5 text-sm leading-snug">{a.detail}</p>}
                  {(a.owner || a.when) && (
                    <p className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                      {a.owner && <span className="rounded-full bg-sub px-2 py-0.5 font-medium">{a.owner}</span>}
                      {a.when && <span className={`rounded-full px-2 py-0.5 font-medium ${a.urgent ? "bg-rose-600 text-white" : "bg-sub"}`}>{a.when}</span>}
                    </p>
                  )}
                  {!readOnly && (
                    <div className="mt-2 flex flex-wrap items-start gap-1.5">
                      <HandledButton action={careHandled} fields={{ kind: "attention", item: a.title }} />
                      <TeachForm
                        action={careTeach}
                        fields={{ kind: "attention", item: a.title }}
                        good="טוב שהצגת"
                        bad="לא היה צריך"
                        placeholder="למה? למשל: זה כבר נעשה / זה של מיטל, לא שלי"
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {(decisions.length > 0 || aside.length > 0) && (
        <div className="grid gap-5 md:grid-cols-2">
          {decisions.length > 0 && (
            <section className="rounded-2xl border border-line bg-card p-5 space-y-2">
              <h2 className="text-lg font-bold">החלטות שמחכות</h2>
              <ul className="space-y-2">
                {decisions.map((d, i) => (
                  <li key={i} className="leading-snug">
                    {d.question}
                    {(d.who || d.when) && <span className="block text-sm text-muted">{[d.who, d.when].filter(Boolean).join(" · ")}</span>}
                    {!readOnly && (
                      <div className="mt-1.5 flex flex-wrap items-start gap-1.5">
                        <HandledButton action={careHandled} fields={{ kind: "decision", item: d.question }} label="✓ הוחלט" />
                        <TeachForm action={careTeach} fields={{ kind: "decision", item: d.question }} good="נכון" bad="לא מדויק" placeholder="מה הוחלט, או מה לא נכון כאן?" />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {aside.length > 0 && (
            <section className="rounded-2xl border border-dashed border-line p-5 space-y-2">
              <h2 className="text-lg font-bold text-muted">לא על הפרק כרגע</h2>
              <ul className="space-y-2 text-sm">
                {aside.map((s, i) => (
                  <li key={i} className="leading-snug">
                    <b>{s.title}</b>
                    <span className="text-muted"> · {s.why}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

// A free note for the whole page, and what was already taught (can be removed).
function TeachCare({ taught }: { taught: Taught[] }) {
  return (
    <details className="rounded-2xl border border-line bg-card p-4">
      <summary className="cursor-pointer font-bold">ללמד את הבוט על אמא{taught.length > 0 && <span className="font-normal text-muted"> ({taught.length})</span>}</summary>
      <p className="mt-2 text-sm text-muted">
        מה הבוט מפספס או מבין לא נכון? הוא קורא את זה בכל עדכון של התיק. אפשר גם ללמד אותו על כל פריט בנפרד, בכפתור &quot;ללמד את הבוט&quot; שליד הפריט.
      </p>
      <form action={careTeach} className="mt-3 space-y-2">
        <input type="hidden" name="kind" value="general" />
        <input type="hidden" name="verdict" value="note" />
        <textarea
          name="note"
          required
          rows={3}
          placeholder="למשל: נובי לא נוהגת, כשהיא 'לוקחת' זה במונית. / ביבנה אמא תמיד הולכת לבד. / שאלות על הבר מצווה לא שייכות לכאן."
          className="w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
        />
        <button className={btn.primary}>לשמור</button>
      </form>
      {taught.length > 0 && (
        <ul className="mt-4 divide-y divide-line text-sm">
          {taught.map((f) => (
            <li key={f.id} className="flex justify-between gap-3 py-2">
              <div className="min-w-0">
                <p>
                  {f.verdict === "good" ? "👍 " : f.verdict === "bad" ? "👎 " : "📝 "}
                  {f.kind !== "general" && <span className="text-muted">{f.item}: </span>}
                  {f.note ?? ""}
                </p>
                <p className="text-xs text-muted">{formatWhen(f.created_at)}</p>
              </div>
              <form action={deleteBotFeedback}>
                <input type="hidden" name="id" value={f.id} />
                <input type="hidden" name="account" value="personal" />
                <button className="text-xs text-muted hover:text-red-600">מחיקה</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <ul className="rounded-2xl border border-line bg-card overflow-hidden divide-y divide-line">{children}</ul>;
}

function Row({ main, sub, warn = false }: { main: React.ReactNode; sub?: string | null; warn?: boolean }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className={`mt-1.5 size-2 rounded-full shrink-0 ${warn ? "bg-amber-500" : "bg-accent"}`} />
      <div className="min-w-0 flex-1">
        <p className="leading-snug">{main}</p>
        {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
      </div>
    </li>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <p className="font-semibold mb-1.5">{title}</p>
      <ul className="list-disc pr-5 space-y-1 text-sm leading-relaxed">{children}</ul>
    </div>
  );
}

// A phone number becomes a link to call.
function Contact({ value }: { value: string }) {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.length >= 9 && digits.length <= 14) {
    return (
      <a href={`tel:${digits}`} className="text-accent underline underline-offset-2" dir="ltr">
        {value}
      </a>
    );
  }
  return <span>{value}</span>;
}

function TopicButton({ id, status, label, className }: { id: string; status: string; label: string; className: string }) {
  return (
    <form action={setTopicStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={className}>{label}</button>
    </form>
  );
}

function ChatCareButton({ jid, care, label }: { jid: string; care: boolean; label: string }) {
  return (
    <form action={setChatCare}>
      <input type="hidden" name="jid" value={jid} />
      <input type="hidden" name="care" value={String(care)} />
      <button className={btn.quiet}>{label}</button>
    </form>
  );
}
