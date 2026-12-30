import type { Plugin, Connect } from 'vite'
import { validPrompt, type Prompt } from '../src/assistant/protocol'
import { answer, provider, ProviderError } from './providers'

export function limiter(max = 15) {
  let starts: number[] = []
  return (now: number) => {
    starts = starts.filter(t => now - t < 60000)
    if (starts.length >= max) return false
    starts.push(now)
    return true
  }
}

export function assistant(): Plugin {
  const available = limiter()
  let busy = false
  const handle: Connect.NextHandleFunction = async (req, res) => {
    res.setHeader('Content-Type', 'application/x-ndjson')
    res.setHeader('Cache-Control', 'no-store')
    const fail = (error: string, status = 400) => {
      if (res.destroyed || res.writableEnded) return
      if (!res.headersSent) res.statusCode = status
      res.end(JSON.stringify({ error }) + '\n')
    }
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '') || req.method !== 'POST' ||
        req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type'] !== 'application/json')
      return fail('Use the local CodeCity page on 127.0.0.1.', 403)
    let prompt: Prompt
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        if ((size += chunk.length) > 48000) return fail('The context is too large.', 413)
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (body?.action === 'status') {
        res.end(JSON.stringify({ name: provider().name }) + '\n')
        return
      }
      prompt = body
      if (!validPrompt(prompt)) return fail('Narrow your question to a smaller part of the code.')
    } catch (e) { return fail(e instanceof ProviderError ? e.message : 'Invalid assistant request.') }
    if (busy || !available(Date.now())) return fail('Assistant busy or rate limited. Try again in a minute.', 429)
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
      fail(controller.signal.aborted ? 'The model timed out. Try a smaller question.' :
        e instanceof ProviderError ? e.message : 'Could not reach the model. Check the server and retry.', 502)
    } finally {
      clearTimeout(timer)
      busy = false
    }
  }
  return {
    name: 'codecity-read-only-assistant',
    configureServer(server) { server.middlewares.use('/__codecity/ask', handle) },
    configurePreviewServer(server) { server.middlewares.use('/__codecity/ask', handle) },
  }
}
