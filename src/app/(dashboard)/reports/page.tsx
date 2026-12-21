import { getAllInstructors } from "@/lib/queries/schedule";
import { getDistinctClientNames } from "@/lib/actions/reports";
import { FileText, Building2, BarChart3, Users, FileSpreadsheet, UserX, MapPin } from "lucide-react";
import { InstructorAbsenceForm } from "@/components/reports/instructor-absence-form";
import { AfterSchoolMonthlyForm } from "@/components/reports/afterschool-monthly-form";
import { ReportForm } from "@/components/reports/report-form";
import { ClientReportForm } from "@/components/reports/client-report-form";
import { MonthlySummaryForm } from "@/components/reports/monthly-summary-form";
import { InstructorSummaryForm } from "@/components/reports/instructor-summary-form";

export default async function ReportsPage() {
  const [instructors, clients] = await Promise.all([
    getAllInstructors(),
    getDistinctClientNames(),
  ]);

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold md:text-3xl text-[#1C1917]">דוחות חודשיים</h2>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <Building2 className="text-violet-500" size={24} />
          <h3 className="text-lg font-semibold">דוח לקוח</h3>
        </div>
        <ClientReportForm clients={clients} />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <MapPin className="text-teal-600" size={24} />
          <h3 className="text-lg font-semibold">דוח אופק לפי יישובים</h3>
        </div>
        <ClientReportForm clients={["אופק"]} bySettlement />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <FileText className="text-orange-500" size={24} />
          <h3 className="text-lg font-semibold">דוח מדריך</h3>
        </div>
        <ReportForm instructors={instructors} />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <BarChart3 className="text-emerald-500" size={24} />
          <h3 className="text-lg font-semibold">סיכום חודשי לפי לקוח</h3>
        </div>
        <MonthlySummaryForm clients={clients} />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <Users className="text-blue-500" size={24} />
          <h3 className="text-lg font-semibold">סיכום חודשי לפי מדריך</h3>
        </div>
        <InstructorSummaryForm instructors={instructors} />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <UserX className="text-red-500" size={24} />
          <h3 className="text-lg font-semibold">חיסורים ושינויים בלוח הקבוע לפי מדריך</h3>
        </div>
        <InstructorAbsenceForm instructors={instructors} />
      </div>

      <div className="rounded-xl border border-border bg-background p-6">
        <div className="mb-4 flex items-center gap-3">
          <FileSpreadsheet className="text-green-600" size={24} />
          <h3 className="text-lg font-semibold">דוח אפטר סקול חודשי</h3>
        </div>
        <AfterSchoolMonthlyForm />
      </div>
    </div>
  );
}
