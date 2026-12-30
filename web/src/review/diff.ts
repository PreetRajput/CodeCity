import { diffArrays } from 'diff'
import type { CodeClass, Graph } from '../graph'
import { parts } from './compare'

export interface Line { file: string; number: number; text: string }
export type Row = { left?: Line; right?: Line; same: boolean }

type Target = CodeClass | string

function lines(graph: Graph, item?: Target, limit = 50000) {
  const result: Line[] = []
  const sections = typeof item === 'string'
    ? [{ file: item, line: 1, text: graph.sources![item].replace(/\r\n?/g, '\n') }]
    : parts(graph, item)
  for (const part of sections) {
    const section = part.text.split('\n', limit - result.length + 1)
    if (section.length + result.length > limit) return
    section.forEach((text, i) => result.push({ file: part.file, number: part.line + i, text }))
  }
  return result
}

export function lineDiff(before: Graph, after: Graph, a?: Target, b?: Target) {
  const left = lines(before, a), right = left && lines(after, b, 50000 - left.length)
  if (!left || !right) return { rows: [], added: 0, removed: 0, limited: true }
  const edits = diffArrays(left.map(l => l.text), right.map(l => l.text), { timeout: 80, maxEditLength: 1200 })
  const rows: Row[] = []
  let i = 0, j = 0, added = 0, removed = 0
  if (!edits) return { rows, added, removed, limited: true }
  for (let k = 0; k < edits.length; k++) {
    const change = edits[k]
    if (!change.removed && !change.added) {
      for (let n = 0; n < change.count; n++) rows.push({ left: left[i++], right: right[j++], same: true })
      continue
    }
    const minus = change.removed ? change.count : 0
    const plus = change.added ? change.count : edits[k + 1]?.added ? edits[++k].count : 0
    removed += minus
    added += plus
    for (let n = 0; n < Math.max(minus, plus); n++)
      rows.push({ left: n < minus ? left[i++] : undefined, right: n < plus ? right[j++] : undefined, same: false })
  }
  return { rows, added, removed, limited: false }
}
