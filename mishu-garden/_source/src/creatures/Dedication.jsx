import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import '@fontsource/great-vibes/latin-400.css'
import '@fontsource/cormorant-garamond/latin-600.css'
import { END, heightAt, rng } from '../world/terrain'
import { live } from '../store'

const script = '180px "Great Vibes"'
const serif = '600 280px "Cormorant Garamond"'
const ground = heightAt(END.x, END.z)

// Sample letter strokes once. Only the flock itself is drawn in the scene.
async function letterSeeds() {
  await Promise.all([document.fonts.load(script, 'for you'), document.fonts.load(serif, 'MISHU')])
  const canvas = document.createElement('canvas')
  const w = canvas.width = 1100, h = canvas.height = 520
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = ctx.strokeStyle = '#fff'
  ctx.lineJoin = 'round'
  function line(text, font, y, width, stroke) {
    ctx.font = font
    const m = ctx.measureText(text)
    const scale = width / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight)
    ctx.save()
    ctx.translate(w / 2, y)
    ctx.scale(scale, scale)
    const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2
    const base = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
    ctx.lineWidth = stroke
    ctx.strokeText(text, x, base)
    ctx.fillText(text, x, base)
    ctx.restore()
  }
  line('for you', script, 111, 480, 2.2)
  line('MISHU', serif, 365, 1020, 3.2)
  const mask = ctx.getImageData(0, 0, w, h).data
  const R = rng(883), positions = [], seeds = []
  for (let y = 0; y < h; y += 5) {
    for (let x = 0; x < w; x += 5) {
      const px = x + Math.floor(R() * 5), py = y + Math.floor(R() * 5)
      if (mask[(py * w + px) * 4 + 3] < 100) continue
      positions.push((px - w / 2) / 200, (h / 2 - py) / 200, (R() - 0.5) * 0.09)
      seeds.push(R(), R(), R(), R())
    }
  }
  return { positions, seeds }
}

// The small butterflies gather from the flower beds. A folded pair of wings
// and a soft light at each body keep the fine strokes visible at phone sizes.
function makeFlock() {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -1,-1,0, 0,-1,0, 1,-1,0, -1,1,0, 0,1,0, 1,1,0,
  ], 3))
  g.setIndex([0,1,3, 1,4,3, 1,2,4, 2,5,4])
  g.instanceCount = 0
  const m = new THREE.ShaderMaterial({
    uniforms: { seconds: { value: 0 }, time: { value: 0 }, span: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      uniform float seconds, time, span;
      attribute vec3 target;
      attribute vec4 seed;
      varying vec2 vWing;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float delay = 0.35 + 1.25*seed.x + (target.y < 0.0 ? 0.8 : 0.0) + 0.14*target.x;
        float k = smoothstep(delay, delay+2.25+seed.w, seconds);
        float a = seed.z*6.283 + k*5.0;
        float arc = sin(k*3.14159);
        vec3 start = vec3((seed.y < 0.5 ? -1.0 : 1.0)*(2.2+seed.z*3.0), 0.38+seed.w, 5.0*seed.x-3.0);
        vec3 end = vec3(target.x*span, 3.02 + max(0.0,1.02-span) + target.y*min(1.0, span), target.z);
        vec3 p = mix(start, end, k);
        p += arc*vec3(cos(a), 1.0+sin(a)*0.85, sin(a)*1.1);
        p += vec3(sin(time*2.4+a),cos(time*2.1+seed.w*24.0),0.0)*(0.006+(1.0-k)*0.14);
        float flap = 0.32 + 0.29*sin(time*(10.0+seed.y*7.0)+a);
        float size = mix(0.048,0.024*min(1.0,span),k)*(0.75+0.52*seed.w);
        vec2 wing = position.xy * vec2(cos(flap), 0.76);
        float tilt = a*(1.0-k) + (seed.x-0.5)*1.4;
        p.xy += mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*wing*size;
        p.z += abs(position.x)*sin(flap)*size;
        vWing = position.xy;
        vColor = mix(vec3(1.0,0.26,0.17), vec3(1.0,0.83,0.42), seed.y);
        if (target.y>0.0) vColor = mix(vec3(1.0,0.45,0.54),vec3(1.0,0.87,0.68),seed.w);
        vColor *= (0.98 + k*1.65) * (0.9+0.15*sin(time*3.0+a));
        vAlpha = smoothstep(delay, delay+0.65, seconds);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0);
      }`,
    fragmentShader: `
      varying vec2 vWing;
      varying vec3 vColor;
      varying float vAlpha;
      void main(){
        vec2 p = vec2(abs(vWing.x), vWing.y);
        float upper = length((p-vec2(0.48,0.28))*vec2(1.85,2.0));
        float lower = length((p-vec2(0.32,-0.36))*vec2(2.55,2.1));
        float wing = 1.0-smoothstep(0.78,1.0,min(upper,lower));
        float light = 1.0-smoothstep(0.0,1.0,length(p));
        gl_FragColor = vec4(vColor*(0.76+0.88*light), max(wing,light)*vAlpha);
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.position.set(END.x, ground, END.z)
  return mesh
}

export function messageScale(camera) {
  return Math.min(1.22, Math.max(0.67, camera.aspect * 1.07))
}

export default function Dedication() {
  const flock = useMemo(makeFlock, [])
  const loaded = useRef(false)
  useEffect(() => {
    let active = true
    letterSeeds().then(({positions, seeds}) => {
      if (!active) return
      const g = flock.geometry
      g.setAttribute('target', new THREE.InstancedBufferAttribute(new Float32Array(positions), 3))
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4))
      g.instanceCount = positions.length / 3
      loaded.current = true
    })
    return () => { active = false }
  }, [flock])
  useFrame(({camera}) => {
    flock.visible = loaded.current && live.finale > 0
    if (!flock.visible) return
    const u = flock.material.uniforms
    u.seconds.value = live.finale
    u.time.value = live.time
    u.span.value = messageScale(camera)
  })
  return <primitive object={flock} />
}
