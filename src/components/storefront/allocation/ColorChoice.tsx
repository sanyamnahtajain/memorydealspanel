"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Colours for models sold by colour (camera rings: "iPhone 17 Pro — Black,
 * Silver, Orange"). A swatch dot next to every colour name so a shopkeeper
 * finds "Sierra blue" by eye, plus the row of chips that asks for a colour.
 */

/** Exact names first, then the base word inside a longer name. */
const EXACT: Record<string, string> = {
  "sierra blue": "#9bb5ce",
  "dark blue": "#1e3a5f",
  "sea blue": "#3b7ea1",
  "light green": "#b7dfb9",
  "alpine green": "#4b5e4f",
  "sea green": "#2e8b57",
  "light purple": "#c8b6e2",
  "deep purple": "#4b3a64",
  "rose pink": "#f4b6c2",
  "cherry red": "#9b1b30",
  "titanium grey": "#8a8d8f",
  "titanium gray": "#8a8d8f",
  "titanium brown": "#8b6f5a",
  "natural titanium": "#bfb8ae",
  "dark grey": "#4a4a4a",
  "space grey": "#5b5b5f",
  "space gray": "#5b5b5f",
  "rose gold": "#e0b7a4",
};
const BASE: [string, string][] = [
  ["black", "#1c1c1e"],
  ["white", "#f5f5f5"],
  ["silver", "#c9cdd1"],
  ["gold", "#d9b56b"],
  ["blue", "#3b6fd6"],
  ["green", "#3f9a5b"],
  ["pink", "#ee8fb0"],
  ["purple", "#8a63c7"],
  ["violet", "#8a63c7"],
  ["lavender", "#c8b6e2"],
  ["orange", "#f08a24"],
  ["red", "#d33a3a"],
  ["yellow", "#f2cf3d"],
  ["grey", "#8e8e93"],
  ["gray", "#8e8e93"],
  ["brown", "#8b5e3c"],
  ["titanium", "#a7a39c"],
  ["teal", "#2a9d8f"],
  ["cream", "#efe6cf"],
  ["beige", "#e6d6b8"],
];

/** A CSS colour for a colour NAME, or null when we can't tell. */
export function swatchFor(name: string): string | null {
  const key = name.trim().toLowerCase();
  if (EXACT[key]) return EXACT[key];
  const words = key.split(/[\s/-]+/);
  for (const [word, css] of BASE) if (words.includes(word)) return css;
  return null;
}

export function ColorDot({ color, className }: { color: string; className?: string }) {
  const css = swatchFor(color);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-3 shrink-0 rounded-full border border-black/15 dark:border-white/25",
        !css && "bg-[conic-gradient(#f87171,#facc15,#4ade80,#60a5fa,#c084fc,#f87171)]",
        className,
      )}
      style={css ? { backgroundColor: css } : undefined}
    />
  );
}

/** "● Silver" — the chosen colour, inline after a model name. */
export function ColorTag({ color, className }: { color: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", className)}>
      <ColorDot color={color} />
      {color}
    </span>
  );
}

/**
 * The colour chips under a row that still needs one: tap a colour and the
 * row takes it. Each chip is a real button with its own label.
 */
export function PickColorChips({
  model,
  colors,
  onPick,
  disabled,
  className,
}: {
  model: string;
  colors: readonly string[];
  onPick: (color: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={`Colour for ${model}`} className={cn("flex flex-wrap gap-1.5", className)}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          disabled={disabled}
          onClick={() => onPick(c)}
          aria-label={`${model} in ${c}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-[13px] font-medium outline-none transition-colors hover:border-primary/60 hover:bg-primary/[0.06] focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-50"
        >
          <ColorDot color={c} />
          {c}
        </button>
      ))}
    </div>
  );
}
