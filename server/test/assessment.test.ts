// Reine Regeln der gespeicherten Auswertung (Belegbuchung, #170): was aus der Antwort der KI an
// Zeilen wird und in welchem Zustand eine Zeile ist.
import test from 'node:test'
import assert from 'node:assert/strict'
import { describeAssessment, detectedYear, serviceOfExtraction, replacedByLinking, lineDraft, lineState, linesFromExtraction, openTargets, withoutBooked, type DescribeContext, type NewLine } from '../src/assessment.ts'
import { categoryDeviationPct, informsOnly } from '../../shared/assessment.ts'
import type { CostItem, StoredAssessment, StoredAssessmentLine, Unit } from '../../shared/types.ts'
import type { Allocation } from '../../shared/allocation.ts'
import { scorePosition } from '../../shared/assessment.ts'
import { costItemBody } from '../../shared/costItem.ts'
import { CALENDAR_RULES, calendarContext, calendarPeriod, periodContext, periodKey, periodOfKey } from '../../shared/period.ts'

test('Zeilen aus der KI: Kostenart zugeordnet, Cent, nicht gelesener Lohnanteil bleibt null, 0 bleibt 0', () => {
  const lines = linesFromExtraction({
    vendor: 'Stadtwerke',
    positions: [
      { description: 'Frischwasser', category: 'Wasser', amountEur: 612.4, labor35aEur: null },
      { description: 'Kanalgebühr', category: 'Gebühren', amountEur: 80, labor35aEur: 0 },
      { description: 'Unlesbar', category: 'Wasser/Abwasser' },
    ],
  })
  assert.deepEqual(lines, [
    { description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 61240, labor35aCents: null },
    { description: 'Kanalgebühr', category: 'Wasser/Abwasser', categoryGuessed: true, amountCents: 8000, labor35aCents: 0 },
    { description: 'Unlesbar', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: null, labor35aCents: null },
  ])
})

test('Zeilen aus der KI: Zinsen nicht umlagefähig, Tilgung und Rate offen, gleich was die KI nennt (#1207)', () => {
  const of = (description: string, category: string) => linesFromExtraction({ vendor: 'Bank', positions: [{ description, category, amountEur: 100 }] }).map((l) => [l.category, l.categoryGuessed])[0]
  assert.deepEqual(of('Darlehenszinsen Heizung', 'Sonstige Betriebskosten'), ['Nicht umlagefähig', true])
  assert.deepEqual(of('Instandsetzung Heizung', 'Sonstige Betriebskosten'), ['Nicht umlagefähig', true])
  for (const category of ['Sonstige Betriebskosten', 'Nicht umlagefähig', 'Heizung und Warmwasser', 'Tilgung']) assert.deepEqual(of('Kreditrate Heizung', category), ['', false], category)
  // Sanierung und beiläufige Wörter verdrängen die Kostenart der KI nicht
  assert.deepEqual(of('Badsanierung', 'Nicht umlagefähig'), ['Nicht umlagefähig', false])
  assert.deepEqual(of('Wartungsvertrag Heizung nach Sanierung', 'Heizung und Warmwasser'), ['Heizung und Warmwasser', false])
  assert.deepEqual(of('Gebäudeversicherung Darlehen Sicherungsschein', 'Sach- und Haftpflichtversicherung'), ['Sach- und Haftpflichtversicherung', false])
  assert.deepEqual(of('Badsanierung', 'Sonstige Betriebskosten'), ['', false])
  // Die Kostenarten der Rücklage nennt die KI aus der Hausgeldabrechnung, die Beschreibung allein sagt es nicht
  assert.deepEqual(of('Dachsanierung', 'Entnahme Erhaltungsrücklage'), ['Entnahme Erhaltungsrücklage', false])
})

test('Ohne Kostenart sucht die Ampel unter allen Kostenarten, sonst entstünde nach der Wahl eine Doppelung (#1207)', () => {
  const known = (o: Partial<CostItem>): CostItem => ({ id: 'x', propertyId: 'p', period: calendarPeriod(2025), category: 'Nicht umlagefähig', description: 'Kreditrate Januar', amountCents: 90000, key: 'area', ...o } as CostItem)
  const found = (items: CostItem[]) => scorePosition({ category: '', description: 'Kreditrate Januar', amountCents: 90000, labor35aCents: 0, matchedByDesc: false, vendor: 'Bank', detectedYear: 2025, targetYear: 2025, existingItems: items }).reasons.some((r) => /schon erfasst/.test(r))
  assert.equal(found([known({})]), true)
  assert.equal(found([known({ category: 'Sonstige Betriebskosten', description: 'Bankabbuchung' })]), false, 'der gleiche Betrag allein ist Zufall')
  assert.equal(found([known({ description: 'Hausgeld', vendor: 'Bank', amountCents: 5 })]), true, 'gleicher Steller')
  assert.equal(found([known({ description: 'Hausgeld', amountCents: 5 })]), false)
  assert.equal(found([known({ amountCents: -90000 })]), false, 'eine Gutschrift ist nie dieselbe Rechnung')
})

test('Eine Zeile ohne Kostenart ist rot, sagt warum und lässt sich so nicht buchen (#1207)', () => {
  const of = (description: string) => scorePosition({ category: '', description, amountCents: 50000, labor35aCents: 0, matchedByDesc: false, vendor: 'Bank', detectedYear: 2025, targetYear: 2025, existingItems: [] })
  assert.equal(of('Kreditrate').level, 'rot')
  assert.ok(of('Kreditrate').reasons.some((r) => /Nur die Zinsen sind Werbungskosten, die Tilgung nicht/.test(r)))
  assert.deepEqual(of('Unlesbar').reasons, ['Kategorie unklar - bitte zuordnen'])
  const built = costItemBody(lineDraft({ description: 'Kreditrate', category: '', amountCents: 50000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null }, { vendor: 'Bank', invoiceFile: 'r.pdf' }, []), [], calendarPeriod(2025))
  assert.deepEqual(built, { error: 'Bitte wählen Sie die Kostenart.' })
})

test('Jahr aus dem Beleg: erst der Leistungszeitraum, dann das Rechnungsdatum, sonst keines', () => {
  assert.equal(detectedYear({ periodStart: '2025-01-01', invoiceDate: '2026-02-15' }), 2025)
  assert.equal(detectedYear({ invoiceDate: '2026-02-15' }), 2026)
  assert.equal(detectedYear({}), null)
})

const stored = (patch: Partial<StoredAssessmentLine>): StoredAssessmentLine => ({
  assessmentId: 'a1', idx: 0, description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false,
  amountCents: 70000, labor35aCents: null, booking: null, costItemId: null, dismissed: false, reassessed: false, laborGuessed: false, ...patch,
})

test('Zustand einer Zeile: abgeleitet aus Position, Art und Verwerfen', () => {
  assert.equal(lineState(stored({})), 'open')
  assert.equal(lineState(stored({ dismissed: true })), 'dismissed')
  assert.equal(lineState(stored({ costItemId: 'c1', booking: 'created' })), 'created')
  assert.equal(lineState(stored({ costItemId: 'c1', booking: 'linked' })), 'linked')
  // Nach dem Löschen der Position bleibt `booking` stehen, die Zeile ist trotzdem offen.
  assert.equal(lineState(stored({ costItemId: null, booking: 'linked' })), 'open')
})

test('Erneut ausgewertet: eine Zeile, die einer gebuchten gleicht, kommt nicht noch einmal', () => {
  const fresh: NewLine[] = [
    { description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 70000, labor35aCents: null },
    { description: 'Abwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 80000, labor35aCents: null },
  ]
  // Die gebuchte Zeile trägt eine von Hand geänderte Beschreibung; gleich sind Betrag und Kostenart.
  const booked = [stored({ description: 'Wasser 2025 (geändert)', costItemId: 'c1', booking: 'created' })]
  assert.deepEqual(withoutBooked(fresh, booked).map((l) => l.description), ['Abwasser'])
})

// ---------- Entwurf einer KI-Zeile (bisher aiPositionBody in client/src/costForm.memory.test.ts) ----------

const UNITS3: Unit[] = ['u1', 'u2', 'u3'].map((id) => ({ id, propertyId: 'objekt-1', name: id.toUpperCase(), areaM2: 50, participates: true }))
const fieldsOf = (description: string, category: string, amountCents: number, key: Allocation['key'], allocation: Allocation | null, externalTotalCents: number | null = null) =>
  ({ description, category, amountCents, labor35aCents: null, key, allocation, externalTotalCents })
const ALLOC = (patch: Partial<Allocation>): Allocation => ({ key: 'area', meterType: null, directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: null, ...patch })

test('Entwurf einer KI-Zeile: Teilnehmer, Beleg und Rechnungssteller wie bisher bei der KI-Übernahme', () => {
  const draft = lineDraft(fieldsOf('Aufzugswartung', 'Aufzug', 48000, 'area', ALLOC({ participantUnitIds: ['u1', 'u2'] })), { vendor: 'Lift GmbH', invoiceFile: 'b.pdf' }, UNITS3)
  const built = costItemBody(draft, UNITS3, calendarPeriod(2026))
  if (!('body' in built)) return assert.fail(built.error)
  assert.deepEqual([built.body.key, built.body.participantUnitIds, built.body.amountCents, built.body.vendor, built.body.invoiceFile, built.body.period], ['area', ['u1', 'u2'], 48000, 'Lift GmbH', 'b.pdf', calendarPeriod(2026)])
})

test('Entwurf einer KI-Zeile: die Gemeinschaftsabrechnung verlangt die Kosten der Gemeinschaft', () => {
  const alloc = ALLOC({ key: 'external', externalBasis: { measure: 'mea', total: 1000 } })
  const ohne = costItemBody(lineDraft(fieldsOf('Hauswart', 'Hauswart', 12000, 'external', alloc), { vendor: 'WEG', invoiceFile: 'h.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  assert.match('error' in ohne ? ohne.error : '', /Gemeinschaft/)
  const mit = costItemBody(lineDraft(fieldsOf('Hauswart', 'Hauswart', 12000, 'external', alloc, 12000000), { vendor: 'WEG', invoiceFile: 'h.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  assert.ok('body' in mit && JSON.stringify(mit.body.externalBasis) === JSON.stringify({ measure: 'mea', total: 1000, totalCents: 12000000 }))
})

test('Entwurf einer KI-Zeile ohne Gedächtnis: nur der Schlüssel, Nebenfelder leer; 0 € ist keine Position', () => {
  const built = costItemBody(lineDraft(fieldsOf('Müll', 'Müllabfuhr', 6000, 'persons', null), { vendor: 'Stadt', invoiceFile: 'm.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  if (!('body' in built)) return assert.fail(built.error)
  assert.deepEqual(built.body, {
    period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Müll', vendor: 'Stadt', amountCents: 6000, labor35aCents: null, key: 'persons',
    directUnitId: null, meterType: null, customShares: null, participantUnitIds: null, externalBasis: null, tenancyAmounts: null,
    selfAmounts: null, invoiceFile: 'm.pdf', serviceFrom: null, serviceTo: null, taxYear: null, paidOn: null, heatingPart: null, heatingTarget: null,
  })
  const null0 = costItemBody(lineDraft(fieldsOf('Müll', 'Müllabfuhr', 0, 'persons', null), { vendor: 'Stadt', invoiceFile: 'm.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  assert.match('error' in null0 ? null0.error : '', /0 €/)
})

test('Entwurf einer KI-Zeile „Nicht umlagefähig“: ein gemerkter Schlüssel wird keine Einheit für die Steuer (#163)', () => {
  // Wechselt eine Zeile mit gemerktem Schlüssel (hier nur U1 und U2, oder direkt U3) die Kostenart
  // zu „Nicht umlagefähig“, zeigt die Zeile „- trägt der Vermieter“ und keine Einheit. Gebucht
  // werden muss dann auch keine: Sonst wäre die Position für die Steuer still nur diesen Einheiten
  // zugeordnet, und ihr privater Teil verschöbe sich, ohne dass jemand es gewählt hätte.
  for (const alloc of [ALLOC({ participantUnitIds: ['u1', 'u2'] }), ALLOC({ key: 'direct', directUnitId: 'u3' })]) {
    const built = costItemBody(lineDraft(fieldsOf('Dachrinne', 'Nicht umlagefähig', 30000, alloc.key, alloc), { vendor: 'Dachdecker', invoiceFile: 'd.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
    if (!('body' in built)) return assert.fail(built.error)
    assert.deepEqual([built.body.key, built.body.directUnitId, built.body.participantUnitIds], ['area', null, null])
  }
})

// ---------- Abweichung zum Vorjahr beim Verknüpfen mit einer Schätzung ----------

const assessmentOf = (patch: Partial<StoredAssessment> = {}): StoredAssessment => ({
  id: 'a1', file: 'grundsteuer.pdf', propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: calendarPeriod(2026), serviceFrom: null, serviceTo: null, serviceStart: null, vendor: 'Stadt Musterstadt',
  invoiceDate: '2026-02-15', totalGrossCents: 51240, amountsAdjusted: null, laborFromTotal: false, source: 'ki', invoiceNumber: null, eInvoiceNotes: [], nextIdx: 1, createdAt: '2026-02-20T10:00:00Z', ...patch,
})
const grundsteuer = (patch: Partial<CostItem>): CostItem => ({
  id: 'x', propertyId: 'objekt-1', period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer', vendor: 'Stadt Musterstadt', amountCents: 49800, key: 'area', ...patch,
})
const describeWith = (items: CostItem[], booked: DescribeContext['booked'] = []) => {
  const line = stored({ description: 'Grundsteuer 2026', category: 'Grundsteuer', amountCents: 51240 })
  const view = describeAssessment({ assessment: assessmentOf(), lines: [line] }, {
    items, units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked,
  })
  const s = view.lines[0]?.suggestion
  if (!s) return assert.fail('Die offene Zeile hat keinen Vorschlag')
  return s
}

test('Ampel: Rechnung zu einer übernommenen Schätzung vergleicht den Stand nach dem Verknüpfen mit dem Vorjahr', () => {
  // Vorjahr 498 €, dieses Jahr aus dem Vorjahr übernommen 498 € ohne Beleg, Rechnung 512,40 €.
  // Verknüpft ersetzt die Rechnung die Schätzung (Summenregel): 512,40 € gegen 498 €, rund +3 %.
  const s = describeWith([
    grundsteuer({ id: 'v', period: calendarPeriod(2025), invoiceFile: 'gs-2025.pdf' }),
    grundsteuer({ id: 'u' }),
  ])
  assert.deepEqual(s.candidates.map((c) => c.id), ['u'])
  assert.ok(!s.reasons.some((r) => /gegenüber Vorjahr/.test(r)), `keine Abweichung erwartet: ${s.reasons.join(' | ')}`)
})

test('Ampel: Ersetzt die Rechnung die Schätzung und weicht stark vom Vorjahr ab, nennt sie die Abweichung nach dem Verknüpfen', () => {
  // Schätzung 498 €, Rechnung 800 €: nach dem Verknüpfen 800 € gegen 498 €, +61 %, nicht +161 %.
  const line = stored({ description: 'Grundsteuer 2026', category: 'Grundsteuer', amountCents: 80000 })
  const view = describeAssessment({ assessment: assessmentOf(), lines: [line] }, {
    items: [grundsteuer({ id: 'v', period: calendarPeriod(2025), invoiceFile: 'gs-2025.pdf' }), grundsteuer({ id: 'u' })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  assert.ok(view.lines[0]?.suggestion?.reasons.includes('+61 % gegenüber Vorjahr'), view.lines[0]?.suggestion?.reasons.join(' | '))
})

test('Ampel: Trägt die Position des Jahres einen Beleg, zählt die Rechnung hinzu (zweite Rechnung)', () => {
  // Beleg von Hand angehängt, keine gebuchte Zeile: Die Zeile ist eher eine zweite Rechnung.
  const s = describeWith([
    grundsteuer({ id: 'v', period: calendarPeriod(2025), invoiceFile: 'gs-2025.pdf' }),
    grundsteuer({ id: 'u', invoiceFile: 'gs-2026-a.pdf' }),
  ])
  assert.ok(s.reasons.includes('+103 % gegenüber Vorjahr'), s.reasons.join(' | '))
})

test('Ampel: Hängt an der Position des Jahres schon eine gebuchte Zeile, zählt die Rechnung hinzu, auch ohne Beleg', () => {
  // Verknüpfen addiert dann zur Summe der Zeilen (Summenregel), es ersetzt keine Schätzung.
  const s = describeWith([
    grundsteuer({ id: 'v', period: calendarPeriod(2025), invoiceFile: 'gs-2025.pdf' }),
    grundsteuer({ id: 'u' }),
  ], [{ costItemId: 'u', amountCents: 49800 }])
  assert.ok(s.reasons.includes('+103 % gegenüber Vorjahr'), s.reasons.join(' | '))
})

test('Ampel: Eine Position mit Einzelbeträgen oder laut Gemeinschaftsabrechnung ist kein Ziel und wird nicht ersetzt', () => {
  // Solche Positionen werden nur im Formular verknüpft (formOnly), die Zeile ersetzt sie nicht.
  for (const key of ['amounts', 'external'] as const) {
    const s = describeWith([
      grundsteuer({ id: 'v', period: calendarPeriod(2025), invoiceFile: 'gs-2025.pdf' }),
      grundsteuer({ id: 'u', key }),
    ])
    assert.ok(s.reasons.includes('+103 % gegenüber Vorjahr'), `${key}: ${s.reasons.join(' | ')}`)
  }
})

test('Ampel: Passen zwei Schätzungen derselben Kostenart, wird keine abgezogen', () => {
  // Restmüll 300 € und Biomüll 100 €, beide Müllabfuhr und ohne Beleg, Rechnung 310 €. Welche sie
  // ersetzt, ist offen; ohne Abzug 710 € gegen 400 €, +78 %. Mit Abzug der ersten stünde +3 % da.
  const muell = (patch: Partial<CostItem>): CostItem => grundsteuer({ category: 'Müllabfuhr', key: 'persons', vendor: 'Stadt Musterstadt', ...patch })
  const line = stored({ description: 'Abfallgebühren 2026', category: 'Müllabfuhr', amountCents: 31000 })
  const view = describeAssessment({ assessment: assessmentOf({ totalGrossCents: 31000 }), lines: [line] }, {
    items: [
      muell({ id: 'r25', period: calendarPeriod(2025), description: 'Restmüll', amountCents: 30000, invoiceFile: 'm-2025.pdf' }),
      muell({ id: 'b25', period: calendarPeriod(2025), description: 'Biomüll', amountCents: 10000, invoiceFile: 'm-2025.pdf' }),
      muell({ id: 'r', description: 'Restmüll', amountCents: 30000 }),
      muell({ id: 'b', description: 'Biomüll', amountCents: 10000 }),
    ],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'muell.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  const s = view.lines[0]?.suggestion
  assert.deepEqual(s?.candidates.map((c) => c.id), ['r', 'b'])
  assert.ok(s?.reasons.includes('+78 % gegenüber Vorjahr'), s?.reasons.join(' | '))
})

test('Ampel (Abnahme B2): Zeilen, die dieselbe Schätzung ersetzen, rechnen gemeinsam', () => {
  // Wasser: Vorjahr 1.400 €, Schätzung 1.500 €, die Rechnung hat zwei Zeilen à 700 € und 800 €.
  // Verknüpft ersetzen beide zusammen die Schätzung: 1.500 € gegen 1.400 €, +7 %. Jede Zeile für
  // sich neben der Schätzung zeigte +57 % und +64 %.
  const wasser = (patch: Partial<CostItem>): CostItem => grundsteuer({ category: 'Wasser/Abwasser', description: 'Wasser', vendor: 'Stadtwerke', ...patch })
  const lines = [
    stored({ idx: 0, description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 70000 }),
    stored({ idx: 1, description: 'Abwasser', category: 'Wasser/Abwasser', amountCents: 80000 }),
  ]
  const view = describeAssessment({ assessment: assessmentOf({ nextIdx: 2, totalGrossCents: 150000 }), lines }, {
    items: [wasser({ id: 'v', period: calendarPeriod(2025), amountCents: 140000, invoiceFile: 'w-2025.pdf' }), wasser({ id: 'u', amountCents: 150000 })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'wasser.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  // +7 % liegt unter der Schwelle von 25 %, ein Hinweis entfällt also.
  for (const l of view.lines) assert.ok(!l.suggestion?.reasons.some((r) => /gegenüber Vorjahr/.test(r)), `Zeile ${l.idx}: ${l.suggestion?.reasons.join(' | ')}`)
  // Mit einem Vorjahr von 1.000 € sichtbar: 1.500 € gegen 1.000 €, +50 % bei beiden Zeilen (vorher
  // +120 % und +130 %).
  const high = describeAssessment({ assessment: assessmentOf({ nextIdx: 2, totalGrossCents: 150000 }), lines }, {
    items: [wasser({ id: 'v', period: calendarPeriod(2025), amountCents: 100000, invoiceFile: 'w-2025.pdf' }), wasser({ id: 'u', amountCents: 150000 })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'wasser.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  for (const l of high.lines) assert.ok(l.suggestion?.reasons.includes('+50 % gegenüber Vorjahr'), `Zeile ${l.idx}: ${l.suggestion?.reasons.join(' | ')}`)
})

test('Ampel (#170): offene Zeilen zweier Belege, die dieselbe Schätzung ersetzen, rechnen gemeinsam', () => {
  // Die Wasserrechnung kommt in zwei Belegen, 700 € und 800 €, gegen eine Schätzung von 1.500 €
  // und 1.400 € im Vorjahr. Zusammen ersetzen sie die Schätzung: +7 %. Jeder Beleg für sich an
  // Stelle der Schätzung zeigte −50 % und −43 %.
  const wasser = (patch: Partial<CostItem>): CostItem => grundsteuer({ category: 'Wasser/Abwasser', description: 'Wasser', vendor: 'Stadtwerke', ...patch })
  const erster = { assessment: assessmentOf({ id: 'a1', file: 'wasser-1.pdf', vendor: 'Stadtwerke', totalGrossCents: 70000 }), lines: [stored({ assessmentId: 'a1', amountCents: 70000 })] }
  const zweiter = { assessment: assessmentOf({ id: 'a2', file: 'wasser-2.pdf', vendor: 'Stadtwerke', totalGrossCents: 80000 }), lines: [stored({ assessmentId: 'a2', description: 'Abwasser', amountCents: 80000 })] }
  const sieh = (vorjahr: number) => {
    const items = [wasser({ id: 'v', period: calendarPeriod(2025), amountCents: vorjahr, invoiceFile: 'w-2025.pdf' }), wasser({ id: 'u', amountCents: 150000 })]
    const base = { items, units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, twinOf: null, twinNames: new Map<string, string>(), booked: [] }
    const peerTargets = [erster, zweiter].flatMap((r) => openTargets(r, base))
    assert.deepEqual(peerTargets.map((t) => [t.assessmentId, t.costItemId, t.amountCents]), [['a1', 'u', 70000], ['a2', 'u', 80000]])
    return [erster, zweiter].map((r) => describeAssessment(r, { ...base, originalName: r.assessment.file, peerTargets }))
  }
  for (const view of sieh(140000)) {
    const reasons = view.lines[0]?.suggestion?.reasons ?? assert.fail('kein Vorschlag')
    assert.ok(!reasons.some((r) => /gegenüber Vorjahr/.test(r)), `${view.id}: ${reasons.join(' | ')}`)
  }
  // Mit einem Vorjahr von 1.000 € sichtbar: dieselbe Zahl in beiden Belegen, +50 %.
  for (const view of sieh(100000)) {
    assert.ok(view.lines[0]?.suggestion?.reasons.includes('+50 % gegenüber Vorjahr'), `${view.id}: ${view.lines[0]?.suggestion?.reasons.join(' | ')}`)
  }
  // Ist der zweite Beleg verworfen, ersetzt der erste die Schätzung allein: 700 € gegen 1.400 €.
  const base = {
    items: [wasser({ id: 'v', period: calendarPeriod(2025), amountCents: 140000, invoiceFile: 'w-2025.pdf' }), wasser({ id: 'u', amountCents: 150000 })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, twinOf: null, twinNames: new Map<string, string>(), booked: [],
  }
  const verworfen = { ...zweiter, lines: [{ ...zweiter.lines[0]!, dismissed: true }] }
  assert.deepEqual(openTargets(verworfen, base), [])
  const allein = describeAssessment(erster, { ...base, originalName: 'wasser-1.pdf', peerTargets: openTargets(verworfen, base) })
  assert.ok(allein.lines[0]?.suggestion?.reasons.includes('-50 % gegenüber Vorjahr'), allein.lines[0]?.suggestion?.reasons.join(' | '))
})

test('Ampel: Zielen zwei offene Zeilen auf dieselbe Schätzung, verschweigt keine die Abweichung', () => {
  // Vorjahr 700 €, Schätzung 700 €, zwei Zeilen à 700 €: Verknüpft man beide, stehen 1.400 € da,
  // +100 %. Jede Zeile für sich gegen die Schätzung gerechnet zeigte 0 %.
  const lines = [
    stored({ idx: 0, description: 'Grundsteuer A', category: 'Grundsteuer', amountCents: 70000 }),
    stored({ idx: 1, description: 'Grundsteuer B', category: 'Grundsteuer', amountCents: 70000 }),
  ]
  const view = describeAssessment({ assessment: assessmentOf({ nextIdx: 2, totalGrossCents: 140000 }), lines }, {
    items: [grundsteuer({ id: 'v', period: calendarPeriod(2025), amountCents: 70000, invoiceFile: 'gs-2025.pdf' }), grundsteuer({ id: 'u', amountCents: 70000 })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  for (const l of view.lines) assert.ok(l.suggestion?.reasons.includes('+100 % gegenüber Vorjahr'), `Zeile ${l.idx}: ${l.suggestion?.reasons.join(' | ')}`)
  // Ist die zweite verworfen, ersetzt die erste die Schätzung allein: 700 € gegen 700 €.
  const one = describeAssessment({ assessment: assessmentOf({ nextIdx: 2, totalGrossCents: 140000 }), lines: [lines[0]!, { ...lines[1]!, dismissed: true }] }, {
    items: [grundsteuer({ id: 'v', period: calendarPeriod(2025), amountCents: 70000, invoiceFile: 'gs-2025.pdf' }), grundsteuer({ id: 'u', amountCents: 70000 })],
    units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  assert.ok(!one.lines[0]?.suggestion?.reasons.some((r) => /gegenüber Vorjahr/.test(r)), one.lines[0]?.suggestion?.reasons.join(' | '))
})

test('Abweichung zum Vorjahr: ein ersetzter Betrag fällt aus der Summe des Jahres', () => {
  const items = [grundsteuer({ id: 'v', period: calendarPeriod(2025) }), grundsteuer({ id: 'u' })]
  assert.ok(Math.abs((categoryDeviationPct(items, 'Grundsteuer', calendarContext(2026), 51240) ?? 0) - 102.89) < 0.01)
  assert.ok(Math.abs((categoryDeviationPct(items, 'Grundsteuer', calendarContext(2026), 51240, 49800) ?? 0) - 2.89) < 0.01)
})

// #1173: Nach einer Umstellung steht ein Rumpf neben einem Jahr oder ein Sommerhalbjahr neben dem Winter
test('Abweichung zum Vorjahr: nur zwischen vergleichbaren Zeiträumen', () => {
  const rules = { startMonth: 1, changes: [periodKey('2025-07'), periodKey('2026-01')] }
  const deviation = (key: string): number | null => {
    const period = periodOfKey(rules, periodKey(key)) ?? assert.fail(key)
    const at = periodContext(rules, period)
    return categoryDeviationPct([grundsteuer({ id: 'v', period: at.previous })], 'Grundsteuer', at, 99900)
  }
  assert.equal(deviation('2025-01'), null, '6 neben 12 Monaten')
  assert.equal(deviation('2025-07'), null, 'zweites neben erstem Halbjahr')
  assert.equal(deviation('2026-01'), null, '12 neben 6 Monaten')
  assert.notEqual(deviation('2027-01'), null)
})

// #1174: Das Haus rechnet im Kalenderjahr, die Heizanlage seit Mai 2025 von Mai bis April
test('Abweichung zum Vorjahr: nach einer Umstellung der Heizperiode keine bei der Heizung', () => {
  const heat = (period: string, amountCents: number) => grundsteuer({ id: period, period: periodKey(period), category: 'Heizung und Warmwasser', heatingPlantId: 'h', amountCents })
  const items = [heat('2024-01', 300000), heat('2025-01', 100000)]
  const plant = (periodChanges: string[], periodStartMonth: number | null = 1) => [{ id: 'h', periodStartMonth, periodChanges: periodChanges.map((k) => periodKey(k)), separateSpans: [], replacesPlantId: null, endsOn: null }]
  const deviation = (year: number, plants: ReturnType<typeof plant>, list = items) => categoryDeviationPct(list, 'Heizung und Warmwasser', calendarContext(year), 100000, 0, { rules: CALENDAR_RULES, plants })
  assert.equal(deviation(2025, plant(['2025-05']), items.slice(0, 1)), null, 'vier Monate neben zwölf, noch nichts erfasst')
  assert.equal(deviation(2026, plant(['2025-05'])), null, 'zwölf Monate neben vier')
  const loose = [{ ...heat('2024-01', 300000), heatingPlantId: null }]
  assert.equal(deviation(2025, plant(['2025-05']), loose), null, 'davor ohne Anlage erfasst')
  assert.equal(Math.round(deviation(2025, plant([], 5), loose) ?? 0), -67, 'eigene Heizperiode, nichts umgestellt')
  assert.equal(Math.round(deviation(2025, plant([], null), items.slice(0, 1)) ?? 0), -67, 'ohne Umstellung wie bisher')
  assert.equal(categoryDeviationPct([grundsteuer({ id: 'v', period: calendarPeriod(2024), amountCents: 100000 }), ...items], 'Grundsteuer', calendarContext(2025), 110000, 0, { rules: CALENDAR_RULES, plants: plant(['2025-05']) }), 10)
})

// Review der Laienprobe, Runde 2: Ein Teil einer nach Tagen geteilten Rechnung steht in der Ansicht
// nur zum Öffnen (`formOnly`) und ersetzt beim Verknüpfen keine Schätzung.
test('Review Runde 2: Teil einer geteilten Rechnung ist formOnly und kein Ziel von replacedByLinking', () => {
  const rules = { startMonth: 1, changes: [periodKey('2026-07')] }
  const teil = grundsteuer({ id: 'teil', period: calendarPeriod(2026), serviceFrom: '2026-01-01', serviceTo: '2026-12-31', amountCents: 24700 })
  const line = stored({ description: 'Grundsteuer 2026', category: 'Grundsteuer', amountCents: 51240 })
  const view = describeAssessment({ assessment: assessmentOf(), lines: [line] }, {
    items: [teil], units: UNITS3, meters: [], propertyKind: null, rules, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  const c = view.lines[0]?.suggestion?.candidates.find((x) => x.id === 'teil') ?? assert.fail('Teil fehlt unter den Kandidaten')
  assert.equal(c.formOnly, true)
  assert.equal(c.part, true, 'die Ansicht sagt, dass es ein Teil einer Rechnung ist')
  assert.equal(replacedByLinking([teil], line, calendarPeriod(2026), [], rules), null)
  assert.equal(replacedByLinking([grundsteuer({ id: 'ganz' })], line, calendarPeriod(2026), [], CALENDAR_RULES)?.id, 'ganz')
})

// Durchsicht von Task 7, I2 (#455): Ein Teil mit Quelle aus dem Datenschritt liegt mit seinem Leistungszeitraum in einem
// einzigen Zeitraum, `isSplitPart` erkennt ihn nicht. Ob er Teil einer Rechnung ist, sagt die Quelle.
test('#455: ein Teil mit Quelle in einem Zeitraum ist formOnly und kein Ziel von replacedByLinking', () => {
  const teil = grundsteuer({ id: 'teil', period: calendarPeriod(2026), serviceFrom: '2026-01-01', serviceTo: '2026-12-31', amountCents: 24700, sourceId: 'q' })
  const line = stored({ description: 'Grundsteuer 2026', category: 'Grundsteuer', amountCents: 51240 })
  const view = describeAssessment({ assessment: assessmentOf(), lines: [line] }, {
    items: [teil], units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'grundsteuer.pdf', twinOf: null, twinNames: new Map(), booked: [],
  })
  const c = view.lines[0]?.suggestion?.candidates.find((x) => x.id === 'teil') ?? assert.fail('Teil fehlt unter den Kandidaten')
  assert.equal(c.formOnly, true)
  assert.equal(c.part, true)
  assert.equal(replacedByLinking([teil], line, calendarPeriod(2026), [], CALENDAR_RULES), null)
})

// ---------- E-Rechnung (#189): Notizen rot, vorgeschlagener Lohnanteil gelb, dieselbe Rechnung zweimal ----------

const eInvoiceView = (assessment: Partial<StoredAssessment>, linePatch: Partial<StoredAssessmentLine> = {}, more: Partial<DescribeContext> = {}) => {
  const line = stored({ description: 'Grundsteuer 2026', category: 'Grundsteuer', amountCents: 51240, ...linePatch })
  const view = describeAssessment({ assessment: assessmentOf(assessment), lines: [line] }, {
    items: [], units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'zugferd.pdf', twinOf: null, twinNames: new Map(), booked: [], ...more,
  })
  return view.lines[0]?.suggestion ?? assert.fail('Die offene Zeile hat keinen Vorschlag')
}

test('E-Rechnung: ohne Notizen und Vermutungen bleibt die Zeile grün und vorab angehakt', () => {
  const s = eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' })
  assert.equal(s.level, 'gruen', s.reasons.join(' | '))
  assert.equal(s.preselected, true)
})

test('E-Rechnung: jede Notiz macht die Zeile rot und steht in den Gründen', () => {
  const s = eInvoiceView({ source: 'e-rechnung', eInvoiceNotes: ['Diese Rechnung korrigiert die Rechnung A-1. Diese darf nicht zusätzlich gebucht sein.'] })
  assert.equal(s.level, 'rot')
  assert.ok(s.reasons.includes('Diese Rechnung korrigiert die Rechnung A-1. Diese darf nicht zusätzlich gebucht sein.'), s.reasons.join(' | '))
  assert.equal(s.preselected, false)
})

// Systemprüfung: Jede Jahresrechnung eines Versorgers nennt bezahlte Abschläge (BT-113). Die Notiz stellt keinen Betrag in
// Frage (die Zeilen ergeben den Gesamtbetrag), sie färbt deshalb keine Zeile; jede andere Notiz bleibt rot.
const PREPAID = 'Abschläge über 1.030,00\u00a0€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von 804,86\u00a0€.'
test('E-Rechnung: bezahlte Abschläge machen keine Zeile rot, aber gelb und nie vorab angehakt', () => {
  assert.equal(informsOnly(PREPAID), true)
  // Wie eine E-Rechnung ankommt: Die Kostenart ist aus der Beschreibung erraten (toRaw.ts liefert keine).
  for (const categoryGuessed of [true, false]) {
    const s = eInvoiceView({ source: 'e-rechnung', eInvoiceNotes: [PREPAID] }, { categoryGuessed })
    assert.equal(s.level, 'gelb', s.reasons.join(' | '))
    // Sonst legte „Vorschau, Buchen“ die Zeilen ungesehen an, auch wenn die Abschläge schon einzeln gebucht sind
    // (anderer Zeitraum oder andere Kostenart: kein Kandidat warnt).
    assert.equal(s.preselected, false)
    assert.ok(s.reasons.includes(PREPAID), 'der Grund steht an der Zeile')
  }
})

test('E-Rechnung: neben bezahlten Abschlägen macht jede andere Notiz weiter rot', () => {
  for (const note of [
    'Diese Rechnung korrigiert eine frühere Rechnung. Diese darf nicht zusätzlich gebucht sein.',
    'Die Positionen ergeben zusammen 100,00\u00a0€, die Rechnung nennt als Summe der Positionen 90,00\u00a0€.',
    'Die Rechnung zieht 50,00\u00a0€ für „Abschlag“ ab. Ist das eine bereits gebuchte Abschlagsrechnung, wären die Kosten zu niedrig.',
    'Abschlags- und Teilrechnungen übernimmt Mietfuchs nicht als Kosten, sonst zählte die Schlussrechnung doppelt. Erfassen Sie die Schlussrechnung.',
    'Abschläge über 50,00 € sind bereits bezahlt.',
  ]) {
    assert.equal(informsOnly(note), false, note)
    const s = eInvoiceView({ source: 'e-rechnung', eInvoiceNotes: [PREPAID, note] })
    assert.equal(s.level, 'rot', note)
    assert.equal(s.preselected, false, note)
    assert.ok(s.reasons.includes(note), note)
  }
})

// Systemprüfung: Eine Rechnung mit vielen Zeilen einer Kostenart (Energie) ließ sich nicht als eine Position buchen. Nach
// dem Anlegen der ersten Zeile bot keine weitere die eben angelegte Position an, obwohl der Planer das Verknüpfen annimmt.
const energyView = (items: CostItem[], lines: StoredAssessmentLine[], booked: DescribeContext['booked'], rules = CALENDAR_RULES) =>
  describeAssessment({ assessment: assessmentOf({ file: 'strom.xml', vendor: 'Stadtwerke', nextIdx: lines.length }), lines }, {
    items, units: UNITS3, meters: [], propertyKind: null, rules, originalName: 'strom.xml', twinOf: null, twinNames: new Map(), booked,
  })
const strom = (patch: Partial<CostItem> = {}): CostItem =>
  grundsteuer({ id: 'strom', category: 'Allgemeinstrom', description: 'Arbeitspreis', vendor: 'Stadtwerke', amountCents: 20000, invoiceFile: 'strom.xml', ...patch })
const stromLines = (first: Partial<StoredAssessmentLine> = {}, second: Partial<StoredAssessmentLine> = {}) => [
  stored({ idx: 0, description: 'Arbeitspreis', category: 'Allgemeinstrom', amountCents: 20000, costItemId: 'strom', booking: 'created', ...first }),
  stored({ idx: 1, description: 'Grundpreis', category: 'Allgemeinstrom', amountCents: 10387, ...second }),
]

test('viele Zeilen: die aus dieser Auswertung gebuchte Position ist Ziel der offenen Zeilen, ohne sie rot zu färben', () => {
  const view = energyView([strom()], stromLines(), [{ costItemId: 'strom', amountCents: 20000 }])
  const s = view.lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
  assert.deepEqual(s.sameReceipt, [{ id: 'strom', description: 'Arbeitspreis', amountCents: 20000, invoiceFile: 'strom.xml', key: 'area', formOnly: false }])
  assert.deepEqual(s.candidates, [], 'kein Kandidat: Zeilen einer Rechnung sind keine Doppelung')
  assert.equal(s.level, 'gruen', s.reasons.join(' | '))
  assert.equal(s.preselected, true)
})

test('viele Zeilen: kein Ziel ist eine Gutschrift, eine Position im anderen Zeitraum, mit Einzelbeträgen, laut Gemeinschaft oder ein Teil', () => {
  const targets = (items: CostItem[], lines = stromLines(), booked: DescribeContext['booked'] = [{ costItemId: 'strom', amountCents: 20000 }]) =>
    energyView(items, lines, booked).lines[1]?.suggestion?.sameReceipt
  assert.deepEqual(targets([strom({ amountCents: -5000 })], stromLines({ amountCents: -5000 }), [{ costItemId: 'strom', amountCents: -5000 }]), [], 'Gutschrift-Position')
  assert.deepEqual(targets([strom()], stromLines({}, { amountCents: -1000 })), [], 'Gutschrift-Zeile')
  // Anderer Zeitraum: Die zuerst gebuchte Zeile bindet das Ziel (#985, Durchsicht S3); eine weitere Position desselben
  // Belegs in einem anderen Zeitraum ist kein Ziel.
  const anders = strom({ id: 'strom-2025', period: calendarPeriod(2025) })
  const dreiZeilen = [...stromLines(), stored({ idx: 2, description: 'Arbeitspreis alt', category: 'Allgemeinstrom', amountCents: 5000, costItemId: 'strom-2025', booking: 'created' })]
  assert.deepEqual(targets([strom(), anders], dreiZeilen, [{ costItemId: 'strom', amountCents: 20000 }, { costItemId: 'strom-2025', amountCents: 5000 }])?.map((c) => c.id), ['strom'], 'anderer Zeitraum')
  assert.deepEqual(targets([strom({ key: 'amounts' })]), [], 'Einzelbeträge')
  assert.deepEqual(targets([strom({ key: 'external' })]), [], 'laut Gemeinschaftsabrechnung')
  assert.deepEqual(targets([strom({ sourceId: 'q', serviceFrom: '2026-01-01', serviceTo: '2026-12-31' })]), [], 'Teil einer aufgeteilten Rechnung')
  // Was der Planer wegen eines Zwillingsbelegs ablehnt (bookingPlan.ts), wird nicht angeboten.
  const twin = describeAssessment({ assessment: assessmentOf({ file: 'strom.xml', vendor: 'Stadtwerke', nextIdx: 2 }), lines: stromLines() }, {
    items: [strom()], units: UNITS3, meters: [], propertyKind: null, rules: CALENDAR_RULES, originalName: 'strom.xml', twinOf: null, twinNames: new Map([['kopie.pdf', 'kopie.pdf']]),
    booked: [{ costItemId: 'strom', amountCents: 20000 }, { costItemId: 'strom', amountCents: 20000, file: 'kopie.pdf' }],
  })
  assert.deepEqual(twin.lines[1]?.suggestion?.sameReceipt, [], 'Position mit einem Beleg gleichen Inhalts')
  assert.deepEqual(targets([strom(), grundsteuer({ id: 'fremd', category: 'Allgemeinstrom', description: 'Fremd', vendor: 'Anderer' })])?.map((c) => c.id), ['strom'], 'nur aus dieser Auswertung gebuchte')
})

test('viele Zeilen: eine erneut ausgewertete Zeile behält die gebuchte Position als Kandidat (rot, Rückfrage), nicht doppelt als Ziel', () => {
  const view = energyView([strom()], stromLines({}, { reassessed: true }), [{ costItemId: 'strom', amountCents: 20000 }])
  const s = view.lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
  assert.deepEqual(s.candidates.map((c) => c.id), ['strom'])
  assert.deepEqual(s.sameReceipt, [])
  assert.equal(s.level, 'rot')
})

test('E-Rechnung: ein nur vorgeschlagener Lohnanteil macht die Zeile gelb und nicht vorab angehakt', () => {
  const s = eInvoiceView({ source: 'e-rechnung' }, { labor35aCents: 30000, laborGuessed: true })
  assert.equal(s.level, 'gelb')
  assert.ok(s.reasons.includes('Lohnanteil aus der Position übernommen; prüfen Sie, ob der Stundensatz Material enthält.'), s.reasons.join(' | '))
  assert.equal(s.preselected, false)
})

test('E-Rechnung: dieselbe Rechnungsnummer vom selben Steller in einem anderen Beleg ist rot', () => {
  const others = [{ file: 'andere.pdf', vendor: ' stadt musterstadt ', invoiceNumber: 'R-1', invoiceDate: null, originalName: 'Rechnung als PDF.pdf' }]
  const s = eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' }, {}, { otherInvoices: others })
  assert.equal(s.level, 'rot')
  assert.ok(s.reasons.includes('Rechnung Nr. R-1 von Stadt Musterstadt ist schon ausgewertet (Beleg „Rechnung als PDF.pdf“)'), s.reasons.join(' | '))
  // Anderer Steller oder dieselbe Datei: kein Doppel
  assert.equal(eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' }, {}, { otherInvoices: [{ ...others[0], vendor: 'Stadtwerke' }] }).level, 'gruen')
  assert.equal(eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' }, {}, { otherInvoices: [{ ...others[0], file: 'grundsteuer.pdf' }] }).level, 'gruen')
})

test('E-Rechnung: gleiche Nummer mit anderem Rechnungsdatum ist keine Doppelung (Nummer im nächsten Jahr wieder vergeben)', () => {
  const others = [{ file: 'andere.pdf', vendor: 'Stadt Musterstadt', invoiceNumber: 'R-1', invoiceDate: '2025-02-15', originalName: 'alt.pdf' }]
  assert.equal(eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' }, {}, { otherInvoices: others }).level, 'gruen')
  // ohne Datum an der anderen zählt die Nummer allein
  assert.equal(eInvoiceView({ source: 'e-rechnung', invoiceNumber: 'R-1' }, {}, { otherInvoices: [{ ...others[0], invoiceDate: null }] }).level, 'rot')
})

test('Entwurf einer KI-Zeile (#801): ein gemerkter Schlüssel nach Geräten bringt die Art der Geräte mit', () => {
  const built = costItemBody(lineDraft(fieldsOf('Wartung RWM', 'Sonstige Betriebskosten', 4000, 'devices', ALLOC({ key: 'devices', deviceKind: 'smokeAlarm' })), { vendor: 'Firma', invoiceFile: 'r.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  if (!('body' in built)) return assert.fail(built.error)
  assert.equal(built.body.deviceKind, 'smokeAlarm')
  const ohne = costItemBody(lineDraft(fieldsOf('Wartung RWM', 'Sonstige Betriebskosten', 4000, 'devices', null), { vendor: 'Firma', invoiceFile: 'r.pdf' }, UNITS3), UNITS3, calendarPeriod(2026))
  assert.match('error' in ohne ? ohne.error : '', /Art der Geräte/)
})

// #983, #1028: Der Leistungszeitraum aus dem Beleg, beide Tage gültig und in der richtigen Reihenfolge. Liest die
// Auswertung nur einen Beginn, wird er als `serviceStart` mitgeführt; ein Ende allein oder ein ungültiges Ende nicht.
test('Leistungszeitraum aus der Auswertung: beide Tage, sonst nur ein Beginn ohne Ende', () => {
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-01-01', periodEnd: '2026-12-31' }), { serviceFrom: '2026-01-01', serviceTo: '2026-12-31', serviceStart: null })
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-06-01', periodEnd: null }), { serviceFrom: null, serviceTo: null, serviceStart: '2026-06-01' })
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-06-01' }), { serviceFrom: null, serviceTo: null, serviceStart: '2026-06-01' })
  assert.deepEqual(serviceOfExtraction({ periodStart: null, periodEnd: '2026-06-30' }), { serviceFrom: null, serviceTo: null, serviceStart: null })
  // Ein Ende, das nicht passt (vor dem Beginn, kein Tag), macht auch den Beginn zweifelhaft
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-06-01', periodEnd: '2026-05-01' }), { serviceFrom: null, serviceTo: null, serviceStart: null })
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-06-01', periodEnd: '2026-02-30' }), { serviceFrom: null, serviceTo: null, serviceStart: null })
  assert.deepEqual(serviceOfExtraction({ periodStart: '2026-02-30', periodEnd: null }), { serviceFrom: null, serviceTo: null, serviceStart: null })
})
