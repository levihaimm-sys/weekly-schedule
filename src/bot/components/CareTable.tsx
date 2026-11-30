"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { addCareNote, addCareTask, deleteCareTask, renameCareTopic, saveCareTask, type CareTask, type CareTaskPatch } from "@/bot/actions/care";

// Mom's task table: every field is editable in place and saved on the spot.
// Grouped by topic (or by owner / priority / status), filtered and searched.

const PRIORITIES = [
  { value: 1, label: "דחוף", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  { value: 2, label: "גבוה", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  { value: 3, label: "רגיל", cls: "bg-sub text-foreground" },
  { value: 4, label: "נמוך", cls: "bg-sub text-muted" },
];
const STATUSES = [
  { value: "open", label: "פתוח" },
  { value: "doing", label: "בטיפול" },
  { value: "waiting", label: "מחכה ל…" },
  { value: "done", label: "בוצע" },
] as const;
const DEFAULT_TOPICS = ["רופאים ותורים", "בדיקות וטיפולים", "תרופה ומימון", "מסמכים", "החלטות"];
const DEFAULT_OWNERS = ["חיים", "מיטל", "נובי", "נתנאל", "אמא"];
const NOBODY = "לא שובץ";

type GroupBy = "topic" | "owner" | "priority" | "status" | "none";

export function CareTable({
  initial,
  deleted: initialDeleted,
  today,
  freshSince,
  compact = false,
  trackId = null,
}: {
  initial: CareTask[];
  deleted: CareTask[];
  today: string;
  freshSince: string;
  // Inside a track: just the steps, no toolbar; new steps join the track.
  compact?: boolean;
  trackId?: string | null;
}) {
  const [tasks, setTasks] = useState(initial);
  const [deleted, setDeleted] = useState(initialDeleted);
  // The page refreshes every two minutes: take the server's fresh rows.
  const [prevInitial, setPrevInitial] = useState(initial);
  const [prevDeleted, setPrevDeleted] = useState(initialDeleted);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setTasks(initial);
  }
  if (initialDeleted !== prevDeleted) {
    setPrevDeleted(initialDeleted);
    setDeleted(initialDeleted);
  }

  const [groupBy, setGroupBy] = useState<GroupBy>(compact ? "none" : "topic");
  const [owner, setOwner] = useState("");
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const topics = useMemo(() => uniq([...DEFAULT_TOPICS, ...tasks.map((t) => t.topic)]), [tasks]);
  const owners = useMemo(() => uniq([...DEFAULT_OWNERS, ...tasks.map((t) => t.owner).filter((o): o is string => Boolean(o))]), [tasks]);

  const run = (fn: () => Promise<void>, rollback?: () => void) =>
    startTransition(async () => {
      try {
        setError(null);
        await fn();
      } catch (e) {
        rollback?.();
        setError(e instanceof Error ? e.message : "משהו השתבש");
      }
    });

  const save = (id: string, patch: CareTaskPatch) => {
    const before = tasks;
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    run(
      async () => {
        const row = await saveCareTask(id, patch);
        setTasks((ts) => ts.map((t) => (t.id === id ? row : t)));
      },
      () => setTasks(before),
    );
  };

  const add = (patch: CareTaskPatch) =>
    run(async () => {
      const row = await addCareTask(compact ? { ...patch, track_id: trackId } : patch);
      setTasks((ts) => [row, ...ts]);
      setOpen(row.id);
    });

  const remove = (t: CareTask) => {
    if (!confirm(`למחוק את "${t.title}"?\nאפשר לשחזר מ"נמחקו" למטה.`)) return;
    const before = tasks;
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    setDeleted((d) => [{ ...t, deleted_at: new Date().toISOString() }, ...d]);
    run(() => deleteCareTask(t.id), () => setTasks(before));
  };

  const restore = (t: CareTask) => {
    setDeleted((d) => d.filter((x) => x.id !== t.id));
    setTasks((ts) => [{ ...t, deleted_at: null }, ...ts]);
    run(() => deleteCareTask(t.id, true));
  };

  const note = (id: string, text: string) =>
    run(async () => {
      const row = await addCareNote(id, text);
      setTasks((ts) => ts.map((t) => (t.id === id ? row : t)));
    });

  const renameTopic = (from: string) => {
    const to = prompt(`שם חדש לנושא "${from}" (שם של נושא קיים יאחד ביניהם):`, from)?.trim();
    if (!to || to === from) return;
    setTasks((ts) => ts.map((t) => (t.topic === from ? { ...t, topic: to } : t)));
    run(() => renameCareTopic(from, to));
  };

  // Filter, sort, group.
  const q = query.trim();
  const visible = tasks
    .filter((t) => showDone || t.status !== "done")
    .filter((t) => !owner || (owner === NOBODY ? !t.owner : t.owner === owner))
    .filter((t) => !q || [t.title, t.details, t.owner, t.waiting_on, t.topic, ...t.updates.map((u) => u.text)].some((s) => s?.includes(q)))
    .sort(byUrgency);
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const openCount = tasks.length - doneCount;
  const urgent = tasks.filter((t) => t.status !== "done" && (t.priority === 1 || (t.due && t.due <= today))).length;
  const unassigned = tasks.filter((t) => t.status !== "done" && !t.owner).length;

  const groups = groupTasks(visible, groupBy, topics);

  return (
    <div className={compact ? "space-y-2" : "space-y-4"}>
      {!compact && (
      <>
      <div className="flex flex-wrap gap-2 text-sm">
        <Stat label="פתוחות" value={openCount} />
        <Stat label="דחוף / להיום" value={urgent} tone={urgent ? "red" : undefined} onClick={() => setGroupBy("priority")} />
        <Stat label="לא שובצו" value={unassigned} tone={unassigned ? "amber" : undefined} onClick={() => setOwner(owner === NOBODY ? "" : NOBODY)} />
        <Stat label="בוצעו" value={doneCount} onClick={() => setShowDone(!showDone)} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card p-2 text-sm">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש…" className="min-w-0 flex-1 basis-32 rounded-lg border border-line bg-card px-2.5 py-1.5" />
        <label className="flex items-center gap-1">
          <span className="text-muted">לפי</span>
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className="rounded-lg border border-line bg-card px-2 py-1.5">
            <option value="topic">נושא</option>
            <option value="owner">אחראי</option>
            <option value="priority">עדיפות</option>
            <option value="status">מצב</option>
            <option value="none">בלי קיבוץ</option>
          </select>
        </label>
        <select value={owner} onChange={(e) => setOwner(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5">
          <option value="">כל האחראים</option>
          {owners.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value={NOBODY}>{NOBODY}</option>
        </select>
        <label className="flex items-center gap-1.5 px-1">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          <span>להציג גם מה שבוצע</span>
        </label>
      </div>

      </>
      )}

      {!compact && <QuickAdd topics={topics} owners={owners} onAdd={add} />}

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      <datalist id="care-owners">
        {owners.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      <datalist id="care-topics">
        {topics.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      {visible.length === 0 && !compact && <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-muted">אין משימות שמתאימות לסינון.</p>}

      {groups.filter((g) => g.items.length > 0).map((g) => (
        <section key={g.key} className="space-y-1.5">
          {groupBy !== "none" && (
            <div className="flex items-center gap-2 px-1">
              <h3 className="font-bold">{g.label}</h3>
              <span className="text-xs text-muted">{g.items.length}</span>
              {groupBy === "topic" && (
                <>
                  <button type="button" onClick={() => renameTopic(g.key)} className="text-xs text-muted hover:text-foreground">
                    שינוי שם
                  </button>
                  <button type="button" onClick={() => add({ title: "משימה חדשה", topic: g.key })} className="text-xs text-accent hover:underline">
                    + משימה כאן
                  </button>
                </>
              )}
            </div>
          )}
          <div className="rounded-2xl border border-line bg-card overflow-hidden divide-y divide-line">
            <div className="hidden md:grid grid-cols-[28px_76px_minmax(0,1fr)_104px_124px_104px_28px] gap-2 px-3 py-1.5 text-xs text-muted bg-sub">
              <span />
              <span>עדיפות</span>
              <span>משימה</span>
              <span>מי</span>
              <span>עד מתי</span>
              <span>מצב</span>
              <span />
            </div>
            {g.items.map((t) => (
              <TaskLine
                key={t.id}
                t={t}
                today={today}
                freshSince={freshSince}
                expanded={open === t.id}
                onToggle={() => setOpen(open === t.id ? null : t.id)}
                onSave={(p) => save(t.id, p)}
                onDelete={() => remove(t)}
                onNote={(text) => note(t.id, text)}
              />
            ))}
          </div>
        </section>
      ))}

      {compact && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <CompactAdd owners={owners} onAdd={add} />
          {doneCount > 0 && (
            <button type="button" onClick={() => setShowDone(!showDone)} className="text-muted hover:text-foreground">
              {showDone ? "להסתיר את מה שבוצע" : `להציג ${doneCount} שבוצעו`}
            </button>
          )}
        </div>
      )}

      {deleted.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground w-fit">נמחקו ({deleted.length})</summary>
          <ul className="mt-2 rounded-2xl border border-line bg-card divide-y divide-line">
            {deleted.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-muted line-through">{t.title}</span>
                <button type="button" onClick={() => restore(t)} className="shrink-0 text-accent hover:underline">
                  לשחזר
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function TaskLine({
  t,
  today,
  freshSince,
  expanded,
  onToggle,
  onSave,
  onDelete,
  onNote,
}: {
  t: CareTask;
  today: string;
  freshSince: string;
  expanded: boolean;
  onToggle: () => void;
  onSave: (p: CareTaskPatch) => void;
  onDelete: () => void;
  onNote: (text: string) => void;
}) {
  const done = t.status === "done";
  const late = !done && t.due && t.due < today;
  const dueToday = !done && t.due === today;
  const last = t.updates[0];
  const fresh = last && last.at >= freshSince;
  const pr = PRIORITIES.find((p) => p.value === t.priority) ?? PRIORITIES[2];

  return (
    <div className={done ? "opacity-60" : ""}>
      <div className="grid grid-cols-[28px_minmax(0,1fr)_28px] md:grid-cols-[28px_76px_minmax(0,1fr)_104px_124px_104px_28px] items-start gap-x-2 gap-y-1.5 px-3 py-2.5">
        <button
          type="button"
          aria-label={done ? "להחזיר לפתוח" : "סימון כבוצע"}
          onClick={() => onSave({ status: done ? "open" : "done" })}
          className={`mt-1 grid size-5 place-items-center rounded-full border ${done ? "border-emerald-600 bg-emerald-600 text-white" : "border-line hover:border-emerald-600"}`}
        >
          {done && <span className="text-xs leading-none">✓</span>}
        </button>

        <select
          value={t.priority}
          onChange={(e) => onSave({ priority: Number(e.target.value) })}
          aria-label="עדיפות"
          className={`order-last md:order-none col-start-2 md:col-start-auto w-fit rounded-md px-1.5 py-1 text-xs font-semibold border-0 ${pr.cls}`}
        >
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <div className="min-w-0">
          <Field
            key={`title-${t.updated_at}`}
            value={t.title}
            onCommit={(v) => v && v !== t.title && onSave({ title: v })}
            className={`w-full bg-transparent font-medium leading-snug outline-none focus:rounded focus:ring-1 focus:ring-line ${done ? "line-through" : ""}`}
            ariaLabel="משימה"
          />
          {(t.waiting_on && t.status === "waiting") || (fresh && last) ? (
            <button type="button" onClick={onToggle} className="mt-0.5 block text-start text-xs text-muted hover:text-foreground">
              {t.status === "waiting" && t.waiting_on && <span className="text-amber-700 dark:text-amber-400">מחכים ל{t.waiting_on}. </span>}
              {fresh && last && (
                <span>
                  <span className="text-accent">{last.by === "bot" ? "עדכון מהקבוצה" : "עדכון"}:</span> {last.text}
                </span>
              )}
            </button>
          ) : t.details && !expanded ? (
            <button type="button" onClick={onToggle} className="mt-0.5 block max-w-full truncate text-start text-xs text-muted hover:text-foreground">
              {t.details}
            </button>
          ) : null}
        </div>

        <button type="button" onClick={onToggle} aria-label="פרטים" aria-expanded={expanded} className="md:order-last mt-0.5 grid size-7 place-items-center rounded-lg text-muted hover:bg-sub hover:text-foreground">
          <span className={`transition-transform ${expanded ? "rotate-180" : ""}`}>▾</span>
        </button>

        <div className="col-start-2 col-span-2 md:col-span-1 md:col-start-auto flex flex-wrap items-center gap-1.5 md:contents">
          <Field
            key={`owner-${t.updated_at}`}
            value={t.owner ?? ""}
            onCommit={(v) => v !== (t.owner ?? "") && onSave({ owner: v || null })}
            list="care-owners"
            placeholder={NOBODY}
            className={`w-24 md:w-full rounded-md border border-line bg-card px-1.5 py-1 text-sm ${t.owner ? "" : "placeholder:text-amber-700 dark:placeholder:text-amber-400"}`}
            ariaLabel="מי אחראי"
          />
          <input
            type="date"
            value={t.due ?? ""}
            onChange={(e) => onSave({ due: e.target.value || null })}
            aria-label="עד מתי"
            className={`w-32 md:w-full rounded-md border px-1.5 py-1 text-sm bg-card ${late ? "border-red-400 text-red-700 dark:text-red-400" : dueToday ? "border-amber-400" : "border-line"} ${t.due ? "" : "text-muted"}`}
          />
          <select
            value={t.status}
            onChange={(e) => onSave({ status: e.target.value as CareTask["status"] })}
            aria-label="מצב"
            className="w-24 md:w-full rounded-md border border-line bg-card px-1.5 py-1 text-sm"
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {expanded && <TaskDetails t={t} onSave={onSave} onDelete={onDelete} onNote={onNote} />}
    </div>
  );
}

function TaskDetails({ t, onSave, onDelete, onNote }: { t: CareTask; onSave: (p: CareTaskPatch) => void; onDelete: () => void; onNote: (text: string) => void }) {
  const [noteText, setNoteText] = useState("");
  const sendNote = () => {
    if (!noteText.trim()) return;
    onNote(noteText);
    setNoteText("");
  };
  return (
    <div className="space-y-3 border-t border-line bg-sub/50 px-4 py-3 text-sm md:pr-12">
      <label className="block space-y-1">
        <span className="text-xs text-muted">פרטים</span>
        <Field
          key={`details-${t.updated_at}`}
          multiline
          value={t.details ?? ""}
          onCommit={(v) => v !== (t.details ?? "") && onSave({ details: v || null })}
          placeholder="טלפונים, מה להגיד, מה להביא…"
          className="w-full rounded-lg border border-line bg-card px-2.5 py-2 leading-relaxed"
          ariaLabel="פרטים"
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-muted">נושא</span>
          <Field
            key={`topic-${t.updated_at}`}
            value={t.topic}
            list="care-topics"
            onCommit={(v) => v && v !== t.topic && onSave({ topic: v })}
            className="w-44 rounded-md border border-line bg-card px-2 py-1"
            ariaLabel="נושא"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted">מחכים ל…</span>
          <Field
            key={`wait-${t.updated_at}`}
            value={t.waiting_on ?? ""}
            onCommit={(v) => v !== (t.waiting_on ?? "") && onSave(v ? { waiting_on: v, status: "waiting" } : { waiting_on: null })}
            placeholder="מכבי, הרופא, נתנאל…"
            className="w-44 rounded-md border border-line bg-card px-2 py-1"
            ariaLabel="מחכים ל"
          />
        </label>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs text-muted">עדכונים</span>
        <div className="flex gap-2">
          <input
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendNote()}
            placeholder="מה קרה? (דיברתי עם המזכירה, קבענו ל…)"
            className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 py-1.5"
          />
          <button type="button" onClick={sendNote} className="shrink-0 rounded-lg border border-line bg-card px-3 py-1.5 hover:bg-sub">
            הוספה
          </button>
        </div>
        {t.updates.length > 0 && (
          <ul className="space-y-1">
            {t.updates.map((u, i) => (
              <li key={i} className="leading-snug">
                <span className="text-xs text-muted">
                  {shortDate(u.at)} · {u.by === "bot" ? "מהקבוצה" : "אני"}
                </span>{" "}
                {u.text}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted">
        <span>
          {t.source === "bot" ? "הבוט מצא את זה בשיחות" : "נוסף ידנית"} · {shortDate(t.created_at)}
        </span>
        <button type="button" onClick={onDelete} className="text-red-600 hover:underline dark:text-red-400">
          מחיקה
        </button>
      </div>
    </div>
  );
}

function QuickAdd({ topics, owners, onAdd }: { topics: string[]; owners: string[]; onAdd: (p: CareTaskPatch) => void }) {
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState(topics[0] ?? "כללי");
  const [owner, setOwner] = useState("");
  const [priority, setPriority] = useState(3);
  const [due, setDue] = useState("");
  const submit = () => {
    if (!title.trim()) return;
    onAdd({ title, topic, owner: owner || null, priority, due: due || null });
    setTitle("");
    setDue("");
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line p-2 text-sm">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="+ משימה חדשה…"
        className="min-w-0 flex-1 basis-48 rounded-lg border border-line bg-card px-2.5 py-1.5"
      />
      <select value={topic} onChange={(e) => setTopic(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="נושא">
        {topics.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <select value={owner} onChange={(e) => setOwner(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="מי">
        <option value="">מי?</option>
        {owners.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <select value={priority} onChange={(e) => setPriority(Number(e.target.value))} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="עדיפות">
        {PRIORITIES.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="עד מתי" />
      <button type="button" onClick={submit} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">
        הוספה
      </button>
    </div>
  );
}

// Adding a step inside a track: title, and optionally who and by when.
function CompactAdd({ owners, onAdd }: { owners: string[]; onAdd: (p: CareTaskPatch) => void }) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const submit = () => {
    if (!title.trim()) return;
    onAdd({ title, owner: owner || null, due: due || null, priority: 2 });
    setTitle("");
    setDue("");
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="+ צעד חדש…"
        className="min-w-0 flex-1 basis-40 rounded-lg border border-dashed border-line bg-card px-2.5 py-1.5"
      />
      {title && (
        <>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="מי">
            <option value="">מי?</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="עד מתי" />
          <button type="button" onClick={submit} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">
            הוספה
          </button>
        </>
      )}
    </div>
  );
}

// A text field that saves when you leave it or press Enter (Escape cancels).
export function Field({
  value,
  onCommit,
  className,
  placeholder,
  list,
  multiline = false,
  ariaLabel,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  list?: string;
  multiline?: boolean;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const commit = () => onCommit(draft.trim());
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setDraft(value);
      ref.current?.blur();
    } else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      ref.current?.blur();
    }
  };
  if (multiline) {
    return (
      <textarea
        ref={ref}
        value={draft}
        rows={Math.min(8, Math.max(2, Math.ceil(draft.length / 70)))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={keys}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />
    );
  }
  return (
    <input
      ref={ref}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={keys}
      placeholder={placeholder}
      list={list}
      aria-label={ariaLabel}
      className={className}
    />
  );
}

function Stat({ label, value, tone, onClick }: { label: string; value: number; tone?: "red" | "amber"; onClick?: () => void }) {
  const color = tone === "red" ? "text-red-700 dark:text-red-400" : tone === "amber" ? "text-amber-700 dark:text-amber-400" : "";
  return (
    <button type="button" onClick={onClick} className="rounded-xl border border-line bg-card px-3 py-1.5 hover:bg-sub">
      <span className={`font-bold ${color}`}>{value}</span> <span className="text-muted">{label}</span>
    </button>
  );
}

function byUrgency(a: CareTask, b: CareTask) {
  const doneA = a.status === "done" ? 1 : 0;
  const doneB = b.status === "done" ? 1 : 0;
  return doneA - doneB || a.priority - b.priority || (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.created_at.localeCompare(a.created_at);
}

function groupTasks(items: CareTask[], by: GroupBy, topicOrder: string[]) {
  if (by === "none") return [{ key: "all", label: "", items }];
  const keyOf = (t: CareTask): string =>
    by === "topic" ? t.topic : by === "owner" ? (t.owner ?? NOBODY) : by === "priority" ? String(t.priority) : t.status;
  const labelOf = (k: string) =>
    by === "priority" ? (PRIORITIES.find((p) => String(p.value) === k)?.label ?? k) : by === "status" ? (STATUSES.find((s) => s.value === k)?.label ?? k) : k;
  const map = new Map<string, CareTask[]>();
  for (const t of items) map.set(keyOf(t), [...(map.get(keyOf(t)) ?? []), t]);
  const order =
    by === "topic"
      ? topicOrder
      : by === "priority"
        ? ["1", "2", "3", "4"]
        : by === "status"
          ? STATUSES.map((s) => s.value as string)
          : [...map.keys()].sort((a, b) => (a === NOBODY ? -1 : b === NOBODY ? 1 : a.localeCompare(b, "he")));
  const keys = [...order.filter((k) => map.has(k)), ...[...map.keys()].filter((k) => !order.includes(k))];
  return keys.map((k) => ({ key: k, label: labelOf(k), items: map.get(k)! }));
}

function uniq(list: string[]) {
  return [...new Set(list.filter(Boolean))];
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" });
}
