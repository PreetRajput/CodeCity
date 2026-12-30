import { groupBy, trace, type CodeClass, type Endpoint, type Location, type Method, type Path } from '../graph'
import { endpointKey, explain } from '../review/impact'
import { lineDiff } from '../review/diff'
import { describeChange } from './changes'
import { graphAt, type Context, type Evidence, type Reference, type Side, type Tour } from './evidence'
import { maxContext, maxFacts, type Fact, type Prompt } from './protocol'

const clip = (text: string, length: number) => text.length <= length ? text : text.slice(0, length - 1) + '…'
const name = (owner: CodeClass, m?: Method) => owner.name + (m ? '.' + m.name + '()' : '')
const route = (e: Endpoint) => e.verb + ' ' + e.route
const wordList = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []
const auth = /\b(auth\w*|login|sign in|jwt|identity|permissions?|roles?|polic(?:y|ies)|tokens?|cookies?)\b/i
const marker = /\b(AddAuthentication|UseAuthentication|AddAuthorization|UseAuthorization|Authorize|AllowAnonymous|RequireAuthorization|AddJwtBearer|AddIdentity|AddCookie|SignInAsync|ClaimsPrincipal|AuthenticationScheme)\b/i
const redact = (s: string) => s.replace(/\b(?:password|connectionstring|token|api[_-]?key|secret)\s*[:=][^\r\n]+/gi,
  '[sensitive assignment omitted]').replace(/\b(?:sk-|ghp_|github_pat_)[\w-]{12,}/g, '[redacted]')

export function suggestions({ graph, review, endpoint, selected }: Context) {
  const api = endpoint ?? graph.endpoints[0]
  if (review) return ['What changed between these commits?', 'Which endpoints should I retest?', 'Which endpoints could be affected?',
    'Explain the dependency changes']
  return [api && 'Walk me through ' + route(api), selected && 'What depends on ' + selected.name + '?',
    'How is this project organized?', 'Where is authentication configured?'].filter((s): s is string => !!s)
}

export function retrieve(context: Context, question: string, recent: Prompt['recent'] = []) {
  const { review, selected, endpoint } = context
  const current: Side = review ? context.side ?? 'after' : 'current'
  const graph = graphAt(context, current)!
  const scope = graph.project + ' · ' + (context.revisions ?? graph.repository?.commit ?? 'local snapshot')
  const prompt: Prompt = { question: redact(question.trim()), scope: clip(scope, 240), facts: [],
    recent: recent.slice(-3).map(t => ({ question: clip(redact(t.question), 280), answer: clip(redact(t.answer), 420) })) }
  const evidence: Evidence[] = []
  const previous = recent.at(-1)
  const follow = !!previous && /\b(that|those|they|it|its|there|them|these|more|next|why|and what)\b/i.test(question)
  const search = question + (follow ? ' ' + previous.question : '')
  const lower = search.toLowerCase()
  const words = new Set(wordList(search).filter(w => w.length >= 3 &&
    !/^(what|why|how|which|the|and|are|from|this|does|can|you|for|through|show|walk|with|that|about|where)$/.test(w)))
  const score = (s: string) => wordList(s.replace(/([a-z])([A-Z])/g, '$1 $2')).reduce((n, w) =>
    n + Number(words.has(w) || words.has(w + 's') || (w.endsWith('s') && words.has(w.slice(0, -1)))), 0)
  const rank = <T>(items: T[], weight: (item: T) => number) => items.map(item => ({ item, rank: weight(item) }))
    .sort((a, b) => b.rank - a.rank)

  function add(kind: Fact['kind'], text: string, ref?: Reference, tour?: Tour, details = '') {
    if (evidence.length >= maxFacts) return
    const revision = ref && graphAt(context, ref.side)
    const file = ref && revision?.sources?.[ref.file]
    if (ref && typeof file !== 'string') return
    // Never extend a short method excerpt into the next declaration.
    const method = ref?.methodId && revision?.methods.get(ref.methodId)?.method
    const range = method && method.declarations?.find(d => d.file === ref?.file)
    const excerpt = ref && file ? (range ? file.slice(0, range.end) : file)
      .split(/\r\n?|\n/).slice(ref.line - 1, ref.line + (range ? 2 : 0))
      .map((line, i) => (ref.line + i) + ' ' + clip(line, 165)).join('\n') : ''
    const source = ref ? [ref.side, ref.file + '#' + ref.line].join(' ') : ''
    const fact: Fact = { id: 'E' + (evidence.length + 1), kind, text: clip(redact(text), 800),
      excerpt: clip(redact([excerpt, details].filter(Boolean).join('\n')), 700), source: clip(source, 350), tour: !!tour }
    if (evidence.some(e => e.fact.text === fact.text && e.fact.source === source)) return
    prompt.facts.push(fact)
    if (JSON.stringify(prompt).length > maxContext) { prompt.facts.pop(); return }
    evidence.push({ fact, ref, tour })
  }

  function reference(owner: CodeClass, method?: Method, side = current, at?: Location): Reference {
    const { file, line } = at ?? method?.location ?? owner.location
    return { side, ownerId: owner.id, methodId: method?.id, file, line }
  }

  function pathFact(e: Endpoint, path: Path, side: Side, branch = 0, reason?: string) {
    const first = path.steps[0]
    const chain = path.steps.map(({ owner, method, incoming }) =>
      (incoming ? incoming.confidence === 'inferred' ? ' ⇢ ' : ' → ' : '') + name(owner, method)).join('')
    const tour: Tour | undefined = path.steps.length > 64 ? undefined :
      { endpoint: endpointKey(e), methods: path.steps.map(s => s.method.id), side, branch }
    const inferred = path.steps.some(s => s.incoming?.confidence === 'inferred')
    const retest = /retest|test again|regression/i.test(question)
    const suggestion = side === 'before' ? 'Check clients of the previous route ' : 'Consider retesting '
    const label = reason ? (retest ? suggestion + route(e) : route(e) + ' may be affected') + '. ' + reason + '.\n' :
      route(e) + ' starts at '
    add(reason ? 'Potential impact' : 'Static path', label + chain + (inferred ? ' (⇢ inferred)' : '') +
      (path.cycle ? ' · cycle' : ''), reference(first.owner, first.method, side), tour)
  }

  function changes() {
    if (!review) return
    const onlyImpact = /affect|impact|risk|consequence|retest|regression/i.test(question) && !/change|diff|compare/i.test(question)
    const dependencies = /depend|link/.test(question.toLowerCase())
    const changes = review.changed
    if (!dependencies || !review.dependencies.length) {
      const total = (status: string) => changes.filter(c => c.status === status).length
      add('Observed', 'The comparison shows ' + total('added') + ' added, ' + total('removed') +
        ' removed and ' + total('modified') + ' modified classes. ' + review.dependencies.length +
        ' directed class dependencies changed. The C# file count with edits is ' + review.files.length + '.')
    }
    if (!changes.length && !onlyImpact) for (const file of review.files.slice(0, 3)) {
      const row = lineDiff(review.before, review.after, file.before, file.after).rows.find(r => !r.same)
      const line = row?.right ?? row?.left
      if (!line) continue
      const detail = [row?.left && 'Before · ' + row.left.text.trim(), row?.right && 'After · ' + row.right.text.trim()]
        .filter(Boolean).join('\n')
      add('Observed', line.file + ' was ' + file.status + '. No indexed class changes were detected.\n' + detail,
        { file: line.file, line: line.number, side: row?.right ? 'after' : 'before' })
    }
    if (dependencies) for (const { owner, link } of review.dependencies.slice(0, 6)) {
      const side = link.after ? 'after' : 'before'
      const target = link[side]!
      add('Observed', owner.name + ' → ' + target.owner.name + ' was ' + link.status + ' (' + target.confidence + ').',
        reference(review[side].classes.get(owner.id)!, undefined, side))
    }
    const ranked = rank(changes, c => score(c.owner.name) + (lower.includes(c.owner.name.toLowerCase()) ? 100 : 0) +
      Number(c.status === 'modified') + Number(!!c.dependencies.length))
    if (!onlyImpact) for (const { item: c } of ranked.slice(0, dependencies ? 1 : 3)) {
      const side = c.after ? 'after' : 'before'
      const diff = lineDiff(review.before, review.after, c.before, c.after)
      const row = diff.rows.find(r => !r.same)
      const line = side === 'after' ? row?.right : row?.left
      const method = c.methods.find(m => m[side])?.[side]
      const at = line && { file: line.file, line: line.number }
      const fragment = [row?.left && 'Before · ' + row.left.text.trim(), row?.right && 'After · ' + row.right.text.trim()]
        .filter(Boolean).join('\n')
      const cited = method && at && method.declarations?.some(d => d.file === at.file && d.line <= at.line &&
        at.line < d.line + review[side].sources![at.file].slice(d.start, d.end).split(/\r\n?|\n/).length)
      add('Observed', describeChange(c, row),
        reference(c.owner, cited ? method : undefined, side, at), undefined, fragment)
    }
    const impacted = rank([...review.endpoints], ([, e]) => score(route(e)) + (lower.includes(e.route.toLowerCase()) ? 30 : 0))
    for (const { item: [key, e] } of impacted.slice(0, 6)) {
      const result = review.head.endpoints.has(key) ? review.head : review.base
      const path = explain(result, e.methodId)
      if (path) {
        const last = path.steps.at(-1)!
        const reason = path.reference ? 'A method references a changed type' :
          path.reason.startsWith('Endpoint') ? 'The route itself was ' + path.reason.split(' ')[1] :
          'The ' + result.side + ' path reaches ' + name(last.owner, last.method) + ', which was ' + path.reason.split(' ')[1]
        pathFact(e, path, result.side, 0, reason)
      }
    }
    if (!review.endpoints.size) add('Coverage', 'No affected endpoints were identified in these partial static graphs.')
  }

  function authenticate() {
    for (const [file, text] of Object.entries(graph.sources ?? {})) {
      const lines = text.split(/\r\n?|\n/)
      for (let i = 0; i < lines.length && evidence.length < 5; i++) {
        const hit = lines[i].match(marker)
        if (!hit || /^\s*(\/\/|\*)/.test(lines[i])) continue
        const line = i + 1
        const contains = (item: CodeClass | Method) => item.declarations?.some(d => d.file === file && line >= d.line &&
          line < d.line + text.slice(d.start, d.end).split(/\r\n?|\n/).length)
        const owner = [...graph.classes.values()].find(contains)
        const ref = owner ? reference(owner, owner.methods.find(contains), current, { file, line }) : { side: current, file, line }
        add('Source', 'The source mentions ' + hit[0] + ' here. This is a text match.', ref)
      }
      if (evidence.length >= 5) break
    }
    add('Coverage', evidence.length ? 'Source matches alone cannot establish which policy runs or protects a route.' :
      'I found no recognized authentication or authorization markers in these C# files. External configuration or middleware may still apply.')
  }

  function describe(owner: CodeClass, method?: Method) {
    const deps = graph.neighbors.get(owner.id)!
    const uses = (direction: keyof typeof deps) => deps[direction].slice(0, 5)
      .map(l => l.owner.name + (l.confidence === 'inferred' ? ' (inferred)' : '')).join(', ')
    const inbound = /depends on|caller|uses |incoming|references |called by/.test(lower)
    add('Source', name(owner, method) + ' belongs to ' + owner.namespace + '. ' +
      (method ? method.signature : owner.methods.length + ' declared methods.') +
      (deps.incoming.length ? ' Referenced by ' + uses('incoming') + '.' : '') +
      (deps.outgoing.length ? ' Depends on ' + uses('outgoing') + '.' : ''), reference(owner, method))
    const methods = method ? [method] : owner.methods
    if (inbound) {
      const ids = new Set(methods.map(m => m.id))
      for (const [id, calls] of graph.calls) {
        const edge = calls.find(c => ids.has(c.to))
        if (!edge) continue
        const s = graph.methods.get(id)!
        add('Source', name(s.owner, s.method) + ' → ' + name(owner, graph.methods.get(edge.to)!.method) +
          ' (' + edge.confidence + ').', reference(s.owner, s.method, current, edge.location))
        if (evidence.length >= 7) break
      }
    } else for (const m of methods.slice(0, 5)) {
      const targets = (graph.calls.get(m.id) ?? []).slice(0, 4).map(c => {
        const target = graph.methods.get(c.to)!
        return name(target.owner, target.method) + ' (' + c.confidence + ')'
      })
      add('Source', name(owner, m) + (targets.length ? ' can reach ' + targets.join(', ') + '.' :
        ' has no resolved outgoing project calls.'), reference(owner, m))
    }
  }

  function explore() {
    const literal = search.match(/(?:^|\s)(?:(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+)?(\/[^\s?`]+)/i)
    const requested = literal && literal[2].replace(/[.,!]$/, '').toLowerCase()
    const endpoints = graph.endpoints.filter(e => !literal || (e.route.toLowerCase() === requested &&
      (!literal[1] || literal[1].toUpperCase() === e.verb)))
    if (literal && !endpoints.length) return
    if (!literal && /\b(list|which|what|all)\b.*\b(endpoints|routes|apis)\b/i.test(question)) {
      add('Source', 'I found ' + endpoints.length + ' indexed endpoints.' + (endpoints.length > 6 ? ' Here are six matches.' : ''))
      for (const { item: e } of rank(endpoints, e => score(route(e))).slice(0, 6)) {
        const s = graph.methods.get(e.methodId)!
        add('Source', route(e) + ' maps to ' + name(s.owner, s.method) + '.', reference(s.owner, s.method))
      }
      return
    }
    const api = rank(endpoints, e => {
      const step = graph.methods.get(e.methodId)!
      return (lower.includes(e.route.toLowerCase()) ? 100 : 0) + score(e.verb + ' ' + e.route + ' ' + step.method.name)
    })[0]
    const owners = rank([...graph.classes.values()], c => words.has(c.name.toLowerCase()) ? 100 + c.name.length : score(c.name))
    const exact = owners.find(c => c.rank >= 100)
    const explicitRoute = !!literal
    const wantsPath = explicitRoute || /walk|trace|journey|path|flow|request|endpoint|\bapi\b/.test(lower)
    if (wantsPath && api && (!exact || explicitRoute)) {
      const e = api.rank > 0 ? api.item : endpoint ?? api.item
      const { paths, truncated } = trace(graph, e)
      const path = rank(paths, p => p.steps.reduce((n, s) =>
        n + Number(words.has(s.method.name.toLowerCase())) + Number(words.has(s.owner.name.toLowerCase())), 0))[0]?.item
      if (!path) return
      pathFact(e, path, current, paths.indexOf(path))
      for (const { owner, method, incoming } of path.steps.slice(1, 6)) {
        const call = incoming!
        const caller = graph.methods.get(call.from)!
        add('Source', name(caller.owner, caller.method) + (call.confidence === 'inferred' ?
          ' may dispatch to ' : ' calls ') + name(owner, method) + '. ' +
          (call.confidence === 'inferred' ? call.evidence : ''), reference(owner, method), undefined, call.evidence)
      }
      if (paths.length > 1 || truncated) add('Coverage', 'One of several possible branches is shown. Use the request panel to explore alternatives.')
      return
    }
    if (/architecture|organized|structure|overview|layers|design/.test(lower)) {
      const groups = groupBy([...graph.classes.values()], c => c.namespace)
      add('Source', graph.project + ' has ' + graph.classes.size + ' indexed classes in ' + groups.size +
        ' namespaces across ' + graph.projects.length + ' projects. I found ' + graph.endpoints.length + ' API routes.')
      for (const [ns, classes] of [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 5)) {
        add('Source', ns + ' contains ' + classes.length + ' classes including ' +
          classes.slice(0, 3).map(c => c.name).join(', ') + '.', reference(classes[0]))
      }
      return
    }
    const matches = [...graph.methods.values()].filter(s => (!exact || exact.item.id === s.owner.id) &&
      words.has(s.method.name.toLowerCase()))
    if (matches.length > 1 && !selected) {
      add('Coverage', 'I found several matching methods. Specify a class or select a declaration to narrow the question.')
      for (const s of matches.slice(0, 5)) add('Source', s.method.signature, reference(s.owner, s.method))
      return
    }
    const method = matches.find(s => s.owner === selected) ?? matches[0]
    const owner = exact?.item ?? method?.owner ?? (selected && /this|selected|depend|it\b/.test(lower) ? selected :
      owners[0]?.rank > 0 ? owners[0].item : undefined)
    if (owner) describe(owner, method?.method ?? (owner === selected ? context.method : undefined))
    else if (/depend/.test(lower) && endpoint) describe(graph.methods.get(endpoint.methodId)!.owner)
  }

  if (auth.test(question)) authenticate()
  else if (review && !/architecture|organized/.test(lower)) changes()
  else if (!review && /commits?|git diff|changed between|revisions?/.test(lower))
    add('Coverage', 'Select two revisions in Time Machine to ask about their changes.')
  else explore()
  if (!evidence.length) add('Coverage', 'I could not match that to the indexed source. Try a class, method, or exact endpoint route.')
  return { prompt, evidence }
}
