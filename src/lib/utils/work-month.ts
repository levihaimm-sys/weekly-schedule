import { cookies } from "next/headers";

/** Cookie that remembers the month the admin is working on (reports, payroll, P&L...) */
export const WORK_MONTH_COOKIE = "work_month";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Month to show: the one in the URL if given, otherwise the last month
 * the admin chose (saved in a cookie), otherwise undefined (= current month).
 */
export async function resolveWorkMonth(
  monthParam: string | undefined
): Promise<string | undefined> {
  if (monthParam && MONTH_RE.test(monthParam)) return monthParam;
  const saved = (await cookies()).get(WORK_MONTH_COOKIE)?.value;
  return saved && MONTH_RE.test(saved) ? saved : undefined;
}
