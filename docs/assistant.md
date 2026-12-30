# Ask CodeCity

[Start CodeCity locally](../README.md#run-locally) and use the numeric loopback address printed by Vite. **Ask** replaces the left navigation panel while you work. Close it to restore the explorer or dashboard. The default **Demo** provider works offline after setup and requires no model, account or API key.

## Try the walkthrough

1. Start on StoreApi. Open **Ask** and choose **Walk me through GET /api/orders/{id}**. CodeCity reads the actual sample snapshot from Roslyn.
2. Click **Show path**. Step forward from `OrdersController.GetById` to `OrderService.GetById`, `OrderRepository.FindById` and `StoreDatabase.Query`. The dashed hop uses the interface registration in [Program.cs](../samples/StoreApi/Program.cs#L15). It remains inferred. Select the connector in the request panel for call-site evidence.
3. Click the `FindById` citation. The inspector opens [OrderRepository.cs at line 10](../samples/StoreApi/Data/OrderRepository.cs#L10). Ask “What depends on OrderRepository?” or “Where is authentication configured?” The fixture has no recognized authentication markers.

![Static endpoint walkthrough and clickable method citations](assistant-walkthrough.png)

## Try the comparison

1. Open **Git Time Machine** and compare the oldest and newest commits from the three-commit StoreApi fixture. Open **Ask** in the review toolbar. This conversation is separate from the single-snapshot conversation.
2. Ask **What changed between these commits?** Look for the dependency swap in `ProductService`, the moved product search route and a new quantity condition. Open the `OrderRepository.cs` citation to compare the SQL on line 11.
3. Ask **Which endpoints could be affected?** Choose **Show path** under the order lookup. Check the controller, service and repository against the impact panel. A route appearing here warrants inspection. It does not establish a runtime failure.

![Observed changes and potential impact with the same city layout](assistant-comparison.png)

### Run the browser demo

With the [browser test prerequisites](../README.md#tests) installed, run these commands from `web` in PowerShell. Playwright opens a visible browser, walks through both scenarios with a delay between actions, checks each result and closes it. Set `CODECITY_SCREENSHOT` to `1` to refresh the two images.

```powershell
$env:CODECITY_DEMO='1'
npm run test:e2e -- assistant.spec.ts --headed --grep "demo walks"
Remove-Item Env:CODECITY_DEMO
```

## Configure a model

Set process environment variables in the shell that starts CodeCity, then run `npm start` after the [production build](deployment.md) or `npm run dev` in `web`. Restart the server after changes. Provider configuration and credentials stay on the server. Do not prefix these variables with `VITE_`, paste credentials into chat, or add secrets to source files. The browser shows the provider type. The standalone demo includes only the deterministic in-browser assistant.

Both adapters request streaming by default. Set `CODECITY_AI_STREAM` to `false` for a model that only accepts non-streaming requests. Answers appear as validated items become available.

### Local Ollama

Start Ollama with a model already available locally. Use the exact model name from `ollama list`. This example uses the model exercised during development.

```powershell
$env:CODECITY_AI_PROVIDER='ollama'
$env:CODECITY_AI_MODEL='qwen2.5:1.5b-instruct-q5_K_M'
npm run dev
```

The adapter requests [streaming chat](https://docs.ollama.com/api/chat) from `http://127.0.0.1:11434/api/chat` with [structured output](https://docs.ollama.com/capabilities/structured-outputs). It never downloads models or sends a cloud key. Use a locally installed model that supports the schema. To run the optional live provider test against the bundled sample, set `CODECITY_TEST_OLLAMA_MODEL` to the installed name and run `npm test`.

### Cloud

Use a trusted HTTPS endpoint that accepts a Chat Completions request with `model`, `messages`, `max_tokens` and `stream`. The adapter expects a bearer key and a streaming response with `data:` events carrying `choices[0].delta.content`, terminated by `[DONE]`. It refuses redirects and URL credentials. Replace the example URL and model, and inject `CODECITY_AI_KEY` into the **server process environment** using your secret manager.

```powershell
$env:CODECITY_AI_PROVIDER='cloud'
$env:CODECITY_AI_URL='https://provider.example/v1/chat/completions'
$env:CODECITY_AI_MODEL='your-model-name'
npm run dev
```

Cloud mode requires explicit consent each time you open the panel. It sends the question, up to three short recent turns, repository and revision labels, selected source excerpts, file references and metadata to that provider. Only use it for code you are authorized to share. Some common credential assignments are masked, but arbitrary source may contain sensitive material. Use the mock or a local model when source must stay on the machine. Set `CODECITY_AI_PROVIDER` to `mock` and restart to restore the offline demo.

## Evidence and safety boundaries

- [Retrieval](../web/src/assistant/retrieve.ts) runs against the selected graph, existing Git comparison and C# text in the browser. It ranks names and routes, follows real calls, searches for common authentication markers and reads limited changed lines. Model input is bounded at 14,000 serialized characters, including at most 16 facts, up to 700 characters of excerpt per fact and a 900-character question.
- The [provider interface](../web/server/providers.ts) streams selections. The model decides which candidate facts to present, their order and whether to include a quote or walkthrough. The demo follows retrieval order. CodeCity constructs the factual sentences locally, so open-ended prose and unsupported conclusions cannot become executable actions. The service anchors a requested tour and puts observations ahead of possible effects. It rejects malformed selections and never displays raw provider output.
- Source and prior turns are treated as untrusted data. The assistant has no tools for shell access, edits or GitHub actions. Citations and tours resolve against the exact side of the current comparison. CodeCity checks owner, method, file, source span, endpoint and every directed call before navigation. A top-level file without a class opens in a source viewer.
- One assistant request runs at a time per local server, with 15 starts per rolling minute, a 60-second timeout and at most seven answer items. Use **Stop response** to cancel. A failed provider does not trigger an automatic switch to a different service. **Retry** resubmits the question.
- Conversations are held in tab memory, scoped by snapshot and ordered comparison pair. The panel retains up to ten turns and uses up to three recent successful turns for retrieval. Closing the panel preserves the session. Clear it with the trash icon. Reloading the page or evicting a snapshot can discard its conversation.

## Limitations

Retrieval uses indexed symbols, route and keyword matching and bounded excerpts. Coverage depends on Roslyn resolution and the [existing analysis limits](../README.md#scope-and-limitations). A model can omit relevant evidence or choose a less useful match. Specify the exact verb, route, class or method to narrow a question. Large comparisons show selected changes. Use the dashboard and diff for the full indexed set. Authentication text matches do not establish effective runtime access controls. A walkthrough is one possible static path. Branch conditions, external code, callbacks and live execution are outside the analysis.
