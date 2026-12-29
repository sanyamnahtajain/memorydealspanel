import { ArrowRight, Store } from "lucide-react";

import { WrongSiteSignOut } from "@/components/storefront/WrongSiteSignOut";

/**
 * Shown INSTEAD of the storefront when a signed-in shop opens a site that is
 * not its own (Raghav, 26 Dec: a Faridabad shop only uses the Faridabad site;
 * on the main site it is pointed there, so two rate lists never get mixed up).
 * Prices follow the shop anyway; this keeps each shop on its own address.
 */
export function WrongSiteNotice({ href, siteLabel }: { href: string; siteLabel: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Store className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-lg font-semibold">Your shop uses another site</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your account and rates are on <span className="font-medium text-foreground">{siteLabel}</span>. Open it there
          to see your prices and place orders.
        </p>
        <a
          href={href}
          className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Go to {siteLabel}
          <ArrowRight className="size-4" aria-hidden />
        </a>
        <WrongSiteSignOut />
      </div>
    </main>
  );
}
