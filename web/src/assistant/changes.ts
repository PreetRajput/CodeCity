import type { Change } from '../review/compare'
import type { Row } from '../review/diff'
import type { Endpoint } from '../graph'

const route = (e: Endpoint) => e.verb + ' ' + e.route

// Describe literal edits conservatively. Only identify a new condition if
// stripping it restores the exact old line, including the surrounding SQL.
function lineChange(row?: Row) {
  const old = row?.left?.text.trim(), next = row?.right?.text.trim()
  if (!old || !next || old === next || !/\bWHERE\b/i.test(old)) return
  const match = / AND ([\w.]+) (>=|<=|>|<|=) (-?\d+)\b/i.exec(next)
  if (!match || next.replace(match[0], '') !== old) return
  const words: Record<string, string> = { '>': 'greater than', '<': 'less than', '=': 'equal to',
    '>=': 'at least', '<=': 'at most' }
  return 'The query adds a condition requiring ' + match[1] + ' to be ' + words[match[2]] + ' ' + match[3] + '.'
}

export function describeChange(change: Change, row?: Row) {
  const { owner, dependencies, endpoints, methods, status } = change
  const sentences = [owner.name + ' was ' + status + '.']
  if (status !== 'modified') return sentences[0]
  const added = dependencies.find(d => d.status === 'added')?.after
  const removed = dependencies.find(d => d.status === 'removed')?.before
  const old = endpoints.find(d => d.status === 'removed')?.before
  const next = endpoints.find(d => d.status === 'added')?.after
  if (methods.length === 1) sentences[0] = owner.name + '.' +
    (methods[0].after ?? methods[0].before)!.name + '() was ' + methods[0].status + '.'
  else if (methods.length) sentences.push(methods.length + ' method declarations or bindings changed.')
  if (added && removed && dependencies.length === 2) {
    const qualifier = added.confidence === 'inferred' || removed.confidence === 'inferred'
      ? ' The comparison includes an inferred link.' : ''
    sentences.push('The dependency on ' + removed.owner.name + ' was replaced by ' + added.owner.name + '.' + qualifier)
  } else for (const link of dependencies.slice(0, 2)) {
    const target = link.after ?? link.before!
    sentences.push('The ' + target.confidence + ' link to ' + target.owner.name + ' was ' + link.status + '.')
  }
  if (next && old && next.methodId === old.methodId && endpoints.length === 2)
    sentences.push('The route moved from ' + route(old) + ' to ' + route(next) + '.')
  else for (const endpoint of endpoints.slice(0, 2))
    sentences.push(route((endpoint.after ?? endpoint.before)!) + ' was ' + endpoint.status + '.')
  const line = lineChange(row)
  if (line) sentences.push(line)
  else if (row && !dependencies.length && !endpoints.length)
    sentences.push('The first edited line is ' + (row.right ?? row.left)!.number + '.')
  return sentences.join(' ')
}
