import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, PlayCircle } from "lucide-react";

import { APP_NAME } from "@/lib/constants";
import { warrantyPageIsLive } from "@/lib/warranty";
import { StorefrontShell } from "@/components/shell/StorefrontShell";
import { FadeUp } from "@/components/motion/primitives";
import { WarrantyArt } from "@/components/storefront/warranty/WarrantyArt";
import { getWarrantyPageCached } from "@/server/services/store-settings";
import { listReelsByIds } from "@/server/services/reels";

/**
 * Warranty & replacement — written by the team in admin › Settings ›
 * Warranty page (intro, numbered steps, chosen Reels). 404 while switched off
 * or empty, so a half-written page never reaches shops.
 */
export async function generateMetadata(): Promise<Metadata> {
  const page = await getWarrantyPageCached();
  return {
    title: `${page.title} — ${APP_NAME}`,
    description: page.intro.slice(0, 160) || `How replacement works at ${APP_NAME}.`,
  };
}

export const revalidate = 300;

export default async function WarrantyPage() {
  const page = await getWarrantyPageCached();
  if (!warrantyPageIsLive(page)) notFound();
  const videos = await listReelsByIds(page.reelIds);

  return (
    <StorefrontShell>
      <FadeUp>
        <article className="mx-auto max-w-4xl space-y-8 py-4 md:space-y-10 md:py-8">
          {/* Hero */}
          <header className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-5 md:p-8">
            <div className="flex flex-col-reverse items-start gap-4 md:flex-row md:items-center md:gap-8">
              <div className="min-w-0 flex-1">
                <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground md:text-4xl">{page.title}</h1>
                {page.intro ? (
                  <p className="mt-3 whitespace-pre-line text-[0.95rem] leading-relaxed text-foreground/80 md:text-lg">{page.intro}</p>
                ) : null}
                {videos.length > 0 ? (
                  <a href="#videos" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90">
                    <PlayCircle aria-hidden className="size-4" /> Watch the videos
                  </a>
                ) : null}
              </div>
              <WarrantyArt className="size-24 shrink-0 md:size-40" />
            </div>
          </header>

          {/* Steps */}
          {page.steps.length > 0 ? (
            <section aria-labelledby="wp-steps" className="space-y-4">
              <h2 id="wp-steps" className="font-heading text-xl font-semibold text-foreground">How it works</h2>
              <ol className="relative space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
                {page.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 rounded-xl border bg-card p-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                    <div className="min-w-0">
                      <h3 className="font-medium text-foreground">{step.heading}</h3>
                      {step.body ? (
                        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {/* Videos */}
          {videos.length > 0 ? (
            <section id="videos" aria-labelledby="wp-videos" className="scroll-mt-20 space-y-4">
              <h2 id="wp-videos" className="font-heading text-xl font-semibold text-foreground">Watch how it works</h2>
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
                {videos.map((v) => (
                  <li key={v.id} className="overflow-hidden rounded-xl border bg-card">
                    <video
                      className="aspect-[9/16] w-full bg-black object-cover"
                      src={v.videoUrl}
                      poster={v.posterUrl ?? undefined}
                      controls
                      playsInline
                      preload="none"
                    />
                    {v.caption ? <p className="line-clamp-3 p-2.5 text-xs leading-snug text-foreground/80 md:text-sm">{v.caption}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Help */}
          <section className="flex flex-col items-start gap-3 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              <MessageCircle aria-hidden className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-foreground">Still have a question?</p>
              <p className="text-sm text-muted-foreground">Send us a message and the team will help with your replacement.</p>
            </div>
            <Link href="/contact" className="inline-flex h-10 items-center rounded-lg border px-4 text-sm font-medium hover:bg-muted">
              Contact us
            </Link>
          </section>
        </article>
      </FadeUp>
    </StorefrontShell>
  );
}
