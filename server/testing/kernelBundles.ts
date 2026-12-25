// Die beiden festgehaltenen Stände des Rechenkerns laden (#1339, scripts/kernel-bundle.mjs). Eingecheckt sind sie
// gepackt (`*.mjs.gz`), damit 1,5 MB erzeugter Quelltext je Stand nicht in Suche, Unterschieden und Codeanalyse neben
// dem echten steht. Für einen Lauf wird ein Stand in einen Wegwerfordner entpackt und von dort importiert.
//
// **Importiert wird nur, was die Prüfsumme hat**, die server/testing/kernelBundles.json nennt: Eine veränderte oder
// beschädigte Datei wird gar nicht erst ausgeführt, nicht erst im Test bemerkt.
//
// **Der Wegwerfordner trägt die Nummer des Prozesses.** Er verschwindet mit dem Prozess; bricht der hart ab (Abbruch
// des Testlaufs, `kill -9`), räumt ihn der nächste Lauf weg: Beim Laden werden Ordner dieses Namens entfernt, deren
// Prozess es nicht mehr gibt. Andere Ordner fasst das nicht an.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

export type BundleName = 'kernBasis' | 'kern029'
export type BundleEntry = {
  file: string; rev: string; commit: string; trees: { 'server/src': string; shared: string }; sha256: string; bytes: number
  esbuild: string; modules: string[]; stubbed: Record<string, string[]>; external: string[]
}
export type LoadedBundle = { entry: BundleEntry; text: string; sha256: string; modules: Record<string, unknown> }

const ROOT = path.join(import.meta.dirname, '..', '..')
const DIR_PREFIX = 'mietfuchs-kern-'

export function bundleEntry(name: BundleName): BundleEntry {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/testing/kernelBundles.json'), 'utf8')) as Record<string, BundleEntry | undefined>
  const entry = manifest[name]
  if (!entry) throw new Error(`${name} fehlt in server/testing/kernelBundles.json`)
  return entry
}

// Der Klartext eines Stands mit seiner Prüfsumme, ohne ihn auszuführen.
export function readKernelBundle(name: BundleName): { entry: BundleEntry; text: string; sha256: string } {
  const entry = bundleEntry(name)
  const text = gunzipSync(fs.readFileSync(path.join(ROOT, entry.file))).toString('utf8')
  return { entry, text, sha256: createHash('sha256').update(text).digest('hex') }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM: Den Prozess gibt es, er gehört nur jemand anderem.
    return e instanceof Error && 'code' in e && e.code === 'EPERM'
  }
}

// Ordner früherer Läufe, deren Prozess nicht mehr lebt. `tmp` und `isAlive` hineingereicht für den Test.
export function removeStaleBundleDirs(tmp: string = os.tmpdir(), isAlive: (pid: number) => boolean = alive): string[] {
  const removed: string[] = []
  for (const name of fs.readdirSync(tmp)) {
    const m = new RegExp(`^${DIR_PREFIX}(\\d+)-`).exec(name)
    if (!m || isAlive(Number(m[1]))) continue
    try {
      fs.rmSync(path.join(tmp, name), { recursive: true, force: true })
      removed.push(name)
    } catch {
      // Gehört der Ordner einem anderen Nutzer, bleibt er liegen.
    }
  }
  return removed
}
export const bundleDirPrefix = (pid: number = process.pid): string => `${DIR_PREFIX}${pid}-`

const loaded = new Map<BundleName, Promise<LoadedBundle>>()
let dir: string | null = null

export function loadKernelBundle(name: BundleName): Promise<LoadedBundle> {
  const known = loaded.get(name)
  if (known) return known
  const loading = (async (): Promise<LoadedBundle> => {
    const { entry, text, sha256 } = readKernelBundle(name)
    if (sha256 !== entry.sha256) {
      throw new Error(`${entry.file} hat die Prüfsumme ${sha256}, server/testing/kernelBundles.json nennt ${entry.sha256}. Der Stand wird nicht ausgeführt. Nicht von Hand ändern: \`git checkout\` der Datei, kernBasis neu erzeugen mit \`node scripts/kernel-bundle.mjs basis\`.`)
    }
    if (dir === null) {
      removeStaleBundleDirs()
      const made = fs.mkdtempSync(path.join(os.tmpdir(), bundleDirPrefix()))
      dir = made
      process.on('exit', () => fs.rmSync(made, { recursive: true, force: true }))
    }
    const file = path.join(dir, `${name}.mjs`)
    fs.writeFileSync(file, text)
    // Ein Stand rechnet, wie er beim Vermieter rechnete: ohne die Selbstprüfungen, die der Kern nur unter `node --test`
    // einschaltet (noticeParts.ts wirft dann bei einem falsch gegliederten Hinweis, statt ihn auszugeben; in 0.29.0 trifft
    // das einen Hinweis, den erst ein später mitgeschriebener Aufruf auslöst). Der Kern liest das Kennzeichen einmal beim
    // Laden; hier steht es nur für diesen Augenblick aus. Bis zum Ende des Imports läuft nichts anderes dazwischen, das
    // es läse: Der Kern von heute ist als statischer Import längst geladen.
    const testContext = process.env.NODE_TEST_CONTEXT
    delete process.env.NODE_TEST_CONTEXT
    let modules: Record<string, unknown>
    try {
      modules = await import(pathToFileURL(file).href) as Record<string, unknown>
    } finally {
      if (testContext !== undefined) process.env.NODE_TEST_CONTEXT = testContext
    }
    return { entry, text, sha256, modules }
  })()
  loaded.set(name, loading)
  return loading
}
