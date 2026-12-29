"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, PencilLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useIsMobile } from "@/components/common/use-is-mobile";
import { shopNamesSchema } from "@/lib/schemas/customer";
import { updateShopNamesAction } from "@/server/actions/customers-profile";
import { cn } from "@/lib/utils";

type Field = "contactName" | "businessName";

/**
 * Account › Edit details (Raghav, 29 Dec): the shop changes its own name and
 * shop name, saved at once. The mobile number is shown but locked — it is the
 * login, so the team changes it on request. Bottom sheet on phones (fields
 * scroll, Save pinned above the keyboard), dialog on desktop.
 */
export function EditDetailsSheet({
  initial,
}: {
  initial: { contactName: string; businessName: string; phone: string };
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);

  const trigger = (
    <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="shrink-0">
      <PencilLine className="size-4" aria-hidden /> Edit details
    </Button>
  );

  const title = "Edit details";
  const description = "Change your name or your shop's name. Saved straight away.";

  if (isMobile) {
    return (
      <>
        {trigger}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" showCloseButton>
            <SheetHeader className="pb-2">
              <SheetTitle>{title}</SheetTitle>
              <SheetDescription>{description}</SheetDescription>
            </SheetHeader>
            {open ? <DetailsForm initial={initial} inSheet onDone={() => setOpen(false)} /> : null}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <>
      {trigger}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {open ? <DetailsForm initial={initial} inSheet={false} onDone={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DetailsForm({
  initial,
  inSheet,
  onDone,
}: {
  initial: { contactName: string; businessName: string; phone: string };
  inSheet: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState({ contactName: initial.contactName, businessName: initial.businessName });
  const [errors, setErrors] = React.useState<Partial<Record<Field, string>>>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const set = (k: Field, v: string) => {
    setValues((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((p) => ({ ...p, [k]: undefined }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const parsed = shopNamesSchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as Field | undefined;
        if (k && !next[k]) next[k] = issue.message;
      }
      setErrors(next);
      const first = Object.keys(next)[0];
      if (first) document.getElementById(`acct-${first}`)?.focus();
      return;
    }
    setSaving(true);
    setServerError(null);
    const res = await updateShopNamesAction(parsed.data);
    setSaving(false);
    if (!res.ok) {
      setServerError(res.error);
      return;
    }
    toast.success("Details saved.");
    onDone();
    router.refresh();
  }

  const field = (k: Field, label: string, autoComplete: string, maxLength: number) => (
    <div className="space-y-1.5">
      <Label htmlFor={`acct-${k}`}>{label}</Label>
      <Input
        id={`acct-${k}`}
        value={values[k]}
        onChange={(e) => set(k, e.target.value)}
        autoComplete={autoComplete}
        maxLength={maxLength}
        aria-invalid={Boolean(errors[k]) || undefined}
        aria-describedby={errors[k] ? `acct-${k}-err` : undefined}
      />
      {errors[k] ? (
        <p id={`acct-${k}-err`} className="text-xs text-destructive">
          {errors[k]}
        </p>
      ) : null}
    </div>
  );

  const fields = (
    <div className="flex flex-col gap-3">
      {field("contactName", "Your name", "name", 80)}
      {field("businessName", "Shop name", "organization", 120)}
      <div className="space-y-1.5">
        <Label htmlFor="acct-phone">Mobile number</Label>
        <Input id="acct-phone" value={initial.phone} readOnly disabled aria-describedby="acct-phone-hint" />
        <p id="acct-phone-hint" className="text-xs text-muted-foreground">
          To change your mobile number, message us on WhatsApp.
        </p>
      </div>
    </div>
  );

  const actions = (
    <>
      {serverError ? (
        <p role="alert" className="mb-2 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {serverError}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={saving} className="w-full">
        {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
        {saving ? "Saving…" : "Save details"}
      </Button>
    </>
  );

  return (
    <form onSubmit={submit} noValidate className={cn("flex flex-col", inSheet ? "min-h-0 flex-1" : "gap-4")}>
      {inSheet ? <SheetBody className="pt-1">{fields}</SheetBody> : fields}
      {inSheet ? <SheetFooter>{actions}</SheetFooter> : <div>{actions}</div>}
    </form>
  );
}
