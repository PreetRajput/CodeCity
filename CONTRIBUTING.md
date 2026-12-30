# Contributing to CodeCity

Start with [the local setup](README.md#run-locally). The production build uses the committed StoreApi tree. During development, run `npm run analyze` in `web` whenever the analyzer or the sample changes, then `npm run dev`. Keep the development server on loopback.

## Make a change

1. Branch from the latest main. Keep the change small enough to review as a unit. Include the problem, the expected behavior and a way to reproduce it.
2. Add a minimal synthetic C# fixture or a public example pinned to a full commit SHA. Avoid uploading private source, absolute paths, tokens, chats and generated local snapshots.
3. Preserve the distinctions between bound calls, inferred dispatch and potential impact. Test a negative case as well as the expected path. Leave unsupported relationships unresolved.
4. Keep imported code as data. Do not add build, restore, generator, package installation or command execution to the importer. Credentials belong in the server environment. The sample site must keep working without any backend.
5. Run [the test commands](README.md#tests). Explain any skips, including provider or GitHub network tests. Include a desktop and narrow-screen screenshot for visual changes. Mention a reproducible measurement for a performance change.

## Test map

| Area | Where to start |
| --- | --- |
| Roslyn, archive and GitHub metadata | [Analyzer tests](tests/CodeCity.Analyzer.Tests) |
| Calls, UI geometry, provider selection, server limits and cancellation | [Vitest tests](web/src) |
| Guided demo, sharing, imports, camera, comparison and production behavior | [Playwright suites](web/e2e) |
| CI and container smoke tests | [Validation workflow](.github/workflows/validate.yml) |

The regular test suite is deterministic. From `web`, set `CODECITY_LIVE=1` to include anonymous GitHub access in `npm run test:e2e`. Run `npm run benchmark` separately. Never run code or package commands from a downloaded benchmark archive.

To refresh just the tour screenshots, set `CODECITY_TOUR_SHOTS=1` before `npm run test:demo`. For the short WebM, install the Playwright recorder with `npx playwright install ffmpeg` and set `CODECITY_RECORD=1`. The recording uses the static fixture and introduces pauses for reading. Keep recording flags off for CI.

Changes to the committed StoreApi fixture require reviewing the full tree, updating its approved tree ID, verifying all three generated commit IDs, and revisiting the tour, tests and documentation. Check both build outputs for unintended content before publishing.

## Report problems safely

For routine bugs include the version, browser, reproduction steps and expected result. For a security concern, use a private channel with the maintainer before sharing details publicly. Use synthetic data and redact sensitive request bodies and credentials. No public report should contain private repository contents.

By submitting a contribution you agree to make it available under the [project license](LICENSE).
