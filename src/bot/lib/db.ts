import { createClient as createSupabase } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getMe } from "@/lib/queries/me";

// The WhatsApp bot keeps its own database (private messages stay out of the
// nonprofit's database). Users log in to weekly-schedule only, so the bot
// database cannot see them: this server code checks who is logged in and which
// bot accounts they may see (profiles.wa_accounts), then uses the service role.
// Every query must therefore filter by an allowed account itself.

export type BotAccount = "personal" | "business";
const isAccount = (v: unknown): v is BotAccount => v === "personal" || v === "business";

// The logged-in weekly-schedule admin and the bot accounts they may see.
// Same cached lookup as the admin layout, so a page costs one profile query.
export const getBotUser = cache(async () => {
  const me = await getMe();
  if (!me || me.profile?.role !== "admin") return null;
  const allowed = ((me.profile?.wa_accounts ?? []) as string[]).filter(isAccount);
  return { id: me.userId, allowed };
});

// Service-role client with no login check. Only for server code whose caller
// already checked access (e.g. the shared leads snapshot in leads.ts).
export function botClient() {
  const url = process.env.BOT_SUPABASE_URL;
  const key = process.env.BOT_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("BOT_SUPABASE_URL / BOT_SUPABASE_SERVICE_ROLE_KEY are not set");
  return createSupabase(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Bot database client. Only for a logged-in admin with at least one bot account.
export const createClient = cache(async () => {
  const me = await getBotUser();
  if (!me) redirect("/login");
  if (me.allowed.length === 0) redirect("/dashboard");
  return botClient();
});

export type Db = Awaited<ReturnType<typeof createClient>>;

// Bot database client for the family's read-only view of mom's care page
// (/care-view/<token>), with no login: only when the token is the current
// one in care_file. The view page only reads, and only the personal account.
export async function careViewClient(token: string): Promise<Db | null> {
  if (!/^[A-Za-z0-9_-]{24,}$/.test(token)) return null;
  const db = botClient();
  const { data } = await db.from("care_file").select("account_id").eq("account_id", "personal").eq("view_token", token).maybeSingle();
  return data ? db : null;
}

// The accounts the logged-in user may touch: add .in("account_id", ...) to
// every update by id.
export async function myAccounts(): Promise<BotAccount[]> {
  return (await getBotUser())?.allowed ?? [];
}

// Throws unless the logged-in user may see this account.
export async function assertAccount(account: unknown): Promise<BotAccount> {
  const me = await getBotUser();
  if (!me || !isAccount(account) || !me.allowed.includes(account)) throw new Error("not allowed");
  return account;
}
