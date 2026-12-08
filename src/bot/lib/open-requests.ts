// What "חשוב" on the business day page really shows. The bot keeps an item
// open whenever it is unsure, so on top of it two fixed rules:
//  1. We answered and the ball is theirs -> not shown. In a private chat, a
//     message from us after the item means it was answered. It comes back only if they wrote again
//     and no newer item from that chat covers it.
//  2. Recruitment (ad leads and candidates) on the business number -> not
//     here; it has its own tab.

import type { createClient } from "@/bot/lib/db";
import { getAdLeadsQuick } from "@/bot/lib/leads";

type Db = Awaited<ReturnType<typeof createClient>>;

export type OpenItem = {
  chat_jid: string;
  message_at: string | null;
  status: string;
  promised_at?: string | null;
  chats: { is_group: boolean; contact_role?: string | null; priority?: string | null } | null;
};

export async function stillOpen<T extends OpenItem>(supabase: Db, rows: T[], account: "business" | "personal"): Promise<T[]> {
  // 3. An ignored chat (archived on the phone) keeps no messages, so we could
  //    never see that we answered: it is handled, not shown.
  let kept = rows.filter((r) => r.chats?.priority !== "ignore");
  if (account === "business") {
    const recruitment = (await getAdLeadsQuick().catch(() => null))?.jids ?? new Set<string>();
    kept = kept.filter((r) => r.chats?.contact_role !== "candidate" && !recruitment.has(r.chat_jid));
  }

  const dated = kept.filter((r) => !r.chats?.is_group && r.message_at);
  if (dated.length === 0) return kept;
  const since = dated.reduce((m, r) => (r.message_at! < m ? r.message_at! : m), dated[0].message_at!);
  const { data } = await supabase
    .from("messages")
    .select("chat_jid, sent_at, from_me, kind")
    .eq("account_id", account)
    .in("chat_jid", [...new Set(dated.map((r) => r.chat_jid))])
    .gte("sent_at", since)
    .not("kind", "in", "(other,deleted)")
    .order("sent_at", { ascending: true })
    .limit(5000);
  const lastOurs = new Map<string, string>();
  const lastIsOurs = new Map<string, boolean>();
  for (const m of data ?? []) {
    if (m.from_me) lastOurs.set(m.chat_jid, m.sent_at);
    lastIsOurs.set(m.chat_jid, m.from_me);
  }

  // Newest item per chat: an older one we already answered gives way to it.
  const newest = new Map<string, string>();
  for (const r of dated) if (!newest.has(r.chat_jid) || r.message_at! > newest.get(r.chat_jid)!) newest.set(r.chat_jid, r.message_at!);

  return kept.filter((r) => {
    if (r.chats?.is_group || !r.message_at) return true;
    const ours = lastOurs.get(r.chat_jid);
    // Any reply after their message counts, a "we'll take care of it" too: the
    // bot's "promised" stamp is the time it ran, not when we wrote.
    if (!ours || new Date(ours) <= new Date(r.message_at)) return true; // not answered since
    if (lastIsOurs.get(r.chat_jid)) return false; // answered, ball is theirs
    return newest.get(r.chat_jid) === r.message_at; // they wrote back: keep only the latest
  });
}
