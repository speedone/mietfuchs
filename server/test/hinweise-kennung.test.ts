// Kein Hinweis nennt eine Kennung aus dem Bestand (#1286). Ein Mietverhältnis ohne Abrechnung (etwa in einer
// selbstgenutzten Wohnung, deren Nutzung noch nicht umgestellt ist) stand im Hinweis zu § 6a mit seiner Kennung.
//
// Der Wächter rechnet die Bestände veröffentlichter Versionen und Beispiel A, je Wohnung mit einem neu eingezogenen
// Mieter in jeder Art der Umlage, und sucht in jedem Hinweis nach jeder Kennung des Bestands.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { databaseFile, openDatabase } from '../src/db/open.ts'
import { readStock } from '../src/db/read.ts'
import { heatingSnapshotFor, snapshotFor, type Snapshot } from '../src/snapshot.ts'
import { periodContaining, rulesOf } from '../../shared/period.ts'
import { plantRules } from '../../shared/heatingPeriod.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { RELEASES_DIR, releaseFixtures } from '../testing/frozenFixtures.ts'
import { selfRow, selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'

const NEW_ID = 'e02fe454634f9ca8'
const newcomer = (unitId: string, start: string, over: Partial<Tenancy> = {}): Tenancy => ({ ...selfTenancy(NEW_ID, unitId, start, null), tenantName: 'Erika Muster', ...over })
const MODELS: Partial<Tenancy>[] = [
  {}, { heatingModel: 'flatRate' }, { heatingModel: 'inclusive' }, { heatingModel: 'selfSupply' }, { costModel: 'flatRate', heatingModel: 'flatRate' },
]

// Alle Kennungen eines Bestands: die Werte der Felder `id` und `…Id`, soweit sie sich nicht mit gewöhnlichem Text decken.
function idsOf(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) idsOf(v, found)
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && /^(id|.*Id)$/.test(k) && (/^[0-9a-f]{16}$/.test(v) || v.startsWith('objekt-'))) found.add(v)
      else idsOf(v, found)
    }
  }
  return found
}
function assertNoIds(s: ComputedSettlement, ids: ReadonlySet<string>, where: string): void {
  for (const n of s.notices) for (const id of ids) assert.ok(!n.text.includes(id), `${where}, ${n.code}: Kennung ${id} im Text: ${n.text}`)
}
const infoNotice = (s: ComputedSettlement) => s.notices.find((n) => n.code === 'heating.info-incomplete' || n.code === 'heating.info-open')
const OLD = [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null)]
const ownUse = [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, { name: 'EG links', participates: false, selfUsed: true })]
const COMPLETE = {
  infoTaxesText: 'Energiesteuer 312,00 €', climateFactor: 1.08, climateFactorPrev: 1.15, climateFactorSource: 'Deutscher Wetterdienst',
  infoReferenceKwhPerM2: 150, infoReferenceSource: 'Vergleichswerte 2025', consumerContract: 'none',
}

test('Mietverhältnis ohne Abrechnung: Hinweise nennen Name und Wohnung, nicht die Kennung', () => {
  const s = computeSettlement(selfSnapshot({ units: ownUse, tenancies: [...OLD, newcomer('c', '2025-10-01')] }))
  assert.ok(!s.statements.some((st) => st.tenancyId === NEW_ID), 'keine Abrechnung')
  // Die Wohnung ist das ganze Jahr selbstgenutzt: Der Einzug wechselt keinen Nutzer der Heizung (#1425), also auch kein Hinweis zur Teilung.
  assert.ok(!s.notices.some((n) => n.code === 'heating.change-split-degree-days'))
  const own = s.notices.find((n) => n.code === 'usage.tenancy-self-use') ?? assert.fail('kein Hinweis zum Mietverhältnis')
  assert.match(own.text, /^Erika Muster \(EG links\): /)
  assertNoIds(s, new Set([NEW_ID]), 'Beispiel A')
})

test('§ 6a: Wem keine Heizkosten abgerechnet werden, für den nennt der Hinweis keine Kürzung und keinen fehlenden Vergleich', () => {
  const cases: [string, Snapshot][] = [
    ['Eigennutzung', selfSnapshot({ row: COMPLETE, units: ownUse, tenancies: [...OLD, newcomer('c', '2025-10-01')] })],
    ['Pauschale', selfSnapshot({ row: COMPLETE, tenancies: [...OLD, newcomer('c', '2025-10-01', { heatingModel: 'flatRate' })] })],
  ]
  for (const [name, snapshot] of cases) {
    // Mit Vorjahr für A und B, damit nur der neue Mieter offen wäre
    const readings = snapshot.meters.filter((m) => m.unitId !== null).map((m) => ({ id: `${m.id}@v`, meterId: m.id, date: '2023-12-31', value: 0 }))
    const s = computeSettlement({ ...snapshot, readings: [...snapshot.readings, ...readings] })
    const text = infoNotice(s)?.text ?? ''
    assert.doesNotMatch(text, /Erika Muster|noch nicht in der Wohnung/, name)
    assert.doesNotMatch(text, /und zwar für \./, name)
    // Dieselbe Angabe liest die Seite Heizkosten (`heatingPageView`): Was hier fehlt oder offen ist, muss der Hinweis nennen.
    const info = s.heating?.find((h) => h.info)?.info ?? assert.fail(`${name}: kein Ausweis nach § 6a`)
    assert.deepEqual([info.missing, info.uncertain, info.users.map((u) => u.tenancyId)], [[], [], ['A', 'B']], name)
    assert.equal(infoNotice(s), undefined, name)
  }
})

test('§ 6a: Der abgerechnete neue Mieter steht weiter im Hinweis', () => {
  const s = computeSettlement(selfSnapshot({ row: COMPLETE, tenancies: [...OLD, newcomer('c', '2025-10-01')] }))
  assert.match(infoNotice(s)?.text ?? '', /Erika Muster \(C\) wohnte im vorhergehenden Abrechnungszeitraum noch nicht/)
})

test('Wächter: kein Hinweis enthält eine Kennung, über Beispiel A in jeder Art der Umlage und Nutzung', () => {
  const uses = [{}, { participates: false, selfUsed: true }, { participates: false, selfUsed: false }]
  for (const model of MODELS) for (const use of uses) for (const row of [{}, COMPLETE]) {
    const units = [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, use)]
    const snapshot = selfSnapshot({ row: selfRow(row), units, tenancies: [...OLD, newcomer('c', '2025-10-01', model)] })
    assertNoIds(computeSettlement(snapshot), new Set([NEW_ID]), JSON.stringify([model, use]))
  }
})

test('Wächter: kein Hinweis enthält eine Kennung, über die Bestände der letzten Versionen mit neuem Mieter je Wohnung', async () => {
  // Je Bestand (mit und ohne Heizung) die neueste Fixture; die älteren tragen denselben Bestand.
  const all = releaseFixtures()
  const fixtures = [all.filter((f) => !f.includes('+')).at(-1), all.filter((f) => f.endsWith('+heizung')).at(-1)].filter((f) => f !== undefined)
  assert.equal(fixtures.length, 2)
  for (const fixture of fixtures) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-kennung-'))
    try {
      const entry = new AdmZip(path.join(RELEASES_DIR, fixture, 'backup.zip')).getEntry('mietfuchs.sqlite') ?? assert.fail(`${fixture}: keine Datenbank`)
      fs.writeFileSync(databaseFile(dir), entry.getData())
      const opened = await openDatabase({ dataDir: dir })
      try {
        const stock = await readStock(opened.db)
        const ids = new Set([...idsOf(stock), NEW_ID])
        assert.ok(ids.size > 20, `${fixture}: Kennungen gefunden`)
        let computed = 0
        for (const property of stock.properties) for (const year of [2024, 2025, 2026]) {
          const period = periodContaining(rulesOf(property), `${year}-06-30`)
          const allUnits: Unit[] = stock.units
          const units = allUnits.filter((u) => u.propertyId === property.id)
          const stocks = [stock, ...units.flatMap((u) => MODELS.map((model) => ({
            ...stock,
            // Der Neue zieht zur Mitte des Zeitraums ein, wer dort wohnt, am Tag davor aus
            tenancies: [...stock.tenancies.map((t) => (t.unitId === u.id && t.start < `${year}-06-30` && (t.end === null || t.end > `${year}-06-30`) ? { ...t, end: `${year}-06-30` } : t)), newcomer(u.id, `${year}-07-01`, model)],
          })))]
          for (const source of stocks) {
            const where = `${fixture}, ${property.name}, ${year}`
            assertNoIds(computeSettlement(snapshotFor(source, property.id, period)), ids, where)
            computed++
            for (const plant of source.heatingPlants.filter((p) => p.propertyId === property.id)) {
              const h = heatingSnapshotFor(source, property.id, plant.id, periodContaining(plantRules(plant, rulesOf(property)), `${year}-06-30`))
              if (h) assertNoIds(computeSettlement(h), ids, `${where}, Heizkostenabrechnung`)
            }
          }
        }
        assert.ok(computed > 30, `${fixture}: ${computed} Abrechnungen`)
      } finally {
        opened.close()
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

// Quelltext: Ein fehlender Name wird durch Worte ersetzt (`DELETED_UNIT`, `NAMELESS` …), nie durch die Kennung. Der Wächter
// oben sieht nur Lagen, die seine Bestände erreichen.
test('Wächter: in Berechnung und Heizung ersetzt keine Kennung einen fehlenden Namen', () => {
  const root = path.join(import.meta.dirname, '..', '..')
  const filesIn = (dir: string, wanted: RegExp) => fs.readdirSync(path.join(root, dir)).filter((f) => wanted.test(f)).map((f) => path.join(dir, f))
  const files = [
    ...filesIn('server/src', /^(calc|unitConsumption|meterRest|monthlyInfo|operatingPower|hca|heat.*|co2.*|fuel.*)\.ts$/),
    ...filesIn('server/src/db', /^(heat.*|co2.*|fuel.*|monthlyInfo)\.ts$/),
    ...filesIn('shared', /^(heat.*|co2.*|fuel.*|meter.*|monthlyInfo)\.ts$/),
  ]
  assert.ok(files.length > 20, `${files.length} Dateien`)
  const fallback = /(?:\b(?:name|label|description|tenantName|unitName)|[nN]ames?\.get\([^)]*\)) *(?:\?\?|\|\|) *(?:\w+\.)*(?:id|\w+Id|key)\b/
  for (const bad of ["byId.get(id)?.name ?? id", '`${m.name || m.id}`', 't?.tenantName ?? r.key', 'names.get(e.unitId) ?? e.unitId']) assert.match(bad, fallback)
  const found = files.flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').flatMap((line, i) => (fallback.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 160)}`] : [])))
  assert.deepEqual(found, [])
})
