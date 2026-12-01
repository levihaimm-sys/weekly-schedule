"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { CITY_TO_CLIENT } from "@/lib/utils/constants";
import {
  buildClientTemplateCsv,
  downloadLessonCsvTemplate,
  type TemplateLocation,
} from "@/lib/utils/lesson-import-csv";

// "הורד תבנית CSV" with an optional client picker: choosing a client (client + city, never city alone)
// pre-fills the template with a row per gan of that client; empty = the generic example template.
export function CsvTemplateDownload({ locations }: { locations: TemplateLocation[] }) {
  const [clientKey, setClientKey] = useState("");

  const clients = useMemo(() => {
    const map = new Map<string, { client: string; city: string; locations: TemplateLocation[] }>();
    for (const l of locations) {
      const city = l.city ?? "";
      const client = (l.city && CITY_TO_CLIENT[l.city]) || city || "ללא עיר";
      const key = `${client}|${city}`;
      if (!map.has(key)) map.set(key, { client, city, locations: [] });
      map.get(key)!.locations.push(l);
    }
    return [...map.entries()]
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => a.client.localeCompare(b.client, "he") || a.city.localeCompare(b.city, "he"));
  }, [locations]);

  function handleDownload() {
    const chosen = clients.find((c) => c.key === clientKey);
    if (!chosen) {
      downloadLessonCsvTemplate("שיעורים לדוגמא.csv");
      return;
    }
    const sorted = [...chosen.locations].sort((a, b) => a.name.localeCompare(b.name, "he"));
    const label = chosen.client === chosen.city || !chosen.city ? chosen.client : `${chosen.client} - ${chosen.city}`;
    downloadLessonCsvTemplate(`תבנית שיעורים - ${label}.csv`, buildClientTemplateCsv(chosen.client, sorted));
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={clientKey}
        onChange={(e) => setClientKey(e.target.value)}
        className="rounded-lg border border-border bg-white px-2 py-1.5 text-xs"
      >
        <option value="">תבנית כללית (דוגמא)</option>
        {clients.map((c) => (
          <option key={c.key} value={c.key}>
            {c.client === c.city || !c.city ? c.client : `${c.client} - ${c.city}`} ({c.locations.length} גנים)
          </option>
        ))}
      </select>
      <button
        onClick={handleDownload}
        className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
      >
        <Download className="h-3.5 w-3.5" />
        הורד תבנית CSV
      </button>
    </div>
  );
}
