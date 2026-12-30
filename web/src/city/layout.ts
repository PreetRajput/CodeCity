import { groupBy, type CodeClass, type Graph } from '../graph'

export type Point = [number, number, number]
export interface Building {
  owner: CodeClass
  center: Point
  height: number
  width: number
  color: string
  variant: number
}
export interface District {
  name: string
  label: string
  center: Point
  width: number
  color: string
  buildings: Building[]
}
export interface Layout {
  districts: District[]
  buildings: Map<string, Building>
  span: number
  plan?: Layout
}

export const heightFor = (owner: CodeClass, variant: number) =>
  1.25 + Math.min(7, owner.methods.length) * 0.82 + variant * 0.16

export const shortName = (name: string) => name.split('.').pop() || '(global)'
const palette = ['#56adff', '#ad8aff', '#37e3bd', '#ffae64', '#f790ca', '#99dd79']
const roles = ['Controllers', 'Services', 'Data', 'Models']

// Place conventional layers in reading order around the diamond. Neither
// district positions nor building geometry imply a dependency.
export function layout(graph: Pick<Graph, 'classes'>): Layout {
  const groups = groupBy([...graph.classes.values()], c => c.namespace)
  const priority = (name: string) => (roles.indexOf(shortName(name)) + 5) % 5
  const names = [...groups.keys()].sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
  const columns = Math.max(1, Math.ceil(Math.sqrt(names.length)))
  const rows = Math.max(1, Math.ceil(names.length / columns))
  const largest = Math.max(2, ...[...groups.values()].map(g => Math.ceil(Math.sqrt(g.length))))
  const pitch = 9.85 + (largest - 3) * 2.5
  const packed = names.length > 6 || largest > 4
  const labels = groupBy(names, shortName)
  const sizes = names.map(n => Math.ceil(Math.sqrt(groups.get(n)!.length)) * 2.55 + 1.5)
  const target = Math.sqrt(sizes.reduce((sum, w) => sum + (w + 0.85) ** 2, 0))
  const slots = new Map<number, Point>()
  let left = 0, top = 0, height = 0, right = 0
  if (packed) {
    // Pack variable-sized districts in descending shelves. One large namespace
    // should not force every other parcel to reserve the same footprint.
    for (const i of sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a])) {
      const size = sizes[i] + 0.85
      if (left && left + size > target) { top += height; left = height = 0 }
      slots.set(i, [left + size / 2, 0, top + size / 2])
      height = Math.max(height, size)
      left += size
      right = Math.max(right, left)
    }
  }
  const buildings = new Map<string, Building>()
  const districts = names.map((name, i) => {
    const label = labels.get(shortName(name))!.length > 1 ? name : shortName(name)
    const color = palette[i % palette.length]
    const col = Math.floor(i / rows)
    const row = col % 2 ? i % rows : rows - 1 - i % rows
    const x = packed ? slots.get(i)![0] - right / 2 : (col - (columns - 1) / 2) * pitch
    const z = packed ? slots.get(i)![2] - (top + height) / 2 : (row - (rows - 1) / 2) * pitch
    const members = groups.get(name)!.sort((a, b) => b.methods.length - a.methods.length || a.id.localeCompare(b.id))
    const side = Math.ceil(Math.sqrt(members.length))
    const width = packed ? sizes[i] : pitch - 0.85
    const items = members.map((owner, j): Building => {
      // Large lots on four corners with a compact central lot for a fifth type.
      const lots = members.length === 5
        ? [[-1, -1], [-1, 1], [0, 0], [1, 1], [1, -1]]
        : [[-1, 1], [-1, -1], [1, 1], [1, -1]]
      const spacing = members.length === 5 ? 0.257 : 0.228
      const [dx, dz] = members.length <= 5 ? lots[j].map(n => members.length === 1 ? 0 : n * width * spacing)
        : [(j % side - (side - 1) / 2) * 2.35, (Math.floor(j / side) - (side - 1) / 2) * 2.35]
      const variant = (i * 3 + j) % 5
      const height = heightFor(owner, variant)
      return {
        owner, color, variant, center: [x + dx, 0, z + dz],
        width: members.length > 5 ? 1.68 : members.length === 5 ? 1.83 : 2.19 + (variant % 3) * 0.09, height,
      }
    })
    for (const item of items) buildings.set(item.owner.id, item)
    return { name, label, color, center: [x, 0, z] as Point, width, buildings: items }
  })
  const span = (packed ? right + top + height : (columns + rows) * pitch) / Math.SQRT2
  return { districts, buildings, span }
}
