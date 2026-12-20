// Kleinreparaturklausel (#982): was der Mieter je Reparatur und Jahr trägt (shared/smallRepair.ts). Grenze je Reparatur
// überschritten heißt nichts, auch nicht bis zur Grenze; die Jahresgrenze begrenzt die Summe, der Rest bis zur Grenze
// wird getragen; ohne Jahresgrenze nichts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Payment, SmallRepairClause, Tenancy } from '../../shared/types.ts'
import { readSmallRepairAssignment, smallRepairCommercial, smallRepairCommercialOn, smallRepairOutsideNotes, smallRepairTaxedOn, smallRepairDoubleCount, smallRepairDoubleText, smallRepairClauseNotes, smallRepairIncome, smallRepairPaid, smallRepairYear, smallRepairYearLimit, smallRepairYearRent } from '../../shared/smallRepair.ts'

const tenancy = (smallRepair: SmallRepairClause | undefined, over: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
  ...(smallRepair ? { smallRepair } : {}), ...over,
})
const repair = (id: string, amountCents: number, repairedOn: string): Pick<CostItem, 'id' | 'description' | 'amountCents' | 'smallRepair'> => ({
  id, description: `Reparatur ${id}`, amountCents, smallRepair: { tenancyId: 't1', repairedOn },
})
// #1035: Gezahlt wird im Mietkonto, als Zahlung der Art „Forderung“ für die Reparatur.
const claimPay = (costItemId: string, date: string, amountCents: number, tenancyId = 't1'): Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'> => ({
  tenancyId, date, amountCents, designatedClaim: `kleinreparatur:${costItemId}`,
})
const paidBy = (items: readonly Pick<CostItem, 'id' | 'smallRepair'>[], ...pays: Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'>[]) => ({ paid: smallRepairPaid(items, pays) })

test('Kleinreparatur: unter beiden Grenzen trägt der Mieter die Rechnung', () => {
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 8000, '2026-03-01')], 2026)
  assert.equal(y.lines[0]?.tenantCents, 8000)
  assert.equal(y.lines[0]?.reason, 'full')
  assert.equal(y.chargedCents, 8000)
  assert.equal(y.remainingCents, 22000)
  assert.equal(y.openCents, 8000)
})

test('Kleinreparatur: über der Grenze je Reparatur trägt der Mieter nichts, auch nicht bis zur Grenze', () => {
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 10001, '2026-03-01')], 2026)
  assert.equal(y.lines[0]?.tenantCents, 0)
  assert.equal(y.lines[0]?.reason, 'overPerRepair')
  assert.equal(y.chargedCents, 0)
  assert.equal(y.remainingCents, 30000, 'zählt nicht gegen die Jahresgrenze')
  // Genau auf der Grenze trägt er sie.
  assert.equal(smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', 10000, '2026-03-01')], 2026).lines[0]?.tenantCents, 10000)
})

test('Kleinreparatur: die Jahresgrenze begrenzt in der Reihenfolge der Reparaturen, der Rest bis zur Grenze wird getragen', () => {
  const items = [repair('c', 9000, '2026-09-01'), repair('a', 9000, '2026-02-01'), repair('b', 9000, '2026-05-01'), repair('d', 9000, '2026-11-01')]
  const y = smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 20000 }), items, 2026)
  assert.deepEqual(y.lines.map((l) => [l.costItemId, l.tenantCents, l.reason]), [
    ['a', 9000, 'full'], ['b', 9000, 'full'], ['c', 2000, 'yearCapPartial'], ['d', 0, 'yearCapReached'],
  ])
  assert.equal(y.chargedCents, 20000)
  assert.equal(y.remainingCents, 0)
})

test('Kleinreparatur: jedes Kalenderjahr hat seine eigene Grenze', () => {
  const items = [repair('a', 9000, '2025-12-31'), repair('b', 9000, '2026-01-01')]
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  assert.equal(smallRepairYear(t, items, 2025).chargedCents, 9000)
  assert.equal(smallRepairYear(t, items, 2026).chargedCents, 9000)
})

test('Kleinreparatur: ohne Jahresgrenze und ohne Klausel trägt der Mieter nichts; eine Gutschrift nie', () => {
  const noCap = smallRepairYear(tenancy({ perRepairCents: 10000 }), [repair('a', 5000, '2026-03-01')], 2026)
  assert.equal(noCap.lines[0]?.reason, 'noYearCap')
  assert.equal(noCap.lines[0]?.tenantCents, 0)
  assert.equal(noCap.yearLimitCents, null)
  assert.equal(noCap.remainingCents, null)
  assert.equal(smallRepairYear(tenancy(undefined), [repair('a', 5000, '2026-03-01')], 2026).lines[0]?.reason, 'noClause')
  assert.equal(smallRepairYear(tenancy({ perRepairCents: 10000, yearCents: 30000 }), [repair('a', -5000, '2026-03-01')], 2026).lines[0]?.reason, 'credit')
})

test('Kleinreparatur: Anteil der Jahresmiete nach Kaltmiete oder samt Vorauszahlungen, im Jahr des Einzugs nur die Monate mit Mietverhältnis', () => {
  const t = tenancy({ perRepairCents: 10000, yearPercentTenths: 80 })
  assert.equal(smallRepairYearRent(t, 'cold', 2026), 720000)
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80 }, 2026).limitCents, 57600, '8 % von 7.200 €')
  assert.equal(smallRepairYearRent(t, 'gross', 2026), 960000)
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80, yearBasis: 'gross' }, 2026).limitCents, 76800)
  // Beides im Vertrag: der kleinere Wert gilt.
  assert.equal(smallRepairYearLimit(t, { perRepairCents: 10000, yearPercentTenths: 80, yearCents: 30000 }, 2026).limitCents, 30000)
  // Einzug am 01.07.: sechs Monate Kaltmiete.
  const late = tenancy({ perRepairCents: 10000, yearPercentTenths: 80 }, { start: '2026-07-01' })
  assert.equal(smallRepairYearRent(late, 'cold', 2026), 360000)
})

test('Kleinreparatur: bezahlt und offen, Anteil je Position', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 })
  const items = [repair('a', 8000, '2026-02-01'), repair('b', 6000, '2026-04-01'), { id: 'x', description: 'fremd', amountCents: 5000 }]
  const y = smallRepairYear(t, items, 2026, paidBy(items, claimPay('a', '2026-03-01', 8000)))
  assert.equal(y.paidCents, 8000)
  assert.equal(y.openCents, 6000)
  assert.equal(y.lines.length, 2, 'nur zugeordnete Positionen')
  assert.equal(y.lines.find((l) => l.costItemId === 'b')?.tenantCents, 6000)
})

test('Kleinreparatur: Warnungen nennen Fundstellen; ohne Jahresgrenze unwirksam, hohe Grenzen strittig', () => {
  assert.deepEqual(smallRepairClauseNotes({ perRepairCents: 10000, yearCents: 30000 }), [], 'übliche Klausel ohne Warnung')
  assert.deepEqual(smallRepairClauseNotes({ perRepairCents: 7500, yearPercentTenths: 60, yearBasis: 'cold' }), [])
  const [ohne] = smallRepairClauseNotes({ perRepairCents: 10000 })
  assert.match(ohne ?? '', /unwirksam \(BGH VIII ZR 91\/88/)
  // Durchsicht M3: 8 % der Jahresmiete ist gehalten worden, gewarnt wird erst darüber; nur gelesene Fundstellen.
  assert.deepEqual(smallRepairClauseNotes({ perRepairCents: 10000, yearPercentTenths: 80, yearBasis: 'cold' }), [])
  const hoch = smallRepairClauseNotes({ perRepairCents: 15000, yearPercentTenths: 90, yearBasis: 'cold' })
  assert.equal(hoch.length, 2)
  assert.match(hoch[0] ?? '', /150,00 €.*AG Neukölln 10 C 332\/12.*AG Bingen 25 C 19\/13/)
  assert.match(hoch[1] ?? '', /9 %.*Eine gesicherte Obergrenze gibt es nicht; Gerichte haben bis 8 % der Jahresmiete gehalten/)
  assert.match(hoch[1] ?? '', /AG Würzburg 13 C 670\/10/)
  for (const n of [...hoch, ohne ?? '']) {
    assert.doesNotMatch(n, /Stuttgart|Schöneberg|Berlin-Mitte|Lichtenberg|Braunschweig/)
    // Durchsicht S1: Die Rechtsprechung betrifft vorformulierte Verträge.
    assert.match(n, /in einem vorformulierten Mietvertrag; eine einzeln ausgehandelte Vereinbarung kann anders zu beurteilen sein/)
  }
})

test('Kleinreparatur: Einnahme nur mit Zahlungstag im Jahr und nur der Anteil des Mieters', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 15000 })
  const pays = [claimPay('a', '2026-02-20', 9000), claimPay('b', '2026-06-01', 6000), claimPay('z', '2025-12-30', 4000)]
  assert.equal(smallRepairIncome([t], pays, 2026), 9000 + 6000, 'b nur bis zur Jahresgrenze, c ohne Zahlung')
  assert.equal(smallRepairIncome([t], pays, 2025), 4000)
  // Nur die Mietverhältnisse des Bestands (Schnappschuss eines Objekts).
  assert.equal(smallRepairIncome([t], [claimPay('a', '2026-02-20', 9000, 't9')], 2026), 0)
  // Eine Forderung anderer Art (#900) zählt hier nicht.
  assert.equal(smallRepairIncome([t], [{ tenancyId: 't1', date: '2026-02-20', amountCents: 500, designatedClaim: 'forderung:f1' }], 2026), 0)
})

test('Kleinreparatur (Durchsicht M1): Die Steuer nimmt den gezahlten Betrag, auch wenn sich der Anteil später verschiebt', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  const a = repair('a', 8000, '2026-06-01')
  const payA = claimPay('a', '2026-06-20', 8000)
  assert.equal(smallRepairIncome([t], [payA], 2026), 8000)
  // Eine früher im Jahr erledigte Reparatur kommt nachträglich dazu: Der gerechnete Anteil von a sinkt auf 2.000 €,
  // zugeflossen sind aber 80 €.
  const b = repair('b', 8000, '2026-03-01')
  assert.equal(smallRepairIncome([t], [payA], 2026), 8000)
  const line = smallRepairYear(t, [a, b], 2026, paidBy([a, b], payA)).lines.find((l) => l.costItemId === 'a') ?? assert.fail('Zeile a fehlt')
  assert.equal(line.tenantCents, 2000)
  assert.equal(line.paidCents, 8000)
  assert.equal(line.paidDiffers, true, 'Hinweis: gezahlt weicht vom Anteil ab')
  // Teilzahlung: Nur der gezahlte Betrag ist Einnahme, der Rest ist offen.
  const teil = repair('c', 8000, '2026-03-01')
  const y = smallRepairYear(t, [teil], 2026, paidBy([teil], claimPay('c', '2026-04-01', 3000)))
  assert.equal(smallRepairIncome([t], [claimPay('c', '2026-04-01', 3000)], 2026), 3000)
  assert.equal(y.paidCents, 3000)
  assert.equal(y.openCents, 5000)
  assert.equal(y.lines[0]?.paidDiffers, true)
  const d = repair('d', 8000, '2026-03-01')
  // Zwei Raten zusammen: Summe und Tag der letzten.
  const whole = smallRepairYear(t, [d], 2026, paidBy([d], claimPay('d', '2026-05-01', 3000), claimPay('d', '2026-04-01', 5000))).lines[0]
  assert.equal(whole?.paidDiffers, false)
  assert.equal(whole?.paidCents, 8000)
  assert.equal(whole?.paidOn, '2026-05-01')
  // Die Zahlung eines anderen Mieters ist keine Erstattung dieser Reparatur.
  assert.equal(smallRepairYear(t, [d], 2026, paidBy([d], claimPay('d', '2026-04-01', 8000, 't2'))).lines[0]?.paidCents, null)
})

test('Kleinreparatur (#1035): Die Zuordnung nimmt keine Zahlung mehr an, die gehört ins Mietkonto', () => {
  assert.deepEqual(readSmallRepairAssignment({ tenancyId: 't1', repairedOn: '2026-03-01' }), { assignment: { tenancyId: 't1', repairedOn: '2026-03-01' } })
  assert.deepEqual(readSmallRepairAssignment({ tenancyId: 't1', repairedOn: '2026-03-01', paidOn: null, paidCents: null }), { assignment: { tenancyId: 't1', repairedOn: '2026-03-01' } }, 'leere Felder eines älteren Tabs')
  for (const body of [{ paidOn: '2026-03-20', paidCents: 5000 }, { paidOn: '2026-03-20' }, { paidCents: 5000 }]) {
    const r = readSmallRepairAssignment({ tenancyId: 't1', repairedOn: '2026-03-01', ...body })
    assert.ok('problem' in r, JSON.stringify(body))
    assert.match(r.problem, /im Mietkonto als Zahlung der Art „Forderung“/)
  }
})

test('Kleinreparatur (Durchsicht, KANN): am selben Tag zählt die kleinere Rechnung zuerst, wie in der Vorschau vor dem Speichern', () => {
  // Die Kennung einer neuen Position steht vor dem Speichern nicht fest; der Betrag schon.
  const t = tenancy({ perRepairCents: 10000, yearCents: 10000 })
  const y = smallRepairYear(t, [repair('a', 9000, '2026-03-01'), repair('z', 5000, '2026-03-01')], 2026)
  assert.deepEqual(y.lines.map((l) => [l.costItemId, l.tenantCents]), [['z', 5000], ['a', 5000]])
})

test('Kleinreparatur (Durchsicht M2): Verdacht auf Doppelzählung bei einer Mietzahlung gleicher Höhe bis 14 Tage um die Zahlung', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 })
  const items = [repair('a', 8000, '2026-03-01'), repair('b', 6000, '2026-04-01')]
  const y = smallRepairYear(t, items, 2026, paidBy(items, claimPay('a', '2026-03-20', 8000)))
  const pay = (id: string, date: string, amountCents: number, over: { tenancyId?: string; kind?: 'rent' | 'settlement' } = {}) =>
    ({ id, tenancyId: over.tenancyId ?? 't1', date, amountCents, kind: over.kind ?? 'rent' as const })
  const found = smallRepairDoubleCount(y, [
    pay('rent-03', '2026-03-03', 80000), pay('rent-04', '2026-04-02', 80000), // die Miete beider Monate, wie geschuldet
    pay('p1', '2026-04-03', 8000), // 14 Tage danach und im April mehr eingegangen als geschuldet: Verdacht
    pay('p2', '2026-04-04', 8000), // 15 Tage: nein
    pay('p3', '2026-03-20', 8001), // anderer Betrag
    pay('p4', '2026-03-20', 8000, { tenancyId: 't2' }), // anderes Mietverhältnis
    pay('p5', '2026-03-20', 8000, { kind: 'settlement' }), // keine Mietzahlung
    pay('p6', '2026-03-06', 6000), // b ist nicht bezahlt
  ], t)
  assert.deepEqual(found, [{ costItemId: 'a', paymentId: 'p1', date: '2026-04-03', amountCents: 8000 }])
  const text = smallRepairDoubleText(found[0] ?? assert.fail('kein Verdacht'))
  assert.match(text, /03\.04\.2026/)
  assert.match(text, /Mietkonto/)
  assert.match(text, /doppelt/)
  // Gegenprüfung, Soll 2: kein Rat zum Löschen, sondern prüfen und nicht als Miete zuordnen.
  assert.doesNotMatch(text, /lösch/)
  assert.match(text, /prüfen Sie, ob diese Zahlung die Erstattung ist; dann ordnen Sie sie im Mietkonto nicht als Miete zu/)
})

// Gegenprüfung, Soll 2: Eine regelmäßige Miete in Höhe der Erstattung (Garage 80 €) ist kein Verdacht. Gewarnt wird nur,
// wenn im Monat der Mietzahlung mehr Miete einging als geschuldet.
test('Kleinreparatur (Gegenprüfung): Verdacht auf Doppelzählung nur bei Überzahlung im Monat', () => {
  const pay = (id: string, date: string, amountCents: number) => ({ id, tenancyId: 't1', date, amountCents, kind: 'rent' as const })
  const garage = tenancy({ perRepairCents: 10000, yearCents: 30000 }, { baseRents: [{ from: '2024-01', monthlyCents: 8000 }], prepayments: [] })
  const ga = repair('a', 8000, '2026-03-01')
  const y = smallRepairYear(garage, [ga], 2026, paidBy([ga], claimPay('a', '2026-03-20', 8000)))
  assert.deepEqual(smallRepairDoubleCount(y, [pay('m3', '2026-03-03', 8000), pay('m4', '2026-04-02', 8000)], garage), [], 'Garagenmiete wie geschuldet')
  // Dieselbe Überweisung zusätzlich als Miete gebucht: Im März gingen 160 € ein, geschuldet waren 80 €.
  assert.deepEqual(
    smallRepairDoubleCount(y, [pay('m3', '2026-03-03', 8000), pay('x', '2026-03-21', 8000), pay('m4', '2026-04-02', 8000)], garage).map((d) => d.paymentId),
    ['x'],
  )
})

// #1035 K4: In Raten gezahlt trifft eine Mietzahlung in Höhe einer einzelnen Rate, nicht nur der Summe.
test('Kleinreparatur (#1035, K4): Verdacht auf Doppelzählung auch bei einer Teilzahlung', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 })
  const items = [repair('a', 8000, '2026-03-01')]
  const rates = [claimPay('a', '2026-03-10', 3000), claimPay('a', '2026-04-20', 5000)]
  const y = smallRepairYear(t, items, 2026, paidBy(items, ...rates))
  const pay = (id: string, date: string, amountCents: number) => ({ id, tenancyId: 't1', date, amountCents, kind: 'rent' as const })
  const rents = [pay('rent-03', '2026-03-03', 80000), pay('x', '2026-03-11', 3000), pay('rent-04', '2026-04-02', 80000)]
  assert.deepEqual(smallRepairDoubleCount(y, rents, t, rates), [{ costItemId: 'a', paymentId: 'x', date: '2026-03-11', amountCents: 3000 }])
})

test('Kleinreparatur (Durchsicht S1): bei Gewerbe nach dem Vertrag, ohne „unwirksam“ und ohne 0 €, nur ein Hinweis', () => {
  const t = tenancy({ perRepairCents: 10000 })
  const items = [repair('a', 8000, '2026-03-01'), repair('b', 9000, '2026-04-01'), repair('c', 12000, '2026-05-01')]
  const y = smallRepairYear(t, items, 2026, { commercialOn: () => true })
  assert.deepEqual(y.lines.map((l) => [l.costItemId, l.tenantCents, l.reason]), [['a', 8000, 'commercial'], ['b', 9000, 'commercial'], ['c', 0, 'overPerRepair']])
  assert.equal(y.chargedCents, 17000)
  const notes = smallRepairClauseNotes({ perRepairCents: 15000 }, { commercial: true })
  assert.equal(notes.length, 1)
  assert.match(notes[0] ?? '', /Wohnraum/)
  assert.doesNotMatch(notes[0] ?? '', /unwirksam/)
  // Gewerbe heißt: Einheit irgendwann im Mietverhältnis Gewerbe, oder Umsatzsteuer mit Option.
  const wohnung = { kind: 'wohnung' as const }
  assert.equal(smallRepairCommercial(tenancy(undefined), wohnung), false)
  assert.equal(smallRepairCommercial(tenancy(undefined), { kind: 'gewerbe' as const }), true)
  // Wie überall in Mietfuchs (`isNonResidential`): auch Stellplatz und Lager sind kein Wohnraum.
  assert.equal(smallRepairCommercial(tenancy(undefined), { kind: 'stellplatz' as const }), true)
  assert.equal(smallRepairCommercial(tenancy(undefined), { kind: 'lager' as const }), true)
  assert.equal(smallRepairCommercial(tenancy(undefined), { kind: 'wohnung' as const, kindChanges: [{ from: '2025-06-01', kind: 'gewerbe' as const }] }), true)
  assert.equal(smallRepairCommercial(tenancy(undefined, { vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null }] }), wohnung), true)
})

test('Kleinreparatur (Durchsicht S2): mit Vorsteuerabzug zählt der Nettobetrag; mit Option der Hinweis auf das steuerpflichtige Entgelt', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 }, { vat: [{ from: '2026-01', treatment: 'opted', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null }] })
  const brutto = { id: 'a', description: 'Hahn', amountCents: 11900, inputVatCents: 1900, smallRepair: { tenancyId: 't1', repairedOn: '2026-03-01' } }
  const y = smallRepairYear(t, [brutto], 2026)
  assert.equal(y.lines[0]?.reason, 'full', 'netto 100 € liegt nicht über der Grenze')
  assert.equal(y.lines[0]?.tenantCents, 10000)
  assert.equal(y.lines[0]?.amountCents, 10000, 'die Zeile nennt den Betrag, an dem gemessen wird')
  const ohneVorsteuer = smallRepairYear(t, [{ ...brutto, inputVatCents: null }], 2026)
  assert.equal(ohneVorsteuer.lines[0]?.reason, 'overPerRepair', 'ohne Vorsteuerabzug zählt der Bruttobetrag')
  const opted = smallRepairClauseNotes({ perRepairCents: 10000, yearCents: 30000 }, { commercial: true, opted: true })
  assert.ok(opted.some((n) => /Teil des steuerpflichtigen Entgelts/.test(n)))
})

// Gegenprüfung, Muss zu S2: Die Steuer an der Position füllt das Formular, sobald irgendein Mietverhältnis im Objekt
// optiert hat. Netto zählt nur, wenn das zugeordnete Mietverhältnis am Tag der Reparatur steuerpflichtig vermietet ist;
// für eine steuerfreie Wohnung gibt es keine Vorsteuer (§ 15 Abs. 2 Satz 1 Nr. 1 UStG), sie trägt den Bruttobetrag.
test('Kleinreparatur (Gegenprüfung S2): netto nur, wenn das zugeordnete Mietverhältnis am Tag der Reparatur optiert ist', () => {
  const step = (from: string, treatment: 'opted' | 'exempt' | 'parking') => ({ from, treatment, onTop: 'yes' as const, optedAreaM2: null, endReason: null, consentOn: null })
  const clause = { perRepairCents: 10000, yearCents: 30000 }
  const item = { id: 'a', description: 'Hahn', amountCents: 11000, inputVatCents: 1756, smallRepair: { tenancyId: 't1', repairedOn: '2026-03-10' } }
  // Wohnung EG ohne Option, der Laden im Haus hat optiert: 110,00 € brutto liegt über 100 €.
  const wohnung = smallRepairYear(tenancy(clause), [item], 2026)
  assert.deepEqual([wohnung.lines[0]?.tenantCents, wohnung.lines[0]?.reason, wohnung.lines[0]?.amountCents], [0, 'overPerRepair', 11000])
  // Dasselbe Mietverhältnis optiert ab 2026-01: netto 92,44 €.
  const laden = smallRepairYear(tenancy(clause, { vat: [step('2026-01', 'opted')] }), [item], 2026)
  assert.deepEqual([laden.lines[0]?.tenantCents, laden.lines[0]?.reason], [9244, 'full'])
  // Option erst ab April: am 10.03. brutto.
  const spaeter = smallRepairYear(tenancy(clause, { vat: [step('2026-04', 'opted')] }), [item], 2026)
  assert.equal(spaeter.lines[0]?.reason, 'overPerRepair')
  // Option endete im Februar (Stufe steuerfrei): brutto.
  assert.equal(smallRepairYear(tenancy(clause, { vat: [step('2025-01', 'opted'), step('2026-02', 'exempt')] }), [item], 2026).lines[0]?.reason, 'overPerRepair')
  // Stellplatz mit Umsatzsteuer ist steuerpflichtig wie die Option.
  assert.equal(smallRepairTaxedOn({ vat: [step('2026-01', 'parking')] }, '2026-03-10'), true)
  assert.equal(smallRepairTaxedOn({ vat: [step('2026-04', 'opted')] }, '2026-03-10'), false)
  assert.equal(smallRepairTaxedOn({}, '2026-03-10'), false)
})

// Gegenprüfung, Kann: Gewerbe am Tag der Reparatur, nicht irgendwann im Mietverhältnis (Umwidmung erst 2030).
test('Kleinreparatur (Gegenprüfung): Gewerbe zählt am Tag der Reparatur', () => {
  const t = tenancy({ perRepairCents: 10000 })
  const unit = { kind: 'wohnung' as const, kindChanges: [{ from: '2030-01-01', kind: 'gewerbe' as const }] }
  assert.equal(smallRepairCommercialOn(t, unit, undefined, '2026-03-01'), false)
  assert.equal(smallRepairCommercialOn(t, unit, undefined, '2030-03-01'), true)
  const y = smallRepairYear(t, [repair('a', 8000, '2026-03-01')], 2026, { commercialOn: (day) => smallRepairCommercialOn(t, unit, undefined, day) })
  assert.equal(y.lines[0]?.reason, 'noYearCap', '2026 ist die Einheit Wohnraum: ohne Jahresgrenze unwirksam')
  const z = smallRepairYear(t, [repair('b', 8000, '2030-03-01')], 2030, { commercialOn: (day) => smallRepairCommercialOn(t, unit, undefined, day) })
  assert.deepEqual([z.lines[0]?.tenantCents, z.lines[0]?.reason], [8000, 'commercial'])
})

// Gegenprüfung, Kann: Wird das Ende des Mietverhältnisses nach der Zuordnung vorgezogen, liegt die Reparatur danach.
test('Kleinreparatur (Gegenprüfung): Hinweis bei einer Reparatur außerhalb des Mietverhältnisses', () => {
  const t = tenancy({ perRepairCents: 10000, yearCents: 30000 }, { end: '2026-02-28' })
  const y = smallRepairYear(t, [repair('a', 8000, '2026-03-10'), repair('b', 5000, '2026-02-01')], 2026)
  const notes = smallRepairOutsideNotes(t, y)
  assert.equal(notes.length, 1)
  assert.match(notes[0] ?? '', /10\.03\.2026.*nach dem Ende des Mietverhältnisses am 28\.02\.2026/)
  assert.deepEqual(smallRepairOutsideNotes({ ...t, end: null }, y), [])
})
