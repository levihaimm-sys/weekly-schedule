"use client";

import { useState } from "react";
import { Icon } from "@/bot/components/Icon";

// "העתק מספר": copies the number for WhatsApp's search box in the window that
// is already open (a link would open a new WhatsApp Web window that asks to
// log in again). Copies the last 9 digits (543996333): that matches the chat
// however WhatsApp shows the number (054-..., +972 54-...).
export function CopyPhone({ phone, className }: { phone: string; className: string }) {
  const [copied, setCopied] = useState(false);
  const digits = phone.replace(/\D/g, "");
  const search = digits.length >= 9 ? digits.slice(-9) : digits;
  const local = digits.startsWith("972") && digits.length === 12 ? `0${digits.slice(3)}` : `+${digits}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(search);
    } catch {
      // Older browsers / no permission: a hidden textarea and execCommand.
      const ta = document.createElement("textarea");
      ta.value = search;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 4000);
  }

  return (
    <button type="button" onClick={copy} title={`${local}: להדביק בחיפוש בוואטסאפ`} className={`${className} inline-flex items-center gap-1.5`}>
      <Icon name={copied ? "check" : "reply"} className="size-4" />
      {copied ? "הועתק, להדביק בחיפוש בוואטסאפ" : "העתק מספר"}
    </button>
  );
}
