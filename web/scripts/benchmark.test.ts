import { execFileSync, spawnSync } from 'node:child_process'
import { cpus, platform, arch, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { test, expect } from 'vitest'
import { buildCity } from '../src/city/architecture'
import { layout } from '../src/city/layout'
import { indexGraph, type Analysis } from '../src/graph'
import { SnapshotCache } from '../src/review/revisions'

const cases = [
  ['StoreApi', '5cbae54557d574890b439ca1f2db38f9d4bc6aa8'],
  ['dotnet-architecture/eShopOnWeb', '4da8212117e87d808d4bbc7da6286fd2147ce606'],
  ['JamesNK/Newtonsoft.Json', '0a2e291c0d9c0c7675d445703e51750363a549ef'],
]
const median = (values: number[]) => Number(values.sort((a,b) => a - b)[Math.floor(values.length / 2)].toFixed(2))
const mib = (bytes: number) => Number((bytes / 1048576).toFixed(2))

async function download(repo: string, sha: string) {
  if (repo === 'StoreApi') return execFileSync('git', ['-C', '..', 'archive', '--format=zip', '--prefix=fixture/', sha])
  const response = await fetch('https://codeload.github.com/' + repo + '/zip/' + sha, {
    redirect: 'error', signal: AbortSignal.timeout(60000),
  })
  if (!response.ok || !response.body) throw Error('Download failed: ' + response.status)
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > 32 * 1024 * 1024) throw Error('Archive too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

test('benchmark fixed public archives in memory', async () => {
  console.log(platform(), arch(), cpus()[0].model, cpus().length, 'logical cores', mib(totalmem()), 'MiB', process.version)
  for (const [repo, sha] of cases) {
    const input = await download(repo, sha)
    const times: number[] = [], peaks: number[] = [], meshes: number[] = [], indexes: number[] = []
    let bytes = 0, size = 0, classes = 0, projects = 0, calls = 0, warm = 0
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const result = spawnSync('dotnet', ['../src/CodeCity.Analyzer/bin/Release/net10.0/CodeCity.Analyzer.dll', '--benchmark'], {
        env: { ...process.env, DOTNET_PROCESSOR_COUNT: '2', DOTNET_GCHeapHardLimit: '20000000' },
        input, maxBuffer: 64 * 1024 * 1024, timeout: 120000, windowsHide: true,
      })
      times.push(performance.now() - start)
      expect(result.status, result.stderr.toString().slice(0, 400)).toBe(0)
      peaks.push(mib(Number(result.stderr.toString())))
      size = result.stdout.byteLength
      const indexing = performance.now()
      const data: Analysis = JSON.parse(result.stdout.toString())
      const graph = indexGraph(data)
      const plan = layout(graph)
      indexes.push(performance.now() - indexing)
      classes = graph.classes.size
      projects = graph.projects.length
      calls = data.calls.length
      const cache = new SnapshotCache()
      cache.put(repo, { graph, revision: { sha, author: '', message: '', date: '' } }, JSON.stringify(data).length * 2)
      const stamp = performance.now()
      for (let n = 0; n < 1000; n++) if (cache.get(repo, sha)?.graph !== graph) throw Error('Cache miss')
      warm += (performance.now() - stamp) / 3
      for (let n = 0; n < 3; n++) {
        const begin = performance.now()
        const { geometry } = buildCity(plan)
        meshes.push(performance.now() - begin)
        bytes = geometry.index!.array.byteLength + Object.values(geometry.attributes)
          .reduce((sum, a) => sum + a.array.byteLength, 0)
        geometry.dispose()
      }
    }
    console.log(JSON.stringify({ repo, projects, classes, calls, jsonMiB: mib(size), workerMs: median(times),
      peakMiB: median(peaks), indexMs: median(indexes), meshMs: median(meshes), meshMiB: mib(bytes),
      cacheUs: Number(warm.toFixed(3)), times }))
  }
}, 1300000)
