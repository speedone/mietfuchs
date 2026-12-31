// Anlage V, verbilligte oder unentgeltliche Vermietung: Kosten eines anderen Kalenderjahrs, die erst später oder nach dem Verkauf bezahlt sind (#1604). Es zählt
// die Zeit, auf die die Kosten entfallen: der Anteil laut ihrer Abrechnung, und für einen Mieter, den es im Steuerjahr nicht gab, die Quote seines Jahres.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import type { TaxExpenseItem } from '../../shared/types.ts'
import { example, P, rents, stockOf, tenancy, two, unit, type Item } from '../testing/heatingWays.ts'
import { bareRoomStock, BARE_ROOM_WAYS, type CompareStock } from '../testing/kernelStocks.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { rngOf } from '../testing/revertFlows.ts'

const reportOf = (stock: CompareStock, year: number) => taxReportFor(stock, P, year, undefined, { asOf: '2031-03-15' })
const itemOf = (stock: CompareStock, year: number): TaxExpenseItem => reportOf(stock, year).expenses.items[0] ?? assert.fail('Position fehlt')
const partsOf = (stock: CompareStock, year: number): number[] => { const i = itemOf(stock, year); return [i.privateCents, i.gratuitousCents ?? 0, i.deductibleCents] }
const near = (stock: CompareStock, year: number, cut: number, own = 0): void => {
  const [privat = 0, gratuitous = 0, rest = 0] = partsOf(stock, year)
  assert.ok(Math.abs(privat - own) <= 1 && Math.abs(gratuitous - cut) <= 1, `privat ${privat} statt ${own}, gekürzt ${gratuitous} statt ${cut}`)
  assert.equal(privat + gratuitous + rest, itemOf(stock, year).amountCents)
}
const textOf = (stock: CompareStock, year: number): string => itemOf(stock, year).steps.map((x) => `${x.label}: ${x.value}`).join('\n')

const rent = (monthlyCents: number, from = '2020-01') => ({ baseRents: [{ from, monthlyCents }] })
// Versicherung für `period`, bezahlt im Jahr `taxYear`
const vs = (taxYear: number, over: Record<string, unknown> = {}): Item => ({ id: 'vs', propertyId: P, description: 'Versicherung', period: '2026-01', category: 'Sach- und Haftpflichtversicherung', key: 'area', amountCents: 120000, taxYear, ...over } as unknown as Item)
const house = (units: unknown[], tenancies: unknown[], item: Item, property: Record<string, unknown> = {}): CompareStock => ({ ...example({}, [], property), units, tenancies, costItems: [item] } as unknown as CompareStock)
const [A, N, n] = [unit('A', { localRents: rents(200000) }), unit('N'), tenancy('n', 'N')]
// Bis 31.12.2026 zahlt Alt 450 €, mit 600 € Umlagen aus der Abrechnung 2026 sind das 6.000 von 24.000 € ortsüblich, 25 %. Danach zahlt Neu die ortsübliche Miete.
const [old, next] = [tenancy('Alt', 'A', { end: '2026-12-31', ...rent(45000) }), tenancy('Neu', 'A', { start: '2027-01-01', ...rent(200000, '2027-01') })]
const SOLD = { archivedOn: '2027-05-20', archiveReason: 'verkauft' } // Der Juni gehört dem Erwerber, im Besitz sind Januar bis Mai.

test('Bezahlt im Folgejahr: Der Vormieter zählt mit seinem Anteil und seiner Quote, nicht der Nachfolger (#1604)', () => {
  // 1.200 € nach Fläche, A 600 € × 75 % = 450 €. Bisher 0 €, ohne Hinweis.
  near(house([A, N], [old, next, n], vs(2027)), 2027, 45000)
  assert.match(textOf(house([A, N], [old, next, n], vs(2027)), 2027), /600,00 € Anteil Alt laut Abrechnung × 75 % = 450,00 €/)
  // Dasselbe mit 500 € Miete und 1.000 €: Entgelt 6.000 + 500 = 6.500 von 24.000 €, gekürzt 500 × 72,92 % = 364,58 €.
  near(house([A, N], [{ ...old, ...rent(50000) }, next, n], vs(2027, { amountCents: 100000 })), 2027, 36458)
  // Direkt A zugeordnet: Umlage 1.200 €, Entgelt 6.600 von 24.000 € = 27,5 %, gekürzt 1.200 × 72,5 % = 870 €.
  near(house([A, N], [old, next, n], vs(2027, { key: 'direct', directUnitId: 'A' })), 2027, 87000)
  // A ab 2027 selbst genutzt: Die Kosten 2026 bleiben zu 450 € unentgeltlich, privat ist nichts.
  const own = unit('A', { localRents: rents(200000), selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2027-01-01', usage: 'eigen' }] })
  near(house([own, N], [old, n], vs(2027)), 2027, 45000)
})

test('Bezahlt im Folgejahr: Nach Personen verteilt folgt die Kürzung den Personen, nicht der Fläche (#1604)', () => {
  // A mit 25 von 200 m² und 6 von 7 Personen, unentgeltlich (2027 ohne Umlagen, Quote 0): 1.000 × 6/7 = 857,14 €. Nach Fläche waren es 125 €.
  near(house([{ ...A, areaM2: 25 }, { ...N, areaM2: 175 }], [tenancy('a', 'A', { persons: 6 }), n], vs(2027, { key: 'persons', amountCents: 100000 })), 2027, 85714)
  // Zwei Wohnungen mit 3 und 1 Person, 40 und 20 %: 900 × 60 % + 300 × 80 % = 780 €.
  near({ ...two, costItems: [vs(2027, { key: 'persons' })] }, 2027, 78000)
})

test('Bezahlt im Folgejahr: Was erst im Steuerjahr verbilligt ist, kürzt die Kosten davor nicht (#1604)', () => {
  // Vormieter ortsüblich, Nachfolger 40 %
  near(house([A, N], [{ ...old, ...rent(200000) }, { ...next, ...rent(80000, '2027-01') }, n], vs(2027)), 2027, 0)
  // 2026 selbst genutzt, ab 2027 verbilligt: 500 € privat, nichts gekürzt.
  const own = unit('A', { localRents: rents(200000), selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'eigen' }, { from: '2027-01-01', usage: 'vermietet' }] })
  near(house([own, N], [{ ...next, ...rent(80000, '2027-01') }, n], vs(2027, { amountCents: 100000 })), 2027, 0, 50000)
})

test('Nach dem Verkauf bezahlt: dieselbe Kürzung wie bei Zahlung im letzten Jahr des Besitzes (#1604)', () => {
  // Kosten 2027, verkauft im Mai 2027. a: 3 von 4 Personen, 900 €; Januar bis Mai Miete 4.000 € und 5/12 der Umlage, 375 €, von 10.000 € = 43,75 %. b: 300 €, 2.000 + 125 von
  // 10.000 € = 21,25 %. Gekürzt 900 × 56,25 % + 300 × 78,75 % = 506,25 + 236,25 = 742,50 €.
  const sold = (taxYear: number, over = {}): CompareStock => ({ ...two, properties: [{ id: P, kind: 'mfh', ...SOLD }], costItems: [vs(taxYear, { key: 'persons', period: '2027-01', ...over })] } as unknown as CompareStock)
  for (const paid of [2027, 2028]) near(sold(paid), paid, 74250)
  // 6 von 7 Personen auf 25 von 200 m², unentgeltlich bis auf die Umlage: 857,14 × 5/12 = 357,14 von 10.000 € = 3,57 %, gekürzt 857,14 × 96,43 % = 826,53 €.
  const free = (paid: number) => house([{ ...A, areaM2: 25 }, { ...N, areaM2: 175 }], [tenancy('a', 'A', { persons: 6 }), n], vs(paid, { key: 'persons', amountCents: 100000, period: '2027-01' }), SOLD)
  for (const paid of [2027, 2028]) near(free(paid), paid, 82653)
  assert.match(textOf(sold(2028), 2028), /schon verkauft oder übertragen.*vom 01\.01\.2027 bis 31\.05\.2027.*Quote aus 2027/)
  assert.doesNotMatch(textOf(sold(2028), 2028), /das es dann nicht mehr gab/)
})

test('Nach dem Verkauf bezahlt: Der Vormieter eines früheren Jahres zählt mit seiner Quote (#1604)', () => {
  const stock = house([A, N], [old, next, n], vs(2028), SOLD)
  near(stock, 2028, 45000)
  assert.match(textOf(stock, 2028), /für ein Mietverhältnis, das es dann nicht mehr gab, gilt die seines Jahres/)
})

test('Nach dem Verkauf neben Eigennutzung: privat und unentgeltlich folgen demselben Schlüssel (#1604)', () => {
  // E selbst genutzt mit 5 Personen, A mit einer: privat 1.000 × 5/6 = 833,33 €, A 166,67 €. Quote 2027: 4.000 + 5/12 × 166,67 = 4.069,44 von 10.000 €, gekürzt 166,67 × 59,31 % = 98,84 €.
  const stock = house([A, unit('E', { participates: false, selfUsed: true, selfPersons: 5 })], [tenancy('a', 'A', rent(80000))], vs(2028, { key: 'persons', amountCents: 100000, period: '2027-01' }), SOLD)
  near(stock, 2028, 9884, 83333)
})

test('Der Zeitraum liegt ganz nach dem Verkauf: Es zählen die Tage des letzten Jahres im Besitz, wie beim privaten Teil (#1604)', () => {
  // Kosten 2028, bezahlt 2028: Ihre Abrechnung sagt nichts über die Besitzzeit, also nach Fläche. 2027 trägt niemand Umlagen, Quoten 40 und 20 %:
  // 600 × 60 % + 600 × 80 % = 840 €, auch wenn die Mietverhältnisse mit dem Verkauf enden.
  for (const end of [null, '2027-05-31']) {
    const stock = { ...two, properties: [{ id: P, kind: 'mfh', ...SOLD }], tenancies: two.tenancies.map((t) => ({ ...t, end })), costItems: [vs(2028, { key: 'persons', period: '2028-01' })] } as unknown as CompareStock
    near(stock, 2028, 84000)
    assert.match(textOf(stock, 2028), /nach dem Verkauf sagt nichts über Ihre Besitzzeit. Gekürzt ist deshalb nach Wohnfläche/)
  }
  // Neben Eigennutzung mit 3 Personen: je 50 von 100 m², 600 € privat und 600 € unentgeltlich.
  near(house([A, unit('E', { participates: false, selfUsed: true, selfPersons: 3 })], [tenancy('a', 'A')], vs(2028, { key: 'persons', period: '2028-01' }), SOLD), 2028, 60000, 60000)
})

test('Getrennte Heizung, nach dem Verkauf bezahlt: nach dem Schlüssel der Heizkostenabrechnung in der Besitzzeit (#1604)', () => {
  // Heizperiode Oktober 2026 bis September 2027, davon bis Mai im Besitz: 780 € wie im Haus.
  const gas = { id: 'gas', description: 'Gas', amountCents: 120000, key: 'persons' } as unknown as Item
  const s = stockOf({ ...two, properties: [{ id: P, kind: 'mfh', ...SOLD }] } as unknown as CompareStock, [gas], 2027, 'getrennt')
  near({ ...s, costItems: s.costItems.map((c) => ({ ...c, taxYear: 2028 })) } as CompareStock, 2028, 78000)
})

test('Steht im nächstgelegenen Jahr keine Quote fest, zählt das nächste im Zeitraum (#1604)', () => {
  // Haus ab Juli, Kosten Juli 2027 bis Juni 2028, schon 2026 bezahlt. A ab Juli 2027 für 800 €, ortsüblich erst ab 2028 eingetragen: Quote 2028 40 %, 600 × 60 % = 360 €.
  const units = [unit('A', { localRents: rents(200000, '2028-01') }), N]
  const stock = house(units, [tenancy('Neu', 'A', { start: '2027-07-01', ...rent(80000, '2027-07') }), n], vs(2026, { period: '2027-07' }), { periodRules: { startMonth: 7, changes: [] } })
  near(stock, 2026, 36000)
})

test('Bleibt ein Anteil mangels Quote ungekürzt, sagt es auch der Rechenweg der Position (#1604)', () => {
  // Ortsüblich erst ab 2027 eingetragen: Für Alt gibt es 2026 keine Quote.
  const units = [unit('A', { localRents: rents(200000, '2027-01') }), N]
  // Nichts gekürzt, weil Neu ortsüblich zahlt
  const none = house(units, [old, next, n], vs(2027))
  near(none, 2027, 0)
  assert.match(textOf(none, 2027), /Hinweis: Für Alt steht in der Anlage V 2026 keine Quote fest.*bleibt deshalb ungekürzt/)
  assert.equal(itemOf(none, 2027).gratuitousCents, undefined)
  // Daneben ein gekürzter Teil: Haus ab Oktober, Alt 92 und Neu 273 von 365 Tagen; Neu zahlt 40 %: 600 × 273/365 × 60 % = 269,26 €.
  const some = house(units, [old, { ...next, ...rent(80000, '2027-01') }, n], vs(2027, { period: '2026-10' }), { periodRules: { startMonth: 10, changes: [] } })
  near(some, 2027, 26926)
  assert.match(textOf(some, 2027), /Für Alt steht in der Anlage V 2026 keine Quote fest/)
})

test('Die Karte nennt, was auf frühere Mietverhältnisse entfällt, mit Jahr und Quote (#1604)', () => {
  const card = (reportOf(house([A, N], [old, { ...next, ...rent(80000, '2027-01') }, n], vs(2027)), 2027).cheapRent?.units ?? [])[0]
  assert.deepEqual(card?.earlier, [{ tenancyId: 'Alt', tenantName: 'Alt', year: 2026, quotePercent: 25, gratuitousCents: 45000 }])
  assert.equal(card?.gratuitousCents, 45000)
})

test('Durchgehendes Mietverhältnis: Es bleibt bei der Quote des Steuerjahrs, und ein Hinweis nennt beide Quoten und den anderen Betrag (#1604)', () => {
  // Wie oben, 2026 25 %; ab 2027 zahlt derselbe Mieter 2.000 € (100 %). Gebucht 0 €, mit der Quote aus 2026 wären es 600 × 75 % = 450 €.
  const stay = (monthlyCents: number) => tenancy('Alt', 'A', { baseRents: [{ from: '2020-01', monthlyCents: 45000 }, { from: '2027-01', monthlyCents }] })
  const hints = (stock: CompareStock, year: number): [string[], string[]] => {
    const isHint = (x: string): boolean => x.includes('klären Sie das mit Ihrem Steuerberater')
    return [itemOf(stock, year).steps.map((x) => x.value).filter(isHint), (reportOf(stock, year).cheapRent?.units ?? []).flatMap((u) => u.notes ?? []).filter(isHint)]
  }
  const full = house([A, N], [stay(200000), n], vs(2027))
  near(full, 2027, 0)
  const [steps, card] = hints(full, 2027)
  assert.equal(steps.length, 1)
  assert.deepEqual(card, steps.map((x) => x.replace('entfallen, wären ', 'entfallen, wären für diese Wohnung ')))
  assert.match(steps[0] ?? '', /Alt 2026 25 % statt 100 % im Jahr 2027.*450,00 € statt 0,00 €.*so hoch, dass Mietfuchs.*nichts kürzt.*Sie ziehen womöglich zu viel ab/)
  // 2027 zu 40 %: gebucht 600 × 60 % = 360 €
  const some = house([A, N], [stay(80000), n], vs(2027))
  near(some, 2027, 36000)
  assert.match(hints(some, 2027)[0][0] ?? '', /25 % statt 40 % im Jahr 2027.*450,00 € statt 360,00 €/)
  // Haus ab Oktober: 92 von 365 Tagen in 2026. Die Kosten dieser Abrechnung zählen nicht zur Quote des Kalenderjahrs, 2026 also 5.400 von 24.000 € = 22,5 %: 600 × 92/365 × 77,5 % = 117,21 €.
  const autumn = house([A, N], [stay(200000), n], vs(2027, { period: '2026-10' }), { periodRules: { startMonth: 10, changes: [] } })
  near(autumn, 2027, 0)
  assert.match(hints(autumn, 2027)[0][0] ?? '', /Alt 2026 22,5 % statt 100 % im Jahr 2027.*117,21 € statt 0,00 €/)
  // Nach dem Verkauf gilt die Quote des letzten Jahres im Besitz
  const sold = house([A, N], [stay(200000), n], vs(2028), SOLD)
  near(sold, 2028, 0)
  assert.match(hints(sold, 2028)[0][0] ?? '', /25 % statt 100 % im Jahr 2027.*450,00 € statt 0,00 €/)
  // Kein Hinweis: rechtzeitig bezahlt, in beiden Jahren ortsüblich, oder 2026 steht keine Quote fest
  assert.deepEqual(hints(house([A, N], [stay(200000), n], vs(2026)), 2026), [[], []])
  assert.deepEqual(hints(house([A, N], [tenancy('Alt', 'A', rent(200000)), n], vs(2027)), 2027), [[], []])
  assert.deepEqual(hints(house([unit('A', { localRents: rents(200000, '2027-01') }), N], [stay(200000), n], vs(2027)), 2027), [[], []])
})

const hintsOf = (stock: CompareStock, year: number): { steps: string[]; cards: Record<string, string[]> } => {
  const r = reportOf(stock, year)
  const other = (list: readonly string[]): string[] => list.filter((x) => x.includes('dort galt eine andere Quote'))
  return { steps: other(r.expenses.items.flatMap((i) => i.steps.map((x) => x.value))), cards: Object.fromEntries((r.cheapRent?.units ?? []).map((u) => [u.unitId, other(u.notes ?? [])])) }
}
const changing = (id: string, unitId: string, before: number, after: number) => tenancy(id, unitId, { baseRents: [{ from: '2020-01', monthlyCents: before }, { from: '2027-01', monthlyCents: after }] })
test('Andere Quote im Jahr der Kosten: „zu viel ab“ folgt dem Vorzeichen, auch bei Gutschriften (#1604)', () => {
  // Mehr unentgeltlich heißt weniger Abzug. Bei einer Gutschrift ist der größere Betrag der weniger negative.
  for (const amountCents of [120000, -120000]) for (const [before, after] of [[45000, 80000], [80000, 45000]] as const) {
    const { steps, cards } = hintsOf(house([A, N], [changing('Alt', 'A', before, after), n], vs(2027, { amountCents })), 2027)
    assert.equal(steps.length, 1)
    assert.equal(cards.A?.length, 1)
    for (const text of [...steps, ...cards.A ?? []]) assert.equal(text.includes('Sie ziehen womöglich zu viel ab'), (before < after) === (amountCents > 0), `${amountCents}, ${before} → ${after}: ${text}`)
  }
})

test('Andere Quote im Jahr der Kosten: je Wohnung ein Satz mit ihren Summen, erst ab 10 € (#1604)', () => {
  const many = (tenancies: unknown[], units: unknown[], amounts: number[]): CompareStock => ({ ...house(units, tenancies, vs(2027)), costItems: amounts.map((amountCents, i) => vs(2027, { id: `v${i}`, description: `Position ${i + 1}`, amountCents })) } as unknown as CompareStock)
  // 816 statt 800 €: Jede Position ändert sich um weniger als 1 €, zusammen unter 10 €.
  const small = hintsOf(many([changing('Alt', 'A', 80000, 81600), n], [A, N], [7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000]), 2027)
  assert.equal(small.steps.length, 8)
  assert.deepEqual(small.cards, { A: [] })
  // Zwei Wohnungen: jede Karte nennt nur ihren Teil, beide Positionen in einem Satz.
  const B = unit('B', { localRents: rents(200000) })
  const two = many([changing('Alt', 'A', 40000, 80000), changing('Bea', 'B', 20000, 200000)], [A, B], [100000, 60000])
  const { steps, cards } = hintsOf(two, 2027)
  assert.equal(steps.length, 2)
  for (const text of steps) assert.match(text, /Alt 2026 .*; Bea 2026 .*für Bea nichts kürzt/)
  const amounts = Object.fromEntries((['A', 'B'] as const).map((id) => {
    assert.equal(cards[id]?.length, 1, id)
    const text = cards[id]?.[0] ?? ''
    assert.match(text, /^„Position 1“, „Position 2“: Diese Kosten/)
    assert.equal(text.includes('Bea'), id === 'B')
    const m = /wären für diese Wohnung (\S+) € statt (\S+) €/.exec(text) ?? assert.fail(text)
    return [id, [m[1], m[2]].map((x) => Math.round(Number((x ?? '').replaceAll('.', '').replace(',', '.')) * 100))]
  }))
  // Umlagen 2026 je 800 €: A 5.600 von 24.000 € = 23,33 %, B 3.200 = 13,33 %. A 2027 9.600 = 40 %, B ortsüblich. 800 × 76,67 %, 800 × 86,67 %, 800 × 60 %.
  assert.deepEqual(amounts, { A: [61333, 48000], B: [69333, 0] })
  // Heben sich Rechnung und Gutschrift auf, bleibt die Karte leer.
  const even = hintsOf(many([changing('Alt', 'A', 45000, 80000), n], [A, N], [120000, -120000]), 2027)
  assert.equal(even.steps.length, 2)
  assert.deepEqual(even.cards, { A: [] })
})

// A bis 31.03.2027 für 500 € vermietet, danach selbst genutzt; Verkauf im Mai 2027. Von 151 Tagen im Besitz sind 90 verbilligt und 61 privat.
const movedIn = unit('A', { localRents: rents(200000), selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2027-04-01', usage: 'eigen' }] })
const untilMarch = tenancy('a', 'A', { end: '2027-03-31', ...rent(50000) })
test('Nach dem Verkauf bezahlt, die Wohnung zuletzt selbst genutzt: gekürzt wie bei Zahlung vor dem Verkauf (#1604)', () => {
  const at = (taxYear: number, over = {}) => house([movedIn, N], [untilMarch, n], vs(taxYear, { period: '2027-01', amountCents: 100000, ...over }), SOLD)
  // Quote Januar bis März: 1.500 € und 123,29 € Umlage von 6.000 € = 27,05 %. Privat 500 × 61/151 = 201,99 €, gekürzt 500 × 90/151 × 72,95 % = 217,39 €.
  // Nicht umlagefähig: Quote 25 %, gekürzt 298,01 × 75 % = 223,51 €.
  for (const paid of [2027, 2028]) {
    near(at(paid), paid, 21739, 20199)
    near(at(paid, { category: 'Nicht umlagefähig' }), paid, 22351, 20199)
  }
  // Bis Februar für 400 €, 1.200 € nach Fläche: 59 von 151 Tagen, Umlage 600 × 59/365 = 96,99 €, Quote 896,99 von 4.000 € = 22,42 %. Gekürzt 600 × 59/151 × 77,58 % = 181,87 €, privat 600 × 92/151 = 365,56 €.
  const february = { ...movedIn, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2027-03-01', usage: 'eigen' }] }
  for (const paid of [2027, 2028]) near(house([february, N], [tenancy('a', 'A', { end: '2027-02-28', ...rent(40000) }), n], vs(paid, { period: '2027-01' }), SOLD), paid, 18187, 36556)
})

test('Nach dem Verkauf: Eine im letzten Jahr des Besitzes durchgehend selbst genutzte Wohnung bekommt keine leere Karte (#1604)', () => {
  const own = unit('A', { localRents: rents(200000), selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'eigen' }] })
  assert.equal(reportOf(house([own, N], [n], vs(2028, { period: '2027-01' }), SOLD), 2028).cheapRent ?? null, null)
})

test('Invariante: Dieselben Kosten, vor oder nach dem Verkauf bezahlt, ergeben dieselbe Aufteilung (#1604)', () => {
  let [cut, own, moved] = [0, 0, 0]
  for (let seed = 1; seed <= 150; seed++) {
    const next = rngOf(seed)
    const pick = <T>(...list: T[]): T => list[Math.floor(next() * list.length)] as T
    const units: unknown[] = []
    const tenancies: unknown[] = []
    for (const id of ['A', 'B', 'C']) {
      const change = pick(null, '2027-02-01', '2027-03-15', '2027-04-01')
      const kind = pick('vermietet', 'einzug', 'auszug', 'eigen')
      const usage = { vermietet: [['2000-01-01', 'vermietet']], eigen: [['2000-01-01', 'eigen']], einzug: [['2000-01-01', 'vermietet'], [change ?? '2027-04-01', 'eigen']], auszug: [['2000-01-01', 'eigen'], [change ?? '2027-04-01', 'vermietet']] }[kind]
      if (kind === 'einzug' || kind === 'auszug') moved++
      units.push(unit(id, { areaM2: pick(30, 50, 80), localRents: rents(200000), selfPersons: pick(1, 2), usageChanges: usage.map(([from = '', use]) => ({ from, usage: use as 'eigen' })) }))
      const day = change ?? '2027-04-01'
      const before = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)
      if (kind !== 'eigen') tenancies.push(tenancy(`t${id}`, id, { persons: pick(1, 2, 4), start: kind === 'auszug' ? day : '2020-01-01', end: kind === 'einzug' ? before : null, ...rent(pick(0, 40000, 80000, 200000)) }))
    }
    const property = { archivedOn: `2027-${pick('05', '06', '09', '12')}-20`, archiveReason: 'verkauft' }
    const over = { key: pick('area', 'persons', 'units', 'direct'), directUnitId: 'A', period: pick('2026-01', '2027-01'), category: pick('Sach- und Haftpflichtversicherung', 'Nicht umlagefähig') }
    const [early = [], late = []] = [2027, 2028].map((paid) => partsOf(house(units, tenancies, vs(paid, over), property), paid))
    assert.ok(early.every((x, i) => Math.abs(x - (late[i] ?? 0)) <= 2), `Startwert ${seed}, ${JSON.stringify(over)}: ${early.join(' / ')} vor, ${late.join(' / ')} nach dem Verkauf`)
    if (early[1]) cut++
    if (early[0]) own++
  }
  assert.ok(cut > 50 && own > 50 && moved > 50, `${cut} gekürzt, ${own} privat, ${moved} Nutzungswechsel`)
})

test('Zimmer ohne Fläche am Zähler der Wohnung: Die Kürzung rechnet mit derselben geschätzten Fläche wie die Abrechnung (#1604, #1615)', () => {
  const withRents = (s: CompareStock): CompareStock => ({ ...s, units: s.units.map((u) => ({ ...u, localRents: rents(200000) })), tenancies: s.tenancies.map((t, i) => ({ ...t, ...rent([40000, 80000, 200000][i % 3] ?? 0) })) }) as unknown as CompareStock
  const rowOf = (s: CompareStock, year: number): TaxExpenseItem => taxReportFor(s, 'h', year, undefined, { asOf: '2031-03-15' }).expenses.items.find((x) => x.costItemId === 'wasser') ?? assert.fail('Wasser fehlt')
  let [cut, late, bought] = [0, 0, 0]
  for (let seed = 0; seed < 6 * BARE_ROOM_WAYS; seed++) for (const [paid, sold] of [[2025], [2026], [2025, '2025-08-20'], [2026, '2025-08-20'], [2026, '2025-01-20']] as [number, string?][]) {
    const bare = withRents(bareRoomStock(seed))
    if (sold) bare.properties = (bare.properties ?? []).map((p) => ({ ...p, ownershipTransferOn: null, archivedOn: sold, archiveReason: 'verkauft' as const }))
    bare.costItems = bare.costItems.map((x) => ({ ...x, taxYear: paid }))
    // Von Hand eingetragen, was die Schätzung einsetzt: die mittlere Fläche der beteiligten Zimmer, ohne eine zu gleichen Teilen.
    const snapshot = snapshotFor(bare, 'h', calendarYearPeriod(2025))
    const [areas, estimates] = [snapshot.rooms?.rawArea, [...snapshot.rooms?.estimates?.values() ?? []]]
    const byHand = { ...bare, units: bare.units.map((u) => (u.parentUnitId ? { ...u, areaM2: estimates.some((x) => x.average === 0 && x.estimated.some((r) => r.id === u.id)) ? 1 : areas?.get(u.id) ?? u.areaM2 } : u)) }
    const [a, b] = [rowOf(bare, paid), rowOf(byHand, paid)]
    assert.ok(Math.abs((a.gratuitousCents ?? 0) - (b.gratuitousCents ?? 0)) <= 2 && Math.abs(a.privateCents - b.privateCents) <= 2,
      `Startwert ${seed}, bezahlt ${paid}, verkauft ${sold}: gekürzt ${a.gratuitousCents} statt ${b.gratuitousCents}, privat ${a.privateCents} statt ${b.privateCents}`)
    if (a.gratuitousCents) { cut++; if (paid === 2026) late++; if (bare.properties?.[0]?.ownershipTransferOn) bought++ }
  }
  assert.ok(cut > 100 && late > 50 && bought > 30, `${cut} gekürzt, ${late} spät bezahlt, ${bought} im Kaufjahr`)
})
