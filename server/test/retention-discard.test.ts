// Sicht „Kann weg“ (#802, Entwurf 5.1a, Rechtsgrundlagen 2026-12-05 Abschnitt 5.2): ab wann ein Ordner eines beendeten
// Mietverhältnisses angeboten wird. Spätestes von: Rückgabe + 6 Monate (§ 548 BGB); Jahresende nach Zugang der letzten
// Abrechnung, nach der Kautionsabrechnung und nach dem letzten offenen Posten + 3 Jahre (§§ 195, 199 BGB); Ende des letzten
// Jahres mit Einnahmen + 3 + 4 (§§ 169, 170 AO). Nie bei Sperre, offenem Posten, Kaution ohne Abrechnung, einer Abrechnung
// ohne Zugang oder einem Mietverhältnis, das beim Archivieren übergegangen ist.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mayBeDiscardedFrom, type DiscardFacts } from '../../shared/discard.ts'

const base: DiscardFacts = {
  end: '2021-03-31',
  settlementsSentAt: ['2022-05-10'],
  deposit: { settledOn: '2021-06-15' },
  openClaims: 0,
  lastIncomeOn: '2022-05-20',
  lockedUntil: [],
  retainUntil: [],
  depositAppliedOn: [],
  transferred: false,
}

test('mayBeDiscardedFrom: Auszug 31.03.2021, Abrechnung zugegangen 10.05.2022, Nachzahlung 2022: ab 01.01.2030', () => {
  assert.equal(mayBeDiscardedFrom(base, '2026-12-06'), '2030-01-01')
  // Ohne Einnahme nach dem Auszug misst das Jahr des Auszugs: Steuer 2021 + 7 = Ende 2028
  assert.equal(mayBeDiscardedFrom({ ...base, lastIncomeOn: '2021-03-03' }, '2026-12-06'), '2029-01-01')
})

test('mayBeDiscardedFrom: nie mit offenem Posten, Sperre, fehlendem Zugang, offener Kaution oder Übergang', () => {
  assert.equal(mayBeDiscardedFrom({ ...base, openClaims: 1 }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, lockedUntil: ['2031-12-31'] }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, lockedUntil: ['2025-12-31'] }, '2026-12-06'), '2030-01-01')
  assert.equal(mayBeDiscardedFrom({ ...base, settlementsSentAt: ['2022-05-10', null] }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, settlementsSentAt: [] }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, deposit: { settledOn: null } }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, deposit: null }, '2026-12-06'), '2030-01-01')
  assert.equal(mayBeDiscardedFrom({ ...base, transferred: true }, '2026-12-06'), null)
  assert.equal(mayBeDiscardedFrom({ ...base, end: null }, '2026-12-06'), null)
})

test('mayBeDiscardedFrom: die Kaution kann die späteste Frist sein, die Rückgabe auch', () => {
  // Kaution erst 2027 abgerechnet: Ende 2030, Tag danach
  assert.equal(mayBeDiscardedFrom({ ...base, deposit: { settledOn: '2027-02-01' }, lastIncomeOn: '2021-03-03' }, '2026-12-06'), '2031-01-01')
})

test('mayBeDiscardedFrom: ein laufendes „Aufbewahren bis“ verschiebt das Ende auf den Tag danach (Durchsicht)', () => {
  assert.equal(mayBeDiscardedFrom({ ...base, retainUntil: ['2040-12-31'] }, '2030-06-01'), '2041-01-01')
  // ein früheres ändert nichts
  assert.equal(mayBeDiscardedFrom({ ...base, retainUntil: ['2024-12-31'] }, '2030-06-01'), '2030-01-01')
})

test('mayBeDiscardedFrom: einbehaltene Kaution ist Einnahme im Jahr der Verrechnung (BFH IX R 48/96): Verrechnung 2023 ergibt 01.01.2031', () => {
  assert.equal(mayBeDiscardedFrom({ ...base, deposit: { settledOn: '2023-03-01' }, depositAppliedOn: ['2023-03-01'] }, '2031-01-02'), '2031-01-01')
})
