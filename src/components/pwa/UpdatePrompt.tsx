"use client";

/**
 * UpdatePrompt — "The app has been updated. Reload" after every deploy
 * (owner request, 29 Dec 2026). Mounted once in the root layout, so the
 * storefront, the Faridabad site and the admin app all get it.
 *
 * - Checks GET /api/version when the app comes back to the screen, on
 *   focus / back online, and every 5 minutes while visible (never more than
 *   once per 30 s). The first check waits a few seconds after load.
 * - Shows only when the live version differs from the one this tab was built
 *   from. "Not now" hides it until the NEXT deploy (no nagging).
 * - Reload = freshReload(): newest service worker, versioned caches dropped,
 *   then a full reload.
 * - Off on localhost unless the URL has ?updateTest=1 (QA).
 *
 * Placement follows the app's rule for fixed bottom bars: on phones it sits
 * above the tab bar, and above the cart bar when that is showing.
 */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { RefreshCw, Sparkles, XIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { APP_VERSION, UPDATE_DISMISSED_KEY, shouldPrompt } from "@/lib/app-version";
import { freshReload } from "@/lib/fresh-reload";

const POLL_MS = 5 * 60_000;
const MIN_GAP_MS = 30_000;
const FIRST_CHECK_MS = 4_000;

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(UPDATE_DISMISSED_KEY);
  } catch {
    return null;
  }
}

function enabledHere(): boolean {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) ||
    window.location.hostname.endsWith(".localhost");
  if (!local) return true;
  return new URLSearchParams(window.location.search).get("updateTest") === "1";
}

export function UpdatePrompt() {
  const [serverVersion, setServerVersion] = React.useState<string | null>(null);
  const [reloading, setReloading] = React.useState(false);
  // Read on the client only; nothing renders before a check answers, so the
  // server and first client render match either way.
  const [dismissed, setDismissed] = React.useState<string | null>(() =>
    typeof window === "undefined" ? null : readDismissed(),
  );
  const reduced = useReducedMotion();

  React.useEffect(() => {
    if (!enabledHere()) return;
    // QA on localhost: pretend this tab is an older build.
    const current =
      APP_VERSION === "dev" && new URLSearchParams(window.location.search).get("updateTest") === "1"
        ? "qa-old-build"
        : APP_VERSION;

    let last = 0;
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < MIN_GAP_MS) return;
      last = now;
      try {
        const res = await fetch(`/api/version?t=${now}`, { cache: "no-store", credentials: "omit" });
        if (!res.ok) return;
        const body = (await res.json()) as { version?: unknown };
        if (typeof body.version === "string" && shouldPrompt(current, body.version, null)) {
          setServerVersion(body.version);
        }
      } catch {
        /* offline or blocked: try again later */
      }
    };

    const first = window.setTimeout(check, FIRST_CHECK_MS);
    const poll = window.setInterval(check, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    // A page restored from the back/forward cache runs old code: check again.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        last = 0;
        window.setTimeout(check, 1_000);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    window.addEventListener("pageshow", onShow);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  const show = serverVersion !== null && dismissed !== serverVersion;

  const dismiss = () => {
    if (!serverVersion) return;
    try {
      window.localStorage.setItem(UPDATE_DISMISSED_KEY, serverVersion);
    } catch {
      /* private mode: hide for this visit only */
    }
    setDismissed(serverVersion);
  };

  const reload = () => {
    if (reloading) return;
    setReloading(true);
    void freshReload();
  };

  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          key="md-update"
          role="status"
          aria-live="polite"
          aria-labelledby="md-update-title"
          aria-describedby="md-update-body"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
          transition={reduced ? { duration: 0.12 } : { type: "spring", stiffness: 420, damping: 34 }}
          data-slot="update-prompt"
          className={cn(
            "fixed inset-x-3 z-[60] overflow-hidden rounded-2xl bg-card text-card-foreground shadow-[0_18px_50px_-18px_rgb(0_0_0/0.45)] ring-1 ring-foreground/10",
            // Phones: above the tab bar, and above the cart bar when it shows.
            "bottom-[calc(var(--md-tab-h,3.5rem)+0.75rem+env(safe-area-inset-bottom))]",
            "max-md:in-data-[cart-dock=on]:bottom-[calc(var(--md-tab-h,3.5rem)+4.5rem+env(safe-area-inset-bottom))]",
            // Desktop: a toast bottom-right.
            "md:inset-x-auto md:right-4 md:bottom-4 md:w-[24rem]",
          )}
        >
          {/* A thin brand gradient along the top edge. */}
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-primary via-emerald-400 to-primary"
          />
          <div className="p-3.5 pt-4">
            <div className="flex items-center gap-3">
              <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p id="md-update-title" className="font-heading text-[15px] leading-tight font-semibold tracking-tight">
                  New version available
                </p>
                <p id="md-update-body" className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                  The app has been updated.
                </p>
              </div>
            </div>
            {/* Actions on their own row: they fit the narrowest phones. */}
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={dismiss}
                className="inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <XIcon className="size-4" aria-hidden />
                Not now
              </button>
              <button
                type="button"
                onClick={reload}
                disabled={reloading}
                className="inline-flex h-10 min-w-28 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm outline-none transition-[background-color,transform] duration-150 hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-80"
              >
                <RefreshCw className={cn("size-4", reloading && "animate-spin")} aria-hidden />
                {reloading ? "Updating…" : "Reload"}
              </button>
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default UpdatePrompt;
