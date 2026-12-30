import { Component, useRef, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { Box, Database, Focus, Layers3, Minus, Mouse, Plus, RotateCw, Route, Workflow } from 'lucide-react'
import type { CodeClass, Neighbors, Path } from '../graph'
import { Scene, roof, type ViewAction } from './Scene'
import type { District, Layout, Point } from './layout'

const icons: Record<string, typeof Box> = { Controllers: Route, Services: Workflow, Data: Database, Models: Box }

function districtAnchor(d: District): Point {
  const [x, , z] = d.center
  if (x <= 0 && z <= 0) return [x - d.width * 0.55, 5, z - d.width * 0.55]
  if (x > 0 && z <= 0) return [x + d.width * 0.62, -0.85, z + 1.8]
  if (x <= 0) return [x + 1.8, -0.85, z + d.width * 0.62]
  return [x + 4.4, -1.3, z + 4.4]
}

interface Props {
  layout: Layout
  focus?: { id: string; method?: string }
  path?: Path
  selected?: CodeClass
  neighbors?: Neighbors
  paused: boolean
  cursor?: number
  onSelect: (item: CodeClass) => void
}

class CanvasBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <p className="empty">3D rendering is unavailable. Enable WebGL 2 to see the map.
      You can still explore classes and request paths.</p> : this.props.children
  }
}

export function City(props: Props) {
  const { layout, path, selected, neighbors, cursor } = props
  const [hovered, setHover] = useState<CodeClass>()
  const [showLabels, setLabels] = useState(true)
  const control = useRef<((action: ViewAction) => void) | null>(null)
  const labels = useRef<HTMLDivElement>(null)
  const step = cursor === undefined ? undefined : path?.steps[cursor]
  const highlighted = hovered && layout.buildings.has(hovered.id) ? hovered : selected ?? step?.owner
  const pins = new Map<string, number[]>()
  path?.steps.forEach(({ owner }, i) => {
    if (cursor === undefined || i <= cursor) pins.set(owner.id, [...pins.get(owner.id) ?? [], i + 1])
  })
  const dense = layout.districts.length > 6
  const districts = dense ? [...layout.districts].sort((a, b) => b.buildings.length - a.buildings.length).slice(0, 5)
    : layout.districts
  const tool = (action: ViewAction, title: string, Icon: typeof Focus) =>
    <button className="icon" aria-label={title} title={title} onClick={() => control.current?.(action)}><Icon /></button>

  return <section className="city" data-testid="city" aria-label="Interactive 3D city">
    <CanvasBoundary>
      <Canvas orthographic camera={{ near: 0.1, far: 2500 }} flat dpr={[1, 1.75]} frameloop="demand"
        gl={{ antialias: true, alpha: true }} style={{ cursor: hovered ? 'pointer' : 'grab' }}
        onPointerLeave={() => setHover(undefined)}>
        <Scene {...props} labels={labels} control={control} hovered={hovered} onHover={setHover} />
      </Canvas>
    </CanvasBoundary>
    <div className="map-labels" ref={labels} aria-hidden="true">
      {showLabels && districts.map(d => {
        const Icon = icons[d.label] ?? Box
        const anchor = dense ? [d.center[0], 5, d.center[2]] : districtAnchor(d)
        return <span className="district" key={d.name} data-point={anchor.join(',')} style={{ color: d.color }}>
          <Icon size={15} />{dense ? d.label.split('.').at(-1) : d.label}</span>
      })}
      {[...pins].map(([id, numbers]) => {
        const b = layout.buildings.get(id)!
        return <span className="pin" key={id} data-building={b.owner.name}
          data-point={roof(b).join(',')}>{numbers.join('·')}</span>
      })}
      {highlighted && <span className="hover-label" data-point={roof(layout.buildings.get(highlighted.id)!).join(',')}>
        {highlighted.name}{step?.owner === highlighted ? '.' + step.method.name + '()' :
          props.focus?.id === highlighted.id && props.focus.method && '.' + props.focus.method + '()'}
      </span>}
    </div>
    {neighbors && <div className="dependency-key floating">
      <span className="outgoing">Outgoing</span><span className="incoming">Incoming</span>
      <span>Dashed · inferred</span>
      {neighbors.incoming.length + neighbors.outgoing.length > 24 && <span>Up to 24 shown</span>}
    </div>}
    <button className="label-toggle floating" title="Toggle district names" aria-pressed={showLabels}
      onClick={() => setLabels(!showLabels)}><Layers3 size={16} />Districts<span className="switch" /></button>
    <div className="map-controls floating">
      {tool('in', 'Zoom in', Plus)}
      {tool('out', 'Zoom out', Minus)}
      <hr />
      {tool('rotate', 'Rotate view', RotateCw)}
      {tool('reset', 'Reset camera', Focus)}
    </div>
    <div className="map-hint"><Mouse size={15} /> Drag to orbit <i /> Scroll to zoom <i /> Right-drag to pan</div>
  </section>
}
