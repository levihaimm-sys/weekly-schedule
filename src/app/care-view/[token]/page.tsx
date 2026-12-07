import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CareBody, loadCare } from "@/bot/components/CareBody";
import { careViewClient } from "@/bot/lib/db";

// The family's view of mom's care page: the same page Haim sees at /bot/care,
// read only, with no login. Only the current secret link opens it; Haim can
// replace or turn it off from his page.

export const preferredRegion = "dub1"; // next to the bot's database, like /bot
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "אמא",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function CareViewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await careViewClient(token);
  if (!db) notFound();
  const view = await loadCare(db, { readOnly: true });
  return (
    <div data-space="personal" className="wa min-h-dvh bg-background">
      <CareBody view={view} readOnly />
    </div>
  );
}
