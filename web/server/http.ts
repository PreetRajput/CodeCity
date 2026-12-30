import type { IncomingMessage, ServerResponse } from 'node:http'

export type Handler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>

export function limiter(max: number) {
  let starts: number[] = []
  return (now: number) => {
    starts = starts.filter(t => now - t < 60000)
    if (starts.length >= max) return false
    starts.push(now)
    return true
  }
}

export function fail(res: ServerResponse, error: string, status = 400) {
  if (res.destroyed || res.writableEnded) return
  if (!res.headersSent) {
    res.statusCode = status
    if (status === 429) res.setHeader('Retry-After', '60')
  }
  res.end(JSON.stringify({ error }) + '\n')
}

// The configured public origin is authoritative. Never derive trust from
// forwarded headers, a wildcard CORS policy or an arbitrary Host.
export function api(limit: number, starts: number, run: (data: unknown, res: ServerResponse, req: IncomingMessage) => Promise<void>,
  origin?: URL): Handler {
  const available = limiter(starts)
  return async (req, res) => {
    res.setHeader('Content-Type', 'application/x-ndjson')
    res.setHeader('Cache-Control', 'no-store')
    const host = req.headers.host ?? ''
    const same = origin ? host === origin.host && req.headers.origin === origin.origin :
      /^127\.0\.0\.1:\d+$/.test(host) && req.headers.origin === 'http://' + host
    if (!same || req.method !== 'POST' || req.headers['content-type'] !== 'application/json' ||
        req.headers['content-encoding'] || req.url !== '/')
      return fail(res, 'Use the configured CodeCity address and a JSON POST.', 403)
    if (!available(Date.now())) return fail(res, 'Request limit reached. Try again in a minute.', 429)
    const tooBig = () => fail(res, 'Request body exceeds the size limit.', 413)
    if (Number(req.headers['content-length']) > limit) return tooBig()
    const chunks: Buffer[] = []
    let size = 0
    const timer = setTimeout(() => {
      fail(res, 'Reading the request timed out.', 408)
      req.destroy()
    }, 10000)
    let data: unknown
    try {
      for await (const chunk of req) {
        if ((size += chunk.length) > limit) return tooBig()
        chunks.push(chunk)
      }
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch { return fail(res, 'Invalid JSON request.') }
    finally { clearTimeout(timer) }
    if (res.destroyed || res.writableEnded) return
    try { await run(data, res, req) }
    catch { fail(res, 'Unable to process this request. Please retry.', 500) }
  }
}
