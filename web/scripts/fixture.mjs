// Build a real, deterministic three-commit test repository using only the bundled StoreApi.
// No repository URL, imported source, executable hooks or checkout enter this workflow.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const assets = process.argv[2] ?? 'public'
const output = resolve(assets, 'fixture')
const analyzer = process.argv[4] ?? resolve('../src/CodeCity.Analyzer/bin/Debug/net10.0/CodeCity.Analyzer.dll')
const files = JSON.parse(readFileSync(join(assets, 'analysis.json'), 'utf8')).sources
files['StoreApi.csproj'] = readFileSync(process.argv[3] ?? '../samples/StoreApi/StoreApi.csproj', 'utf8')
for (const path in files) files[path] = files[path].replaceAll('\r\n', '\n')
const temporary = realpathSync(tmpdir())
const root = mkdtempSync(join(temporary, 'codecity-fixture-'))
const git = (args, input) => execFileSync('git', ['-c', 'core.hooksPath=' + join(root, 'no-hooks'), ...args],
  { cwd: root, input, maxBuffer: 4 * 1024 * 1024, windowsHide: true })

let commands = ''
function commit(message, timestamp) {
  commands += 'commit refs/heads/main\ncommitter CodeCity Fixtures <fixture@example.invalid> ' +
    timestamp + ' +0000\ndata ' + Buffer.byteLength(message) + '\n' + message + '\ndeleteall\n'
  for (const name of Object.keys(files).sort()) {
    const body = files[name]
    commands += 'M 100644 inline ' + name + '\ndata ' + Buffer.byteLength(body) + '\n' + body + '\n'
  }
  commands += '\n'
}

function edit(file, oldText, replacement) {
  if (!files[file].includes(oldText)) throw Error('StoreApi fixture needs updating at ' + file)
  files[file] = files[file].replace(oldText, replacement)
}

try {
  git(['init', '--quiet', '--bare', '--object-format=sha1', '--template='])
  files['Services/LegacySearch.cs'] = `namespace StoreApi.Services;

public static class LegacySearch
{
    public static string Clean(string term) => term.Trim();
}
`
  edit('Services/ProductService.cs', 'name.Trim()', 'LegacySearch.Clean(name)')
  commit('Introduce product search and order lookups', 1738584000)

  edit('Data/OrderRepository.cs', 'orders WHERE id = @id', 'orders WHERE id = @id AND quantity > 0')
  commit('Exclude empty orders from single-order lookups', 1738670400)

  delete files['Services/LegacySearch.cs']
  files['Services/SearchTerm.cs'] = `namespace StoreApi.Services;

public static class SearchTerm
{
    public static string Normalize(string term) => term.Trim().ToLowerInvariant();
}
`
  edit('Services/ProductService.cs', 'LegacySearch.Clean(name)', 'SearchTerm.Normalize(name)')
  edit('Controllers/ProductsController.cs', '[HttpGet]', '[HttpGet("search")]')
  commit('Normalize search terms and move the product search route', 1738756800)
  git(['fast-import', '--quiet'], commands + 'done\n')
  const commits = git(['log', 'main', '--format=%H%x09%an%x09%aI%x09%s']).toString().trim().split('\n')
    .map(row => {
      const [sha, author, date, message] = row.split('\t')
      return { sha, author, date, message }
    })
  mkdirSync(output, { recursive: true })
  for (const { sha } of commits) {
    const input = git(['archive', '--format=zip', '--prefix=StoreApi/', sha])
    const bytes = execFileSync('dotnet', [analyzer, '--fixture'], { input, windowsHide: true })
    const snapshot = JSON.parse(bytes)
    if (snapshot.diagnostics.length) throw Error(snapshot.diagnostics.join('\n'))
    writeFileSync(join(output, sha + '.json'), bytes)
  }
  writeFileSync(join(output, 'history.json'), JSON.stringify({ commits, more: false }))
  console.log('Analyzed ' + commits.length + ' StoreApi fixture revisions.')
} finally {
  if (dirname(realpathSync(root)) === temporary) rmSync(root, { recursive: true, force: true })
}
