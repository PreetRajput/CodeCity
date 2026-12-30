import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { api, fail } from './http'

// The untrusted request supplies JSON on stdin only. Keep secrets, runtime
// injection options and the provider configuration out of the worker.
export function workerEnvironment(env = process.env) {
  const allowed = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'DOTNET_ROOT', 'SSL_CERT_FILE', 'SSL_CERT_DIR']
  const result: NodeJS.ProcessEnv = { DOTNET_GCHeapHardLimit: '20000000', DOTNET_PROCESSOR_COUNT: '2',
    DOTNET_EnableDiagnostics: '0' }
  for (const key of allowed) if (env[key]) result[key] = env[key]
  return result
}

export function importHandler(worker: string, origin?: URL, concurrency = 1, starts = 30) {
  let active = 0
  const actions = ['branches', 'history', 'analyze', 'pull', 'pin']
  return api(4096, starts, async (data, res) => {
    if (!data || typeof data !== 'object' || !('action' in data) || typeof data.action !== 'string' ||
        !actions.includes(data.action) || !('url' in data) || typeof data.url !== 'string' ||
        Object.keys(data).some(k => !['action', 'url', 'commit', 'branch', 'page'].includes(k)))
      return fail(res, 'Invalid import request.')
    if (!existsSync(worker)) return fail(res, 'Analyzer unavailable. Check the installation or run npm run analyze.', 503)
    if (active >= concurrency) return fail(res, 'Import capacity reached. Wait for an analysis to finish or cancel it.', 429)
    const child = spawn('dotnet', [worker, '--import'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: workerEnvironment(),
    })
    active++
    let bytes = 0
    const stop = (reason: string) => {
      if (!child.killed) child.kill('SIGKILL')
      child.stdout.destroy()
      fail(res, reason, 503)
    }
    const timer = setTimeout(() => stop('Import exceeded 120 seconds. Try a smaller repository.'), 120000)
    res.once('close', () => { if (!res.writableEnded) stop('Import cancelled.') })
    child.once('error', () => stop('Cannot start the analyzer. Check the .NET installation.'))
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 64 * 1024 * 1024) return stop('Analysis exceeds the 64 MiB result limit.')
      if (!res.writableEnded && !res.destroyed && !res.write(chunk)) {
        child.stdout.pause()
        res.once('drain', () => child.stdout.resume())
      }
    })
    child.once('close', code => {
      active--
      clearTimeout(timer)
      if (res.writableEnded || res.destroyed) return
      if (code !== 0 && code !== 1) fail(res, 'Analyzer stopped unexpectedly. Try a smaller repository.', 503)
      else res.end()
    })
    child.stdin.on('error', () => stop('Could not start the local analyzer.'))
    child.stdin.end(JSON.stringify(data))
  }, origin)
}

export function importer(): Plugin {
  const worker = fileURLToPath(new URL('../../src/CodeCity.Analyzer/bin/Debug/net10.0/CodeCity.Analyzer.dll', import.meta.url))
  const handle = importHandler(worker)
  return {
    name: 'codecity-local-import',
    configureServer(server) { server.middlewares.use('/__codecity/import', handle) },
    configurePreviewServer(server) { server.middlewares.use('/__codecity/import', handle) },
  }
}
