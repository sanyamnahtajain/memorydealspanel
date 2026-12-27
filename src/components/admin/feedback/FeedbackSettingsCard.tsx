"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveFeedbackSettingsAction } from "@/server/actions/order-feedback";
import type { FeedbackSettings } from "@/lib/feedback";

/**
 * Owner-only settings for the feedback list: on/off, how many days after an
 * order goes out, and how far back. The message itself is edited in
 * Settings › Message templates ("Feedback after delivery").
 */
export function FeedbackSettingsCard({ initial }: { initial: FeedbackSettings }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);

  async function save() {
    if (saving) return;
    setSaving(true);
    const res = await saveFeedbackSettingsAction(v);
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Feedback settings saved.");
    router.refresh();
  }

  const num = (k: "daysAfterDispatch" | "lookbackDays") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((p) => ({ ...p, [k]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }));

  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="fb-settings">
      <div className="flex items-center gap-2">
        <Settings2 aria-hidden className="size-4 text-muted-foreground" />
        <h2 id="fb-settings" className="text-sm font-semibold">
          Feedback settings
        </h2>
      </div>
      <div className="mt-3 flex items-start justify-between gap-4 rounded-lg border p-3">
        <div>
          <p className="text-sm font-medium">Show the feedback list</p>
          <p className="text-xs text-muted-foreground">Also the Dashboard tile.</p>
        </div>
        <Switch checked={v.enabled} onCheckedChange={(on) => setV((p) => ({ ...p, enabled: on }))} aria-label="Show the feedback list" />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fb-days">Days after the order went out</Label>
          <Input id="fb-days" type="number" inputMode="numeric" min={0} max={60} value={v.daysAfterDispatch} onChange={num("daysAfterDispatch")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fb-lookback">Only orders that went out in the last (days)</Label>
          <Input id="fb-lookback" type="number" inputMode="numeric" min={1} max={120} value={v.lookbackDays} onChange={num("lookbackDays")} />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        &ldquo;Went out&rdquo; is the day the order was marked Dispatched, or Fulfilled if it skipped Dispatched. Edit the
        message in Settings › Message templates.
      </p>
      <div className="mt-3 flex justify-end">
        <Button onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </section>
  );
}
