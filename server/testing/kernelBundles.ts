// Die beiden festgehaltenen Stände des Rechenkerns laden (#1339, scripts/kernel-bundle.mjs). Eingecheckt sind sie
// gepackt (`*.mjs.gz`), damit 1,5 MB erzeugter Quelltext je Stand nicht in Suche, Unterschieden und Codeanalyse neben
// dem echten steht. Für einen Lauf wird ein Stand in einen Wegwerfordner entpackt und von dort importiert; der Ordner
// verschwindet mit dem Prozess.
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

export function bundleEntry(name: BundleName): BundleEntry {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/testing/kernelBundles.json'), 'utf8')) as Record<string, BundleEntry | undefined>
  const entry = manifest[name]
  if (!entry) throw new Error(`${name} fehlt in server/testing/kernelBundles.json`)
  return entry
}

const loaded = new Map<BundleName, Promise<LoadedBundle>>()
let dir: string | null = null

export function loadKernelBundle(name: BundleName): Promise<LoadedBundle> {
  const known = loaded.get(name)
  if (known) return known
  const loading = (async (): Promise<LoadedBundle> => {
    const entry = bundleEntry(name)
    const text = gunzipSync(fs.readFileSync(path.join(ROOT, entry.file))).toString('utf8')
    if (dir === null) {
      const made = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-kern-'))
      dir = made
      process.on('exit', () => fs.rmSync(made, { recursive: true, force: true }))
    }
    const file = path.join(dir, `${name}.mjs`)
    fs.writeFileSync(file, text)
    const modules = await import(pathToFileURL(file).href) as Record<string, unknown>
    return { entry, text, sha256: createHash('sha256').update(text).digest('hex'), modules }
  })()
  loaded.set(name, loading)
  return loading
}
