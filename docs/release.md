# v1.0.0 release preparation

**Status** · Proposed first release. The package and analyzer versions are set to 1.0.0 for review. This document does not tag a commit, publish a release, change repository visibility or provision hosting.

## Draft release notes

CodeCity maps a C# codebase into a 3D city. Developers can follow a request, inspect methods and dependency evidence, compare commits and review public GitHub pull requests. The first-time StoreApi walkthrough leads from a controller to the SQL predicate behind one potential retest. Share links restore pinned revisions and selections.

- The **static distribution** includes public sample data and a deterministic in-browser assistant. It works on a subpath and needs only a static HTTP server.
- The **full distribution** adds a standalone Node server and published .NET worker, exact-origin controls, rate and concurrency limits, startup validation, health probes and optional model integration. Docker Compose supports both targets.
- [Measurements](performance.md) cover three source archives. Changes reduce mesh buffer sizes and avoid serializing complete graphs again when budgeting browser cache entries. Cold analysis latency varies.
- [Known limits](../README.md#scope-and-limitations) include partial source binding, attribute-routed controller coverage, bounded diffs and resource ceilings. Static impact is a reason to investigate. Runtime failures require independent evidence.

## Release candidate checklist

1. Review the runtime PR before the launch PR. If using squash merges, rebase or retarget the second PR onto the resulting main commit and confirm the diff contains only the launch work.
2. Verify the license choice and attribution, including bundled font and library notices. Review repository visibility, screenshots and the approved StoreApi tree before any public launch.
3. On the exact proposed release commit, run [the tests and builds](../README.md#tests), `npm audit` from `web`, and `dotnet list CodeCity.slnx package --vulnerable --include-transitive` from the root. Check the live GitHub suite with `CODECITY_LIVE=1`. Review CI, including both container health checks.
4. Open the sample, follow the tour and verify the SQL change and inferred hop. Test a fresh browser with a shared review. Confirm the demo has no private data and makes no backend requests. Verify public PR pinning in the full app. Have a new user try the tour and time it independently.
5. Prepare the demo archive from the **contents** of `web/dist-demo/`. Keep `dist` and `server-dist` together for the full application, or build the container targets. Record checksums for any final published archives. The CI demo artifact is short-lived and is not a release.
6. Obtain maintainer approval before tagging, publishing or deploying. No automatic release or deployment runs on merge. Retain the previous verified artifacts for rollback. See the [operations guide](deployment.md).

## Upgrading an existing checkout

Install the locked dependencies with `npm ci` in `web`. Rebuild both production directories from the same checkout. Development snapshots remain local to `web/public`. Optional cloud users must explicitly allow sharing when opening Ask. No migration or persistent service state is required.
