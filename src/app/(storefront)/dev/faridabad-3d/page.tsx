import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FaridabadScene3D } from "@/components/storefront/pride/FaridabadScene3D";

/**
 * DEV ONLY — preview of the Faridabad 3D hero before it is placed on a real
 * page. Not available in production builds.
 */
export const metadata: Metadata = { title: "Faridabad 3D (dev)", robots: { index: false } };

export default async function FaridabadSceneDevPage({ searchParams }: { searchParams: Promise<{ scene?: string; bare?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const force = sp.scene === "poster" || sp.scene === "live" ? sp.scene : undefined;
  if (sp.bare === "1") {
    // Full-bleed, for rendering the poster frame.
    return <FaridabadScene3D forceMode={force} className="fixed inset-0 z-[100]" />;
  }
  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 pb-[calc(var(--md-tab-h,4rem)+2rem)]">
      <section className="space-y-3">
        <h1 className="font-heading text-2xl font-semibold">Faridabad at dusk (3D)</h1>
        <FaridabadScene3D forceMode={force} className="aspect-[16/9] w-full rounded-2xl" />
      </section>
      <section className="grid gap-6 md:grid-cols-[1.2fr_1fr] md:items-center">
        <FaridabadScene3D forceMode={force} className="aspect-[4/3] w-full rounded-3xl ring-1 ring-white/10 shadow-2xl" />
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">Your local store</p>
          <h2 className="font-heading text-3xl font-semibold">Welcome, Faridabad</h2>
          <p className="text-muted-foreground">Hero card layout preview.</p>
        </div>
      </section>
    </main>
  );
}
