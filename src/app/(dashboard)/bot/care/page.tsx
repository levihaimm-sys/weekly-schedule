import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/bot/components/AppShell";
import { CareBody, loadCare } from "@/bot/components/CareBody";
import { getSpace } from "@/bot/lib/space";

// Mom's care, Haim's own copy: everything editable. The family sees the same
// page read only at /care-view/<token> (see CareBody).
export default async function CarePage() {
  const { supabase, allowed, space } = await getSpace();
  if (!allowed.includes("personal")) redirect("/bot");
  if (space !== "personal") redirect("/bot/care?space=personal");

  const view = await loadCare(supabase);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const token = view.file?.view_token;
  const viewUrl = token && host ? `${proto}://${host}/care-view/${token}` : null;

  return (
    <AppShell current="/bot/care">
      <CareBody view={view} viewUrl={viewUrl} />
    </AppShell>
  );
}
