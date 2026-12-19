"use client";

import { cn } from "@/lib/utils";

/**
 * A short row of big tap targets for picking one value (radio) or several
 * (checkbox). Used instead of a dropdown when every choice fits on screen.
 */
export function ChoiceChips<T extends string | number>({
  label,
  options,
  value,
  onToggle,
  multiple = false,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  /** The picked value(s). */
  value: readonly T[];
  onToggle: (value: T) => void;
  multiple?: boolean;
  className?: string;
}) {
  return (
    <div role={multiple ? "group" : "radiogroup"} aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => onToggle(o.value)}
            className={cn(
              "h-11 min-w-14 flex-1 rounded-lg border px-3 text-sm font-medium tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
