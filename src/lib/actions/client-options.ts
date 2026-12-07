"use server";

import { createAdminClient } from "@/lib/supabase/admin";

// Names of the existing (active) clients, for the "לקוח" picker when adding a
// lesson. Every lesson must be billed under a client, so the name is picked
// from this list and never typed by hand.
export async function getActiveClientNames(): Promise<string[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("clients")
    .select("name")
    .eq("status", "existing_client")
    .eq("is_archived", false)
    .order("name");
  return (data ?? []).map((c) => c.name as string);
}

export async function isActiveClientName(name: string | null | undefined): Promise<boolean> {
  if (!name) return false;
  const names = await getActiveClientNames();
  return names.includes(name);
}
