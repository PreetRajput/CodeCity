// The Vite public directory is also a local analysis scratch directory.
// Build both distributions from a fresh, allowlisted sample instead.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'vite'

const demo = process.argv.includes('--demo')
const tree = '5cbae54557d574890b439ca1f2db38f9d4bc6aa8'
const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', '..', ...args], { windowsHide: true })
if (git('rev-parse', 'HEAD:samples/StoreApi').toString().trim() !== tree)
  throw Error('The committed StoreApi tree changed. Review the public fixture before updating its approved tree ID.')
const temporary = realpathSync(tmpdir())
const root = mkdtempSync(join(temporary, 'codecity-public-'))
const assets = join(root, 'assets')
const project = join(root, 'StoreApi.csproj')
try {
  mkdirSync(assets)
  const notices = [readFileSync('../LICENSE', 'utf8')]
  const packages = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages
  for (const [path, info] of Object.entries(packages)) {
    if (!path || info.dev || path.includes('/@types/')) continue
    const file = path === 'node_modules/@react-three/fiber' ? 'scripts/react-three-fiber.LICENSE' : path + '/LICENSE'
    notices.push(path.slice('node_modules/'.length) + ' ' + info.version + '\n' + readFileSync(file, 'utf8'))
  }
  writeFileSync(join(assets, 'licenses.txt'), notices.join('\n\n'))
  // Read Git objects directly. No checkout, filters, working-tree sources or
  // generated files from web/public are inputs to the published build.
  writeFileSync(project, git('cat-file', 'blob', tree + ':StoreApi.csproj'))
  writeFileSync(join(assets, 'mark.svg'), git('cat-file', 'blob', 'HEAD:web/public/mark.svg'))
  // Never overwrite the Debug worker a developer might be using for an import.
  // Keep the worker outside the public assets and use this same build for every fixture.
  const runtime = join(root, 'worker')
  const analyzer = join(runtime, 'CodeCity.Analyzer.dll')
  execFileSync('dotnet', ['publish', '../src/CodeCity.Analyzer', '-c', 'Release',
    '--disable-build-servers', '-p:UseAppHost=false', '-o', runtime],
    { stdio: 'inherit', windowsHide: true })
  const input = git('archive', '--format=zip', '--prefix=StoreApi/', tree)
  const bytes = execFileSync('dotnet', [analyzer, '--fixture'], { input, windowsHide: true })
  if (JSON.parse(bytes).diagnostics.length) throw Error('Cannot publish a fixture with unresolved analysis errors.')
  writeFileSync(join(assets, 'analysis.json'), bytes)
  execFileSync(process.execPath, ['scripts/fixture.mjs', assets, project, analyzer], { stdio: 'inherit', windowsHide: true })
  await build({ mode: demo ? 'demo' : 'production', base: './', publicDir: assets,
    build: { outDir: demo ? 'dist-demo' : 'dist', emptyOutDir: true } })
  if (!demo) {
    await build({ configFile: false, publicDir: false, build: {
      ssr: 'server/production.ts', target: 'node22', outDir: 'server-dist', emptyOutDir: true,
      rollupOptions: { output: { entryFileNames: 'server.mjs' } },
    } })
    cpSync(runtime, resolve('server-dist/analyzer'), { recursive: true })
  }
} finally {
  if (dirname(realpathSync(root)) === temporary) rmSync(root, { recursive: true, force: true })
}
