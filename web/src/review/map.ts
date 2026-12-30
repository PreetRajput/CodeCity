import { heightFor, layout, type Building, type Layout } from '../city/layout'
import type { Comparison, Status } from './compare'

export type View = 'before' | 'changes' | 'after'
export type Filter = 'all' | 'related' | 'changed' | Exclude<Status, 'unchanged'>
export const colors = { added: '#3ae6a0', removed: '#ff526b', modified: '#ff982f', unchanged: '#506b93' }

// Choose the taller version for the common footprint. Filtering or changing
// direction only changes visibility and height, never the assigned world position.
export function planCity(review: Comparison) {
  const classes = new Map([...review.classes].map(([id, c]) => [id,
    c.before && c.after && c.before.methods.length > c.after.methods.length ? c.before : c.owner]))
  const plan = layout({ classes })
  for (const [id, lot] of plan.buildings)
    lot.color = colors[review.classes.get(id)!.status]
  return plan
}

export function cityView(plan: Layout, review: Comparison, view: View, filter: Filter): Layout {
  const buildings = new Map<string, Building>()
  for (const [id, lot] of plan.buildings) {
    const c = review.classes.get(id)!
    const owner = view === 'changes' ? c.owner : c[view]
    if (!owner) continue
    if (filter === 'related' ? !review.related.has(id) :
      filter === 'changed' ? c.status === 'unchanged' : filter !== 'all' && filter !== c.status) continue
    buildings.set(id, { ...lot, owner, height: heightFor(owner, lot.variant) })
  }
  return { plan, buildings, span: plan.span, districts: plan.districts.filter(d =>
    d.buildings.some(b => buildings.has(b.owner.id))) }
}
