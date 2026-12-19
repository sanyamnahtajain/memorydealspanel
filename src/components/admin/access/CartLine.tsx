import { ShoppingCart } from "lucide-react";

import { cn } from "@/lib/utils";
import { cartLine, type CartSummary } from "@/lib/access-board";

/** "Cart ₹1.3 L · 12 products · 2h ago" — the one way a cart is shown to staff. */
export function CartLine({ cart, now, className }: { cart: CartSummary; now: Date; className?: string }) {
  return (
    <p
      title="At today's prices, before discounts"
      className={cn("flex items-start gap-1.5 text-xs font-medium text-primary", className)}
    >
      <ShoppingCart aria-hidden className="mt-px size-3.5 shrink-0" />
      <span className="min-w-0" suppressHydrationWarning>
        {cartLine(cart, now)}
      </span>
    </p>
  );
}
