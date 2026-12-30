// The provider sees excerpts and short-lived handles. Graph IDs, callbacks, URLs,
// and the complete source index never cross this boundary.
export interface Fact {
  id: string
  kind: 'Source' | 'Static path' | 'Observed' | 'Potential impact' | 'Coverage'
  text: string
  excerpt: string
  source: string
  tour: boolean
}
export interface Prompt {
  question: string
  scope: string
  recent: { question: string; answer: string }[]
  facts: Fact[]
}
export interface Choice { id: string; show: 'explain' | 'quote' | 'walk' }
export const maxContext = 14000
export const maxFacts = 16
export const maxQuestion = 900
export const maxAnswers = 7

const bounded = (s: unknown, n: number) => typeof s === 'string' && s.length <= n

export function validPrompt(p: Prompt) {
  return !!p && Object.keys(p).length === 4 && bounded(p.question, maxQuestion) && !!p.question.trim() && bounded(p.scope, 240) &&
    Array.isArray(p.recent) && p.recent.length <= 3 && p.recent.every(t =>
      t && Object.keys(t).length === 2 && bounded(t.question, 280) && bounded(t.answer, 420)) &&
    Array.isArray(p.facts) && p.facts.length > 0 && p.facts.length <= maxFacts &&
    p.facts.every((f, i) => f && Object.keys(f).length === 6 && f.id === 'E' + (i + 1) && bounded(f.text, 800) &&
      bounded(f.source, 350) && bounded(f.excerpt, 700) && typeof f.tour === 'boolean' &&
      ['Source', 'Static path', 'Observed', 'Potential impact', 'Coverage'].includes(f.kind)) &&
    JSON.stringify(p).length <= maxContext
}

export function validChoice(value: unknown, facts: Fact[]): value is Choice {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 ||
    !('id' in value) || !('show' in value)) return false
  const fact = facts.find(f => f.id === value.id)
  return !!fact && (value.show === 'explain' || (value.show === 'walk' && fact.tour) ||
    (value.show === 'quote' && !!fact.excerpt))
}
