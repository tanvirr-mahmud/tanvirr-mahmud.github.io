import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import gsap from 'gsap'
import { tod } from '../night/tod'
import { PATH, END, heightAt } from '../world/terrain'
import { useValley, live } from '../store'
import { windUniforms } from '../shaders/wind'
import { SPECIES } from '../flowers/geometry'

const { damp, clamp, smoothstep, lerp } = THREE.MathUtils
const MAX_ALTITUDE = 46
const END_Y = heightAt(END.x, END.z)
const WALK_END = 1 - 6.4 / PATH.getLength()

/**
 * Cinematic camera:
 *  - intro: a wide view over the garden glides down to flower-head height
 *  - scroll / arrow keys / touch: wander deeper into the garden
 *  - the view leans gently toward the cursor
 *  - drag: look around   - mouse move: flowers bend away from the cursor
 *  - click a flower: fly in to explore it; click empty space, scroll, Esc or the button to return
 *  - idle: a very slow drift
 */
export default function CameraDirector() {
  const { camera, gl } = useThree()
  const focus = useValley((s) => s.focus)
  const s = useMemo(() => ({
    p: 0, pT: 0, intro: 0, yaw: 0, pitch: 0, yawT: 0, pitchT: 0, f: 0,
    lastInput: 0, drag: null, moved: 0, pointerT: 0, cx: 0, cy: 0, cxS: 0, cyS: 0,
    pos: new THREE.Vector3(), look: new THREE.Vector3(), focusPos: new THREE.Vector3(), focusLook: new THREE.Vector3(),
  }), [])
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), ray: new THREE.Raycaster(), ndc: new THREE.Vector2(), q: new THREE.Vector3() }), [])
  const fTween = useRef()

  // intro flight
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.has('p')) { s.intro = 1; s.p = s.pT = clamp(Number(q.get('p')) || 0, 0, 1); useValley.getState().set({ started: true }); return }
    const tw = gsap.to(s, { intro: 1, duration: 4.8, ease: 'power2.inOut', delay: 0.15, onComplete: () => useValley.getState().set({ started: true }) })
    return () => tw.kill()
  }, [])

  // focus in / out on a flower
  useEffect(() => {
    fTween.current?.kill()
    if (focus) {
      const h = focus.position
      const dir = tmp.a.set(camera.position.x - h.x, 0, camera.position.z - h.z).normalize()
      s.focusLook.set(h.x, h.y + 0.02, h.z)
      s.focusPos.set(h.x + dir.x * 0.75, h.y + 0.3, h.z + dir.z * 0.75)
      fTween.current = gsap.to(s, { f: 1, duration: 1.8, ease: 'power3.inOut' })
    } else {
      fTween.current = gsap.to(s, { f: 0, duration: 1.6, ease: 'power3.inOut' })
    }
  }, [focus])

  // input
  useEffect(() => {
    const el = gl.domElement
    const leaveFocus = () => useValley.getState().focus && useValley.getState().set({ focus: null })
    const zoomBy = (delta) => {
      const state = useValley.getState()
      state.setZoom(state.zoom + delta)
      s.lastInput = live.time
    }
    const travel = (progress) => {
      leaveFocus()
      s.pT = clamp(progress, 0, 1)
      s.lastInput = live.time
    }
    const onWheel = (e) => {
      e.preventDefault()
      if (s.intro < 0.98) return
      if (e.ctrlKey || e.metaKey) zoomBy(e.deltaY * 0.007)
      else travel(s.pT + e.deltaY * 0.00014)
    }
    const pointerToRay = (e) => {
      const r = el.getBoundingClientRect()
      tmp.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      tmp.ray.setFromCamera(tmp.ndc, camera)
      return tmp.ray.ray
    }
    const groundHit = (ray) => {
      // march the height field
      let prev = 0
      for (let t = 0.5; t < 90; t += t < 10 ? 0.15 : 0.6) {
        ray.at(t, tmp.q)
        if (tmp.q.y < heightAt(tmp.q.x, tmp.q.z) + 0.35) {
          ray.at((t + prev) / 2, tmp.q)
          return tmp.q
        }
        prev = t
      }
      return null
    }
    const onDown = (e) => {
      if (!e.isPrimary) { s.drag = null; return }
      s.drag = { x: e.clientX, y: e.clientY, yaw: s.yawT, pitch: s.pitchT, progress: s.pT }
      s.moved = 0
      el.setPointerCapture?.(e.pointerId)
    }
    const onMove = (e) => {
      if (s.drag) {
        const dx = e.clientX - s.drag.x, dy = e.clientY - s.drag.y
        s.moved = Math.max(s.moved, Math.hypot(dx, dy))
        if (e.pointerType === 'touch') {
          if (s.moved < 6) return
          s.drag.axis ||= Math.abs(dy) > Math.abs(dx) ? 'walk' : 'look'
          if (s.drag.axis === 'walk') {
            if (s.intro >= 0.98) travel(s.drag.progress - dy / (el.clientHeight * 3.4))
            return
          }
        }
        s.yawT = s.drag.yaw - dx * 0.004
        s.pitchT = THREE.MathUtils.clamp(s.drag.pitch - dy * 0.003, -0.5, 0.45)
        s.lastInput = live.time
        el.style.cursor = 'grabbing'
        return
      }
      if (e.pointerType === 'touch') return
      const rr = el.getBoundingClientRect()
      s.cx = ((e.clientX - rr.left) / rr.width) * 2 - 1
      s.cy = -(((e.clientY - rr.top) / rr.height) * 2 - 1)
      if (live.zoom > 0.06 || e.timeStamp - (s.lastHover || 0) < 45) return
      s.lastHover = e.timeStamp
      const hit = groundHit(pointerToRay(e))
      if (hit) {
        windUniforms.uPointer.value.copy(hit)
        s.pointerT = live.time
      }
      el.style.cursor = nearestFlower(pointerToRay(e)) ? 'pointer' : 'grab'
    }
    const onUp = (e) => {
      const wasClick = s.drag && s.moved < 6
      s.drag = null
      el.style.cursor = 'grab'
      if (!wasClick || s.intro < 0.98 || live.zoom > 0.06) return
      const h = nearestFlower(pointerToRay(e))
      if (h) {
        const sp = SPECIES[h.type]
        useValley.getState().set({ focus: { name: sp.name, latin: sp.latin, position: { x: h.x, y: h.y, z: h.z }, id: Math.random() } })
      } else leaveFocus()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') leaveFocus()
      if (s.intro < 0.98) return
      if (e.ctrlKey || e.metaKey) return
      if (['ArrowDown','ArrowRight','PageDown'].includes(e.key)) travel(s.pT + 0.04)
      if (['ArrowUp','ArrowLeft','PageUp'].includes(e.key)) travel(s.pT - 0.04)
      if (e.key === 'End') travel(1)
      if (e.key === 'Home') travel(0)
      if (e.key === '-') zoomBy(0.2)
      if (e.key === '=' || e.key === '+') zoomBy(-0.2)
      if (e.key === '0') zoomBy(-1)
    }
    let pinch = null
    const fingers = ([a, b]) => ({
      y: (a.clientY + b.clientY) / 2,
      gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    })
    const onTouchStart = (e) => { pinch = e.touches.length === 2 ? fingers(e.touches) : null }
    const onTouchMove = (e) => {
      if (!pinch || e.touches.length !== 2 || s.intro < 0.98) return
      const next = fingers(e.touches)
      if (!pinch.mode && Math.max(Math.abs(pinch.gap - next.gap), Math.abs(pinch.y - next.y)) < 4) return
      next.mode = pinch.mode || (Math.abs(pinch.gap - next.gap) > Math.abs(pinch.y - next.y) ? 'zoom' : 'walk')
      if (next.mode === 'zoom') zoomBy((pinch.gap - next.gap) / 180)
      else travel(s.pT + (pinch.y - next.y) * 0.0009)
      pinch = next
    }
    const nearestFlower = (ray) => {
      let best = null, bd = 1e9
      for (const h of live.flowerHeads) {
        tmp.b.set(h.x - camera.position.x, h.y - camera.position.y, h.z - camera.position.z)
        const along = tmp.b.dot(ray.direction)
        if (along < 0.3 || along > 22) continue
        const perp = Math.sqrt(Math.max(0, tmp.b.lengthSq() - along * along))
        const tol = 0.06 + 0.1 * h.s + along * 0.004
        if (perp < tol && along < bd) { bd = along; best = h }
      }
      return best
    }
    el.style.cursor = 'grab'
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    const cancel = () => { s.drag = null; pinch = null; el.style.cursor = 'grab' }
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('keydown', onKey)
    }
  }, [camera, gl])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.12), t = live.time
    // idle: let the look relax back and drift very slowly forward and around
    const idle = t - s.lastInput
    if (!s.drag && idle > 5) {
      s.yawT = damp(s.yawT, Math.sin(t * 0.05) * 0.1, 0.4, dt)
      s.pitchT = damp(s.pitchT, -0.04 + Math.sin(t * 0.07) * 0.03, 0.4, dt)
      if (s.intro >= 1 && !useValley.getState().focus && live.zoom < 0.01) s.pT = Math.min(1, s.pT + dt * 0.0016)
    }
    const previous = s.p
    s.p = damp(s.p, s.pT, 1.8, dt)
    if (Math.abs(s.pT - s.p) < 0.0005) s.p = s.pT
    // Land for the reveal once per arrival. The drone remains available afterwards.
    if (previous < 0.993 && s.p >= 0.993) useValley.getState().setZoom(0)
    const arrived = live.finale > 0
      ? s.p >= 0.97 && s.pT >= 0.985
      : s.p >= 0.993 && s.pT >= 0.995 && live.zoom < 0.12
    live.finale = clamp(live.finale + (arrived ? dt : -dt * 3), 0, 6)
    live.zoom = damp(live.zoom, useValley.getState().zoom, 3, dt)
    const ending = smoothstep(s.p, 0.89, 1)
    tod.uDusk.value = smoothstep(s.p, 0.87, 1) * 0.87
    tod.uNight.value = smoothstep(live.finale, 0, 3.5) * 0.38
    // the view follows the cursor slightly, on top of any drag-look
    s.cxS = damp(s.cxS, s.cx, 2, dt)
    s.cyS = damp(s.cyS, s.cy, 2, dt)
    s.yaw = damp(s.yaw, s.yawT - s.cxS * 0.12, 5, dt)
    s.pitch = damp(s.pitch, s.pitchT + s.cyS * 0.1, 5, dt)
    windUniforms.uPointerOn.value = damp(windUniforms.uPointerOn.value, t - s.pointerT < 1.5 ? 1 : 0, 3, dt)

    // path pose
    const p = s.p * WALK_END
    const a = PATH.getPointAt(p, tmp.a)
    a.y = heightAt(a.x, a.z) + 1.16 + Math.sin(t * 0.6) * 0.025 // flower-head height
    const ahead = PATH.getPointAt(Math.min(p + 0.035, 1), tmp.b)
    const dir = ahead.sub(a).setY(0).normalize()
    // drag-look: turn the forward direction
    const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw)
    const fx = dir.x * cy - dir.z * sy, fz = dir.x * sy + dir.z * cy
    const lookPath = tmp.q.set(a.x + fx * 6, a.y - 0.83 + Math.tan(s.pitch) * 6, a.z + fz * 6)

    // intro: a wide view across the garden, gliding forward and down into the flowers
    const e = s.intro
    s.pos.set(THREE.MathUtils.lerp(a.x + 3, a.x, e), THREE.MathUtils.lerp(a.y + 4.2, a.y, e), THREE.MathUtils.lerp(a.z + 16, a.z, e))
    s.look.set(THREE.MathUtils.lerp(a.x - 1, lookPath.x, e), THREE.MathUtils.lerp(a.y - 1.2, lookPath.y, e), THREE.MathUtils.lerp(a.z - 14, lookPath.z, e))
    // Hold the last six metres open as a foreground for the rabbits.
    const distance = Math.max(6.4, 3.95 / camera.aspect)
    s.pos.lerp(tmp.a.set(END.x, END_Y + 1.82 + (distance - 6.4) * 0.23, END.z + distance), ending)
    s.look.lerp(tmp.b.set(END.x, END_Y + 1.78, END.z), ending)
    // Rise along an arc. Tilting toward the path keeps the ground in frame
    // at intermediate zooms and prevents the horizon flipping at the limit.
    const zoom = live.zoom
    if (zoom > 0.00001) {
      const up = zoom * zoom
      const baseY = heightAt(s.pos.x, s.pos.z)
      s.pos.y = lerp(s.pos.y, baseY + MAX_ALTITUDE, up)
      s.pos.z += 10 * zoom
      s.look.x = lerp(s.look.x, s.pos.x, zoom)
      s.look.y = lerp(s.look.y, baseY, zoom)
      s.look.z = lerp(s.look.z, s.pos.z - 19, zoom)
    }
    // exploring a flower
    if (s.f > 0) {
      s.pos.lerp(s.focusPos, s.f)
      s.look.lerp(s.focusLook, s.f)
    }
    camera.position.copy(s.pos)
    camera.lookAt(s.look)
    const scrolled = Math.round(s.p * 100) / 100
    if (useValley.getState().scrolled !== scrolled) useValley.getState().set({ scrolled })
  }, -5)
  return null
}
