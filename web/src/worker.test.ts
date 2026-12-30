import { createServer } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { importHandler } from '../server/import'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))

class Worker extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  kill = vi.fn(() => this.emit('close', null))
}

test('an occupied worker slot sheds load and browser cancellation frees it for the next request', async () => {
  const first = new Worker(), second = new Worker()
  spawn.mockReturnValueOnce(first).mockReturnValueOnce(second)
  const handler = importHandler('package.json')
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('No port')
  const origin = 'http://127.0.0.1:' + address.port
  const post = (signal?: AbortSignal) => fetch(origin, { method: 'POST', signal,
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'pin', url: 'https://github.com/example/store' }) })
  try {
    const abort = new AbortController()
    const started = once(first.stdin, 'finish')
    const response = post(abort.signal)
    await started
    first.stdout.write('{"progress":"Indexing"}\n')
    expect((await response).status).toBe(200)
    expect((await post()).status).toBe(429)
    expect(spawn).toHaveBeenCalledTimes(1)
    const cancelled = once(first, 'close')
    abort.abort()
    await cancelled
    expect(first.kill).toHaveBeenCalledWith('SIGKILL')
    const restarted = once(second.stdin, 'finish')
    const recovery = post()
    await restarted
    second.stdout.end('{"result":{}}\n')
    second.emit('close', 0)
    expect(await (await recovery).json()).toEqual({ result: {} })
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
