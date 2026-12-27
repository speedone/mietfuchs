// Krumm gespeicherte Tage vor der Berechnung (#1363): gelesen oder weggelassen, immer mit Hinweis, nie still und nie Abbruch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview, rentLedger } from '../src/calc.ts'
import { readDay, readMonth, withReadableDays } from '../src/readableDays.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { heatingSnapshotFor, snapshotFor, snapshotOf, type SnapshotSource } from '../src/snapshot.ts'
import { runRegression } from '../src/db/regression.ts'

const unit = (id: string) => ({ id, name: id.toUpperCase(), areaM2: 50, participates: true })
const tenancy = (id: string, unitId: string) => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 2, personHistory: [{ from: '2020-01-05', persons: 2 }], start: '2020-01-05', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
})
const stock = (change: (s: SnapshotSource) => void = () => {}): SnapshotSource => {
  const s: SnapshotSource = {
    units: [unit('a'), unit('b')], tenancies: [tenancy('1', 'a'), tenancy('2', 'b')],
    costItems: [
      { id: 'c1', period: calendarPeriod(2025), category: 'Wasser', description: 'Wasser', amountCents: 100000, key: 'persons', serviceFrom: '2025-01-01', serviceTo: '2025-12-31', paidOn: '2025-06-01' },
      { id: 'c2', period: calendarPeriod(2025), category: 'Wasser', description: 'Zähler', amountCents: 30000, key: 'meter', meterType: 'kaltwasser' },
    ],
    meters: [{ id: 'm1', unitId: 'a', type: 'kaltwasser', name: 'KW A', installedOn: '2023' }, { id: 'm2', unitId: 'b', type: 'kaltwasser', name: 'KW B' }],
    readings: ['m1', 'm2'].flatMap((meterId) => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: meterId === 'm1' ? 10 : 30 }]),
    payments: [{ id: 'p1', tenancyId: '1', date: '2025-03-05', amountCents: 50000 }],
    closedSettlements: [],
  }
  change(s)
  return s
}
type Loose = Record<string, unknown>
const set = (o: object | undefined, field: string, value: unknown): void => { (o as Loose)[field] = value }
const settle = (s: SnapshotSource) => computeSettlement(snapshotOf(s, 2025))
const shares = (s: SnapshotSource): unknown => settle(s).statements.map((x) => [x.tenancyId, x.rows.map((r) => [r.costItemId, r.shareCents])])
const notes = (s: SnapshotSource): string[] => settle(s).notices.filter((n) => n.code.startsWith('stock.')).map((n) => `${n.level}: ${n.text}`)

test('readDay: eindeutig Lesbares als dieser Tag, 30.02. läuft über, sonst null', () => {
  const cases: [unknown, string | null][] = [['2024-02-29', '2024-02-29'], ['2020-1-5', '2020-01-05'], ['2025-03-05T10:00:00Z', '2025-03-05'], ['2025-03-05 23:59', '2025-03-05'], ['05.01.2020', '2020-01-05'], ['2025-02-30', '2025-03-02'],
    // #1374: Überlauf nur, wo Tag (1 bis 31) und Monat (1 bis 12) für sich möglich sind: 30.02. und 31.04. ja, alles
    // andere ist unlesbar. Eine geratene Zahl mit Warnung wäre schlechter als ein Fehler („99.99.2025“ wäre der 07.06.2033).
    ['2025-13-01', null], ['2025-04-31', '2025-05-01'], ['31.04.2025', '2025-05-01'], ['99.99.2025', null], ['2025-99-99', null], ['32.01.2025', null], ['2025-01-32', null], ['0.5.2025', null], ['2025-05-0', null], ['5.0.2025', null],
    // #1374: dieselbe Regel in deutscher Schreibweise, auch ohne führende Null und mit Uhrzeit
    ['31.02.2025', '2025-03-03'], ['30.02.2026', '2026-03-02'], ['30.2.2026', '2026-03-02'], ['05.01.2020 10:00', '2020-01-05'], ['30.02.2026T08:15:00Z', '2026-03-02'], ['1.13.2025', null],
    ['05.01.20', null], ['5.1.', null], ['unbekannt', null], ['', null], ['2025', null], ['2025-03', null], ['2025-03-05x', null], [undefined, null], [20250305, null]]
  for (const [stored, day] of cases) assert.equal(readDay(stored), day, String(stored))
})

test('ein gültiger Bestand kommt als derselbe Gegenstand zurück, ohne Hinweis', () => {
  const s = stock()
  const { source, notes: none } = withReadableDays(s)
  assert.equal(source, s)
  assert.deepEqual(none, [])
  assert.deepEqual(notes(s), [])
  // Ein leerer Auszug heißt offen, ohne Hinweis
  for (const end of ['', undefined]) {
    const open = stock((x) => set(x.tenancies[0], 'end', end))
    assert.deepEqual([shares(open), notes(open)], [shares(s), []])
  }
})

test('eindeutig Lesbares rechnet wie das richtige Datum, mit Warnung', () => {
  const right = shares(stock())
  assert.deepEqual(right, [['1', [['c1', 50000], ['c2', 7500]]], ['2', [['c1', 50000], ['c2', 22500]]]])
  const cases: [(s: SnapshotSource) => void, RegExp][] = [
    [(s) => set(s.tenancies[0], 'start', '2020-1-5'), /^warning: Mietverhältnis „Mieter 1“, Einzug: Gespeichert ist „2020-1-5“\. Mietfuchs rechnet mit dem 05\.01\.2020\. Berichtigen Sie das Datum auf der Seite „Stammdaten“\.$/],
    [(s) => set(s.tenancies[0]?.personHistory?.[0], 'from', ''), /Personenzahl 2 gültig ab: Gespeichert ist kein Datum\. Mietfuchs rechnet mit dem 05\.01\.2020/],
    [(s) => set(s.readings[1], 'date', '2025-12-31T08:15:00.000Z'), /Zähler „KW A“, Ablesung mit Stand 10: .*31\.12\.2025/],
    [(s) => set(s.costItems[0], 'paidOn', '1.6.2025'), /Kostenposition „Wasser“, Zahlung/],
    [(s) => set(s.costItems[0], 'serviceFrom', '2025-1-1'), /Beginn der Leistung/],
    [(s) => { s.payments[0]!.date = '2025-03-05 10:00' }, /Zahlung über 500,00 €: .*05\.03\.2025/],
  ]
  for (const [change, text] of cases) {
    const s = stock(change)
    assert.deepEqual(shares(s), right, String(text))
    const found = notes(s)
    assert.equal(found.length, 1, String(text))
    assert.match(found[0] ?? '', text)
  }
  // Der Verbrauch und das Mietkonto lesen denselben Schnappschuss
  const timed = snapshotOf(stock((s) => { s.readings[1]!.date = '2025-12-31T08:15'; s.payments[0]!.date = '2025-03-05T08:15' }), 2025)
  const clean = snapshotOf(stock(), 2025)
  assert.deepEqual(consumptionOverview(timed), consumptionOverview(clean))
  assert.deepEqual(rentLedger(timed), rentLedger(clean))
  // Ein Tag, den es nicht gibt, läuft über
  const over = (d: string) => shares(stock((s) => { s.tenancies[0]!.end = d }))
  assert.deepEqual(over('2025-02-30'), over('2025-03-02'))
})

test('Unlesbares fällt mit einem Fehler weg, ohne Abbruch', () => {
  const without = (change: (s: SnapshotSource) => void) => shares(stock(change))
  const cases: [string, (s: SnapshotSource) => void, unknown, RegExp][] = [
    ['Auszug', (s) => set(s.tenancies[0], 'end', 'bald'), shares(stock()), /zählt als laufend/],
    ['Personenzahl', (s) => { s.tenancies[0]!.personHistory!.push({ from: 'Sommer', persons: 5 }) }, shares(stock()), /Personenzahl 5 gültig ab: .*Diese Personenzahl zählt nicht/],
    ['Nutzung', (s) => { s.units[0]!.usageChanges = [{ from: '', usage: 'eigen' }] }, shares(stock()), /Dieser Wechsel zählt nicht/],
    ['Ablesung', (s) => { s.readings[1]!.date = 'Silvester' }, without((s) => { s.readings.splice(1, 1) }), /Diese Ablesung zählt nicht/],
    ['Zahlung', (s) => { s.payments[0]!.date = 'März' }, without((s) => { s.payments = [] }), /Diese Zahlung zählt nicht/],
    ['Leistung', (s) => set(s.costItems[0], 'serviceTo', 'Ende'), without((s) => { delete s.costItems[0]!.serviceFrom; delete s.costItems[0]!.serviceTo }), /ohne Leistungszeitraum/],
  ]
  for (const [name, change, expected, text] of cases) {
    const s = stock(change)
    assert.deepEqual(shares(s), expected, name)
    const found = notes(s).filter((n) => n.startsWith('error: '))
    assert.equal(found.length, 1, name)
    assert.match(found[0] ?? '', text, name)
  }
})

test('Ein Einzug mit unmöglichem Tag oder Monat wird in jeder Schreibweise abgelehnt, nicht still verschoben (#1374)', () => {
  const settled = (start: string) => {
    const s = stock((x) => { x.tenancies[0]!.start = start })
    const own = <T extends object>(list: T[]): T[] => list.map((e) => ({ ...e, propertyId: 'o' }))
    const whole = { ...s, properties: [{ id: 'o', name: 'Haus' }], units: own(s.units), meters: own(s.meters), costItems: own(s.costItems) } as unknown as Parameters<typeof snapshotFor>[0]
    return computeSettlement(snapshotFor(whole, 'o', calendarYearPeriod(2025))).statements.map((x) => [x.tenancyId, x.rows.map((r) => r.shareCents)])
  }
  for (const start of ['2025-13-01', '2025-01-32', '2025-00-10', '32.01.2025', '99.99.2025', '01.13.2025', 'bald', '']) {
    assert.throws(() => settled(start), /fehlt der Einzug oder er ist kein Datum/, start)
  }
  for (const start of ['2025-02-30', '30.02.2025', '2025-3-2']) assert.deepEqual(settled(start), settled('2025-03-02'), start)
})

// Derselbe Satz auf jedem Weg zu einem Schnappschuss, weil die Prüfung an ihrem gemeinsamen Unterbau steht
// (`snapshotOfPeriod`): die Heizkostenabrechnung einer Anlage und der Eingang im Kalenderjahr (Umstieg von der db.json).
// Vorher endete „99.99.2025“ dort mit „Invalid time value“, „2025-13-01“ zählte als 01.01.2026, und „bald“ ließ den
// Mieter still weg.
test('Unlesbarer Einzug: auch die Heizkostenabrechnung und der Eingang im Kalenderjahr lehnen mit dem Satz ab (#1374)', () => {
  const BAD = ['2025-13-01', '2025-01-32', '99.99.2025', '01.13.2025', 'bald', '']
  const own = <T extends object>(list: T[]): T[] => list.map((e) => ({ ...e, propertyId: 'o' }))
  const whole = (start: string) => {
    const s = stock((x) => { x.tenancies[0]!.start = start })
    return {
      ...s, properties: [{ id: 'o', name: 'Haus' }], units: own(s.units), meters: own(s.meters), costItems: own(s.costItems),
      heatingPlants: [{ id: 'hp', propertyId: 'o', name: '', energy: 'gas', method: 'service', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, periodStartMonth: 1, periodChanges: [], separateSpans: [{ from: '2025-01', until: null }], separateSettlement: true }],
    } as unknown as Parameters<typeof heatingSnapshotFor>[0]
  }
  const heating = (start: string) => computeSettlement(heatingSnapshotFor(whole(start), 'o', 'hp', calendarYearPeriod(2025)) ?? assert.fail('kein Schnappschuss')).statements.length
  const old = (start: string) => computeSettlement(snapshotOf(stock((x) => { x.tenancies[0]!.start = start }), 2025)).statements.length
  assert.doesNotThrow(() => heating('2025-01-01'))
  assert.equal(old('2025-01-01'), 2)
  for (const start of BAD) {
    assert.throws(() => heating(start), /^Error: Beim Mietverhältnis „.*“ \(Wohnung „.*“\) fehlt der Einzug oder er ist kein Datum/, `Heizung, ${start}`)
    assert.throws(() => old(start), /^Error: Beim Mietverhältnis „.*“ \(Wohnung „.*“\) fehlt der Einzug oder er ist kein Datum/, `Kalenderjahr, ${start}`)
  }
})

// Der Umstieg von einer alten db.json vergleicht Datei und Datenbank über `snapshotOf`. Ein unlesbarer Einzug darf ihn
// nicht verhindern: Sonst käme niemand mehr an die Stammdaten, um ihn zu berichtigen. Lehnen beide Seiten das Jahr mit
// demselben Satz ab, ist das keine Abweichung; den Satz zeigt danach die Abrechnung.
test('Umstieg: ein unlesbarer Einzug in der db.json ist keine Abweichung und kein Programmfehler (#1374)', () => {
  for (const start of ['2025-13-01', '99.99.2025', 'bald', '', '2025-01-01']) {
    const s = stock((x) => { x.tenancies[0]!.start = start })
    const file = { ...s, costItems: s.costItems.map((c) => ({ ...c, year: 2025 })), closedSettlements: [] } as unknown as Parameters<typeof runRegression>[0]
    const result = runRegression(file, s, [2025])
    assert.equal(result.deviation, null, `${start}: ${JSON.stringify(result.deviation)}`)
    assert.deepEqual(result.unreadableStart ?? [], start === '2025-01-01' ? [] : [2025], start)
  }
  // Nur eine Seite lehnt ab: Das ist eine Abweichung, mit dem Satz statt einer Zahl.
  const good = stock()
  const bad = stock((x) => { x.tenancies[0]!.start = 'bald' })
  const oneSided = runRegression({ ...good, costItems: good.costItems.map((c) => ({ ...c, year: 2025 })), closedSettlements: [] } as unknown as Parameters<typeof runRegression>[0], bad, [2025])
  assert.match(String(oneSided.deviation?.difference.after), /fehlt der Einzug/)
})

test('Tage der Heizanlage: gelesen oder ohne Angabe', () => {
  const plant = { id: 'h', name: 'Keller', energy: 'gas', endsOn: '2025-6-30', captureInstalledOn: 'alt', heatPumpInstalledOn: '' }
  const { source, notes: found } = withReadableDays({ ...stock(), heatingPlants: [plant as never] })
  const [p] = source.heatingPlants as unknown as (typeof plant)[]
  assert.deepEqual([p?.endsOn, p?.captureInstalledOn, p?.heatPumpInstalledOn], ['2025-06-30', null, null])
  assert.deepEqual(found.map((n) => [n.stored, n.read]), [['2025-6-30', '2025-06-30'], ['alt', null]])
})

test('Verkaufstag, Versand, Rückgabe und Einbau: gelesen oder mit Hinweis ohne Angabe (#1374)', () => {
  const property = { id: 'o', name: 'Haus', archivedOn: '2025-9-30' }
  const s = { ...stock(), properties: [property] } as unknown as SnapshotSource
  const own = <T extends object>(list: T[]): T[] => list.map((e) => ({ ...e, propertyId: 'o' }))
  const sold = (archivedOn: string) => ({ ...s, properties: [{ ...property, archivedOn }], units: own(s.units), meters: own(s.meters), costItems: own(s.costItems) }) as unknown as Parameters<typeof snapshotFor>[0]
  type Whole = ReturnType<typeof sold>
  const settled = (x: Whole) => computeSettlement(snapshotFor(x, 'o', calendarYearPeriod(2025)))
  const amounts = (x: Whole) => settled(x).statements.map((y) => [y.tenancyId, y.rows.map((r) => r.shareCents)])
  assert.deepEqual(amounts(sold('2025-9-30')), amounts(sold('2025-09-30')))
  assert.match(settled(sold('2025-9-30')).notices.find((n) => n.code === 'stock.day-read')?.text ?? '', /^Objekt „Haus“, Archiviert zum: .*30\.09\.2025/)
  assert.match(settled(sold('verkauft')).notices.find((n) => n.code === 'stock.day-dropped')?.text ?? '', /zählt als nicht archiviert/)
  // Ohne Einfluss auf einen Betrag nur eine Warnung
  assert.match(notes(stock((x) => set(x.tenancies[0], 'returnedOn', 'neulich')))[0] ?? '', /^warning: .*Rückgabe der Wohnung: .*nicht angegeben/)
  assert.doesNotMatch(notes(stock((x) => set(x.tenancies[0], 'returnedOn', 'neulich')))[0] ?? '', /Beträge/)
  // Ein Jahr oder ein Monat genügt beim Einbau
  for (const [installedOn, count] of [['2023', 0], ['2025-07', 0], ['2025-7-1', 1], ['2023-13', 1], ['alt', 1]] as const) assert.equal(notes(stock((x) => set(x.meters[0], 'installedOn', installedOn))).length, count, installedOn)
})

test('Gerät mit unlesbarem Einbautag: Es zählt weiter mit, mit Hinweis (#1374)', () => {
  const device = (installedOn: string | null) => ({ id: 'g', propertyId: 'o', unitId: 'a', kind: 'smokeAlarm', label: 'Melder', quantity: 2, installedOn, removedOn: null })
  const read = (installedOn: string | null) => withReadableDays({ equipment: [device(installedOn)] } as never) as unknown as { source: { equipment: { installedOn: string | null }[] }; notes: { read: string | null }[] }
  for (const fine of ['2023', '2025-07', '2025-07-01', null]) assert.deepEqual([read(fine).source.equipment[0]?.installedOn, read(fine).notes.length], [fine, 0])
  assert.deepEqual([read('2025-13').source.equipment[0]?.installedOn, read('2025-13').notes.length], [null, 1])
  assert.equal(read('2025-02-30').source.equipment[0]?.installedOn, '2025-03-02')
})

test('ein bereinigter Bestand trägt seine Hinweise durch jeden Ausschnitt, ohne sie zu verdoppeln', () => {
  const once = withReadableDays(stock((s) => { s.tenancies[0]!.end = '2025-6-30' }))
  const again = withReadableDays({ ...once.source })
  assert.deepEqual([once.notes.length, again.notes], [1, once.notes])
})

// ---------- Monate (#1374) ----------

test('readMonth: eindeutig Lesbares als dieser Monat, einen Monat 13 oder 0 gibt es in keiner Schreibweise', () => {
  const cases: [unknown, string | null][] = [['2025-07', '2025-07'], ['2025-7', '2025-07'], [' 2025-7 ', '2025-07'], ['2025-07-01', '2025-07'], ['2025-7-15T10:00', '2025-07'], ['07.2025', '2025-07'], ['7/2025', '2025-07'], ['1.7.2025', '2025-07'],
    ['2025-13', null], ['13.2025', null], ['13/2025', null], ['0.2025', null], ['2025-0', null], ['2025-13-01', null], ['2025-02-30', '2025-03'], ['2025', null], ['Juli 2025', null], ['', null], [null, null], [202507, null]]
  for (const [stored, month] of cases) assert.equal(readMonth(stored), month, String(stored))
})

// Vorauszahlung 100 € im Monat, ab Juli 200 €: 6 × 100 + 6 × 200
const stepped = (from: unknown, first: unknown = '2020-01') => stock((s) => set(s.tenancies[0], 'prepayments', [{ from: first, monthlyCents: 10000 }, { from, monthlyCents: 20000 }]))
const prepaid = (s: SnapshotSource): number | undefined => settle(s).statements.find((x) => x.tenancyId === '1')?.prepaymentCents

test('Vorauszahlung mit krummem Monat zählt ab diesem Monat, mit Hinweis', () => {
  assert.equal(prepaid(stepped('2025-07')), 180000)
  assert.deepEqual(notes(stepped('2025-07')), [])
  for (const from of ['2025-7', '2025-07-01', '07.2025']) {
    assert.equal(prepaid(stepped(from)), 180000, from)
    assert.deepEqual(notes(stepped(from)), [`warning: Mietverhältnis „Mieter 1“, Vorauszahlung 200,00 € gültig ab: Gespeichert ist „${from}“. Mietfuchs rechnet mit dem Monat 07.2025. Berichtigen Sie den Monat auf der Seite „Stammdaten“.`])
  }
  // Eine leere erste Stufe gilt ab Einzug; ein unlesbarer Monat wird nicht geraten, auch nicht bei der einzigen
  assert.equal(prepaid(stepped('2025-07', '')), 180000)
  assert.match(notes(stepped('2025-07', ''))[0] ?? '', /^warning: .*Gespeichert ist kein Monat\. Mietfuchs rechnet mit dem Monat 01\.2020\./)
  assert.equal(prepaid(stepped('Sommer')), 120000)
  assert.match(notes(stepped('Sommer'))[0] ?? '', /^error: .*nicht als Monat lesen\. Diese Stufe zählt nicht\. Die Beträge/)
  const single = stock((s) => set(s.tenancies[0], 'prepayments', [{ from: 'Sommer', monthlyCents: 20000 }]))
  assert.deepEqual([prepaid(single), notes(single).length], [0, 1])
})

test('die Reihenfolge der Monate zählt, nicht die der Texte: 2025-7 vor 2025-10', () => {
  const s = (seven: string) => stock((x) => set(x.tenancies[0], 'prepayments', [{ from: '2020-01', monthlyCents: 10000 }, { from: '2025-10', monthlyCents: 40000 }, { from: seven, monthlyCents: 20000 }]))
  assert.equal(prepaid(s('2025-07')), 240000)
  assert.equal(prepaid(s('2025-7')), 240000)
  assert.deepEqual(withReadableDays(s('2025-7')).source.tenancies[0]?.prepayments.map((e) => e.from), ['2020-01', '2025-07', '2025-10'])
})

test('Kaltmiete, Pauschale und Mieteinzug anderswo: derselbe Monat wie richtig geschrieben', () => {
  const rent = (from: string) => stock((s) => set(s.tenancies[0], 'baseRents', [{ from: '2020-01', monthlyCents: 50000 }, { from, monthlyCents: 60000 }]))
  assert.deepEqual(rentLedger(snapshotOf(rent('2025-7'), 2025)), rentLedger(snapshotOf(rent('2025-07'), 2025)))
  const flat = (from: string) => withReadableDays(stock((s) => set(s.tenancies[0], 'flatRates', [{ from, monthlyCents: 5000 }]))).source.tenancies[0]
  assert.deepEqual(flat('2025-7'), flat('2025-07'))
  const elsewhere = (rentElsewhereFrom: string) => withReadableDays({ properties: [{ id: 'o', name: 'Haus', rentElsewhereFrom }] } as never) as unknown as { source: { properties: { rentElsewhereFrom?: string }[] }; notes: { harmless?: true }[] }
  assert.equal(elsewhere('2025-7').source.properties[0]?.rentElsewhereFrom, '2025-07')
  assert.equal(elsewhere('bald').source.properties[0]?.rentElsewhereFrom, undefined)
})

// #1399: Seit #1395 zählt eine Forderung ohne lesbaren Tag weiter mit. Nur ein Mietrückstand aus einem anderen Programm zählt
// nicht, solange dieses Programm die Mieten führt: Am Tag hängt, ob das Mietkonto ihn schon enthält (`uncounted`).
test('Forderung ohne lesbaren Tag: Der Hinweis sagt, ob sie zählt, wie das Mietkonto', () => {
  const said = (kind: 'damage' | 'arrears', rentElsewhereFrom?: string, other?: string) => {
    const s = {
      ...stock(), properties: [{ id: 'q', name: 'Anderes Haus', ...(other === undefined ? {} : { rentElsewhereFrom: other }) }, { id: 'p', name: 'Haus', ...(rentElsewhereFrom === undefined ? {} : { rentElsewhereFrom }) }], claimPayments: [], depositPaymentIds: [],
      tenantClaims: [{ id: 'f1', tenancyId: '1', kind, date: '2025-13-01', amountCents: 18000, reason: 'Tür', taxable: true }],
    }
    s.units = s.units.map((u) => ({ ...u, propertyId: 'p' }))
    const found = computeSettlement(snapshotFor(s as unknown as Parameters<typeof snapshotFor>[0], 'p', calendarYearPeriod(2025))).notices.filter((n) => n.code.startsWith('stock.'))
    assert.equal(found.length, 1)
    return `${found[0]?.level}: ${found[0]?.text}`
  }
  const start = 'Mietverhältnis „Mieter 1“, Forderung: Gespeichert ist „2025-13-01“. Das lässt sich nicht als Tag lesen. '
  const todo = 'Berichtigen Sie das Datum auf der Seite „Mietkonto“.'
  // Kein Betrag der Abrechnung hängt daran: eine Warnung, kein Fehler.
  const counted = `warning: ${start}Die Forderung zählt im Mietkonto trotzdem mit, und auch für die Steuer ändert sich nichts. Mietfuchs kann nur nicht sagen, wann sie verjährt. ${todo}`
  assert.equal(said('damage'), counted)
  assert.equal(said('damage', '2025-07'), counted)
  // Ohne anderes Programm zählt er oder ist vom Mietkonto abgelöst, wie mit lesbarem Tag.
  assert.equal(said('arrears'), `warning: ${start}Am Stand des Mietrückstands im Mietkonto und in der Steuer ändert das nichts. Mietfuchs kann nur nicht sagen, wann er verjährt. ${todo}`)
  // Führt das andere Programm nur die Mieten eines anderen Objekts, gilt dasselbe
  assert.equal(said('arrears', undefined, '2025-07'), said('arrears'))
  const held = said('arrears', '2025-07')
  assert.ok(held.startsWith(`error: ${start}Dieser Mietrückstand aus einem anderen Programm zählt deshalb in keiner Summe mit: Vielleicht enthält ihn das Mietkonto schon.`) && held.endsWith(todo), held)
})
