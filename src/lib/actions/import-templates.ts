"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Full CSV templates for the lesson importers, built from the fixed schedule (recurring_schedule):
// one row per fixed lesson of the chosen client + city, with everything we already know about it.

const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

export interface TemplateClientOption {
  key: string; // `${client}|${city}`
  client: string;
  city: string;
  count: number;
}

interface RecurringRow {
  day_of_week: number | null;
  start_time: string | null;
  client_name: string | null;
  address: string | null;
  manager_name: string | null;
  manager_phone: string | null;
  contact_name: string | null;
  framework: string | null;
  framework_name: string | null;
  field: string | null;
  lesson_duration: number | null;
  lessons_count: number | null;
  notes: string | null;
  locations: { name: string; city: string | null; street: string | null } | null;
  instructors: { full_name: string } | null;
}

async function loadRecurringRows(): Promise<RecurringRow[] | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "לא מחובר" };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "admin") return { error: "אין הרשאה" };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("recurring_schedule")
    .select(
      "day_of_week, start_time, client_name, address, manager_name, manager_phone, contact_name, framework, framework_name, field, lesson_duration, lessons_count, notes, locations(name, city, street), instructors(full_name)"
    );
  if (error) return { error: error.message };
  return (data ?? []) as unknown as RecurringRow[];
}

const clientOf = (r: RecurringRow) => r.client_name?.trim() || r.locations?.city || "ללא לקוח";
const cityOf = (r: RecurringRow) => r.locations?.city ?? "";

export async function getTemplateClients(): Promise<TemplateClientOption[]> {
  const rows = await loadRecurringRows();
  if ("error" in rows) return [];
  const map = new Map<string, TemplateClientOption>();
  for (const r of rows) {
    const client = clientOf(r);
    const city = cityOf(r);
    const key = `${client}|${city}`;
    const cur = map.get(key);
    if (cur) cur.count++;
    else map.set(key, { key, client, city, count: 1 });
  }
  return [...map.values()].sort(
    (a, b) => a.client.localeCompare(b.client, "he") || a.city.localeCompare(b.city, "he")
  );
}

// Rows in LESSON_CSV_HEADERS order
export async function getClientTemplateRows(client: string, city: string): Promise<string[][] | { error: string }> {
  const rows = await loadRecurringRows();
  if ("error" in rows) return rows;

  return rows
    .filter((r) => clientOf(r) === client && cityOf(r) === city)
    .sort(
      (a, b) =>
        (a.day_of_week ?? 9) - (b.day_of_week ?? 9) ||
        (a.start_time ?? "").localeCompare(b.start_time ?? "") ||
        (a.locations?.name ?? "").localeCompare(b.locations?.name ?? "", "he")
    )
    .map((r) => {
      const loc = r.locations;
      const address = r.address?.trim() || (loc?.street ? (loc.city ? `${loc.street}, ${loc.city}` : loc.street) : "");
      const manager = [r.manager_name?.trim(), r.manager_phone?.trim()]
        .filter((v, i, arr) => v && !(i === 1 && arr[0]?.includes(v)))
        .join(" ");
      return [
        client,
        city,
        address,
        loc?.name ?? "",
        manager,
        r.contact_name ?? "",
        String(r.lessons_count ?? 1),
        r.framework ?? "",
        r.framework_name ?? "",
        r.field ?? "",
        r.day_of_week != null ? DAY_NAMES[r.day_of_week] ?? "" : "",
        r.start_time ? r.start_time.slice(0, 5) : "",
        String(r.lesson_duration ?? 40),
        "",
        r.notes ?? "",
        r.instructors?.full_name ?? "",
      ];
    });
}
