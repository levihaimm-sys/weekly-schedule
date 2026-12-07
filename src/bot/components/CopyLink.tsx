"use client";

import { useState } from "react";
import { btn } from "@/bot/components/Inbox";

// Copies a link, to paste into WhatsApp.
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  }
  return (
    <button type="button" onClick={copy} className={btn.primary}>
      {copied ? "הועתק ✓" : "להעתיק"}
    </button>
  );
}
