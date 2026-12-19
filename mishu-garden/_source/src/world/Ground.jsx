import { useMemo } from 'react'
import * as THREE from 'three'
import { END, PATH, groundColor, heightAt, pathEdge, rng } from './terrain'

// Concentrate the mesh under the walk, with progressively larger cells out to the horizon.
function axis(i, inner, step) {
  const outer = Math.max(0, Math.abs(i) - inner)
  return Math.sign(i) * (Math.min(inner, Math.abs(i)) * step + outer * step + outer * outer * 0.05)
}

function terrainMesh(compact) {
  const stride = compact ? 2 : 1
  const cols = 288 / stride
  const g = new THREE.PlaneGeometry(1, 1, cols, 800 / stride)
  const { position, uv } = g.attributes
  const colors = new Float32Array(position.count * 3), edge = new Float32Array(position.count)
  const color = new THREE.Color()
  for (let i = 0; i < position.count; i++) {
    const x = axis((i % (cols + 1)) * stride - 144, 64, 0.16)
    const z = axis(Math.floor(i / (cols + 1)) * stride - 400, 320, 0.2) - 25
    const h = heightAt(x, z)
    position.setXYZ(i, x, h, z)
    uv.setXY(i, x / 2, z / 2)
    groundColor(x, z, h, color).toArray(colors, 3 * i)
    edge[i] = pathEdge(x, z)
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setAttribute('edge', new THREE.BufferAttribute(edge, 1))
  g.computeVertexNormals()
  return g
}

// Tileable grains at centimetre and millimetre scales. Mipmaps soften the
// relief in the distance, especially when looking down from the drone.
function soilMaterial() {
  const R = rng(172)
  const grain = new Uint8Array(512 * 512)
  for (let i = 0; i < grain.length; i++) grain[i] = R() * 255
  const bumpMap = new THREE.DataTexture(grain, 512, 512, THREE.RedFormat)
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.magFilter = THREE.LinearFilter
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter
  bumpMap.generateMipmaps = true
  bumpMap.anisotropy = 4
  bumpMap.needsUpdate = true
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, bumpMap, bumpScale: 0.0012 })
  material.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute float edge; varying vec3 vSoil;\n' + s.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vSoil = vec3(position.xz, edge);')
    s.fragmentShader = 'varying vec3 vSoil;\n' + s.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = vSoil.xy;
      float patchy = texture2D(bumpMap, p * 0.002).r;
      float clump = texture2D(bumpMap, p * 0.012).r;
      float grit = texture2D(bumpMap, p * 0.098).r;
      float fine = texture2D(bumpMap, p * 0.5).r;
      float d = vSoil.z + 0.42*(clump-0.5) + 0.22*(grit-0.5) + 0.14*(fine-0.5);
      float wear = (1.0-smoothstep(-0.33,0.1,d)) * smoothstep(${(END.z + 3).toFixed(1)}, ${END.z + 4.75}, p.y + patchy);
      vec3 loam = mix(vec3(0.115,0.052,0.023),vec3(0.57,0.36,0.19),0.55*patchy + 0.45*clump);
      vec3 moss = diffuseColor.rgb * (1.0+1.45*patchy) + vec3(0.059,0.046,0.006)*clump;
      float shade = 1.0 - 0.32*smoothstep(-0.25,0.3,d);
      diffuseColor.rgb = mix(moss,loam,wear) * shade * (0.23 + 0.7*grit + 0.84*fine);
    `)
  }
  return material
}

// Pebbles settle mainly along the edges. Scattered petals catch the sunlight.
function scatter(petals, compact) {
  const R = rng(petals ? 85 : 36)
  const colors = petals ? ['#ffd9db', '#f78e95', '#fff5df', '#e85b62'] : ['#907459', '#a6886b', '#715f4d', '#c6a987']
  const geom = petals ? new THREE.SphereGeometry(1, 6, 4) : new THREE.DodecahedronGeometry()
  const mesh = new THREE.InstancedMesh(geom, new THREE.MeshStandardMaterial({ roughness: 1 }), petals ? 580 : compact ? 1400 : 4200)
  const obj = new THREE.Object3D(), c = new THREE.Color()
  for (let i = 0; i < mesh.count; i++) {
    const p = PATH.getPointAt(R())
    const x = p.x + (R() < 0.5 ? 1 : -1) * (1 - R() ** 2) * 0.94
    const z = p.z + R() * 0.2
    const r = petals ? 0.018 + R() * 0.019 : 0.007 + R() ** 3 * 0.032
    obj.position.set(x, heightAt(x, z) + (petals ? 0.007 : 0.001), z)
    obj.rotation.set(0.2 * R(), R() * Math.PI, 0.2 * R())
    obj.scale.set(r, petals ? 0.003 : r * 0.48, r * (0.48 + 0.35 * R()))
    obj.updateMatrix()
    mesh.setMatrixAt(i, obj.matrix)
    mesh.setColorAt(i, c.set(colors[i % colors.length]).multiplyScalar(0.7 + R() * 0.5))
  }
  mesh.receiveShadow = true
  return mesh
}

export function Terrain({ compact }) {
  const ground = useMemo(() => new THREE.Mesh(terrainMesh(compact), soilMaterial()), [compact])
  const stones = useMemo(() => scatter(false, compact), [compact])
  const petals = useMemo(() => scatter(true, compact), [compact])
  return <>
    <primitive object={ground} receiveShadow />
    <primitive object={stones} />
    <primitive object={petals} />
  </>
}
