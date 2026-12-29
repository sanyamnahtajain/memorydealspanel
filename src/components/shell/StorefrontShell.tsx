"use client"

import * as React from "react"
import { NoticeMarquee } from "@/components/storefront/NoticeMarquee";
import Link from "next/link"
import { usePathname } from "next/navigation"
import { CircleUserRound, Clapperboard, Search } from "lucide-react"
import { motion, useReducedMotion, type Transition } from "motion/react"

import { cn } from "@/lib/utils"
import { Tooltip } from "@/components/ui/tooltip"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { TabBadge } from "@/components/shell/TabBadge"
import { Logo } from "@/components/brand/Logo"
import { useReelsAvailable } from "@/components/storefront/reels/ReelsAvailability"
import { IndependenceBadge } from "@/components/brand/IndependenceBadge"
import { Snowfall } from "@/components/seasonal/Snowfall"
import { SantaParade } from "@/components/seasonal/SantaParade"
import { FairyLights, FairyLightsRoom, SnowDrift } from "@/components/seasonal/WinterDecor"
import { StorefrontFooter } from "@/components/shell/StorefrontFooter"
import { AccessStatusBanner } from "@/components/access/AccessStatusBanner"
import { TrustStrip } from "@/components/access/TrustStrip"
import { SlabyPromoCard } from "@/components/slaby/SlabyPromoCard"
import {
  getViewerContext,
  needSlice,
  subscribe as subscribeViewerContext,
} from "@/components/storefront/viewer-context-client"
import { CONTEXT_SLICES } from "@/lib/viewer-context"
import { SlabyBand } from "@/components/slaby/SlabyBand"
import { WishlistBadge } from "@/components/storefront/wishlist/WishlistBadge"
import { CartBadge } from "@/components/storefront/cart/CartBadge"
import { CartDock } from "@/components/storefront/cart/CartDock"
import { HeaderSearchBar } from "@/components/shell/HeaderSearchBar"
import { SearchOverlay } from "@/components/storefront/SearchOverlay"
import { PullToRefresh } from "@/components/pwa/PullToRefresh"
import { hapticTap } from "@/lib/haptics"
import { NotifyGate } from "@/components/notify/NotifyGate"
import { searchCategoryChips, searchPopularTerms } from "@/components/storefront/search/actions"
import type { CategoryChip } from "@/components/storefront/search/types"
import {
  isNavItemActive,
  storefrontNav,
  type NavBadges,
} from "@/components/shell/nav"

const SNAPPY_SPRING: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 38,
  mass: 0.7,
}

/**
 * Layout metrics the rest of the storefront can size against. They are set
 * as inline CSS custom properties on the shell's root wrapper, so any
 * descendant (the reels feed, a sticky purchase bar, a bottom sheet) can read
 * them with `var(--md-tab-h)` / `var(--md-header-h)` instead of hard-coding
 * the numbers.
 *
 *  --md-tab-h     Height of the FIXED mobile bottom tab bar, EXCLUDING the
 *                 safe-area inset. Anything that must sit above the bar on a
 *                 phone uses `bottom: calc(var(--md-tab-h) + env(safe-area-inset-bottom))`.
 *                 The bar is `md:hidden`, so treat it as 0 on md+ yourself.
 *  --md-header-h  Height of the sticky header's top row on a phone (it never
 *                 changes height on scroll), EXCLUDING the safe-area-top inset,
 *                 the optional notice marquee and the phone search row.
 *
 * Keep these in step with the `h-14` / `min-h-14` classes below.
 */
export const SHELL_METRICS = {
  tabBarHeight: "3.5rem",
  condensedHeaderHeight: "3.5rem",
} as const

const SHELL_STYLE = {
  "--md-tab-h": SHELL_METRICS.tabBarHeight,
  "--md-header-h": SHELL_METRICS.condensedHeaderHeight,
} as React.CSSProperties

/** Shared look for every round icon button in the header action cluster. */
const HEADER_ICON =
  "relative inline-flex size-11 shrink-0 items-center md:size-10 justify-center rounded-full outline-none transition-[background-color,color,transform] duration-150 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-90"
const HEADER_ICON_ACTIVE = "bg-muted text-foreground"
const HEADER_ICON_IDLE = "text-foreground/70 hover:text-foreground"

function isReelsPath(pathname: string): boolean {
  return pathname === "/reels" || pathname.startsWith("/reels/")
}

/** Active-route check for a storefront destination, looked up by href (never by index). */
function isHrefActive(href: string, pathname: string): boolean {
  const item = storefrontNav.find((entry) => entry.href === href)
  return item ? isNavItemActive(item, pathname) : false
}

export interface StorefrontShellProps {
  /** Optional scrolling notice rendered ABOVE the header (NoticeMarquee). */
  topNotice?: string;
  children: React.ReactNode
  /** Badge counts keyed by nav href, e.g. `{ "/account": 1 }`. */
  badges?: NavBadges
  /**
   * Saved-products count for the current customer, resolved server-side and
   * threaded in so the header/tab Wishlist badge paints correctly on first
   * render. Undefined for anon (the heart entry point still links to the
   * wishlist page, which itself gates on login). Carries NO price.
   */
  wishlistCount?: number
  /**
   * Whether to show the Wishlist entry point at all. Defaults to true. Pass
   * false on surfaces where it's redundant (e.g. the wishlist page itself may
   * still show it — kept simple: always shown unless a page opts out).
   */
  showWishlist?: boolean
  /**
   * Cart item-count (sum of units) for the current APPROVED customer, resolved
   * server-side and threaded in so the header CartBadge paints correctly on
   * first render. UNDEFINED means "no cart entry point" — anon, admin, and
   * non-approved customers cannot cart, so the badge is not rendered for them.
   * Carries NO price.
   */
  cartCount?: number
}

/**
 * Storefront app shell (light surface).
 *
 * - Sticky header that condenses on scroll (logo + search / reels / account
 *   actions). Desktop adds inline nav pills with a sliding active indicator.
 * - Mobile: fixed bottom tab bar (exactly the 5 `storefrontNav` items) with a
 *   spring-animated active pill. Reels is an icon in the header, NOT a tab.
 * - Safe-area padding on both the header and the tab bar.
 * - Publishes `--md-tab-h` / `--md-header-h` (see SHELL_METRICS).
 */
export function StorefrontShell({
  children,
  badges,
  wishlistCount,
  showWishlist = true,
  cartCount: serverCartCount,
  topNotice,
}: StorefrontShellProps) {
  const pathname = usePathname()
  const reducedMotion = useReducedMotion()
  const spring: Transition = reducedMotion ? { duration: 0 } : SNAPPY_SPRING
  const [condensed, setCondensed] = React.useState(false)

  // Cached pages (home) render without a cart count — the shell asks for it
  // client-side, so the header cart and the "View cart" bar still appear for
  // a signed-in buyer. Pages that pass a server count skip the request.
  const contextCartCount = React.useSyncExternalStore(
    subscribeViewerContext,
    () => getViewerContext().cartCount,
    () => null,
  )
  React.useEffect(() => {
    if (serverCartCount === undefined) needSlice(CONTEXT_SLICES.cartCount)
  }, [serverCartCount])
  const cartCount = serverCartCount ?? contextCartCount ?? undefined

  // Full-screen search overlay, opened from the header search button. Category
  // chips are fetched lazily on first open (they carry no pricing) and cached.
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState("")
  const [searchCategories, setSearchCategories] = React.useState<CategoryChip[]>([])
  const [searchPopular, setSearchPopular] = React.useState<string[]>([])
  const chipsLoaded = React.useRef(false)

  const openSearch = React.useCallback(() => {
    // On a results page, start from the words already searched.
    setSearchQuery(
      window.location.pathname.startsWith("/search")
        ? (new URLSearchParams(window.location.search).get("q") ?? "")
        : ""
    )
    setSearchOpen(true)
    if (chipsLoaded.current) return
    chipsLoaded.current = true
    searchCategoryChips()
      .then(setSearchCategories)
      .catch(() => {
        // Non-fatal: the overlay still works without chips. Allow a retry.
        chipsLoaded.current = false
      })
    searchPopularTerms()
      .then(setSearchPopular)
      .catch(() => {
        // Non-fatal, like the category chips.
      })
  }, [])

  React.useEffect(() => {
    let ticking = false
    const onScroll = () => {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(() => {
        setCondensed(window.scrollY > 24)
        ticking = false
      })
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  // Desktop affordance: ⌘K / Ctrl+K opens search from anywhere on the page.
  // Ignored while typing in a field so it never hijacks a form.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return
      if (e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return
      e.preventDefault()
      openSearch()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [openSearch])

  const reelsActive = isReelsPath(pathname)
  const reelsAvailable = useReelsAvailable()
  // Blinkit's persistent phone search bar — everywhere but the immersive
  // reels feed and the search page itself (it has its own big input).
  const showSearchBar = !reelsActive && !pathname.startsWith("/search")

  return (
    <div
      // `isolate`: the shell is its own stacking layer, so the seasonal
      // snowfall (-z-10 inside it) paints above the page background but
      // UNDER every card, price and button.
      className="isolate flex min-h-dvh flex-col bg-background text-foreground"
      style={SHELL_STYLE}
      data-shell="storefront"
    >
      <Snowfall />
      <SantaParade />
      {topNotice ? <NoticeMarquee text={topNotice} /> : null}
      {/* ——— Sticky condensing header ——— */}
      <header
        className={cn(
          // Solid, not see-through + blur: easier to read over busy product
          // photos and much cheaper to scroll on low-end phones.
          "sticky top-0 z-40 bg-background pt-[env(safe-area-inset-top)] transition-shadow duration-200",
          condensed ? "shadow-[0_1px_0_0_var(--border)]" : "shadow-none"
        )}
      >
        <div
          className={cn(
            // ONE height, always: a header that shrinks on scroll moves the page
            // under the finger, and the browser's scroll anchoring pushes back —
            // the jitter at the top of every page. Scrolling only adds a shadow.
            "mx-auto flex h-14 w-full max-w-6xl items-center gap-1 px-4 md:h-16 md:px-6"
          )}
        >
          <Link
            href="/"
            // min-w-0: on 320–360px phones the name truncates instead of pushing
            // the right-hand icons past the screen edge (page 365px wide).
            className="-ml-1 flex min-h-11 min-w-0 items-center rounded-lg px-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.97]"
            aria-label="The Memory Deals home"
          >
            <Logo
              size={32}
              withWordmark
              wordmarkClassName="hidden text-base text-foreground sm:inline"
            />
            {/* Phones: Blinkit's two-line title beside the mark — the shop's
                name in bold, what it is underneath. */}
            <span className="ml-2 flex min-w-0 flex-col leading-tight sm:hidden">
              <span className="truncate text-[15px] font-bold tracking-tight text-foreground">The Memory Deals</span>
              <span className="truncate text-[11px] text-muted-foreground">
                Wholesale mobile accessories
              </span>
            </span>
          </Link>

          {/* Seasonal: compact animated tricolor beside the logo (self-gated
              to the Independence Day window; renders nothing otherwise). */}
          <IndependenceBadge className="ml-1.5" />

          {/* Desktop top nav (replaces bottom tabs). Account is intentionally
              omitted here — it's the person icon in the right-hand cluster on
              desktop (and a bottom tab on mobile), so listing it as a pill too
              would be a duplicate link. */}
          <nav aria-label="Primary" className="ml-6 hidden md:block">
            <ul className="flex items-center gap-0.5">
              {storefrontNav
                .filter((item) => item.href !== "/account")
                .map((item) => {
                const active = isNavItemActive(item, pathname)
                const count = badges?.[item.href]
                return (
                  <li key={item.href} className="relative">
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex min-h-10 items-center rounded-full px-4 text-sm font-medium outline-none transition-colors duration-200 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.97]",
                        active
                          ? "text-primary"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="storefront-desktop-active"
                          transition={spring}
                          className="absolute inset-x-0 inset-y-0.5 rounded-full bg-primary/10"
                          aria-hidden
                        />
                      )}
                      <span className="relative z-10">
                        {item.label}
                        <TabBadge
                          count={count}
                          label={`${item.label} updates`}
                          className="-top-1.5 -right-4"
                        />
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>

          {/* Action cluster — every button is a round target, 44px on phones
              (size-11) and size-10 from md, with a
              hover surface. Order: theme (sm+), search, reels, wishlist,
              cart, account. */}
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <ThemeToggle variant="compact" className="mr-1 hidden sm:inline-flex" />
            <Tooltip content="Search (⌘K)">
              <button
                type="button"
                onClick={openSearch}
                aria-label="Search"
                aria-haspopup="dialog"
                aria-expanded={searchOpen}
                className={cn(
                  HEADER_ICON,
                  // Phones get the full-width search bar below instead.
                  showSearchBar && "hidden md:inline-flex",
                  searchOpen || isHrefActive("/search", pathname)
                    ? HEADER_ICON_ACTIVE
                    : HEADER_ICON_IDLE,
                )}
              >
                <Search className="size-5" aria-hidden />
              </button>
            </Tooltip>
            {/* Reels entry point — an icon on ALL widths (it is not one of the
                five bottom tabs). Hidden until the owner has at least one live
                reel (decided server-side in the storefront layout), so nobody
                is sent to an empty feed. */}
            {reelsAvailable ? (
              <HeaderIconLink href="/reels" label="Reels" active={reelsActive}>
                <Clapperboard className="size-5" aria-hidden />
              </HeaderIconLink>
            ) : null}
            {showWishlist ? (
              <WishlistBadge
                initialCount={wishlistCount}
                className={cn(
                  "size-11 transition-[background-color,color,transform] active:scale-90 md:size-10",
                  pathname.startsWith("/account/wishlist") && HEADER_ICON_ACTIVE,
                )}
              />
            ) : null}
            {cartCount !== undefined ? (
              <CartBadge
                initialCount={cartCount}
                className={cn(
                  "size-11 transition-[background-color,color,transform] active:scale-90 md:size-10",
                  pathname.startsWith("/account/cart") && HEADER_ICON_ACTIVE,
                )}
              />
            ) : null}
            <HeaderIconLink
              href="/account"
              label="Account"
              active={isHrefActive("/account", pathname)}
            >
              <span className="relative flex items-center justify-center">
                <CircleUserRound className="size-5" aria-hidden />
                <TabBadge count={badges?.["/account"]} label="account updates" />
              </span>
            </HeaderIconLink>
          </div>
        </div>
        {showSearchBar ? (
          <div className="mx-auto w-full max-w-6xl px-4 pb-2.5 md:hidden">
            <HeaderSearchBar onOpen={openSearch} expanded={searchOpen} />
          </div>
        ) : null}
        {/* Winter: snow overhanging the header edge (+ icicles and fairy
            lights from tablet up). Decoration only — renders nothing out of
            season and never takes a tap. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-full">
          {/* Icicles and lights only at the top of the page: once the page
              scrolls under the header they would hang over text, so they
              fade out and only the thin snow edge stays. */}
          <SnowDrift variant="hang" icicles={!condensed} className="-mt-px" />
          <FairyLights
            className={cn(
              "absolute inset-x-0 top-1.5 transition-opacity duration-300",
              condensed && "opacity-0",
            )}
          />
        </div>
      </header>

      <FairyLightsRoom />

      {/* ——— Access status strip (renders nothing for anon/active) ——— */}
      <AccessStatusBanner />
      {/* Healthy-state counterpart: renders ONLY for "active", so the two
          share this slot and never show together. */}
      <TrustStrip />

      {/* ——— Content ——— */}
      {/* Bottom padding clears the FIXED mobile tab bar (--md-tab-h + safe
          area) AND the one floating control above it (the "View cart" bar or
          the WhatsApp button, ~4.25rem), so the page's last row is never
          under either — the footer is desktop-only, so main owns it. */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(var(--md-tab-h)+5.25rem+env(safe-area-inset-bottom))] md:px-6 md:pb-12">
        {children}
        {/* "This store runs on Slaby" — the end of every browsing screen
            (owner-toggleable; skips cart, checkout and sign-in). */}
        <SlabyBand />
      </main>

      {/* ——— Footer — desktop only; the app-like mobile view ends at the
          bottom tab bar (owner request: no footer on mobile). ——— */}
      <div className="hidden md:block">
        <StorefrontFooter />
        {/* Occasional "runs on Slaby" promo (owner-toggleable, self-gating,
            frequency-capped; never on cart/checkout paths). */}
        <SlabyPromoCard />
      </div>

      {/* Installed-app gesture: pull down from the top to refresh (no-op in a
          browser tab, which already has its own). */}
      <PullToRefresh />

      {/* ——— Floating "View cart" bar (phones, once the cart has items) ——— */}
      <CartDock initialCount={cartCount} />

      {/* ——— Mobile bottom tab bar ——— exactly the 5 storefrontNav items. */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-foreground/8 bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {/* Winter: snow lying on top of the tab bar. */}
        <SnowDrift variant="pile" className="md-tabbar-snow pointer-events-none absolute inset-x-0 bottom-full" />
        <ul className="grid grid-cols-5">
          {storefrontNav.map((item) => {
            const active = isNavItemActive(item, pathname)
            const count = badges?.[item.href]
            const Icon = item.icon
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={(e) => {
                    hapticTap()
                    // Tapping the tab you are already on scrolls back to the
                    // top (the app convention) instead of doing nothing.
                    // Search tab = the same search as the header button: the
                    // search sheet opens over the current page (with the
                    // current words on a results page). Going to the /search
                    // page first and opening the sheet on top of it made the
                    // two searches feel different on phones.
                    if (item.href === "/search") {
                      e.preventDefault()
                      openSearch()
                      return
                    }
                    if (pathname === item.href) {
                      e.preventDefault()
                      window.scrollTo({ top: 0, behavior: "smooth" })
                    }
                  }}
                  className="group relative flex min-h-14 flex-col items-center justify-center gap-0.5 outline-none focus-visible:bg-muted/60"
                >
                  <span className="relative flex h-8 w-16 items-center justify-center">
                    {active && (
                      <motion.span
                        layoutId="storefront-tab-active"
                        transition={spring}
                        className="absolute inset-0 rounded-full bg-primary/12"
                        aria-hidden
                      />
                    )}
                    <motion.span
                      className="relative flex items-center justify-center transition-transform duration-150 ease-out group-active:scale-90"
                      animate={{ scale: active ? 1.08 : 1 }}
                      transition={spring}
                    >
                      <Icon
                        className={cn(
                          "size-5 transition-colors duration-150",
                          active ? "text-primary" : "text-muted-foreground"
                        )}
                        strokeWidth={active ? 2.3 : 2}
                        fill={active ? "currentColor" : "none"}
                        fillOpacity={active ? 0.18 : 0}
                        aria-hidden
                      />
                    </motion.span>
                    <TabBadge count={count} label={`${item.label} updates`} />
                  </span>
                  <span
                    className={cn(
                      "text-[11px] leading-none transition-colors duration-150",
                      active ? "font-semibold text-primary" : "font-medium text-muted-foreground"
                    )}
                  >
                    {item.label}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {/* ——— Full-screen search overlay ——— */}
      <SearchOverlay
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        initialQuery={searchQuery}
        categories={searchCategories}
        popular={searchPopular}
      />

      {/* ——— Notification ask ———
          Sibling of the global <InstallPrompt /> (mounted in the root layout).
          Self-gating: it only appears when the usage algorithm says the moment
          is right, and it sits above the fixed mobile tab bar. */}
      <NotifyGate variant="storefront" />
    </div>
  )
}

function HeaderIconLink({
  href,
  label,
  active,
  children,
}: {
  href: string
  label: string
  active: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <Link
        href={href}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={cn(HEADER_ICON, active ? HEADER_ICON_ACTIVE : HEADER_ICON_IDLE)}
      >
        {children}
      </Link>
    </Tooltip>
  )
}
