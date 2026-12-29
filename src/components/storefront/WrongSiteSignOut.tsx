"use client";

import * as React from "react";
import { Loader2Icon, LogOut } from "lucide-react";

import { logout } from "@/server/auth/actions";

/**
 * On a site that is not the shop's own: sign out HERE (the session cookie is
 * per address, so the other site stays signed in) and reload this address, so
 * its shop-code wall / sign-in shows. Staff use it to register their personal
 * number on Faridabad while their firm number stays on the main site.
 */
export function WrongSiteSignOut() {
  const [pending, setPending] = React.useState(false);
  return (
    <div className="mt-4 border-t pt-4">
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          try {
            await logout();
          } finally {
            // Full load: the proxy decides the wall per request.
            window.location.assign("/");
          }
        }}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
      >
        {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : <LogOut className="size-4" aria-hidden />}
        {pending ? "Signing out…" : "Sign out and use another number"}
      </button>
      <p className="mt-2 text-xs text-muted-foreground">
        Use this to sign in or register with a different mobile number on this site.
      </p>
    </div>
  );
}
