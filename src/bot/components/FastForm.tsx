"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// A form whose click shows at once: the card it sits in (the nearest
// [data-card]) disappears immediately, and the change is saved in the
// background through /api/bot/act. Before, every click waited for the whole
// day page to render again on the server (many seconds). If saving fails,
// the card comes back with a note.
// op: which action to run (see OPS in /api/bot/act).
// refresh: also reload the page data quietly afterwards (when the change adds
// something elsewhere on the page, e.g. a brief item raised to "important").
//
// The page reloads itself every two minutes. A reload that started before the
// click brings back the old data, and with it the card. So closed cards are
// remembered here (by their data-card key, for a few minutes, across reloads)
// and hidden again whenever they show up, until the server has caught up.

const HIDE_MS = 4 * 60_000;
const STORE = "bot-hidden-cards";
const hidden = new Map<string, number>(); // data-card key -> hide until (ms)
let observer: MutationObserver | null = null;

function save() {
  try {
    sessionStorage.setItem(STORE, JSON.stringify([...hidden]));
  } catch {}
}

function apply() {
  const now = Date.now();
  for (const [key, until] of hidden) {
    if (until < now) {
      hidden.delete(key);
      continue;
    }
    document.querySelectorAll<HTMLElement>(`[data-card="${CSS.escape(key)}"]`).forEach((el) => {
      if (el.style.display !== "none") el.style.display = "none";
    });
  }
  if (hidden.size === 0) {
    observer?.disconnect();
    observer = null;
  }
}

function watch() {
  if (observer || hidden.size === 0) return;
  observer = new MutationObserver(apply);
  observer.observe(document.body, { childList: true, subtree: true });
}

function init() {
  if (observer) return;
  try {
    for (const [k, v] of JSON.parse(sessionStorage.getItem(STORE) ?? "[]") as [string, number][]) hidden.set(k, v);
  } catch {}
  apply();
  watch();
}

export function FastForm({
  op,
  children,
  className,
  refresh = false,
}: {
  op: string;
  children: React.ReactNode;
  className?: string;
  refresh?: boolean;
}) {
  const router = useRouter();
  useEffect(init, []);
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        data.set("_op", op);
        const card = form.closest<HTMLElement>("[data-card]");
        const key = card?.dataset.card || null;
        if (card) card.style.display = "none";
        if (key) {
          // The same item under another key (e.g. "להחזיר" from the closed
          // list, "להחזיר עכשיו" from the postponed list) shows again.
          const id = String(data.get("id") ?? "");
          if (id) for (const k of hidden.keys()) if (k !== key && k.endsWith(`:${id}`)) hidden.delete(k);
          hidden.set(key, Date.now() + HIDE_MS);
          save();
          watch();
        }
        form.closest("details")?.removeAttribute("open");
        fetch("/api/bot/act", { method: "POST", body: data })
          .then((r) => {
            if (!r.ok) throw new Error(String(r.status));
            // No card to hide (a button used on another page): show the change by reloading the data.
            if (refresh || !card) router.refresh();
          })
          .catch(() => {
            if (key) {
              hidden.delete(key);
              save();
            }
            if (card) card.style.display = "";
            alert("השמירה לא הצליחה. נסה שוב.");
          });
      }}
    >
      {children}
    </form>
  );
}
