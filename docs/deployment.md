# Operating CodeCity

## Choose a distribution

For a public portfolio site, build the **StoreApi demo**. For public GitHub imports and optional model access, run the **full service** on a trusted network. Neither distribution needs a GitHub token. There is no user authentication, authorization or tenant isolation. Keep the full service behind network access controls, especially when a provider can incur charges.

Use a Git checkout with Git, .NET 10 SDK, Node.js 22.12+ or 24 and npm. The build checks the approved Git tree for StoreApi and reads the tracked logo. A source ZIP without Git objects is insufficient. Run from the repository root.

```sh
cd web
npm ci
npm run build
npm start
```

Open [the production app](http://127.0.0.1:8080). The built HTTP server runs with Node and the ASP.NET Core 10 runtime. It needs neither Vite nor installed npm packages at runtime. Copy **both** `web/dist` and `web/server-dist` as siblings on the target and start `node server-dist/server.mjs` from their parent. Check `/healthz` for liveness and `/readyz` for the assembled application files. Startup also probes the .NET worker and checks provider configuration. Health checks never call GitHub or a model.

For static hosting, use `npm run build:demo` in `web`, then **only** serve the contents of `dist-demo/`. Paths are relative, so a directory ending in a slash works at the root or under a prefix. Serve JS modules, CSS, JSON, SVG and WOFF2 with their normal MIME types. Revalidate HTML and fixture data on updates. The demo does not contact a model or an importer. Never publish `web/public`, repository checkouts or a Vite development server. See [fixture provenance and shared links](reviews.md).

## Containers

Build the browser and analyzer bundles above first. The Dockerfile packages prepared artifacts so the build context excludes Git history, development snapshots and working source. Run these commands from the repository root with a Linux container engine and Compose v2.

```sh
docker compose up --build -d --wait codecity
curl -fsS http://127.0.0.1:8080/readyz
# After npm run build:demo in web
docker compose --profile demo up --build -d --wait demo
curl -fsS http://127.0.0.1:8081/fixture/history.json
docker compose --profile demo down
```

The targets are independent. The demo image uses unprivileged nginx. The full image uses the unprivileged .NET runtime user and the Node executable. Compose publishes only loopback ports, drops capabilities, mounts a small temporary filesystem and uses read-only roots. The full service defaults to one worker and a 1.5 GiB container limit. Measure memory before increasing concurrency. Use an external TLS terminator for HTTPS, forward the original Host header, disable response buffering on `/__codecity/`, allow 130 seconds for an analysis response and apply per-client ingress limits. Serve the full app at the origin root. Reserve subpath deployments for the static build.

| Environment setting | Default and bounds |
| --- | --- |
| `PORT` | 8080, 1–65535. Compose maps the fixed internal port 8080. |
| `CODECITY_BIND` | 127.0.0.1 on the host or 0.0.0.0 in the container |
| `CODECITY_ORIGIN` | Exact browser origin such as `http://127.0.0.1:8080` or `https://city.example`. No path or trailing slash. |
| `CODECITY_WORKERS` | 1, maximum 4 simultaneous import processes. Excess work gets HTTP 429. |
| `CODECITY_IMPORTS_PER_MINUTE` | 30, maximum 120 requests per process in a rolling minute. A cold PR review uses three requests. |
| `CODECITY_AI_PROVIDER` | `mock` by default. Explicitly configure `ollama` or `cloud` with the [provider instructions](assistant.md). |

Cloud prompts require the server setting and consent in the open assistant panel. Keep runtime credentials in a secret manager. Never prefix them with `VITE_`. Ollama uses loopback, so for a host Ollama installation use the host version of CodeCity. The container has its own loopback interface.

## Review of boundaries

- The same HTTP handlers protect the production and development APIs. They enforce exact origin, method, content type, time, size and process-wide rate limits. The server accepts 4 KiB import requests or 48,000-byte assistant requests, with ten seconds to receive each body. Provider requests have one active slot, 15 starts per minute and a 60-second deadline. The API does not trust forwarded addresses. Origin checks are a browser control. Other clients can set headers and consume capacity, hence the network restrictions.
- The only import subprocess is the fixed .NET worker with a minimal environment and JSON on stdin. No repository commands, build targets, package installers or analyzers from the archive run. Imports use HTTPS GET requests to fixed GitHub API and codeload hosts with no redirects or credentials. Each PR side must be public. Pins are full SHAs. Each analysis has a 120-second outer deadline, a 512 MiB managed heap limit and a 64 MiB response ceiling. The operating system working set can exceed the managed heap. Disconnection terminates the worker. There is no queue of pending repository jobs.
- ZIPs stay in memory. The reader checks path segments, duplicate sources, symlinks, entry counts and byte budgets. Project XML disables DTDs and external resolution. The scanner stops at 2,500 classes or 10,000 route candidates. See [other input and diff bounds](../README.md#scope-and-limitations). Only trusted sample generation uses temporary directories, removed on completion. A killed build can leave a temporary public fixture directory.
- Analysis contains complete C# source. Responses have `no-store` caching and remain in the active tab's graph and bounded cache. There is no shared server source cache. API request and response bodies must stay out of proxy logs. The production server serves only allowlisted distribution files. Load only trusted CodeCity builds. The worker process provides resource isolation and is not an OS security sandbox.
- For each upgrade, run the tests below, keep the last working pair of artifacts, switch both directories or the entire image together, and check health and the StoreApi order flow. Roll back both artifacts together on failure. No database migration is needed.

## Verification

In `web` after the respective builds, run `npm run test:production` and `npm run test:demo`. The production test starts the actual bundle on port 5181, verifies the browser and calls the published worker with a rejected URL. The regular live suite exercises the shared importer with public archives. [CI](../.github/workflows/validate.yml) runs deterministic tests, both builds and Docker health checks without model secrets, and retains a temporary static demo artifact. It does not publish a site or a release.

Security references used for the review include the [OWASP REST checklist](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [Docker build recommendations](https://docs.docker.com/build/building/best-practices/) and [GitHub Actions secure use guide](https://docs.github.com/en/actions/reference/security/secure-use).
