import { MessageCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { buildWhatsAppLink, normaliseWhatsAppNumber } from "@/lib/whatsapp-link";

/**
 * One tap to open the shop's WhatsApp chat (owner request, 28 Dec: "yaha
 * WhatsApp pe jaane ke liye button" on the Requests cards). No text is
 * pre-filled — the team writes what fits; reminders with ready text live in
 * Shop access and Feedback. Renders nothing for a number WhatsApp can't open.
 */
export function WhatsAppChatButton({
  phone,
  businessName,
  className,
}: {
  phone: string | null | undefined;
  businessName: string;
  className?: string;
}) {
  if (!phone || normaliseWhatsAppNumber(phone).length < 10) return null;
  return (
    <a
      href={buildWhatsAppLink(phone, [])}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open WhatsApp chat with ${businessName}`}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#1f9d55]/40 bg-[#1f9d55]/10 px-3 text-sm font-medium text-[#13723d] outline-none hover:bg-[#1f9d55]/15 focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-[#4ade80]",
        className,
      )}
    >
      <MessageCircle aria-hidden className="size-3.5" />
      WhatsApp
    </a>
  );
}
