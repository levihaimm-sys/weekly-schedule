"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

// day_key: "YYYY-MM-DD" for a workday, or "general" for the instructor's general note.
export async function saveCampConfirmation(input: {
  sessionId: string;
  instructorId: string;
  dayKey: string;
  status: "approved" | "rejected" | null;
  note: string | null;
}) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("camp_instructor_confirmations").upsert(
    {
      camp_session_id: input.sessionId,
      instructor_id: input.instructorId,
      day_key: input.dayKey,
      status: input.dayKey === "general" ? null : input.status,
      note: input.note?.trim() || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "camp_session_id,instructor_id,day_key" }
  );
  if (error) return { error: "שגיאה בשמירה: " + error.message };
  revalidatePath("/camps");
  return { success: true };
}
