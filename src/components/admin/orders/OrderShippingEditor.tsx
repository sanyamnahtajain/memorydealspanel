"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MapPinPlus, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DeliveryDetailsSheet } from "@/components/storefront/cart/DeliveryDetailsSheet";
import { setOrderShippingAction } from "@/server/actions/admin-orders";
import type { ShippingDetails } from "@/lib/shipping";

export interface OrderShippingEditorProps {
  orderId: string;
  /** This order's details, the shop's saved ones, or a prefill from the shop. */
  initial: ShippingDetails;
  couriers: string[];
  /** "add" when the order has no details yet. */
  mode: "add" | "edit";
}

/**
 * Admin order page › Delivery details: the team adds or fixes the address,
 * PIN, mobile and courier themselves (old orders placed before the address
 * step have none). The same form the shop fills at checkout, saved on the
 * order and on the shop for its next order.
 */
export function OrderShippingEditor({ orderId, initial, couriers, mode }: OrderShippingEditorProps) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  async function save(details: ShippingDetails) {
    if (saving) return;
    setSaving(true);
    setServerError(null);
    const res = await setOrderShippingAction({ id: orderId, details });
    setSaving(false);
    if (!res.ok) {
      setServerError(res.error);
      return;
    }
    toast.success("Delivery details saved.");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        variant={mode === "add" ? "default" : "outline"}
        size="sm"
        onClick={() => {
          setServerError(null);
          setOpen(true);
        }}
      >
        {mode === "add" ? <MapPinPlus className="size-4" /> : <Pencil className="size-4" />}
        {mode === "add" ? "Add delivery details" : "Edit"}
      </Button>
      {open ? (
        <DeliveryDetailsSheet
          open={open}
          onOpenChange={setOpen}
          step={{ couriers, chargeNote: "", initial }}
          placing={saving}
          totalLabel={null}
          serverError={serverError}
          onSubmit={save}
          copy={{
            title: "Delivery details",
            description: "Saved on this order and on the shop for its next order.",
            submitLabel: "Save details",
            busyLabel: "Saving…",
          }}
        />
      ) : null}
    </>
  );
}
