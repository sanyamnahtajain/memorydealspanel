"use client";

import * as React from "react";

import {
  deviceModelCatalogAction,
  type DeviceModelCatalog,
} from "@/server/actions/device-models";

/**
 * The model picker's data for a product, loaded ONCE and shared: reopening
 * the picker, or the cart's "Edit models" for the same product, is instant.
 * Kept 5 minutes (the master list rarely changes); a failed load is dropped
 * so Retry really retries.
 */

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; promise: Promise<DeviceModelCatalog> }>();

export function loadModelCatalog(productId: string, force = false): Promise<DeviceModelCatalog> {
  const hit = cache.get(productId);
  if (hit && !force && Date.now() - hit.at < TTL_MS) return hit.promise;
  const promise = deviceModelCatalogAction({ productId }).then((res) => {
    if (!res.ok) throw new Error(res.error);
    return res.data;
  });
  cache.set(productId, { at: Date.now(), promise });
  promise.catch(() => {
    if (cache.get(productId)?.promise === promise) cache.delete(productId);
  });
  return promise;
}

/** Warm the cache (e.g. on the first touch of the "Add models" button). */
export function prefetchModelCatalog(productId: string): void {
  loadModelCatalog(productId).catch(() => {});
}

/** Tests only. */
export function __resetModelCatalogCache(): void {
  cache.clear();
}

export type ModelCatalogState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; data: DeviceModelCatalog };

export function useModelCatalog(
  productId: string,
  enabled: boolean,
): ModelCatalogState & { retry: () => void } {
  const [state, setState] = React.useState<ModelCatalogState>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadModelCatalog(productId, attempt > 0)
      .then((data) => live && setState({ status: "ready", data }))
      .catch((e: unknown) =>
        live && setState({ status: "error", error: e instanceof Error ? e.message : "Could not load models." }),
      );
    return () => {
      live = false;
    };
  }, [productId, enabled, attempt]);

  const retry = React.useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, retry };
}
