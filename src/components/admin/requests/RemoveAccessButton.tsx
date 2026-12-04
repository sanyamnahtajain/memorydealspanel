"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban as BanIcon } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { revokeAccessAction } from "@/server/actions/access";

/** One-tap reasons — the ones the owner actually uses. */
export const REMOVE_REASONS = ["Payment pending", "Not ordering", "Owner's decision"] as const;

/**
 * "Remove access" right where the admin is looking (owner request: a shop
 * that ordered but has not paid in 7 days). Asks why — the reason is saved
 * on the access record, shown to the admin when the shop asks again, and to
 * the shop itself ("Your prices are paused — Payment pending").
 *
 * Prices close immediately; the shop stays signed in (identity ≠ access).
 */
export function RemoveAccessButton({
  customerId,
  businessName,
  size = "sm",
  className,
  onDone,
  disabled,
}: {
  customerId: string;
  businessName: string;
  size?: "sm" | "default";
  className?: string;
  /** After a successful removal (e.g. a modal re-reads its profile). */
  onDone?: () => void;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<string>(REMOVE_REASONS[0]);
  const [busy, startTransition] = React.useTransition();

  function confirm() {
    startTransition(async () => {
      const res = await revokeAccessAction({ customerId, reason: reason.trim() || undefined });
      if (!res.ok) {
        toast.error(`Couldn't remove access for ${businessName}`, { description: res.error });
        return;
      }
      toast.success(`Prices closed for ${businessName}`, {
        description: reason.trim() ? `Reason: ${reason.trim()}` : undefined,
      });
      setOpen(false);
      router.refresh();
      onDone?.();
    });
  }

  return (
    <>
      <Button
        size={size}
        variant="outline"
        className={cn("border-destructive/40 text-destructive hover:bg-destructive/10", className)}
        disabled={disabled}
        onClick={() => {
          setReason(REMOVE_REASONS[0]);
          setOpen(true);
        }}
      >
        <BanIcon aria-hidden /> Remove access
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Remove access for {businessName}?</DialogTitle>
            <DialogDescription>
              Prices close right away. The shop stays signed in and sees why. They can ask again later — you
              will see this reason on their request.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Why?</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick reasons">
              {REMOVE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    reason === r
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-border text-muted-foreground hover:bg-accent",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
            <label htmlFor={`remove-reason-${customerId}`} className="sr-only">
              Reason
            </label>
            <input
              id={`remove-reason-${customerId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              placeholder="Reason (shown to the shop)"
              className="h-10 w-full rounded-lg border border-input bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={confirm}
              loading={busy}
            >
              <BanIcon aria-hidden /> Remove access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
