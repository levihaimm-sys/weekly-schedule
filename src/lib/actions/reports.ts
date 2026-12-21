"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveLessonClient } from "@/lib/utils/client-name";
import { coordinatorName, frameName, isGroupedByCoordinator, settlementName } from "@/lib/utils/client-report";
import { smartSortLessons } from "@/lib/utils/date";

/**
 * The real client for a lesson is whichever recurring_schedule template it was
 * generated from (recurring_item_id -> client_name), or its own client_name for
 * one-off lessons that have no recurring_schedule row — not the city its location
 * happens to be in. Several clients now run lessons in the same city (e.g. אפטר
 * סקול and קיטו מרום both in תל אביב), so city can no longer stand in for client.
 */
export async function getDistinctClientNames(): Promise<string[]> {
  const supabase = createAdminClient();
  const [{ data: recurringRows }, { data: lessonRows }] = await Promise.all([
    supabase.from("recurring_schedule").select("client_name").not("client_name", "is", null),
    supabase.from("lessons").select("client_name").not("client_name", "is", null),
  ]);

  const names = new Set(
    [...(recurringRows ?? []), ...(lessonRows ?? [])]
      .map((r) => r.client_name?.trim())
      .filter((n): n is string => !!n)
  );
  return [...names].sort((a, b) => a.localeCompare(b, "he"));
}

export interface ClientReportLesson {
  id: string;
  lesson_date: string;
  start_time: string;
  status: string;
  instructorName: string;
  locationName: string;
  city: string;
  // Set only for clients whose report is grouped by coordinator (see client-report.ts)
  coordinator?: string;
  signerRole: "teacher" | "instructor" | null;
  signerName: string | null;
  signatureUrl: string | null;
}

export interface ClientReportData {
  lessons: ClientReportLesson[];
  total: number;
  completed: number;
  cancelled: number;
  teacherConfirmed: number;
  instructorConfirmed: number;
}

export async function getClientReportData(
  client: string,
  month: number,
  year: number,
  bySettlement = false
): Promise<{ data?: ClientReportData; error?: string }> {
  const supabase = createAdminClient();
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  const { data: recurringRows } = await supabase
    .from("recurring_schedule")
    .select("id, contact_name, group_name, address")
    .eq("client_name", client);

  const recurringIds = (recurringRows ?? []).map((r) => r.id);
  const recurringAddress = new Map((recurringRows ?? []).map((r) => [r.id, r.address as string | null]));
  const recurringContact = new Map((recurringRows ?? []).map((r) => [r.id, r.contact_name as string | null]));
  const recurringGroup = new Map((recurringRows ?? []).map((r) => [r.id, r.group_name as string | null]));
  const groupByCoordinator = isGroupedByCoordinator(client);

  const lessonSelect = `id, lesson_date, start_time, status, contact_name, client_name, recurring_item_id,
       instructor:instructors!lessons_instructor_id_fkey(id, full_name),
       location:locations!lessons_location_id_fkey(name, city)`;

  // A client's lessons are either generated from one of its recurring_schedule
  // rows, or one-off lessons that carry the client name directly (no recurring
  // link at all) — both need to be included.
  const [recurringLessonsRes, oneOffLessonsRes] = await Promise.all([
    recurringIds.length > 0
      ? supabase
          .from("lessons")
          .select(lessonSelect)
          .in("recurring_item_id", recurringIds)
          .gte("lesson_date", startDate)
          .lte("lesson_date", endDate)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("lessons")
      .select(lessonSelect)
      .eq("client_name", client)
      .gte("lesson_date", startDate)
      .lte("lesson_date", endDate),
  ]);

  if (recurringLessonsRes.error) return { error: "שגיאה בטעינת נתונים: " + recurringLessonsRes.error.message };
  if (oneOffLessonsRes.error) return { error: "שגיאה בטעינת נתונים: " + oneOffLessonsRes.error.message };

  const byId = new Map<string, any>();
  for (const l of [...(recurringLessonsRes.data ?? []), ...(oneOffLessonsRes.data ?? [])]) {
    byId.set((l as any).id, l);
  }
  // By date; within a date, the same instructor-blocks as the weekly tile board
  const byDate = new Map<string, any[]>();
  for (const l of byId.values()) {
    if (!byDate.has(l.lesson_date)) byDate.set(l.lesson_date, []);
    byDate.get(l.lesson_date)!.push(l);
  }
  const rawLessons = [...byDate.keys()].sort().flatMap((d) => smartSortLessons(byDate.get(d)!));

  if (rawLessons.length === 0) return { error: "לקוח לא נמצא" };

  // Fetch signatures separately — same pattern as instructor report
  const lessonIds = (rawLessons ?? []).map((l: any) => l.id);
  const sigMap = new Map<string, { signer_role: string; signer_name: string; signature_url: string | null }>();
  if (lessonIds.length > 0) {
    const { data: signatures } = await supabase
      .from("signatures")
      .select("lesson_id, signer_name, signer_role, signature_url")
      .in("lesson_id", lessonIds);
    for (const sig of signatures ?? []) {
      sigMap.set(sig.lesson_id, sig);
    }
  }

  const lessons: ClientReportLesson[] = (rawLessons ?? []).map((l: any) => {
    const sig = sigMap.get(l.id) ?? null;
    return {
      id: l.id,
      lesson_date: l.lesson_date,
      start_time: l.start_time,
      status: l.status,
      instructorName: l.instructor?.full_name ?? "—",
      locationName: frameName(recurringGroup.get(l.recurring_item_id), l.location?.name),
      city: (bySettlement
        ? settlementName(recurringAddress.get(l.recurring_item_id), l.location?.city)
        : l.location?.city) || "—",
      coordinator: groupByCoordinator
        ? coordinatorName(l.contact_name ?? recurringContact.get(l.recurring_item_id))
        : undefined,
      signerRole: (sig?.signer_role === "admin" ? "instructor" : sig?.signer_role as "teacher" | "instructor" | null) ?? null,
      signerName: sig?.signer_name ?? null,
      signatureUrl: sig?.signature_url ?? null,
    };
  });

  const completed = lessons.filter((l) => l.status === "completed").length;
  const cancelled = lessons.filter((l) => l.status === "cancelled").length;
  const teacherConfirmed = lessons.filter((l) => l.signerRole === "teacher").length;
  const instructorConfirmed = lessons.filter((l) => l.signerRole === "instructor").length;

  return {
    data: {
      lessons,
      total: lessons.length,
      completed,
      cancelled,
      teacherConfirmed,
      instructorConfirmed,
    },
  };
}

// ─── Monthly Client Summary ───────────────────────────────────────────────────

export interface CitySummary {
  city: string;
  total: number;
  completed: number;
  cancelled: number;
  teacherConfirmed: number;
  instructorConfirmed: number;
}

export interface ClientMonthlySummary {
  client: string;
  cities: CitySummary[];
  total: number;
  completed: number;
  cancelled: number;
  teacherConfirmed: number;
  instructorConfirmed: number;
}

export async function getMonthlyClientSummary(
  month: number,
  year: number
): Promise<{ data?: ClientMonthlySummary[]; error?: string }> {
  const supabase = createAdminClient();
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  const { data: recurringRows } = await supabase
    .from("recurring_schedule")
    .select("id, client_name")
    .not("client_name", "is", null);
  const clientByRecurringId = new Map(
    (recurringRows ?? []).map((r) => [r.id, r.client_name])
  );

  const { data: rawLessons, error } = await supabase
    .from("lessons")
    .select(
      `id, status, recurring_item_id, client_name,
       location:locations!lessons_location_id_fkey(city),
       signatures(signer_role)`
    )
    .gte("lesson_date", startDate)
    .lte("lesson_date", endDate);

  if (error) return { error: "שגיאה בטעינת נתונים: " + error.message };

  // Build client → city stats map
  const clientMap = new Map<string, Map<string, CitySummary>>();

  for (const lesson of rawLessons ?? []) {
    const city = (lesson.location as any)?.city ?? "";
    const client = resolveLessonClient(
      (lesson as any).client_name,
      (lesson as any).recurring_item_id,
      clientByRecurringId as Map<string, string>
    );
    if (!client) continue;

    if (!clientMap.has(client)) clientMap.set(client, new Map());
    const cityMap = clientMap.get(client)!;

    if (!cityMap.has(city)) {
      cityMap.set(city, {
        city,
        total: 0,
        completed: 0,
        cancelled: 0,
        teacherConfirmed: 0,
        instructorConfirmed: 0,
      });
    }

    const stats = cityMap.get(city)!;
    stats.total++;
    if (lesson.status === "completed") stats.completed++;
    if (lesson.status === "cancelled") stats.cancelled++;

    const sig = (lesson.signatures as any)?.[0];
    if (sig?.signer_role === "teacher") stats.teacherConfirmed++;
    if (sig?.signer_role === "instructor" || sig?.signer_role === "admin") stats.instructorConfirmed++;
  }

  const result: ClientMonthlySummary[] = [];
  for (const [client, cityMap] of clientMap.entries()) {
    const cities = [...cityMap.values()].sort((a, b) =>
      a.city.localeCompare(b.city, "he")
    );
    const total = cities.reduce((s, c) => s + c.total, 0);
    if (total === 0) continue;

    result.push({
      client,
      cities,
      total,
      completed: cities.reduce((s, c) => s + c.completed, 0),
      cancelled: cities.reduce((s, c) => s + c.cancelled, 0),
      teacherConfirmed: cities.reduce((s, c) => s + c.teacherConfirmed, 0),
      instructorConfirmed: cities.reduce((s, c) => s + c.instructorConfirmed, 0),
    });
  }

  result.sort((a, b) => a.client.localeCompare(b.client, "he"));
  return { data: result };
}

// ─── Instructor Monthly Summary ───────────────────────────────────────────────

export interface InstructorCitySummary {
  client: string;
  city: string;
  total: number;
  completed: number;
  cancelled: number;
  teacherConfirmed: number;
  instructorConfirmed: number;
}

export interface InstructorMonthlySummary {
  instructorName: string;
  cities: InstructorCitySummary[];
  total: number;
  completed: number;
  cancelled: number;
  teacherConfirmed: number;
  instructorConfirmed: number;
}

export async function getInstructorMonthlySummary(
  month: number,
  year: number
): Promise<{ data?: InstructorMonthlySummary[]; error?: string }> {
  const supabase = createAdminClient();
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  const { data: recurringRows } = await supabase
    .from("recurring_schedule")
    .select("id, client_name")
    .not("client_name", "is", null);
  const clientByRecurringId = new Map(
    (recurringRows ?? []).map((r) => [r.id, r.client_name])
  );

  const { data: rawLessons, error } = await supabase
    .from("lessons")
    .select(
      `id, status, recurring_item_id, client_name,
       instructor:instructors!lessons_instructor_id_fkey(full_name),
       location:locations!lessons_location_id_fkey(city),
       signatures(signer_role)`
    )
    .gte("lesson_date", startDate)
    .lte("lesson_date", endDate);

  if (error) return { error: "שגיאה בטעינת נתונים: " + error.message };

  // Build instructor → (client + city) stats map
  const instructorMap = new Map<string, Map<string, InstructorCitySummary>>();

  for (const lesson of rawLessons ?? []) {
    const instructorName = (lesson.instructor as any)?.full_name ?? "לא ידוע";
    const city = (lesson.location as any)?.city ?? "—";
    const client =
      resolveLessonClient(
        (lesson as any).client_name,
        (lesson as any).recurring_item_id,
        clientByRecurringId as Map<string, string>
      ) ?? "—";
    const key = `${client}|${city}`;

    if (!instructorMap.has(instructorName))
      instructorMap.set(instructorName, new Map());
    const cityMap = instructorMap.get(instructorName)!;

    if (!cityMap.has(key)) {
      cityMap.set(key, {
        client,
        city,
        total: 0,
        completed: 0,
        cancelled: 0,
        teacherConfirmed: 0,
        instructorConfirmed: 0,
      });
    }

    const stats = cityMap.get(key)!;
    stats.total++;
    if (lesson.status === "completed") stats.completed++;
    if (lesson.status === "cancelled") stats.cancelled++;

    const sig = (lesson.signatures as any)?.[0];
    if (sig?.signer_role === "teacher") stats.teacherConfirmed++;
    if (sig?.signer_role === "instructor" || sig?.signer_role === "admin") stats.instructorConfirmed++;
  }

  const result: InstructorMonthlySummary[] = [];
  for (const [instructorName, cityMap] of instructorMap.entries()) {
    const cities = [...cityMap.values()].sort(
      (a, b) =>
        a.client.localeCompare(b.client, "he") ||
        a.city.localeCompare(b.city, "he")
    );
    result.push({
      instructorName,
      cities,
      total: cities.reduce((s, c) => s + c.total, 0),
      completed: cities.reduce((s, c) => s + c.completed, 0),
      cancelled: cities.reduce((s, c) => s + c.cancelled, 0),
      teacherConfirmed: cities.reduce((s, c) => s + c.teacherConfirmed, 0),
      instructorConfirmed: cities.reduce((s, c) => s + c.instructorConfirmed, 0),
    });
  }

  result.sort((a, b) => a.instructorName.localeCompare(b.instructorName, "he"));
  return { data: result };
}
