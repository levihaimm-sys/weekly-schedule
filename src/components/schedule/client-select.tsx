"use client";

import { useEffect, useState } from "react";
import { getActiveClientNames } from "@/lib/actions/client-options";

// Required client picker: the client is chosen from the existing clients list,
// never typed, so every lesson ends up billed under a real client.
export function ClientSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [options, setOptions] = useState<string[] | null>(null);

  useEffect(() => {
    let alive = true;
    getActiveClientNames()
      .then((names) => {
        if (alive) setOptions(names);
      })
      .catch(() => {
        if (alive) setOptions([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const inList = options?.includes(value) ?? false;

  return (
    <div>
      <label className="mb-1 block text-sm font-medium">
        לקוח <span className="text-destructive">*</span>
      </label>
      <select
        value={inList ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={options === null}
        className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
      >
        <option value="">{options === null ? "טוען לקוחות..." : "בחר לקוח"}</option>
        {(options ?? []).map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
