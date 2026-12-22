"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, ExternalLink, Search, XCircle } from "lucide-react";
import { setReceiptReceived } from "@/lib/actions/receipts";

interface ReceiptRow {
  id: string;
  instructor_id: string | null;
  instructor_name: string;
  month: number;
  amount_paid: number;
  receipt_received: boolean;
  receipt_number: string | null;
  receipt_date: string | null;
  receipt_source: string | null;
  receipt_link: string | null;
  note: string | null;
}

const MONTHS_HEBREW = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];

const FIELD = "rounded-lg border border-border bg-background px-3 py-2 text-sm";

function money(n: number) {
  return n.toLocaleString("he-IL", { maximumFractionDigits: 0 });
}

function reminderText(name: string, months: number[]) {
  const firstName = name.trim().split(/\s+/)[0];
  const when = months.length === 1 ? `שבחודש ${months[0]}` : `שבחודשים ${months.join(", ")}`;
  return `היי ${firstName}, אני רואה ${when} לא התקבלה אצלנו קבלה, אנא שלח לי את הקבלה בהקדם, תודה.`;
}

export function ReceiptsView({
  rows,
  year,
  years,
}: {
  rows: ReceiptRow[];
  year: number;
  years: number[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState(0); // 0 = all months
  const [error, setError] = useState<string | null>(null);

  const instructors = useMemo(() => {
    const map = new Map<string, { key: string; name: string; rows: ReceiptRow[] }>();
    for (const r of rows) {
      const key = r.instructor_id ?? `name:${r.instructor_name}`;
      if (!map.has(key)) map.set(key, { key, name: r.instructor_name, rows: [] });
      map.get(key)!.rows.push(r);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "he"));
  }, [rows]);

  const monthsWithData = [...new Set(rows.map((r) => r.month))].sort((a, b) => a - b);

  const visible = instructors
    .filter((i) => i.name.includes(search.trim()))
    .map((i) => ({ ...i, shown: month ? i.rows.filter((r) => r.month === month) : i.rows }))
    .filter((i) => i.shown.length > 0);

  const shownRows = visible.flatMap((i) => i.shown);
  const missingRows = shownRows.filter((r) => !r.receipt_received);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="חיפוש לפי שם מדריך"
            aria-label="חיפוש לפי שם מדריך"
            className={`${FIELD} w-56 ps-9`}
          />
        </div>
        <select
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
          aria-label="חודש עבודה"
          className={FIELD}
        >
          <option value={0}>כל החודשים</option>
          {monthsWithData.map((m) => (
            <option key={m} value={m}>
              {MONTHS_HEBREW[m - 1]}
            </option>
          ))}
        </select>
        {years.length > 1 && (
          <select
            value={year}
            onChange={(e) => router.push(`/receipts?year=${e.target.value}`)}
            aria-label="שנה"
            className={FIELD}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Kpi label="קבלות חסרות" value={String(missingRows.length)} className="text-red-700" />
        <Kpi
          label="סכום ללא קבלה"
          value={`₪${money(missingRows.reduce((s, r) => s + r.amount_paid, 0))}`}
          className="text-red-700"
        />
        <Kpi
          label="קבלות שהתקבלו"
          value={`${shownRows.length - missingRows.length} מתוך ${shownRows.length}`}
          className="text-emerald-700"
        />
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {visible.length === 0 && (
        <div className="rounded-xl border border-border bg-background py-12 text-center text-muted-foreground">
          אין תשלומים להצגה
        </div>
      )}

      {visible.map((i) => {
        // The message always covers the whole year, also when one month is filtered.
        const missing = i.rows.filter((r) => !r.receipt_received).map((r) => r.month);
        return (
          <div key={i.key} className="overflow-hidden rounded-xl border border-border bg-background">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{i.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    missing.length ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {missing.length === 0
                    ? "כל הקבלות התקבלו"
                    : missing.length === 1
                      ? "חסרה קבלה אחת"
                      : `חסרות ${missing.length} קבלות`}
                </span>
              </div>
              {missing.length > 0 && <CopyMessage text={reminderText(i.name, missing)} />}
            </div>
            <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {i.shown.map((r) => (
                <MonthTile key={r.id} row={r} onError={setError} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Kpi({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <div className="rounded-xl border border-border bg-background p-3 text-center">
      <p className={`text-lg font-bold md:text-2xl ${className}`}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function MonthTile({ row, onError }: { row: ReceiptRow; onError: (msg: string | null) => void }) {
  const [saving, setSaving] = useState(false);
  const received = row.receipt_received;

  async function toggle() {
    setSaving(true);
    try {
      const result = await setReceiptReceived(row.id, !received);
      onError(result.error ?? null);
    } catch {
      onError("השמירה נכשלה. בדוק את החיבור ונסה שוב");
    } finally {
      setSaving(false);
    }
  }

  const details = [
    row.receipt_number && `קבלה ${row.receipt_number}`,
    row.receipt_date && row.receipt_date.split("-").reverse().join("."),
    row.receipt_source,
  ].filter(Boolean);

  return (
    <div
      className={`flex flex-col gap-1.5 rounded-lg border p-3 ${
        received ? "border-emerald-200 bg-emerald-50/50" : "border-red-200 bg-red-50/40"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{MONTHS_HEBREW[row.month - 1]}</span>
        <span className="text-sm font-bold tabular-nums">₪{money(row.amount_paid)}</span>
      </div>
      <button
        type="button"
        onClick={toggle}
        disabled={saving}
        aria-pressed={received}
        title={received ? "לחיצה מבטלת את הסימון" : "לחיצה מסמנת שהקבלה התקבלה"}
        className={`inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
          received
            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
            : "bg-red-100 text-red-700 hover:bg-red-200"
        }`}
      >
        {received ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
        {received ? "התקבלה" : "לא התקבלה"}
      </button>
      {received && details.length > 0 && (
        <p className="text-[11px] text-muted-foreground">{details.join(" · ")}</p>
      )}
      {received && row.receipt_link && (
        <a
          href={row.receipt_link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
        >
          <ExternalLink size={11} />
          פתח מייל
        </a>
      )}
      {row.note && <p className="text-[11px] text-muted-foreground">{row.note}</p>}
    </div>
  );
}

function CopyMessage({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("ההעתקה נחסמה. העתק מכאן:", text);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={text}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted"
    >
      {copied ? <CheckCircle2 size={14} className="text-emerald-700" /> : <Copy size={14} />}
      {copied ? "הועתק" : "העתק הודעה"}
    </button>
  );
}
