// Candidates from the Facebook/Instagram recruitment ad (launched 28.11.2026).
// The ad opens WhatsApp with Meta's ready-made greeting ("שלום! אפשר לקבל מידע
// נוסף על זה?"), in the language of the person's phone. A chat that started with
// that greeting, or a brand-new chat whose first message asks for details, is a
// lead; so is every candidate who wrote since the campaign started. The page only
// shows leads that are waiting for US: their last message came after ours (or we
// never answered). Once we answered, the ball is theirs and the lead is not shown.
//
// Nothing is counted from scratch here. The bot database keeps it on each chat,
// updated by a trigger as every message is saved (scripts/bot-sql/001_lead_tracking.sql):
// lead_ad (an ad lead), last_in_at (their last real message), last_out_at (ours).
// Messages are read only for the few leads that wait, to show what they wrote.

import { cache } from "react";
import type { createClient } from "@/bot/lib/db";

type Db = Awaited<ReturnType<typeof createClient>>;

export const CAMPAIGN_START = "2026-11-28T00:00:00+02:00";
const CAMPAIGN_START_UTC = "2026-11-27T22:00:00Z"; // the same moment, for PostgREST filters

// Messages that don't answer anyone (reactions, system notes, deletions).
const NOT_A_REPLY = "(other,deleted)";

type Msg = { chat_jid: string; id: string; sent_at: string; from_me: boolean; body: string | null; kind: string };

export type Lead = {
  jid: string;
  name: string | null;
  phone: string | null;
  firstAt: string; // when they first wrote
  waitingSince: string; // their first message we haven't answered
  pending: Msg[]; // their messages since our last reply
  answeredBefore: boolean; // we already talked, and now owe the next reply
};

type ChatRow = {
  jid: string;
  name: string | null;
  phone_jid: string | null;
  last_in_at: string | null;
  last_out_at: string | null;
  thread_closed_at: string | null;
  lead_handled_at: string | null;
};

function localPhone(jid: string | null): string | null {
  if (!jid || !jid.endsWith("@s.whatsapp.net")) return null;
  const n = jid.split("@")[0];
  return n.startsWith("972") && n.length === 12 ? `0${n.slice(3, 5)}-${n.slice(5, 8)}-${n.slice(8)}` : `+${n}`;
}

// The number to look the chat up by in WhatsApp (digits, 972...).
export function waPhone(jid: string, phoneJid: string | null): string | null {
  const j = jid.endsWith("@s.whatsapp.net") ? jid : phoneJid;
  return j?.endsWith("@s.whatsapp.net") ? j.split("@")[0].split(":")[0] : null;
}

const after = (a: string | null, b: string | null) => Boolean(a && b && new Date(a) >= new Date(b));

// Cached per request: the menu badge, "חשוב" and the leads page all ask for it.
export const getAdLeads = cache(loadAdLeads);

async function loadAdLeads(supabase: Db): Promise<{ waiting: (Lead & { waPhone: string | null })[]; handled: number; closedByThem: number; jids: Set<string> }> {
  const { data, error } = await supabase
    .from("chats")
    .select("jid, name, phone_jid, last_in_at, last_out_at, thread_closed_at, lead_handled_at")
    .eq("account_id", "business")
    .eq("is_group", false)
    // 👎 "not a candidate" in "ללמד את הבוט": never a lead again.
    .not("not_lead", "is", true)
    .or(`lead_ad.eq.true,and(contact_role.eq.candidate,last_message_at.gte.${CAMPAIGN_START_UTC})`);
  if (error) throw new Error(error.message);
  // Only chats with a real message since the campaign started.
  const since = new Date(CAMPAIGN_START).getTime();
  const recent = (t: string | null) => Boolean(t && new Date(t).getTime() >= since);
  const chats = ((data ?? []) as ChatRow[]).filter((c) => recent(c.last_in_at) || recent(c.last_out_at));
  const jids = new Set(chats.map((c) => c.jid));

  let handled = 0;
  let closedByThem = 0;
  const waitingChats: ChatRow[] = [];
  for (const c of chats) {
    // Our reply is the last word: the ball is theirs.
    if (!c.last_in_at || after(c.last_out_at, c.last_in_at)) handled += 1;
    // Marked "טופל" by the team after their last message (a call, an answer
    // from another phone): handled until they write again.
    else if (after(c.lead_handled_at, c.last_in_at)) handled += 1;
    // The bot read their last message in context and judged that it closes the
    // thread ("לא פנוי תודה"): nothing waits for us.
    else if (after(c.thread_closed_at, c.last_in_at)) closedByThem += 1;
    else waitingChats.push(c);
  }
  if (waitingChats.length === 0) return { waiting: [], handled, closedByThem, jids };

  // What the waiting ones wrote: only their chats, only since the campaign.
  const { data: msgs } = await supabase
    .from("messages")
    .select("chat_jid, id, sent_at, from_me, body, kind")
    .eq("account_id", "business")
    .in("chat_jid", waitingChats.map((c) => c.jid))
    .gte("sent_at", CAMPAIGN_START_UTC)
    .not("kind", "in", NOT_A_REPLY)
    .order("sent_at", { ascending: true })
    .limit(2000);
  const byChat = new Map<string, Msg[]>();
  for (const m of (msgs ?? []) as Msg[]) {
    const list = byChat.get(m.chat_jid);
    if (list) list.push(m);
    else byChat.set(m.chat_jid, [m]);
  }

  const waiting: (Lead & { waPhone: string | null })[] = [];
  for (const chat of waitingChats) {
    const list = byChat.get(chat.jid) ?? [];
    let lastMine = -1;
    list.forEach((m, i) => {
      if (m.from_me) lastMine = i;
    });
    const pending = list.slice(lastMine + 1);
    if (pending.length === 0) continue;
    const firstIn = list.find((m) => !m.from_me)!;
    waiting.push({
      jid: chat.jid,
      name: chat.name && !chat.name.startsWith("+") && chat.name.trim() !== "." ? chat.name : null,
      phone: localPhone(chat.jid) ?? localPhone(chat.phone_jid),
      firstAt: firstIn.sent_at,
      waitingSince: pending[0].sent_at,
      pending,
      answeredBefore: lastMine >= 0,
      waPhone: waPhone(chat.jid, chat.phone_jid),
    });
  }
  waiting.sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));
  return { waiting, handled, closedByThem, jids };
}
