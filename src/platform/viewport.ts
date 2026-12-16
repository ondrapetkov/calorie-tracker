export interface ViewportFacts {
  standalone: boolean
  innerWidth: number
  innerHeight: number
  /** The device's screen height in points (portrait). */
  screenHeight: number
  safeAreaTop: number
}

/**
 * iOS home-screen apps sometimes report a layout viewport that is shorter than the screen by
 * the status-bar height (observed: 793 of 852 points, with a top safe area of 59), which leaves
 * a gap under the tab bar. Returns how many points to extend the app downwards, or 0 when
 * the viewport looks normal. Deliberately narrow: only a portrait home-screen app whose
 * shortfall matches the top safe area is touched.
 */
export function viewportDeficit(f: ViewportFacts): number {
  if (!f.standalone) return 0
  if (f.innerHeight <= f.innerWidth) return 0 // landscape
  const deficit = f.screenHeight - f.innerHeight
  if (deficit < 20 || deficit > 100) return 0
  if (Math.abs(deficit - f.safeAreaTop) > 3) return 0
  return deficit
}

export function measureSafeArea(side: 'top' | 'bottom'): number {
  const probe = document.createElement('div')
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;padding-${side}:env(safe-area-inset-${side},0px)`
  document.body.appendChild(probe)
  const value = parseFloat(getComputedStyle(probe)[side === 'top' ? 'paddingTop' : 'paddingBottom']) || 0
  probe.remove()
  return value
}

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  )
}

/** The screen's portrait height, whichever way iOS reports width and height. */
export function portraitScreenHeight(): number {
  return Math.max(window.screen.height, window.screen.width)
}

/**
 * When to re-check after start-up or a return to the app (ms). iOS can settle its viewport late
 * without firing a resize event: after a cold start (opening the app after a long time) it first
 * reports the short viewport, then quietly corrects it. Measuring only once left the app stretched
 * below the screen, with the tab bar sunk, until the next lock/unlock.
 */
export const RECHECK_MS = [100, 400, 1000, 2500, 5000]

/**
 * Call `measure` now and whenever the viewport may have changed: right away and a few times over
 * the next seconds on start-up, on return to the app (visibilitychange, pageshow, focus), on
 * resize and orientation change; on every visual-viewport resize; and on a touch (at most once a
 * second).
 */
export function keepMeasuring(
  measure: () => void,
  on: { window: EventTarget; document: EventTarget; visualViewport?: EventTarget | null },
): void {
  let timers: ReturnType<typeof setTimeout>[] = []
  const burst = () => {
    timers.forEach(clearTimeout)
    measure()
    timers = RECHECK_MS.map((ms) => setTimeout(measure, ms))
  }
  burst()
  for (const type of ['resize', 'orientationchange', 'pageshow', 'focus']) on.window.addEventListener(type, burst)
  on.document.addEventListener('visibilitychange', burst)
  on.visualViewport?.addEventListener('resize', measure)
  // In case iOS corrects the viewport later still: check on a touch, at most once a second.
  let lastTouch = -Infinity
  on.window.addEventListener(
    'touchstart',
    () => {
      const now = Date.now()
      if (now - lastTouch < 1000) return
      lastTouch = now
      measure()
    },
    { passive: true },
  )
}

/** Apply the compensation to #root and keep it up to date. Returns the current value. */
export function installViewportFix(): () => number {
  let current = 0
  const apply = () => {
    const next = viewportDeficit({
      standalone: isStandalone(),
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      screenHeight: portraitScreenHeight(),
      safeAreaTop: measureSafeArea('top'),
    })
    if (next === current && document.documentElement.style.getPropertyValue('--viewport-deficit')) return
    current = next
    document.documentElement.style.setProperty('--viewport-deficit', `${current}px`)
  }
  keepMeasuring(apply, { window, document, visualViewport: window.visualViewport })
  return () => current
}
