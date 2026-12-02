"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/bot/lib/activity";
import { assertAccount, createClient } from "@/bot/lib/db";

// The kids' page (personal number only).

// ✓ done / ✕ not relevant on a calendar item, or back to open.
export async function setKidsItemStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !["open", "done", "dismissed"].includes(status)) return;
  await closeKidsItems([id], status, "kids_item");
}

// Several items at once (the checkboxes on the kids page).
export async function setKidsItemsStatus(formData: FormData) {
  const ids = formData.getAll("id").map(String).filter(Boolean).slice(0, 200);
  const status = String(formData.get("status") ?? "");
  if (!ids.length || !["done", "dismissed"].includes(status)) return;
  await closeKidsItems(ids, status, "kids_items");
}

// One thing is closed everywhere: the end-of-day reminders that came from the
// same WhatsApp message close with the calendar item.
async function closeKidsItems(ids: string[], status: string, action: string) {
  await assertAccount("personal");
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { data: rows, error } = await supabase
    .from("kids_items")
    .update({ status, close_reason: status === "open" ? null : "user", updated_at: now })
    .in("id", ids)
    .eq("account_id", "personal")
    .select("source_message_id");
  if (error) throw new Error("השמירה נכשלה");
  const sources = [...new Set((rows ?? []).map((r) => r.source_message_id).filter(Boolean))] as string[];
  if (status !== "open" && sources.length) {
    await supabase
      .from("tasks")
      .update({ status, close_reason: "נסגר בדף הילדים", closed_at: now, updated_at: now })
      .eq("account_id", "personal")
      .eq("status", "open")
      .in("source_message_id", sources);
  }
  await logActivity(supabase, "personal", action, ids[0], { status, count: ids.length });
  revalidatePath("/bot");
  revalidatePath("/bot/kids");
}

// Which child a chat belongs to ("כולם" = all the kids), or none (back to the
// general day page). A new kids chat is read from the last week on.
export async function setChatKid(formData: FormData) {
  const jid = String(formData.get("jid") ?? "");
  const kid = String(formData.get("kid") ?? "").trim().slice(0, 40) || null;
  if (!jid) return;
  await assertAccount("personal");
  const supabase = await createClient();
  const fields = kid ? { kid, care: null } : { kid: null, last_kids_at: null };
  const { error } = await supabase.from("chats").update(fields).eq("account_id", "personal").eq("jid", jid);
  if (error) throw new Error("השמירה נכשלה");
  await supabase.from("kids_items").update({ kid }).eq("account_id", "personal").eq("chat_jid", jid).eq("status", "open").not("kid", "is", null);
  await logActivity(supabase, "personal", "kids_chat", jid, { kid });
  revalidatePath("/bot");
  revalidatePath("/bot/kids");
}
