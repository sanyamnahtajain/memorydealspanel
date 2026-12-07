"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { cn } from "@/lib/utils";
import { stepQtyDown, stepQtyUp } from "@/lib/quantity";
import { MAX_QTY_PER_LINE } from "@/lib/schemas/cart";
import { hapticTap } from "@/lib/haptics";

/**
 * The per-model quantity control, shared by the chosen list and the model
 * picker so both behave identically:
 *  - − / + step by the PACK multiple, fire once per tap and REPEAT while held;
 *  - the number is typeable (numeric keypad on phones);
 *  - stepping below the first pack removes the model (qty 0 → parent drops it).
 */

const HOLD_DELAY_MS = 400;
const HOLD_REPEAT_MS = 110;

/**
 * A stepper button that fires once per tap and REPEATS while held. Pointer
 * events drive both (a following click with detail ≥ 1 is ignored so a tap
 * never double-fires); keyboard "clicks" arrive with detail 0 and fire once.
 */
export function StepButton({
  onStep,
  disabled = false,
  className,
  children,
  ...aria
}: {
  onStep: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
  "aria-label": string;
}) {
  const onStepRef = React.useRef(onStep);
  React.useEffect(() => {
    onStepRef.current = onStep;
  });

  const delayRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = React.useCallback(() => {
    if (delayRef.current) clearTimeout(delayRef.current);
    if (repeatRef.current) clearInterval(repeatRef.current);
    delayRef.current = null;
    repeatRef.current = null;
  }, []);

  React.useEffect(() => stop, [stop]);

  function handlePointerDown() {
    if (disabled) return;
    onStepRef.current();
    stop();
    delayRef.current = setTimeout(() => {
      repeatRef.current = setInterval(() => {
        onStepRef.current();
      }, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      // Keyboard activation arrives as a click with detail 0.
      onClick={(e) => {
        if (e.detail === 0 && !disabled) onStepRef.current();
      }}
      // No long-press context menu / text selection while holding.
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "inline-flex select-none touch-none items-center justify-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40",
        className,
      )}
      {...aria}
    >
      {children}
    </button>
  );
}

export function ModelQtyStepper({
  name,
  qty,
  pack,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
  variant = "outline",
  className,
}: {
  /** Model name — used in every control's accessible label. */
  name: string;
  qty: number;
  /** Step size (pack multiple, ≥ 1). */
  pack: number;
  /** New quantity; 0 means "remove this model". */
  onChange: (qty: number) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** "solid" = the shop's green ADD stepper (picker); "outline" = list rows. */
  variant?: "solid" | "outline";
  className?: string;
}) {
  const solid = variant === "solid";
  const btn = cn(
    "h-full w-9 md:w-8",
    solid
      ? "text-primary-foreground hover:bg-black/10 active:bg-black/15"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );
  return (
    <div
      role="group"
      aria-label={`${name} quantity`}
      className={cn(
        "inline-flex h-9 shrink-0 items-center overflow-hidden rounded-lg md:h-8",
        solid ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-background",
        className,
      )}
    >
      <StepButton
        aria-label={`Fewer ${name}`}
        disabled={disabled}
        onStep={() => {
          hapticTap();
          onChange(stepQtyDown(qty, pack));
        }}
        className={btn}
      >
        <Minus aria-hidden className="size-3.5" strokeWidth={solid ? 3 : 2} />
      </StepButton>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        enterKeyHint="done"
        aria-label={`Quantity for ${name}`}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        value={qty}
        disabled={disabled}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const digits = e.target.value.replace(/[^\d]/g, "");
          // Clearing the box keeps the model (at 1) — removal is explicit.
          onChange(digits === "" ? 1 : Math.min(MAX_QTY_PER_LINE, Math.max(1, Number(digits))));
        }}
        className={cn(
          "h-full w-11 bg-transparent text-center text-base font-bold tabular-nums outline-none md:text-sm",
          solid ? "focus-visible:bg-black/10" : "border-x border-border focus-visible:bg-muted/40",
          invalid && (solid ? "underline decoration-2 underline-offset-2" : "text-destructive"),
        )}
      />
      <StepButton
        aria-label={`More ${name}`}
        disabled={disabled}
        onStep={() => {
          hapticTap();
          onChange(stepQtyUp(qty, pack));
        }}
        className={btn}
      >
        <Plus aria-hidden className="size-3.5" strokeWidth={solid ? 3 : 2} />
      </StepButton>
    </div>
  );
}
