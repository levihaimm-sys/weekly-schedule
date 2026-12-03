import { createAdminClient } from "@/lib/supabase/admin";
import { CampsManager } from "@/components/camps/camps-manager";
import type { CampRequestWithCandidates, CampSession } from "@/types/database";
import { CampSessionTabs } from "@/components/camps/camp-session-tabs";
import { cookies } from "next/headers";
import { CampStaffingTabs } from "@/components/camps/camp-staffing-tabs";
import { CAMPS_TAB_COOKIE, CAMP_TAB_KEYS } from "@/components/camps/camp-tabs-config";
import type {
  CampConfirmationDayItem,
  CampConfirmationRow,
  CampConfirmationRecord,
} from "@/components/camps/camp-confirmations-tab";

export default async function CampsPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string; tab?: string }>;
}) {
  const params = await searchParams;
  const supabase = createAdminClient();

  const { data: sessions } = await supabase
    .from("camp_sessions")
    .select("id, name, start_date, end_date, is_archived, created_at")
    .order("is_archived")
    .order("created_at", { ascending: false });

  const allSessions: CampSession[] = sessions ?? [];
  const activeSession = allSessions.find((s) => !s.is_archived);
  const selectedSessionId = params.session || activeSession?.id || allSessions[0]?.id;
  const currentSession = allSessions.find((s) => s.id === selectedSessionId);
  const isArchived = currentSession?.is_archived ?? false;
  // No tab in the URL (e.g. coming back from the sidebar): open the last tab used.
  const lastTab = (await cookies()).get(CAMPS_TAB_COOKIE)?.value;
  const savedTab = (CAMP_TAB_KEYS as readonly string[]).includes(lastTab ?? "") ? lastTab : undefined;
  const tab = params.tab || savedTab || "matching";

  const [
    { data: requests },
    { data: candidates },
    { data: instructors },
    { data: campNeeds },
    { data: campAvailability },
    { data: campAssignments },
  ] = await Promise.all([
    supabase
      .from("camp_requests")
      .select(
        "id, client_name, coordinator_name, area, camp_date, num_groups, start_time_note, activity_type, notes, moved_to_schedule, camp_session_id, created_at"
      )
      .eq("camp_session_id", selectedSessionId)
      .order("camp_date"),
    supabase
      .from("camp_request_candidates")
      .select("id, camp_request_id, instructor_id, is_confirmed, notes, created_at")
      .order("created_at"),
    supabase.from("instructors").select("id, full_name, phone, email, is_active, rotation_order").order("full_name"),
    supabase
      .from("camp_staffing_needs")
      .select("*")
      .eq("camp_session_id", selectedSessionId)
      .order("camp_date"),
    supabase
      .from("camp_staffing_availability")
      .select("*")
      .eq("camp_session_id", selectedSessionId)
      .order("instructor_name"),
    supabase
      .from("camp_staffing_assignments")
      .select("*")
      .order("created_at"),
  ]);

  // "אישור מדריכים": lessons on the weekly board during the camp dates, per instructor + day.
  let confirmationData: {
    dates: string[];
    rows: CampConfirmationRow[];
    confirmations: CampConfirmationRecord[];
  } | null = null;
  if (tab === "confirmations" && currentSession) {
    const [{ data: campLessons }, { data: confs }] = await Promise.all([
      supabase
        .from("lessons")
        .select(
          "lesson_date, instructor_id, substitute_instructor_id, status, client_name, recurring_schedule:recurring_item_id(client_name), location:location_id(city)"
        )
        .gte("lesson_date", currentSession.start_date)
        .lte("lesson_date", currentSession.end_date)
        .neq("status", "cancelled"),
      supabase
        .from("camp_instructor_confirmations")
        .select("instructor_id, day_key, status, note")
        .eq("camp_session_id", currentSession.id),
    ]);

    const nameById = new Map((instructors ?? []).map((i) => [i.id, i.full_name]));
    const byInstructor = new Map<string, Map<string, Map<string, CampConfirmationDayItem>>>();
    const dateSet = new Set<string>();
    for (const l of (campLessons ?? []) as unknown as {
      lesson_date: string;
      instructor_id: string | null;
      substitute_instructor_id: string | null;
      client_name: string | null;
      recurring_schedule: { client_name: string | null } | null;
      location: { city: string | null } | null;
    }[]) {
      const iid = l.substitute_instructor_id ?? l.instructor_id;
      if (!iid) continue;
      dateSet.add(l.lesson_date);
      const client = (l.client_name ?? l.recurring_schedule?.client_name ?? "").trim();
      const city = (l.location?.city ?? "").trim() === "פת" ? "פתח תקווה" : (l.location?.city ?? "").trim();
      const days = byInstructor.get(iid) ?? new Map();
      byInstructor.set(iid, days);
      const places = days.get(l.lesson_date) ?? new Map();
      days.set(l.lesson_date, places);
      const key = `${client}|${city}`;
      const item = places.get(key) ?? { client, city, count: 0 };
      item.count++;
      places.set(key, item);
    }

    const rows: CampConfirmationRow[] = [...byInstructor.entries()]
      .map(([instructorId, days]) => ({
        instructorId,
        name: nameById.get(instructorId) ?? "מדריך לא ידוע",
        days: Object.fromEntries([...days.entries()].map(([d, places]) => [d, [...places.values()]])),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "he"));

    confirmationData = {
      dates: [...dateSet].sort(),
      rows,
      confirmations: (confs ?? []) as CampConfirmationRecord[],
    };
  }

  const requestIds = new Set((requests ?? []).map((r) => r.id));
  const filteredCandidates = (candidates ?? []).filter((c) => requestIds.has(c.camp_request_id));

  const requestsWithCandidates: CampRequestWithCandidates[] = (requests ?? []).map((r) => ({
    ...r,
    candidates: filteredCandidates.filter((c) => c.camp_request_id === r.id),
  }));

  // Filter assignments to only those related to this session's needs
  const needIds = new Set((campNeeds ?? []).map((n) => n.id));
  const filteredAssignments = (campAssignments ?? []).filter((a) => needIds.has(a.need_id));

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold md:text-3xl text-[#1C1917]">קייטנות</h2>
      <CampSessionTabs sessions={allSessions} selectedSessionId={selectedSessionId} />
      {isArchived && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-700">
          צופה בנתוני ארכיון — {currentSession?.name}
        </div>
      )}
      <CampStaffingTabs
        activeTab={tab}
        sessionId={selectedSessionId}
        session={currentSession!}
        requests={requestsWithCandidates}
        instructors={instructors ?? []}
        needs={campNeeds ?? []}
        availability={campAvailability ?? []}
        assignments={filteredAssignments}
        isArchived={isArchived}
        confirmationData={confirmationData}
      />
    </div>
  );
}
