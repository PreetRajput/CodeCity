import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Connect, Plugin } from 'vite'

const worker = fileURLToPath(new URL('../../src/CodeCity.Analyzer/bin/Debug/net10.0/CodeCity.Analyzer.dll', import.meta.url))

// The browser can only send a bounded JSON request to a fixed local analyzer.
// A separate process gives the entire operation a deadline, even inside Roslyn.
export function importer(): Plugin {
  let busy = false
  const handle: Connect.NextHandleFunction = async (req, res) => {
    const fail = (error: string) => res.end(JSON.stringify({ error }) + '\n')
    res.setHeader('Content-Type', 'application/x-ndjson')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' ||
        !/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '') ||
        req.headers.origin !== 'http://' + req.headers.host) {
      res.statusCode = 403
      return fail('Use the local CodeCity page at http://127.0.0.1 and its Vite port.')
    }
    if (!existsSync(worker)) return fail('Run npm run analyze from web to build the local importer.')
    const parts: Buffer[] = []
    let length = 0
    try {
      for await (const data of req) {
        if ((length += data.length) > 4096) return fail('Import request is too long.')
        parts.push(data)
      }
    } catch { return }
    if (busy) return fail('An import is already in progress. Wait for it to finish or cancel it.')
    busy = true
    const child = spawn('dotnet', [worker, '--import'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, DOTNET_GCHeapHardLimit: '20000000', DOTNET_PROCESSOR_COUNT: '2' },
    })
    let bytes = 0
    const stop = (reason: string) => {
      if (!child.killed) child.kill('SIGKILL')
      if (!res.writableEnded && !res.destroyed) fail(reason)
    }
    const timer = setTimeout(() => stop('Import exceeded 120 seconds. Try a smaller repository.'), 120_000)
    res.once('close', () => { if (!res.writableEnded) stop('Import cancelled.') })
    child.once('error', () => stop('Cannot start the analyzer. Check the .NET installation.'))
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 64 * 1024 * 1024) return stop('Analysis exceeds the 64 MiB result limit.')
      if (!res.writableEnded) res.write(chunk)
    })
    child.once('close', code => {
      busy = false
      clearTimeout(timer)
      if (res.writableEnded || res.destroyed) return
      if (code !== 0 && code !== 1) fail('Analyzer stopped unexpectedly. Try a smaller repository.')
      else res.end()
    })
    child.stdin.on('error', () => stop('Could not start the local analyzer.'))
    child.stdin.end(Buffer.concat(parts))
  }
  return {
    name: 'codecity-local-import',
    configureServer(server) { server.middlewares.use('/__codecity/import', handle) },
    configurePreviewServer(server) { server.middlewares.use('/__codecity/import', handle) },
  }
}
