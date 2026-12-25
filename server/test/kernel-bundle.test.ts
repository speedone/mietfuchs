// Die beiden festgehaltenen Stände des Rechenkerns (#1339, scripts/kernel-bundle.mjs): `kernBasis` (unmittelbar vor dem
// Umbau) und `kern029` (v0.29.0, für den Vergleich beim Update). Beide sind erzeugt und gepackt eingecheckt; hier steht,
// dass sie sind, was das Skript geschrieben hat, und dass sie nur tragen, was sie sollen. Die Prüfsumme gilt dem Klartext
// (server/testing/kernelBundles.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { bundleDirPrefix, loadKernelBundle, readKernelBundle, removeStaleBundleDirs } from '../testing/kernelBundles.ts'
import { walkFiles } from '../testing/kernelFiles.ts'

const ROOT = path.join(import.meta.dirname, '..', '..')
const kernBasis = await loadKernelBundle('kernBasis')
const kern029 = await loadKernelBundle('kern029')
const BUNDLES = [['kernBasis', kernBasis], ['kern029', kern029]] as const
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

// Der Stand von 0.29.0 ist veröffentlicht und ändert sich nie. Wer hier eine neue Summe einträgt, vergleicht beim Update
// nicht mehr gegen das, was 0.29.0 gerechnet hat. Die Summe ändert sich nur, wenn das Bündel weitere Module desselben
// Tags aufnimmt (`KERNEL_MODULES`); die Bäume darunter bleiben dieselben.
const KERN029_COMMIT = '040557892cbaa7f2cab0368f8110ca57a7318839'
const KERN029_TREES = { 'server/src': '53d8599999b9171a6f63f7993bedf49949881dd8', shared: 'f40a62638b1506e002b202bb8d4ec87d57ada019' }
const KERN029_SHA256 = 'f1f930dc819d87f04965954daf955442a17b53b6308b0b1431f87da2abd279a9'

test('kern029 ist der Kern von v0.29.0, Byte für Byte wie erzeugt', () => {
  const e = kern029.entry
  assert.equal(e.file, 'server/testing/kern029.mjs.gz')
  assert.equal(e.commit, KERN029_COMMIT)
  assert.equal(e.rev, 'v0.29.0')
  assert.deepEqual(kern029.modules.KERNEL_STAND, { name: 'kern029', trees: KERN029_TREES })
  assert.deepEqual(e.trees, KERN029_TREES)
  assert.equal(kern029.sha256, KERN029_SHA256, 'kern029 wurde verändert. Es wird nie von Hand geändert und nicht neu erzeugt: `git checkout` der Datei.')
  assert.equal(e.sha256, KERN029_SHA256, 'kernelBundles.json nennt eine andere Prüfsumme für kern029')
})

test('kernBasis ist, was scripts/kernel-bundle.mjs geschrieben hat', () => {
  const e = kernBasis.entry
  assert.equal(e.file, 'server/testing/kernBasis.mjs.gz')
  assert.equal(kernBasis.sha256, e.sha256, 'kernBasis passt nicht zu kernelBundles.json. Nicht von Hand ändern; neu erzeugen mit `node scripts/kernel-bundle.mjs basis`.')
  // Die Datei nennt die Git-Bäume ihres Stands, nicht den Commit: Der ändert sich mit jedem Rebase, der Quelltext nicht.
  assert.deepEqual(kernBasis.modules.KERNEL_STAND, { name: 'kernBasis', trees: e.trees })
})

test('Beide Stände tragen die Module des Kerns und importieren nur Node', () => {
  for (const [name, bundle] of BUNDLES) {
    const e = bundle.entry
    assert.deepEqual(Object.keys(bundle.modules).filter((k) => k !== 'KERNEL_STAND').sort(), [...e.modules].sort(), `${name}: Module laut kernelBundles.json`)
    assert.deepEqual(e.external.filter((x) => !x.startsWith('node:')), [], `${name} importiert etwas außer Node`)
    const imports = [...bundle.text.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1] ?? '')
    assert.ok(imports.length > 0 && imports.every((i) => i.startsWith('node:')), `${name}: Importe ${imports.join(', ')}`)
  }
  // kernBasis trägt jedes Modul aus `KERNEL_MODULES` (scripts/kernel-bundle.mjs). kern029 fehlt die Nachberechnung: Die
  // gibt es erst seit #1021; der Vergleich nennt ihre Ausgaben gegen kern029 „nicht vergleichbar“.
  const modules = ['calc', 'caretaker', 'cheapRent', 'co2', 'co2Refund', 'co2Sheet', 'dhw', 'dryRun', 'frozenStand', 'fuel', 'halfSplit', 'heating', 'invoice', 'ledgerStatements', 'meterRest', 'outflow', 'ownedWindow', 'propertyMemo', 'readableDays', 'rentAllocation', 'settlementClaims', 'settlementExport', 'snapshot', 'supplement', 'unitConsumption']
  assert.deepEqual([...kernBasis.entry.modules].sort(), modules)
  assert.deepEqual([...kern029.entry.modules].sort(), modules.filter((m) => m !== 'supplement' && m !== 'readableDays'))
})

test('Die Datenbankschicht ist in beiden Ständen ein Platzhalter: nach dem Laden wirft jeder Zugriff mit dem Namen des Moduls', async () => {
  for (const [name, bundle] of BUNDLES) {
    // Aus einem ersetzten Modul liest der Kern nur, was er aufruft oder an die Datenbank reicht (Funktionen, Klassen,
    // Tabellen), nie einen Wert, mit dem er rechnet: Der stünde im Stand als Platzhalter und fiele erst beim Vergleich auf.
    // Ein neuer Name hier ist deshalb eine Entscheidung und kein Versehen.
    // kernBasis: `readTenancies` und `readUnits` kommen seit #1374 aus db/readable.ts.
    const reads = name === 'kern029'
      ? { 'server/src/db/read.ts': ['readStock', 'readTenancies', 'readUnits'] }
      : { 'server/src/db/read.ts': ['readStock'], 'server/src/db/readable.ts': ['readTenancies', 'readUnits'] }
    assert.deepEqual(bundle.entry.stubbed, {
      'drizzle-orm': ['and', 'eq', 'gte', 'isNotNull'],
      'fast-xml-parser': ['XMLParser', 'XMLValidator'],
      'server/src/db/issuedInvoices.ts': ['appendIssuedInvoice', 'readIssuedInvoices'],
      'server/src/db/letterOffsets.ts': ['bindOffsetPayment', 'dropOffsetPayments'],
      ...reads,
      'server/src/db/repository.ts': ['insertEntityIn'],
      'server/src/db/schema.ts': ['damages', 'documents', 'equipment', 'issuedInvoices', 'properties', 'tenancies', 'units', 'works'],
      'server/src/db/serials.ts': ['nextSerial', 'serialTaken'],
    }, `${name}: ersetzte Module und die Namen, die der Kern daraus liest`)
    // `archivedInvoices` liest aus der Datenbank (invoice.ts, über db/issuedInvoices.ts); im Stand trifft es den Platzhalter.
    const read = isRecord(bundle.modules.invoice) ? bundle.modules.invoice.archivedInvoices : undefined
    assert.equal(typeof read, 'function', `${name}: invoice.archivedInvoices`)
    await assert.rejects(async () => (read as (db: unknown, property: string, period: string) => unknown)({}, 'objekt-1', '2025-01'), /Vergleichsstand des Rechenkerns: „server\/src\/db\/issuedInvoices\.ts: readIssuedInvoices“ ist nicht enthalten/, name)
  }
})

test('Kein Stand des Kerns hat einen Aufrufer im Programm, und beide liegen gepackt unter server/testing', () => {
  // Wie kern029 für den Prüfbericht des Updates ins Programm kommt, entscheidet der Schritt, der den Bericht baut. Bis
  // dahin nennt nichts unter server/src, im Client, im Fenster oder in den Skripten einen Stand, außer den Skripten,
  // die sie erzeugen, auf einem Bestand laufen lassen oder den Kern von heute an ihnen prüfen (abgewandelte Aufrufe, Feldversuch,
  // Fangquote; beide laden den Stand über server/testing).
  const named = ['server/src', 'client/src', 'desktop/src', 'mcp', 'scripts'].flatMap((dir) => walkFiles(path.join(ROOT, dir), (f) => /\.(ts|tsx|mjs|js)$/.test(f)))
    .filter((f) => /kern029|kernBasis/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f).replaceAll('\\', '/'))
  assert.deepEqual(named.sort(), ['scripts/kern-abwandeln.mjs', 'scripts/kern-datumsfelder.mjs', 'scripts/kern-fangquote.mjs', 'scripts/kernel-bundle.mjs', 'scripts/kernel-compare-db.mjs'])
  // Entpackt liegt keiner im Repo: Das Docker-Image nimmt server/src ganz mit, und eine Suche fände jede Zeile doppelt.
  const unpacked = walkFiles(path.join(ROOT, 'server'), (f) => /kern(029|Basis)\.mjs$/.test(f)).map((f) => path.relative(ROOT, f).replaceAll('\\', '/'))
  assert.deepEqual(unpacked, [])
  assert.match(fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8'), /^server\/testing\/\*\.mjs\.gz binary$/m)
})

test('Ein Stand wird nur mit der Prüfsumme aus kernelBundles.json ausgeführt', () => {
  // Der Lader vergleicht vor dem Import; hier, dass er dieselbe Summe bildet wie das Skript, und für kern029 die feste.
  assert.equal(readKernelBundle('kern029').sha256, KERN029_SHA256)
  assert.equal(readKernelBundle('kernBasis').sha256, kernBasis.entry.sha256)
  assert.match(fs.readFileSync(path.join(ROOT, 'server/testing/kernelBundles.ts'), 'utf8'), /if \(sha256 !== entry\.sha256\) \{\s+throw new Error/)
})

test('Wegwerfordner toter Läufe räumt der nächste weg, die lebender und fremde Ordner bleiben', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-kern-test-'))
  try {
    for (const name of ['mietfuchs-kern-111-abc', 'mietfuchs-kern-222-def', 'mietfuchs-frozen-333', 'anderes']) fs.mkdirSync(path.join(tmp, name))
    fs.writeFileSync(path.join(tmp, 'mietfuchs-kern-111-abc', 'kern029.mjs'), 'x')
    assert.deepEqual(removeStaleBundleDirs(tmp, (pid) => pid === 222), ['mietfuchs-kern-111-abc'])
    assert.deepEqual(fs.readdirSync(tmp).sort(), ['anderes', 'mietfuchs-frozen-333', 'mietfuchs-kern-222-def'])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  // Der eigene Ordner dieses Laufs steht, trägt die eigene Prozessnummer und bleibt beim Aufräumen.
  const own = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith(bundleDirPrefix()))
  assert.equal(own.length, 1)
  assert.ok(!removeStaleBundleDirs().includes(own[0] ?? ''))
})
