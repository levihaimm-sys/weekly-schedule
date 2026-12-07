"use client";

import { useState, useTransition } from "react";
import {
  addCareCard,
  addCareTrack,
  addCareTrackUpdate,
  deleteCareCard,
  deleteCareTrack,
  saveCareCard,
  saveCareTrack,
  type CareCard,
  type CareCardPatch,
  type CareField,
  type CareTask,
  type CareTrack,
  type CareTrackPatch,
} from "@/bot/actions/care";
import { CareTable, Field } from "@/bot/components/CareTable";

// Mom's care in layers. Layer 2: a track per big goal (where it stands, the
// one next step, what it waits for). Opening a track shows layer 3: its steps,
// its cards (doctors, contacts, the drug, funding, appointments) and its log.
// Opening a card shows its details, and layer 4: the WhatsApp messages it
// came from. Everything is editable in place.

export const KINDS: { value: string; label: string }[] = [
  { value: "doctor", label: "רופאים" },
  { value: "appointment", label: "תורים" },
  { value: "drug", label: "התרופה" },
  { value: "funding", label: "אפשרויות מימון" },
  { value: "contact", label: "אנשי קשר" },
  { value: "person", label: "אנשים" },
  { value: "other", label: "עוד" },
];
const KIND_ONE: Record<string, string> = {
  doctor: "רופא/ה",
  appointment: "תור",
  drug: "תרופה",
  funding: "מימון",
  contact: "איש קשר",
  person: "אדם",
  other: "אחר",
};
const CARD_STATUSES = ["לא פנינו", "להתקשר", "פנינו", "מחכים לתשובה", "נקבע תור", "ביקרנו", "נבחר", "לא מתאים", "נקבע", "בוצע", "בוטל"];

type Props = {
  tracks: CareTrack[];
  cards: CareCard[];
  tasks: CareTask[];
  deletedTasks: CareTask[];
  today: string;
  freshSince: string;
};

export function CareTracks(props: Props) {
  const [tracks, setTracks] = useState(props.tracks);
  const [cards, setCards] = useState(props.cards);
  const [prev, setPrev] = useState(props);
  if (props.tracks !== prev.tracks || props.cards !== prev.cards) {
    setPrev(props);
    setTracks(props.tracks);
    setCards(props.cards);
  }
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [newTrack, setNewTrack] = useState("");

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

  const api: Api = {
    saveTrack: (id, patch) => {
      const before = tracks;
      setTracks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      run(async () => {
        const row = await saveCareTrack(id, patch);
        setTracks((ts) => ts.map((t) => (t.id === id ? row : t)));
      }, () => setTracks(before));
    },
    noteTrack: (id, text) =>
      run(async () => {
        const row = await addCareTrackUpdate(id, text);
        setTracks((ts) => ts.map((t) => (t.id === id ? row : t)));
      }),
    deleteTrack: (t) => {
      if (!confirm(`למחוק את המסלול "${t.title}"?\nהצעדים והכרטיסים שלו יעברו ל"עוד".`)) return;
      setTracks((ts) => ts.filter((x) => x.id !== t.id));
      setCards((cs) => cs.map((c) => (c.track_id === t.id ? { ...c, track_id: null } : c)));
      run(() => deleteCareTrack(t.id));
    },
    saveCard: (id, patch) => {
      const before = cards;
      setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      run(async () => {
        const row = await saveCareCard(id, patch);
        setCards((cs) => cs.map((c) => (c.id === id ? row : c)));
      }, () => setCards(before));
    },
    addCard: (patch) =>
      run(async () => {
        const row = await addCareCard(patch);
        setCards((cs) => [...cs, row]);
      }),
    deleteCard: (c) => {
      if (!confirm(`למחוק את הכרטיס "${c.name}"?`)) return;
      const before = cards;
      setCards((cs) => cs.filter((x) => x.id !== c.id));
      run(() => deleteCareCard(c.id), () => setCards(before));
    },
  };

  const addTrack = () => {
    if (!newTrack.trim()) return;
    const title = newTrack;
    setNewTrack("");
    run(async () => {
      const row = await addCareTrack(title);
      setTracks((ts) => [...ts, row]);
    });
  };

  const looseTasks = props.tasks.filter((t) => !t.track_id || !tracks.some((tr) => tr.id === t.track_id));
  const looseCards = cards.filter((c) => !c.track_id || !tracks.some((tr) => tr.id === c.track_id));

  return (
    <div className="space-y-3">
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      {tracks.map((t, i) => (
        <TrackCard
          key={t.id}
          n={i + 1}
          t={t}
          tracks={tracks}
          cards={cards.filter((c) => c.track_id === t.id)}
          tasks={props.tasks.filter((x) => x.track_id === t.id)}
          deletedTasks={props.deletedTasks.filter((x) => x.track_id === t.id)}
          today={props.today}
          freshSince={props.freshSince}
          api={api}
        />
      ))}

      <div className="flex gap-2 text-sm">
        <input
          value={newTrack}
          onChange={(e) => setNewTrack(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addTrack()}
          placeholder="+ מסלול חדש (מטרה גדולה)…"
          className="min-w-0 flex-1 rounded-xl border border-dashed border-line bg-card px-3 py-2"
        />
        {newTrack && (
          <button type="button" onClick={addTrack} className="rounded-xl bg-accent px-3 py-2 font-semibold text-white">
            הוספה
          </button>
        )}
      </div>

      {(looseCards.length > 0 || looseTasks.length > 0) && (
        <section className="rounded-2xl border border-line bg-card p-4 space-y-3">
          <h3 className="font-bold">אנשי מפתח ועוד</h3>
          {looseCards.length > 0 && (
            <div className="space-y-1.5">
              {looseCards.map((c) => (
                <CardItem key={c.id} c={c} tracks={tracks} api={api} />
              ))}
            </div>
          )}
          {looseTasks.length > 0 && (
            <CareTable compact trackId={null} initial={looseTasks} deleted={props.deletedTasks.filter((x) => !x.track_id)} today={props.today} freshSince={props.freshSince} />
          )}
        </section>
      )}
    </div>
  );
}

type Api = {
  saveTrack: (id: string, patch: CareTrackPatch) => void;
  noteTrack: (id: string, text: string) => void;
  deleteTrack: (t: CareTrack) => void;
  saveCard: (id: string, patch: CareCardPatch) => void;
  addCard: (patch: CareCardPatch) => void;
  deleteCard: (c: CareCard) => void;
};

function TrackCard({
  n,
  t,
  tracks,
  cards,
  tasks,
  deletedTasks,
  today,
  freshSince,
  api,
}: {
  n: number;
  t: CareTrack;
  tracks: CareTrack[];
  cards: CareCard[];
  tasks: CareTask[];
  deletedTasks: CareTask[];
  today: string;
  freshSince: string;
  api: Api;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const openSteps = tasks.filter((x) => x.status !== "done");
  const urgent = openSteps.filter((x) => x.priority === 1 || (x.due && x.due <= today)).length;
  const last = t.updates[0];
  const fresh = last && last.at >= freshSince;

  return (
    <section className={`rounded-2xl border bg-card ${urgent ? "border-red-300 dark:border-red-900" : "border-line"}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="block w-full p-4 text-start">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">{n}</span>
          <h3 className="text-lg font-bold">{t.title}</h3>
          {t.stage && <span className="rounded-full bg-sub px-2.5 py-0.5 text-xs">{t.stage}</span>}
          {urgent > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">{urgent} דחוף</span>}
          <span className={`ms-auto text-muted transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
        </div>
        {t.status_line && <p className="mt-1.5 text-sm leading-relaxed">{t.status_line}</p>}
        {t.next_step && (
          <p className="mt-2 rounded-xl bg-accent-soft px-3 py-2 text-sm">
            <b>הצעד הבא:</b> {t.next_step}
            {t.next_owner && <span className="text-muted"> · {t.next_owner}</span>}
          </p>
        )}
        {t.depends_on && <p className="mt-1.5 text-sm text-amber-700 dark:text-amber-400">תלוי ב: {t.depends_on}</p>}
        <p className="mt-1.5 text-xs text-muted">
          {openSteps.length} צעדים פתוחים · {cards.length} כרטיסים
          {fresh && last && (
            <>
              {" "}
              · <span className="text-accent">חדש:</span> {last.who ? `${last.who}: ` : ""}
              {last.text}
            </>
          )}
        </p>
      </button>

      {open && (
        <div className="space-y-5 border-t border-line px-4 py-4">
          {t.goal && !editing && (
            <p className="text-sm">
              <span className="text-muted">המטרה:</span> {t.goal}
            </p>
          )}

          {editing && <TrackEditor t={t} api={api} onDone={() => setEditing(false)} />}

          <div className="space-y-2">
            <h4 className="font-semibold">צעדים</h4>
            <CareTable compact trackId={t.id} initial={tasks} deleted={deletedTasks} today={today} freshSince={freshSince} />
          </div>

          <TrackCards trackId={t.id} cards={cards} tracks={tracks} api={api} />

          <TrackLog t={t} api={api} />

          <div className="flex gap-3 text-xs">
            <button type="button" onClick={() => setEditing(!editing)} className="text-muted hover:text-foreground">
              {editing ? "סגירת העריכה" : "עריכת המסלול"}
            </button>
            <button type="button" onClick={() => api.deleteTrack(t)} className="text-red-600 hover:underline dark:text-red-400">
              מחיקת המסלול
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function TrackEditor({ t, api, onDone }: { t: CareTrack; api: Api; onDone: () => void }) {
  const field = (key: keyof CareTrackPatch, label: string, multiline = false, placeholder?: string) => (
    <label className="block space-y-1">
      <span className="text-xs text-muted">{label}</span>
      <Field
        key={`${key}-${t.updated_at}`}
        value={(t[key] as string | null) ?? ""}
        multiline={multiline}
        placeholder={placeholder}
        onCommit={(v) => v !== ((t[key] as string | null) ?? "") && api.saveTrack(t.id, { [key]: v || null } as CareTrackPatch)}
        className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5"
        ariaLabel={label}
      />
    </label>
  );
  return (
    <div className="space-y-2 rounded-xl bg-sub/60 p-3 text-sm">
      {field("title", "שם המסלול")}
      {field("goal", "המטרה", true)}
      <div className="grid gap-2 sm:grid-cols-2">
        {field("stage", "שלב", false, "בחירת רופא, ממתין, הושלם…")}
        {field("depends_on", "תלוי ב", false, "רופא, אישור, החלטה…")}
      </div>
      {field("status_line", "המצב עכשיו", true)}
      <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
        {field("next_step", "הצעד הבא")}
        {field("next_owner", "מי")}
      </div>
      <p className="text-xs text-muted">נשמר כשיוצאים מהשדה. מעכשיו הבוט רק יוסיף עדכונים למסלול הזה, ולא ישנה את מה שכתבת.</p>
      <button type="button" onClick={onDone} className="text-xs text-accent hover:underline">
        סיום
      </button>
    </div>
  );
}

function TrackCards({ trackId, cards, tracks, api }: { trackId: string; cards: CareCard[]; tracks: CareTrack[]; api: Api }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("doctor");
  const add = () => {
    if (!name.trim()) return;
    api.addCard({ name, kind, track_id: trackId });
    setName("");
  };
  const groups = KINDS.map((k) => ({ ...k, items: cards.filter((c) => (KINDS.some((x) => x.value === c.kind) ? c.kind : "other") === k.value) })).filter(
    (g) => g.items.length > 0,
  );
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.value} className="space-y-1.5">
          <h4 className="font-semibold">
            {g.label} <span className="text-xs font-normal text-muted">{g.items.length}</span>
          </h4>
          {g.items.map((c) => (
            <CardItem key={c.id} c={c} tracks={tracks} api={api} />
          ))}
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5 text-sm">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="+ כרטיס חדש (רופא, איש קשר, תור…)"
          className="min-w-0 flex-1 basis-48 rounded-lg border border-dashed border-line bg-card px-2.5 py-1.5"
        />
        {name && (
          <>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-lg border border-line bg-card px-2 py-1.5" aria-label="סוג">
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {KIND_ONE[k.value]}
                </option>
              ))}
            </select>
            <button type="button" onClick={add} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">
              הוספה
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function CardItem({ c, tracks, api }: { c: CareCard; tracks: CareTrack[]; api: Api }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-sub/40">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-start">
        {c.status && <StatusPill status={c.status} />}
        <span className="font-semibold">{c.name}</span>
        {c.subtitle && <span className="min-w-0 truncate text-sm text-muted">{c.subtitle}</span>}
        <span className={`ms-auto shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && !editing && (
        <div className="space-y-3 border-t border-line bg-card px-3 py-3 text-sm">
          {c.fields.length > 0 && (
            <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-[120px_1fr]">
              {c.fields.map((f, i) => (
                <div key={i} className="contents">
                  <dt className="text-muted">{f.label}</dt>
                  <dd className="leading-relaxed">
                    <Linked text={f.value} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {c.notes && (
            <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 leading-relaxed dark:bg-amber-950/40">
              <Linked text={c.notes} />
            </p>
          )}
          {c.sources.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted">מה נאמר בקבוצות</p>
              {c.sources.map((s, i) => (
                <blockquote key={i} className="border-s-2 border-line ps-2.5 text-sm">
                  <span className="text-xs text-muted">
                    {s.who}
                    {s.chat ? ` · ${s.chat}` : ""} · {shortDate(s.at)}
                  </span>
                  <br />
                  {s.text}
                </blockquote>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-muted hover:text-foreground">
            עריכה
          </button>
        </div>
      )}
      {open && editing && <CardEditor c={c} tracks={tracks} api={api} onDone={() => setEditing(false)} />}
    </div>
  );
}

function CardEditor({ c, tracks, api, onDone }: { c: CareCard; tracks: CareTrack[]; api: Api; onDone: () => void }) {
  const [name, setName] = useState(c.name);
  const [subtitle, setSubtitle] = useState(c.subtitle ?? "");
  const [status, setStatus] = useState(c.status ?? "");
  const [kind, setKind] = useState(c.kind);
  const [trackId, setTrackId] = useState(c.track_id ?? "");
  const [fields, setFields] = useState<CareField[]>(c.fields.length ? c.fields : [{ label: "", value: "" }]);
  const [notes, setNotes] = useState(c.notes ?? "");
  const setF = (i: number, patch: Partial<CareField>) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const save = () => {
    if (!name.trim()) return;
    api.saveCard(c.id, { name, subtitle: subtitle || null, status: status || null, kind, track_id: trackId || null, fields, notes: notes || null });
    onDone();
  };
  const input = "rounded-lg border border-line bg-card px-2.5 py-1.5";
  return (
    <div className="space-y-2 border-t border-line bg-card px-3 py-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-xs text-muted">שם</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`w-full ${input}`} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted">תיאור קצר</span>
          <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className={`w-full ${input}`} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted">מצב</span>
          <input value={status} onChange={(e) => setStatus(e.target.value)} list="care-card-statuses" className={`w-full ${input}`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-muted">סוג</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={`w-full ${input}`}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {KIND_ONE[k.value]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted">מסלול</span>
            <select value={trackId} onChange={(e) => setTrackId(e.target.value)} className={`w-full ${input}`}>
              <option value="">בלי מסלול</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <datalist id="care-card-statuses">
        {CARD_STATUSES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      <div className="space-y-1.5">
        <span className="block text-xs text-muted">פרטים</span>
        {fields.map((f, i) => (
          <div key={i} className="flex gap-1.5">
            <input value={f.label} onChange={(e) => setF(i, { label: e.target.value })} placeholder="טלפון, עלות, כתובת…" className={`w-32 shrink-0 ${input}`} />
            <input value={f.value} onChange={(e) => setF(i, { value: e.target.value })} className={`min-w-0 flex-1 ${input}`} />
            <button type="button" onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))} aria-label="הסרת השדה" className="px-1.5 text-muted hover:text-red-600">
              ✕
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setFields((fs) => [...fs, { label: "", value: "" }])} className="text-xs text-accent hover:underline">
          + שדה
        </button>
      </div>

      <label className="block space-y-1">
        <span className="text-xs text-muted">הערות</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={`w-full ${input}`} />
      </label>

      <div className="flex items-center gap-2 pt-1">
        <button type="button" onClick={save} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">
          שמירה
        </button>
        <button type="button" onClick={onDone} className="rounded-lg border border-line px-3 py-1.5">
          ביטול
        </button>
        <button type="button" onClick={() => api.deleteCard(c)} className="ms-auto text-xs text-red-600 hover:underline dark:text-red-400">
          מחיקת הכרטיס
        </button>
      </div>
    </div>
  );
}

function TrackLog({ t, api }: { t: CareTrack; api: Api }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const send = () => {
    if (!text.trim()) return;
    api.noteTrack(t.id, text);
    setText("");
  };
  const shown = all ? t.updates : t.updates.slice(0, 5);
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">עדכונים</h4>
      <div className="flex gap-2 text-sm">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="מה קרה? (דיברתי עם…, קבענו…, החלטנו…)"
          className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 py-1.5"
        />
        <button type="button" onClick={send} className="shrink-0 rounded-lg border border-line bg-card px-3 py-1.5 hover:bg-sub">
          הוספה
        </button>
      </div>
      {shown.length > 0 && (
        <ul className="space-y-1 text-sm">
          {shown.map((u, i) => (
            <li key={i} className="leading-snug">
              <span className="text-xs text-muted">{shortDate(u.at)}</span> {u.who && <b>{u.who}:</b>} {u.text}
            </li>
          ))}
        </ul>
      )}
      {t.updates.length > 5 && (
        <button type="button" onClick={() => setAll(!all)} className="text-xs text-muted hover:text-foreground">
          {all ? "פחות" : `כל ${t.updates.length} העדכונים`}
        </button>
      )}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone = /מחר|היום|להתקשר|דחוף/.test(status)
    ? "bg-accent-soft text-accent"
    : /נבחר|ביקרנו|נקבע|בוצע|במלאי/.test(status)
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
      : /לא מתאים|בוטל/.test(status)
        ? "bg-sub text-muted line-through"
        : "bg-sub text-muted";
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{status}</span>;
}

// Phone numbers become call links, emails mail links, web addresses links.
export function Linked({ text }: { text: string }) {
  const parts = text.split(/((?<![\w-])(?:\+972-?|0)\d{1,2}-?\d{3}-?\d{4}(?![\w-])|[\w.+-]+@[\w-]+\.[\w.-]+|(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|co\.il|org\.il|org|net)(?:\/[^\s]*)?)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return <span key={i}>{p}</span>;
        const href = /@/.test(p) ? `mailto:${p}` : /^\+?\d/.test(p) ? `tel:${p.replace(/-/g, "")}` : p.startsWith("http") ? p : `https://${p}`;
        return (
          <a key={i} href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="text-accent underline underline-offset-2" dir="ltr">
            {p}
          </a>
        );
      })}
    </>
  );
}

export function shortDate(iso: string) {
  const d = new Date(iso.includes("T") || iso.includes(" ") ? iso.replace(" ", "T") : `${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" });
}
