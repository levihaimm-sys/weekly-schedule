"use client";

import { useState, useTransition } from "react";
import { setCampaignHires } from "@/lib/actions/ad-campaigns";

// Inline number field: saves on blur / Enter. Empty = not recorded (left out of the averages).
export function HiresInput({ campaignId, initial }: { campaignId: string; initial: number | null }) {
  const [value, setValue] = useState(initial == null ? "" : String(initial));
  const [saved, setSaved] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    const v = value.trim();
    if (v === saved) return;
    const hires = v === "" ? null : Number(v);
    startTransition(async () => {
      const res = await setCampaignHires(campaignId, hires);
      if (res.error) {
        setError(res.error);
        setValue(saved);
      } else {
        setError(null);
        setSaved(v);
      }
    });
  }

  return (
    <input
      type="number"
      min={0}
      step={1}
      inputMode="numeric"
      value={value}
      placeholder="—"
      title={error ?? "כמה מדריכים גויסו מהקמפיין"}
      disabled={pending}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className={`w-16 rounded-md border bg-background px-2 py-1 text-sm ${
        error ? "border-red-400" : "border-border"
      } ${pending ? "opacity-50" : ""}`}
    />
  );
}
