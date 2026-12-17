import { createClient } from "@/lib/supabase/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { MonthlyReportDocument } from "@/lib/pdf/report-template";
import { NextRequest, NextResponse } from "next/server";
import React from "react";
import { attachBoardNames } from "@/lib/queries/lesson-names";
import { INSTRUCTOR_REPORT_FILTER } from "@/lib/utils/constants";

export async function POST(request: NextRequest) {
  try {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { instructorId, month, year, preview } = body;

  if (!instructorId || !month || !year) {
    return NextResponse.json(
      { error: "Missing instructorId, month, or year" },
      { status: 400 }
    );
  }

  // Fetch instructor
  const { data: instructor } = await supabase
    .from("instructors")
    .select("id, full_name")
    .eq("id", instructorId)
    .single();

  if (!instructor) {
    return NextResponse.json(
      { error: "Instructor not found" },
      { status: 404 }
    );
  }

  // Calculate date range for the month
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, "0")}-${lastDay}`;

  // Fetch lessons for this instructor and month
  const { data: lessons } = await supabase
    .from("lessons")
    .select(
      `
      id,
      lesson_date,
      start_time,
      status,
      recurring_item_id,
      framework,
      framework_name,
      location:locations!lessons_location_id_fkey(name, city)
    `
    )
    .eq("instructor_id", instructorId)
    .gte("lesson_date", startDate)
    .lte("lesson_date", endDate)
    // Lessons cancelled by the office aren't the instructor's to report; ones they reported as
    // not held stay.
    .or(INSTRUCTOR_REPORT_FILTER)
    .order("lesson_date")
    .order("start_time");

  await attachBoardNames(supabase, lessons ?? []);

  if (!lessons || lessons.length === 0) {
    return NextResponse.json(
      { error: "אין שיעורים לתקופה זו" },
      { status: 404 }
    );
  }

  // Fetch signatures for these lessons
  const lessonIds = lessons.map((l) => l.id);
  const { data: signatures } = await supabase
    .from("signatures")
    .select("lesson_id, signer_name, signer_role, signature_url")
    .in("lesson_id", lessonIds);

  const sigMap = new Map(
    (signatures ?? []).map((s) => [s.lesson_id, s])
  );

  // Build report data
  const reportLessons = lessons.map((lesson: any) => {
    const sig = sigMap.get(lesson.id);
    const lessonDate = new Date(lesson.lesson_date);
    return {
      date: lessonDate.toLocaleDateString("he-IL"),
      dayOfWeek: lessonDate.getDay(),
      time: lesson.start_time.slice(0, 5),
      locationName: (lesson as any).framework_name || lesson.location?.name || "—",
      city: lesson.location?.city ?? "—",
      status: lesson.status,
      signatureUrl: sig?.signature_url ?? null,
      signerName: sig?.signer_name ?? null,
      signerRole: sig?.signer_role ?? null,
    };
  });

  // Return preview data as JSON if requested
  if (preview) {
    return NextResponse.json({
      instructorName: instructor.full_name,
      month,
      year,
      lessons: reportLessons,
    });
  }

  // Generate PDF
  const pdfBuffer = await renderToBuffer(
    React.createElement(MonthlyReportDocument, {
      data: {
        instructorName: instructor.full_name,
        month,
        year,
        lessons: reportLessons,
      },
    }) as any
  );

  // Return PDF as download — use RFC 5987 encoding for Hebrew filename
  const encodedFilename = encodeURIComponent(
    `report-${instructor.full_name}-${month}-${year}.pdf`
  );
  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="report.pdf"; filename*=UTF-8''${encodedFilename}`,
    },
  });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "שגיאה לא ידועה";
    console.error("[reports/generate] error:", err);
    return NextResponse.json({ error: `שגיאה ביצירת הדוח: ${message}` }, { status: 500 });
  }
}
