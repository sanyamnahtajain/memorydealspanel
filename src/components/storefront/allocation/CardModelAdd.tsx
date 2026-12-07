"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Plus } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { effectivePerModelPack, perModelRules, type PublicAllocation } from "@/lib/allocation";
import { hapticSuccess, hapticTap } from "@/lib/haptics";
import { addToCartAction } from "@/server/actions/cart";
import { broadcastCartCount } from "@/components/storefront/cart/CartBadge";
import { broadcastLineAdded } from "@/components/storefront/cart/cart-events";
import {
  ensureCartLinesPrimed,
  setCartLineQty,
  useCartLineQty,
} from "@/components/storefront/cart/cart-lines-store";
import { summarizeAllocation, type AllocationRow } from "./allocation-rows";
import { ModelPicker } from "./ModelPicker";
import { prefetchModelCatalog } from "./use-model-catalog";

/**
 * CardModelAdd — the listing card's ADD for products sold per phone model
 * (tempered glass, camera glass). Same look and place as the one-tap ADD,
 * but a tap opens the model picker right over the grid; its footer button
 * adds the whole split to the cart. No trip to the product page.
 *
 * Once the product is in the cart the button turns solid — "✓ 60 | +" — and
 * a tap adds more models; the server merges them into the existing line.
 *
 * NESTING: lives INSIDE the card's <Link>. React events bubble through
 * portals along the React tree, so every click inside the picker would
 * reach the Link and navigate away mid-choice — the wrapper stops them.
 *
 * GATE: rendered only for an approved customer on an in-stock product (the
 * caller decides, like QuickAddToCart). Access, split rules and prices are
 * re-checked by the server on add.
 */
export function CardModelAdd({
  productId,
  productName,
  moq,
  packMultiple,
  allocation,
  className,
}: {
  productId: string;
  productName: string;
  moq?: number | null;
  packMultiple?: number | null;
  allocation: PublicAllocation;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<AllocationRow[]>([]);
  const [pending, startTransition] = React.useTransition();
  const inCart = useCartLineQty(productId, null);

  React.useEffect(() => {
    ensureCartLinesPrimed();
  }, []);

  // The same effective pack the product page uses for a split.
  const pack = effectivePerModelPack(allocation.packMultiple, packMultiple);
  const rules = perModelRules(allocation.minPerModel, pack);
  const summary = summarizeAllocation(rows, { moq, packMultiple: pack, rules });

  function openPicker(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    hapticTap();
    setOpen(true);
  }

  function add() {
    if (!summary.ok || pending) return;
    startTransition(async () => {
      const result = await addToCartAction({
        productId,
        quantity: summary.pcs,
        breakdown: rows.map((r) =>
          r.custom || r.modelId === null
            ? { custom: true as const, name: r.name, qty: r.qty }
            : { modelId: r.modelId, qty: r.qty },
        ),
      }).catch(() => ({ ok: false as const, reason: "error" as const, message: "No connection. Please try again." }));

      if (result.ok) {
        hapticSuccess();
        broadcastCartCount(result.itemCount);
        broadcastLineAdded(productId);
        setCartLineQty(productId, null, result.quantity);
        const models = rows.length;
        setRows([]);
        setOpen(false);
        toast.success(`Added ${summary.pcs} pcs across ${models} ${models === 1 ? "model" : "models"}.`, {
          action: { label: "View cart", onClick: () => router.push("/account/cart") },
        });
        return;
      }
      switch (result.reason) {
        case "needs-login":
          toast.info(result.message);
          router.push("/account/login");
          break;
        case "needs-approval":
          toast.info(result.message);
          router.push("/account?request=1");
          break;
        default:
          // Includes a merged-total rule miss: the message says what to reach.
          toast.error(result.message);
      }
    });
  }

  const label = pending
    ? "Adding…"
    : summary.ok
      ? `Add ${summary.pcs} to cart`
      : "Add to cart";

  return (
    <span
      className="contents"
      onClick={(e) => {
        // Never follow the card link — from the button or from the picker.
        e.stopPropagation();
      }}
    >
      {inCart > 0 ? (
        <button
          type="button"
          onClick={openPicker}
          onPointerEnter={() => prefetchModelCatalog(productId)}
          onPointerDown={() => prefetchModelCatalog(productId)}
          aria-haspopup="dialog"
          aria-label={`${inCart} of ${productName} in cart. Add more models`}
          className={cn(
            "inline-flex h-9 items-center gap-1 rounded-lg bg-primary px-2.5 text-[13px] font-bold tracking-wide text-primary-foreground shadow-sm outline-none transition-transform duration-150 hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 md:h-8",
            className,
          )}
        >
          <Check aria-hidden className="size-3.5" strokeWidth={3} />
          <span className="tabular-nums">{inCart}</span>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-primary-foreground/30" />
          <Plus aria-hidden className="size-3.5" strokeWidth={3} />
        </button>
      ) : (
        <button
          type="button"
          onClick={openPicker}
          onPointerEnter={() => prefetchModelCatalog(productId)}
          onPointerDown={() => prefetchModelCatalog(productId)}
          aria-haspopup="dialog"
          aria-label={`Add ${productName} — choose models`}
          className={cn(
            "inline-flex h-9 min-w-[4.25rem] items-center justify-center rounded-lg border border-primary bg-primary/[0.06] px-3 text-[13px] font-bold tracking-wide text-primary outline-none transition-[background-color,transform] duration-150 hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 md:h-8",
            className,
          )}
        >
          ADD
        </button>
      )}
      <ModelPicker
        open={open}
        onOpenChange={setOpen}
        productId={productId}
        value={rows}
        onChange={setRows}
        rules={rules}
        summary={summary}
        disabled={pending}
        action={{ label, onClick: add, disabled: !summary.ok, pending }}
      />
    </span>
  );
}
