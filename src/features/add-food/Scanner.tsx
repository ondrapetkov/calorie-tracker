import { useCallback, useEffect, useRef, useState } from 'react'
import { decodeBarcode } from './decoder'

interface Props {
  onDetected: (barcode: string) => void
  /** Keep scanning after a barcode is found (the Check screen); otherwise the camera stops. */
  continuous?: boolean
  /** A short camera strip that starts by itself (the Check screen), so scanned cards stay in view. */
  compact?: boolean
}

/** In continuous mode: no scan at all this soon after one, and the same barcode not again for longer. */
const ANY_COOLDOWN_MS = 1200
const SAME_COOLDOWN_MS = 4000

interface Stats {
  avgDecodeMs: number
  framesPerSec: number
}

const MAX_DECODE_WIDTH = 960

export function Scanner({ onDetected, continuous = false, compact = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const runningRef = useRef(false)
  /** A camera request is pending: a second Start (or the auto-start) must not open another stream. */
  const startingRef = useRef(false)
  /** Bumped by every stop, so a stream that arrives after it is stopped at once instead of left running. */
  const generationRef = useRef(0)
  const onDetectedRef = useRef(onDetected)
  onDetectedRef.current = onDetected
  const continuousRef = useRef(continuous)
  continuousRef.current = continuous
  const lastRef = useRef<{ code: string; at: number } | null>(null)
  const [active, setActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)

  const stop = useCallback(() => {
    generationRef.current++
    startingRef.current = false
    runningRef.current = false
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setActive(false)
  }, [])

  const loop = useCallback(async () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return

    let frames = 0
    let decodeTotal = 0
    let windowStart = performance.now()

    while (runningRef.current) {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        const scale = Math.min(1, MAX_DECODE_WIDTH / video.videoWidth)
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)

        const t0 = performance.now()
        const code = await decodeBarcode(image)
        decodeTotal += performance.now() - t0
        frames++

        if (code && runningRef.current) {
          if (!continuousRef.current) {
            stop()
            onDetectedRef.current(code)
            return
          }
          const at = performance.now()
          const last = lastRef.current
          const tooSoon = last && (at - last.at < ANY_COOLDOWN_MS || (last.code === code && at - last.at < SAME_COOLDOWN_MS))
          if (!tooSoon) {
            lastRef.current = { code, at }
            navigator.vibrate?.(40)
            onDetectedRef.current(code)
          }
        }
        const now = performance.now()
        if (now - windowStart > 1000) {
          setStats({
            avgDecodeMs: Math.round(decodeTotal / frames),
            framesPerSec: Math.round((frames * 1000) / (now - windowStart)),
          })
          frames = 0
          decodeTotal = 0
          windowStart = now
        }
      }
      await new Promise((r) => setTimeout(r, 30))
    }
  }, [stop])

  const start = useCallback(async () => {
    if (startingRef.current || runningRef.current) return
    startingRef.current = true
    const generation = generationRef.current
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      if (generation !== generationRef.current) {
        // Stopped (closed, hidden, unmounted) while the camera was being opened.
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      startingRef.current = false
      streamRef.current = stream
      const video = videoRef.current!
      video.srcObject = stream
      await video.play()
      runningRef.current = true
      setActive(true)
      void loop()
    } catch (e) {
      stop()
      setError(e instanceof Error ? `${e.name}: ${e.message}` : String(e))
    }
  }, [loop, stop])

  useEffect(() => {
    if (compact) void start()
    // Only on mount: a stopped camera stays stopped until the owner taps Start.
  }, [])

  useEffect(() => {
    const onHide = () => document.hidden && stop()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      stop()
    }
  }, [stop])

  return (
    <div>
      <div className={`relative overflow-hidden rounded-xl bg-black ${compact ? 'h-44' : 'aspect-[4/3]'}`}>
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
        {active ? (
          <div className={`absolute inset-x-[10%] rounded-lg border-2 border-accent ${compact ? 'inset-y-[25%]' : 'inset-y-[35%]'}`} />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-sm text-muted">Camera off</div>
        )}
      </div>
      <canvas ref={canvasRef} hidden />
      <div className="mt-3">
        {active ? (
          <button
            type="button"
            onClick={stop}
            className="w-full rounded-lg border border-line-strong px-4 py-2.5 font-medium"
          >
            Stop camera
          </button>
        ) : (
          <button
            type="button"
            onClick={start}
            className="w-full rounded-lg bg-accent px-4 py-2.5 font-medium text-on-accent active:bg-accent-dim"
          >
            Start camera
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-danger">Camera error: {error}</p>}
      {stats && active && (
        <p className="mt-2 text-xs text-muted">
          {stats.avgDecodeMs} ms/decode · {stats.framesPerSec} fps
        </p>
      )}
    </div>
  )
}
