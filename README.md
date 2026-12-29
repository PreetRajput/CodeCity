# CodeCity

Explore a public GitHub repository or a local ASP.NET Core sample as a 3D city. Follow an endpoint through its identifiable method calls and inspect the source behind each step. CodeCity analyzes text with Roslyn without building or running the target project.

![StoreApi in CodeCity. Four numbered buildings trace GET /api/orders/{id}, with a dashed interface call between the service and the repository.](docs/codecity.png)

## Run locally

Install the .NET 10 SDK with the ASP.NET Core runtime, Node.js 22.12+ or 24, and npm. Use a WebGL 2 browser for the map. Start in the repository root.

```sh
cd web
npm ci
npm run analyze
npm run dev
```

Open the loopback URL printed by Vite, normally [http://127.0.0.1:5173](http://127.0.0.1:5173). Use the numeric loopback address. No database, API key or service account is required. `npm run analyze` builds CodeCity's trusted analyzer and generates `web/public/analysis.json` for StoreApi. Run it again after updating the analyzer or sample. The generated file is ignored by Git.

## Import a public repository

1. Click **Import repository** and paste an HTTPS URL such as `https://github.com/dotnet-architecture/eShopOnWeb`.
2. Click **Load branches**, choose a branch, and check the full commit SHA. Accept the branch tip or paste a 40-character SHA reachable from that branch. Older pins are checked against the branch before download.
3. Click **Analyze snapshot**. Cancel or close the dialog to stop the worker. A failed import leaves the previous city in place. Imports live in memory until you switch snapshots or reload. **Import repository → Open sample** restores StoreApi.
4. Use **Filters** to view counts and narrow the city by project, namespace or class type. **Endpoints** matches routes, HTTP verbs, actions and controller names. **Classes** and **Methods** search declarations. Select a method to focus its signature, then choose **View source**. The GitHub link opens the same file and line at the pinned commit.

![Public GitHub branch and commit selection](docs/import.png)

The live browser test uses [eShopOnWeb at 4da8212](https://github.com/dotnet-architecture/eShopOnWeb/tree/4da8212117e87d808d4bbc7da6286fd2147ce606). This snapshot contains 10 C# projects. CodeCity identified 235 classes and 25 attribute-routed actions. Missing external libraries produce diagnostics, so the graph is partial. Click the analysis status or **Guide** to read them.

![Repository overview after importing eShopOnWeb](docs/repository.png)

[Inspect the filtered Web project and a source line](docs/source.png)

## Walk through a request

1. Start with **GET /api/orders/{id}**. Four numbered buildings match four steps in the request panel. Click a step or a building to see signatures, file paths, 1-based line numbers and dependencies.
2. Click the **dashed amber** connector. Roslyn resolves a call to `IOrderRepository.FindById`. A single `AddScoped<IOrderRepository, OrderRepository>` registration in [Program.cs](samples/StoreApi/Program.cs) suggests which class handles it. That hop is **inferred**.
3. Follow the **solid cyan** connector to `StoreDatabase.Query<T>`. This call is **verified** against the method symbol in [OrderRepository.cs](samples/StoreApi/Data/OrderRepository.cs). The trace ends at the project's database access method.
4. Search for `POST orders`. Select **POST /api/orders** and use the branch arrows to inspect the customer lookup, product lookup and insert separately. They are potential calls from the same method. The sequence of branches does not indicate runtime order.

Drag to orbit, right-drag to pan and scroll to zoom. Use **Reset camera** to restore the initial view. Switch to **Classes** to find buildings by name or method, including data-only models. Press `/` to focus the visible search field and Escape to clear it or close the inspector.

**Play journey** reveals the steps and highlights each method in sequence. Pause, resume or replay the selected branch. A path stops when the next class is filtered out. Selecting a class switches the map to dependency mode. Cyan lines run to outgoing dependencies, purple lines come from incoming dependents, and dashed lines indicate inferred links. The inspector lists both directions even when some neighbors are off the filtered map. Close it to return to the endpoint.

## How it works

| Component | Responsibility |
| --- | --- |
| [StoreApi](samples/StoreApi) | Static fixture with four namespaces, 17 classes, 34 declared class methods and ten attribute-routed endpoints. |
| [Analyzer](src/CodeCity.Analyzer) | Parses source, binds calls, records direct type references, identifies MVC routes and emits a deterministic JSON snapshot with evidence and diagnostics. |
| [Import worker](src/CodeCity.Analyzer/Import) | Reads a public GitHub archive in memory and creates one Roslyn compilation per project. Project-qualified IDs distinguish like-named symbols. |
| [Vite bridge](web/server/import.ts) | Runs only the fixed CodeCity worker, streams progress and stops it on cancellation or timeout. Available with the local dev and preview servers. A static copy of the frontend cannot import repositories. |
| [Graph](web/src/graph.ts) | Indexes classes and methods by symbol ID. Starting from an endpoint method, follows calls only, keeps sibling branches separate and stops at cycles. |
| [City](web/src/city) | Maps each namespace to a district and each class to a building. The React Three Fiber scene batches static geometry and projects labels through an orthographic camera. |
| [Explorer and inspector](web/src) | Present the same snapshot as searchable lists, class details and a clickable path with source evidence. |

The sample produces 32 project method calls, including 28 verified and four inferred. A direct type reference counts as a dependency in the inspector but never adds a step to the path. Building heights generally increase with method count. Position and color have no bearing on call relationships.

To inspect another small local project with the same constraints, run this from the repository root and reload the viewer.

```sh
dotnet run --project src/CodeCity.Analyzer -- path/to/Example.csproj web/public/analysis.json
```

Keep generated snapshots local. They contain **full C# source**, symbols, relative paths, line numbers and diagnostics. Vite includes the local snapshot in `web/dist` when you build the viewer. GitHub imports do not modify this file.

## Tests

Run these commands from the repository root after installing the prerequisites. The solution contains only the analyzer and its tests. The sample is deliberately excluded from the build.

```sh
dotnet test CodeCity.slnx
cd web
npm ci
npm run analyze
npm test
npm run build
npm run test:e2e
```

Playwright uses installed Google Chrome on Windows and bundled Chromium elsewhere. On Linux or macOS, run `npx playwright install chromium` from `web` before the first browser test. Tests start an isolated Vite server on port 5178. The live GitHub test is opt-in. To run it and refresh the screenshots from PowerShell in `web`, use the following commands.

```powershell
$env:CODECITY_LIVE='1'
$env:CODECITY_SCREENSHOT='1'
npm run test:e2e
```

- [xUnit](tests/CodeCity.Analyzer.Tests) checks exact routes, method symbols, overloads, call sites, DI evidence, unresolved symbols and source-only analysis using execution markers.
- [Vitest](web/src/graph.test.ts) checks branch isolation, recursion, search, graph validation and placement.
- [Playwright](web/e2e/city.spec.ts) exercises the generated snapshot in a real browser, including a raycast against a 3D building.

## Scope and limitations

- **Static analysis only.** A verified edge identifies the compile-time target. Conditions, virtual dispatch, middleware and runtime DI configuration can change which code runs. The tool does not issue HTTP requests, execute SQL or profile the API.
- **Import limits.** Public github.com repositories only. GitHub may rate-limit anonymous calls. One import runs at a time, with a 120-second wall-clock limit and a 512 MiB managed heap cap. ZIP limits are 32 MiB downloaded, 128 MiB declared uncompressed and 25,000 entries. The worker reads at most 2,500 C# and project files, 512 KiB each and 8 MiB combined, across at most 40 projects and 2,500 classes. Results are limited to 64 MiB. Unsafe paths and symlinks are rejected. Archives are never extracted and no imported code, build targets, package managers or generators run.
- **Project discovery.** For GitHub imports, every `.csproj` in the archive is considered, including tests and projects outside a solution. Files belong to the nearest project directory. Co-located projects share files. The importer reads literal, unconditional `ProjectReference` paths and common SDK implicit usings. It does not evaluate solution configurations, MSBuild, custom compile items, external packages or generated code. The original local CLI still analyzes a single project directory using explicit usings. Both modes use only the analyzer's .NET and ASP.NET Core framework metadata. The first 100 binding diagnostics are displayed.
- **Controller actions.** Discovery covers explicit MVC HTTP verb attributes and simple attribute routes, including `[controller]` and `[action]`. Minimal APIs, conventional routes, inherited actions and custom routing conventions are outside this milestone.
- **Calls and inference.** Ordinary declared class methods and explicit interface implementations are indexed. Constructors, property accessors, callbacks, local functions, reflection and external calls are omitted. The DI rule looks for a constructor parameter or a directly assigned readonly field and one recognized generic `AddScoped`, `AddTransient` or `AddSingleton` registration. It does not interpret arbitrary factories, containers or conditional registration logic. Unknown relationships are left out.
- **Scale.** A trace is capped at 64 branches and 64 steps per branch. Truncated paths and cycles are marked. Large cities simplify façades and limit district labels. The map draws up to 12 neighbors per direction. Search and filter to focus on a smaller area. Counts reflect visible classes and distinct directed class dependencies. Source is paged in blocks of 250 lines.
- **Sample database.** StoreApi is a source fixture. Running it separately would require a registered database provider, connection settings and a schema supporting its SQL, including `RETURNING`. These are unnecessary for CodeCity.
