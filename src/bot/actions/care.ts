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
// The family's view-only link to this page: a new link (the old one stops
// working) or none.
export async function setCareViewLink(formData: FormData) {
  const on = String(formData.get("on") ?? "") === "true";
  await assertAccount("personal");
  const supabase = await createClient();
  const token = on ? Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url") : null;
  const { error } = await supabase.from("care_file").update({ view_token: token }).eq("account_id", "personal");
  if (error) throw new Error("השמירה נכשלה");
  await logActivity(supabase, "personal", "care_view_link", "personal", { on });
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
  track_id: string | null;
  updates: { at: string; text: string; by: "bot" | "user" }[];
  source: "bot" | "user";
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CareTaskPatch = Partial<Pick<CareTask, "title" | "details" | "topic" | "owner" | "due" | "priority" | "status" | "waiting_on" | "track_id">>;

const CARE_TASK_COLS = "id, track_id, title, details, topic, owner, due, priority, status, waiting_on, updates, source, deleted_at, created_at, updated_at";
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
  if ("track_id" in patch) out.track_id = typeof patch.track_id === "string" && /^[0-9a-f-]{36}$/.test(patch.track_id) ? patch.track_id : null;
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

// ---------------------------------------------------------------------------
// Mom's care in layers: tracks (big goals) and cards (doctors, contacts, the
// drug, funding options, appointments). An edit by Haim marks it user_edited,
// so the bot only adds updates and sources to it from then on.

export type CareUpdate = { at: string; who?: string | null; text: string; by: "bot" | "user" };
export type CareTrack = {
  id: string;
  title: string;
  goal: string | null;
  stage: string | null;
  status_line: string | null;
  next_step: string | null;
  next_owner: string | null;
  depends_on: string | null;
  updates: CareUpdate[];
  sort: number;
  updated_at: string;
  state?: "active" | "on_hold" | "closed";
  state_reason?: string | null;
};
export type CareField = { label: string; value: string };
export type CareSource = { at: string; who: string; chat?: string; text: string };
export type CareCard = {
  id: string;
  track_id: string | null;
  kind: string;
  name: string;
  subtitle: string | null;
  status: string | null;
  fields: CareField[];
  notes: string | null;
  sources: CareSource[];
  sort: number;
  updated_at: string;
};
export type CareTrackPatch = Partial<Pick<CareTrack, "title" | "goal" | "stage" | "status_line" | "next_step" | "next_owner" | "depends_on">>;
export type CareCardPatch = Partial<Pick<CareCard, "name" | "subtitle" | "status" | "fields" | "notes" | "track_id" | "kind">>;

const CARE_TRACK_COLS = "id, title, goal, stage, status_line, next_step, next_owner, depends_on, updates, sort, updated_at";
const CARE_CARD_COLS = "id, track_id, kind, name, subtitle, status, fields, notes, sources, sort, updated_at";

const str = (v: unknown, max: number) => {
  const s = typeof v === "string" ? v.trim().slice(0, max) : "";
  return s || null;
};

export async function saveCareTrack(id: string, patch: CareTrackPatch): Promise<CareTrack> {
  await assertAccount("personal");
  const out: Record<string, unknown> = {};
  for (const k of ["goal", "stage", "status_line", "next_step", "next_owner", "depends_on"] as const) if (k in patch) out[k] = str(patch[k], 2000);
  if ("title" in patch) {
    const t = str(patch.title, 200);
    if (!t) throw new Error("למסלול צריך שם");
    out.title = t;
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("care_tracks")
    .update({ ...out, user_edited: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("account_id", "personal")
    .select(CARE_TRACK_COLS)
    .single();
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
  return data as CareTrack;
}

export async function addCareTrack(title: string): Promise<CareTrack> {
  await assertAccount("personal");
  const t = str(title, 200);
  if (!t) throw new Error("למסלול צריך שם");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("care_tracks")
    .insert({ account_id: "personal", title: t, sort: 90, user_edited: true })
    .select(CARE_TRACK_COLS)
    .single();
  if (error) throw new Error("ההוספה נכשלה");
  revalidatePath("/bot/care");
  return data as CareTrack;
}

export async function deleteCareTrack(id: string) {
  await assertAccount("personal");
  const supabase = await createClient();
  const { error } = await supabase.from("care_tracks").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("account_id", "personal");
  if (error) throw new Error("המחיקה נכשלה");
  revalidatePath("/bot/care");
}

export async function addCareTrackUpdate(id: string, text: string): Promise<CareTrack> {
  await assertAccount("personal");
  const note = str(text, 2000);
  if (!note) throw new Error("העדכון ריק");
  const supabase = await createClient();
  const { data: cur, error: readErr } = await supabase.from("care_tracks").select("updates").eq("id", id).eq("account_id", "personal").single();
  if (readErr) throw new Error("השמירה נכשלה");
  const updates = [{ at: new Date().toISOString(), who: "חיים", text: note, by: "user" }, ...((cur.updates ?? []) as unknown[])].slice(0, 80);
  const { data, error } = await supabase
    .from("care_tracks")
    .update({ updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("account_id", "personal")
    .select(CARE_TRACK_COLS)
    .single();
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
  return data as CareTrack;
}

function cleanCard(patch: CareCardPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ("name" in patch) {
    const n = str(patch.name, 200);
    if (!n) throw new Error("לכרטיס צריך שם");
    out.name = n;
  }
  if ("subtitle" in patch) out.subtitle = str(patch.subtitle, 300);
  if ("status" in patch) out.status = str(patch.status, 80);
  if ("notes" in patch) out.notes = str(patch.notes, 5000);
  if ("kind" in patch) out.kind = str(patch.kind, 30) ?? "other";
  if ("track_id" in patch) out.track_id = typeof patch.track_id === "string" && /^[0-9a-f-]{36}$/.test(patch.track_id) ? patch.track_id : null;
  if ("fields" in patch) {
    out.fields = (Array.isArray(patch.fields) ? patch.fields : [])
      .map((f) => ({ label: str(f?.label, 80) ?? "", value: str(f?.value, 2000) ?? "" }))
      .filter((f) => f.label || f.value)
      .slice(0, 40);
  }
  return out;
}

export async function saveCareCard(id: string, patch: CareCardPatch): Promise<CareCard> {
  await assertAccount("personal");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("care_entities")
    .update({ ...cleanCard(patch), user_edited: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("account_id", "personal")
    .select(CARE_CARD_COLS)
    .single();
  if (error) throw new Error("השמירה נכשלה");
  revalidatePath("/bot/care");
  return data as CareCard;
}

export async function addCareCard(patch: CareCardPatch): Promise<CareCard> {
  await assertAccount("personal");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("care_entities")
    .insert({ kind: "other", ...cleanCard({ ...patch, name: patch.name ?? "" }), account_id: "personal", user_edited: true })
    .select(CARE_CARD_COLS)
    .single();
  if (error) throw new Error("ההוספה נכשלה");
  revalidatePath("/bot/care");
  return data as CareCard;
}

export async function deleteCareCard(id: string) {
  await assertAccount("personal");
  const supabase = await createClient();
  const { error } = await supabase.from("care_entities").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("account_id", "personal");
  if (error) throw new Error("המחיקה נכשלה");
  revalidatePath("/bot/care");
}