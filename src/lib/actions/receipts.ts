"use server";

import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/queries/me";
import { createClient } from "@/lib/supabase/server";

// Un-marking keeps the receipt number, date and source, so a mistaken click loses nothing.
export async function setReceiptReceived(id: string, received: boolean) {
  const me = await getMe();
  if (!me?.profile?.is_owner && !me?.profile?.can_view_payroll) {
    return { error: "אין הרשאה לצפות בעמוד זה" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("instructor_monthly_receipts")
    .update({
      receipt_received: received,
      updated_at: new Date().toISOString(),
      updated_by: me.userId,
    })
    .eq("id", id)
    .select("id");

  if (error) return { error: "שגיאה בשמירה: " + error.message };
  if (!data?.length) return { error: "השורה לא נמצאה. רענן את הדף ונסה שוב" };

  revalidatePath("/receipts");
  return { success: true };
}
