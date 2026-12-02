"use client";

import { useEffect, useRef, useState } from "react";
import { btn } from "@/bot/components/Inbox";

// Multi-select: the row checkboxes belong to a form by its id (the form
// attribute), and the bar shows up once one is checked. The status goes in a
// hidden field set on click: a clicked submit button's own name/value does
// not reach a server action.

import { BULK_FORM } from "@/bot/lib/bulk";

const boxes = (form: string) => Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form=${form}]`));

export function BulkBar({
  action,
  form = BULK_FORM,
  doneLabel = "בוצע",
  extra,
}: {
  action: (formData: FormData) => Promise<void>;
  form?: string;
  doneLabel?: string;
  extra?: Record<string, string>;
}) {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const update = () => setCount(boxes(form).filter((b) => b.checked).length);
    update();
    document.addEventListener("change", update);
    return () => document.removeEventListener("change", update);
  }, [form]);
  const clear = () => {
    boxes(form).forEach((b) => (b.checked = false));
    setCount(0);
  };
  const submit = (status: string) => {
    if (!statusRef.current || !formRef.current) return;
    statusRef.current.value = status;
    formRef.current.requestSubmit();
  };
  return (
    <form
      id={form}
      ref={formRef}
      action={async (fd) => {
        setBusy(true);
        try {
          await action(fd);
          clear();
        } finally {
          setBusy(false);
        }
      }}
      className={`sticky top-2 z-20 flex-wrap items-center gap-2 rounded-2xl border-2 border-accent bg-card px-4 py-2.5 shadow-lg ${count ? "flex" : "hidden"}`}
    >
      <input ref={statusRef} type="hidden" name="status" value="" />
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <span className="font-semibold">{count} נבחרו</span>
      <button type="button" disabled={busy} onClick={() => submit("done")} className={doneButton}>
        ✓ {doneLabel}
      </button>
      <button type="button" disabled={busy} onClick={() => submit("dismissed")} className={dismissButton}>
        ✕ לא רלוונטי
      </button>
      <button type="button" onClick={clear} className={`${btn.quiet} ms-auto`}>
        ביטול בחירה
      </button>
    </form>
  );
}

const doneButton = "inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const dismissButton = "inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-card px-3 py-1.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40";

// The kids page keeps its old name for the bar.
export function KidsBulkBar({ action }: { action: (formData: FormData) => Promise<void> }) {
  return <BulkBar action={action} />;
}

// "Select the whole day" next to a day's title.
export function SelectDay({ day, form = BULK_FORM, label = "לבחור את כל היום" }: { day: string; form?: string; label?: string }) {
  return (
    <button
      type="button"
      className="text-xs font-normal text-accent hover:underline"
      onClick={() => {
        const inDay = boxes(form).filter((b) => b.dataset.day === day);
        const on = inDay.some((b) => !b.checked);
        inDay.forEach((b) => (b.checked = on));
        document.dispatchEvent(new Event("change"));
      }}
    >
      {label}
    </button>
  );
}
