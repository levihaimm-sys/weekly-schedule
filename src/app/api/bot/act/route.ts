import { NextResponse } from "next/server";
import { markBriefItemSeen, markBriefSeen, promoteBriefItem } from "@/bot/actions/brief";
import { setRequestStatus } from "@/bot/actions/requests";
import { setTaskStatus, snoozeItem } from "@/bot/actions/tasks";

// Quick actions from the bot day page (FastForm). The same server actions as
// before, but called directly: the response returns as soon as the change is
// saved, without re-rendering the whole page. Each action checks the logged-in
// user and their accounts itself.
const OPS: Record<string, (fd: FormData) => Promise<void>> = {
  requestStatus: setRequestStatus,
  taskStatus: setTaskStatus,
  snooze: snoozeItem,
  briefSeen: markBriefSeen,
  briefItemSeen: markBriefItemSeen,
  promote: promoteBriefItem,
};

export const preferredRegion = "dub1";

export async function POST(req: Request) {
  const fd = await req.formData();
  const run = OPS[String(fd.get("_op") ?? "")];
  if (!run) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    await run(fd);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
