"use client";

import * as React from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * A row of list tabs with counts that scrolls sideways on a phone and keeps
 * the open tab in sight. The count on a tab is the ONLY place it is shown.
 */
export function CountTabs({
  label,
  tabs,
  active,
}: {
  label: string;
  tabs: { key: string; label: string; count: number; href: string }[];
  active: string;
}) {
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const row = ref.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && tab) row.scrollTo?.({ left: Math.max(0, tab.offsetLeft - 16) });
  }, [active]);

  return (
    <nav
      ref={ref}
      aria-label={label}
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            scroll={false}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
            )}
          >
            {t.label}
            <span className={cn("text-xs tabular-nums", on ? "text-primary-foreground/80" : "text-muted-foreground")}>
              {t.count}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
