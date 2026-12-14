import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { HiresInput } from "./hires-input";
import { getMetaConfig, listCampaignSummaries, STATUS_LABELS, type CampaignSummary } from "@/lib/meta/ads";
import { fmtDate, fmtIls, fmtInt, fmtNow, MetaSetupNotice } from "./shared";

export const dynamic = "force-dynamic";

// Owner-only: recruitment campaigns from the Meta ad account (read-only).
export default async function AdCampaignsPage() {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_owner")
    .eq("id", session?.user?.id ?? "")
    .single();
  if (!profile?.is_owner) redirect("/dashboard");

  const cfg = getMetaConfig();

  let campaigns: CampaignSummary[] = [];
  let error: string | null = null;
  if (cfg) {
    try {
      campaigns = await listCampaignSummaries(cfg);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  // Hires per campaign, entered by hand. Missing table / error -> no figures, page still works.
  const hiresById = new Map<string, number>();
  if (cfg && !error) {
    const { data } = await createAdminClient().from("ad_campaign_hires").select("campaign_id, hires");
    for (const r of data ?? []) hiresById.set(r.campaign_id, r.hires);
  }

  const withSpend = campaigns.filter((c) => c.spend > 0 || c.status === "ACTIVE");
  const totalSpend = withSpend.reduce((s, c) => s + c.spend, 0);
  const totalLeads = withSpend.reduce((s, c) => s + c.leads, 0);
  const activeCount = campaigns.filter((c) => c.status === "ACTIVE").length;

  // Averages only over campaigns whose hire count was recorded (0 counts as recorded).
  const recorded = withSpend.filter((c) => hiresById.has(c.id));
  const recHires = recorded.reduce((s, c) => s + (hiresById.get(c.id) ?? 0), 0);
  const recLeads = recorded.reduce((s, c) => s + c.leads, 0);
  const recDays = recorded.reduce((s, c) => s + c.activeDays, 0);
  const fmtAvg = (n: number) => n.toLocaleString("he-IL", { maximumFractionDigits: 1 });
  const hiresNote = recorded.length
    ? `${fmtInt(recHires)} מגויסים ב-${fmtInt(recorded.length)} קמפיינים`
    : "אין עדיין מגויסים רשומים";

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold md:text-3xl text-[#1C1917]">קמפייני גיוס</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          נתונים חיים מחשבון המודעות במטא (נכון ל-{fmtNow()}). ליד = שיחת וואטסאפ שהמודעה פתחה. מטא
          עצמה מעדכנת נתונים באיחור של עד כמה שעות.
        </p>
      </div>

      {!cfg && <MetaSetupNotice />}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          לא הצלחתי לקרוא ממטא: {error}
        </div>
      )}

      {cfg && !error && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="קמפיינים פעילים" value={fmtInt(activeCount)} />
            <Stat label="הוצאה כוללת" value={fmtIls(totalSpend)} />
            <Stat label="לידים (שיחות)" value={fmtInt(totalLeads)} />
            <Stat label="עלות ממוצעת לליד" value={totalLeads ? fmtIls(totalSpend / totalLeads) : "—"} />
            <Stat label="ממוצע ימי פרסום לגיוס" value={recHires ? fmtAvg(recDays / recHires) : "—"} note={hiresNote} />
            <Stat label="ממוצע לידים לגיוס" value={recHires ? fmtAvg(recLeads / recHires) : "—"} note={hiresNote} />
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-background">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr className="text-start">
                  <th className="px-3 py-2 text-start font-medium">קמפיין</th>
                  <th className="px-3 py-2 text-start font-medium">סטטוס</th>
                  <th className="px-3 py-2 text-start font-medium">תקציב יומי</th>
                  <th className="px-3 py-2 text-start font-medium">הוצאה</th>
                  <th className="px-3 py-2 text-start font-medium">לידים</th>
                  <th className="px-3 py-2 text-start font-medium">עלות לליד</th>
                  <th className="px-3 py-2 text-start font-medium">מגויסים</th>
                  <th className="px-3 py-2 text-start font-medium">ימי ריצה</th>
                  <th className="px-3 py-2 text-start font-medium">תקופה</th>
                </tr>
              </thead>
              <tbody>
                {withSpend.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">
                      אין עדיין קמפיינים עם נתונים.
                    </td>
                  </tr>
                )}
                {withSpend.map((c) => {
                  const st = STATUS_LABELS[c.status] ?? { label: c.status, className: "bg-stone-100 text-stone-600" };
                  return (
                    <tr key={c.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <Link href={`/ad-campaigns/${c.id}`} className="font-medium text-[#1C1917] hover:underline">
                          {c.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${st.className}`}>{st.label}</span>
                      </td>
                      <td className="px-3 py-2">{c.dailyBudget ? fmtIls(c.dailyBudget) : "—"}</td>
                      <td className="px-3 py-2">{fmtIls(c.spend)}</td>
                      <td className="px-3 py-2">{fmtInt(c.leads)}</td>
                      <td className="px-3 py-2 font-semibold">{c.costPerLead != null ? fmtIls(c.costPerLead) : "—"}</td>
                      <td className="px-3 py-2">
                        <HiresInput campaignId={c.id} initial={hiresById.get(c.id) ?? null} />
                      </td>
                      <td className="px-3 py-2">{fmtInt(c.activeDays)}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {c.firstDay ? `${fmtDate(c.firstDay)} – ${fmtDate(c.lastDay!)}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-bold text-[#1C1917]">{value}</div>
      {note && <div className="mt-0.5 text-[11px] text-muted-foreground">{note}</div>}
    </div>
  );
}
