// „Überschuss je Objekt über die Jahre“ (#1100): Auswahl der Zeilen, Veränderung zum Vorjahr, Texte,
// Diagramm, Jahre, Gruppen, Blatt und Datei.
// Die Zahlen selbst kommen vom Server (Gleichheit mit der Steuer in server/test/api-steuer-gesamt.test.ts).
import { expect, test } from 'vitest'
import { addSurplus, changeOf, percentText, surplusRows, type SurplusProperty, type SurplusSums, type SurplusYears } from '../../shared/surplusYears.ts'
import { surplusCsv } from '../../shared/surplusCsv.ts'
import { silentText, signedEuro, surplusChartOf, surplusChosen, surplusFileBlocks, surplusPrint, surplusView } from './surplusView'

// fmtEuro setzt ein geschütztes Leerzeichen vor €
const ALL = (): readonly SurplusProperty[] => DATA.properties
const one = (id: string): SurplusProperty[] => DATA.properties.filter((p) => p.propertyId === id)
const plain = (t: string) => t.replace(/\u00a0/g, ' ')
const sums = (income: number, deductible: number) => ({ incomeCents: income, deductibleCents: deductible, surplusCents: income - deductible })
const DATA: SurplusYears = {
  fromYear: 2020, toYear: 2026,
  properties: [
    { propertyId: 'p1', name: 'Haus Eins', cells: [
      { year: 2021, ok: true, sums: sums(600_000, 100_000) },
      { year: 2022, ok: true, sums: sums(660_000, 110_000) },
      { year: 2023, ok: false, error: 'Teilbetrag abgeflossen.' },
      { year: 2024, ok: true, sums: sums(660_000, 160_000) },
      { year: 2026, ok: true, sums: sums(0, 50_000) },
    ] },
    { propertyId: 'p2', name: 'Wohnung', cells: [{ year: 2022, ok: true, sums: sums(0, 0) }, { year: 2023, ok: true, sums: sums(100_000, 0) }] },
  ],
  totals: [
    { year: 2021, sums: sums(600_000, 100_000), failed: [] },
    { year: 2022, sums: sums(660_000, 110_000), failed: [] },
    { year: 2023, sums: sums(100_000, 0), failed: ['Haus Eins'] },
  ],
}

test('Veränderung: Betrag immer, Prozent nur bei einem Vorjahr ungleich 0, bezogen auf dessen Betrag', () => {
  expect(changeOf(550_000, 500_000)).toEqual({ cents: 50_000, percentTenths: 100 })
  expect(changeOf(-100, 0)).toEqual({ cents: -100, percentTenths: null })
  // Vorjahr Verlust: weniger Verlust ist ein Plus
  expect(changeOf(-50_000, -100_000)).toEqual({ cents: 50_000, percentTenths: 500 })
  expect(changeOf(1, 3)).toEqual({ cents: -2, percentTenths: -667 })
  // Halbe Zehntel runden vom Nullpunkt weg, in beide Richtungen gleich (Durchsicht C2)
  expect(changeOf(2001, 2000)).toEqual({ cents: 1, percentTenths: 1 })
  expect(changeOf(1999, 2000)).toEqual({ cents: -1, percentTenths: -1 })
  expect([percentText(100), percentText(-667), percentText(0), percentText(null), percentText(5)]).toEqual(['+10,0 %', '-66,7 %', '0,0 %', '', '+0,5 %'])
})

test('ein Objekt: seine Jahre; Veränderung nur gegen ein gezeigtes Vorjahr, nicht über eine Lücke oder einen Fehler', () => {
  const rows = surplusRows(one('p1'))
  expect(rows.map((r) => r.year)).toEqual([2021, 2022, 2023, 2024, 2026])
  expect(rows.map((r) => (r.ok ? r.change : 'Fehler'))).toEqual([null, { cents: 50_000, percentTenths: 100 }, 'Fehler', null, null])
  expect(surplusRows([])).toEqual([])
})

test('mehrere Objekte: die Summen wie `totals`; fehlt eins, nennt die Zeile es und hat keine Veränderung, auch nicht im Jahr danach', () => {
  const rows = surplusView(ALL(), null, false).rows
  expect(rows.map((r) => [r.year, r.ok && r.sums.surplusCents, plain(r.changeAmount), r.changePercent, r.note])).toEqual([
    [2021, 500_000, '', '', ''],
    [2022, 550_000, '+500,00 €', '+10,0 %', ''],
    [2023, 100_000, '', '', 'Ohne Haus Eins: dort nicht berechnet.'],
    [2024, 500_000, '', '', ''],
    [2026, -50_000, '', '', ''],
  ])
  for (const t of DATA.totals) expect(rows.find((r) => r.year === t.year)).toMatchObject({ sums: t.sums, failed: t.failed })
})

test('ein Jahr, in dem sich kein gewähltes Objekt rechnen ließ: der Grund statt 0,00', () => {
  const failed: SurplusProperty = { propertyId: 'x', name: 'Haus Drei', cells: [{ year: 2023, ok: false, error: 'Datum fehlt.' }] }
  const rows = surplusView([...one('p1'), failed], { from: 2023, to: 2023 }, false).rows
  expect(rows).toEqual([expect.objectContaining({ year: 2023, ok: false, note: 'Nicht berechnet: Haus Eins: Teilbetrag abgeflossen. Haus Drei: Datum fehlt.' })])
  const print = surplusPrint(surplusView([...one('p1'), failed], { from: 2023, to: 2023 }, false), '2 Objekte', null, [])
  expect(print.sections?.[0]?.groups[0]?.rows[0]?.slice(0, 5)).toEqual(['2023', '-', '-', '-', '-'])
})

test('gewählte Jahre: Das erste gezeigte behält seine Veränderung zum Jahr davor', () => {
  const v = surplusView(one('p1'), { from: 2022, to: 2024 }, false)
  expect(v.rows.map((r) => r.year)).toEqual([2022, 2023, 2024])
  expect(plain(v.rows[0]?.changeAmount ?? '')).toBe('+500,00 €')
  expect(v.years).toBe('2022 bis 2024')
  expect(surplusView(one('p1'), { from: 2025, to: 2025 }, false)).toMatchObject({ rows: [], years: '' })
})

test('nach Objekt: Summe je Objekt über die gezeigten Jahre ergibt die Gesamtsumme; ein Jahr mit Fehler und ein Objekt ohne Zahlen sind genannt', () => {
  const quiet: SurplusProperty = { propertyId: 'q', name: 'Garagen', cells: [] }
  const v = surplusView([...ALL(), quiet], { from: 2022, to: 2023 }, true)
  expect(v.blocks.map((b) => [b.name, b.rows.map((r) => r.year)])).toEqual([['Haus Eins', [2022, 2023]], ['Wohnung', [2022, 2023]]])
  expect(v.perProperty.map((p) => [p.name, p.sums?.surplusCents, p.note])).toEqual([['Haus Eins', 550_000, 'Ohne 2023: nicht berechnet.'], ['Wohnung', 100_000, '']])
  expect(v.total).toMatchObject({ name: 'Summe über 2 Objekte', sums: sums(760_000, 110_000), note: 'Ohne Haus Eins (2023): dort nicht berechnet.' })
  expect(silentText(v, { from: 2022, to: 2023 })).toBe('Ohne Einnahmen und Werbungskosten 2022 bis 2023: Garagen.')
  // Ohne Gruppen keine Übersicht, das stille Objekt bleibt genannt
  expect(surplusView([...ALL(), quiet], null, false)).toMatchObject({ blocks: [], total: null, silent: ['Garagen'] })
})

test('eine weitere wahlfreie Zahl der Antwort geht in jeder Summe auf (#1119), 0 bleibt weg', () => {
  const extra = (cents: number) => ({ ...sums(100, 0), arrearsClaimVatCents: cents }) as SurplusSums
  expect(addSurplus([extra(19), sums(1, 0), extra(1)])).toEqual({ ...sums(201, 0), arrearsClaimVatCents: 20 })
  expect(addSurplus([{ ...sums(1, 0), rentElsewhereCents: 0 }])).toEqual(sums(1, 0))
})

test('„Mieten in einem anderen Programm“ nennt in der Summe das Objekt, je Objekt nicht; in Tabelle, Summe und Datei gleich', () => {
  const outside: SurplusProperty = { propertyId: 'a', name: 'Altbau', cells: [{ year: 2022, ok: true, sums: { ...sums(0, 0), rentElsewhereCents: 500 } }] }
  const v = surplusView([...one('p1'), outside], { from: 2022, to: 2022 }, true)
  const named = 'Einnahmen unvollständig: Mieten in einem anderen Programm (Altbau)'
  expect(v.rows[0]?.note).toBe(`${named}.`)
  expect(v.total?.note).toBe(`${named}.`)
  expect(v.perProperty[1]?.note).toBe('Einnahmen unvollständig: Mieten in einem anderen Programm.')
  expect(surplusCsv([{ name: 'Alle', rows: v.rows }])).toContain(named)
})

test('nach der Archivierung: Die Lücke hat einen Satz, am Objekt, auf dem Blatt und in der Summe je Objekt', () => {
  const sold: SurplusProperty = { propertyId: 's', name: 'Verkauft', archivedOn: '2022-06-30', cells: [2021, 2022, 2025].map((year) => ({ year, ok: true as const, sums: sums(100, 0) })) }
  const text = 'Archiviert 2022; danach ohne Einnahmen und Werbungskosten und deshalb nicht gezeigt: 2023, 2024.'
  const alone = surplusView([sold], null, false)
  expect(alone.gap).toBe(text)
  expect(surplusPrint(alone, 'Verkauft', null, []).sections?.[0]?.notes).toContain(text)
  const grouped = surplusView([...one('p1'), sold], null, true)
  expect([grouped.gap, grouped.perProperty[1]?.note, grouped.blocks[1]?.gap]).toEqual(['', text, text])
  expect(surplusPrint(grouped, 'Alle', null, []).sections?.at(-1)?.notes).toEqual([text])
  expect(surplusView([sold], { from: 2021, to: 2022 }, false).gap).toBe('')
})

test('Texte: Vorzeichen am Betrag', () => {
  expect([signedEuro(100), signedEuro(-100), signedEuro(0)].map(plain)).toEqual(['+1,00 €', '-1,00 €', '0,00 €'])
})

test('Diagramm: Jahre mit Zahlen, drei Reihen; ein Jahr mit Fehler fehlt darin', () => {
  const chart = surplusChartOf(surplusRows(one('p1')))
  expect(chart.categories).toEqual(['2021', '2022', '2024', '2026'])
  expect(chart.series.map((s) => [s.label, s.values])).toEqual([
    ['Einnahmen', [600_000, 660_000, 660_000, 0]],
    ['Werbungskosten', [100_000, 110_000, 160_000, 50_000]],
    ['Überschuss', [500_000, 550_000, 500_000, -50_000]],
  ])
})

test('Blatt und Datei: jede Tabelle nennt im wiederholten Kopf Objekt, Bericht und Jahre; die Datei hat gruppiert keine Summenzeile', () => {
  const v = surplusView(ALL(), null, true)
  const sheet = surplusPrint(v, 'Alle Objekte', null, [])
  expect(sheet.sections?.map((s) => [s.title, s.headed])).toEqual([
    ['Alle Objekte · Überschuss nach Anlage V je Kalenderjahr · 2021 bis 2026', true],
    ['Summe je Objekt · 2021 bis 2026', true],
    ['Haus Eins · Überschuss nach Anlage V je Kalenderjahr · 2021 bis 2026', true],
    ['Wohnung · Überschuss nach Anlage V je Kalenderjahr · 2021 bis 2026', true],
  ])
  const names = (blocks: Parameters<typeof surplusCsv>[0]) => surplusCsv(blocks).trimEnd().split('\r\n').slice(1).map((l) => l.split(';').slice(0, 2).join(' '))
  expect(names(surplusFileBlocks(v, 'Alle Objekte'))).toEqual(['2021 Haus Eins', '2022 Haus Eins', '2023 Haus Eins', '2024 Haus Eins', '2026 Haus Eins', '2022 Wohnung', '2023 Wohnung'])
  expect(names(surplusFileBlocks(surplusView(ALL(), { from: 2022, to: 2022 }, false), 'Alle Objekte'))).toEqual(['2022 Alle Objekte'])
})

test('ohne gewähltes Objekt alle, sonst die gewählten in ihrer Reihenfolge', () => {
  expect(surplusChosen(DATA, [], true)).toEqual(DATA.properties)
  expect(surplusChosen(DATA, [{ id: 'p2' }, { id: 'weg' }], false).map((p) => p.name)).toEqual(['Wohnung'])
})
