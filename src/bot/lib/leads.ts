// Candidates from the Facebook/Instagram recruitment ad (launched 28.11.2026).
// The ad opens WhatsApp with Meta's ready-made greeting ("שלום! אפשר לקבל מידע
// נוסף על זה?"), in the language of the person's phone. A chat that started with
// that greeting, or a brand-new chat whose first message asks for details, is a
// lead. The page only shows leads that are waiting for US: their last message
// came after ours (or we never answered). Once we answered, the ball is theirs
// and the lead is not shown.

import { unstable_cache } from "next/cache";
import { cache } from "react";
import { botClient, type createClient } from "@/bot/lib/db";

type Db = Awaited<ReturnType<typeof createClient>>;

export const CAMPAIGN_START = "2026-11-28T00:00:00+02:00";

// Meta's click-to-WhatsApp greeting in every language seen so far.
const AD_GREETING = [
  /מידע נוסף על זה/,
  /more info on this/i,
  /узнать об этом/i,
  /mais informa[cç][õo]es sobre isso/i,
  /más información sobre esto/i,
  /plus d.informations/i,
];

// A free-text "send me details" counts only as the first message of a new chat.
const ASKS_DETAILS = [/פרטים/, /מידע/, /\binfo/i, /details/i, /подробн/i];

// Messages that don't answer anyone (reactions, system notes, deletions).
const NOT_A_REPLY = new Set(["other", "deleted"]);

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

async function allSince(supabase: Db, since: string): Promise<Msg[]> {
  const out: Msg[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("messages")
      .select("chat_jid, id, sent_at, from_me, body, kind")
      .eq("account_id", "business")
      .gte("sent_at", since)
      .not("chat_jid", "like", "%@g.us")
      .order("sent_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Msg[]));
    if (!data || data.length < 1000) return out;
  }
}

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

// Cached per request: the menu badge and the page both ask for it.
// Fresh: for the leads page itself.
export const getAdLeads = cache(loadAdLeads);

// The same answer kept for a minute across page loads, for the menu badge and
// for keeping recruitment out of "חשוב". Building it reads every business
// message since the campaign started (thousands, in pages of 1000), which made
// every bot page take seconds. Business data only: callers already checked
// that the user may see the business account.
const leadsSnapshot = unstable_cache(
  async () => {
    const r = await loadAdLeads(botClient());
    return { ...r, jids: [...r.jids] };
  },
  ["bot-ad-leads-v1"],
  { revalidate: 60 },
);

export const getAdLeadsQuick = cache(async () => {
  const r = await leadsSnapshot();
  return { ...r, jids: new Set(r.jids) };
});

async function loadAdLeads(supabase: Db): Promise<{ waiting: (Lead & { waPhone: string | null })[]; handled: number; closedByThem: number; jids: Set<string> }> {
  const msgs = await allSince(supabase, CAMPAIGN_START);
  const byChat = new Map<string, Msg[]>();
  for (const m of msgs) {
    const list = byChat.get(m.chat_jid);
    if (list) list.push(m);
    else byChat.set(m.chat_jid, [m]);
  }

  // Which chats are leads.
  const sure = new Set<string>();
  const maybe = new Set<string>(); // free-text ask: valid only if the chat is new
  for (const [jid, list] of byChat) {
    if (list.some((m) => !m.from_me && m.body && AD_GREETING.some((r) => r.test(m.body!)))) sure.add(jid);
    else if (!list[0].from_me && list[0].body && ASKS_DETAILS.some((r) => r.test(list[0].body!))) maybe.add(jid);
  }
  if (maybe.size > 0) {
    const { data: older } = await supabase
      .from("messages")
      .select("chat_jid")
      .eq("account_id", "business")
      .lt("sent_at", CAMPAIGN_START)
      .in("chat_jid", [...maybe]);
    const old = new Set((older ?? []).map((r) => r.chat_jid as string));
    for (const jid of maybe) if (!old.has(jid)) sure.add(jid);
  }
  // Every candidate who wrote since the campaign started belongs here too
  // (recruitment lives in this tab, not in "חשוב").
  const { data: candidates } = await supabase
    .from("chats")
    .select("jid")
    .eq("account_id", "business")
    .eq("contact_role", "candidate")
    .eq("is_group", false)
    .gte("last_message_at", CAMPAIGN_START);
  for (const c of candidates ?? []) if (byChat.has(c.jid as string)) sure.add(c.jid as string);
  if (sure.size === 0) return { waiting: [], handled: 0, closedByThem: 0, jids: sure };

  const { data: chats } = await supabase
    .from("chats")
    .select("jid, name, phone_jid, thread_closed_at, lead_handled_at, not_lead")
    .eq("account_id", "business")
    .in("jid", [...sure]);
  type ChatRow = { jid: string; name: string | null; phone_jid: string | null; thread_closed_at: string | null; lead_handled_at: string | null; not_lead: boolean | null };
  const chatOf = new Map((chats ?? []).map((c) => [c.jid as string, c as ChatRow]));
  // 👎 "not a candidate" in "ללמד את הבוט": never a lead again.
  for (const c of chatOf.values()) if (c.not_lead) sure.delete(c.jid);

  const waiting: (Lead & { waPhone: string | null })[] = [];
  let handled = 0;
  let closedByThem = 0;
  for (const jid of sure) {
    const list = byChat.get(jid)!.filter((m) => !NOT_A_REPLY.has(m.kind));
    if (list.length === 0) continue;
    let lastMine = -1;
    list.forEach((m, i) => {
      if (m.from_me) lastMine = i;
    });
    const pending = list.slice(lastMine + 1);
    if (pending.length === 0) {
      handled += 1;
      continue;
    }
    const chat = chatOf.get(jid);
    // Marked "טופל" by the team after their last message (a call, an answer
    // from another phone): handled until they write again.
    if (chat?.lead_handled_at && new Date(chat.lead_handled_at) >= new Date(pending.at(-1)!.sent_at)) {
      handled += 1;
      continue;
    }
    // The bot read their last message in context and judged that it closes the
    // thread ("לא פנוי תודה", "לצערי לא מתאים לי"): nothing waits for us.
    // Answering our question ("אני מחיפה") is not closing: we owe the next step.
    if (chat?.thread_closed_at && new Date(chat.thread_closed_at) >= new Date(pending.at(-1)!.sent_at)) {
      closedByThem += 1;
      continue;
    }
    const firstIn = list.find((m) => !m.from_me)!;
    waiting.push({
      jid,
      name: chat?.name && !chat.name.startsWith("+") && chat.name.trim() !== "." ? chat.name : null,
      phone: localPhone(jid) ?? localPhone(chat?.phone_jid ?? null),
      firstAt: firstIn.sent_at,
      waitingSince: pending[0].sent_at,
      pending,
      answeredBefore: lastMine >= 0,
      waPhone: waPhone(jid, chat?.phone_jid ?? null),
    });
  }
  waiting.sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));
  return { waiting, handled, closedByThem, jids: sure };
}
