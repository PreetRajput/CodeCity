import { spawnSync } from 'node:child_process'
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assistantHandler } from './assistant'
import { importHandler, workerEnvironment } from './import'
import { provider } from './providers'

function integer(name: string, fallback: number, max: number) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(value) || value < 1 || value > max) throw Error('Invalid ' + name)
  return value
}

const port = integer('PORT', 8080, 65535)
const bind = process.env.CODECITY_BIND ?? '127.0.0.1'
if (!['127.0.0.1', '0.0.0.0'].includes(bind)) throw Error('Invalid CODECITY_BIND')
const address = process.env.CODECITY_ORIGIN ?? 'http://127.0.0.1:' + port
const origin = new URL(address)
if (origin.origin !== address || (origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1')))
  throw Error('CODECITY_ORIGIN must be an exact HTTPS origin or numeric loopback HTTP origin')
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const worker = fileURLToPath(new URL('./analyzer/CodeCity.Analyzer.dll', import.meta.url))
const handleImport = importHandler(worker, origin, integer('CODECITY_WORKERS', 1, 4),
  integer('CODECITY_IMPORTS_PER_MINUTE', 30, 120))
const handleAsk = assistantHandler(origin)
const files: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain',
}
const published = /^\/(?:index\.html|analysis\.json|mark\.svg|fixture\/(?:history|[a-f0-9]{40})\.json|assets\/[a-zA-Z0-9_-]+\.(?:js|css|woff2))$/

// Validate the runtime before accepting traffic. No GitHub or provider request.
provider()
const check = spawnSync('dotnet', [worker, '--health'], { timeout: 15000, windowsHide: true, env: workerEnvironment() })
if (check.status !== 0 || check.stdout?.toString().trim() !== 'ready')
  throw Error('The CodeCity analyzer or its .NET runtime is unavailable.')
const ready = () => ['index.html', 'analysis.json', 'fixture/history.json'].every(name =>
  statSync(join(dist, name), { throwIfNoEntry: false })?.isFile()) && statSync(worker, { throwIfNoEntry: false })?.isFile()
if (!ready()) throw Error('Incomplete production build. Run npm run build.')
let draining = false
const server = createServer({ requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 8192,
  connectionsCheckingInterval: 2000 }, (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  res.setHeader('Cache-Control', 'no-store')
  if (draining) { res.writeHead(503).end(); return }
  if (req.url === '/__codecity/import' || req.url === '/__codecity/ask') {
    const handler = req.url.endsWith('/ask') ? handleAsk : handleImport
    req.url = '/'
    void handler(req, res)
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return }
  const url = req.url?.split('?')[0] ?? ''
  if (url === '/healthz' || url === '/readyz') {
    const ok = url === '/healthz' || ready()
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok }))
    return
  }
  const path = url === '/' ? '/index.html' : url
  if (path !== '/licenses.txt' && !published.test(path)) { res.writeHead(404).end(); return }
  const file = join(dist, path)
  const info = statSync(file, { throwIfNoEntry: false })
  if (!info?.isFile()) { res.writeHead(404).end(); return }
  if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  res.setHeader('Content-Type', files[extname(path)])
  res.setHeader('Content-Length', info.size)
  if (req.method === 'HEAD') { res.end(); return }
  const stream = createReadStream(file)
  stream.once('error', () => res.destroy())
  res.once('close', () => stream.destroy())
  stream.pipe(res)
})
server.maxConnections = 128
server.keepAliveTimeout = 5000
server.setTimeout(130000, socket => socket.destroy())
server.listen(port, bind, () => console.log('CodeCity ready at ' + origin.origin))
function shutdown() {
  draining = true
  server.close()
  setTimeout(() => server.closeAllConnections(), 10000).unref()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
