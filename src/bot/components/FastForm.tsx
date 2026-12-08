"use client";

import { useRouter } from "next/navigation";

// A form whose click shows at once: the card it sits in (the nearest
// [data-card]) disappears immediately, and the change is saved in the
// background through /api/bot/act. Before, every click waited for the whole
// day page to render again on the server (many seconds). If saving fails,
// the card comes back with a note.
// op: which action to run (see OPS in /api/bot/act).
// refresh: also reload the page data quietly afterwards (when the change adds
// something elsewhere on the page, e.g. a brief item raised to "important").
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
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        data.set("_op", op);
        const card = form.closest<HTMLElement>("[data-card]");
        if (card) card.style.display = "none";
        form.closest("details")?.removeAttribute("open");
        fetch("/api/bot/act", { method: "POST", body: data })
          .then((r) => {
            if (!r.ok) throw new Error(String(r.status));
            // No card to hide (a button used on another page): show the change by reloading the data.
            if (refresh || !card) router.refresh();
          })
          .catch(() => {
            if (card) card.style.display = "";
            alert("השמירה לא הצליחה. נסה שוב.");
          });
      }}
    >
      {children}
    </form>
  );
}
