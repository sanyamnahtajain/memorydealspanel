import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The "Local" badge on a gateway shop (e.g. Faridabad, Palwal, Ballabgarh)
 * wherever the team sees it, so anyone knows at a glance (Raghav, 26 Dec).
 * Renders nothing for a shop with no badge.
 */
export function GatewayBadge({ label, className }: { label: string | null | undefined; className?: string }) {
  if (!label) return null;
  // Two looks (29 Dec): a shop that belongs to a site of its own (red, like
  // its app icon) vs a main-site shop that only lives in a site's area (amber).
  const onMainSite = label.endsWith("· main site");
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[0.7rem] font-semibold",
        onMainSite
          ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
        className,
      )}
      title={onMainSite ? "Lives in this area but is a main-site shop (main-site rates)" : "Belongs to this site (its own rates)"}
    >
      <MapPin className="size-3" aria-hidden />
      {label}
    </span>
  );
}
