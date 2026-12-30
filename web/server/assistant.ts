import type { Plugin } from 'vite'
import { validPrompt, type Prompt } from '../src/assistant/protocol'
import { answer, provider, ProviderError } from './providers'
import { api, fail, limiter } from './http'

export { limiter }

export function assistantHandler(origin?: URL) {
  const available = limiter(15)
  let busy = false
  return api(48000, 60, async (data, res, req) => {
    if (data && typeof data === 'object' && 'action' in data && data.action === 'status') {
      try { res.end(JSON.stringify({ name: provider().name }) + '\n') }
      catch { fail(res, 'Check the server AI provider, URL, model and credentials.', 503) }
      return
    }
    const prompt = data as Prompt
    if (!validPrompt(prompt)) return fail(res, 'Narrow your question to a smaller part of the code.')
    if (process.env.CODECITY_AI_PROVIDER === 'cloud' && req.headers['x-codecity-cloud'] !== 'allow')
      return fail(res, 'Reopen Ask and allow cloud sharing before sending this question.', 403)
    if (busy || !available(Date.now())) return fail(res, 'Assistant busy or rate limited. Try again in a minute.', 429)
    busy = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 60000)
    res.once('close', () => controller.abort())
    try {
      for await (const choice of answer(provider(), prompt, controller.signal)) {
        if (res.destroyed) break
        res.write(JSON.stringify({ choice }) + '\n')
      }
      if (!res.destroyed) res.end('{"done":true}\n')
    } catch (e) {
      fail(res, controller.signal.aborted ? 'The model timed out. Try a smaller question.' :
        e instanceof ProviderError ? e.message : 'Could not reach the model. Check the server and retry.', 502)
    } finally {
      clearTimeout(timer)
      busy = false
    }
  }, origin)
}

export function assistant(): Plugin {
  const handle = assistantHandler()
  return {
    name: 'codecity-read-only-assistant',
    configureServer(server) { server.middlewares.use('/__codecity/ask', handle) },
    configurePreviewServer(server) { server.middlewares.use('/__codecity/ask', handle) },
  }
}
