"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { XIcon } from "lucide-react"

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/10 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs",
        className
      )}
      {...props}
    />
  )
}

/**
 * Bottom-sheet behaviour (phones, PWA — iOS and Android), the pattern the
 * platforms themselves use:
 *  - a grab handle and a header that stay put, a body that scrolls on its own
 *    (`SheetBody`) and a footer that stays at the bottom (`SheetFooter`);
 *  - drag the handle/header down — or the body when it is scrolled to the
 *    top — to close it;
 *  - it sits above the on-screen keyboard and shrinks to the visible screen,
 *    and the field being typed in is scrolled into view.
 * Side sheets (left/right/top) are unchanged.
 */
const SWIPE_CLOSE_PX = 90
const SWIPE_CLOSE_VELOCITY = 0.6 // px per ms

function useKeyboardInset(active: boolean, popup: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    if (!active || typeof window === "undefined" || !window.visualViewport) return
    const vv = window.visualViewport
    const root = document.documentElement
    const apply = () => {
      // Space the keyboard (or browser chrome) takes at the bottom of the
      // layout viewport. iOS keeps fixed elements at the layout bottom, behind
      // the keyboard, unless they are lifted by this much.
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      root.style.setProperty("--sheet-kb", `${Math.round(inset)}px`)
      root.style.setProperty("--sheet-vvh", `${Math.round(vv.height)}px`)
    }
    apply()
    vv.addEventListener("resize", apply)
    vv.addEventListener("scroll", apply)
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null
      if (!el || !popup.current?.contains(el)) return
      if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) return
      // After the keyboard has slid in, bring the field to the middle.
      window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 320)
    }
    document.addEventListener("focusin", onFocus)
    return () => {
      vv.removeEventListener("resize", apply)
      vv.removeEventListener("scroll", apply)
      document.removeEventListener("focusin", onFocus)
      root.style.removeProperty("--sheet-kb")
      root.style.removeProperty("--sheet-vvh")
    }
  }, [active, popup])
}

function useSwipeToClose(
  active: boolean,
  popup: React.RefObject<HTMLElement | null>,
  closeRef: React.RefObject<HTMLButtonElement | null>,
) {
  React.useEffect(() => {
    const el = popup.current
    if (!active || !el) return
    let startY = 0
    let startT = 0
    let dy = 0
    let dragging = false
    let tracking = false
    const body = () => el.querySelector<HTMLElement>("[data-slot=sheet-body]")
    const fromDragArea = (t: EventTarget | null) =>
      t instanceof Element && Boolean(t.closest("[data-sheet-drag]")) && !t.closest("button,a,input,textarea,select")
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      const t = e.target
      const b = body()
      const inBody = t instanceof Element && b?.contains(t)
      // From the body only when it is already at the top (like iOS sheets),
      // and never from a form field: a drag there is typing or selecting text.
      const inField = t instanceof Element && Boolean(t.closest("input,textarea,select,[contenteditable],[role=combobox],[role=listbox]"))
      if (!fromDragArea(t) && !(inBody && !inField && (b?.scrollTop ?? 0) <= 0)) return
      tracking = true
      dragging = false
      startY = e.touches[0].clientY
      startT = performance.now()
      dy = 0
    }
    const onMove = (e: TouchEvent) => {
      if (!tracking) return
      dy = e.touches[0].clientY - startY
      if (!dragging) {
        if (dy < 6) {
          if (dy < -4) tracking = false // scrolling up: leave it to the body
          return
        }
        dragging = true
        el.style.transition = "none"
      }
      if (e.cancelable) e.preventDefault()
      el.style.transform = `translateY(${Math.max(0, dy)}px)`
    }
    const onEnd = () => {
      if (!tracking) return
      tracking = false
      if (!dragging) return
      dragging = false
      const v = dy / Math.max(1, performance.now() - startT)
      el.style.transition = "transform 200ms ease-out"
      if (dy > SWIPE_CLOSE_PX || v > SWIPE_CLOSE_VELOCITY) {
        el.style.transform = "translateY(100%)"
        window.setTimeout(() => {
          closeRef.current?.click()
          // The owner may refuse to close (e.g. while an order is being
          // placed): then slide the panel back instead of leaving it hidden.
          window.setTimeout(() => {
            if (el.isConnected) {
              el.style.transition = "transform 200ms ease-out"
              el.style.transform = ""
            }
          }, 250)
        }, 160)
      } else {
        el.style.transform = ""
      }
    }
    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: false })
    el.addEventListener("touchend", onEnd)
    el.addEventListener("touchcancel", onEnd)
    return () => {
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onEnd)
      el.style.transform = ""
      el.style.transition = ""
    }
  })
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  const isBottom = side === "bottom"
  const popupRef = React.useRef<HTMLDivElement | null>(null)
  const closeRef = React.useRef<HTMLButtonElement | null>(null)
  const [mounted, setMounted] = React.useState(false)
  const setPopup = React.useCallback((node: HTMLDivElement | null) => {
    popupRef.current = node
    setMounted(Boolean(node))
  }, [])
  useKeyboardInset(isBottom && mounted, popupRef)
  useSwipeToClose(isBottom && mounted, popupRef, closeRef)

  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Popup
        ref={setPopup}
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "group/sheet fixed z-50 flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-[var(--sheet-kb,0px)] data-[side=bottom]:h-auto data-[side=bottom]:max-h-[min(92dvh,calc(var(--sheet-vvh,100dvh)-12px))] data-[side=bottom]:gap-0 data-[side=bottom]:overflow-y-auto data-[side=bottom]:overscroll-contain data-[side=bottom]:rounded-t-2xl data-[side=bottom]:border-t data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
          className
        )}
        {...props}
      >
        {isBottom ? (
          <>
            {/* Close button pinned to the top corner even when an older
                sheet scrolls as a whole (zero-height sticky bar). */}
            {showCloseButton ? (
              <div className="sticky top-0 z-20 h-0 shrink-0">
                <SheetPrimitive.Close
                  data-slot="sheet-close"
                  ref={closeRef}
                  render={
                    <Button
                      variant="ghost"
                      className="absolute top-2.5 right-2.5 size-9 rounded-full bg-muted/80"
                      size="icon-sm"
                    />
                  }
                >
                  <XIcon />
                  <span className="sr-only">Close</span>
                </SheetPrimitive.Close>
              </div>
            ) : null}
            {/* Grab handle: a wide, easy target that also drags the sheet down. */}
            <div data-sheet-drag className="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1">
              <span aria-hidden className="h-1.5 w-11 rounded-full bg-muted-foreground/25" />
            </div>
          </>
        ) : null}
        {children}
        {showCloseButton && !isBottom ? (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            ref={closeRef}
            render={
              <Button
                variant="ghost"
                className="absolute top-3 right-3"
                size="icon-sm"
              />
            }
          >
            <XIcon
            />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        ) : isBottom && !showCloseButton ? (
          // Swipe-to-close needs something to "click" even with no visible X.
          <SheetPrimitive.Close ref={closeRef} tabIndex={-1} aria-hidden className="sr-only">
            Close
          </SheetPrimitive.Close>
        ) : null}
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

/**
 * The scrolling part of a bottom sheet (header and footer stay put). Keeps
 * the scroll inside the sheet and leaves room at the end so the last field
 * is never hidden behind the footer or the keyboard.
 */
function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn(
        "min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 pb-4 [scroll-padding-block:4.5rem] [-webkit-overflow-scrolling:touch]",
        className
      )}
      {...props}
    />
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      // In a bottom sheet the header never scrolls away, leaves room for the
      // close button, and is part of the drag area.
      data-sheet-drag=""
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[side=bottom]/sheet:sticky group-data-[side=bottom]/sheet:top-0 group-data-[side=bottom]/sheet:z-10 group-data-[side=bottom]/sheet:shrink-0 group-data-[side=bottom]/sheet:bg-popover group-data-[side=bottom]/sheet:pt-1 group-data-[side=bottom]/sheet:pr-14",
        className
      )}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      // In a bottom sheet: pinned under the scrolling body, above the
      // keyboard and the phone's home bar.
      className={cn(
        "mt-auto flex flex-col gap-2 p-4 group-data-[side=bottom]/sheet:shrink-0 group-data-[side=bottom]/sheet:border-t group-data-[side=bottom]/sheet:bg-popover group-data-[side=bottom]/sheet:pb-[max(1rem,env(safe-area-inset-bottom))]",
        className
      )}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-base font-medium text-foreground",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetBody,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
