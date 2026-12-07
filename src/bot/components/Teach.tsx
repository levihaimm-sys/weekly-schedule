import { btn } from "@/bot/components/Inbox";

// "טופל" and "ללמד את הבוט" for items that are not task rows (mom's page,
// recruitment leads). Plain forms with hidden fields, so they work as server
// actions without client code.

type Action = (formData: FormData) => Promise<void>;

export function HandledButton({ action, fields, label = "✓ טופל" }: { action: Action; fields: Record<string, string>; label?: string }) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button className={btn.plain}>{label}</button>
    </form>
  );
}

// 👍 / 👎 with a note. Radios, not two submit buttons: the clicked button's
// value does not reach a server action.
export function TeachForm({
  action,
  fields,
  good,
  bad,
  placeholder,
}: {
  action: Action;
  fields: Record<string, string>;
  good: string;
  bad: string;
  placeholder: string;
}) {
  return (
    <details className="text-sm">
      <summary className={`${btn.quiet} list-none cursor-pointer [&::-webkit-details-marker]:hidden`}>ללמד את הבוט</summary>
      <form action={action} className="mt-2 space-y-2 w-[min(28rem,80vw)]">
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <textarea name="note" rows={2} placeholder={placeholder} className="w-full rounded-xl border border-line bg-card px-3 py-2" />
        <div className="flex flex-wrap items-center gap-2">
          {[
            { v: "good", label: `👍 ${good}` },
            { v: "bad", label: `👎 ${bad}` },
          ].map((o) => (
            <label key={o.v} className={`${btn.plain} cursor-pointer has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent`}>
              <input type="radio" name="verdict" value={o.v} required className="sr-only" />
              {o.label}
            </label>
          ))}
          <button className={btn.primary}>לשמור</button>
        </div>
      </form>
    </details>
  );
}
