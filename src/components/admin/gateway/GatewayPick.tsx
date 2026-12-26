import Link from "next/link";
import { cn } from "@/lib/utils";

export type GatewayPickOption = { value: string; label: string };

/**
 * The Main / Faridabad switch on admin lists, for admins who see every shop.
 * Plain links (`?gw=`), so it works without JavaScript and keeps other query
 * params. Hidden when there is nothing to pick (no gateways, or a scoped admin
 * with one gateway).
 */
export function GatewayPick({
  options,
  active,
  hrefFor,
  className,
}: {
  options: GatewayPickOption[];
  active: string;
  hrefFor: (value: string) => string;
  className?: string;
}) {
  if (options.length <= 1) return null;
  return (
    <nav aria-label="Site" className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((o) => {
        const on = o.value === active;
        return (
          <Link
            key={o.value}
            href={hrefFor(o.value)}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium transition-colors",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-muted",
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
