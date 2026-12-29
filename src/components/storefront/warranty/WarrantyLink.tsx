import Link from "next/link";
import { ChevronRight, ShieldCheck } from "lucide-react";

/**
 * Product-page row that opens the warranty & replacement page. Rendered only
 * when the team has switched the page on (admin › Settings › Warranty page).
 */
export function WarrantyLink({ title }: { title: string }) {
  return (
    <Link
      href="/warranty"
      className="group flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors hover:bg-muted/60"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
        <ShieldCheck aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground">How replacement works, with short videos</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
