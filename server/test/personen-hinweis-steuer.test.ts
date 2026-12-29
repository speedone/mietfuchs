// Der Hinweis zur fehlenden Personenzahl der eigenen Wohnung (#1424, #1472): einer je Wohnung, und sein Betrag ist der, den die
// Anlage V als privat führt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, keyUsageOf, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod, periodKey } from '../../shared/period.ts'
import { makeRng } from '../../shared/testing/random.ts'

type Source = Parameters<typeof snapshotFor>[0]
type Unit = Source['units'][number]
type Tenancy = Source['tenancies'][number]
const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over })
const OWN: Partial<Unit> = { participates: false, selfUsed: true }
const stock = (units: Unit[], tenancies: Tenancy[], amounts: number[] = [36500]): Source => ({
  properties: [{ id: 'h', kind: 'mfh', cableBuiltBeforeDec2021: null }], units, tenancies, meters: [], readings: [], payments: [], closedSettlements: [],
  costItems: amounts.map((amountCents, i) => ({ id: `p${i}`, propertyId: 'h', period: periodKey('2025-01'), category: 'Müllbeseitigung', description: `p${i}`, amountCents, key: 'persons' })),
} as Source)
const hintsOf = (s: Source) => computeSettlement(snapshotFor(s, 'h', calendarYearPeriod(2025))).notices.filter((n) => n.code === 'basis.self-no-persons')
const privateOf = (s: Source): number => taxReportFor(s, 'h', 2025).expenses.items.reduce((a, x) => a + x.privateCents, 0)
const cents = (text: string): number => Math.round(Number((/([\d.]+,\d\d) € der (Kosten|Gutschriften)/.exec(text)?.[1] ?? 'NaN').replace(/\./g, '').replace(',', '.')) * 100)

test('Ein Hinweis zur fehlenden Personenzahl mit Ursache, Betrag und Abhilfe; bei Gutschrift und Einheit außerhalb mit eigenem Satz (#1472)', () => {
  // A mit 2 Personen bis 30.06., danach leer: 365 × 184/546 = 123,00 € Leerstand, ohne die Angabe privat.
  const half = [tenancy('A', 'a', { persons: 2, end: '2025-06-30' })]
  const [one = assert.fail('kein Hinweis'), ...more] = hintsOf(stock([unit('e', OWN), unit('a')], half))
  assert.equal(more.length, 0)
  assert.equal(one.text, 'Für die selbstgenutzte Wohnung e ist keine Personenzahl hinterlegt - der Personenschlüssel verteilt nur auf die Mieter. '
    + 'Solange die Angabe fehlt, sind 123,00 € der Kosten nach Personen aus der Zeit Ihrer Eigennutzung ganz Ihr Eigenanteil und in der Anlage V privat, auch was davon sonst als Leerstand oder nicht verteilte Kosten abziehbar wäre. '
    + 'Tragen Sie bei der Wohnung die „Personen im eigenen Haushalt“ ein; dann zählt nur Ihr Anteil nach Personen als privat.')
  const credit = hintsOf(stock([unit('e', OWN), unit('a')], half, [-36500])).map((n) => n.text)
  assert.equal(credit.length, 1)
  assert.match(credit[0] ?? '', /gehören 123,00 € der Gutschriften nach Personen .* ganz zu Ihrem Eigenanteil und mindern die abziehbaren Kosten in der Anlage V nicht\./)
  // Mit einem Laden außerhalb der Abrechnung teilt die Anlage V nach der Fläche des Gebäudes: Der Hinweis nennt keinen Betrag.
  const outside = hintsOf(stock([unit('e', OWN), unit('a'), unit('x', { participates: false })], [])).map((n) => n.text)
  assert.equal(outside.length, 1)
  assert.doesNotMatch(outside[0] ?? '', /\d €/)
  assert.match(outside[0] ?? '', /in der Abrechnung für die Zeit Ihrer Eigennutzung auch das Ihr Eigenanteil/)
  // Ist die Angabe da oder steht keine Wohnung leer, ändert sie nichts am Abzug: der kurze Satz bzw. keiner.
  assert.equal(hintsOf(stock([unit('e', { ...OWN, selfPersons: 1 }), unit('a')], half)).length, 0)
  assert.doesNotMatch(hintsOf(stock([unit('e', OWN), unit('a')], [tenancy('A', 'a')]))[0]?.text ?? assert.fail('kein Hinweis'), /Solange/)
})

test('Eigene Einheit ohne Fläche und ohne Personenzahl: ausdrücklich als Wohnung gewählt, ist der Leerstand daneben nicht abziehbar (#1472)', () => {
  const of = (over: Partial<Unit>): number => privateOf(stock([unit('e', { ...OWN, areaM2: 0, ...over }), unit('a')], []))
  assert.equal(of({ kind: 'wohnung' }), 36500)
  // Ohne gewählte Art kann es eine Garage sein; die hat keinen Haushalt, ebenso wenig der Laden.
  assert.deepEqual([of({}), of({ kind: 'gewerbe' })], [0, 0])
})

test('Fehlende Personenzahl: Der Betrag im Hinweis ist der private Teil in der Anlage V (Zufallsbestände, #1472)', () => {
  const rnd = makeRng(1472)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const day = (): string => `2025-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`
  let compared = 0
  for (let i = 0; i < 600; i++) {
    const later = rnd() < 0.3 ? { participates: true, selfUsed: false, usageChanges: [{ from: day(), usage: 'eigen' as const }] } : OWN
    const units = [unit('e', later), ...Array.from({ length: int(1, 3) }, (_, k) => unit(`u${k}`, { areaM2: int(30, 90) }))]
    const tenancies = units.filter((u) => u.id !== 'e' && rnd() < 0.7).map((u) => {
      const [a, b] = [day(), day()].sort() as [string, string]
      return tenancy(`t-${u.id}`, u.id, { persons: int(0, 3), ...(rnd() < 0.5 ? { start: a } : {}), ...(rnd() < 0.5 ? { end: b } : {}) })
    })
    const sign = rnd() < 0.2 ? -1 : 1
    const s = stock(units, tenancies, Array.from({ length: int(1, 3) }, () => sign * int(100, 90000)))
    const hints = hintsOf(s)
    const owned = privateOf(s)
    assert.ok(hints.length <= 1, `Fall ${i}: ${hints.length} Hinweise`)
    if (owned === 0) { assert.doesNotMatch(hints[0]?.text ?? '', /Solange/); continue }
    assert.equal(cents(hints[0]?.text ?? ''), Math.abs(owned), `Fall ${i}: ${hints[0]?.text}\n${JSON.stringify([units, tenancies])}`)
    compared++
  }
  assert.ok(compared > 300, `${compared} Vergleiche`)
})

test('Fehlende Personenzahl: Kosten und Gutschriften stehen je für sich, und die Aufforderung kommt immer (#1472)', () => {
  // Wie oben 123,00 € Leerstand; eine gleich hohe Gutschrift hob den Betrag auf, und der ganze Hinweis fehlte.
  const half = [tenancy('A', 'a', { persons: 2, end: '2025-06-30' })]
  for (const [credit, text] of [[-36500, '123,00'], [-10000, '33,70']] as const) {
    const [one = assert.fail('kein Hinweis'), ...more] = hintsOf(stock([unit('e', OWN), unit('a')], half, [36500, credit]))
    assert.equal(more.length, 0)
    assert.match(one.text, new RegExp(`sind 123,00 € der Kosten nach Personen .* Ebenso gehören ${text} € der Gutschriften nach Personen .* Tragen Sie bei der Wohnung`))
  }
})

test('Der Hinweis nennt den Betrag, wenn die Einheit außerhalb an der Position nicht teilnimmt, eine Wohnung mit Zimmern ist oder nach Zählern verteilt wird (#1472)', () => {
  const limited = (ids: string[][], units: Unit[]) => { const s = stock(units, [], ids.map(() => 36500)); return { ...s, costItems: s.costItems.map((c, i) => ({ ...c, participantUnitIds: ids[i] ?? null })) } as Source }
  const only = (s: Source): string => { const hints = hintsOf(s); assert.equal(hints.length, 1); return hints[0]?.text ?? '' }
  const beside = only(limited([['e', 'a']], [unit('e', OWN), unit('a'), unit('x', { participates: false })]))
  assert.match(beside, /sind 365,00 € der Kosten/)
  assert.doesNotMatch(beside, /auch das Ihr Eigenanteil/)
  // Die Wohnung w steht für ihre Zimmer, selbst liegt sie nicht außerhalb. In den Zimmern wohnt je eine Person, a steht leer:
  // 365 × 1/3 = 121,67 €.
  const rooms = [unit('w', { participates: false }), unit('z1', { parentUnitId: 'w' }), unit('z2', { parentUnitId: 'w' })]
  const flat = only(stock([unit('e', OWN), unit('a'), ...rooms], [tenancy('Z1', 'z1'), tenancy('Z2', 'z2')]))
  assert.match(flat, /sind 121,67 € der Kosten/)
  assert.doesNotMatch(flat, /auch das Ihr Eigenanteil/)
  // Zähler der Wohnung nach Personen auf die Zimmer: Die Anlage V teilt nach dem Verbrauch, auch mit einer Einheit außerhalb.
  const water = { ...stock([unit('a'), unit('w', { participates: false }), unit('z1', { ...OWN, parentUnitId: 'w' }), unit('z2', { parentUnitId: 'w' }), unit('x', { participates: false })], [tenancy('A', 'a')]),
    meters: ['a', 'w'].map((u) => ({ id: `m${u}`, propertyId: 'h', unitId: u, type: 'kaltwasser', name: u, unit: 'm³' })), readings: ['a', 'w'].flatMap((u) => [{ id: `${u}0`, meterId: `m${u}`, date: '2024-12-31', value: 0 }, { id: `${u}1`, meterId: `m${u}`, date: '2025-12-31', value: u === 'a' ? 8 : 2 }]),
    costItems: [{ id: 'w', propertyId: 'h', period: periodKey('2025-01'), category: 'Wasser/Abwasser', description: 'w', amountCents: 100000, key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }] } as unknown as Source
  assert.match(only(water), /sind 200,00 € der Kosten/)
  assert.doesNotMatch(only(water), /auch das Ihr Eigenanteil/)
})

test('Der Hinweis ergänzt nur eine Frage, die dieselben Wohnungen nennt (#1472)', () => {
  // Der Zähler der Wohnung w (Zimmer z1 eigen) fragt nur nach z1; die Müllgebühr betrifft auch e. Ein Hinweis nennt beide.
  const units = [unit('a'), unit('e', OWN), unit('w', { participates: false }), unit('z1', { ...OWN, parentUnitId: 'w' }), unit('z2', { parentUnitId: 'w' })]
  const base = stock(units, [])
  const s = { ...base, meters: [{ id: 'mw', propertyId: 'h', unitId: 'w', type: 'kaltwasser', name: 'w', unit: 'm³' }], readings: [{ id: '0', meterId: 'mw', date: '2024-12-31', value: 0 }, { id: '1', meterId: 'mw', date: '2025-12-31', value: 2 }],
    costItems: [{ id: 'w', propertyId: 'h', period: periodKey('2025-01'), category: 'Wasser/Abwasser', description: 'w', amountCents: 100000, key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }, ...base.costItems.map((c) => ({ ...c, participantUnitIds: ['e', 'a'] }))] } as unknown as Source
  const texts = hintsOf(s).map((n) => n.text)
  assert.ok(texts.some((t) => /Solange/.test(t) && /\be\b/.test(t) && /z1/.test(t)), JSON.stringify(texts))
})

test('Überwiegt die Überschneidung im Laden den Leerstand, wird nichts zum Eigenanteil umgebucht (#1424, #1472)', () => {
  // 365 €, 40 % vorweg auf den Laden mit zwei überschneidenden Mietverhältnissen (je 146,00 €, also 146,00 € zu viel). Von den übrigen
  // 219,00 € trägt B die Hälfte, 109,50 € sind Leerstand von a: zusammen −36,50 €, und aus einem Minus wird kein Eigenanteil.
  const s = stock([unit('e', OWN), unit('a'), unit('b'), unit('g', { kind: 'gewerbe' })], [tenancy('B', 'b'), tenancy('G1', 'g'), tenancy('G2', 'g')])
  s.costItems = s.costItems.map((c) => ({ ...c, commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }))
  const r = computeSettlement(snapshotFor(s, 'h', calendarYearPeriod(2025)))
  assert.deepEqual([r.landlord.rows[0]?.landlordParts, r.selfUsedShareCents], [[{ reason: 'vacancy', cents: -3650 }], 0])
})

test('Besitzzeit nach Verbrauch: Getauschter Hauptzähler und Boiler zählen Tag für Tag wie in der Abrechnung (#1471, #1473)', () => {
  const read = (meterId: string, ...list: [string, number][]) => list.map(([date, value]) => ({ id: `${meterId}${date}`, meterId, date, value }))
  const usage = (meters: [string, string | null, string][], readings: ReturnType<typeof read>, units: Unit[]) => {
    const snapshot = snapshotFor({ ...stock(units, [tenancy('A', 'a')]),
      costItems: [{ id: 'w', propertyId: 'h', period: periodKey('2025-01'), category: 'Wasser/Abwasser', description: 'w', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }],
      meters: meters.map(([id, unitId, type]) => ({ id, propertyId: 'h', unitId, type, name: id, unit: 'm³' })), readings } as unknown as Source, 'h', calendarYearPeriod(2025))
    const [item, a] = [snapshot.costItems[0] ?? assert.fail(), snapshot.units.find((u) => u.id === 'a') ?? assert.fail()]
    return { of: keyUsageOf(snapshot, item, { from: '2025-01-01', to: '2025-12-31' }), a }
  }
  const [from, to, half] = ['2024-12-31', '2025-12-31', '2025-06-30']
  const [first, second] = [{ from: '2025-01-01', to: half }, { from: '2025-07-01', to }]
  // Hauptzähler zur Jahresmitte getauscht: 100 m³ im alten, 200 im neuen, A misst davon 20 und 40: Rest 80 und 160.
  const main = usage([['hz', null, 'kaltwasser'], ['hn', null, 'kaltwasser'], ['za', 'a', 'kaltwasser']],
    [...read('hz', [from, 0], [half, 100]), ...read('hn', [half, 0], [to, 200]), ...read('za', [from, 0], [half, 20], [to, 60])], [unit('a'), unit('x', OWN)])
  assert.deepEqual([first, second].map((r) => Math.round(main.of.mainRest([r]))), [80, 160])
  // Boiler bei A: Der Kaltwasserzähler ist erst ab dem 30.09. abgelesen (20 m³). Bis dahin zählt der Warmwasserzähler (15), danach steckt
  // sein Wasser (4) schon im Kaltwasser.
  const boiler = usage([['za', 'a', 'kaltwasser'], ['wa', 'a', 'warmwasser']], [...read('za', ['2025-09-30', 0], [to, 20]), ...read('wa', [from, 0], ['2025-09-30', 15], [to, 19])],
    [unit('a', { noConnection: ['warmwasser'] })])
  assert.deepEqual([{ from: '2025-01-01', to: '2025-09-30' }, { from: '2025-10-01', to }].map((r) => Math.round(boiler.of.amount(boiler.a, [r], { id: 'A' } as Tenancy))), [15, 20])
})
