import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { REEL } from './night/tod'

const params = new URLSearchParams(location.search)
const requested = params.get('q')
const compact = matchMedia('(pointer: coarse), (max-width: 700px)').matches
  || navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4
export const quality = ['low','medium','high'].includes(requested) ? requested
  : REEL ? 'high' : compact ? 'low' : 'medium'
const budget = { low: 680000, medium: 1450000, high: 3000000 }[quality]
export function maxDpr(width, height) {
  if (REEL) return Math.min(devicePixelRatio, 1.75)
  return Math.min(devicePixelRatio, 1.75, Math.sqrt(budget / Math.max(1, width * height)))
}

// Drop resolution after sustained slow frames. Wait several good samples
// before stepping back up, and ignore the first frames after a tab switch.
export function AdaptiveResolution() {
  const setDpr = useThree(s => s.setDpr)
  const { width, height } = useThree(s => s.size)
  const sample = useRef()
  useEffect(() => {
    const reset = () => {
      const ceiling = maxDpr(width, height)
      sample.current = { ceiling, scale: 1, elapsed: 0, frames: 0, good: 0 }
      setDpr(ceiling)
    }
    reset()
    document.addEventListener('visibilitychange', reset)
    return () => document.removeEventListener('visibilitychange', reset)
  }, [width, height, setDpr])
  useFrame(({viewport}, dt) => {
    const s = sample.current
    if (!s || dt > 0.5 || document.hidden) return
    s.elapsed += dt
    s.frames++
    if (s.elapsed < 1.6) return
    const fps = s.frames / s.elapsed
    if (params.has('stats')) console.info('[performance]', quality, Math.round(fps), 'fps', Math.round(width*viewport.dpr), 'x', Math.round(height*viewport.dpr))
    s.frames = s.elapsed = 0
    s.good = fps > 52 ? s.good + 1 : 0
    const delta = fps < 30 ? -0.12 : s.good >= 4 ? 0.06 : 0
    const next = Math.max(0.62, Math.min(1, s.scale + delta))
    if (s.scale !== next) {
      s.scale = next
      s.good = 0
      setDpr(s.ceiling * next)
    }
  })
  return null
}
