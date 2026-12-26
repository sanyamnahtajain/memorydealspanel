import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The "Local" badge on a gateway shop (e.g. Faridabad, Palwal, Ballabgarh)
 * wherever the team sees it, so anyone knows at a glance (Raghav, 26 Dec).
 * Renders nothing for a shop with no badge.
 */
export function GatewayBadge({ label, className }: { label: string | null | undefined; className?: string }) {
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 text-[0.7rem] font-semibold text-amber-800 dark:text-amber-300",
        className,
      )}
      title={`${label} shop`}
    >
      <MapPin className="size-3" aria-hidden />
      {label}
    </span>
  );
}
