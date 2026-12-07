"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/bot/lib/activity";
import { assertAccount, createClient } from "@/bot/lib/db";

// "טופל" and "ללמד את הבוט" on items that are not rows of their own: the care
// dashboard (a JSON the bot rewrites every round) and the recruitment leads
// (computed from the messages). Stored in bot_feedback; the worker reads them.

const CARE_KINDS = ["attention", "appointment", "decision", "general"];
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);
// Titles compared loosely (spaces, quotes and punctuation ignored), as in the worker.
const norm = (s: string | null | undefined) => (s ?? "").replace(/[\s"'״׳.,:;!?()-]+/g, "").toLowerCase();

type Dash = {
  attention?: { title: string }[];
  decisions?: { question: string }[];
  week?: { date: string | null; time: string | null; what: string; issue: string | null }[];
};

// "טופל" on mom's page: a "what needs to happen" item, an open decision, or
// the problem on an appointment. It leaves the page now, and the bot is told
// not to bring it back unless new messages show it is open again.
export async function careHandled(formData: FormData) {
  const kind = text(formData.get("kind"), 20);
  const item = text(formData.get("item"), 500);
  if (!item || !["attention", "appointment", "decision"].includes(kind)) return;
  await assertAccount("personal");
  const supabase = await createClient();
  await supabase.from("bot_feedback").insert({ account_id: "personal", area: "care", kind, item, verdict: "handled" });

  const { data: file } = await supabase.from("care_file").select("data").eq("account_id", "personal").maybeSingle();
  const data = (file?.data ?? {}) as { dashboard?: Dash };
  const dash = data.dashboard;
  if (dash) {
    if (kind === "attention") dash.attention = (dash.attention ?? []).filter((a) => norm(a.title) !== norm(item));
    if (kind === "decision") dash.decisions = (dash.decisions ?? []).filter((d) => norm(d.question) !== norm(item));
    if (kind === "appointment") dash.week = (dash.week ?? []).map((w) => (norm(w.issue) === norm(item) ? { ...w, issue: null } : w));
    await supabase.from("care_file").update({ data }).eq("account_id", "personal");
  }
  await logActivity(supabase, "personal", "care_handled", null, { kind, item });
  revalidatePath("/bot/care");
}

// "ללמד את הבוט" on mom's page: 👍 / 👎 on an item with a note, or a free note
// for the whole page ("נובי לא נוהגת", "תורים בקופה ביבנה לא צריך להציג").
export async function careTeach(formData: FormData) {
  const kind = text(formData.get("kind"), 20);
  const item = text(formData.get("item"), 500) || "(כל הדף)";
  const verdict = text(formData.get("verdict"), 10) || "note";
  const note = text(formData.get("note"), 1500) || null;
  if (!CARE_KINDS.includes(kind) || !["good", "bad", "note"].includes(verdict)) return;
  if (verdict === "note" && !note) return;
  await assertAccount("personal");
  const supabase = await createClient();
  await supabase.from("bot_feedback").insert({ account_id: "personal", area: "care", kind, item, verdict, note });
  await logActivity(supabase, "personal", "care_teach", null, { kind, item, verdict, note });
  revalidatePath("/bot/care");
  revalidatePath("/bot/preferences");
}

// "טופל" on a lead: handled outside the bot (a call, an answer from another
// phone). Hidden until the candidate writes again.
export async function leadHandled(formData: FormData) {
  const jid = text(formData.get("jid"), 200);
  const name = text(formData.get("name"), 200) || jid;
  if (!jid) return;
  await assertAccount("business");
  const supabase = await createClient();
  const { error } = await supabase.from("chats").update({ lead_handled_at: new Date().toISOString() }).eq("account_id", "business").eq("jid", jid);
  if (error) throw new Error("השמירה נכשלה");
  await supabase.from("bot_feedback").insert({ account_id: "business", area: "lead", kind: "lead", item: name, ref: jid, verdict: "handled" });
  await logActivity(supabase, "business", "lead_handled", jid, {});
  revalidatePath("/bot", "layout");
}

// "ללמד את הבוט" on a lead: 👍 a real candidate / 👎 not a candidate (then it
// never shows here again), with a note the bot reads.
export async function leadTeach(formData: FormData) {
  const jid = text(formData.get("jid"), 200);
  const name = text(formData.get("name"), 200) || jid;
  const verdict = text(formData.get("verdict"), 10);
  const note = text(formData.get("note"), 1500) || null;
  if (!jid || (verdict !== "good" && verdict !== "bad")) return;
  await assertAccount("business");
  const supabase = await createClient();
  await supabase.from("bot_feedback").insert({ account_id: "business", area: "lead", kind: "lead", item: name, ref: jid, verdict, note });
  if (verdict === "bad") await supabase.from("chats").update({ not_lead: true }).eq("account_id", "business").eq("jid", jid);
  await logActivity(supabase, "business", "lead_teach", jid, { verdict, note });
  revalidatePath("/bot", "layout");
}

export async function deleteBotFeedback(formData: FormData) {
  const id = Number(formData.get("id"));
  const account = text(formData.get("account"), 20);
  if (!id || !account) return;
  await assertAccount(account);
  const supabase = await createClient();
  await supabase.from("bot_feedback").delete().eq("id", id).eq("account_id", account);
  revalidatePath("/bot/preferences");
  revalidatePath("/bot/care");
  revalidatePath("/bot/leads");
}
