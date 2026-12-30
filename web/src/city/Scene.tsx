import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { CodeClass, Neighbors, Path } from '../graph'
import { buildCity } from './architecture'
import type { Building, Layout, Point } from './layout'

export type ViewAction = 'reset' | 'in' | 'out' | 'rotate'
export interface SceneProps {
  layout: Layout
  focus?: { id: string; method?: string }
  path?: Path
  selected?: CodeClass
  neighbors?: Neighbors
  paused: boolean
  cursor?: number
  hovered?: CodeClass
  onHover: (item?: CodeClass) => void
  onSelect: (item: CodeClass) => void
  labels: RefObject<HTMLDivElement | null>
  control: RefObject<((action: ViewAction) => void) | null>
}

function CameraRig({ layout, labels, control, focus }: SceneProps) {
  const { camera, gl, size, invalidate } = useThree()
  const controls = useMemo(() => new OrbitControls(camera, gl.domElement), [camera, gl])
  const motion = useRef<{ target: THREE.Vector3; position: THREE.Vector3; zoom: number } | null>(null)
  const lastFit = useRef(0)
  const lastLayout = useRef<Layout>(undefined)
  const followed = useRef(false)
  // Project newly toggled HTML labels even when there's no animated path.
  useLayoutEffect(() => { invalidate() })
  useLayoutEffect(() => {
    const fit = Math.min(size.width * 0.92 / layout.span, size.height * 0.92 / (layout.span * 0.49 + 6.8))
    const center = new THREE.Vector3(0, 2.15, 0)
    const start = new THREE.Vector3(28, 24, 28).multiplyScalar(Math.max(1, layout.span / 28)).add(center)
    if (lastLayout.current !== (layout.plan ?? layout)) {
      lastLayout.current = layout.plan ?? layout
      controls.target.copy(center)
      camera.position.copy(start)
      camera.zoom = fit
    } else camera.zoom *= fit / lastFit.current
    lastFit.current = fit
    controls.enableDamping = true
    controls.dampingFactor = 0.12
    controls.zoomSpeed = 0.9
    controls.minZoom = fit * 0.52
    controls.maxZoom = Math.max(fit * 3.8, 55)
    controls.minPolarAngle = 0.2
    controls.maxPolarAngle = 1.36
    controls.panSpeed = 0.86
    controls.update()
    camera.updateProjectionMatrix()
    const stop = () => { motion.current = null }
    controls.addEventListener('start', stop)
    const redraw = () => invalidate()
    controls.addEventListener('change', redraw)
    control.current = action => {
      const reset = action === 'reset'
      const target = reset ? center : controls.target.clone()
      const position = reset ? start : camera.position.clone()
      if (action === 'rotate') {
        position.sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4).add(target)
      }
      const scale = action === 'in' ? 1.3 : action === 'out' ? 1 / 1.3 : 1
      const zoom = reset ? fit : THREE.MathUtils.clamp((motion.current?.zoom ?? camera.zoom) * scale,
        controls.minZoom, controls.maxZoom)
      motion.current = { target, position, zoom }
      invalidate()
    }
    invalidate()
    return () => {
      stop()
      controls.removeEventListener('start', stop)
      controls.removeEventListener('change', redraw)
    }
  }, [layout, size, controls, camera, control, invalidate])
  useLayoutEffect(() => {
    const lot = focus && layout.buildings.get(focus.id)
    if (!lot) {
      if (followed.current) control.current?.('reset')
      followed.current = false
      return
    }
    followed.current = true
    const target = new THREE.Vector3(...lot.center)
    target.y = lot.height / 2
    const position = camera.position.clone().sub(controls.target).add(target)
    const zoom = THREE.MathUtils.clamp(Math.min(size.width / 10, size.height / (lot.height + 6)),
      controls.minZoom, controls.maxZoom)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      camera.position.copy(position)
      controls.target.copy(target)
      camera.zoom = zoom
      camera.updateProjectionMatrix()
      controls.update()
    } else motion.current = { position, target, zoom }
    invalidate()
  }, [focus, layout, camera, size, controls, control, invalidate])
  useEffect(() => () => controls.dispose(), [controls])

  const point = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, dt) => {
    const move = motion.current
    if (move) {
      const t = 1 - Math.exp(-Math.min(dt, 0.05) * 13)
      camera.position.lerp(move.position, t)
      controls.target.lerp(move.target, t)
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, move.zoom, t)
      if (camera.position.distanceTo(move.position) + Math.abs(camera.zoom - move.zoom) < 0.025) {
        camera.position.copy(move.position)
        controls.target.copy(move.target)
        camera.zoom = move.zoom
        motion.current = null
      }
      camera.updateProjectionMatrix()
      invalidate()
    }
    controls.update()
    camera.updateMatrixWorld()
    labels.current?.querySelectorAll<HTMLElement>('[data-point]').forEach(el => {
      point.fromArray(el.dataset.point!.split(',').map(Number)).project(camera)
      const x = (point.x + 1) * size.width / 2, y = (1 - point.y) * size.height / 2
      el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%, -50%)`
      el.style.visibility = 'visible'
    })
  })
  return null
}

function Grid() {
  return <mesh position={[0, -0.84, 0]} rotation={[-Math.PI / 2, 0, 0]}>
    <planeGeometry args={[1200, 1200]} />
    <shaderMaterial transparent depthWrite={false}
      vertexShader={`
        varying vec2 coord;
        void main() {
          coord = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`}
      fragmentShader={`
        varying vec2 coord;
        void main() {
          vec2 p = coord / 1.45;
          vec2 grid = abs(fract(p - .5) - .5) / fwidth(p);
          float line = 1. - min(min(grid.x, grid.y), 1.);
          float dotAlpha = 1. - smoothstep(.1, 1.55, length(grid));
          float fade = 1. - smoothstep(8., 36., length(coord));
          gl_FragColor = vec4(.26, .51, .76, (.13 * line + .24 * dotAlpha) * fade);
        }`} />
  </mesh>
}

const roof = (b: Building): Point => [b.center[0], b.height + 0.92, b.center[2]]
export { roof }

function Arc({ from, to, inferred, tint, paused }: {
  from: Building; to: Building; inferred: boolean; tint?: string; paused: boolean
}) {
  const color = tint ?? (inferred ? '#ffbd55' : '#61f5ff')
  const curve = useMemo(() => {
    const a = new THREE.Vector3(...roof(from)), c = new THREE.Vector3(...roof(to))
    const b = a.clone().lerp(c, 0.5)
    b.y = Math.max(a.y, c.y) + Math.max(2.5, a.distanceTo(c) * 0.42)
    return new THREE.QuadraticBezierCurve3(a, b, c)
  }, [from, to])

  const pulse = useRef<THREE.Mesh>(null)
  const animate = !paused && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  useFrame(({ clock, invalidate }) => {
    if (!animate || !pulse.current || document.hidden) return
    curve.getPointAt((clock.elapsedTime * 0.38) % 1, pulse.current.position)
    invalidate()
  })
  const pieces = useMemo(() => {
    if (!inferred) return [curve]
    const count = Math.min(32, Math.max(4, Math.round(curve.getLength() / 0.57)))
    return Array.from({ length: count }, (_, i) =>
      new THREE.LineCurve3(curve.getPointAt(i / count), curve.getPointAt((i + 0.62) / count)))
  }, [curve, inferred])
  return <>
    {pieces.map((segment, i) => <mesh key={i} renderOrder={5}>
      <tubeGeometry args={[segment, inferred ? 1 : 48, 0.054, 6, false]} />
      <meshBasicMaterial color={color} depthTest={false} transparent />
    </mesh>)}
    <mesh renderOrder={4}>
      <tubeGeometry args={[curve, 48, 0.135, 6, false]} />
      <meshBasicMaterial color={color} transparent opacity={0.14} blending={THREE.AdditiveBlending} depthTest={false} />
    </mesh>
    {animate && <mesh ref={pulse} renderOrder={6}>
      <sphereGeometry args={[0.096, 10, 8]} />
      <meshBasicMaterial color="#ffffff" depthTest={false} transparent />
    </mesh>}
  </>
}

// One invisible instanced mesh handles picking for all buildings.
function Picking({ layout, onHover, onSelect }: SceneProps) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const lots = useMemo(() => [...layout.buildings.values()], [layout])
  useLayoutEffect(() => {
    const mesh = ref.current!
    const matrix = new THREE.Matrix4()
    lots.forEach(({ center: [x, , z], width, height, variant }, i) => {
      matrix.makeScale(width + 0.11, height + 0.24, width * (variant % 2 ? 0.85 : 1) + 0.11)
      mesh.setMatrixAt(i, matrix.setPosition(x, height / 2 + 0.12, z))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [lots])
  return <instancedMesh ref={ref} args={[undefined, undefined, lots.length]}
    onPointerMove={event => {
      event.stopPropagation()
      if (event.instanceId !== undefined) onHover(lots[event.instanceId].owner)
    }}
    onPointerLeave={() => onHover(undefined)}
    onClick={event => {
      event.stopPropagation()
      if (event.delta < 5 && event.instanceId !== undefined) onSelect(lots[event.instanceId].owner)
    }}>
    <boxGeometry />
    <meshBasicMaterial visible={false} />
  </instancedMesh>
}

function Highlight({ b, selected }: { b: Building; selected: boolean }) {
  const w = b.width, d = w * (b.variant % 2 ? 0.85 : 1)
  return <group position={b.center}>
    {selected && <mesh position={[0, b.height / 2 + 0.12, 0]}>
      <boxGeometry args={[w + 0.11, b.height + 0.24, d + 0.11]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.19} depthWrite={false} />
    </mesh>}
    <mesh position={[0, b.height + 0.14, 0]}>
      <boxGeometry args={[w + 0.16, 0.04, d + 0.16]} />
      <meshBasicMaterial color={selected ? 'white' : '#aeffff'} />
    </mesh>
    <mesh position={[0, 0.09, 0]}>
      <boxGeometry args={[w + 0.55, 0.05, d + 0.55]} />
      <meshBasicMaterial color={selected ? 'white' : '#61f5ff'} />
    </mesh>
  </group>
}

function CityMesh({ layout }: { layout: Layout }) {
  const { invalidate } = useThree()
  const plan = layout.plan ?? layout
  const { geometry, ranges } = useMemo(() => buildCity(plan), [plan])
  useEffect(() => () => geometry.dispose(), [geometry])
  const initial = useMemo(() => plan === layout ? undefined : geometry.attributes.position.array.slice(), [geometry, plan])
  const motion = useRef<{ id: string; start: number; end: number; from: number; to: number }[]>([])
  const scales = useRef(new Map<string, number>())
  const elapsed = useRef(0)
  useLayoutEffect(() => {
    if (!initial) return
    motion.current = []
    for (const [id, [start, end]] of ranges) {
      const lot = plan.buildings.get(id)!
      const to = (layout.buildings.get(id)?.height ?? 0) / lot.height
      const from = scales.current.get(id) ?? 1
      if (from !== to) motion.current.push({ id, start, end, from, to })
    }
    elapsed.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0
    invalidate()
  }, [layout, plan, ranges, initial, invalidate])
  useFrame((_, delta) => {
    if (!initial || !motion.current.length) return
    elapsed.current = Math.min(1, elapsed.current + Math.min(delta, 0.05) * 2)
    const t = THREE.MathUtils.smoothstep(elapsed.current, 0, 1)
    const position = geometry.attributes.position
    for (const { id, start, end, from, to } of motion.current) {
      const scale = THREE.MathUtils.lerp(from, to, t)
      scales.current.set(id, scale)
      for (let i = start; i < end; i++)
        position.setY(i, scale > 0 ? initial[i * 3 + 1] * scale : -1)
    }
    position.needsUpdate = true
    if (t === 1) motion.current = []
    else invalidate()
  })
  return <mesh geometry={geometry}><meshBasicMaterial vertexColors /></mesh>
}

export function Scene(props: SceneProps) {
  const { layout, path, hovered, selected, cursor, neighbors } = props
  const building = (owner: CodeClass) => layout.buildings.get(owner.id)
  const route = path?.steps.slice(0, cursor === undefined ? undefined : cursor + 1)
    .map(s => building(s.owner)!) ?? []
  const focus = selected && building(selected)
  const links = neighbors && focus ? (['outgoing', 'incoming'] as const).flatMap(direction =>
    neighbors[direction].filter(link => building(link.owner)).slice(0, 12).map(link => {
      const other = building(link.owner)!
      const outgoing = direction === 'outgoing'
      return { from: outgoing ? focus : other, to: outgoing ? other : focus,
        tint: outgoing ? '#60ecff' : '#cc98ff', inferred: link.confidence === 'inferred' }
    })) : []
  const highlights = new Set([...route, focus, hovered && building(hovered), ...links.flatMap(l => [l.from, l.to])])
  return <>
    <CameraRig {...props} />
    <Grid />
    <CityMesh layout={layout} />
    {!!layout.buildings.size && <Picking {...props} />}
    {[...highlights].map(b => b && <Highlight key={b.owner.id} b={b}
      selected={hovered === b.owner || selected === b.owner || (cursor !== undefined && b === route[cursor])} />)}
    {links.map(link => <Arc key={link.from.owner.id + '>' + link.to.owner.id} {...link} paused={props.paused} />)}
    {route.map((b, i) => i > 0 && b !== route[i - 1] &&
      <Arc key={i} from={route[i - 1]} to={b} paused={props.paused}
        inferred={path!.steps[i].incoming!.confidence === 'inferred'} />)}
  </>
}
