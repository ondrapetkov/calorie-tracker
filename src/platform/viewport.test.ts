import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RECHECK_MS, keepMeasuring, viewportDeficit, type ViewportFacts } from './viewport'

// Numbers taken from an iPhone 15 Pro home-screen app that showed the gap.
const broken: ViewportFacts = { standalone: true, innerWidth: 393, innerHeight: 793, screenHeight: 852, safeAreaTop: 59 }

describe('viewportDeficit', () => {
  it('extends the app by the missing height when a portrait home-screen app is short by the status bar', () => {
    expect(viewportDeficit(broken)).toBe(59)
  })

  it('does nothing when the viewport is the full screen', () => {
    expect(viewportDeficit({ ...broken, innerHeight: 852 })).toBe(0)
  })

  it('does nothing in a normal browser tab, where toolbars legitimately shrink the viewport', () => {
    expect(viewportDeficit({ ...broken, standalone: false })).toBe(0)
  })

  it('does nothing in landscape', () => {
    expect(viewportDeficit({ ...broken, innerWidth: 852, innerHeight: 393 })).toBe(0)
  })

  it('ignores shortfalls that do not match the top safe area', () => {
    expect(viewportDeficit({ ...broken, innerHeight: 700 })).toBe(0)
    expect(viewportDeficit({ ...broken, safeAreaTop: 20 })).toBe(0)
  })
})

describe('keepMeasuring', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const targets = () => ({ window: new EventTarget(), document: new EventTarget(), visualViewport: new EventTarget() })

  it('measures again on a touch, at most once a second, for corrections that come later', () => {
    const t = targets()
    const measure = vi.fn()
    keepMeasuring(measure, t)
    vi.advanceTimersByTime(Math.max(...RECHECK_MS) + 1000)
    measure.mockClear()
    t.window.dispatchEvent(new Event('touchstart'))
    t.window.dispatchEvent(new Event('touchstart'))
    expect(measure).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    t.window.dispatchEvent(new Event('touchstart'))
    expect(measure).toHaveBeenCalledTimes(2)
  })

  it('measures at once and again while iOS settles after start-up', () => {
    const measure = vi.fn()
    keepMeasuring(measure, targets())
    expect(measure).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(Math.max(...RECHECK_MS))
    expect(measure).toHaveBeenCalledTimes(1 + RECHECK_MS.length)
  })

  it('corrects a short reading at start-up that iOS later fixes without a resize event', () => {
    // The stale reading that left the tab bar sunk: short at first, then the full screen.
    let innerHeight = 793
    let deficit = -1
    keepMeasuring(() => {
      deficit = viewportDeficit({ ...broken, innerHeight })
    }, targets())
    expect(deficit).toBe(59)
    innerHeight = 852
    vi.advanceTimersByTime(Math.max(...RECHECK_MS))
    expect(deficit).toBe(0)
  })

  it('measures again, and keeps checking, when the app comes back or the page is shown', () => {
    const t = targets()
    const measure = vi.fn()
    keepMeasuring(measure, t)
    vi.advanceTimersByTime(Math.max(...RECHECK_MS))
    for (const [target, type] of [
      [t.document, 'visibilitychange'],
      [t.window, 'pageshow'],
      [t.window, 'focus'],
      [t.window, 'resize'],
    ] as const) {
      measure.mockClear()
      target.dispatchEvent(new Event(type))
      vi.advanceTimersByTime(Math.max(...RECHECK_MS))
      expect(measure, type).toHaveBeenCalledTimes(1 + RECHECK_MS.length)
    }
    measure.mockClear()
    t.visualViewport.dispatchEvent(new Event('resize'))
    expect(measure).toHaveBeenCalledTimes(1)
  })
})
