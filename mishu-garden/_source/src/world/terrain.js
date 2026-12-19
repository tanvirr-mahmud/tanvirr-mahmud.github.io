// The garden's ground: almost flat, with only a gentle natural roll, stretching to the horizon.
// Everything that stands on the ground (flowers, grass, rabbits, the camera) reads heightAt().
import * as THREE from 'three'

export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash2(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return h - Math.floor(h)
}
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x * f, y * f)
    f *= 2.03
    a *= 0.5
  }
  return s
}

/** a soft, winding line through the flowers that the camera wanders along */
export const PATH_POINTS = [
  [0, 34], [-2.5, 24], [-4, 13], [-1.5, 3], [2.5, -7], [4, -18], [1.5, -29], [-3, -39], [-4.5, -50], [-1, -61], [3, -72], [2, -84],
].map(([x, z]) => new THREE.Vector3(x, 0, z))
export const PATH = new THREE.CatmullRomCurve3(PATH_POINTS, false, 'catmullrom', 0.5)
const SAMPLES = PATH.getSpacedPoints(300)
export function distToPath(x, z) {
  let b = 1e9
  for (let i = 0; i < SAMPLES.length; i += 2) {
    const p = SAMPLES[i]
    const d = (p.x - x) ** 2 + (p.z - z) ** 2
    if (d < b) b = d
  }
  return Math.sqrt(b)
}
const FAST = PATH.getSpacedPoints(90)
export function distToPathFast(x, z) {
  let b = 1e9
  for (const p of FAST) b = Math.min(b, (p.x - x) ** 2 + (p.z - z) ** 2)
  return Math.sqrt(b)
}

// The curve runs monotonically south. A lookup by z gives a continuous
// cross-section without testing every sample for every blade of grass.
export const END = PATH_POINTS.at(-1)
const centres = PATH.getPoints(600)
export function pathEdge(x, z) {
  let lo = 0, hi = centres.length - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (centres[m].z > z) lo = m
    else hi = m
  }
  const a = centres[lo], b = centres[hi]
  const k = THREE.MathUtils.clamp((z - a.z) / (b.z - a.z), 0, 1)
  const dx = x - THREE.MathUtils.lerp(a.x, b.x, k)
  const width = 0.55 + 0.28 * noise2(z * 0.55, 3) + 0.09 * noise2(z * 3, 9)
  const track = Math.hypot(dx, Math.max(0, z - centres[0].z, END.z - z)) - width
  // The path fans out into a grassy glade.
  const glade = Math.hypot((x - END.x) * 1.1, z - END.z - 0.6) - 3.45
  return Math.min(track, glade)
}

export function onTrail(x, z) {
  return pathEdge(x, z) < 0.12
}

export function heightAt(x, z) {
  const hills = THREE.MathUtils.smoothstep(Math.abs(x), 10, 70)
  return (fbm(x * 0.035, z * 0.035) - 0.5) * (1.2 + hills * 9)
    + (noise2(x * 0.4, z * 0.4) - 0.5) * 0.1
}

/** under the flowers: rich dark green with earthy patches */
export function groundColor(x, z, h, out = new THREE.Color()) {
  const n = fbm(x * 0.12 + 7, z * 0.12)
  out.setRGB(0.16 + 0.1 * n, 0.32 + 0.12 * n, 0.08 + 0.04 * n, THREE.SRGBColorSpace)
  // toward the horizon the ground carries its flowers' colours, so the garden never ends in bare grass
  const far = THREE.MathUtils.smoothstep(distToPathFast(x, z), 35, 130)
  if (far > 0) {
    const d = driftAt(x, z)
    out.lerp(DRIFT_PALETTE[d.idx], (0.03 + 0.16 * d.amount) * far)
  }
  return out
}

/** single-colour drifts of flowers, like a planted garden */
export const DRIFT_PALETTE = ['#d8321e', '#ee7aa0', '#8a6ad2', '#f3d24a', '#f1eef6', '#5a7fe0', '#e85a8a', '#f2922a'].map((h) => new THREE.Color(h))
export function driftAt(x, z) {
  const amount = THREE.MathUtils.smoothstep(fbm(x * 0.05, z * 0.05 + 4), 0.3, 0.6)
  const cx = Math.floor((x + 6 * noise2(z * 0.07, 5)) / 9), cz = Math.floor((z + 6 * noise2(x * 0.07, 9)) / 9)
  const h = Math.sin(cx * 127.1 + cz * 311.7) * 43758.5453
  return { amount, idx: Math.floor((h - Math.floor(h)) * DRIFT_PALETTE.length) }
}

/** the zone of full-detail 3D flowers around the path */
export const DETAIL_BAND = 11
export const NEAR = { z0: -96, z1: 44 }
