// Übersicht „Ergebnis je Mieter“ (#773), reine Logik: Zeilen, Summen, Beträge aus dem Text des Briefs, die Datei. Die
// Route gegen den echten Server steht in api-abrechnung-export.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Statement, StatementLetter } from '../../shared/types.ts'
import { euro } from '../../shared/costItem.ts'
import { DEFAULT_LETTER_TEXTS, SAMPLE_LETTER_VALUES } from '../../shared/letter.ts'
import { centsOfEuroText, overviewOf, overviewPart, overviewRows, settledRow, sumsOf, type OverviewRow } from '../../shared/tenantOverview.ts'
import { notSettledOf, overviewCsv, overviewFilename, OVERVIEW_CSV_HEADER } from '../src/tenantOverview.ts'

type Fields = Pick<Statement, 'tenancyId' | 'tenantName' | 'unitName' | 'periodStart' | 'periodEnd' | 'totalShareCents' | 'prepaymentCents' | 'balanceCents'>
const statement = (balanceCents: number, over: Partial<Fields> = {}): Fields => ({
  tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', periodStart: '2025-01-01', periodEnd: '2025-12-31', totalShareCents: 60000, prepaymentCents: 60000 + balanceCents, balanceCents, ...over,
})
const letter = (adjustment: StatementLetter['adjustment'], values: Partial<StatementLetter['values']> = {}, texts: Partial<StatementLetter['texts']> = {}): StatementLetter => ({
  texts: { ...DEFAULT_LETTER_TEXTS, ...texts }, adjustment, values: { ...SAMPLE_LETTER_VALUES, Datum: '', AnzahlBelege: '', ...values },
})

test('Betrag aus dem Text des Briefs: jeder Betrag, den euro() schreibt, kommt als Cent zurück', () => {
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  for (let i = 0; i < 500; i++) {
    const cents = (next() % 2_000_000_00) * (next() % 2 === 0 ? 1 : -1)
    assert.equal(centsOfEuroText(euro(cents)), cents, euro(cents))
  }
  for (const cents of [0, 5, 99, 100, 99999, 100000, 123456789]) assert.equal(centsOfEuroText(euro(cents)), cents)
  assert.equal(centsOfEuroText(''), null)
  assert.equal(centsOfEuroText('abc'), null)
  assert.equal(centsOfEuroText('12,5 €'), null)
})

test('Zeile: ohne Anschreiben nichts angekündigt, mit „keine Anpassung“ nur das bisher, mit Vorschlag Änderung und Monat', () => {
  const none = { beforeMonthlyCents: null, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null }
  assert.deepEqual({ ...settledRow(statement(-5000), undefined) }, { ...settledRow(statement(-5000), undefined), adjustment: 'noLetter', ...none, heatingNewCents: null, heatingLabel: null, splitText: null })
  const keine = settledRow(statement(-5000), letter({ mode: 'none', newCents: null }, { VorauszahlungBisher: euro(4000) }))
  assert.deepEqual([keine.adjustment, keine.beforeMonthlyCents, keine.newMonthlyCents, keine.changeMonthlyCents], ['none', 4000, null, null])
  const angekuendigt = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05' }, { VorauszahlungBisher: euro(4000) }))
  assert.deepEqual([angekuendigt.adjustment, angekuendigt.beforeMonthlyCents, angekuendigt.newMonthlyCents, angekuendigt.changeMonthlyCents, angekuendigt.fromMonth], ['announced', 4000, 4500, 500, '2026-05'])
  // Eine Senkung ist eine negative Änderung.
  assert.equal(settledRow(statement(5000), letter({ mode: 'suggestion', newCents: 3500, from: '2026-05' }, { VorauszahlungBisher: euro(4000) })).changeMonthlyCents, -500)
  // Ohne „bisher“ im Brief gibt es keine Änderung, nur den neuen Betrag.
  const ohneBisher = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05' }, { VorauszahlungBisher: '' }))
  assert.deepEqual([ohneBisher.beforeMonthlyCents, ohneBisher.newMonthlyCents, ohneBisher.changeMonthlyCents], [null, 4500, null])
  // Ist der Baustein im Brief abgewählt (leerer Text), kündigt er nichts an, wie auf der Seite Abrechnung.
  assert.equal(settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05' }, {}, { adjustSuggestion: '' })).adjustment, 'none')
})

test('Zeile: getrennte Vorauszahlung nennt den Teil der Heizung, so benannt wie die Abrechnung, und den Satz des Briefs', () => {
  const satz = 'Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 217,00 € auf die übrigen Nebenkosten (bisher 180,00 €).'
  const r = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 34200, from: '2026-05', heatingCents: 12500 }, { VorauszahlungBisher: euro(30000), Aufteilung: satz }))
  assert.deepEqual([r.heatingNewCents, r.heatingLabel, r.splitText, r.changeMonthlyCents], [12500, 'Heizung', satz, 4200])
  const mitWasser = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 34200, from: '2026-05', heatingCents: 17500, coversWater: true }, { VorauszahlungBisher: euro(30000) }))
  assert.equal(mitWasser.heatingLabel, 'Heizung, Warmwasser und Wasser/Abwasser')
})

test('Summen: Guthaben und Nachzahlung getrennt, Saldo ist ihre Differenz, Mietverhältnisse ohne Abrechnung zählen nicht (Zufallsbestände)', () => {
  let seed = 11
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  for (let i = 0; i < 200; i++) {
    const rows: OverviewRow[] = Array.from({ length: next() % 8 }, (_, k) => next() % 5 === 0
      ? { settled: false, tenancyId: `u${k}`, tenantName: 'x', unitName: 'y', reason: 'Nebenkosten als Pauschale' }
      : settledRow(statement((next() % 200001) - 100000, { tenancyId: `t${k}`, totalShareCents: next() % 100000, prepaymentCents: next() % 100000 }), undefined))
    const sums = sumsOf(rows)
    const settled = rows.flatMap((r) => (r.settled ? [r] : []))
    assert.equal(sums.count, settled.length)
    assert.equal(sums.creditCents - sums.backPaymentCents, sums.balanceCents)
    assert.equal(sums.balanceCents, settled.reduce((s, r) => s + r.balanceCents, 0))
    assert.equal(sums.costsCents, settled.reduce((s, r) => s + r.costsCents, 0))
    assert.ok(sums.creditCents >= 0 && sums.backPaymentCents >= 0)
    const part = overviewPart({ id: 'p', name: 'P' }, null, { kind: 'draft' }, rows)
    assert.deepEqual(overviewOf('all', 2025, [part, part]).sums.balanceCents, 2 * sums.balanceCents)
  }
})

const sample = () => {
  const st = [statement(-12000), statement(8000, { tenancyId: 't2', tenantName: '=SUMME(A1)', unitName: 'OG; links' })]
  const rows = overviewRows({
    statements: st, letters: { t1: letter({ mode: 'custom', newCents: 6500, from: '2026-05' }, { VorauszahlungBisher: euro(4000) }) },
    notSettled: [{ tenancyId: 't3', tenantName: 'Pauschal Paula', unitName: 'DG', costModel: 'flatRate', heatingModel: 'flatRate' }],
  })
  const period = { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }
  return overviewOf('property', 2025, [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, { kind: 'sent', closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-15' }, rows)])
}

test('Datei: feste Kopfzeile, eine Zeile je Mietverhältnis, Beträge mit Komma, Datum deutsch, Summen nach einer Leerzeile', () => {
  const csv = overviewCsv(sample())
  assert.ok(csv.startsWith('﻿') && csv.endsWith('\r\n'))
  const lines = csv.slice(1).split('\r\n')
  assert.equal(lines[0], OVERVIEW_CSV_HEADER.join(';'))
  const [nachzahlung, guthaben, ohne] = [lines[1], lines[2], lines[3]]
  assert.equal(nachzahlung, 'Haus Eins;Erika Mustermann;EG;01.01.2025;31.12.2025;versendet;01.02.2026;15.02.2026;600,00;480,00;0,00;120,00;angekündigt;40,00;65,00;25,00;2026-05;;;')
  // Ein Text, den eine Tabellenkalkulation als Formel läse, beginnt mit einem Apostroph; Semikolon im Text wird eingefasst.
  assert.equal(guthaben, 'Haus Eins;\'=SUMME(A1);"OG; links";01.01.2025;31.12.2025;versendet;01.02.2026;15.02.2026;600,00;680,00;80,00;0,00;kein Anschreiben;;;;;;;')
  assert.equal(ohne, 'Haus Eins;Pauschal Paula;DG;01.01.2025;31.12.2025;versendet;01.02.2026;15.02.2026;;;;;;;;;;;;ohne Abrechnung: Nebenkosten als Pauschale, Heizung als Pauschale')
  assert.equal(lines[4], '')
  assert.equal(lines[5], 'Summe;;;;;;;;1200,00;1160,00;80,00;120,00;;;;;;;;')
  assert.equal(lines[6], 'Saldo (Guthaben abzüglich Nachzahlung);;;;;;;;;;-40,00;;;;;;;;;')
  assert.ok(lines.every((l) => l === '' || l.split(';').length === OVERVIEW_CSV_HEADER.length || l.includes('"')))
})

test('Datei: ein Entwurf nennt „Entwurf“ ohne Daten; ohne Mietverhältnis nur die Kopfzeile', () => {
  const rows = overviewRows({ statements: [statement(100)], letters: undefined, notSettled: undefined })
  const o = overviewOf('property', 2025, [overviewPart({ id: 'p1', name: 'Haus' }, { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }, { kind: 'draft' }, rows)])
  assert.match(overviewCsv(o).split('\r\n')[1] ?? '', /^Haus;Erika Mustermann;EG;01\.01\.2025;31\.12\.2025;Entwurf;;;/)
  assert.equal(overviewCsv(overviewOf('all', 2025, [])), `﻿${OVERVIEW_CSV_HEADER.join(';')}\r\n`)
})

test('Dateiname: nach dem Muster der Abrechnung, mit Objekt oder „alle Objekte“', () => {
  assert.equal(overviewFilename(sample(), 'Haus Eins'), 'ergebnis-je-mieter-Haus-Eins-2025.csv')
  assert.equal(overviewFilename(overviewOf('all', 2025, []), ''), 'ergebnis-je-mieter-alle-Objekte-2025.csv')
})

test('eingefrorener Stand: Mietverhältnisse ohne Abrechnung nur aus lesbaren Einträgen, ein alter Stand kennt sie nicht', () => {
  assert.deepEqual(notSettledOf({}), [])
  assert.deepEqual(notSettledOf(null), [])
  const gut = { tenancyId: 't', tenantName: 'A', unitName: 'B', costModel: 'inclusive', heatingModel: 'inclusive' }
  assert.deepEqual(notSettledOf({ notSettled: [gut, { tenancyId: 1 }, null, { ...gut, costModel: 'x' }] }), [gut])
})
