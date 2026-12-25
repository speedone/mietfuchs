// Den Rechenkern eines Git-Stands als eine Datei festhalten (#1339, Umbau des Rechenkerns, Schritt 2).
//
// Zwei Vergleichsstände entstehen so, beide eingecheckt und beide unter server/testing (nie ausgeliefert, nicht im
// Docker-Image):
//   - server/testing/kernBasis.mjs.gz   der Kern unmittelbar vor dem Umbau.
//   - server/testing/kern029.mjs.gz     der Kern von v0.29.0, für den Vergleich beim Update. Er rechnet nie an Stelle
//                                       des Kerns von heute. Wie er später ins Programm kommt, entscheidet der Schritt
//                                       mit dem Prüfbericht des Updates.
// **Eingecheckt ist die Datei gepackt** (gzip): Entpackt wären es je 1,5 MB erzeugter Quelltext, der in jeder Suche,
// jedem Unterschied und jeder Codeanalyse neben dem echten stünde. server/testing/kernelBundles.ts entpackt sie für
// einen Test in einen Wegwerfordner; die Prüfsumme gilt dem Klartext.
// Der Vergleichslauf (server/testing/kernelCompare.ts) rechnet denselben Bestand mit dem Stand und mit dem Quelltext von
// heute und meldet jede Abweichung.
//
// Aufruf vom Repo-Root:
//   node scripts/kernel-bundle.mjs basis             kernBasis.mjs.gz aus HEAD neu erzeugen (bis der Umbau beginnt, nach
//                                                    jeder Korrektur am Kern in main)
//   node scripts/kernel-bundle.mjs basis --rev main  dasselbe aus einem anderen Stand
//   node scripts/kernel-bundle.mjs 029               kern029.mjs.gz aus dem Tag v0.29.0 (einmal; der Tag steht fest)
// server/testing/kernelBundles.json bekommt Stand, Prüfsumme und Größe des Klartexts. Die Datei selbst nennt die Git-Bäume von server/src und shared, nicht den Commit: Derselbe Quelltext
// ergibt dieselbe Datei, auch nach einem Rebase. server/test/kernel-bundle.test.ts vergleicht die Prüfsumme mit der eingecheckten Datei.
//
// **Gelesen wird aus Git, nicht aus der Arbeitskopie** (`git cat-file`): Ein Stand ist ein Commit, und was gerade
// ungespeichert im Ordner liegt, gehört nicht hinein. Ein Wegwerfordner ist dafür nicht nötig.
//
// **Gebündelt wird mit dem esbuild, das mit drizzle-kit in server/node_modules liegt**, keine eigene Abhängigkeit.
// Dieselbe Fassung von esbuild ergibt aus demselben Stand dieselbe Datei; die Fassung steht in kernelBundles.json.
// Nichts wird verkürzt oder umgeschrieben (`minify` aus): Die Rechnung im Bündel ist Zeile für Zeile die des Stands.
//
// **Was nicht hineinkommt.** Der Kern ist, was aus Bestand und Tag Zahlen macht. Die Module unter server/src/db/ (außer
// den reinen in `PURE_DB`) und jedes fremde Paket werden durch einen Platzhalter ersetzt: Beim Laden des Bündels nimmt
// er alles hin (die Tabellen des Schemas entstehen beim Laden), danach wirft jeder Zugriff mit einer Meldung, die das
// Modul nennt. So trägt das Bündel **keinen fremden Quelltext** (keine Lizenzhinweise nötig, der Lauf bricht sonst ab)
// und kann weder lesen noch schreiben, was nicht hineingereicht wird. Welche Module ersetzt wurden und welche Namen der
// Kern daraus liest, steht in kernelBundles.json; kommt etwas dazu, zeigt es der Unterschied dort. Dort steht deshalb
// auch, dass der Kern aus der Datenbankschicht nur Funktionen liest und keine Werte, mit denen er rechnete.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = path.join(ROOT, 'server', 'testing', 'kernelBundles.json')

// Die Module des Kerns, je unter ihrem Namen im Bündel. Ein Modul, das es im Stand nicht gibt, fehlt im Bündel; der
// Vergleich nennt die Ausgaben daraus dann „nicht vergleichbar“.
export const KERNEL_MODULES = /** @type {const} */ ({
  calc: 'server/src/calc.ts',
  snapshot: 'server/src/snapshot.ts',
  propertyMemo: 'server/src/propertyMemo.ts',
  ledgerStatements: 'server/src/ledgerStatements.ts',
  settlementClaims: 'server/src/settlementClaims.ts',
  unitConsumption: 'server/src/unitConsumption.ts',
  co2Sheet: 'server/src/co2Sheet.ts',
  invoice: 'server/src/invoice.ts',
  settlementExport: 'server/src/settlementExport.ts',
  frozenStand: 'server/src/frozenStand.ts',
  supplement: 'server/src/supplement.ts',
  // Die eine Stelle zwischen Datenbank und Berechnung, die krumm gespeicherte Tage lesbar macht (#1363; nicht in 0.29.0).
  readableDays: 'server/src/readableDays.ts',
  // Die zwölf Rechenmodule neben calc.ts, die die Abrechnung intern ruft und die Tests auch einzeln prüfen (dieselben
  // wie `KERNEL_FILES` in server/testing/kernelCoverage.ts): Ein mitgeschriebener Aufruf an eines davon
  // (server/test/fixtures/kern/aufrufe.jsonl.gz, Feld `mod`) läuft so auf jedem Stand.
  heating: 'server/src/heating.ts',
  dhw: 'server/src/dhw.ts',
  co2: 'server/src/co2.ts',
  co2Refund: 'server/src/co2Refund.ts',
  halfSplit: 'server/src/halfSplit.ts',
  fuel: 'server/src/fuel.ts',
  ownedWindow: 'server/src/ownedWindow.ts',
  cheapRent: 'server/src/cheapRent.ts',
  outflow: 'server/src/outflow.ts',
  rentAllocation: 'server/src/rentAllocation.ts',
  meterRest: 'server/src/meterRest.ts',
  caretaker: 'server/src/caretaker.ts',
  dryRun: 'server/src/db/dryRun.ts',
})

// Module unter server/src/db/, die nur rechnen und deshalb echt ins Bündel gehen.
const PURE_DB = ['server/src/db/standText.ts', 'server/src/db/stockCache.ts', 'server/src/db/dryRun.ts']

const TARGETS = {
  basis: { name: 'kernBasis', file: 'server/testing/kernBasis.mjs.gz', rev: 'HEAD', commit: null, purpose: 'Rechenkern unmittelbar vor dem Umbau, nur für Tests' },
  // Der Commit des Tags steht fest; zeigte der Tag je woandershin, bricht der Lauf ab.
  '029': { name: 'kern029', file: 'server/testing/kern029.mjs.gz', rev: 'v0.29.0', commit: '040557892cbaa7f2cab0368f8110ca57a7318839', purpose: 'Rechenkern von v0.29.0, nur zum Vergleich beim Update' },
}

const git = (/** @type {string[]} */ args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

// Der Platzhalter, der im Bündel für ein ersetztes Modul steht (siehe oben).
const STUB_CORE = `
let sealed = false
const gone = (name) => new Error('Vergleichsstand des Rechenkerns: „' + name + '“ ist nicht enthalten (scripts/kernel-bundle.mjs).')
export function hole(name) {
  const self = new Proxy(function () {}, {
    get(_target, key) {
      if (typeof key === 'symbol') return undefined
      if (sealed) throw gone(name + ', ' + key)
      return self
    },
    apply() { if (sealed) throw gone(name); return self },
    construct() { if (sealed) throw gone(name); return self },
  })
  return self
}
export function sealStubs() { sealed = true }
`

/**
 * @param {{ trees: Record<string, string>, has: (file: string) => boolean, read: (file: string) => string }} stand
 * @param {string} name
 */
async function bundle(stand, name) {
  // Ohne Typen: esbuild ist keine eigene Abhängigkeit, die Typprüfung der Skripte findet es nicht.
  /** @type {any} */
  let esbuild
  try {
    esbuild = createRequire(path.join(ROOT, 'server', 'package.json'))('esbuild')
  } catch {
    throw new Error('esbuild fehlt in server/node_modules (es kommt mit drizzle-kit). Erst `npm install` im Repo-Root.')
  }
  const modules = Object.entries(KERNEL_MODULES).filter(([, file]) => stand.has(file))
  const entry = [
    ...modules.map(([as, file]) => `export * as ${as} from './${file}'`),
    // Die Bäume und nicht der Commit: Sie bleiben gleich, wenn der Zweig umgesetzt oder zusammengefasst gemergt wird, und
    // die Datei damit auch.
    `export const KERNEL_STAND = ${JSON.stringify({ name, trees: stand.trees })}`,
    "import { sealStubs } from 'kernel-stub'",
    'sealStubs()',
  ].join('\n')
  // Erst ein Durchgang, der nur sammelt, welche Namen aus welchem ersetzten Modul gelesen werden; dann der eigentliche,
  // in dem jeder Platzhalter genau diese Namen ausführt. Ein Name, den der erste Durchgang übersehen hätte, ließe den
  // zweiten scheitern („No matching export“), statt im Bündel als `undefined` zu stehen.
  /** @type {Map<string, Set<string>>} */
  const names = new Map()
  const resolve = (/** @type {string} */ importer, /** @type {string} */ spec) => {
    if (spec === 'kernel-stub' || spec.startsWith('node:')) return { file: spec, kept: true }
    if (!spec.startsWith('.')) return { file: spec, kept: false }
    const file = path.posix.normalize(path.posix.join(path.posix.dirname(importer), spec))
    return { file, kept: stand.has(file) && (!file.startsWith('server/src/db/') || PURE_DB.includes(file)) }
  }
  const collect = (/** @type {string} */ importer, /** @type {string} */ source) => {
    const noted = (/** @type {string} */ spec) => {
      const r = resolve(importer, spec)
      if (r.kept) return null
      const set = names.get(r.file) ?? new Set()
      names.set(r.file, set)
      return set
    }
    for (const m of source.matchAll(/^(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/gms)) {
      if (m[2]) continue
      const set = noted(m[4] ?? '')
      if (set === null) continue
      const clause = (m[3] ?? '').trim()
      if (clause.includes('*')) throw new Error(`${importer}: „${m[1]} * from '${m[4]}'“ liest ein ersetztes Modul als Ganzes; das kann der Platzhalter nicht nachbilden.`)
      const braces = /\{([^}]*)\}/s.exec(clause)
      if (m[1] === 'import' && clause.replace(/\{[^}]*\}/s, '').replace(',', '').trim() !== '') set.add('default')
      for (const part of (braces?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
        if (part.startsWith('type ')) continue
        set.add((part.split(/\s+as\s+/)[0] ?? '').trim())
      }
    }
    // Ein Import nur der Wirkung wegen (`import './x.ts'`) braucht keinen Namen, aber das Modul.
    for (const m of source.matchAll(/^import\s*['"]([^'"]+)['"]/gm)) noted(m[1] ?? '')
  }
  const stubSource = (/** @type {string} */ file) => {
    const wanted = [...(names.get(file) ?? [])].sort()
    return [
      "import { hole } from 'kernel-stub'",
      ...wanted.map((n) => (n === 'default' ? `export default hole(${JSON.stringify(file)})` : `export const ${n} = hole(${JSON.stringify(`${file}: ${n}`)})`)),
    ].join('\n')
  }
  const fromGit = (/** @type {boolean} */ collecting) => ({
    name: 'aus-git',
    setup(/** @type {any} */ build) {
      build.onResolve({ filter: /.*/ }, (/** @type {any} */ a) => {
        if (a.kind === 'entry-point') return { path: 'entry.ts', namespace: 'kern' }
        if (a.path === 'kernel-stub') return { path: 'kernel-stub', namespace: 'kern' }
        if (a.path.startsWith('node:')) return { path: a.path, external: true }
        const r = resolve(a.importer, a.path)
        return { path: r.file, namespace: r.kept ? 'kern' : 'platzhalter' }
      })
      build.onLoad({ filter: /.*/, namespace: 'platzhalter' }, (/** @type {any} */ a) => (collecting
        ? { loader: 'js', contents: `module.exports = require('kernel-stub').hole(${JSON.stringify(a.path)})` }
        : { loader: 'js', contents: stubSource(a.path) }))
      build.onLoad({ filter: /.*/, namespace: 'kern' }, (/** @type {any} */ a) => {
        if (a.path === 'entry.ts') return { loader: 'ts', contents: entry }
        if (a.path === 'kernel-stub') return { loader: 'js', contents: STUB_CORE }
        const contents = stand.read(a.path)
        if (collecting) collect(a.path, contents)
        return { loader: a.path.endsWith('.json') ? 'json' : a.path.endsWith('.ts') ? 'ts' : 'js', contents }
      })
    },
  })
  const build = (/** @type {boolean} */ collecting) => esbuild.build({
    entryPoints: ['entry.ts'], bundle: true, format: 'esm', platform: 'node', target: 'node24', write: false, metafile: true,
    legalComments: 'none', charset: 'utf8', tsconfigRaw: '{}', logLevel: 'warning', plugins: [fromGit(collecting)],
  })
  await build(true)
  const result = await build(false)
  const out = result.outputFiles?.[0]
  if (!out) throw new Error('esbuild hat keine Datei geliefert.')
  const inputs = Object.keys(result.metafile.inputs)
  const foreign = inputs.filter((i) => i.includes('node_modules'))
  if (foreign.length > 0) throw new Error(`Fremder Quelltext im Bündel: ${foreign.join(', ')}. Das Bündel soll nur eigenen Code tragen (Lizenzhinweise).`)
  const external = [...new Set(Object.values(result.metafile.outputs).flatMap((o) => o.imports.map((i) => i.path)))].sort()
  const notNode = external.filter((e) => !e.startsWith('node:'))
  if (notNode.length > 0) throw new Error(`Das Bündel importiert ${notNode.join(', ')}; erlaubt sind nur Module von Node.`)
  const stubbed = Object.fromEntries([...names].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, set]) => [file, [...set].sort()]))
  return { code: out.text, esbuild: esbuild.version, modules: modules.map(([as]) => as), stubbed, external }
}

/** @param {string} rev */
function standOf(rev) {
  const commit = git(['rev-parse', '--verify', `${rev}^{commit}`]).trim()
  const files = new Set(git(['ls-tree', '-r', '--name-only', commit, 'server/src', 'shared']).split('\n').filter(Boolean))
  return {
    commit,
    // Die Bäume der beiden Ordner: bleiben gleich, wenn ein Zweig umgesetzt wird (der Commit ändert sich dann).
    trees: { 'server/src': git(['rev-parse', `${commit}:server/src`]).trim(), shared: git(['rev-parse', `${commit}:shared`]).trim() },
    has: (/** @type {string} */ file) => files.has(file),
    read: (/** @type {string} */ file) => git(['cat-file', 'blob', `${commit}:${file}`]),
  }
}

const header = (/** @type {{ name: string, purpose: string }} */ target, /** @type {Record<string, string>} */ trees) => `// @generated
// GENERATED CODE - DO NOT EDIT. Erzeugt von scripts/kernel-bundle.mjs, nicht von Hand ändern.
// ${target.name}: ${target.purpose}.
// Stand (Git-Bäume): server/src ${trees['server/src']}, shared ${trees.shared}.
// Prüfsumme und Herkunft: server/testing/kernelBundles.json, server/test/kernel-bundle.test.ts.
`

async function main() {
  const args = process.argv.slice(2)
  const which = args[0]
  if (which !== 'basis' && which !== '029') {
    console.error('Aufruf: node scripts/kernel-bundle.mjs basis [--rev <Stand>] | 029')
    process.exit(2)
  }
  const target = TARGETS[which]
  const revAt = args.indexOf('--rev')
  if (revAt >= 0 && which === '029') throw new Error('kern029 steht fest (v0.29.0); --rev gilt nur für basis.')
  const rev = revAt >= 0 ? args[revAt + 1] ?? '' : target.rev
  if (!rev) throw new Error('--rev braucht einen Stand (Zweig, Tag oder Commit).')
  const stand = standOf(rev)
  if (target.commit !== null && stand.commit !== target.commit) throw new Error(`${rev} zeigt auf ${stand.commit}, erwartet ist ${target.commit}.`)
  const built = await bundle(stand, target.name)
  const code = header(target, stand.trees) + built.code
  const file = path.join(ROOT, target.file)
  // Höchste Stufe, keine Zeit im Kopf (Node schreibt dort 0): Dieselbe Fassung von Node ergibt dieselbe gepackte Datei.
  fs.writeFileSync(file, gzipSync(code, { level: 9 }))
  /** @type {any} */
  const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {}
  manifest[target.name] = {
    file: target.file, rev, commit: stand.commit, trees: stand.trees, sha256: createHash('sha256').update(code).digest('hex'), bytes: Buffer.byteLength(code),
    esbuild: built.esbuild, modules: built.modules, stubbed: built.stubbed, external: built.external,
  }
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`${target.file}: ${rev} (${stand.commit.slice(0, 9)}), ${(Buffer.byteLength(code) / 1024).toFixed(0)} KB Klartext, ${(fs.statSync(file).size / 1024).toFixed(0)} KB gepackt, sha256 ${manifest[target.name].sha256}`)
  console.log(`  Module: ${built.modules.join(', ')}`)
  console.log(`  ersetzt: ${Object.entries(built.stubbed).map(([file, list]) => `${file} (${list.join(', ')})`).join('; ')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
