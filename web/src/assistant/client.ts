import { maxAnswers, validChoice, type Choice, type Prompt } from './protocol'

async function send(body: object, signal: AbortSignal) {
  const response = await fetch('/__codecity/ask', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body) })
  if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson'))
    throw new Error('Use CodeCity’s local dev or preview server for the assistant.')
  return response
}

export async function status(signal: AbortSignal): Promise<string> {
  if (import.meta.env.MODE === 'demo') return 'mock'
  const response = await send({ action: 'status' }, signal)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result.name
}

export async function ask(prompt: Prompt, signal: AbortSignal, accept: (choice: Choice) => void) {
  if (import.meta.env.MODE === 'demo') {
    for (const fact of prompt.facts.slice(0, maxAnswers)) {
      await new Promise(resolve => setTimeout(resolve, 90))
      signal.throwIfAborted()
      accept({ id: fact.id, show: fact.tour ? 'walk' : 'explain' })
    }
    return
  }
  const response = await send(prompt, signal)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  const used = new Set<string>()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) throw new Error('The response was interrupted. Retry the question.')
      buffer += value
      let end
      while ((end = buffer.indexOf('\n')) >= 0) {
        const event = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        if (event.error) throw new Error(event.error)
        if (event.done && used.size) return
        if (!validChoice(event.choice, prompt.facts) || used.has(event.choice.id) || used.size >= maxAnswers)
          throw new Error('The response did not match the available evidence.')
        used.add(event.choice.id)
        accept(event.choice)
      }
    }
  } finally { await reader.cancel() }
}
