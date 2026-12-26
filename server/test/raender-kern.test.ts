// Ränder im Rechenkern (#1340, #1343): je ein gebauter Fall zu einer Stelle, an der ein kleiner Fehler (ein Tag oder
// Monat daneben, Vergleich mit statt ohne Gleichheit) bisher von keinem Test und keinem Vergleichslauf bemerkt wurde.
// Gefunden mit scripts/kern-fangquote.mjs; die Liste der Stellen und was gleichwertig ist, steht in den Notizen zum
// Umbau. Geschwister: zeit-grenzen-kern.test.ts (Datumsrechnung in shared/).
//
// Jeder Sollwert ist von Hand hergeleitet, der Rechenweg steht am Fall.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview, taxReport, taxReportFor, type ComputedSettlement, type ConsumptionOverviewRow } from '../src/calc.ts'
import { coverageOf, variableShare } from '../src/fuel.ts'
import { annualFactors } from '../src/prepaymentSuggestion.ts'
import { costDays } from '../src/ownedWindow.ts'
import { snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotMeter, type SnapshotPayment, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod, periodContaining, periodKey, periodOfKey, periodOfService, periodsBetween, periodsOfService, previousPeriod, resolvePeriodParam, settlementDeadline } from '../../shared/period.ts'
import type { DegreeDayTable } from '../../shared/law/heizkostenv.ts'
import type { TaxReceived } from '../../shared/types.ts'
import type { TaxSource } from '../testing/taxStock.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import { periodKeyRefusal, stricterOnUnreadableDay, type Outcome } from '../testing/kernelMutate.ts'

const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: `Wohnung ${id.toUpperCase()}`, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, start = '2020-01-01', end: string | null = null, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const grundsteuer: SnapshotCostItem = { id: 'gs', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 120000, key: 'area' }
const noticesOf = (s: ComputedSettlement, code: string) => s.notices.filter((n) => n.code === code)
let seq = 0
const pay = (tenancyId: string, date: string, amountCents: number): SnapshotPayment => ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId, date, amountCents, kind: 'rent' })
const monthly = (tenancyId: string, year: number, months: number, amountCents: number, day = '03'): SnapshotPayment[] =>
  Array.from({ length: months }, (_, i) => pay(tenancyId, `${year}-${String(i + 1).padStart(2, '0')}-${day}`, amountCents))

// ---------- Zähler-Übersicht: Wann schließt ein neu angelegter Zähler an seinen Vorgänger an? (calc.ts, `follows`) ----------

test('Übersicht: Ein neuer Zähler schließt bis zum 14. Tag nach der letzten Ablesung des alten an, am 15. nicht mehr', () => {
  const meter = (id: string): SnapshotMeter => ({ id, unitId: 'a', type: 'kaltwasser', name: id })
  const rows = (firstOfNew: string): ConsumptionOverviewRow[] => {
    const readings: SnapshotReading[] = [
      { meterId: 'alt', date: '2024-12-31', value: 900 }, { meterId: 'alt', date: '2025-06-30', value: 950 },
      { meterId: 'neu', date: firstOfNew, value: 0 }, { meterId: 'neu', date: '2025-12-31', value: 30 },
    ]
    return consumptionOverview(snapshotOf(source({ units: [unit('a')], tenancies: [tenancy('t-a', 'a')], meters: [meter('alt'), meter('neu')], readings }), 2025), { asOf: '2026-03-01' })
  }
  const covered = (firstOfNew: string): boolean | undefined => rows(firstOfNew).find((r) => r.meterId === 'alt')?.periodCovered
  // Letzte Ablesung des alten am 30.06.2025; 14 Tage danach ist der 14.07.2025. Bis dahin ist der neue der Nachfolger,
  // und der alte endet mit seiner letzten Ablesung: gedeckt.
  assert.equal(covered('2025-07-14'), true)
  // Am 15.07. ist es ein zweiter Zähler neben dem ersten; dem alten fehlt der Endstand.
  assert.equal(covered('2025-07-15'), false)
})

// ---------- Rückstand: ab dem Ersten des übernächsten Monats ohne Rechnung fällig (calc.ts, `monthIsArrears`) ----------

test('Hinweis prepayment.arrears: bis zum Letzten des Folgemonats wird die Fälligkeit gerechnet und die Fristregel genannt, ab dem Ersten des übernächsten nicht mehr', () => {
  // 600 € Kaltmiete und 200 € Vorauszahlung, Auszug zum 31.10.2026; Januar bis September bezahlt, der Oktober offen.
  const t = tenancy('t', 'a', '2026-01-01', '2026-10-31', { tenantName: 'Mieter', prepayments: [{ from: '2020-01', monthlyCents: 20000 }], baseRents: [{ from: '2020-01', monthlyCents: 60000 }] })
  const src = source({
    units: [unit('a'), unit('b')], tenancies: [t], payments: monthly('t', 2026, 9, 80000, '02'),
    costItems: [{ id: 'g', period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 73056, key: 'area' }],
  })
  const s: Snapshot = { ...snapshotOf(src, 2026), property: { kind: 'mfh', cableBuiltBeforeDec2021: null, state: 'NW' } }
  const run = (asOf: string) => computeSettlement(s, { asOf, holidaysChecked: () => true })
  const dueRule = (asOf: string): boolean => (run(asOf).legalBasis?.values ?? []).some((v) => v.id === 'bgb.transfer-execution-days')
  // Der Oktober ist an beiden Tagen Rückstand: 200 € Vorauszahlung fehlen.
  for (const asOf of ['2026-11-30', '2026-12-01']) assert.match(noticesOf(run(asOf), 'prepayment.arrears')[0]?.text ?? '', /sind 200,00 € nicht gezahlt/, asOf)
  // Übernächster Monat nach dem Oktober ist der Dezember. Am 30.11. liegt der Oktober noch „um den Stichtag“: Seine
  // Fälligkeit wird gerechnet, die Fristregel gehört zu den Rechtswerten der Abrechnung.
  assert.equal(dueRule('2026-11-30'), true)
  // Ab dem 01.12. ist er ohne Rechnung fällig; ein Hinweis allein aus älteren Monaten nennt keine Fristregel.
  assert.equal(dueRule('2026-12-01'), false)
})

// ---------- Steuer, Zufluss (calc.ts, `receivedIncome` und `possibleDepositsOf`) ----------

// 600 € Kaltmiete und 200 € Vorauszahlung.
const taxTenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
  ...over,
})
const taxSource = (tenancies: SnapshotTenancy[], payments: SnapshotPayment[]): TaxSource => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: { startMonth: 1, changes: [] } }],
  units: [
    { id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
    { id: 'og', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true },
  ],
  tenancies, costItems: [], meters: [], readings: [], payments, closedSettlements: [],
}) as TaxSource
const received = (s: TaxSource, year: number): TaxReceived => taxReportFor(s, 'objekt-1', year).income.received ?? assert.fail('received fehlt')
const lines = (x: TaxReceived): number => x.rentCents + x.allocationsCents + x.formerYearsCents

test('Zehn-Tage-Regel: Am selben Tag wird die Rücknahme vor der Zahlung gebucht, sie nimmt also nie eine Zahlung ihres eigenen Tages zurück', () => {
  // 2025 voll bezahlt (12 × 800 €, je am Dritten). Am 31.12.2025 gehen 800 € ein und 800 € zurück. Die Rücknahme
  // kommt zuerst (rentAllocation.ts): Sie nimmt die Dezembermiete vom 03.12. zurück, die Zahlung tilgt danach wieder
  // den Dezember. Für den Januar 2026 ist nichts gezahlt, nichts wandert über den Jahreswechsel: 2025 bleiben
  // 12 × 800 € = 9.600 €, 2026 nichts.
  // Darauf ruht, dass das Fenster der Rücknahme vor dem Jahreswechsel am 30.12. oder am 31.12. enden kann, ohne dass
  // sich etwas ändert: Eine Rücknahme bis zum 31.12. gilt immer einer Zahlung von spätestens dem 30.12.
  const s = taxSource([taxTenancy('t', 'eg')], [...monthly('t', 2025, 12, 80000), pay('t', '2025-12-31', 80000), pay('t', '2025-12-31', -80000)])
  assert.equal(lines(received(s, 2025)), 960000)
  assert.equal(received(s, 2025).turnOfYear.forwardCents, 0)
  assert.equal(lines(received(s, 2026)), 0)
  assert.equal(received(s, 2026).turnOfYear.fromPreviousCents, 0)
  // Am Vortag gezahlt und am 31.12. zurückgenommen: beides für den Januar, beides in der kurzen Zeit, beides wandert.
  const moved = taxSource([taxTenancy('t', 'eg')], [...monthly('t', 2025, 12, 80000), pay('t', '2025-12-30', 80000), pay('t', '2025-12-31', -80000)])
  assert.equal(lines(received(moved, 2025)), 960000)
  assert.equal(lines(received(moved, 2026)), 0)
})

test('Angehörige: Berührt das Mietverhältnis das Jahr mit einem einzigen Tag, wird im Jahr gemessen, nicht über seine Dauer', () => {
  // Vermietet an eine Angehörige bis zum 01.01.2025, seit diesem Tag wohnt niemand mehr dort (0 Personen). Am 02.01.2025
  // geht die Dezembermiete ein. 2025 besteht das Mietverhältnis an einem Tag, an dem niemand wohnt: nicht zu Wohnzwecken
  // an Angehörige vermietet. Über die ganze Dauer gemessen (2024 bewohnt) wäre es das.
  const t = taxTenancy('t', 'eg', { relative: true, end: '2025-01-01', personHistory: [{ from: '2024-01-01', persons: 1 }, { from: '2025-01-01', persons: 0 }] })
  const s = taxSource([t], [...monthly('t', 2024, 11, 80000), pay('t', '2025-01-02', 80000)])
  const x = received(s, 2025)
  assert.equal(x.byTenancy.find((b) => b.tenancyId === 't')?.relative, false)
  assert.equal(x.relatives.rentCents + x.relatives.allocationsCents, 0)
  // Gegenprobe: Wohnt sie bis zum Schluss dort, zählt derselbe eine Tag.
  const lived = taxSource([{ ...t, personHistory: [{ from: '2024-01-01', persons: 1 }] }], [...monthly('t', 2024, 11, 80000), pay('t', '2025-01-02', 80000)])
  assert.equal(received(lived, 2025).byTenancy.find((b) => b.tenancyId === 't')?.relative, true)
})

test('Kaution als Miete erfasst? Bei Einzug mitten im Monat ist der Folgemonat der erste volle, nicht der übernächste', () => {
  // Beginn am 15.02.2025, Staffel: 600 € Kaltmiete, ab April 650 €; dazu 200 € Vorauszahlung. Kaution 800 €.
  // Erster voller Monat ist der März mit einem Soll von 800 €: Eine Zahlung von 800 € am 03.03. ist von der Märzmiete
  // nicht zu unterscheiden, kein Hinweis. (Das Soll des April wäre 850 €.)
  const staffel = taxTenancy('t', 'eg', {
    start: '2025-02-15', personHistory: [{ from: '2025-02-15', persons: 1 }], depositCents: 80000,
    prepayments: [{ from: '2025-02', monthlyCents: 20000 }], baseRents: [{ from: '2025-02', monthlyCents: 60000 }, { from: '2025-04', monthlyCents: 65000 }],
  })
  const nachbarin = taxTenancy('n', 'og', { start: '2025-01-01', personHistory: [{ from: '2025-01-01', persons: 1 }] })
  assert.deepEqual(received(taxSource([staffel, nachbarin], [pay('n', '2025-01-03', 80000), pay('t', '2025-03-03', 80000)]), 2025).possibleDeposits, [])
  // Beginn am 31.01.2025, Kaution 1.800 €, bis dahin nichts gezahlt. Die Zahlung von 1.800 € am 02.03. tilgt den
  // anteiligen Januar und den vollen Februar (800 €), einen Monat vor dem ihres Datums: eine Nachzahlung, kein Hinweis.
  const spaet = taxTenancy('t', 'eg', {
    start: '2025-01-31', personHistory: [{ from: '2025-01-31', persons: 1 }], depositCents: 180000,
    prepayments: [{ from: '2025-01', monthlyCents: 20000 }], baseRents: [{ from: '2025-01', monthlyCents: 60000 }],
  })
  assert.deepEqual(received(taxSource([spaet, nachbarin], [pay('n', '2025-01-03', 80000), pay('t', '2025-03-02', 180000)]), 2025).possibleDeposits, [])
})

test('Steuer: Ein Mietverhältnis, das die selbstgenutzte Wohnung im Jahr nur einen Tag berührt, wird gemeldet', () => {
  const own: SnapshotUnit = { id: 'eg', name: 'eg', areaM2: 80, participates: false, selfUsed: true, selfPersons: 2 }
  const changed = (start: string, end: string | null): boolean => taxReport(snapshotOf(source({
    units: [own, unit('og')], tenancies: [tenancy('t', 'og'), tenancy('vorher', 'eg', start, end)],
    costItems: [{ id: 'gs', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area' }],
  }), 2025)).selfUseChangedInYear
  // Auszug am 01.01.2025: ein Tag im Jahr. Auszug am 31.12.2024: keiner.
  assert.equal(changed('2020-01-01', '2025-01-01'), true)
  assert.equal(changed('2020-01-01', '2024-12-31'), false)
  // Einzug am 31.12.2025: ein Tag im Jahr. Einzug am 01.01.2026: keiner.
  assert.equal(changed('2025-12-31', null), true)
  assert.equal(changed('2026-01-01', null), false)
})

// ---------- Abrechnung (calc.ts, `computeSettlement`) ----------

test('Nutzungswechsel: Ein einziger Tag eines Mietverhältnisses in der Zeit der Eigennutzung wird gemeldet', () => {
  // Wohnung b: bis 30.06.2025 vermietet, danach selbstgenutzt. Das Mietverhältnis beginnt am 31.12.2025: ein Tag im
  // Zeitraum, und der liegt in der Eigennutzung.
  const s = computeSettlement(snapshotOf(source({
    units: [unit('a'), unit('b', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-12-31')],
    costItems: [{ ...grundsteuer, amountCents: 100000 }],
  }), 2025))
  const n = noticesOf(s, 'usage.tenancy-conflict')[0] ?? assert.fail('Hinweis fehlt')
  assert.match(n.text, /t-b/)
  assert.match(n.text, /an 1 Tag in einer Zeit/)
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-b' })
})

test('Überschneidung an einem einzigen Tag, der zugleich der einzige Tag des ersten Mietverhältnisses im Jahr ist: beide Lesarten ergeben denselben Mehrbetrag', () => {
  // Zwei Wohnungen zu je 50 m², 1.200 € Grundsteuer nach Fläche. Wohnung A: Xaver bis 01.01.2025, Yvonne ab 01.01.2025.
  // Doppelt belegt ist der 01.01.: 1.200 € × 50/100 × 1/365 = 1,6438 € → 1,64 €, gleich, wessen Datum falsch ist
  // (Xaver: sein ganzer Anteil, 1 von 1 Tag; Yvonne: 1 von 365 Tagen ihres Anteils von 600 €).
  const s = computeSettlement(snapshotOf(source({
    units: [unit('A'), unit('B')],
    tenancies: [
      tenancy('x', 'A', '2023-01-01', '2025-01-01', { tenantName: 'Xaver' }), tenancy('y', 'A', '2025-01-01', null, { tenantName: 'Yvonne' }),
      tenancy('z', 'B', '2020-01-01', null, { tenantName: 'Zora' }),
    ],
    costItems: [grundsteuer],
  }), 2025))
  assert.equal(Math.round(120000 * (50 / 100) * (1 / 365)), 164)
  const [n, ...more] = noticesOf(s, 'tenancy.overlap')
  assert.equal(more.length, 0)
  assert.match(n?.text ?? '', /Für diese Zeit wird beiden der volle Anteil berechnet: Die Mieter dieser Wohnung tragen .* zusammen 1,64 € mehr/)
  assert.doesNotMatch(n?.text ?? '', /hängt davon ab/)
  assert.equal(s.landlord.rows[0]?.landlordParts?.find((p) => p.reason === 'vacancy')?.cents, -164)
})

test('„Nur Heizung“ nach Gradtagen: Eine Position der Gemeinschaft teilt bei einem Wechsel nach drinnen trotzdem nach Tagen', () => {
  // Anlage mit freien Schlüsseln, Wechsel nach Gradtagen. Die Gradtage ersetzen den Tagesanteil nur bei Fläche,
  // Einheiten, vereinbarten Anteilen und Direktzuordnung; die Gemeinschaft bleibt bei Tagen. Wohnung b liegt bis 30.06.
  // außerhalb. Januar bis Juni (181 Tage) trägt A allein 1.000 € × 181/365 = 495,8904 €, ab Juli je die Hälfte von
  // 504,1096 €: A 747,9452 €, B 252,0548 €. Nach Gradtagen entfielen auf Januar bis Juni 583 ‰ statt 496 ‰.
  const s = computeSettlement(selfSnapshot({
    plant: { method: 'manual', changeSplit: 'degreeDays', hotWater: 'none' },
    units: [selfUnit('a', 50, { mea: 100 }), selfUnit('b', 50, { mea: 100, participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2025-07-01', null)],
    meters: [], readings: [], deliveries: [],
    costItems: [{
      id: 'k', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 100000,
      key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 500000 }, heatingPlantId: 'hp', heatingTarget: 'heating',
    }],
  }))
  const shareOf = (id: string): number | undefined => s.statements.find((st) => st.tenancyId === id)?.totalShareCents
  assert.deepEqual([shareOf('A'), shareOf('B')], [74795, 25205])
})

test('„Nur Heizung“ nach Gradtagen: Ein Mietverhältnis, das erst nach dem Zeitraum endet, zählt nur bis zu dessen Ende', () => {
  // 1.000 € nach Fläche, zwei Wohnungen zu 50 m². B wohnt vom 01.07.2025 bis zum 31.03.2026. Im Zeitraum 2025 liegen
  // Juli bis Dezember: 40 × 62/92 + 30 + 80 + 120 + 160 = 416,96 ‰, also 500 € × 0,41696 = 208,48 €. Januar bis März
  // 2026 (450 ‰) gehören nicht dazu.
  // Ebenso mit offenem Ende und mit einem leeren Auszug aus einem alten Bestand, der wie ein offener gilt.
  assert.equal(Math.round(50000 * (40 * 62 / 92 + 30 + 80 + 120 + 160) / 1000), 20848)
  for (const end of ['2026-03-31', null, '']) {
    const s = computeSettlement(selfSnapshot({
      plant: { method: 'manual', changeSplit: 'degreeDays', hotWater: 'none' },
      units: [selfUnit('a', 50), selfUnit('b', 50)],
      tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2025-07-01', end)],
      meters: [], readings: [], deliveries: [],
      costItems: [{ id: 'k', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 100000, key: 'area', heatingPlantId: 'hp', heatingTarget: 'heating' }],
    }))
    assert.equal(s.statements.find((st) => st.tenancyId === 'B')?.totalShareCents, 20848, String(end))
    assert.equal(s.statements.find((st) => st.tenancyId === 'A')?.totalShareCents, 50000, String(end))
  }
})

test('Vorschlag der Vorauszahlung: Ein Leistungszeitraum wird auf das Jahr ab seinem Beginn hochgerechnet, im Schaltjahr auf 366 Tage', () => {
  // Leistung vom 01.01. bis 30.04.2024: 31 + 29 + 31 + 30 = 121 Tage. Das Jahr ab dem 01.01.2024 hat 366 Tage (mit dem
  // 29.02.2024), das Jahr ab dem 30.04.2024 nur 365. Hochgerechnet wird ab dem Beginn: 366/121.
  const item: SnapshotCostItem = { id: 'm', period: calendarPeriod(2024), category: 'Müllabfuhr', description: 'Müll', amountCents: 12100, key: 'area', serviceFrom: '2024-01-01', serviceTo: '2024-04-30' }
  const basis = annualFactors(calendarYearPeriod(2024), [item], null, () => real)
  assert.equal(basis.ok && basis.factors.get('m'), 366 / 121)
})

// ---------- Leerer Auszug aus einem alten Bestand ('' statt „offen“) ----------

test('Leerer Auszug: In der Abrechnung gilt er als offen, auch bei einem Nutzungswechsel der Wohnung', () => {
  // Wohnung b: bis 30.06.2025 vermietet, danach selbstgenutzt. Das Mietverhältnis läuft seit 2020, der Auszug ist leer.
  // 1.000 € nach Fläche, je 50 m²: Für die Kosten zählen Januar bis Juni, 500 € × 181/365 = 247,95 €. Mit offenem Auszug
  // dasselbe.
  for (const end of [null, '']) {
    const s = computeSettlement(snapshotOf(source({
      units: [unit('a'), unit('b', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })],
      tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2020-01-01', end)],
      costItems: [{ ...grundsteuer, amountCents: 100000 }],
    }), 2025))
    assert.equal(s.statements.find((st) => st.tenancyId === 't-b')?.totalShareCents, 24795, JSON.stringify(end))
  }
})

test('Leerer Auszug: In der Besitzzeit hat das Mietverhältnis seit jeher keinen Kostentag', () => {
  const year = { from: '2026-01-01', to: '2026-12-31' }
  assert.equal(costDays(tenancy('t', 'a', '2024-01-01', ''), undefined, year), null)
  // Offen oder mit Auszug im Jahr: die Tage im Jahr.
  assert.deepEqual(costDays(tenancy('t', 'a', '2024-01-01', null), undefined, year), year)
  assert.deepEqual(costDays(tenancy('t', 'a', '2024-01-01', '2026-03-31'), undefined, year), { from: '2026-01-01', to: '2026-03-31' })
})

// ---------- Brennstoff: Anteil einer Lieferung und Abdeckung einer Heizperiode (fuel.ts) ----------

// Die Tabelle des Rechtsregisters gibt jedem Tag des Jahres einen Gradtagsanteil. Eine gedachte Tabelle ohne Sommer
// (Juni bis August 0) prüft, was gilt, wenn eine Spanne keinen Gradtag hat, und eine mit sehr kleinen Werten, dass schon
// ein Bruchteil eines Promilles als Gradtag zählt.
const noSummer: DegreeDayTable = { months: { '01': 170, '02': 150, '03': 130, '04': 80, '05': 40, '09': 30, '10': 80, '11': 120, '12': 200 }, summer: 0, summerMonths: ['06', '07', '08'] }
const real: DegreeDayTable = { months: { '01': 170, '02': 150, '03': 130, '04': 80, '05': 40, '09': 30, '10': 80, '11': 120, '12': 160 }, summer: 40, summerMonths: ['06', '07', '08'] }
const span = (from: string, to: string) => ({ from, to })

test('Anteil einer Lieferung an der Heizperiode: ohne Gradtage in ihrer Zeit nach Tagen, mit noch so wenigen nach Gradtagen', () => {
  const ctx = (table: DegreeDayTable) => ({ table, local: new Map<string, number>(), readings: null })
  // Lieferzeitraum 01.07. bis 31.08. (62 Tage), die Heizperiode endet am 31.07.: gemeinsam 31 Tage. Ohne Gradtage im
  // Sommer bleibt nur der Tagesanteil 31/62.
  assert.deepEqual(variableShare(span('2025-07-01', '2025-08-31'), span('2024-08-01', '2025-07-31'), ctx(noSummer)), { share: 0.5, method: 'degreeDays' })
  // Lieferzeitraum 31.08. bis 01.09., die Heizperiode beginnt am 01.09.: Der 31.08. hat keinen Gradtag, der 01.09. hat
  // 30/30 = 1 ‰. Die ganze Lieferung fällt nach Gradtagen in die Heizperiode, nicht die Hälfte nach Tagen.
  assert.deepEqual(variableShare(span('2025-08-31', '2025-09-01'), span('2025-09-01', '2026-08-31'), ctx(noSummer)), { share: 1, method: 'degreeDays' })
})

test('Abdeckung einer Heizperiode: ohne Gradtage 0 ‰ mit der ganzen Lücke, und ein Bruchteil eines Promilles zählt', () => {
  // Eine Heizperiode nur im Sommer, in der gedachten Tabelle ohne Gradtage: Es gibt nichts abzudecken, 0 ‰.
  assert.deepEqual(coverageOf(span('2025-06-01', '2025-08-31'), [span('2025-06-01', '2025-06-30')], noSummer), { permille: 0, gaps: [span('2025-07-01', '2025-08-31')] })
  // Tabelle des Rechtsregisters: Jeder Sommertag hat 40/92 ‰. Zwei Sommertage sind zusammen 0,87 ‰; ist einer davon
  // durch eine Rechnung gedeckt, ist das die Hälfte, 500 ‰.
  assert.deepEqual(coverageOf(span('2025-07-01', '2025-07-02'), [span('2025-07-01', '2025-07-01')], real), { permille: 500, gaps: [span('2025-07-02', '2025-07-02')] })
})

// ---------- Abrechnungszeitraum (shared/period.ts) ----------

test('Vorzeitraum: Ist der Zeitraum davor ein Rumpf von einem Monat, ist er der Vorzeitraum, nicht der davor', () => {
  // Kalenderjahr bis 2024, ab Februar 2025 beginnen die Zeiträume im Februar: Der Januar 2025 ist ein Rumpf von einem
  // Monat. Vor dem Zeitraum ab Februar 2025 liegt dieser Januar.
  const rules = { startMonth: 1, changes: ['2025-02'] }
  const february = periodOfKey(rules, periodKey('2025-02')) ?? assert.fail('im Februar 2025 beginnt kein Zeitraum')
  assert.deepEqual(previousPeriod(rules, february), { key: '2025-01', from: '2025-01-01', to: '2025-01-31', short: true })
})

test('Leistungszeitraum von einem einzigen Tag: Er liegt in genau einem Abrechnungszeitraum', () => {
  const calendar = { startMonth: 1, changes: [] }
  // Eine Leistung am 15.03.2025 (Beginn und Ende am selben Tag) gehört ins Kalenderjahr 2025.
  assert.deepEqual(periodsOfService(calendar, '2025-03-15', '2025-03-15'), [calendarYearPeriod(2025)])
  assert.equal(periodOfService(calendar, '2025-03-15', '2025-03-15')?.key, '2025-01')
  // Ende vor dem Beginn: kein Zeitraum.
  assert.deepEqual(periodsOfService(calendar, '2025-03-15', '2025-03-14'), [])
})

test('Beginnmonat des Rhythmus: 1 bis 12 gelten, alles andere wird mit dem Satz abgelehnt', () => {
  const containing = (startMonth: number) => periodContaining({ startMonth, changes: [] }, '2025-06-15')
  // Beginn im Dezember: Der 15.06.2025 liegt im Zeitraum Dezember 2024 bis November 2025. Beginn im Januar: 2025.
  assert.deepEqual(containing(12), { key: '2024-12', from: '2024-12-01', to: '2025-11-30', short: false })
  assert.deepEqual(containing(1), calendarYearPeriod(2025))
  for (const bad of [0, 13, -1, 1.5, NaN]) assert.throws(() => containing(bad), { message: `Beginnmonat ${bad} liegt nicht zwischen 1 und 12.` }, String(bad))
})

test('Wechsel des Rhythmus: Ein ungültiger fällt weg, und die Reihenfolge der Einträge ist gleichgültig', () => {
  // „Sommer“ und der Monat 13 sind keine Wechsel: Es bleibt beim Kalenderjahr.
  assert.deepEqual(periodContaining({ startMonth: 1, changes: ['Sommer', '2025-13'] }, '2025-06-15'), calendarYearPeriod(2025))
  // Wechsel auf Februar ab 02/2025 und auf März ab 03/2026, in verkehrter Reihenfolge eingetragen. Der Januar 2025 ist
  // ein Rumpf von einem Monat, dann Februar 2025 bis Januar 2026, der Februar 2026 wieder ein Rumpf (der Wechsel im März
  // kommt vor Ablauf von zwölf Monaten), danach März bis Februar.
  const rules = { startMonth: 1, changes: ['2026-03', '2025-02'] }
  assert.deepEqual(periodsBetween(rules, '2025-01-01', '2026-12-31').map((p) => [p.key, p.to, p.short]),
    [['2025-01', '2025-01-31', true], ['2025-02', '2026-01-31', false], ['2026-02', '2026-02-28', true], ['2026-03', '2027-02-28', false]])
  // Nach beiden Wechseln gilt der spätere, wie auch immer die Liste geordnet ist: Der 15.06.2026 liegt im Zeitraum ab
  // März 2026, der 15.06.2025 in dem ab Februar 2025.
  for (const changes of [['2026-03', '2025-02'], ['2025-02', '2026-03']]) {
    assert.equal(periodContaining({ startMonth: 1, changes }, '2026-06-15').key, '2026-03', changes.join())
    assert.equal(periodContaining({ startMonth: 1, changes }, '2025-06-15').key, '2025-02', changes.join())
  }
})

test('Zeitraum einer Anfrage: Beginnt im genannten Monat keiner, nennt die Ablehnung den Monat mit Namen, auch Oktober bis Dezember', () => {
  // Zeiträume ab Mai. Im Oktober 2025 beginnt keiner; der 01.10.2025 liegt in Mai 2025 bis April 2026.
  assert.deepEqual(resolvePeriodParam({ startMonth: 5, changes: [] }, '2025-10'),
    { status: 404, error: 'Einen Abrechnungszeitraum, der im Oktober 2025 beginnt, gibt es für dieses Objekt nicht; meinen Sie 2025/2026 (2025-05)?' })
  assert.match(JSON.stringify(resolvePeriodParam({ startMonth: 5, changes: [] }, '2025-12')), /der im Dezember 2025 beginnt/)
})

test('Abrechnungsfrist: Ein Ende ohne lesbaren Monat kommt zurück, wie es hereinkam', () => {
  // Zwölf Monate nach dem 31.12.2025 ist der 31.12.2026. Ein Ende, aus dem kein Monat wird, hat keine Frist.
  assert.equal(settlementDeadline({ from: '2025-01-01', to: '2025-12-31' }), '2026-12-31')
  assert.equal(settlementDeadline({ from: '2025-01-01', to: 'Sommer' }), 'Sommer')
})

test('Nutzungsabschnitte: Endet die Spanne vor ihrem Beginn, gilt für den Abschnitt ohne Tag die Nutzung am Beginn', () => {
  // Vermietet bis 31.05.2025, ab 01.06. selbstgenutzt. Gefragt wird vom 01.06. bis zum 31.05. (kein Tag): Am Beginn,
  // dem 01.06., ist die Einheit selbstgenutzt.
  const changing = { participates: true, selfUsed: false, usageChanges: [{ from: '2025-06-01', usage: 'eigen' as const }] }
  assert.deepEqual(usageSpans(changing, '2025-06-01', '2025-05-31'), [{ from: '2025-06-01', to: '2025-05-31', usage: 'eigen', days: 0 }])
})

// ---------- Die benannten Abweichungen des Vergleichs mit kernBasis sind eng gefasst (server/testing/kernelMutate.ts) ----------

const refusal = (name: string, message: string): Outcome => ({ kind: 'error', name, message })
const value: Outcome = { kind: 'value', text: '{}', notFinite: false }

test('Benannte Abweichung „Einzug fehlt“: nur der Satz gegen einen Absturz, und nur zum Mietverhältnis ohne lesbaren Einzug', () => {
  const sentence = (name: string): Outcome => refusal('Error', `Beim Mietverhältnis „${name}“ (Wohnung „og“) fehlt der Einzug oder er ist kein Datum. Tragen Sie ihn in den Stammdaten ein; bis dahin lässt sich für dieses Objekt nichts berechnen.`)
  const crash = refusal('TypeError', "Cannot read properties of undefined (reading 'filter')")
  const args = (start: unknown): unknown[] => [{ tenancies: [{ id: 'a', tenantName: 'eigen', start: '2024-01-01' }, { id: 'b', tenantName: 'fremd', ...(start === undefined ? {} : { start }) }] }]
  for (const start of [undefined, null, '', '2025-03', '2025-13-01', '2025-02-30']) assert.equal(stricterOnUnreadableDay(args(start), sentence('fremd'), crash), true, String(start))
  assert.equal(stricterOnUnreadableDay(args(undefined), sentence('fremd'), refusal('UnreadableDate', 'Kein Tag: „undefined“.')), true)
  // Der Einzug des genannten Mietverhältnisses ist ein Tag: Der Satz wäre falsch.
  assert.equal(stricterOnUnreadableDay(args('2025-03-01'), sentence('fremd'), crash), false)
  // Genannt ist ein Mietverhältnis, dessen Einzug stimmt, oder eines, das die Eingabe nicht kennt.
  assert.equal(stricterOnUnreadableDay(args(undefined), sentence('eigen'), crash), false)
  assert.equal(stricterOnUnreadableDay(args(undefined), sentence('niemand'), crash), false)
  // Der Stand rechnete oder lehnte mit einem eigenen Satz ab: Das bleibt eine Abweichung.
  assert.equal(stricterOnUnreadableDay(args(undefined), sentence('fremd'), value), false)
  assert.equal(stricterOnUnreadableDay(args(undefined), sentence('fremd'), refusal('Error', 'Beginnmonat 13 liegt nicht zwischen 1 und 12.')), false)
  // Ein anderer Satz des Kerns gegen einen Absturz ebenso.
  assert.equal(stricterOnUnreadableDay(args(undefined), refusal('Error', 'Beim Mietverhältnis „fremd“ fehlt etwas anderes.'), crash), false)
})

test('Benannte Abweichung „Zeitraumschlüssel“: Ein Zeitraum vor dem Jahr 0 gilt nur, wenn beide Seiten mit dem Satz zum Schlüssel ablehnen', () => {
  const key = (text: string): Outcome => refusal('Error', `„${text}“ ist kein Zeitraumschlüssel (JJJJ-MM).`)
  // Der Stand nennt den errechneten Schlüssel, der Kern den gefragten Tag.
  assert.equal(periodKeyRefusal(key('0000-03-15'), key('00-1-05')), true)
  // Die Meldung der Zeitlogik, ein Ergebnis oder ein Absturz auf einer der Seiten: Abweichung.
  assert.equal(periodKeyRefusal(refusal('UnreadableDate', 'Kein Monat: -8 lässt sich nicht als Monat schreiben.'), key('00-1-05')), false)
  assert.equal(periodKeyRefusal(key('0000-03-15'), value), false)
  assert.equal(periodKeyRefusal(key('0000-03-15'), refusal('TypeError', 'x')), false)
})
