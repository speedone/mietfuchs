// Übersicht „Ergebnis je Mieter“ (#773), reine Logik: Zeilen, Summen, die Datei und der Leser des eingefrorenen Stands. Die
// Route gegen den echten Server steht in api-abrechnung-export.test.ts, die Fixtures in frozen-leser.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { NotSettled, StatementLetter } from '../../shared/types.ts'
import { DEFAULT_LETTER_TEXTS } from '../../shared/letter.ts'
import type { OverviewRow, OverviewSettledRow, OverviewState } from '../../shared/tenantOverview.ts'
import {
  openCaveat, CSV_ABRECHNUNG, CSV_ANPASSUNG, CSV_STAND, CSV_UMFASST, frozenOverviewOf, mergeRows, operatingRows, overviewCsv, overviewFilename, overviewOf, overviewPart, OVERVIEW_CSV_HEADER,
  reasonCodeOf, settledRow, sumsOf, filterOverview, type RowContext, type StatementFields,
} from '../src/tenantOverview.ts'
import { heatingChoices } from '../../shared/heatingPeriod.ts'
import { FROZEN_EXTRACT_PATHS, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD } from '../src/frozenStand.ts'

const statement = (balanceCents: number, over: Partial<StatementFields> = {}): StatementFields => ({
  tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG', periodStart: '2025-01-01', periodEnd: '2025-12-31', totalShareCents: 60000, prepaymentCents: 60000 + balanceCents, balanceCents, ...over,
})
const letter = (adjustment: StatementLetter['adjustment'], texts: Partial<StatementLetter['texts']> = {}, ended = false): Pick<StatementLetter, 'adjustment' | 'texts' | 'ended'> => ({
  texts: { ...DEFAULT_LETTER_TEXTS, ...texts }, adjustment, ...(ended ? { ended: true as const } : {}),
})
const DRAFT: OverviewState = { kind: 'draft' }
const ctx = (over: Partial<RowContext> = {}): RowContext => ({ kind: 'operating', plantName: null, periodLabel: '2025', state: DRAFT, scope: 'all', ...over })
const settled = (r: OverviewRow): OverviewSettledRow => (r.settled ? r : assert.fail('keine Abrechnung'))

test('Zeile: ohne Anschreiben nichts angekündigt, mit „keine Anpassung“ nichts, bei beendetem Mietverhältnis mit dem Grund', () => {
  assert.equal(settledRow(statement(-5000), undefined, ctx()).adjustment, 'noLetter')
  const keine = settledRow(statement(-5000), letter({ mode: 'none', newCents: null }), ctx())
  assert.deepEqual([keine.adjustment, keine.newMonthlyCents, keine.beforeMonthlyCents, keine.ended], ['none', null, null, false])
  assert.equal(settledRow(statement(-5000), letter({ mode: 'none', newCents: null }, {}, true), ctx()).ended, true)
  // Ist der Baustein im Brief abgewählt (leerer Text), kündigt er nichts an, wie auf der Seite Abrechnung.
  assert.equal(settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05', beforeCents: 4000 }, { adjustSuggestion: '' }), ctx()).adjustment, 'none')
})

test('Zeile: „bisher“ ist die eingefrorene Rate im Monat vor der neuen, die Änderung ihre Differenz; ohne sie keine Änderung', () => {
  const r = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05', beforeCents: 4000 }), ctx())
  assert.deepEqual([r.adjustment, r.beforeMonthlyCents, r.newMonthlyCents, r.changeMonthlyCents, r.fromMonth, r.beforeMissing], ['announced', 4000, 4500, 500, '2026-05', false])
  assert.equal(settledRow(statement(5000), letter({ mode: 'suggestion', newCents: 3500, from: '2026-05', beforeCents: 4000 }), ctx()).changeMonthlyCents, -500)
  assert.equal(settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4000, from: '2027-01', beforeCents: 4000 }), ctx()).changeMonthlyCents, 0)
  // Ein Abschluss ohne die Angabe: kein „bisher“, keine Änderung, der Vermerk.
  const alt = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05' }), ctx())
  assert.deepEqual([alt.beforeMonthlyCents, alt.changeMonthlyCents, alt.beforeMissing, alt.newMonthlyCents], [null, null, true, 4500])
})

test('Zeile: getrennte Vorauszahlung nennt den Teil der Heizung vorher und neu, so benannt wie die Abrechnung', () => {
  const r = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 34200, from: '2026-05', heatingCents: 12500, beforeCents: 30000, heatingBeforeCents: 12000 }), ctx())
  assert.deepEqual([r.heatingBeforeCents, r.heatingNewCents, r.heatingLabel], [12000, 12500, 'Heizung'])
  const wasser = settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 34200, from: '2026-05', heatingCents: 17500, coversWater: true, beforeCents: 30000 }), ctx())
  assert.equal(wasser.heatingLabel, 'Heizung, Warmwasser und Wasser/Abwasser')
})

const flat: Pick<NotSettled, 'costModel' | 'heatingModel'> = { costModel: 'flatRate', heatingModel: 'flatRate' }
test('Grund ohne Abrechnung als festes Wort: Nutzungswechsel, Pauschale, Inklusivmiete', () => {
  assert.equal(reasonCodeOf({ ...flat, usageConflict: { prepaymentCents: 0 } }), 'Nutzungswechsel')
  assert.equal(reasonCodeOf(flat), 'Pauschale')
  assert.equal(reasonCodeOf({ costModel: 'inclusive', heatingModel: 'flatRate' }), 'Pauschale')
  assert.equal(reasonCodeOf({ costModel: 'inclusive', heatingModel: 'inclusive' }), 'Inklusivmiete')
})

test('Heizzeile steht unter der Zeile desselben Mietverhältnisses, ohne Betriebskostenzeile am Ende', () => {
  const a = settledRow(statement(100, { tenancyId: 'a' }), undefined, ctx())
  const b = settledRow(statement(200, { tenancyId: 'b' }), undefined, ctx())
  const ha = settledRow(statement(-50, { tenancyId: 'a' }), undefined, ctx({ kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', scope: 'heating' }))
  const hc = settledRow(statement(-60, { tenancyId: 'c' }), undefined, ctx({ kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', scope: 'heating' }))
  assert.deepEqual(mergeRows([a, b], [ha, hc]).map((r) => `${r.tenancyId}${r.settled ? r.kind[0] : '-'}`), ['ao', 'ah', 'bo', 'ch'])
})

test('Summen: Betriebskosten und Heizkosten getrennt und zusammen, Guthaben und Nachzahlung getrennt (Zufallsbestände)', () => {
  let seed = 11
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  for (let i = 0; i < 200; i++) {
    const rows: OverviewRow[] = Array.from({ length: next() % 8 }, (_, k) => next() % 5 === 0
      ? { settled: false, tenancyId: `u${k}`, tenantName: 'x', unitName: 'y', reasonCode: 'Pauschale', reason: 'Nebenkosten als Pauschale' }
      : settledRow(statement((next() % 200001) - 100000, { tenancyId: `t${k}`, totalShareCents: next() % 100000, prepaymentCents: next() % 100000 }), undefined, ctx({ kind: next() % 2 === 0 ? 'operating' : 'heating' })))
    const sums = sumsOf(rows)
    const done = rows.map((r) => (r.settled ? [r] : [])).flat()
    assert.equal(sums.total.count, done.length)
    assert.equal(sums.operating.count + sums.heating.count, sums.total.count)
    assert.equal(sums.total.balanceCents, done.reduce((s, r) => s + r.balanceCents, 0))
    assert.equal(sums.operating.balanceCents + sums.heating.balanceCents, sums.total.balanceCents)
    assert.equal(sums.total.creditCents - sums.total.backPaymentCents, sums.total.balanceCents)
    const part = overviewPart({ id: 'p', name: 'P' }, null, DRAFT, rows)
    assert.equal(overviewOf('all', 2025, [part, part]).sums.total.balanceCents, 2 * sums.total.balanceCents)
  }
})

const period = { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }
test('laufende Heizperiode: kein Ergebnis in den Summen, in der Datei leer mit Stand Entwurf und Hinweis; Fehler als vorläufig', () => {
  const laufend = settledRow(statement(-5000, { tenancyId: 'h' }), undefined, ctx({ kind: 'heating', plantName: 'Gas', periodLabel: '2026/2027', scope: 'heating', caveat: 'running' }))
  const fehler = settledRow(statement(-300, { tenancyId: 'e' }), undefined, ctx({ kind: 'heating', plantName: 'Gas', periodLabel: '2025/2026', scope: 'heating', caveat: 'errors' }))
  const sums = sumsOf([laufend, fehler])
  assert.deepEqual([sums.heating.count, sums.heating.balanceCents], [1, -300], 'die laufende zählt nicht, die mit Fehlern schon')
  const csv = overviewCsv(overviewOf('all', 2026, [overviewPart({ id: 'p', name: 'P' }, period, DRAFT, [laufend, fehler])])).slice(1).split('\r\n')
  const cell = (line: string | undefined, name: (typeof OVERVIEW_CSV_HEADER)[number]): string => (line ?? '').split(';')[OVERVIEW_CSV_HEADER.indexOf(name)] ?? ''
  for (const name of ['Kosten (EUR)', 'Vorauszahlungen (EUR)', 'Ergebnis (EUR)', 'Guthaben (EUR)', 'Nachzahlung (EUR)', 'Anpassung'] as const) assert.equal(cell(csv[1], name), '', name)
  assert.equal(cell(csv[1], 'Stand'), 'Entwurf')
  assert.match(csv[1] ?? '', /Heizperiode läuft noch, noch kein Ergebnis/)
  assert.equal(cell(csv[2], 'Ergebnis (EUR)'), '-3,00')
  assert.match(csv[2] ?? '', /Fehler, Ergebnis vorläufig/)
})

test('openCaveat: die eine Regel für offene Abrechnungen, Betriebs- wie Heizkostenzeilen; ein Abschluss bleibt immer', () => {
  const st = (costs: number, pre: number) => ({ totalShareCents: costs, prepaymentCents: pre })
  const c = (over: Partial<RowContext>): Pick<RowContext, 'state' | 'today' | 'periodEnd'> => ({ state: DRAFT, today: '2025-09-30', periodEnd: '2025-12-31', ...over })
  assert.equal(openCaveat(c({}), st(100, 200)), 'running')
  assert.equal(openCaveat(c({ periodEnd: '2025-09-30' }), st(100, 200)), 'running', 'Ende am Tag von heute läuft noch')
  assert.equal(openCaveat(c({ periodEnd: '2025-09-29' }), st(100, 200)), null)
  assert.equal(openCaveat(c({ periodEnd: '2025-06-30' }), st(0, 200)), 'noCosts')
  assert.equal(openCaveat(c({ periodEnd: '2025-06-30' }), st(0, 0)), null, 'ohne Vorauszahlung gibt es nichts zu zeigen')
  assert.equal(openCaveat(c({ state: { kind: 'closed', closedAt: '2026-01-01T00:00:00Z' } }), st(0, 200)), null)
  assert.equal(openCaveat(c({ state: { kind: 'sent', closedAt: '2026-01-01T00:00:00Z', sentAt: '2026-01-05' }, periodEnd: '2099-12-31' }), st(0, 200)), null)
})

test('Heizkostenabrechnungen eines Zeitraums: die Heizperiode, die darin endet, bei zwei Anlagen (Mai bis April, Oktober bis September)', () => {
  const info = (plantId: string, from: string, to: string) => ({ plantId, period: { key: from.slice(0, 7), from, to } })
  const list = [info('a', '2024-05-01', '2025-04-30'), info('a', '2025-05-01', '2026-04-30'), info('b', '2024-10-01', '2025-09-30'), info('b', '2025-10-01', '2026-09-30')]
  assert.deepEqual(heatingChoices(list, { from: '2025-01-01', to: '2025-12-31' }).map((h) => h.plantId + h.period.key), ['a2024-05', 'b2024-10'])
  // Objekt mit Zeitraum Mai bis April: 2025/2026 enthält das Ende von a (04/2026) und das von b 2024/2025 (09/2025), nicht b 2025/2026 (09/2026)
  assert.deepEqual(heatingChoices(list, { from: '2025-05-01', to: '2026-04-30' }).map((h) => h.plantId + h.period.key), ['a2025-05', 'b2024-10'])
})

const sample = () => {
  const rows = mergeRows(operatingRows({
    statements: [statement(-12000), statement(8000, { tenancyId: 't2', tenantName: '=SUMME(A1)', unitName: 'OG; links' })],
    letters: { t1: letter({ mode: 'custom', newCents: 6500, from: '2026-05', beforeCents: 4000 }) },
    notSettled: [{ tenancyId: 't3', tenantName: 'Pauschal Paula', unitName: 'DG', ...flat }],
  }, ctx({ state: { kind: 'sent', closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-15' }, scope: 'withoutHeating' })), [
    settledRow(statement(-10450, { tenancyId: 't1', totalShareCents: 90000, prepaymentCents: 79550 }), letter({ mode: 'suggestion', newCents: 9500, from: '2026-05', heatingCents: 9500, beforeCents: 9000, heatingBeforeCents: 9000 }),
      ctx({ kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', scope: 'heating', state: DRAFT })),
  ])
  return overviewOf('property', 2025, [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, { kind: 'sent', closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-15' }, rows)])
}

test('Datei: feste Kopfzeile, eine Zeile je Mietverhältnis und Abrechnung, Euro mit Komma, Datum deutsch, ohne Summenzeilen', () => {
  const csv = overviewCsv(sample())
  assert.ok(csv.startsWith('﻿') && csv.endsWith('\r\n'))
  const lines = csv.slice(1).split('\r\n')
  assert.equal(lines[0], OVERVIEW_CSV_HEADER.join(';'))
  assert.equal(lines.length, 6, 'Kopfzeile, vier Zeilen und das Zeilenende; keine Summe, keine Leerzeile')
  const cell = (line: string | undefined, name: (typeof OVERVIEW_CSV_HEADER)[number]): string => (line ?? '').split(';')[OVERVIEW_CSV_HEADER.indexOf(name)] ?? ''
  const [bk, heiz, formel, ohne] = [lines[1], lines[2], lines[3], lines[4]]
  assert.equal(bk, 'Haus Eins;p1;t1;Erika Mustermann;EG;Betriebskosten;2025;01.01.2025;31.12.2025;versendet;01.02.2026;15.02.2026;600,00;480,00;-120,00;0,00;120,00;angekündigt;ohne Heizung;40,00;65,00;25,00;01.05.2026;;;;;;;;;;;;;')
  assert.equal(heiz, 'Haus Eins;p1;t1;Erika Mustermann;EG;Heizkosten;2024/2025;01.01.2025;31.12.2025;Entwurf;;;900,00;795,50;-104,50;0,00;104,50;angekündigt;Heizung;90,00;95,00;5,00;01.05.2026;90,00;95,00;Heizung;Heizanlage Gas;;;;;;;;;')
  // Ein Text, den eine Tabellenkalkulation als Formel läse, beginnt mit einem Apostroph; Semikolon im Text wird eingefasst.
  assert.equal(formel, 'Haus Eins;p1;t2;\'=SUMME(A1);"OG; links";Betriebskosten;2025;01.01.2025;31.12.2025;versendet;01.02.2026;15.02.2026;600,00;680,00;80,00;80,00;0,00;kein Anschreiben;ohne Heizung;;;;;;;;;;;;;;;;;')
  assert.equal(cell(ohne, 'Abrechnung'), 'Pauschale')
  assert.equal(cell(ohne, 'Hinweis'), 'ohne Abrechnung: Betriebskosten als Pauschale, Heizung als Pauschale')
  assert.ok(lines.slice(1, 5).every((l) => l.split(';').length === OVERVIEW_CSV_HEADER.length || l.includes('"')))
})

test('Datei: die festen Werte der Spalten', () => {
  assert.deepEqual(CSV_ABRECHNUNG, { operating: 'Betriebskosten', heating: 'Heizkosten' })
  assert.deepEqual(CSV_STAND, { draft: 'Entwurf', closed: 'abgeschlossen', sent: 'versendet' })
  assert.deepEqual(CSV_ANPASSUNG, { announced: 'angekündigt', none: 'keine', noLetter: 'kein Anschreiben' })
  assert.deepEqual(CSV_UMFASST, { all: 'alle Nebenkosten', withoutHeating: 'ohne Heizung', heating: 'Heizung' })
})

test('Datei: ein Objekt mit Fehler steht als Zeile mit nur dem Objekt und dem Satz; ohne Mietverhältnis nur die Kopfzeile', () => {
  const o = overviewOf('all', 2025, [overviewPart({ id: 'p2', name: 'Haus Zwei' }, period, DRAFT, [], { problems: ['Abrechnung „Haus Zwei“ (2025): kaputt'] })])
  const lines = overviewCsv(o).slice(1).split('\r\n')
  // Der Satz steht in der Spalte Hinweis; die Spalten der Umsatzsteuer dahinter bleiben leer (#316, S1-6c).
  assert.equal(lines[1], `Haus Zwei;p2${";".repeat(OVERVIEW_CSV_HEADER.indexOf('Hinweis') - 1)}Abrechnung „Haus Zwei“ (2025): kaputt${";".repeat(9)}`)
  assert.equal(lines[1]?.split(';').length, OVERVIEW_CSV_HEADER.length)
  assert.equal(overviewCsv(overviewOf('all', 2025, [])), `﻿${OVERVIEW_CSV_HEADER.join(';')}\r\n`)
})

test('Dateiname: nach dem Muster der Abrechnung, mit Objekt oder „alle Objekte“', () => {
  assert.equal(overviewFilename(sample(), 'Haus Eins'), 'ergebnis-je-mieter-Haus-Eins-2025.csv')
  assert.equal(overviewFilename(overviewOf('all', 2025, []), ''), 'ergebnis-je-mieter-alle-Objekte-2025.csv')
})

const stand = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  [FROZEN_FORMAT_FIELD]: 1, [FROZEN_VERSION_FIELD]: '0.19.0',
  statements: [statement(-12000)], letters: { t1: letter({ mode: 'custom', newCents: 6500, from: '2026-05', beforeCents: 4000 }) },
  notSettled: [{ tenancyId: 't3', tenantName: 'P', unitName: 'DG', ...flat }], suggestionWithoutHeating: true, ...over,
})

test('Leser des Stands: liest nur, was die Übersicht braucht; ohne Vermieteranteil und Gesamtkosten bleibt er lesbar', () => {
  const r = frozenOverviewOf(stand())
  if ('problem' in r) return assert.fail(r.problem)
  assert.deepEqual([r.statements.length, r.notSettled.length, r.withoutHeating, r.letters.t1?.adjustment.beforeCents], [1, 1, true, 4000])
  // Ein Stand von vor der Kennung und ohne `suggestionWithoutHeating`: „ohne Heizung“ nur mit getrennt abgerechneter Heizung
  const { [FROZEN_FORMAT_FIELD]: _format, ...vorDerKennung } = stand({ suggestionWithoutHeating: undefined, separateHeating: [{}] })
  const alt = frozenOverviewOf(vorDerKennung)
  assert.equal('problem' in alt ? null : alt.withoutHeating, true)
  const ohne = frozenOverviewOf(stand({ suggestionWithoutHeating: undefined }))
  assert.equal('problem' in ohne ? null : ohne.withoutHeating, false)
})

test('Leser des Stands: ein neueres Format nennt den Satz des Formats, kaputte Mieterabrechnungen einen Satz ohne Rat zum Wiederöffnen', () => {
  const neu = frozenOverviewOf(stand({ [FROZEN_FORMAT_FIELD]: 99, [FROZEN_VERSION_FIELD]: '9.9.9' }))
  assert.ok('problem' in neu && /neueren Version von Mietfuchs \(9\.9\.9\)/.test(neu.problem))
  for (const kaputt of [{ statements: 'x' }, { statements: [{ tenancyId: 'a' }] }]) {
    const r = frozenOverviewOf(stand(kaputt))
    assert.ok('problem' in r && !/öffnen/i.test(r.problem), JSON.stringify(r))
  }
  assert.ok('problem' in frozenOverviewOf(null))
})

// #760: Nimmt ein Fehler Kosten aus der Verteilung (`Settlement.undistributed` der offenen Abrechnung), hat der betroffene
// Mieter in der Übersicht kein Ergebnis, keine Anpassung und zählt nicht in die Summen, wie die Seite Abrechnung ihn
// „unvollständig“ nennt; die übrigen Mieter desselben Objekts behalten ihr Ergebnis. Abgeschlossene bleiben, wie sie sind.
test('Nicht verteilte Kosten (#760): der betroffene Mieter ohne Ergebnis und Anpassung, Datei mit Stand Entwurf und Satz', () => {
  const zeilen = operatingRows({
    statements: [statement(240000, { tenancyId: 'eg', tenantName: 'Anna Albers' }), statement(-1000, { tenancyId: 'og', tenantName: 'Bernd Bauer', unitName: 'OG' })],
    letters: { eg: letter({ mode: 'suggestion', newCents: 5000, from: '2026-03' }, { adjustSuggestion: 'Neu {VorauszahlungNeu}' }) },
  }, ctx({ undistributed: ['eg'] }))
  const [eg, og] = zeilen.map(settled)
  assert.deepEqual([eg?.caveat, eg?.adjustment, og?.caveat], ['undistributed', 'none', null])
  const sums = sumsOf(zeilen)
  assert.deepEqual([sums.total.count, sums.total.balanceCents], [1, -1000], 'nur das OG zählt')
  const csv = overviewCsv(overviewOf('all', 2025, [overviewPart({ id: 'p', name: 'P' }, period, DRAFT, zeilen)])).slice(1).split('\r\n')
  const cell = (line: string | undefined, name: (typeof OVERVIEW_CSV_HEADER)[number]): string => (line ?? '').split(';')[OVERVIEW_CSV_HEADER.indexOf(name)] ?? ''
  for (const name of ['Kosten (EUR)', 'Vorauszahlungen (EUR)', 'Ergebnis (EUR)', 'Guthaben (EUR)', 'Nachzahlung (EUR)'] as const) assert.equal(cell(csv[1], name), '', name)
  assert.deepEqual([cell(csv[1], 'Stand'), cell(csv[1], 'Anpassung')], ['Entwurf', ''], 'ohne Ergebnis wie eine laufende Abrechnung')
  assert.match(csv[1] ?? '', /unvollständig: Kosten noch nicht verteilt, noch kein Ergebnis/)
  assert.equal(cell(csv[2], 'Ergebnis (EUR)'), '-10,00')
  // Abgeschlossen trägt die Angabe nie, auch wenn sie im Zusammenhang stünde.
  assert.equal(openCaveat({ state: { kind: 'closed', closedAt: '2026-01-01T00:00:00Z' }, undistributed: ['eg'] }, { tenancyId: 'eg', totalShareCents: 0, prepaymentCents: 1 }), null)
  // Sind ALLE Kosten des Mieters nicht verteilt (Kosten 0), gilt derselbe Grund wie auf der Seite Abrechnung, nicht „noch keine Kosten erfasst“
  assert.equal(openCaveat({ state: { kind: 'draft' }, today: '2026-03-01', periodEnd: '2025-12-31', undistributed: ['eg'] }, { tenancyId: 'eg', totalShareCents: 0, prepaymentCents: 240000 }), 'undistributed')
})

// #762, Nachtrag Punkt 4: Endet das Mietverhältnis vor dem Monat der neuen Vorauszahlung, lässt der Brief die Anpassung weg.
// Offen nennt die Zeile den Grund (wie `endsBeforeNote` der Seite Abrechnung); abgeschlossen nur das Ende als Tatsache, denn
// es kann nach dem Abschluss eingetragen worden sein, und dann sagte der Grund etwas Falsches über den zugestellten Brief.
test('#762 Punkt 4: Ende vor der neuen Vorauszahlung: offen mit Grund, abgeschlossen nur das Ende', () => {
  const none = letter({ mode: 'suggestion', newCents: null, from: null })
  const open = settledRow(statement(-5000), none, ctx(), { end: '2026-04-30', from: '2026-05' })
  assert.deepEqual([open.adjustment, open.endNote], ['none', { end: '2026-04-30', before: '2026-05' }])
  // Endet es erst im Monat der Anpassung oder später, ist das nicht der Grund.
  assert.equal(settledRow(statement(-5000), none, ctx(), { end: '2026-05-31', from: '2026-05' }).endNote, undefined)
  // Ohne gewählten Betrag (keine Anpassung gewählt) ebenso nicht.
  assert.equal(settledRow(statement(-5000), none, ctx(), { end: '2026-04-30', from: null }).endNote, undefined)
  const closed = settledRow(statement(-5000), none, ctx({ state: { kind: 'sent', closedAt: '2026-03-10T10:00:00.000Z', sentAt: '2026-03-10' } }), { end: '2026-04-30', from: null })
  assert.deepEqual(closed.endNote, { end: '2026-04-30', before: null })
  // Kündigt der Brief an, oder nennt er den Auszug schon (`ended`), gibt es nichts hinzuzufügen.
  assert.equal(settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: 4500, from: '2026-05', beforeCents: 4000 }), ctx(), { end: '2026-04-30', from: '2026-05' }).endNote, undefined)
  assert.equal(settledRow(statement(-5000), letter({ mode: 'suggestion', newCents: null }, {}, true), ctx(), { end: '2025-12-31', from: '2026-05' }).endNote, undefined)
  // Ohne Angabe zum Ende (älterer Aufrufer, Fixture) bleibt die Zeile wie bisher.
  assert.equal('endNote' in settledRow(statement(-5000), none, ctx()), false)
  // Die Datei nennt es im Hinweis.
  const csv = overviewCsv(overviewOf('property', 2025, [overviewPart({ id: 'p', name: 'Haus' }, { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }, DRAFT, [open])]))
  assert.match(csv, /Mietverhältnis endet am 30\.04\.2026, vor Mai 2026; keine Anpassung angekündigt/)
})

// #947 Punkt 3: Guthaben und Nachzahlung getrennt. Der Filter nimmt nur Zeilen mit diesem Ergebnis, Summen und Datei folgen.
test('#947: Filter „nur Guthaben“ bzw. „nur Nachzahlungen“ mit eigenen Summen, auch in der Datei', () => {
  const rows: OverviewRow[] = [
    settledRow(statement(5000, { tenancyId: 'a', tenantName: 'Anna' }), undefined, ctx()),
    settledRow(statement(-3000, { tenancyId: 'b', tenantName: 'Bernd' }), undefined, ctx()),
    settledRow(statement(0, { tenancyId: 'c', tenantName: 'Clara' }), undefined, ctx()),
    // laufend: kein Ergebnis, in keinem Filter
    settledRow(statement(-2000, { tenancyId: 'd', tenantName: 'Dora' }), undefined, ctx({ today: '2025-06-01', periodEnd: '2025-12-31' })),
    { settled: false, tenancyId: 'e', tenantName: 'Emil', unitName: 'OG', reasonCode: 'Pauschale', reason: 'Pauschale' },
  ]
  const all = overviewOf('property', 2025, [overviewPart({ id: 'p', name: 'Haus' }, { key: '2025', from: '2025-01-01', to: '2025-12-31', label: '2025' }, DRAFT, rows)])
  const credit = filterOverview(all, 'credit')
  assert.equal(credit.result, 'credit')
  assert.deepEqual(credit.parts[0]?.rows.map((r) => r.tenantName), ['Anna'])
  assert.deepEqual([credit.sums.total.count, credit.sums.total.creditCents, credit.sums.total.backPaymentCents], [1, 5000, 0])
  const back = filterOverview(all, 'backPayment')
  assert.deepEqual(back.parts[0]?.rows.map((r) => r.tenantName), ['Bernd'])
  assert.deepEqual([back.sums.total.count, back.sums.total.backPaymentCents, back.sums.total.balanceCents], [1, 3000, -3000])
  const csv = overviewCsv(back)
  assert.match(csv, /Bernd/)
  assert.doesNotMatch(csv, /Anna|Clara|Dora|Emil/)
  assert.match(overviewFilename(back, 'Haus'), /nachzahlungen/)
  assert.match(overviewFilename(credit, 'Haus'), /guthaben/)
  // Ohne Filter alles wie bisher
  assert.equal(all.result, undefined)
  assert.doesNotMatch(overviewFilename(all, 'Haus'), /guthaben|nachzahlungen/)
})

// #947, Durchsicht S1: Hält die Vorgabe der Vorlage den Vorschlag zurück, nennt die Zeile den Grund, auch in der Datei und
// aus dem eingefrorenen Stand.
test('#947, S1: Zeile, Datei und Leser des Stands nennen den Grund, wenn die Vorgabe zurückhält', () => {
  const withheld = { reason: 'lowerOff' as const, suggestedCents: 3500, beforeCents: 4000, minCents: 0 }
  const r = settled(settledRow(statement(5000), letter({ mode: 'none', newCents: null, withheld }), ctx()))
  assert.deepEqual([r.adjustment, r.withheld], ['none', 'lowerOff'])
  assert.match(overviewCsv(overviewOf('property', 2025, [overviewPart({ id: 'p', name: 'Haus' }, { key: '2025', from: '2025-01-01', to: '2025-12-31', label: '2025' }, DRAFT, [r])])),
    /Brief kündigt keine Anpassung an: die Vorlage schlägt keine Senkungen vor/)
  assert.equal(settledRow(statement(5000), letter({ mode: 'none', newCents: null }), ctx()).withheld, undefined)
  const frozen = frozenOverviewOf(stand({ letters: { t1: letter({ mode: 'none', newCents: null, withheld: { ...withheld, reason: 'raiseBelow' } }) } }))
  if ('problem' in frozen) return assert.fail(frozen.problem)
  assert.equal(frozen.letters.t1?.adjustment.withheld?.reason, 'raiseBelow')
})

// #947, Nachprüfung S-b: Was der Leser der Übersicht aus dem Stand liest, steht im Auszug des Speicherformats.
test('#947, S-b: `adjustment.withheld` gehört zum Auszug des eingefrorenen Stands', () => {
  const paths: readonly string[] = FROZEN_EXTRACT_PATHS
  for (const p of ['withheld', 'withheld.reason', 'withheld.suggestedCents', 'withheld.beforeCents', 'withheld.minCents']) {
    assert.ok(paths.includes(`letters.*.adjustment.${p}`), p)
  }
})

// #1011: Mit einer Mieternummer kommt eine Spalte „Mieternummer“ ganz ans Ende (hinter die der Umsatzsteuer), sonst bleibt
// die Datei wortgleich. Offen gilt die Nummer des Mietverhältnisses von heute, abgeschlossen nur die des eingefrorenen
// Anschreibens (Durchsicht: wie der Export der Abrechnung, damit beide Dateien übereinstimmen).
test('#1011: Datei mit Mieternummer als letzter Spalte, nur wenn ein Mietverhältnis eine hat', () => {
  const plain = overviewCsv(sample())
  assert.equal(overviewCsv(sample(), new Map()), plain)
  assert.equal(overviewCsv(sample(), new Map([['fremd', '1']])), plain, 'eine Nummer außerhalb der Übersicht zählt nicht')
  const lines = overviewCsv(sample(), new Map([['t1', '4711']])).slice(1).split('\r\n')
  assert.equal(lines[0], [...OVERVIEW_CSV_HEADER, 'Mieternummer'].join(';'))
  assert.ok(lines[1]?.startsWith(`${plain.slice(1).split('\r\n')[1]};`))
  // Zeile 1 ist abgeschlossen (versendet), ihr Anschreiben trägt keine Nummer: leer; Zeile 2 (Heizung, Entwurf) die von heute
  assert.ok(lines[1]?.endsWith(';') && !lines[1]?.endsWith('4711'), lines[1])
  assert.ok(lines[2]?.endsWith(';4711'))
  assert.ok(lines[3]?.endsWith(';') && lines[4]?.endsWith(';'))
  const problem = overviewOf('all', 2025, [overviewPart({ id: 'p2', name: 'Haus Zwei' }, period, DRAFT, [], { problems: ['kaputt'] })])
  assert.equal(overviewCsv(problem, new Map([['t1', '4711']])), overviewCsv(problem))
})

// Durchsicht #1011: Abgeschlossen zählt nur die eingefrorene Nummer, auch wenn heute eine andere eingetragen ist.
test('#1011: abgeschlossene Zeile mit der Mieternummer des eingefrorenen Anschreibens', () => {
  const sent: OverviewState = { kind: 'sent', closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-15' }
  const frozen = { ...letter({ mode: 'none', newCents: null }), values: { Mieternummer: 'A-1' } }
  const row = settledRow(statement(-100), frozen, ctx({ state: sent }))
  assert.equal(row.tenantNumber, 'A-1')
  assert.equal('tenantNumber' in settledRow(statement(-100), frozen, ctx()), false, 'offen trägt die Zeile keine Nummer')
  const csv = overviewCsv(overviewOf('property', 2025, [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, sent, [row])]), new Map([['t1', 'heute']]))
  assert.ok(csv.slice(1).split('\r\n')[1]?.endsWith(';A-1'))
  // Der Leser des eingefrorenen Stands nimmt sie mit
  const read = frozenOverviewOf(stand({ letters: { t1: frozen } }))
  if ('problem' in read) return assert.fail(read.problem)
  assert.equal(read.letters.t1?.values?.Mieternummer, 'A-1')
})
