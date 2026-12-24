// Baut das Installationspaket für KI-Programme (#1245): dist-bin/mietfuchs-ki.mcpb, ein ZIP nach
// https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md mit
//   manifest.json               aus mcp/manifest.json, dazu Fassung und Werkzeuge aus dem Repo
//   server/index.mjs            der Adapter mit allen Abhängigkeiten als eine Datei
//   LICENSE, THIRD-PARTY-LICENSES.txt, icon.png
//
//   node scripts/package-mcp.mjs [--out <Datei>]
//
// Vorher: `npm install` und `npm --prefix mcp ci`. rolldown kommt über Vite aus client/node_modules und yazl aus dem Server:
// Das Werkzeug `mcpb` des Formats braucht es dafür nicht, es brächte Pakete mit offenen Schwachstellen mit. Zweimal gebaut
// ergibt mit derselben Node-Version dieselbe Datei.
import fs from 'node:fs'
import { createRequire, isBuiltin } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { licenseText } from './package-desktop.mjs'
import { ACTIONS } from '../server/src/api/handlers.ts'
import { openApi } from '../server/src/api/openapi.ts'
import { toolsOf } from '../mcp/src/tools.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUILT_IN = "{ version: '0.0.0', description: null }"
const SHIMS = '\0mcp-shims'
// Das SDK prüft damit Formulareingaben, die ein Server vom Nutzer verlangt. Der Adapter verlangt keine; ohne diesen Ersatz
// käme ajv ins Paket, das zur Laufzeit Code erzeugt.
const SHIMS_CODE = `import process from 'node:process'
export { process }
export class DefaultJsonSchemaValidator { getValidator() { throw new Error('nicht vorgesehen') } }
`

/** @param {string} version */
async function bundleAdapter(version) {
  const viteRequire = createRequire(createRequire(path.join(root, 'client', 'package.json')).resolve('vite/package.json'))
  const { rolldown } = /** @type {any} */ (await import(pathToFileURL(viteRequire.resolve('rolldown')).href))
  const description = openApi(ACTIONS.map((a) => a.spec), version)
  const done = new Set()
  /** @type {string[]} */
  const problems = []
  const bundle = await rolldown({
    input: path.join(root, 'mcp', 'src', 'main.ts'),
    platform: 'node',
    transform: { target: 'node20' },
    external: (/** @type {string} */ id) => isBuiltin(id),
    plugins: [{
      name: 'mietfuchs-mcp',
      /** @param {string} source */
      resolveId(source) {
        return source === '@modelcontextprotocol/server/_shims' ? SHIMS : null
      },
      /** @param {string} id */
      load(id) {
        if (id !== SHIMS) return null
        done.add('shims')
        return SHIMS_CODE
      },
      /** @param {string} code @param {string} id */
      transform(code, id) {
        if (path.resolve(id) !== path.join(root, 'mcp', 'src', 'builtIn.ts')) return null
        if (code.split(BUILT_IN).length !== 2) throw new Error(`mcp/src/builtIn.ts: „${BUILT_IN}“ nicht genau einmal gefunden`)
        done.add('builtIn')
        return { code: code.replace(BUILT_IN, () => JSON.stringify({ version, description })) }
      },
    }],
    onLog: (/** @type {string} */ level, /** @type {any} */ log, /** @type {(level: string, log: any) => void} */ fallback) => {
      if (level === 'warn' && (log.code === 'UNRESOLVED_IMPORT' || log.code === 'MISSING_EXPORT')) problems.push(log.message)
      else fallback(level, log)
    },
  })
  const { output } = await bundle.generate({ format: 'esm', codeSplitting: false })
  await bundle.close()
  if (problems.length) throw new Error(`Das Bündel des Adapters ist unvollständig:\n${problems.join('\n')}`)
  if (done.size !== 2) throw new Error('Der Adapter wurde ohne eingebaute Beschreibung oder mit ajv gebündelt')
  if (output.length !== 1) throw new Error(`Das Bündel des Adapters sollte eine Datei sein, es sind ${output.length}`)
  const [chunk] = output
  const outside = [...chunk.imports, ...chunk.dynamicImports].filter((/** @type {string} */ id) => !isBuiltin(id))
  if (outside.length) throw new Error(`Das Bündel des Adapters lädt von außen: ${outside.join(', ')}`)
  // Er redet mit Mietfuchs und sonst mit niemandem: kein Zugriff auf Dateien, keine Prozesse, kein erzeugter Code
  const forbidden = [...chunk.imports, ...chunk.dynamicImports].filter((/** @type {string} */ id) => !['net', 'http', 'https', 'tls', 'dns', 'process', 'buffer'].includes(id.replace(/^node:/, '')))
  if (forbidden.length) throw new Error(`Das Bündel des Adapters benutzt ${forbidden.join(', ')}`)
  return { code: /** @type {string} */ (chunk.code), modules: /** @type {string[]} */ (Object.keys(chunk.modules)), tools: toolsOf(description).map((t) => ({ name: t.name, description: t.title })) }
}

// Pakete, die das SDK in seine eigenen Dateien eingebaut hat, sieht rolldown nicht. Ihr Hinweis muss trotzdem mit; der Text
// liegt in mcp/licenses/, und ein neues Paket bricht den Bau ab.
/** @param {string[]} modules */
function embeddedLicenses(modules) {
  /** @type {Set<string>} */
  const names = new Set()
  for (const id of modules) {
    if (!fs.existsSync(id)) continue
    for (const [, name = ''] of fs.readFileSync(id, 'utf8').matchAll(/^\s*\/\/#region .*node_modules\/\.pnpm\/([^/\s]+)\//gm)) names.add(name)
  }
  return [...names].sort().map((name) => {
    const file = path.join(root, 'mcp', 'licenses', `${name}.txt`)
    if (!fs.existsSync(file)) throw new Error(`Das SDK enthält ${name}. Sein Lizenztext fehlt: ${path.relative(root, file)}`)
    return `\n${'-'.repeat(80)}\n\n${fs.readFileSync(file, 'utf8')}`
  }).join('')
}

/** @param {{ out: string }} options */
export async function packageMcp({ out }) {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const { code, modules, tools } = await bundleAdapter(version)
  const manifest = { ...JSON.parse(fs.readFileSync(path.join(root, 'mcp', 'manifest.json'), 'utf8')), version, tools }
  /** @type {[string, string | Buffer][]} */
  const files = [
    ['manifest.json', `${JSON.stringify(manifest, null, 2)}\n`],
    ['server/index.mjs', code],
    ['LICENSE', fs.readFileSync(path.join(root, 'LICENSE'))],
    ['THIRD-PARTY-LICENSES.txt', licenseText(modules, 'im Adapter (server/index.mjs)') + embeddedLicenses(modules)],
    ['icon.png', fs.readFileSync(path.join(root, 'desktop', 'build', 'icon.png'))],
  ]
  const { ZipFile } = createRequire(path.join(root, 'server', 'package.json'))('yazl')
  const zip = new ZipFile()
  for (const [name, content] of files) zip.addBuffer(Buffer.from(content), name, { mtime: new Date(2026, 0, 1), mode: 0o100644, forceDosTimestamp: true })
  zip.end()
  /** @type {Buffer[]} */
  const chunks = []
  for await (const chunk of zip.outputStream) chunks.push(chunk)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.concat(chunks))
  return { version, tools: tools.length, bytes: fs.statSync(out).size }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out')
  const out = path.resolve(at > 0 ? process.argv[at + 1] ?? '' : path.join(root, 'dist-bin', 'mietfuchs-ki.mcpb'))
  const { version, tools, bytes } = await packageMcp({ out })
  console.log(`${path.relative(process.cwd(), out)}: Fassung ${version}, ${tools} Werkzeuge, ${Math.round(bytes / 1024)} KB`)
}
