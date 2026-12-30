# Reviewing a pull request

CodeCity reads public GitHub metadata and compares two C# snapshots locally. It cannot comment, approve, merge or run the project. There is no OAuth flow or access token. The default assistant needs no credentials.

## Try a real review

Follow the [local setup](../README.md#run-locally). Open **Import repository**, paste `https://github.com/dotnet-architecture/eShopOnWeb/pull/827` and select **Review pull request**. The importer accepts canonical HTTPS PR links and the GitHub **Files changed** and **Commits** paths. Remove query parameters and fragments first.

1. Open **PR description** to read the author's text and see both full commit SHAs. The title area links to GitHub. The description is plain text and stays out of the model prompt.
2. In **Changes**, select **CatalogBrandListEndpoint**. The comparison shows the field removed and the repository passed directly to `HandleAsync`. Follow a line number on the right to verify the change in the contributor's fork. The left links to the base repository.
3. Use **Changed methods** for a particular declaration. **Changed C# files** includes top-level statements and edits outside class declarations. [eShopOnWeb #932](https://github.com/dotnet-architecture/eShopOnWeb/pull/932) illustrates this case with `src/Web/Program.cs`.
4. Open **Ask** and choose **What changed between these commits?** or **Which endpoints should I retest?**. Recommendations follow the same static paths as the dashboard. This example includes Minimal APIs, which the current route index does not cover. A missing path leaves runtime impact unknown.

![Public fork review with the selected class highlighted](public-pr.png)

![CatalogBrandListEndpoint before and after the method signature change](pr-diff.png)

### What is pinned

The worker reads the PR once, checks that both repositories are public and captures the base tip and head. It asks GitHub to compare those exact SHAs, then uses `merge_base_commit.sha` and the captured head for the two archives. In #932 the common ancestor starts with `50d3ca5`, the base branch tip with `14ce6c8` and the head with `6443eac`. Using the tip would introduce unrelated changes. The PR merge result is never used.

The existing worker, archive checks, Roslyn analyzer, snapshot cache and Time Machine comparison apply independently to each revision. The two downloads run sequentially. Cancellation stops the active worker. A missing or private fork, an unavailable archive, an oversized response, a missing common ancestor or a GitHub API limit can prevent review. No fallback compares a different commit. See [limits and coverage](../README.md#scope-and-limitations).

## Reproduce the StoreApi acceptance case

On the sample city choose **Time Machine**. Keep the oldest commit (`62b395e`) as **Before** and choose the middle commit (`c2937fc`) as **After**. Select **Compare revisions**.

- Expand **Changed methods** and click **OrderRepository.FindById**. Line 11 adds `AND quantity > 0`. No other method changes.
- Select **GET /api/orders/{id}**. The controller call to `OrderService.GetById` is verified. The hop to `OrderRepository.FindById` is inferred from interface registration. Click the hop to read the evidence.
- Ask **Which endpoints should I retest?**. The order lookup is the only candidate in these graphs. A useful manual check is to compare lookup results for orders with zero and positive quantities. CodeCity never sends the request or executes SQL.

![One-line change to the order lookup predicate](order-predicate.png)

![Retest suggestion citing the controller and tracing the inferred hop](retest.png)

## Share a map

Choose a view and filter, then select an endpoint or a building. Close the diff, click **Share Review** and copy the link. Open it in a fresh browser. The app restores the same pair, view, filter and available selections. A loopback link opens on the recipient's computer. Use the same local port there or copy everything starting with `#review=` onto the recipient's CodeCity URL.

![Copying a StoreApi review link](share-review.png)

- The URL fragment contains a format version, the StoreApi alias or public repository name, optional PR number, full commit pins, view, filter and optional opaque selection keys. The site address and public identifiers are visible to anyone with the link. Selection keys are compact lookups and provide no confidentiality.
- Code, local analysis paths, chat, keys, PR text and browser query parameters stay out of the fragment. Sharing creates no server-side record. A local CLI snapshot has no shareable history. The StoreApi fixture remains available separately.
- PR links recheck live metadata. When the head or common ancestor moves, import the PR again to create a current link. A stale link never silently follows a moving branch. A renamed or inaccessible repository, missing commit, missing fixture or missing or ambiguous selection can prevent restoration. Use **Open sample** to recover.
- A shared link remembers the selection. It does not reproduce camera coordinates, open dialogs, conversation state or a historical copy of the PR title and body.

## Build and verify the static demo

Use a Git checkout, .NET 10 SDK, Node.js 22.12+ or 24 and Git to build. Start in `web` with dependencies installed via `npm ci`.

```sh
npm run build:demo
npm run test:demo
```

Serve only the contents of `web/dist-demo/` over HTTP(S). Use an address ending in a slash at the root or a subpath. All distribution assets use relative paths. The browser needs WebGL 2. The static tests serve the built files at both `/` and `/maps/city/` without Vite. They check the sample against the committed source, verify the fixture pins, reopen a selection in a new browser context and exercise invalid and stale links.

The [build script](../web/scripts/build.mjs) verifies the approved Git tree ID for `samples/StoreApi`, reads the committed sample and logo from Git objects, generates three fixture commits in isolation and supplies Vite a temporary assets directory. A changed committed sample stops the build until the public contents and expected pins are reviewed. Neither build copies the development `web/public` directory. Never publish that directory or a development server.

| Capability | Static demo | Local dev or preview |
| --- | --- | --- |
| StoreApi exploration, fixture history, sharing and deterministic assistant | Yes | Yes |
| Public GitHub imports, live history and PR links | No | Yes, with public GitHub access |
| Cloud or Ollama assistant | No | Optional, configured on the server |

For live verification, run `npm run analyze` in `web`, set `CODECITY_LIVE=1` and run `npm run test:e2e -- pull.spec.ts`. Set `CODECITY_SCREENSHOT=1` when running the PR and static browser tests to refresh the images in this guide. The [full suite](../README.md#tests) includes deterministic importer tests with simulated missing commits, inaccessible forks and invalid URLs.
