import { z } from "zod";

/**
 * Popular searches (owner request, 28 Dec): words the team picks — "Airpods",
 * a model number, a brand — shown as tap-to-search chips when the search box
 * opens, above the category chips. Edited in admin › Settings › Search, so a
 * new season's hot product needs no code change.
 */
export const MAX_POPULAR = 12;
export const POPULAR_MAX_LEN = 40;

export const popularSearchesSchema = z.object({
  terms: z
    .array(z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(POPULAR_MAX_LEN)))
    .max(MAX_POPULAR, `Up to ${MAX_POPULAR} popular searches`)
    .transform((list) => {
      const seen = new Set<string>();
      return list.filter((t) => {
        const k = t.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }),
});

export type PopularSearches = z.infer<typeof popularSearchesSchema>;

export function parsePopularSearches(raw: unknown): PopularSearches {
  const p = popularSearchesSchema.safeParse(raw ?? { terms: [] });
  return p.success ? p.data : { terms: [] };
}
