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
}

export const shortName = (name: string) => name.split('.').pop() || '(global)'
const palette = ['#56adff', '#ad8aff', '#37e3bd', '#ffae64', '#f790ca', '#99dd79']
const roles = ['Controllers', 'Services', 'Data', 'Models']

// Place conventional layers in reading order around the diamond. Neither
// district positions nor building geometry imply a dependency.
export function layout(graph: Graph): Layout {
  const groups = groupBy([...graph.classes.values()], c => c.namespace)
  const priority = (name: string) => (roles.indexOf(shortName(name)) + 5) % 5
  const names = [...groups.keys()].sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
  const columns = Math.max(1, Math.ceil(Math.sqrt(names.length)))
  const rows = Math.max(1, Math.ceil(names.length / columns))
  const side = Math.max(2, ...[...groups.values()].map(g => Math.ceil(Math.sqrt(g.length))))
  const width = 9 + (side - 3) * 2.5
  const pitch = width + 0.85
  const buildings = new Map<string, Building>()
  const districts = names.map((name, i) => {
    const label = names.filter(n => shortName(n) === shortName(name)).length > 1 ? name : shortName(name)
    const color = palette[i % palette.length]
    const col = Math.floor(i / rows)
    const row = col % 2 ? i % rows : rows - 1 - i % rows
    const x = (col - (columns - 1) / 2) * pitch
    const z = (row - (rows - 1) / 2) * pitch
    const members = groups.get(name)!.sort((a, b) => b.methods.length - a.methods.length || a.id.localeCompare(b.id))
    const items = members.map((owner, j): Building => {
      // Large lots on four corners with a compact central lot for a fifth type.
      const lots = members.length === 5
        ? [[-1, -1], [-1, 1], [0, 0], [1, 1], [1, -1]]
        : [[-1, 1], [-1, -1], [1, 1], [1, -1]]
      const spacing = members.length === 5 ? 0.257 : 0.228
      const [dx, dz] = members.length <= 5 ? lots[j].map(n => members.length === 1 ? 0 : n * width * spacing)
        : [(j % side - (side - 1) / 2) * 2.35, (Math.floor(j / side) - (side - 1) / 2) * 2.35]
      const variant = (i * 3 + j) % 5
      const height = 1.25 + Math.min(7, owner.methods.length) * 0.82 + variant * 0.16
      return {
        owner, color, variant, center: [x + dx, 0, z + dz],
        width: members.length > 5 ? 1.68 : members.length === 5 ? 1.83 : 2.19 + (variant % 3) * 0.09, height,
      }
    })
    for (const item of items) buildings.set(item.owner.id, item)
    return { name, label, color, center: [x, 0, z] as Point, width, buildings: items }
  })
  return { districts, buildings, span: (columns + rows) * pitch / Math.SQRT2 }
}
