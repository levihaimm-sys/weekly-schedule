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


// ---------------------------------------------------------------------------
// Mom's task table (care_tasks). Every edit by Haim marks the task
// user_edited, so the bot stops changing its fields and only adds updates.

export type CareTask = {
  id: string;
  title: string;
  details: string | null;
  topic: string;
  owner: string | null;
  due: string | null;
  priority: number;
  status: "open" | "doing" | "waiting" | "done";
  waiting_on: string | null;
  updates: { at: string; text: string; by: "bot" | "user" }[];
  source: "bot" | "user";
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CareTaskPatch = Partial<Pick<CareTask, "title" | "details" | "topic" | "owner" | "due" | "priority" | "status" | "waiting_on">>;

const CARE_TASK_COLS = "id, title, details, topic, owner, due, priority, status, waiting_on, updates, source, deleted_at, created_at, updated_at";
const STATUSES = ["open", "doing", "waiting", "done"];

function cleanPatch(patch: CareTaskPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const text = (v: unknown, max: number) => {
    const s = typeof v === "string" ? v.trim().slice(0, max) : "";
    return s || null;
  };
  if ("title" in patch) {
    const t = text(patch.title, 300);
    if (!t) throw new Error("למשימה צריך כותרת");
    out.title = t;
  }
  if ("details" in patch) out.details = text(patch.details, 5000);
  if ("topic" in patch) out.topic = text(patch.topic, 60) ?? "כללי";
  if ("owner" in patch) out.owner = text(patch.owner, 60);
  if ("waiting_on" in patch) out.waiting_on = text(patch.waiting_on, 120);
  if ("due" in patch) out.due = typeof patch.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(patch.due) ? patch.due : null;
  if ("priority" in patch) {
    const p = Math.round(Number(patch.priority));
    if (!(p >= 1 && p <= 4)) throw new Error("עדיפות לא תקינה");
    out.priority = p;
  }
  if ("status" in patch) {
    if (!STATUSES.includes(String(patch.status))) throw new Error("מצב לא תקין");
    out.status = patch.status;
    out.done_at = patch.status === "done" ? new Date().toISOString() : null;
  }
  return out;
}

export async function saveCareTask(id: string, patch: CareTaskPatch): Promise<CareTask> {
  await assertAccount("personal");
  const supabase = await createClient();
  const fields = { ...cleanPatch(patch), user_edited: true, updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from("care_tasks").update(fields).eq("id", id).eq("account_id", "personal").select(CARE_TASK_COLS).single();
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
  return data as CareTask;
}

export async function addCareTask(patch: CareTaskPatch): Promise<CareTask> {
  await assertAccount("personal");
  const supabase = await createClient();
  const fields = cleanPatch({ priority: 3, topic: "כללי", ...patch, title: patch.title ?? "" });
  const { data, error } = await supabase
    .from("care_tasks")
    .insert({ ...fields, account_id: "personal", source: "user", user_edited: true })
    .select(CARE_TASK_COLS)
    .single();
  if (error) throw new Error("ההוספה נכשלה");
  await logActivity(supabase, "personal", "care_task_add", data.id, {});
  revalidatePath("/bot/care");
  revalidatePath("/bot", "layout");
  return data as CareTask;
}

// Deleted tasks stay 30 days in "נמחקו" and can be restored; the bot does not add them again.
export async function deleteCareTask(id: string, restore = false) {
  await assertAccount("personal");
  const supabase = await createClient();
  const { error } = await supabase
    .from("care_tasks")
    .update({ deleted_at: restore ? null : new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("account_id", "personal");
  if (error) throw new Error("המחיקה נכשלה");
  await logActivity(supabase, "personal", restore ? "care_task_restore" : "care_task_delete", id, {});
  revalidatePath("/bot/care");
  revalidatePath("/bot", "layout");
}

export async function addCareNote(id: string, text: string): Promise<CareTask> {
  await assertAccount("personal");
  const note = text.trim().slice(0, 2000);
  if (!note) throw new Error("העדכון ריק");
  const supabase = await createClient();
  const { data: cur, error: readErr } = await supabase.from("care_tasks").select("updates").eq("id", id).eq("account_id", "personal").single();
  if (readErr) throw new Error("השמירה נכשלה");
  const updates = [{ at: new Date().toISOString(), text: note, by: "user" }, ...((cur.updates ?? []) as unknown[])].slice(0, 50);
  const { data, error } = await supabase
    .from("care_tasks")
    .update({ updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("account_id", "personal")
    .select(CARE_TASK_COLS)
    .single();
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
  return data as CareTask;
}

// Rename a topic (all its tasks move with it), or merge it into another.
export async function renameCareTopic(from: string, to: string) {
  await assertAccount("personal");
  const name = to.trim().slice(0, 60);
  if (!name || name === from) return;
  const supabase = await createClient();
  const { error } = await supabase
    .from("care_tasks")
    .update({ topic: name, user_edited: true, updated_at: new Date().toISOString() })
    .eq("account_id", "personal")
    .eq("topic", from);
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
}