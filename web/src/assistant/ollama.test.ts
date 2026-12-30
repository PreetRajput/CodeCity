import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { answer, provider } from '../../server/providers'
import { indexGraph, type Analysis } from '../graph'
import { compare } from '../review/compare'
import { retrieve } from './retrieve'
import { validChoice } from './protocol'

const model = process.env.CODECITY_TEST_OLLAMA_MODEL

test.skipIf(!model)('installed Ollama model selects real StoreApi path and comparison facts', async () => {
  const service = provider({ CODECITY_AI_PROVIDER: 'ollama', CODECITY_AI_MODEL: model })
  const load = (path: string) => JSON.parse(readFileSync('public/' + path + '.json', 'utf8'))
  const graph = indexGraph(load('analysis') as Analysis)
  const { commits } = load('fixture/history')
  const snapshot = (i: number) => indexGraph(load('fixture/' + commits[i].sha))
  const review = compare(snapshot(2), snapshot(0))
  const walkthrough = retrieve({ graph }, 'Walk me through GET /api/orders/{id}')
  const comparison = retrieve({ graph: review.after, review }, 'What changed between these commits and what could be affected?')
  for (const { prompt } of [walkthrough, comparison]) {
    const selected = []
    for await (const choice of answer(service, prompt, AbortSignal.timeout(60000))) {
      expect(validChoice(choice, prompt.facts)).toBe(true)
      selected.push(prompt.facts.find(f => f.id === choice.id)!.kind)
    }
    expect(selected[0]).toBe(prompt === walkthrough.prompt ? 'Static path' : 'Observed')
    if (prompt === comparison.prompt) expect(selected).toContain('Potential impact')
  }
}, 125000)
