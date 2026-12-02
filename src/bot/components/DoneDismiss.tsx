// The ✓ / ✕ pair on a row: a clear green check and a red cross, each its own
// form (one status per form, so nothing depends on which button was clicked).

const base = "grid size-8 place-items-center rounded-full border-2 text-base font-bold leading-none transition-colors";
const done = `${base} border-emerald-500 text-emerald-600 hover:bg-emerald-600 hover:text-white dark:text-emerald-400`;
const dismiss = `${base} border-rose-300 text-rose-500 hover:bg-rose-500 hover:border-rose-500 hover:text-white dark:border-rose-800 dark:text-rose-400`;

export function DoneDismiss({
  action,
  fields,
  doneTitle = "בוצע",
  dismissTitle = "לא רלוונטי",
  dismissStatus = "dismissed",
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  doneTitle?: string;
  dismissTitle?: string;
  dismissStatus?: string;
}) {
  const hidden = Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <form action={action}>
        {hidden}
        <input type="hidden" name="status" value="done" />
        <button className={done} title={doneTitle} aria-label={doneTitle}>
          ✓
        </button>
      </form>
      <form action={action}>
        {hidden}
        <input type="hidden" name="status" value={dismissStatus} />
        <button className={dismiss} title={dismissTitle} aria-label={dismissTitle}>
          ✕
        </button>
      </form>
    </div>
  );
}
