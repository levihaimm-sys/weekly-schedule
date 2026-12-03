"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Users, ClipboardList, UserCheck, LayoutGrid, ListChecks } from "lucide-react";
import {
  CampConfirmationsTab,
  type CampConfirmationRow,
  type CampConfirmationRecord,
} from "@/components/camps/camp-confirmations-tab";
import { CampsManager } from "@/components/camps/camps-manager";
import { CAMPS_TAB_COOKIE } from "@/components/camps/camp-tabs-config";
import { CampMatchingTab } from "@/components/camps/camp-matching-tab";
import { CampMatchingBoard } from "@/components/camps/camp-matching-board";
import { CampAvailabilityTab } from "@/components/camps/camp-availability-tab";
import type {
  CampRequestWithCandidates,
  Instructor,
  CampStaffingNeed,
  CampStaffingAvailability,
  CampStaffingAssignment,
  CampSession,
} from "@/types/database";

interface Props {
  activeTab: string;
  sessionId: string;
  session: CampSession;
  requests: CampRequestWithCandidates[];
  instructors: Pick<Instructor, "id" | "full_name" | "phone" | "email" | "is_active" | "rotation_order">[];
  needs: CampStaffingNeed[];
  availability: CampStaffingAvailability[];
  assignments: CampStaffingAssignment[];
  isArchived: boolean;
  confirmationData: {
    dates: string[];
    rows: CampConfirmationRow[];
    confirmations: CampConfirmationRecord[];
  } | null;
}

const TABS = [
  { key: "board", label: "לוח שיבוץ", icon: LayoutGrid },
  { key: "matching", label: "שיבוצים", icon: UserCheck },
  { key: "availability", label: "מדריכים וזמינות", icon: Users },
  { key: "requests", label: "בקשות קייטנה", icon: ClipboardList },
  { key: "confirmations", label: "אישור מדריכים", icon: ListChecks },
] as const;

export function CampStaffingTabs({
  activeTab,
  sessionId,
  session,
  requests,
  instructors,
  needs,
  availability,
  assignments,
  isArchived,
  confirmationData,
}: Props) {
  const searchParams = useSearchParams();
  const currentSession = searchParams.get("session") || "";

  // Remember the last tab, so returning to /camps opens it again.
  useEffect(() => {
    document.cookie = `${CAMPS_TAB_COOKIE}=${activeTab}; path=/; max-age=31536000; samesite=lax`;
  }, [activeTab]);

  function tabHref(tab: string) {
    const params = new URLSearchParams();
    if (currentSession) params.set("session", currentSession);
    params.set("tab", tab);
    return `/camps?${params.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-border">
        {TABS.map(({ key, label, icon: Icon }) => (
          <Link
            key={key}
            href={tabHref(key)}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              activeTab === key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
            }`}
          >
            <Icon size={16} />
            {label}
            {key === "matching" && needs.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {needs.length}
              </span>
            )}
            {key === "availability" && availability.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {availability.length}
              </span>
            )}
            {key === "requests" && requests.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {requests.length}
              </span>
            )}
          </Link>
        ))}
      </div>

      {activeTab === "board" && (
        <CampMatchingBoard
          requests={requests}
          instructors={instructors}
          availability={availability}
          isArchived={isArchived}
        />
      )}

      {activeTab === "matching" && (
        <CampMatchingTab
          session={session}
          needs={needs}
          availability={availability}
          assignments={assignments}
          isArchived={isArchived}
        />
      )}

      {activeTab === "availability" && (
        <CampAvailabilityTab
          session={session}
          availability={availability}
          assignments={assignments}
          requests={requests}
          instructors={instructors}
          isArchived={isArchived}
        />
      )}

      {activeTab === "requests" && (
        <CampsManager
          requests={requests}
          instructors={instructors}
          sessionId={sessionId}
          isArchived={isArchived}
        />
      )}

      {activeTab === "confirmations" && confirmationData && (
        <CampConfirmationsTab
          sessionId={sessionId}
          dates={confirmationData.dates}
          rows={confirmationData.rows}
          confirmations={confirmationData.confirmations}
          isArchived={isArchived}
        />
      )}
    </div>
  );
}
