import { cachesToClear } from "@/lib/app-version";

/**
 * Reload into the newest deploy with nothing stale left behind:
 *   1. ask the service worker to fetch its latest script,
 *   2. activate a waiting worker straight away (SKIP_WAITING),
 *   3. drop our versioned caches (pages, app shell) — NOT the artwork cache,
 *      which is immutable and would only cost a re-download of every photo,
 *   4. reload.
 * Every step is best-effort and time-boxed: the reload always happens.
 */
export async function freshReload(): Promise<void> {
  const within = <T,>(p: Promise<T>, ms: number) =>
    Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

  try {
    if ("serviceWorker" in navigator) {
      const reg = await within(navigator.serviceWorker.getRegistration(), 1500);
      if (reg) {
        await within(reg.update().catch(() => undefined), 3000);
        const waiting = reg.waiting ?? reg.installing;
        if (waiting) {
          const switched = new Promise<void>((resolve) =>
            navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }),
          );
          waiting.postMessage({ type: "SKIP_WAITING" });
          await within(switched, 2500);
        }
      }
    }
  } catch {
    /* fall through to the reload */
  }

  try {
    if ("caches" in window) {
      const keys = await within(caches.keys(), 1500);
      if (keys) await within(Promise.all(cachesToClear(keys).map((k) => caches.delete(k))), 2000);
    }
  } catch {
    /* fall through to the reload */
  }

  window.location.reload();
}
