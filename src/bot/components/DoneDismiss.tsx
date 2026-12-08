import { FastForm } from "@/bot/components/FastForm";

// The ✓ / ✕ pair on a row: a clear green check and a red cross, each its own
// form (one status per form, so nothing depends on which button was clicked).
// op: save through the quick route (the row disappears at once, see FastForm)
// instead of the server action that re-renders the whole page.

const base = "grid size-8 place-items-center rounded-full border-2 text-base font-bold leading-none transition-colors";
const done = `${base} border-emerald-500 text-emerald-600 hover:bg-emerald-600 hover:text-white dark:text-emerald-400`;
const dismiss = `${base} border-rose-300 text-rose-500 hover:bg-rose-500 hover:border-rose-500 hover:text-white dark:border-rose-800 dark:text-rose-400`;

export function DoneDismiss({
  action,
  op,
  fields,
  doneTitle = "בוצע",
  dismissTitle = "לא רלוונטי",
  dismissStatus = "dismissed",
}: {
  action: (formData: FormData) => Promise<void>;
  op?: string;
  fields: Record<string, string>;
  doneTitle?: string;
  dismissTitle?: string;
  dismissStatus?: string;
}) {
  const hidden = Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const Form = ({ children }: { children: React.ReactNode }) => (op ? <FastForm op={op}>{children}</FastForm> : <form action={action}>{children}</form>);
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Form>
        {hidden}
        <input type="hidden" name="status" value="done" />
        <button className={done} title={doneTitle} aria-label={doneTitle}>
          ✓
        </button>
      </Form>
      <Form>
        {hidden}
        <input type="hidden" name="status" value={dismissStatus} />
        <button className={dismiss} title={dismissTitle} aria-label={dismissTitle}>
          ✕
        </button>
      </Form>
    </div>
  );
}
