import { z } from "zod";

import { objectIdSchema } from "@/lib/schemas/shared";

/**
 * Warranty & replacement page (owner ask, 29 Dec): Raghav's replacement videos
 * plus a short written guide, on one page shops can open from any product.
 *
 * Everything on it — the switch, title, intro, the numbered steps and which
 * Reels play — is edited in admin › Settings › Warranty page, so a policy
 * change or a new video needs no release. Nothing about the shop's terms
 * lives in code: the page ships OFF with empty text, and the team fills it.
 */
export const WARRANTY_TITLE_MAX = 80;
export const WARRANTY_INTRO_MAX = 600;
export const WARRANTY_STEP_HEADING_MAX = 80;
export const WARRANTY_STEP_BODY_MAX = 1_200;
export const WARRANTY_MAX_STEPS = 8;
export const WARRANTY_MAX_VIDEOS = 6;

const text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim())
    .pipe(z.string().max(max, `Keep it under ${max} characters`));

export const warrantyStepSchema = z.object({
  heading: text(WARRANTY_STEP_HEADING_MAX).pipe(z.string().min(1, "Each step needs a heading")),
  body: text(WARRANTY_STEP_BODY_MAX),
});

export const warrantyPageSchema = z.object({
  enabled: z.boolean(),
  title: text(WARRANTY_TITLE_MAX).pipe(z.string().min(1, "Add a title")),
  intro: text(WARRANTY_INTRO_MAX),
  steps: z.array(warrantyStepSchema).max(WARRANTY_MAX_STEPS, `Up to ${WARRANTY_MAX_STEPS} steps`),
  /** Reel ids, in the order they play on the page. */
  reelIds: z
    .array(objectIdSchema)
    .max(WARRANTY_MAX_VIDEOS, `Up to ${WARRANTY_MAX_VIDEOS} videos`)
    .transform((ids) => [...new Set(ids)]),
  /** Show the "Warranty and replacement" row on every product page. */
  showOnProduct: z.boolean(),
});

export type WarrantyPage = z.infer<typeof warrantyPageSchema>;
export type WarrantyStep = z.infer<typeof warrantyStepSchema>;

export const DEFAULT_WARRANTY_PAGE: WarrantyPage = {
  enabled: false,
  title: "Warranty and replacement",
  intro: "",
  steps: [],
  reelIds: [],
  showOnProduct: true,
};

/** Stored JSON → settings; anything unreadable falls back to the (off) default. */
export function parseWarrantyPage(raw: unknown): WarrantyPage {
  if (!raw || typeof raw !== "object") return DEFAULT_WARRANTY_PAGE;
  const p = warrantyPageSchema.safeParse({ ...DEFAULT_WARRANTY_PAGE, ...(raw as object) });
  return p.success ? p.data : DEFAULT_WARRANTY_PAGE;
}

/** The page is worth showing only when it is on and has something in it. */
export function warrantyPageIsLive(page: WarrantyPage): boolean {
  return page.enabled && (page.intro.length > 0 || page.steps.length > 0 || page.reelIds.length > 0);
}
