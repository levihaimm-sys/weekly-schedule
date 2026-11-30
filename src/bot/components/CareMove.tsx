import { setCare } from "@/bot/actions/care";
import { btn } from "@/bot/components/Inbox";

// On items from the personal number: move into mom's care page ("שייך לאמא")
// or out of it ("לא קשור לאמא").
export function CareMoveButton({ table, id, care }: { table: "tasks" | "topics"; id: string; care: boolean | null | undefined }) {
  const toCare = care !== true;
  return (
    <form action={setCare}>
      <input type="hidden" name="table" value={table} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="care" value={String(toCare)} />
      <button className={btn.quiet} title={toCare ? "יעבור לעמוד של אמא" : "יחזור לפרטי"}>
        {toCare ? "שייך לאמא ←" : "לא קשור לאמא"}
      </button>
    </form>
  );
}
