"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Owner-only: record how many instructors were recruited from a campaign (null = clear). */
export async function setCampaignHires(campaignId: string, hires: number | null) {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_owner")
    .eq("id", session?.user?.id ?? "")
    .single();
  if (!profile?.is_owner) return { error: "אין הרשאה" };

  if (hires != null && (!Number.isInteger(hires) || hires < 0)) return { error: "מספר לא תקין" };

  const admin = createAdminClient();
  const { error } =
    hires == null
      ? await admin.from("ad_campaign_hires").delete().eq("campaign_id", campaignId)
      : await admin
          .from("ad_campaign_hires")
          .upsert({ campaign_id: campaignId, hires, updated_at: new Date().toISOString() });

  if (error) return { error: "שגיאה בשמירה: " + error.message };

  revalidatePath("/ad-campaigns");
  return { success: true };
}
