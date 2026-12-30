# CodeCity

Explore a public GitHub repository or a local ASP.NET Core sample as a 3D city. Compare two revisions and trace how a change could reach an API endpoint. Follow an endpoint through its identifiable method calls and inspect the source behind each step. CodeCity analyzes text with Roslyn without building or running the target project.

![StoreApi in CodeCity. Four numbered buildings trace GET /api/orders/{id}, with a dashed interface call between the service and the repository.](docs/codecity.png)

## Run locally

For the deployable server, containers, environment configuration, health checks and data handling, see [deployment](docs/deployment.md). For measured repository sizes and timings, see [benchmarks](docs/performance.md).

Install the .NET 10 SDK with the ASP.NET Core runtime, Node.js 22.12+ or 24, npm and Git. Use a WebGL 2 browser for the map. Start in the repository root.

```sh
cd web
npm ci
npm run analyze
npm run dev
```

Open the loopback URL printed by Vite, normally [http://127.0.0.1:5173](http://127.0.0.1:5173). Use the numeric loopback address. No database, API key or service account is required. `npm run analyze` builds CodeCity's trusted analyzer and generates `web/public/analysis.json` for StoreApi. Run it again after updating the analyzer or sample. It also builds a temporary bare Git repository from the bundled sample, analyzes its three commits into `web/public/fixture/`, and removes the temporary repository. Both generated outputs are ignored by Git.

## Review and share

Choose **Import repository**, paste a public GitHub PR URL such as [eShopOnWeb #827](https://github.com/dotnet-architecture/eShopOnWeb/pull/827) and select **Review pull request**. The dashboard compares the merge base to the contributor's head. Open **PR description** to inspect the full pins. Select a building, changed method or C# file for its source diff. Ask **Which endpoints should I retest?** for suggestions based on static paths.

**Share Review** creates a link for a public comparison or the three-commit StoreApi demo. It preserves the pins, view, filter, building and endpoint. Recipients need the same CodeCity site or local server. Live GitHub links require the local analyzer. See the [review guide](docs/reviews.md) for a walkthrough, stale links and limitations.

![Pinned eShopOnWeb pull request with a selected changed class](docs/public-pr.png)

### Build a static demo

From `web` in a Git checkout with the prerequisites above and `npm ci` complete, run `npm run build:demo`. Serve the **contents of `web/dist-demo/` only** from a static HTTP server at the root or a subpath such as `/maps/city/`. No backend, accounts or keys are needed to use the demo. The sample, Time Machine, sharing and deterministic assistant work there. GitHub imports, Ollama and cloud providers require the local server. Use `npm run test:demo` to exercise both hosting layouts.

## Ask CodeCity

Open **Ask** in the city or comparison toolbar. Try **Walk me through GET /api/orders/{id}**, then click **Show path** and use the step arrows. Each citation opens a line in the selected snapshot. The focus icon moves the camera to its building. In **Time Machine**, compare the oldest and newest StoreApi commits and ask **What changed between these commits?**

The deterministic demo runs without keys. A configured model selects evidence, quotes and walkthroughs from a bounded set of facts. CodeCity renders those facts and validates the source and graph references locally. See the [assistant demo, provider setup and limitations](docs/assistant.md) for local Ollama and cloud instructions.

![Ask CodeCity showing the real StoreApi order lookup](docs/assistant-walkthrough.png)

## Import a public repository

1. Click **Import repository** and paste an HTTPS URL such as `https://github.com/dotnet-architecture/eShopOnWeb`.
2. Click **Load branches**, choose a branch, and check the full commit SHA. Accept the branch tip or paste a 40-character SHA reachable from that branch. Older pins are checked against the branch before download.
3. Click **Analyze snapshot**. Cancel or close the dialog to stop the worker. A failed import leaves the previous city in place. Imported snapshots are kept in memory for this tab. **Import repository → Open sample** restores StoreApi.
4. Use **Filters** to view counts and narrow the city by project, namespace or class type. **Endpoints** matches routes, HTTP verbs, actions and controller names. **Classes** and **Methods** search declarations. Select a method to focus its signature, then choose **View source**. The GitHub link opens the same file and line at the pinned commit.

![Public GitHub branch and commit selection](docs/import.png)

The live browser test uses [eShopOnWeb at 4da8212](https://github.com/dotnet-architecture/eShopOnWeb/tree/4da8212117e87d808d4bbc7da6286fd2147ce606). This snapshot contains 10 C# projects. CodeCity identified 235 classes and 25 attribute-routed actions. Missing external libraries produce diagnostics, so the graph is partial. Click the analysis status or **Guide** to read them.

![Repository overview after importing eShopOnWeb](docs/repository.png)

[Inspect the filtered Web project and a source line](docs/source.png)

## Git Time Machine

1. Choose **Time Machine** in the top bar (the history icon on smaller screens). For a GitHub import, the list starts at the pinned commit. Load older commits in pages of 30 and filter the loaded messages, authors or SHAs. Dates are displayed in UTC. With a local snapshot open, this button always offers the offline StoreApi demo.
2. Pick **Before** and **After** in any order. Select previously analyzed revisions or enter full GitHub SHAs. Uncached commits must be reachable from the selected branch. **Compare revisions** analyzes missing snapshots one at a time. **Choose revisions** lets you change the pair or reverse the comparison.
3. Use **Before**, **Changes** and **After** to transition between snapshots on the same city plan. Green buildings were added, red buildings were removed, orange buildings were modified and muted blue buildings were unchanged. Click a count to isolate a status or use **Show** to keep changes and their dependents. The dashboard counts cover the entire pair.
4. Select a class on the map or in the dashboard to see method, endpoint and dependency changes above the two-column source diff. For GitHub snapshots, click a line number to open that line at the corresponding commit. Select an endpoint to follow one potential impact path. Click a verified or inferred hop to read its source evidence. **Exit review** returns to the original city.

![Selecting two commits from the offline fixture](docs/history.png)

### Check the result against the fixture

The [fixture generator](web/scripts/fixture.mjs) writes real Git commits with deliberately chosen edits. Compare the oldest and middle commits. Only `OrderRepository.FindById` changes, adding `AND quantity > 0` on line 11. Only **GET /api/orders/{id}** reaches this method in the graph. The call from `OrdersController.GetById` to `OrderService.GetById` is verified. Reaching `OrderRepository.FindById` from the service depends on an inferred interface implementation.

The oldest and newest commits also swap `LegacySearch` for `SearchTerm` and move the product search route. Expect one added class, one removed class, three modified classes, two changed dependencies and three potentially affected API entries. The old and new routes are separate entries.

![Review dashboard and static impact path over the combined city](docs/time-machine.png)

![ProductService.Search before and after the dependency swap](docs/change-diff.png)

### How to interpret impact

CodeCity matches project-qualified type and method IDs and compares Roslyn declaration spans, including partial classes. It compares method text, signatures, bound references and call targets, directed class dependencies with confidence, and endpoint verb, route and handler. A change to the non-method parts of a type can also affect a method that directly references that type or its fields or properties.

Each revision gets its own reverse traversal. The dashboard lists class dependents separately from method callers. Each marked API has a shortest chain of identified calls ending at a changed method, changed endpoint or bound use of a changed type. In the combined view, the **After** side takes precedence when both have evidence. Choose **Before** to inspect the earlier chain. Inferred calls retain their label. Potential impact is a prompt to review or test the code. It does not establish a runtime failure.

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
| [Production server](web/server/production.ts) and [import handler](web/server/import.ts) | Serve the built app and run only the fixed CodeCity worker. Stream progress and stop it on cancellation or timeout. Development uses the same handlers. The static demo cannot import repositories. |
| [Graph](web/src/graph.ts) | Indexes classes and methods by symbol ID. Starting from an endpoint method, follows calls only, keeps sibling branches separate and stops at cycles. |
| [Assistant](web/src/assistant) and [provider service](web/server/providers.ts) | Retrieve relevant evidence locally, stream a model's selections and resolve navigation against the current graph. |
| [Revision review](web/src/review) | Loads commit metadata, caches analyzed snapshots, computes per-revision impact paths and displays class diffs on a shared city plan. |
| [City](web/src/city) | Maps each namespace to a district and each class to a building. The React Three Fiber scene batches static geometry and projects labels through an orthographic camera. |
| [Explorer and inspector](web/src) | Present the same snapshot as searchable lists, class details and a clickable path with source evidence. |

The sample produces 32 project method calls, including 28 verified and four inferred. A direct type reference counts as a dependency in the inspector but never adds a step to the path. Building heights generally increase with method count. Position and color have no bearing on call relationships.

To inspect another small local project with the same constraints, run this from the repository root and reload the viewer.

```sh
dotnet run --project src/CodeCity.Analyzer -- path/to/Example.csproj web/public/analysis.json
```

Keep `web/public` local. Development snapshots contain **full C# source**, symbols, relative paths, line numbers and diagnostics. GitHub imports do not modify this file. Both build commands regenerate distribution assets in isolation from the approved StoreApi Git tree. Use `npm run build` and `npm run preview` for the full application on loopback. Use `npm run build:demo` for static hosting.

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
npm run build:demo
npm run test:demo
```

Playwright uses installed Google Chrome on Windows and bundled Chromium elsewhere. On Linux or macOS, run `npx playwright install chromium` from `web` before the first browser test. The local suite starts Vite on port 5178. The static suite serves files from `dist-demo` on a temporary port. To include live GitHub tests and refresh screenshots from PowerShell in `web`, use the following commands.

```powershell
$env:CODECITY_LIVE='1'
$env:CODECITY_SCREENSHOT='1'
npm run test:e2e
npm run test:demo
```

- [xUnit](tests/CodeCity.Analyzer.Tests) checks exact routes, method symbols, overloads, call sites, DI evidence, unresolved symbols source-only analysis using execution markers, pinned commit metadata, partial declarations and source spans.
- [Vitest](web/src/graph.test.ts) checks branch isolation, recursion, search, graph validation and placement. [Comparison tests](web/src/review/review.test.ts) use the three generated Git snapshots to check classifications, source lines, exact call sites, unaffected routes, stable placement and cache eviction. [Assistant tests](web/src/assistant) check retrieval, scope, citations, provider streams, errors, cancellation, limits and action validation.
- [Assistant demo](web/e2e/assistant.spec.ts) uses the mock provider even when a cloud model is configured. The optional live Ollama test is described in the [assistant guide](docs/assistant.md).
- [Playwright](web/e2e/city.spec.ts) exercises the generated snapshot in a real browser, including a raycast against a 3D building. [Review tests](web/e2e/review.spec.ts) compare fixture revisions, filter the scene and check the diff and evidence. The opt-in [live test](web/e2e/repository.spec.ts) also compares two public eShopOnWeb revisions.

- [PR and link tests](web/src/review/share.test.ts) check public provenance, merge-base selection, fork identity, unavailable commits and stale links. [Live PR tests](web/e2e/pull.spec.ts) exercise two fork-based PRs. [Static browser tests](web/e2e/demo.static.ts) verify the published fixture, the SQL edit and fresh-browser restoration.

## Scope and limitations

- **Static analysis only.** A verified edge identifies the compile-time target. Conditions, virtual dispatch, middleware and runtime DI configuration can change which code runs. The tool does not issue HTTP requests, execute SQL or profile the API.
- **Import limits.** Public github.com repositories only. GitHub may rate-limit anonymous calls. One import runs at a time, with a 120-second wall-clock limit and a 512 MiB managed heap cap. ZIP limits are 32 MiB downloaded, 128 MiB declared uncompressed and 25,000 entries. The worker reads at most 2,500 C# and project files, 512 KiB each and 8 MiB combined, across at most 40 projects and 2,500 classes. Results are limited to 64 MiB. Unsafe paths and symlinks are rejected. Archives are never extracted and no imported code, build targets, package managers or generators run.
- **History and cache.** GitHub history follows the imported pin. Local CLI projects have no history browser of their own. The demo is synthetic and offline. The in-memory least-recently-used cache is keyed by repository and full SHA and holds up to four snapshots within a 64 MiB estimate (two bytes per serialized character). JavaScript object overhead, the open city and the active comparison are additional. Reloading clears the cache. The import limits apply to each uncached revision independently.
- **Comparison scope.** Renaming a type, changing its project or changing a method's symbol ID appears as removal and addition. Interior comments and whitespace can count as edits. Leading trivia, line offsets and newline style alone are ignored. Nested declarations may also change their enclosing class. Unbound code, configuration changes and unsupported call forms can leave gaps. The dashboard shows diagnostics for both sides. One shortest explanation is shown per endpoint per side. Map arcs are hidden for paths over 64 steps or when a step is filtered out.
- **Source diff limits.** Class diffs cover declaration spans and are paged at 150 rows. Diff computation stops above 50,000 combined lines, 1,200 edits or an 80 ms diff search budget. Lines over 4,000 characters are shortened for display.
- **Project discovery.** For GitHub imports, every `.csproj` in the archive is considered, including tests and projects outside a solution. Files belong to the nearest project directory. Co-located projects share files. The importer reads literal, unconditional `ProjectReference` paths and common SDK implicit usings. It does not evaluate solution configurations, MSBuild, custom compile items, external packages or generated code. The original local CLI still analyzes a single project directory using explicit usings. Both modes use only the analyzer's .NET and ASP.NET Core framework metadata. The first 100 binding diagnostics are displayed.
- **Controller actions.** Discovery covers explicit MVC HTTP verb attributes and simple attribute routes, including `[controller]` and `[action]`. Minimal APIs, conventional routes, inherited actions and custom routing conventions are outside this milestone.
- **Calls and inference.** Ordinary declared class methods and explicit interface implementations are indexed. Constructors, property accessors, callbacks, local functions, reflection and external calls are omitted. The DI rule looks for a constructor parameter or a directly assigned readonly field and one recognized generic `AddScoped`, `AddTransient` or `AddSingleton` registration. It does not interpret arbitrary factories, containers or conditional registration logic. Unknown relationships are left out.
- **Scale.** A trace is capped at 64 branches and 64 steps per branch. Truncated paths and cycles are marked. Large cities simplify façades and limit district labels. The map draws up to 12 neighbors per direction. Search and filter to focus on a smaller area. Counts reflect visible classes and distinct directed class dependencies. Source is paged in blocks of 250 lines.
- **Sample database.** StoreApi is a source fixture. Running it separately would require a registered database provider, connection settings and a schema supporting its SQL, including `RETURNING`. These are unnecessary for CodeCity.
