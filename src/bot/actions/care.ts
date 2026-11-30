"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/bot/lib/activity";
import { assertAccount, createClient } from "@/bot/lib/db";

// Mom's care page (personal number only).

// "שייך לאמא" / "לא קשור לאמא" on a task or topic card.
export async function setCare(formData: FormData) {
  const table = String(formData.get("table") ?? "");
  const id = String(formData.get("id") ?? "");
  const care = String(formData.get("care") ?? "") === "true";
  if (!id || (table !== "tasks" && table !== "topics")) return;
  await assertAccount("personal");
  const supabase = await createClient();
  // Mom's care is family, never the nonprofit.
  const fields = care
    ? { care, care_source: "user", work: false, work_source: "user", updated_at: new Date().toISOString() }
    : { care, care_source: "user", updated_at: new Date().toISOString() };
  const { data: row, error } = await supabase.from(table).update(fields).eq("id", id).eq("account_id", "personal").select("account_id").maybeSingle();
  if (error) throw new Error("השמירה נכשלה");
  if (row) await logActivity(supabase, row.account_id, "care_mark", id, { table, care });
  revalidatePath("/bot");
  revalidatePath("/bot/topics");
  revalidatePath("/bot/care");
}

// Add a chat to mom's care chats, or take it out. What the bot already found
// in it moves with it (unless the user moved that item himself).
export async function setChatCare(formData: FormData) {
  const jid = String(formData.get("jid") ?? "");
  const care = String(formData.get("care") ?? "") === "true";
  if (!jid) return;
  await assertAccount("personal");
  const supabase = await createClient();
  const { error } = await supabase.from("chats").update({ care: care ? true : null }).eq("account_id", "personal").eq("jid", jid);
  if (error) throw new Error("השמירה נכשלה");
  const move = { care, ...(care ? { work: false } : {}), care_source: "bot" };
  await supabase.from("tasks").update(move).eq("account_id", "personal").eq("chat_jid", jid).eq("status", "open").or("care_source.is.null,care_source.eq.bot");
  await supabase.from("topics").update(move).eq("account_id", "personal").eq("status", "active").contains("chat_jids", [jid]).or("care_source.is.null,care_source.eq.bot");
  await logActivity(supabase, "personal", "care_chat", jid, { care });
  revalidatePath("/bot");
  revalidatePath("/bot/topics");
  revalidatePath("/bot/care");
}
