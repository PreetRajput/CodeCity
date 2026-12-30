# Repository benchmark

Run `npm run benchmark` in `web` after `npm ci`. The [harness](../web/scripts/benchmark.test.ts) reads the pinned sample tree and downloads two public ZIPs in memory. It starts a fresh Release worker three times per archive with a two-processor setting, a 512 MiB managed heap limit and a 120-second timeout per process. Each process reads and analyzes the archive as data through the fixture reader. No target code executes. Network time and GitHub metadata lookup are excluded.

Measured on Windows x64, Intel Core i5-13500H, 16 logical CPUs, about 15.6 GiB RAM, Node 24.11.1 and .NET 10. These are single-machine measurements under variable desktop load. The baseline used the Milestone 5 analysis and mesh code with the same measurement harness. Values separated by an arrow show baseline and the first Milestone 6 run.

| Input | Projects | Classes | Bound or inferred calls | Snapshot MiB | Median cold worker ms | Median peak working set MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| StoreApi, tree `5cbae54` | 1 | 17 | 32 | 0.05 | 1,438 → 4,148 | 203.70 → 203.81 |
| [eShopOnWeb](https://github.com/dotnet-architecture/eShopOnWeb/tree/4da8212117e87d808d4bbc7da6286fd2147ce606) | 10 | 235 | 188 | 0.89 | 12,466 → 4,806 | 251.33 → 246.70 |
| [Newtonsoft.Json](https://github.com/JamesNK/Newtonsoft.Json/tree/0a2e291c0d9c0c7675d445703e51750363a549ef) | 3 | 1,458 | 11,429 | 18.17 | 47,895 → 57,287 | 621.80 → 537.19 |

The cold worker includes process startup, archive checks, Roslyn, serialization and transfer to the parent process. Peak working set includes runtime and native allocations beyond the managed heap. Cold time varied substantially. For Newtonsoft.Json, individual baseline runs took 20.01, 47.90 and 71.11 seconds. The first updated runs took 51.20, 57.29 and 60.89 seconds. These data do not establish a general analyzer speedup. Do not use the medians as latency guarantees.

| Input | JSON parse, graph index and layout ms | Mesh creation ms | Mesh attribute and index MiB | Warm tab lookup µs |
| --- | ---: | ---: | ---: | ---: |
| StoreApi | 0.49 → 1.03 | 36.11 → 11.00 | 2.64 → 2.11 | 0.64 → 1.14 |
| eShopOnWeb | 6.23 → 5.12 | 13.49 → 2.00 | 1.13 → 0.88 | 1.02 → 0.72 |
| Newtonsoft.Json | 114.50 → 212.74 | 75.47 → 25.22 | 6.71 → 5.37 | 0.89 → 1.06 |

Indexing and mesh generation run in Node using the application modules. Mesh time is the median of nine constructions. The byte count covers active buffer views. It excludes spare CPU capacity, driver allocations, textures and browser memory. The small sample has detailed façades, while more than 60 buildings use compact geometry. These are CPU construction times, not browser frame rates. Warm lookup is the mean of 3,000 exact-key cache hits and excludes rendering.

## Changes and limits

- Emit UTF-8 JSON directly to stdout. Skip unnecessary semantic queries for unrelated method names in registration discovery and avoid formatting external call evidence. The same three snapshots retained their counts.
- Reuse the received event length to budget imported graphs in the tab cache. This avoids a second serialization of the complete source. Keep the four-entry, estimated 64 MiB limit. The active pair and JavaScript overhead are separate. No cross-user source cache is introduced.
- Write positions, normalized 16-bit colors and indices directly into typed arrays. Keep the batched draw call, original building geometry and existing large-city simplification. Dense scenes use 32-bit indices.
- Default to one worker and reject excess imports promptly. Test memory and response times on the intended hardware before increasing concurrency. A PR comparison needs two analyses on a cold cache. The measurements exclude proxy, TLS and archive download time.

## Repeatability

A second updated run without a simultaneous application build produced these medians. The medium input showed the largest relative variation. The measured reductions in mesh bytes repeated on all three inputs.

| Input | Worker ms | Peak MiB | Index ms | Mesh ms | Mesh MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| StoreApi | 4,287 | 203.77 | 1.07 | 10.80 | 2.11 |
| eShopOnWeb | 16,868 | 256.79 | 12.00 | 5.13 | 0.88 |
| Newtonsoft.Json | 56,934 | 539.70 | 180.91 | 23.23 | 5.37 |
