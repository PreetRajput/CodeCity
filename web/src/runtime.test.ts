import { createServer } from 'node:http'
import { afterEach, expect, test, vi } from 'vitest'
import { api, type Handler } from '../server/http'
import { assistantHandler } from '../server/assistant'
import { importHandler, workerEnvironment } from '../server/import'
import { buildCity } from './city/architecture'
import { layout } from './city/layout'
import type { CodeClass } from './graph'

const origin = new URL('https://city.example')
const shutdown: (() => void)[] = []
afterEach(() => { shutdown.splice(0).forEach(close => close()); vi.unstubAllEnvs() })

async function serve(handler: Handler) {
  const server = createServer((req, res) => {
    req.headers.host = req.headers['x-test-host']?.toString() ?? origin.host
    void handler(req, res)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  shutdown.push(() => { server.close(); server.closeAllConnections() })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('No port')
  return (data: unknown, headers = {}, path = '/') => fetch('http://127.0.0.1:' + address.port + path, {
    method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', Origin: origin.origin, ...headers },
  })
}

test('rejects mismatched origins, authorities, extra paths, encodings and oversized requests before dispatch', async () => {
  const run = vi.fn(async (_data, res) => { res.end() })
  const post = await serve(api(10, 2, run, origin))
  for (const headers of [{ Origin: 'https://city.example.other' }, { 'x-test-host': 'evil.invalid',
    'X-Forwarded-Host': origin.host }, { 'Content-Type': 'text/plain' }, { 'Content-Encoding': 'gzip' }])
    expect((await post({}, headers)).status).toBe(403)
  expect((await post({}, {}, '/extra')).status).toBe(403)
  expect((await post('too much data')).status).toBe(413)
  expect((await post({})).status).toBe(200)
  const response = await post({})
  expect(response.status).toBe(429)
  expect(response.headers.get('Retry-After')).toBe('60')
  expect(run).toHaveBeenCalledOnce()
})

test('worker inherits a bounded environment and invalid actions cannot spawn a process', async () => {
  const env = workerEnvironment({ CODECITY_AI_KEY: 'secret', GITHUB_TOKEN: 'secret', PATH: 'bin', DOTNET_STARTUP_HOOKS: 'hook' })
  expect(env.PATH).toBe('bin')
  expect(env.DOTNET_GCHeapHardLimit).toBeDefined()
  expect(JSON.stringify(env)).not.toMatch(/secret|hook/i)
  const post = await serve(importHandler('missing.dll', origin))
  expect((await post({ action: 'exec', url: 'x' })).status).toBe(400)
  expect((await post({ action: 'pin', url: 'x', command: 'x' })).status).toBe(400)
  expect((await post({ action: 'branches', url: 'x' })).status).toBe(503)
})

test('a server switched to cloud mode does not receive consent from an earlier mock session', async () => {
  vi.stubEnv('CODECITY_AI_PROVIDER', 'cloud')
  vi.stubEnv('CODECITY_AI_KEY', 'unit-test-placeholder')
  const post = await serve(assistantHandler(origin))
  const response = await post({ question: 'Explain', recent: [], scope: 'StoreApi', facts: [
    { id: 'E1', text: 'Bound method', source: 'Store.cs#3', excerpt: '', tour: false, kind: 'Source' },
  ] })
  expect(response.status).toBe(403)
  expect(await response.text()).not.toContain('unit-test-placeholder')
})

test('dense meshes retain every vertex range and use wide indices beyond 65,535 vertices', () => {
  const classes = new Map<string, CodeClass>()
  for (let i = 0; i < 750; i++) {
    const id = String(i)
    classes.set(id, { id, name: id, namespace: 'N', methods: [], kind: 'class', location: { file: 'a.cs', line: 1 }, dependencies: [] })
  }
  const { geometry, ranges } = buildCity(layout({ classes }))
  expect(ranges.size).toBe(classes.size)
  expect(geometry.index!.array).toBeInstanceOf(Uint32Array)
  expect(geometry.attributes.position.count).toBe(geometry.attributes.color.count)
  expect(geometry.attributes.color.normalized).toBe(true)
  expect([...ranges.values()].at(-1)![1]).toBe(geometry.attributes.position.count)
  geometry.dispose()
})
