"use client";

import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { buildClientTemplateCsv, downloadLessonCsvTemplate } from "@/lib/utils/lesson-import-csv";
import {
  getClientTemplateRows,
  getTemplateClients,
  type TemplateClientOption,
} from "@/lib/actions/import-templates";

// "הורד תבנית CSV" with a client picker (client + city, never city alone): choosing one downloads a full
// template from the fixed schedule — a row per fixed lesson with all its details; empty = the generic example.
export function CsvTemplateDownload() {
  const [clients, setClients] = useState<TemplateClientOption[]>([]);
  const [clientKey, setClientKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getTemplateClients().then(setClients);
  }, []);

  async function handleDownload() {
    setError(null);
    const chosen = clients.find((c) => c.key === clientKey);
    if (!chosen) {
      downloadLessonCsvTemplate("שיעורים לדוגמא.csv");
      return;
    }
    setLoading(true);
    try {
      const rows = await getClientTemplateRows(chosen.client, chosen.city);
      if ("error" in rows) {
        setError(rows.error);
        return;
      }
      downloadLessonCsvTemplate(`תבנית שיעורים - ${chosen.client} - ${chosen.city}.csv`, buildClientTemplateCsv(rows));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={clientKey}
          onChange={(e) => setClientKey(e.target.value)}
          className="rounded-lg border border-border bg-white px-2 py-1.5 text-xs"
        >
          <option value="">תבנית כללית (דוגמא)</option>
          {clients.map((c) => (
            <option key={c.key} value={c.key}>
              {c.city ? `${c.client} - ${c.city}` : c.client} ({c.count} שיעורים)
            </option>
          ))}
        </select>
        <button
          onClick={handleDownload}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          הורד תבנית CSV
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
