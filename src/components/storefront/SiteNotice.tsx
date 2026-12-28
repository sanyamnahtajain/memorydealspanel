import { cn } from "@/lib/utils";

/**
 * A site's own notice to its shops (Settings › Sites › "Notice for this
 * site's shops"), e.g. Faridabad: "Prices are shown without GST; a GST
 * invoice costs about 3–5% more." Shown on product pages and in the cart,
 * only to that site's shops. Plain text; the admin's line breaks are kept.
 */
export function SiteNotice({ text, className }: { text: string; className?: string }) {
  return (
    <section
      aria-label="Notice"
      className={cn(
        "flex items-start gap-3 rounded-2xl border border-amber-500/25 bg-amber-50 p-4 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100 sm:p-5",
        className,
      )}
    >
      <NoticeGlyph className="mt-0.5 size-9 shrink-0" />
      <p className="min-w-0 text-sm leading-relaxed whitespace-pre-line">{text}</p>
    </section>
  );
}

/** Receipt with a percent mark: "this is about the bill / tax". */
function NoticeGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={className}>
      <circle cx="20" cy="20" r="20" className="fill-amber-500/15" />
      <path
        d="M13 10.5h14a1 1 0 0 1 1 1V29l-2.5-1.6L23 29l-2.5-1.6L18 29l-2.5-1.6L13 29V11.5a1 1 0 0 1 1-1Z"
        className="fill-white stroke-amber-600 dark:fill-amber-950"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m16.5 22 7-7" className="stroke-amber-600" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="17" cy="15.5" r="1.6" className="fill-amber-600" />
      <circle cx="23" cy="21.5" r="1.6" className="fill-amber-600" />
    </svg>
  );
}
