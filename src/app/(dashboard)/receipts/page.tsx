import { redirect } from "next/navigation";
import { ReceiptsView } from "@/components/receipts/receipts-view";
import { getMe } from "@/lib/queries/me";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const FIRST_YEAR = 2026;

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const me = await getMe();
  const isOwner = !!me?.profile?.is_owner;
  if (!isOwner && !me?.profile?.can_view_payroll) redirect("/dashboard");

  // Salaries are paid the month after, so January still opens on the previous year.
  const now = new Date();
  const lastWorkMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastYear = Math.max(FIRST_YEAR, now.getFullYear());
  const years = Array.from({ length: lastYear - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
  const requested = Number((await searchParams).year);
  const year = years.includes(requested)
    ? requested
    : Math.max(FIRST_YEAR, lastWorkMonth.getFullYear());

  // Admin client: employment settings are readable by the owner only.
  const admin = createAdminClient();
  const [receiptsRes, employeesRes] = await Promise.all([
    admin
      .from("instructor_monthly_receipts")
      .select(
        "id, instructor_id, instructor_name, month, amount_paid, receipt_received, receipt_number, receipt_date, receipt_source, receipt_link, note"
      )
      .eq("year", year)
      .order("month"),
    admin
      .from("instructor_employment_settings")
      .select("instructor_id")
      .eq("employment_type", "employee"),
  ]);

  const loadError = receiptsRes.error ?? employeesRes.error;

  // Employees get a payslip, not a receipt.
  const employeeIds = new Set((employeesRes.data ?? []).map((e) => e.instructor_id));
  const rows = (receiptsRes.data ?? [])
    .filter((r) => !r.instructor_id || !employeeIds.has(r.instructor_id))
    .map((r) => ({
      ...r,
      amount_paid: Number(r.amount_paid),
      // The links open the owner's own mailboxes, so nobody else can use them.
      receipt_link: isOwner ? r.receipt_link : null,
    }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold md:text-3xl text-[#1C1917]">קבלות מדריכים</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          מדריכים עצמאיים שקיבלו תשלום, ומאילו חודשים עוד חסרה קבלה
        </p>
      </div>

      {loadError ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          שגיאה בטעינת הנתונים: {loadError.message}
        </p>
      ) : (
        <ReceiptsView key={year} rows={rows} year={year} years={years} />
      )}
    </div>
  );
}
