"use client";

/**
 * DeliveryDetailsSheet — the last step before an order is placed (owner
 * request, 27 Dec 2026): where the parcel goes and by which courier.
 *
 * - Opens from "Place order" only when the store asks for courier details.
 * - Filled in from the shop's last order (or its sign-up details the first
 *   time), so a repeat buyer just checks and taps "Place order".
 * - Errors are checked here for speed AND again on the server (the server is
 *   the authority; a stale tab can never place an order without an address).
 * - Bottom sheet on phones, dialog on desktop — same as the access form.
 */

import * as React from "react";
import { Loader2Icon, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CityField } from "@/components/storefront/CityField";
import { useIsMobile } from "@/components/common/use-is-mobile";
import { cn } from "@/lib/utils";
import {
  INDIAN_STATES,
  OTHER_COURIER,
  shippingDetailsSchema,
  type ShippingDetails,
} from "@/lib/shipping";

export interface DeliveryStep {
  couriers: string[];
  chargeNote: string;
  initial: ShippingDetails;
}

type Errors = Partial<Record<keyof ShippingDetails, string>>;

export function DeliveryDetailsSheet({
  open,
  onOpenChange,
  step,
  placing,
  totalLabel,
  serverError,
  onSubmit,
  copy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  step: DeliveryStep;
  placing: boolean;
  /** e.g. "₹26,250" — shown on the button so the shop knows what it commits to. */
  totalLabel: string | null;
  /** A refusal from the server (shown above the button). */
  serverError: string | null;
  onSubmit: (details: ShippingDetails) => void;
  /** Wording for other uses of the same form (e.g. the admin editing an order). */
  copy?: { title?: string; description?: string; submitLabel?: string; busyLabel?: string };
}) {
  const isMobile = useIsMobile();
  const title = copy?.title ?? "Delivery details";
  const description = copy?.description ?? "Where should we send this order? Saved for your next order.";
  const form = (inSheet: boolean) => (
    <DeliveryForm
      step={step}
      placing={placing}
      totalLabel={totalLabel}
      serverError={serverError}
      onSubmit={onSubmit}
      inSheet={inSheet}
      submitLabel={copy?.submitLabel}
      busyLabel={copy?.busyLabel}
    />
  );

  if (isMobile) {
    // Phone: the title stays at the top, the fields scroll, and the
    // "Place order" button stays pinned above the keyboard / home bar.
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" showCloseButton>
          <SheetHeader className="pb-2">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          {form(true)}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {form(false)}
      </DialogContent>
    </Dialog>
  );
}

function DeliveryForm({
  step,
  placing,
  totalLabel,
  serverError,
  onSubmit,
  inSheet,
  submitLabel,
  busyLabel,
}: {
  step: DeliveryStep;
  placing: boolean;
  totalLabel: string | null;
  serverError: string | null;
  onSubmit: (details: ShippingDetails) => void;
  /** Bottom sheet: fields in a scrolling body, the button in a pinned footer. */
  inSheet: boolean;
  submitLabel?: string;
  busyLabel?: string;
}) {
  const [d, setD] = React.useState<ShippingDetails>(step.initial);
  const [errors, setErrors] = React.useState<Errors>({});
  const schema = React.useMemo(() => shippingDetailsSchema(step.couriers), [step.couriers]);
  const choices = [...step.couriers, OTHER_COURIER];

  const set = <K extends keyof ShippingDetails>(k: K, v: ShippingDetails[K]) => {
    setD((prev) => ({ ...prev, [k]: v }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: undefined }));
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (placing) return;
    const parsed = schema.safeParse(d);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as keyof ShippingDetails | undefined;
        if (k && !next[k]) next[k] = issue.message;
      }
      setErrors(next);
      // Bring the first problem into view on a small screen.
      const first = Object.keys(next)[0];
      if (first) document.getElementById(`ship-${first}`)?.focus();
      return;
    }
    onSubmit(parsed.data);
  }

  const field = (
    k: keyof ShippingDetails,
    label: string,
    input: React.ReactNode,
    opts: { optional?: boolean; className?: string } = {},
  ) => (
    <div className={cn("space-y-1.5", opts.className)}>
      <Label htmlFor={`ship-${k}`}>
        {label}
        {opts.optional ? <span className="font-normal text-muted-foreground"> (optional)</span> : null}
      </Label>
      {input}
      {errors[k] ? (
        <p id={`ship-${k}-err`} className="text-xs text-destructive">
          {errors[k]}
        </p>
      ) : null}
    </div>
  );

  const aria = (k: keyof ShippingDetails) => ({
    id: `ship-${k}`,
    "aria-invalid": Boolean(errors[k]) || undefined,
    "aria-describedby": errors[k] ? `ship-${k}-err` : undefined,
  });

  return (
    <form onSubmit={submit} noValidate className={cn("flex flex-col", inSheet ? "min-h-0 flex-1" : "gap-3")}>
      <Fields inSheet={inSheet}>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("shopName", "Shop name", (
          <Input {...aria("shopName")} value={d.shopName} onChange={(e) => set("shopName", e.target.value)} autoComplete="organization" maxLength={120} />
        ))}
        {field("customerName", "Customer name", (
          <Input {...aria("customerName")} value={d.customerName} onChange={(e) => set("customerName", e.target.value)} autoComplete="name" maxLength={80} />
        ))}
      </div>

      {field("address", "Full address", (
        <textarea
          {...aria("address")}
          value={d.address}
          onChange={(e) => set("address", e.target.value)}
          rows={2}
          maxLength={400}
          autoComplete="street-address"
          placeholder="Shop no., building, street, area"
          className="w-full rounded-md border bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive md:text-sm"
        />
      ))}

      {field("landmark", "Landmark", (
        <Input {...aria("landmark")} value={d.landmark} onChange={(e) => set("landmark", e.target.value)} maxLength={120} placeholder="Near…" />
      ), { optional: true })}

      <div className="grid grid-cols-2 gap-3">
        {field("city", "City", (
          <CityField
            id="ship-city"
            source="static"
            value={d.city}
            onValueChange={(v) => set("city", v)}
            aria-invalid={Boolean(errors.city) || undefined}
            placeholder="City"
          />
        ))}
        {field("pin", "PIN code", (
          <Input {...aria("pin")} value={d.pin} onChange={(e) => set("pin", e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={7} />
        ))}
      </div>

      {field("state", "State", (
        <Combobox
          id="ship-state"
          value={d.state}
          onValueChange={(v) => set("state", v)}
          options={INDIAN_STATES}
          allowCreate
          placeholder="Choose the state"
          autoComplete="address-level1"
          aria-invalid={Boolean(errors.state) || undefined}
        />
      ))}

      <div className="grid grid-cols-2 gap-3">
        {field("mobile", "Mobile", (
          <Input {...aria("mobile")} value={d.mobile} onChange={(e) => set("mobile", e.target.value)} inputMode="tel" autoComplete="tel" maxLength={16} />
        ))}
        {field("altMobile", "Alternate mobile", (
          <Input {...aria("altMobile")} value={d.altMobile} onChange={(e) => set("altMobile", e.target.value)} inputMode="tel" maxLength={16} placeholder="Optional" />
        ))}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Courier</legend>
        <div role="radiogroup" aria-label="Courier" className="flex flex-wrap gap-2">
          {choices.map((c) => {
            const on = d.courier.toLowerCase() === c.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("courier", c)}
                className={cn(
                  "min-h-10 rounded-full border px-4 text-sm transition-colors",
                  on
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border bg-background hover:bg-muted",
                )}
              >
                {c}
              </button>
            );
          })}
        </div>
        {d.courier === OTHER_COURIER ? (
          <Input
            {...aria("courierOther")}
            value={d.courierOther}
            onChange={(e) => set("courierOther", e.target.value)}
            placeholder="Courier name"
            maxLength={40}
          />
        ) : null}
        {errors.courier ? <p className="text-xs text-destructive">{errors.courier}</p> : null}
        {errors.courierOther ? <p id="ship-courierOther-err" className="text-xs text-destructive">{errors.courierOther}</p> : null}
      </fieldset>

      {step.chargeNote ? (
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
          <Truck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="whitespace-pre-line">{step.chargeNote}</p>
        </div>
      ) : null}

      {serverError ? (
        <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {serverError}
        </p>
      ) : null}
      </Fields>

      <Submit inSheet={inSheet}>
        <Button type="submit" size="lg" disabled={placing} className="w-full">
          {placing ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {placing
            ? (busyLabel ?? "Placing order…")
            : submitLabel ?? (totalLabel ? `Place order · ${totalLabel}` : "Place order")}
        </Button>
      </Submit>
    </form>
  );
}

function Fields({ inSheet, children }: { inSheet: boolean; children: React.ReactNode }) {
  return inSheet ? <SheetBody className="flex flex-col gap-3 pt-1">{children}</SheetBody> : <>{children}</>;
}

function Submit({ inSheet, children }: { inSheet: boolean; children: React.ReactNode }) {
  return inSheet ? <SheetFooter className="pt-3">{children}</SheetFooter> : <div className="pt-1">{children}</div>;
}
