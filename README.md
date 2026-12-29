# CodeCity

Explore a small ASP.NET Core codebase as a 3D map and follow a request from its controller to its database call. CodeCity reads local C# files with Roslyn. It never builds or runs the project being analyzed.

![StoreApi in CodeCity. Four numbered buildings trace GET /api/orders/{id}, with a dashed interface call between the service and the repository.](docs/codecity.png)

## Run locally

Install the .NET 10 SDK with the ASP.NET Core runtime, Node.js 22.12+ or 24, and npm. Use a WebGL 2 browser for the map. Start in the repository root.

```sh
cd web
npm ci
npm run analyze
npm run dev
```

Open the loopback URL printed by Vite, normally [http://127.0.0.1:5173](http://127.0.0.1:5173). No database, server project, API key or service account is required. Run `npm run analyze` again and reload the page after changing the sample. The generated `web/public/analysis.json` is ignored by Git.

## Walk through a request

1. Start with **GET /api/orders/{id}**. Four numbered buildings match four steps in the request panel. Click a step or a building to see signatures, file paths, 1-based line numbers and dependencies.
2. Click the **dashed amber** connector. Roslyn resolves a call to `IOrderRepository.FindById`. A single `AddScoped<IOrderRepository, OrderRepository>` registration in [Program.cs](samples/StoreApi/Program.cs) suggests which class handles it. That hop is **inferred**.
3. Follow the **solid cyan** connector to `StoreDatabase.Query<T>`. This call is **verified** against the method symbol in [OrderRepository.cs](samples/StoreApi/Data/OrderRepository.cs). The trace ends at the project's database access method.
4. Search for `POST orders`. Select **POST /api/orders** and use the branch arrows to inspect the customer lookup, product lookup and insert separately. They are potential calls from the same method. The sequence of branches does not indicate runtime order.

Drag to orbit, right-drag to pan and scroll to zoom. Use **Reset camera** to restore the initial view. Switch to **Classes** to find buildings by name or method, including data-only models. Press `/` to focus the visible search field and Escape to clear it or close the inspector.

## How it works

| Component | Responsibility |
| --- | --- |
| [StoreApi](samples/StoreApi) | Static fixture with four namespaces, 17 classes, 34 declared class methods and ten attribute-routed endpoints. |
| [Analyzer](src/CodeCity.Analyzer) | Parses source, binds calls, records direct type references, identifies MVC routes and emits a deterministic JSON snapshot with evidence and diagnostics. |
| [Graph](web/src/graph.ts) | Indexes classes and methods by symbol ID. Starting from an endpoint method, follows calls only, keeps sibling branches separate and stops at cycles. |
| [City](web/src/city) | Maps each namespace to a district and each class to a building. The React Three Fiber scene batches static geometry and projects labels through an orthographic camera. |
| [Explorer and inspector](web/src) | Present the same snapshot as searchable lists, class details and a clickable path with source evidence. |

The sample produces 32 project method calls, including 28 verified and four inferred. A direct type reference counts as a dependency in the inspector but never adds a step to the path. Building heights generally increase with method count. Position and color have no bearing on call relationships.

To inspect another small local project with the same constraints, run this from the repository root and reload the viewer.

```sh
dotnet run --project src/CodeCity.Analyzer -- path/to/Example.csproj web/public/analysis.json
```

Keep generated snapshots local. They contain project symbols, relative paths, line numbers and diagnostics. Vite includes the current snapshot in `web/dist` when you build the viewer.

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

Playwright uses installed Google Chrome on Windows and bundled Chromium elsewhere. On Linux or macOS, run `npx playwright install chromium` from `web` before the first browser test. Stop any unrelated server on port 5173. To refresh the screenshot, set `CODECITY_SCREENSHOT=1` when running the browser tests.

- [xUnit](tests/CodeCity.Analyzer.Tests) checks exact routes, method symbols, overloads, call sites, DI evidence, unresolved symbols and source-only analysis using execution markers.
- [Vitest](web/src/graph.test.ts) checks branch isolation, recursion, search, graph validation and placement.
- [Playwright](web/e2e/city.spec.ts) exercises the generated snapshot in a real browser, including a raycast against a 3D building.

## Scope and limitations

- **Static analysis only.** A verified edge identifies the compile-time target. Conditions, virtual dispatch, middleware and runtime DI configuration can change which code runs. The tool does not issue HTTP requests, execute SQL or profile the API.
- **One source directory.** The project path locates the source root. The analyzer reads `.cs` files recursively, skipping `bin`, `obj`, hidden or linked entries and nested projects. It does not evaluate MSBuild, compile items, build configurations, implicit usings, generators, project references or third-party packages. Only the analyzer's .NET and ASP.NET Core framework metadata is available. Use explicit usings. Review diagnostics for incomplete binding.
- **Controller actions.** Discovery covers explicit MVC HTTP verb attributes and simple attribute routes, including `[controller]` and `[action]`. Minimal APIs, conventional routes, inherited actions and custom routing conventions are outside this milestone.
- **Calls and inference.** Ordinary declared class methods and explicit interface implementations are indexed. Constructors, property accessors, callbacks, local functions, reflection and external calls are omitted. The narrow DI rule requires a source interface on a primary-constructor parameter and one recognized generic `AddScoped`, `AddTransient` or `AddSingleton` registration. It does not interpret arbitrary factories, containers or conditional registration logic. Unknown relationships are left out.
- **Small projects.** A trace is capped at 64 branches and 64 steps per branch. Truncated paths and cycles are marked. Dense or rotated maps can obscure labels. Orbit, zoom or use the searchable class list.
- **Sample database.** StoreApi is a source fixture. Running it separately would require a registered database provider, connection settings and a schema supporting its SQL, including `RETURNING`. These are unnecessary for CodeCity.
