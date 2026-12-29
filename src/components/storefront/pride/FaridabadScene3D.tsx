"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import { cn } from "@/lib/utils";
import { chooseSceneMode, type SceneMode } from "./scene3d/capability";

/**
 * Faridabad at dusk — a live 3D hero (procedural palace, Surajkund mela,
 * Badkhal Lake, metro, industry, skyline) with a static poster fallback.
 *
 * Loading rules (phones and the PWA first):
 * - The poster image is always rendered first, so nothing waits on WebGL and
 *   the page's LCP is the poster (or something else entirely).
 * - The 3D code (three.js + post-processing, its own chunk) is downloaded only
 *   when the block scrolls near the screen AND the device qualifies
 *   (WebGL, no reduced motion, no Save-Data, not a low-end phone).
 * - Rendering pauses when the block is off screen or the tab is hidden.
 */

const SceneCanvas = dynamic(() => import("./scene3d/FaridabadSceneCanvas"), { ssr: false, loading: () => null });

export const FARIDABAD_POSTER = "/brand/faridabad-3d-poster.webp";

function readSignals() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let webgl = false;
  try {
    const c = document.createElement("canvas");
    webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    webgl = false;
  }
  return {
    webgl,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    saveData: nav.connection?.saveData === true,
    deviceMemory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
  };
}

// Device signals don't change during a visit: read once, cache, and serve the
// same object (useSyncExternalStore needs a stable snapshot).
let cachedMode: SceneMode | null = null;
const subscribeNever = () => () => {};
const clientMode = () => (cachedMode ??= chooseSceneMode(readSignals()));
const serverMode = () => null;

export interface FaridabadScene3DProps {
  className?: string;
  /** Override the poster (e.g. a smaller crop). */
  poster?: string;
  /** Describes the picture for screen readers. */
  label?: string;
  /** QA: force a mode (?scene=poster|live in the dev page). */
  forceMode?: "poster" | "live";
}

export function FaridabadScene3D({
  className,
  poster = FARIDABAD_POSTER,
  label = "Faridabad at dusk: Raja Nahar Singh Palace, the Surajkund crafts mela, Badkhal Lake below the Aravalli hills, the metro, the factories and the city lights.",
  forceMode,
}: FaridabadScene3DProps) {
  const box = React.useRef<HTMLDivElement>(null);
  const decided = React.useSyncExternalStore(subscribeNever, clientMode, serverMode);
  const mode: SceneMode | null = React.useMemo(() => {
    if (!decided) return null;
    if (forceMode === "poster") return { kind: "poster", reason: "reduced-motion" };
    if (forceMode === "live" && decided.kind === "poster" && decided.reason !== "no-webgl") return { kind: "live", tier: "low", maxDpr: 1 };
    return decided;
  }, [decided, forceMode]);
  const [near, setNear] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const [pageVisible, setPageVisible] = React.useState(true);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setNear(true);
          setVisible(e.isIntersecting);
        }
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    const onVis = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const live = mode?.kind === "live" && near;

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      data-scene-state={mode === null ? "deciding" : mode.kind === "poster" ? `poster:${mode.reason}` : ready ? "live" : "loading"}
      className={cn("relative isolate overflow-hidden bg-[#1b2a4a]", className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative poster under the canvas; sized by the box */}
      <img
        src={poster}
        alt=""
        aria-hidden
        decoding="async"
        className={cn("absolute inset-0 size-full object-cover transition-opacity duration-700", ready ? "opacity-0" : "opacity-100")}
      />
      {live && mode?.kind === "live" ? (
        <div aria-hidden className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}>
          <SceneCanvas active={visible && pageVisible} tier={mode.tier} maxDpr={mode.maxDpr} onReady={() => setReady(true)} />
        </div>
      ) : null}
    </div>
  );
}
