import * as React from "react"

const MOBILE_BREAKPOINT = 768

interface MediaQueryListLike {
  addEventListener?: (type: "change", callback: () => void) => void
  removeEventListener?: (type: "change", callback: () => void) => void
  // Legacy Safari (<14) MediaQueryList listener API.
  addListener?: (callback: () => void) => void
  removeListener?: (callback: () => void) => void
}

/**
 * Subscribe to mobile-breakpoint changes. Fail-soft: a missing/throwing
 * matchMedia (old WebViews, embedded frames) yields a no-op subscription
 * instead of crashing the component tree, and legacy Safari's
 * addListener/removeListener pair is honoured. Cleanup removes exactly
 * the listener that was added, exactly once.
 */
export function subscribeToMobileViewport(callback: () => void) {
  let mql: MediaQueryListLike | null = null
  try {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return () => {}
    }
    mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
  } catch {
    return () => {}
  }
  if (!mql || typeof mql !== "object") return () => {}

  let remove: (() => void) | null = null
  try {
    if (typeof mql.addEventListener === "function") {
      const add = mql.addEventListener
      const removeFn = mql.removeEventListener
      add.call(mql, "change", callback)
      remove = () => {
        if (typeof removeFn === "function") removeFn.call(mql, "change", callback)
      }
    } else if (typeof mql.addListener === "function") {
      const add = mql.addListener
      const removeFn = mql.removeListener
      add.call(mql, callback)
      remove = () => {
        if (typeof removeFn === "function") removeFn.call(mql, callback)
      }
    }
  } catch {
    return () => {}
  }
  if (!remove) return () => {}
  let cleaned = false
  return () => {
    if (cleaned) return
    cleaned = true
    try {
      remove()
    } catch {
      // Listener already gone (frame teardown); nothing to recover.
    }
  }
}

export function getMobileViewportSnapshot() {
  try {
    if (typeof window === "undefined") return false
    const width: unknown = window.innerWidth
    return typeof width === "number" && Number.isFinite(width) && width < MOBILE_BREAKPOINT
  } catch {
    return false
  }
}

function getServerSnapshot() {
  return false
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribeToMobileViewport,
    getMobileViewportSnapshot,
    getServerSnapshot
  )
}
