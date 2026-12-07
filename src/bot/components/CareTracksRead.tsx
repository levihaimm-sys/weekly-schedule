"use client";

import { useState } from "react";
import type { CareCard, CareTask, CareTrack } from "@/bot/actions/care";
import { KINDS, Linked, shortDate, StatusPill } from "@/bot/components/CareTracks";

// The family's read-only view of the tracks: the same cards as CareTracks,
// opened the same way, with nothing to edit, add or delete.

type Props = {
  tracks: CareTrack[];
  cards: CareCard[];
  tasks: CareTask[];
  deletedTasks: CareTask[];
  today: string;
  freshSince: string;
};

export function CareTracksRead({ tracks, cards, tasks, today, freshSince }: Props) {
  const looseTasks = tasks.filter((t) => !t.track_id || !tracks.some((tr) => tr.id === t.track_id));
  const looseCards = cards.filter((c) => !c.track_id || !tracks.some((tr) => tr.id === c.track_id));
  return (
    <div className="space-y-3">
      {tracks.map((t, i) => (
        <TrackCard key={t.id} n={i + 1} t={t} cards={cards.filter((c) => c.track_id === t.id)} tasks={tasks.filter((x) => x.track_id === t.id)} today={today} freshSince={freshSince} />
      ))}
      {(looseCards.length > 0 || looseTasks.length > 0) && (
        <section className="rounded-2xl border border-line bg-card p-4 space-y-3">
          <h3 className="font-bold">אנשי מפתח ועוד</h3>
          {looseCards.length > 0 && (
            <div className="space-y-1.5">
              {looseCards.map((c) => (
                <CardItem key={c.id} c={c} />
              ))}
            </div>
          )}
          {looseTasks.length > 0 && <Steps tasks={looseTasks} today={today} />}
        </section>
      )}
    </div>
  );
}

function TrackCard({ n, t, cards, tasks, today, freshSince }: { n: number; t: CareTrack; cards: CareCard[]; tasks: CareTask[]; today: string; freshSince: string }) {
  const [open, setOpen] = useState(false);
  const openSteps = tasks.filter((x) => x.status !== "done");
  const urgent = openSteps.filter((x) => x.priority === 1 || (x.due && x.due <= today)).length;
  const last = t.updates[0];
  const fresh = last && last.at >= freshSince;
  const groups = KINDS.map((k) => ({ ...k, items: cards.filter((c) => (KINDS.some((x) => x.value === c.kind) ? c.kind : "other") === k.value) })).filter((g) => g.items.length > 0);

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
          {t.goal && (
            <p className="text-sm">
              <span className="text-muted">המטרה:</span> {t.goal}
            </p>
          )}
          {tasks.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-semibold">צעדים</h4>
              <Steps tasks={tasks} today={today} />
            </div>
          )}
          {groups.map((g) => (
            <div key={g.value} className="space-y-1.5">
              <h4 className="font-semibold">
                {g.label} <span className="text-xs font-normal text-muted">{g.items.length}</span>
              </h4>
              {g.items.map((c) => (
                <CardItem key={c.id} c={c} />
              ))}
            </div>
          ))}
          {t.updates.length > 0 && <Log t={t} />}
        </div>
      )}
    </section>
  );
}

// Open steps first (urgent and by date), then what was done.
function Steps({ tasks, today }: { tasks: CareTask[]; today: string }) {
  const [showDone, setShowDone] = useState(false);
  const open = tasks
    .filter((t) => t.status !== "done")
    .sort((a, b) => a.priority - b.priority || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const done = tasks.filter((t) => t.status === "done");
  return (
    <div className="space-y-1.5 text-sm">
      <ul className="divide-y divide-line rounded-xl border border-line">
        {open.map((t) => (
          <Step key={t.id} t={t} today={today} />
        ))}
        {showDone && done.map((t) => <Step key={t.id} t={t} today={today} />)}
      </ul>
      {done.length > 0 && (
        <button type="button" onClick={() => setShowDone(!showDone)} className="text-xs text-muted hover:text-foreground">
          {showDone ? "להסתיר את מה שבוצע" : `בוצעו (${done.length})`}
        </button>
      )}
    </div>
  );
}

function Step({ t, today }: { t: CareTask; today: string }) {
  const done = t.status === "done";
  const late = !done && t.due && t.due <= today;
  return (
    <li className="flex items-start gap-2.5 px-3 py-2">
      <span className={`mt-0.5 shrink-0 ${done ? "text-emerald-600" : "text-muted"}`}>{done ? "✓" : "○"}</span>
      <div className="min-w-0 flex-1">
        <p className={`leading-snug ${done ? "text-muted line-through" : ""}`}>
          {t.priority === 1 && !done && <span className="font-bold text-red-600 dark:text-red-400">דחוף · </span>}
          {t.title}
        </p>
        <p className="text-xs text-muted">
          {t.owner ?? <span className="text-amber-700 dark:text-amber-400">לא שובץ</span>}
          {t.due && <span className={late ? "font-semibold text-red-600 dark:text-red-400" : ""}> · {shortDate(t.due)}</span>}
          {t.waiting_on && ` · מחכה ל: ${t.waiting_on}`}
        </p>
        {t.details && <p className="mt-0.5 text-xs leading-relaxed">{t.details}</p>}
      </div>
    </li>
  );
}

function CardItem({ c }: { c: CareCard }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-sub/40">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-start">
        {c.status && <StatusPill status={c.status} />}
        <span className="font-semibold">{c.name}</span>
        {c.subtitle && <span className="min-w-0 truncate text-sm text-muted">{c.subtitle}</span>}
        <span className={`ms-auto shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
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
        </div>
      )}
    </div>
  );
}

function Log({ t }: { t: CareTrack }) {
  const [all, setAll] = useState(false);
  const shown = all ? t.updates : t.updates.slice(0, 5);
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">עדכונים</h4>
      <ul className="space-y-1 text-sm">
        {shown.map((u, i) => (
          <li key={i} className="leading-snug">
            <span className="text-xs text-muted">{shortDate(u.at)}</span> {u.who && <b>{u.who}:</b>} {u.text}
          </li>
        ))}
      </ul>
      {t.updates.length > 5 && (
        <button type="button" onClick={() => setAll(!all)} className="text-xs text-muted hover:text-foreground">
          {all ? "פחות" : `כל ${t.updates.length} העדכונים`}
        </button>
      )}
    </div>
  );
}
