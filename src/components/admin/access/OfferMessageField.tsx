"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import {
  MESSAGE_BLANKS,
  MESSAGE_MAX,
  fillOfferMessage,
  messageProblem,
  type StoreFacts,
} from "@/lib/access-offer";

/** What the preview shows when there is no real shop to preview with. */
const SAMPLE_CART = { lines: 3, valuePaise: 0, updatedAt: new Date(0).toISOString() };

/**
 * The WhatsApp text for an offer: type freely (any language), tap a button to
 * drop in a blank that is filled per shop, and see the finished message below.
 */
export function OfferMessageField({
  value,
  onChange,
  facts,
  closesAt,
  now,
}: {
  value: string;
  onChange: (value: string) => void;
  facts: StoreFacts;
  /** Last day shown in the preview. */
  closesAt: Date;
  now: Date;
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const problem = messageProblem(value);

  function insert(token: string) {
    const el = ref.current;
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? value.length;
    onChange((value.slice(0, from) + token + value.slice(to)).slice(0, MESSAGE_MAX));
    // Put the cursor after the blank once the new text is in place.
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + token.length, from + token.length);
    });
  }

  return (
    <div className="space-y-2">
      <label htmlFor="offer-message" className="text-sm font-medium">
        WhatsApp message
      </label>
      <textarea
        ref={ref}
        id="offer-message"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MESSAGE_MAX}
        rows={9}
        aria-invalid={problem ? true : undefined}
        aria-describedby="offer-message-help"
        className={cn(
          "w-full rounded-lg border bg-background px-3 py-2 text-base outline-none focus-visible:ring-3 md:text-sm",
          problem
            ? "border-destructive focus-visible:ring-destructive/30"
            : "border-input focus-visible:border-ring focus-visible:ring-ring/40",
        )}
      />
      <div role="group" aria-label="Add to the message" className="flex flex-wrap gap-2">
        {MESSAGE_BLANKS.map((b) => (
          <button
            key={b.token}
            type="button"
            onClick={() => insert(b.token)}
            className="h-9 rounded-full border border-border bg-background px-3 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {b.label}
          </button>
        ))}
      </div>
      <p id="offer-message-help" className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
        {problem ?? "Words in { } are filled in for each shop. A line is left out if the shop has no cart."}
      </p>
      {problem ? null : (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">What the shop sees</p>
          <p className="rounded-xl rounded-tl-sm bg-success/10 px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
            {fillOfferMessage(value, { contactName: "Ramesh", cart: SAMPLE_CART, expiresAt: closesAt.toISOString() }, facts, now)}
          </p>
        </div>
      )}
    </div>
  );
}
