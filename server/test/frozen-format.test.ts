// Die Formatkennung des eingefrorenen Stands (#759, server/src/frozenStand.ts): Kennung schreiben, ohne Kennung wie
// bisher lesen, ein neueres Format nie still lesen, und jedes neuere Format kommt mit einem Migrationsschritt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_FORMATS, FROZEN_VERSION_FIELD, frozenFormatOf, NewerFrozenFormat, openFrozen, stampFrozen, type FrozenExtract } from '../src/frozenStand.ts'
import { frozenSettlementOf, selfClosedEndsOf } from '../src/snapshot.ts'
import { loadMigrations } from '../src/db/client.ts'
import { frozenStandsOf, releaseFixtures } from '../testing/frozenFixtures.ts'

const minimal = (): FrozenExtract => ({
  selfUsedShareCents: 1200,
  statements: [{ tenancyId: 't1', tenantName: 'A', unitName: 'EG', prepaymentCents: 5000, prepaymentOverridden: false, balanceCents: -300, rows: [{ costItemId: 'c1', totalCents: 9000, shareCents: 4000 }] }],
  landlord: { rows: [{ costItemId: 'c1', totalCents: 9000, landlordParts: [{ reason: 'selfUse', cents: 1200 }, { reason: 'vacancy', cents: 3800 }] }] },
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
  assert.equal(frozenFormatOf(stampFrozen(minimal(), '1.0.0')), 1)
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

test('Die Stände der Fixtures stammen von vor der Kennung und lesen sich als Format 0', () => {
  const stands = releaseFixtures().flatMap(frozenStandsOf)
  assert.ok(stands.length > 0)
  for (const s of stands) assert.equal(frozenFormatOf(s.settlement), 0, `${s.fixture}/${s.table}/${s.period}`)
})

test('Jedes Format ab 2 kommt mit einem Migrationsschritt, damit ältere Versionen die Datei als neuer erkennen', async () => {
  // Ohne diese Bindung erkennte eine ältere Version einen Stand eines neueren Formats nicht an der Datei (keine
  // unbekannte Marke in __drizzle_migrations, db/open.ts) und läse ihn still mit den Feldern von damals.
  assert.deepEqual(FROZEN_FORMATS.map((f) => f.format), Array.from({ length: FROZEN_FORMAT }, (_, i) => i + 1), 'die Formate stehen lückenlos ab 1 bis FROZEN_FORMAT')
  const tags = new Set((await loadMigrations()).map((m) => m.tag))
  for (const f of FROZEN_FORMATS) {
    if (f.format === 1) {
      assert.equal(f.firstStep, null, 'Format 1 hat die Gestalt von Format 0; ältere Versionen lesen es richtig')
      continue
    }
    assert.ok(f.firstStep !== null && tags.has(f.firstStep), `Format ${f.format} braucht einen Migrationsschritt (firstStep), den diese Version mitbringt`)
  }
})
