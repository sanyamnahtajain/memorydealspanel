"use client";

import * as React from "react";

import type { MyHistory } from "@/lib/my-history";
import { CONTEXT_SLICES } from "@/lib/viewer-context";
import {
  getViewerContext,
  needSlice,
  subscribe,
} from "@/components/storefront/viewer-context-client";

/**
 * The signed-in customer's own history (lib/my-history), from the shared
 * per-viewer request — asked for only by the surfaces that show it, so other
 * pages never pay for it. `null` until it arrives (render nothing meanwhile).
 */
export function useMyHistory(): MyHistory | null {
  const [history, setHistory] = React.useState<MyHistory | null>(() => getViewerContext().history);
  React.useEffect(() => {
    const update = () => setHistory(getViewerContext().history);
    const unsubscribe = subscribe(update);
    needSlice(CONTEXT_SLICES.history);
    update();
    return unsubscribe;
  }, []);
  return history;
}
