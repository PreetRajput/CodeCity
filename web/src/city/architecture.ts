import * as THREE from 'three'
import type { Building, District, Layout } from './layout'

// Batch the opaque city into a single draw call, including facade details.
// Face shading is baked into the vertex colors to keep tiny windows crisp.
const lights = [0.51, 0.65, 1, 0.29, 0.78, 0.44]

class Blocks {
  private boxes = 0
  private positions: Float32Array
  private colors: Uint16Array
  private indices: Uint32Array
  private cube = new THREE.BoxGeometry()
  get offset() { return this.boxes * 24 }

  constructor(capacity: number) {
    this.positions = new Float32Array(capacity * 72)
    this.colors = new Uint16Array(capacity * 72)
    this.indices = new Uint32Array(capacity * 36)
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number,
      shade: THREE.ColorRepresentation, lit = false) {
    if (this.offset * 3 === this.positions.length) {
      const next = this.boxes * 2
      const positions = new Float32Array(next * 72), colors = new Uint16Array(next * 72), indices = new Uint32Array(next * 36)
      positions.set(this.positions)
      colors.set(this.colors)
      indices.set(this.indices)
      this.positions = positions
      this.colors = colors
      this.indices = indices
    }
    const color = new THREE.Color(shade)
    const start = this.offset
    const points = this.cube.attributes.position
    for (let i = 0; i < points.count; i++) {
      const k = (start + i) * 3
      this.positions[k] = x + points.getX(i) * w
      this.positions[k + 1] = y + points.getY(i) * h
      this.positions[k + 2] = z + points.getZ(i) * d
      const light = (lit ? 1 : lights[i >> 2]) * 65535
      this.colors[k] = Math.round(color.r * light)
      this.colors[k + 1] = Math.round(color.g * light)
      this.colors[k + 2] = Math.round(color.b * light)
    }
    const index = this.cube.index!.array
    for (let i = 0; i < index.length; i++) this.indices[this.boxes * 36 + i] = index[i] + start
    this.boxes++
  }

  geometry() {
    this.cube.dispose()
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions.subarray(0, this.offset * 3), 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors.subarray(0, this.offset * 3), 3, true))
    const indices = this.indices.subarray(0, this.boxes * 36)
    geometry.setIndex(new THREE.BufferAttribute(this.offset < 65535 ? Uint16Array.from(indices) : indices, 1))
    return geometry
  }
}

const blend = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t)

function terrain(blocks: Blocks, { center: [x, , z], width, color, buildings }: District, compact: boolean) {
  const edge = width / 2
  const asphalt = blend('#101b32', color, 0.048)
  blocks.box(x, -0.45, z, width, 0.67, width, '#243653')
  blocks.box(x, -0.32, z, width + 0.018, 0.042, width + 0.018, color, true)
  blocks.box(x, -0.09, z, width, 0.18, width, asphalt)
  if (compact) return
  for (const dir of [-1, 1]) {
    const border = dir * (edge - 0.16)
    blocks.box(x + border, 0, z, 0.045, 0.026, width - 0.3, color)
    blocks.box(x, 0, z + border, width - 0.3, 0.026, 0.045, color)
    for (let k = -3; k <= 3; k++) {
      const spacing = 0.25 * (edge - 0.3)
      const stripe = blend('#243757', color, 0.3)
      blocks.box(x + border, 0.02, z + k * spacing, 0.13, 0.04, 0.08, stripe)
      blocks.box(x + k * spacing, 0.02, z + border, 0.08, 0.04, 0.13, stripe)
    }
  }
  if (buildings.length > 5) return
  // Dashed road dividers and small groups of planted conifers on the verge.
  for (let i = -10; i <= 10; i++) {
    if (Math.abs(i) < (buildings.length === 5 ? 4 : 1)) continue
    const s = i * width / 23
    blocks.box(x + s, 0.004, z, 0.19, 0.014, 0.028, '#879ab7')
    blocks.box(x, 0.004, z + s, 0.028, 0.014, 0.19, '#879ab7')
  }
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const tx = x + a * (edge - 0.68 - j * 0.42)
        const tz = z + b * (edge - 0.6)
        const h = [0.44, 0.67, 0.36][j]
        blocks.box(tx, 0.12, tz, 0.08, 0.24, 0.08, '#71819c')
        blocks.box(tx, h * 0.5 + 0.2, tz, 0.29, h, 0.29, blend('#215769', color, 0.18))
        blocks.box(tx, h + 0.21, tz, 0.21, 0.12, 0.21, blend('#287781', color, 0.25))
      }
      for (const offset of [0.58, edge - 0.58]) {
        const lx = x + a * offset, lz = z + b * (edge - offset)
        blocks.box(lx, 0.26, lz, 0.037, 0.52, 0.037, '#6c87a4')
        blocks.box(lx, 0.55, lz, 0.1, 0.09, 0.1, '#d5eeff', true)
      }
    }
  }
}

function tower(blocks: Blocks, b: Building) {
  const { center: [x, , z], width: w, height: h, color, variant } = b
  const depth = w * (variant % 2 ? 0.85 : 1)
  const tint = (amount: number) => blend('#111c38', color, amount)
  blocks.box(x, 0.05, z, w + 0.44, 0.1, depth + 0.44, tint(0.19))
  blocks.box(x, 0.14, z, w + 0.31, 0.1, depth + 0.31, tint(0.05))
  blocks.box(x, h / 2, z, w, h, depth, tint(0.13))
  blocks.box(x, 0.27, z, w + 0.05, 0.045, depth + 0.05, color)
  const stories = Math.max(2, Math.floor((h - 0.32) / 0.36))
  for (let side = 0; side < 4; side++) {
    const length = side % 2 ? depth : w
    const sign = side < 2 ? 1 : -1
    const strip = (offset: number, y: number, width: number, height: number, shade: THREE.Color, lit = false) => {
      if (side % 2) blocks.box(x + sign * w / 2, y, z + offset, 0.036, height, width, shade, lit)
      else blocks.box(x + offset, y, z + sign * depth / 2, width, height, 0.036, shade, lit)
    }
    const columns = variant === 1 ? 3 : variant === 2 ? 7 : 5
    for (let level = 0; level < stories; level++) {
      const y = 0.42 + (level + 0.36) * (h - 0.57) / stories
      strip(0, y, length - 0.13, 0.237, tint(0.022))
      for (let j = 0; j < columns; j++) {
        const unit = (length - 0.26) / columns
        const seed = (level * 31 + j * 7 + side * 13 + variant) % 17
        const shade = seed < 2 ? blend(color, '#ffffff', 0.68) : tint(seed < 6 ? 0.93 : seed < 11 ? 0.42 : 0.052)
        const o = (j + 0.5 - columns / 2) * unit
        if (side % 2) blocks.box(x + sign * (w / 2 + 0.022), y, z + o, 0.03, 0.165, unit * 0.76, shade, seed < 5)
        else blocks.box(x + o, y, z + sign * (depth / 2 + 0.022), unit * 0.76, 0.165, 0.03, shade, seed < 5)
      }
    }
    for (const dir of [-1, 1]) strip(dir * (length / 2 - 0.04), h / 2, 0.072, h, tint(0.53))
  }
  blocks.box(x, h, z, w + 0.11, 0.136, depth + 0.11, tint(0.28))
  blocks.box(x, h + 0.068, z, w + 0.12, 0.038, depth + 0.12, color, true)
  blocks.box(x, h + 0.109, z, w - 0.09, 0.07, depth - 0.09, tint(0.18))
  const setback = variant === 0 || variant === 3
  blocks.box(x - 0.12, h + 0.24, z - 0.12, w * 0.56, setback ? 0.4 : 0.2, depth * 0.49, tint(0.38))
  if (setback) blocks.box(x - 0.12, h + 0.45, z - 0.12, w * 0.45, 0.052, depth * 0.38, tint(0.13))
  for (const j of [-1, 0, 1])
    blocks.box(x + w * 0.32, h + 0.23, z + j * 0.26, w * 0.13, 0.18, 0.18, tint(0.56))
  if (h > 3) {
    blocks.box(x - w * 0.28, h + 0.53, z - depth * 0.28, 0.044, 0.88, 0.044, tint(0.72))
    blocks.box(x - w * 0.28, h + 1, z - depth * 0.28, 0.092, 0.092, 0.092, '#fff1dc', true)
  }
}

function compactTower(blocks: Blocks, { center: [x, , z], width: w, height: h, variant, color }: Building) {
  const d = w * (variant % 2 ? 0.85 : 1)
  blocks.box(x, h / 2, z, w, h, d, blend('#162038', color, 0.19))
  const floors = Math.min(6, Math.floor(h / 0.55))
  for (let i = 1; i <= floors; i++) {
    blocks.box(x, h * i / (floors + 1), z, w + 0.02, 0.14, d + 0.02, color)
  }
  blocks.box(x, h, z, w + 0.08, 0.12, d + 0.08, color)
  blocks.box(x, h + 0.21, z, w * 0.65, 0.34, d * 0.65, blend('#162038', color, 0.44))
}

export function buildCity(layout: Layout) {
  const blocks = new Blocks(layout.buildings.size > 60 ? layout.buildings.size * 9 + layout.districts.length * 3 : 4096)
  const ranges = new Map<string, [number, number]>()
  const compact = layout.buildings.size > 60
  const draw = compact ? compactTower : tower
  for (const district of layout.districts) {
    terrain(blocks, district, compact || district.width < 5)
    for (const building of district.buildings) {
      const start = blocks.offset
      draw(blocks, building)
      ranges.set(building.owner.id, [start, blocks.offset])
    }
  }
  return { geometry: blocks.geometry(), ranges }
}
