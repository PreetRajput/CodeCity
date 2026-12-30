# CodeCity

Explore a C# codebase as a 3D city. Pick an API route, follow its calls across classes, then compare two commits to see which endpoints deserve a closer look.

[Watch the short StoreApi demo](docs/storeapi-tour.webm) · [Run locally](#run-locally) · [Review a pull request](docs/reviews.md) · [Deploy](docs/deployment.md) · [Contribute](CONTRIBUTING.md)

![The StoreApi tour follows an order from OrdersController to OrderRepository. The amber dashed connector marks inferred dispatch.](docs/tour-1440.png)

## Try it in two minutes

1. Choose **Take a 2-minute tour** or **Guide → Start StoreApi tour**. Follow `GET /api/orders/{id}` from its controller to the database layer with **Next call**.
2. Click a connector to inspect the evidence. A solid line marks a verified static call. The dashed hop to `OrderRepository.FindById` is inferred from a dependency injection registration.
3. Choose **Review the change → Inspect SQL change**. Line 11 adds `AND quantity > 0`. The order lookup is the only endpoint in the sample graph that reaches this edit. A manual retest could check orders with zero and positive quantities.
4. Close the diff. Choose **Share Review** to reopen the pinned comparison in another browser.

[Mobile view](docs/tour-390.png) · [SQL diff](docs/order-predicate.png) · [Evidence and retesting](docs/retest.png)

## Run locally

Use a Git checkout, .NET 10 SDK, Git, Node.js 22.12+ or 24, npm and a WebGL 2 browser. From the repository root, build and start the production app.

```sh
cd web
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). StoreApi works without login, credentials, a model or a database. The full server runs Node alongside the published .NET analyzer. For development with hot reload, run `npm run analyze` and `npm run dev` in `web`, then open the numeric loopback URL.

| Distribution | How to use it |
| --- | --- |
| Public sample | Run `npm run build:demo` in `web`. Serve only the contents of `dist-demo/` at a static HTTP(S) root or subpath. Includes the tour, fixture history, share links and offline assistant. |
| Full application | Use the production commands above. For Docker, run `docker compose up --build -d --wait codecity` from the root after building. Includes public GitHub imports, PRs and optional model providers. |

See [deployment instructions](docs/deployment.md) for the demo container, environment settings, health checks, network restrictions and rollback. Use the sample distribution for public access. The full service has no authentication.

## Explore a repository

- **Import repository** accepts a public GitHub repository or pull request URL. Choose a branch and SHA or review a PR at its merge base and head. CodeCity reads C# and project files without executing the imported code or its build scripts.
- **Search and filter** across projects, namespaces, controllers, methods and endpoints. Select a building for its source and incoming and outgoing dependencies. [Exploration guide](docs/exploration.md)
- **Time Machine** compares two revisions on the same city plan. Green is added, orange is modified and red is removed. Inspect changes and potential impact paths with direct line links. [Review guide](docs/reviews.md)
- **Ask** retrieves a bounded set of source-backed facts and lets you follow citations. The deterministic provider is the default. A server-configured cloud model also requires consent in the panel. [Model setup and data sharing](docs/assistant.md)

![Reviewing eight modified classes from a public eShopOnWeb fork](docs/public-pr.png)

## Architecture

```mermaid
flowchart TB
  assets["Approved StoreApi Git tree"] --> build["Isolated fixture build"]
  build --> site["Static files or full server"]
  site --> ui["React · TypeScript · Three.js"]
  ui --> graph["Tab-local graph, paths, cache and diff"]
  graph --> ui
  ui -->|Full app only| api["Node HTTP service"]
  api -->|Bounded JSON via stdin| worker["Isolated .NET 10 worker"]
  worker -->|Read-only HTTPS| github["GitHub metadata and pinned ZIP"]
  worker --> roslyn["Roslyn source analysis"]
  roslyn -->|Snapshot and progress| api
  api -->|Response| ui
  api -->|Selected facts only| ai["Mock, local Ollama or opt-in cloud"]
```

[Source analyzer](src/CodeCity.Analyzer) · [Server](web/server) · [3D scene](web/src/city) · [Comparison](web/src/review) · [Benchmark results](docs/performance.md)

## Tests

```sh
dotnet test CodeCity.slnx
cd web
npm ci
npm run analyze
npm test
npm run test:e2e
npm run build
npm run test:production
npm run build:demo
npm run test:demo
```

On Windows the browser suites use Google Chrome. On Linux or macOS run `npx playwright install chromium` from `web` first. Set `CODECITY_LIVE=1` to include the public GitHub tests. The optional Ollama test uses `CODECITY_TEST_OLLAMA_MODEL`. See [contributor instructions](CONTRIBUTING.md) and [release checks](docs/release.md).

## Scope and limitations

- **Static analysis only.** A verified edge identifies the compile-time target. Conditions, virtual dispatch, middleware and runtime DI configuration can change which code runs. The tool does not issue HTTP requests, execute SQL or profile the API.
- **Import limits.** Public github.com repositories only. GitHub may rate-limit anonymous calls. By default one import runs at a time, with a 120-second wall-clock limit and a 512 MiB managed heap cap. ZIP limits are 32 MiB downloaded, 128 MiB declared uncompressed and 25,000 entries. The worker reads at most 2,500 C# and project files, 512 KiB each and 8 MiB combined, across at most 40 projects and 2,500 classes. Results are limited to 64 MiB. Unsafe paths and symlinks are rejected. Archives are never extracted and no imported code, build targets, package managers or generators run.
- **History and cache.** GitHub history follows the imported pin. Local CLI projects have no history browser of their own. The demo is synthetic and offline. The in-memory least-recently-used cache is keyed by repository and full SHA and holds up to four snapshots within a 64 MiB estimate (two bytes per serialized character). JavaScript object overhead, the open city and the active comparison are additional. Reloading clears the cache. The import limits apply to each uncached revision independently.
- **Comparison scope.** Renaming a type, changing its project or changing a method's symbol ID appears as removal and addition. Interior comments and whitespace can count as edits. Leading trivia, line offsets and newline style alone are ignored. Nested declarations may also change their enclosing class. Unbound code, configuration changes and unsupported call forms can leave gaps. The dashboard shows diagnostics for both sides. One shortest explanation is shown per endpoint per side. Map arcs are hidden for paths over 64 steps or when a step is filtered out.
- **Source diff limits.** Class diffs cover declaration spans. Class and C# file diffs are paged at 150 rows. Diff computation stops above 50,000 combined lines, 1,200 edits or an 80 ms diff search budget. Lines over 4,000 characters are shortened for display.
- **Project discovery.** For GitHub imports, every `.csproj` in the archive is considered, including tests and projects outside a solution. Files belong to the nearest project directory. Co-located projects share files. The importer reads literal, unconditional `ProjectReference` paths and common SDK implicit usings. It does not evaluate solution configurations, MSBuild, custom compile items, external packages or generated code. The original local CLI still analyzes a single project directory using explicit usings. Both modes use only the analyzer's .NET and ASP.NET Core framework metadata. The first 100 binding diagnostics are displayed.
- **Controller actions.** Discovery covers explicit MVC HTTP verb attributes and simple attribute routes, including `[controller]` and `[action]`. Minimal APIs, conventional routes, inherited actions and custom routing conventions are outside this milestone.
- **Calls and inference.** Ordinary declared class methods and explicit interface implementations are indexed. Constructors, property accessors, callbacks, local functions, reflection and external calls are omitted. The DI rule looks for a constructor parameter or a directly assigned readonly field and one recognized generic `AddScoped`, `AddTransient` or `AddSingleton` registration. It does not interpret arbitrary factories, containers or conditional registration logic. Unknown relationships are left out.
- **Scale.** A trace is capped at 64 branches and 64 steps per branch. Truncated paths and cycles are marked. Large cities simplify façades and limit district labels. The map draws up to 12 neighbors per direction. Search and filter to focus on a smaller area. Counts reflect visible classes and distinct directed class dependencies. Source is paged in blocks of 250 lines.
- **Sample database.** StoreApi is a source fixture. Running it separately would require a registered database provider, connection settings and a schema supporting its SQL, including `RETURNING`. These are unnecessary for CodeCity.

## License

[MIT](LICENSE) for CodeCity. Third-party libraries and fonts retain their respective licenses. Both browser builds include `licenses.txt`.
