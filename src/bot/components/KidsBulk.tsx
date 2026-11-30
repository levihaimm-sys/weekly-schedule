"use client";

import { useEffect, useState } from "react";
import { btn } from "@/bot/components/Inbox";

// The kids page's multi-select: the row checkboxes belong to the form
// "kids-bulk" (form attribute), and this bar shows up once one is checked.

export const BULK_FORM = "kids-bulk";
const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form=${BULK_FORM}]`));

export function KidsBulkBar({ action }: { action: (formData: FormData) => Promise<void> }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const update = () => setCount(boxes().filter((b) => b.checked).length);
    document.addEventListener("change", update);
    return () => document.removeEventListener("change", update);
  }, []);
  const clear = () => {
    boxes().forEach((b) => (b.checked = false));
    setCount(0);
  };
  return (
    <form
      id={BULK_FORM}
      action={async (fd) => {
        await action(fd);
        setCount(0);
      }}
      className={`sticky top-2 z-20 flex-wrap items-center gap-2 rounded-2xl border border-line bg-card px-4 py-2.5 shadow-md ${count ? "flex" : "hidden"}`}
    >
      <span className="font-semibold">{count} נבחרו</span>
      <button name="status" value="done" className={btn.primary}>
        ✓ בוצע
      </button>
      <button name="status" value="dismissed" className={btn.plain}>
        ✕ לא רלוונטי
      </button>
      <button type="button" onClick={clear} className={`${btn.quiet} ms-auto`}>
        ביטול בחירה
      </button>
    </form>
  );
}

// "Select the whole day" next to a day's title.
export function SelectDay({ day }: { day: string }) {
  return (
    <button
      type="button"
      className="text-xs font-normal text-muted hover:text-foreground"
      onClick={() => {
        const inDay = boxes().filter((b) => b.dataset.day === day);
        const on = inDay.some((b) => !b.checked);
        inDay.forEach((b) => (b.checked = on));
        document.dispatchEvent(new Event("change"));
      }}
    >
      לבחור את כל היום
    </button>
  );
}
