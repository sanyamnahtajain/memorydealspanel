"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveShippingSettingsAction } from "@/server/actions/store-settings";
import {
  MAX_COURIERS,
  OTHER_COURIER,
  REQUIRED_FIELD_LABELS,
  SLIP_PAPER_LABELS,
  SLIP_PAPER_SIZES,
  type ShippingRequired,
  type ShippingSettings,
} from "@/lib/shipping";

const SWITCHABLE: Array<keyof ShippingRequired> = ["landmark", "altMobile", "courier"];

/**
 * Settings › Courier details. One switch turns the checkout step on; the
 * courier list, the charge note and the slip's sender block are all editable
 * here, so a new courier or a new rate never needs a code change.
 */
export function ShippingSettingsForm({ initial }: { initial: ShippingSettings }) {
  const router = useRouter();
  const [value, setValue] = React.useState<ShippingSettings>(initial);
  const [newCourier, setNewCourier] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);

  const set = <K extends keyof ShippingSettings>(k: K, v: ShippingSettings[K]) =>
    setValue((prev) => ({ ...prev, [k]: v }));

  function addCourier() {
    const name = newCourier.replace(/\s+/g, " ").trim();
    if (!name) return;
    const exists = [...value.couriers, OTHER_COURIER].some((c) => c.toLowerCase() === name.toLowerCase());
    if (exists) {
      toast.error(`${name} is already in the list.`);
      return;
    }
    if (value.couriers.length >= MAX_COURIERS) {
      toast.error(`Up to ${MAX_COURIERS} couriers.`);
      return;
    }
    set("couriers", [...value.couriers, name]);
    setNewCourier("");
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const res = await saveShippingSettingsAction(value);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(value.enabled ? "Courier details are on at checkout." : "Courier details saved (step is off).");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Ask before an order is placed</p>
          <p className="text-xs text-muted-foreground">
            Shops fill the delivery address and courier once. It is saved and filled in next time.
          </p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(v) => set("enabled", v)}
          aria-label="Ask courier details before an order is placed"
        />
      </div>

      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Required fields</legend>
        <p className="text-xs text-muted-foreground">
          Shop name, customer name, full address, city, PIN code, state and mobile are always required. Choose
          which of these the shop must also fill before placing an order. Required fields show a red *.
        </p>
        <ul className="divide-y">
          {SWITCHABLE.map((k) => (
            <li key={k} className="flex items-center justify-between gap-4 py-2">
              <span className="text-sm">{REQUIRED_FIELD_LABELS[k]}</span>
              <span className="flex items-center gap-2">
                <span className="w-16 text-right text-xs text-muted-foreground">
                  {value.required[k] ? "Required" : "Optional"}
                </span>
                <Switch
                  checked={value.required[k]}
                  onCheckedChange={(v) => set("required", { ...value.required, [k]: v })}
                  aria-label={`${REQUIRED_FIELD_LABELS[k]} is required`}
                />
              </span>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="space-y-2">
        <Label>Couriers shops can choose</Label>
        <ul className="flex flex-wrap gap-2">
          {value.couriers.map((c) => (
            <li
              key={c}
              className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-1 pl-3 pr-1 text-sm"
            >
              {c}
              <button
                type="button"
                className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => set("couriers", value.couriers.filter((x) => x !== c))}
                aria-label={`Remove ${c}`}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
          <li className="inline-flex items-center rounded-full border border-dashed px-3 py-1 text-sm text-muted-foreground">
            {OTHER_COURIER} (shop writes the name)
          </li>
        </ul>
        <div className="flex gap-2">
          <Input
            value={newCourier}
            onChange={(e) => setNewCourier(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCourier();
              }
            }}
            placeholder="Add a courier, e.g. Shree Maruti"
            maxLength={40}
            className="max-w-xs"
          />
          <Button type="button" variant="outline" onClick={addCourier} disabled={!newCourier.trim()}>
            <Plus className="size-4" /> Add
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="ship-charge-note">Courier charge note (shown under the form)</Label>
        <textarea
          id="ship-charge-note"
          value={value.chargeNote}
          onChange={(e) => set("chargeNote", e.target.value)}
          rows={3}
          maxLength={500}
          className="w-full rounded-md border bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">
          Text only. The charge is not added to the order total; your team confirms it after packing.
        </p>
      </div>

      <fieldset className="space-y-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Sender on the courier slip</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ship-sender-name">Name</Label>
            <Input
              id="ship-sender-name"
              value={value.senderName}
              onChange={(e) => set("senderName", e.target.value)}
              placeholder="The Memory Deals"
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ship-sender-phone">Phone</Label>
            <Input
              id="ship-sender-phone"
              value={value.senderPhone}
              onChange={(e) => set("senderPhone", e.target.value)}
              inputMode="tel"
              maxLength={40}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ship-sender-address">Address</Label>
          <textarea
            id="ship-sender-address"
            value={value.senderAddress}
            onChange={(e) => set("senderAddress", e.target.value)}
            rows={2}
            maxLength={300}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <p className="text-xs text-muted-foreground">Leave empty to print the slip without a sender block.</p>
      </fieldset>

      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Slip paper size</legend>
        <p className="text-xs text-muted-foreground">
          What &quot;Print slip&quot; on an order prints on. The other sizes stay one tap away on the order.
        </p>
        <div role="radiogroup" aria-label="Slip paper size" className="grid grid-cols-3 gap-2">
          {SLIP_PAPER_SIZES.map((sz) => {
            const on = value.slipSize === sz;
            return (
              <button
                key={sz}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("slipSize", sz)}
                className={`min-h-11 rounded-lg border px-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  on ? "border-primary bg-primary/10 text-primary" : "bg-background hover:bg-muted"
                }`}
              >
                {SLIP_PAPER_LABELS[sz]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex justify-end">
        <Button onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
