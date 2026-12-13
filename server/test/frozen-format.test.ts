// Die Formatkennung des eingefrorenen Stands (#759, server/src/frozenStand.ts): Kennung schreiben, ohne Kennung wie
// bisher lesen, ein neueres Format nie still lesen, und jedes neuere Format kommt mit einem Migrationsschritt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_FORMATS, FROZEN_VERSION_FIELD, frozenFormatOf, NewerFrozenFormat, openFrozen, stampFrozen, type FrozenExtract, type FrozenFormatEntry } from '../src/frozenStand.ts'
import { versionBringing } from '../src/db/releaseSteps.ts'
import { frozenSettlementOf, selfClosedEndsOf } from '../src/snapshot.ts'
import { loadMigrations } from '../src/db/client.ts'
import { frozenStandsOf, releaseFixtures } from '../testing/frozenFixtures.ts'

const minimal = (): FrozenExtract => ({
  selfUsedShareCents: 1200,
  totalCostsCents: 9000,
  statements: [{ tenancyId: 't1', tenantName: 'A', unitName: 'EG', periodStart: '2025-01-01', periodEnd: '2025-12-31', totalShareCents: 4000, prepaymentCents: 5000, prepaymentOverridden: false, balanceCents: -300, rows: [{ costItemId: 'c1', totalCents: 9000, shareCents: 4000 }] }],
  landlord: { totalCents: 5000, rows: [{ costItemId: 'c1', totalCents: 9000, landlordParts: [{ reason: 'selfUse', cents: 1200 }, { reason: 'vacancy', cents: 3800 }] }] },
})

test('stampFrozen setzt Format und Programmversion und lässt den Stand sonst, wie er ist', () => {
  const stand = minimal()
  const stamped = stampFrozen(stand, '1.2.3')
  assert.equal(stamped[FROZEN_FORMAT_FIELD], FROZEN_FORMAT)
  assert.equal(stamped[FROZEN_VERSION_FIELD], '1.2.3')
  const { [FROZEN_FORMAT_FIELD]: _f, [FROZEN_VERSION_FIELD]: _v, ...rest } = stamped
  assert.deepEqual(rest, stand)
  assert.equal(FROZEN_FORMAT_FIELD in stand, false, 'die Eingabe bleibt unberührt')
})

test('Ohne Kennung ist ein Stand Format 0 und liest sich wie mit Kennung', () => {
  assert.equal(frozenFormatOf(minimal()), 0)
  assert.equal(frozenFormatOf(stampFrozen(minimal(), '1.0.0')), FROZEN_FORMAT)
  assert.deepEqual(frozenSettlementOf(minimal()), frozenSettlementOf(stampFrozen(minimal(), '1.0.0')))
  assert.equal(frozenSettlementOf(minimal()).selfUsedShareCents, 1200)
  // Kein Objekt bleibt „nichts“ wie bisher.
  assert.equal(openFrozen(null), null)
  assert.equal(openFrozen('kaputt'), null)
  assert.equal(frozenSettlementOf(null).selfUsedShareCents, 0)
})

test('Ein Stand eines neueren oder unlesbaren Formats wirft, statt still 0 zu ergeben', () => {
  for (const format of [FROZEN_FORMAT + 1, 0, -1, 1.5, '1', null]) {
    const stand = { ...minimal(), [FROZEN_FORMAT_FIELD]: format, [FROZEN_VERSION_FIELD]: '9.0.0' }
    assert.throws(() => openFrozen(stand), (err: unknown) => err instanceof NewerFrozenFormat && err.status === 503 && /neueren Version von Mietfuchs \(9\.0\.0\)/.test(err.message), `Format ${String(format)}`)
    assert.throws(() => frozenSettlementOf(stand), NewerFrozenFormat)
    assert.throws(() => selfClosedEndsOf(stand), NewerFrozenFormat)
  }
})

// Bis 0.19.0 schrieb keine Version die Kennung; 0.21.0 schreibt Format 1 mit ihrer Version (Integrationsdurchsicht Daten
// S1-10, 3: die Fixtures aus 0.21.0 kamen dazu). Ab 0.22.0 schreibt jede Version Format 2 (Umsatzsteuer, `FROZEN_FORMATS`);
// die Fixtures aus 0.22.0 kamen mit der Integrationsdurchsicht Daten zu 0.23 dazu.
const STAMPED_SINCE = [0, 21, 0]
const FORMAT_2_SINCE = [0, 22, 0]
const versionParts = (fixture: string): number[] => (fixture.split('+')[0] ?? fixture).split('.').map(Number)
const atLeast = (fixture: string, since: readonly number[]): boolean => {
  const v = versionParts(fixture)
  for (let i = 0; i < 3; i++) if ((v[i] ?? 0) !== (since[i] ?? 0)) return (v[i] ?? 0) > (since[i] ?? 0)
  return true
}
const stampedVersion = (fixture: string): boolean => atLeast(fixture, STAMPED_SINCE)
test('Die Stände der Fixtures: bis 0.19.0 ohne Kennung (Format 0), 0.21.0 Format 1, ab 0.22.0 Format 2, jeweils mit der Version', () => {
  const stands = releaseFixtures().flatMap(frozenStandsOf)
  assert.ok(stands.some((s) => !stampedVersion(s.fixture)), 'ein Stand ohne Kennung')
  assert.ok(stands.some((s) => stampedVersion(s.fixture)), 'ein Stand mit Kennung')
  for (const s of stands) {
    const where = `${s.fixture}/${s.table}/${s.period}`
    if (!stampedVersion(s.fixture)) {
      assert.equal(frozenFormatOf(s.settlement), 0, where)
      continue
    }
    const stand = s.settlement as Record<string, unknown>
    assert.equal(stand[FROZEN_VERSION_FIELD], s.fixture.split('+')[0], where)
    if (atLeast(s.fixture, FORMAT_2_SINCE)) {
      assert.equal(frozenFormatOf(s.settlement), 2, where)
      continue
    }
    assert.equal(frozenFormatOf(s.settlement), 1, where)
    const plain = Object.fromEntries(Object.entries(stand).filter(([k]) => k !== FROZEN_FORMAT_FIELD && k !== FROZEN_VERSION_FIELD))
    assert.equal(frozenFormatOf(plain), 0, where)
    assert.deepEqual(frozenSettlementOf(s.settlement), frozenSettlementOf(plain), `${where}: Format 1 liest sich wie Format 0`)
  }
})

// Was an einem Eintrag nicht stimmt: Ein Format ab 2 braucht einen Schritt, den diese Version mitbringt und den keine
// Version vor `since` enthielt (`versionBringing` aus RELEASE_STEPS: null heißt noch nicht veröffentlicht).
function formatStepProblem(f: FrozenFormatEntry, tags: readonly string[]): string | null {
  if (f.format === 1) return f.firstStep === null ? null : 'Format 1 hat die Gestalt von Format 0 und braucht keinen Schritt'
  if (f.firstStep === null) return `Format ${f.format} braucht einen Migrationsschritt (firstStep)`
  const index = tags.indexOf(f.firstStep)
  if (index < 0) return `Format ${f.format}: den Schritt ${f.firstStep} bringt diese Version nicht mit`
  if (f.since === null) return `Format ${f.format}: since nennt nicht die Version, die es einführt`
  const brought = versionBringing(index)
  if (brought !== null && brought !== f.since) return `Format ${f.format}: der Schritt ${f.firstStep} steht schon in ${brought}; eine ältere Version kennte ihn und läse das neue Format`
  return null
}

test('Jedes Format ab 2 kommt mit einem Migrationsschritt, den keine ältere Version kennt (#759, K1)', async () => {
  // Ohne diese Bindung erkennte eine ältere Version einen Stand eines neueren Formats nicht an der Datei (keine
  // unbekannte Marke in __drizzle_migrations, db/open.ts) und läse ihn still mit den Feldern von damals.
  assert.deepEqual(FROZEN_FORMATS.map((f) => f.format), Array.from({ length: FROZEN_FORMAT }, (_, i) => i + 1), 'die Formate stehen lückenlos ab 1 bis FROZEN_FORMAT')
  const tags = (await loadMigrations()).map((m) => m.tag)
  for (const f of FROZEN_FORMATS) assert.equal(formatStepProblem(f, tags), null)
  // Gegenbeispiele: ein Schritt aus einer veröffentlichten Version, keiner, einer, den es nicht gibt.
  const published = tags[0] ?? assert.fail('keine Migrationen')
  assert.match(formatStepProblem({ format: 2, firstStep: published, since: '9.0.0', what: '' }, tags) ?? '', /steht schon in 0\.\d+\.0/)
  assert.match(formatStepProblem({ format: 2, firstStep: null, since: '9.0.0', what: '' }, tags) ?? '', /braucht einen Migrationsschritt/)
  assert.match(formatStepProblem({ format: 2, firstStep: 'gibt_es_nicht', since: '9.0.0', what: '' }, tags) ?? '', /bringt diese Version nicht mit/)
})

// Umsatzsteuer S1-6c (#316, Spezifikation 5.7): Format 2 trägt `charge` und `invoice` als Speicherformat, gebunden an den
// ersten Migrationsschritt des Sammelzweigs. Stände der Formate 0 und 1 lesen sich unverändert.
test('Format 2 hat einen Migrationsschritt: Umsatzsteuer ab 0.22.0, erster Schritt 0127_einheit_art', () => {
  assert.equal(FROZEN_FORMAT, 2)
  const two = FROZEN_FORMATS.find((f) => f.format === 2) ?? assert.fail('Format 2 fehlt')
  assert.equal(two.firstStep, '0127_einheit_art')
  assert.equal(two.since, '0.22.0')
  assert.match(two.what, /Umsatzsteuer/)
  for (const format of [0, 1, 2]) {
    const stand = format === 0 ? minimal() : { ...minimal(), [FROZEN_FORMAT_FIELD]: format, [FROZEN_VERSION_FIELD]: '0.22.0' }
    assert.equal(frozenSettlementOf(stand).selfUsedShareCents, 1200, `Format ${format}`)
  }
  assert.equal(frozenFormatOf(stampFrozen(minimal(), '0.22.0')), 2)
})
