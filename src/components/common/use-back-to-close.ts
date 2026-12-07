"use client";

import * as React from "react";

let seq = 0;

/**
 * Phone back button / back gesture closes the open sheet instead of leaving
 * the page — what people expect in an installed app (PWA).
 *
 * While `open`, one history entry is pushed (same URL; Next's router copies
 * its own state into it, so popping it is a no-op navigation, not a reload).
 * Back pops it → `onClose`. Closed any other way (Done, Esc, tap outside) →
 * the entry is removed again, so history never fills with dead steps.
 *
 * The push is deferred one tick so React's dev double-effect never leaves a
 * stray entry behind.
 */
export function useBackToClose(open: boolean, onClose: () => void): void {
  const closeRef = React.useRef(onClose);
  React.useEffect(() => {
    closeRef.current = onClose;
  });

  React.useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const id = ++seq;
    let pushed = false;
    const timer = window.setTimeout(() => {
      window.history.pushState({ mdOverlay: id }, "");
      pushed = true;
    }, 0);
    function onPop() {
      // Our entry was popped (we're no longer on it) → close.
      if (pushed && window.history.state?.mdOverlay !== id) {
        pushed = false;
        closeRef.current();
      }
    }
    window.addEventListener("popstate", onPop);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
      // Closed another way and still on our entry: step back off it. (If the
      // page navigated meanwhile, the current entry isn't ours — leave it.)
      if (pushed && window.history.state?.mdOverlay === id) window.history.back();
    };
  }, [open]);
}
