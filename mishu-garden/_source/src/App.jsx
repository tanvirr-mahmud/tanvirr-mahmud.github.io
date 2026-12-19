import { Component, Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import World from './World'
import Overlay from './ui/Overlay'
import { REEL, CODE, SCENE_H } from './night/tod'
import { CodeEditor } from './night/CodeEditor'
import { ReelOverlay } from './night/Reel'

import { quality, maxDpr, AdaptiveResolution } from './performance'

export default class App extends Component {
  state = { error: false }
  static getDerivedStateFromError() { return { error: true } }
  componentDidCatch() { document.getElementById('welcome')?.remove() }
  render() {
    if (this.state.error) return (
      <main className="welcome" role="alert">
        <strong>For you, MISHU</strong>
        <p>The garden needs WebGL 2. Try a recent browser with graphics acceleration enabled.</p>
        <button className="pill" onClick={() => location.reload()}>Try again</button>
      </main>
    )
    return <Garden />
  }
}

function Garden() {
  return (
    <>
      <div style={CODE ? { position: 'fixed', left: 0, top: 0, width: '100%', height: SCENE_H } : { position: 'fixed', inset: 0 }}>
      <Canvas
        frameloop={REEL ? 'never' : 'always'}
        shadows={quality === 'high'}
        dpr={maxDpr(innerWidth, innerHeight)}
        gl={{ preserveDrawingBuffer: REEL, antialias: false, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        camera={{ fov: CODE ? 48 : 55, near: 0.05, far: 2000, position: [26, 46, 118] }}
      >
        <Suspense fallback={null}>
          {!REEL && <AdaptiveResolution />}
          <World quality={quality} />
        </Suspense>
      </Canvas>
      </div>
      {CODE && <><style>{'html,body,#root{background:#000 !important}'}</style><CodeEditor /></>}
      {REEL ? <ReelOverlay /> : <Overlay />}
    </>
  )
}
