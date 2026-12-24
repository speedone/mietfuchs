// „Rendite und Geldfluss“ (#1148) ohne DOM: Zeilen, Blöcke je Objekt, Blatt und Datei nennen dieselben Zahlen.
import { expect, test } from 'vitest'
import { propertyReturnCsv, RETURN_CSV_HEADER } from '../../shared/propertyReturnCsv.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import { noLines, type CashFlowYear, type CashLines } from '../../shared/cashFlow.ts'
import { cashPrint, positionTable } from './cashFlowView'
import { returnFileBlocks, returnPrint, returnView, returnYears, type ReturnPart } from './propertyReturnView'

const plain = (t: string) => t.replace(/\u00a0/g, ' ')
const part = (id: string, years: PropertyReturn['years'], extra: Partial<PropertyReturn> = {}): ReturnPart => ({ id, name: `Haus ${id}`, data: { propertyId: id, propertyName: '', years, cash: [], ...extra } })
const A = part('A', [
  { year: 2024, rentCents: 660_000, priceCents: 40_000_000, from: '2024-10-01' }, { year: 2025, rentCents: 2_640_000, priceCents: 40_000_000, net: { costsCents: 360_000, baseCents: 44_000_000 } }, { year: 2026, rentCents: 2_700_000, priceCents: 40_000_000, running: true },
])
const B = part('B', [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap: 'price' }])
const cells = (rows: readonly { cells: readonly (readonly string[])[] }[]) => rows.map((r) => r.cells.map((c) => plain(c.join('|'))))

test('ein Objekt: Kaltmiete, Kaufpreis und Rendite je Jahr, das Teiljahr gekennzeichnet', () => {
  const v = returnView([A], null, true, 'Haus A')
  expect(cells(v.table.rows)).toEqual([
    ['2024', '6.600,00 €', '400.000,00 €', '1,65 %', '-', 'Nur ab 01.10.2024, nicht hochgerechnet.'],
    ['2025', '26.400,00 €', '400.000,00 €', '6,60 %', '5,18 %|22.800,00 € ÷ 440.000,00 €', '-'],
    ['2026', '27.000,00 €', '400.000,00 €', '6,75 %', '-', 'Laufendes Jahr: Miete laut Vertrag bis 31.12.'],
  ])
  expect([v.years, v.blocks.length, v.missing]).toEqual(['2024 bis 2026', 0, null])
  expect(returnYears([A, B])).toEqual([2024, 2025, 2026])
  expect(returnView([A], { from: 2025, to: 2025 }, true, 'Haus A').rows.map((r) => r.year)).toEqual([2025])
})

test('ohne Kaufpreis ein Strich, keine Null; in der Datei leer', () => {
  const v = returnView([B], null, true, 'Haus B')
  expect(cells(v.table.rows)).toEqual([['2025', '10.000,00 €', '-', '-', '-', 'Kaufpreis fehlt.']])
  expect(v.missing).toBe('purchase')
  expect(propertyReturnCsv(returnFileBlocks(v, 'Haus B'))).toBe(`\ufeff${RETURN_CSV_HEADER}\r\n2025;Haus B;10000,00;;;Kaufpreis fehlt.${';'.repeat(30)}\r\n`)
})

test('mehrere Objekte: Summe nur über Objekte mit Kaufpreis, je Objekt ein Block; Blatt und Datei vollständig', () => {
  const v = returnView([A, B], null, true, 'Alle Objekte')
  expect(cells(v.table.rows)[1]).toEqual(['2025', '26.400,00 €', '400.000,00 €', '6,60 %', '5,18 %|22.800,00 € ÷ 440.000,00 €', 'Ohne Haus B: Kaufpreis fehlt.'])
  expect(v.blocks.map((b) => [b.name, b.sum, b.missing])).toEqual([['Haus A', 'Mietrendite vor Kosten 2025: 6,60 %', null], ['Haus B', 'ohne Rendite', 'purchase']])
  expect(returnPrint(v, 'Alle Objekte', []).sections?.map((s) => s.title)).toEqual(['Alle Objekte · 2024 bis 2026', 'Haus A', 'Haus B'])
  const lines = propertyReturnCsv(returnFileBlocks(v, 'Alle Objekte')).trimEnd().split('\r\n')
  expect(lines[2]).toBe(`2025;Haus A;26400,00;400000,00;6,60;;22800,00;440000,00;5,18${';'.repeat(27)}`)
  expect(lines).toHaveLength(5)
  expect(returnView([A, B], null, false, 'Alle Objekte').blocks).toEqual([])
})

test('gleicher Grund bei mehreren Objekten steht einmal in der Summe', () => {
  const year = (gap: 'price' | 'rentedPrice') => [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap }]
  const list = [B, part('C', year('rentedPrice')), part('D', year('price'))]
  const note = (parts: ReturnPart[]) => returnView(parts, { from: 2025, to: 2025 }, false, 'Alle Objekte').rows[0]?.notes
  expect(note([A, ...list])).toEqual(['Ohne Haus B und Haus D: Kaufpreis fehlt.', 'Ohne Haus C: Kaufpreis des vermieteten Teils fehlt.'])
  expect(note(list)).toEqual(['Haus B und Haus D: Kaufpreis fehlt.', 'Haus C: Kaufpreis des vermieteten Teils fehlt.'])
})

test('zugeklappte Zeile: das letzte volle Jahr, sonst ist das Teiljahr gekennzeichnet', () => {
  const full = { year: 2024, rentCents: 2_640_000, priceCents: 40_000_000 }
  const sold = { year: 2025, rentCents: 220_000, priceCents: 40_000_000, to: '2025-01-31' }
  const sum = (years: PropertyReturn['years']) => returnView([part('A', years), part('B', years)], null, true, 'Alle').blocks[0]?.sum
  expect(sum([full, sold])).toBe('Mietrendite vor Kosten 2024: 6,60 %')
  expect(sum([sold])).toBe('Mietrendite vor Kosten 2025 (Teiljahr): 0,55 %')
  expect(sum([{ ...full, year: 2026, running: true }])).toBe('Mietrendite vor Kosten 2026 (laufendes Jahr): 6,60 %')
})

test('was einzutragen ist: der ganze Preis, der vermietete Teil oder nichts', () => {
  const missing = (gap: 'price' | 'rentedPrice' | 'allSelfUsed') => returnView([part('A', [{ year: 2025, rentCents: 0, priceCents: null, gap }])], null, true, 'A').missing
  expect([missing('price'), missing('rentedPrice'), missing('allSelfUsed')]).toEqual(['purchase', 'purchaseRented', null])
  expect(returnView([A, B], null, false, 'Alle').open).toEqual([{ id: 'B', name: 'Haus B', missing: 'purchase' }])
})

const cash = (year: number, lines: Partial<CashLines>, extra: Partial<Extract<CashFlowYear, { ok: true }>> = {}): CashFlowYear => ({ year, ok: true, lines: { ...noLines(), ...lines }, financing: [], undated: [], ...extra })
const interest = { costItemId: 'k1', description: 'Darlehenszinsen', period: '2025-01', cents: 900_000 }
const C = part('C', [{ year: 2025, rentCents: 2_640_000, priceCents: null, gap: 'price' }], {
  cash: [cash(2024, { taxCosts: 50_000 }), cash(2025, { rent: 2_640_000, taxCosts: 1_260_000, financing: -900_000 }, { financing: [interest], undated: [{ ...interest, costItemId: 'k2', description: 'Reparatur' }] })],
})

test('Geldfluss: Jahre nebeneinander, Abweichungen als Zeilen, Zeilen ohne Betrag fehlen', () => {
  const v = returnView([C], null, true, 'Haus C')
  expect(v.cash.tables).toHaveLength(1)
  const t = v.cash.tables[0]
  expect(t?.columns.map((c) => c.label)).toEqual(['Geldfluss', '2024', '2025'])
  expect(cells(t?.rows ?? [])).toEqual([
    ['Mieten und Vorauszahlungen', '0,00 €', '26.400,00 €'], ['Einnahmen', '0,00 €', '26.400,00 €'],
    ['Kosten laut Steuerübersicht, vor Kürzungen', '500,00 €', '12.600,00 €'], ['Vermutlich Finanzierung (Zinsen, Raten)', '0,00 €', '-9.000,00 €'], ['Kosten', '500,00 €', '3.600,00 €'],
  ])
  expect(t?.foot?.map((c) => plain(c.join('|')))).toEqual(['Geldfluss vor Finanzierung', '-500,00 €', '22.800,00 €'])
  expect(v.cash.financing.map((f) => [f.propertyId, f.year, f.item.costItemId])).toEqual([['C', 2025, 'k1']])
  expect(v.cash.undated.map((f) => f.item.costItemId)).toEqual(['k2'])
  expect(returnYears([C])).toEqual([2024, 2025])
  expect(v.years).toBe('2024 bis 2025')
})

test('Geldfluss: ohne Zahlung ein Strich bei den Einnahmen, viele Jahre in mehreren Tabellen, das Jahr am Hinweis', () => {
  const gone = returnView([part('D', [], { cash: [cash(2025, { taxCosts: 50_000 }, { gap: 'noPayments' })] })], null, true, 'Haus D')
  expect(cells(gone.cash.tables[0]?.rows ?? []).map((r) => r[1])).toEqual(['-', '-', '500,00 €', '500,00 €'])
  expect(gone.cash.tables[0]?.foot?.[1]).toEqual(['-'])
  expect(gone.cash.notes).toEqual(['2025: Miete vereinbart, aber keine Zahlung erfasst.'])
  const many = returnView([part('E', [], { cash: Array.from({ length: 12 }, (_, i) => cash(2014 + i, { rent: 100 })) })], null, true, 'Haus E')
  expect(many.cash.tables.map((t) => t.columns.length - 1)).toEqual([5, 5, 2])
})

test('Geldfluss auf Blatt und in der Datei: dieselben Zahlen, neue Spalten nur am Ende', () => {
  const v = returnView([C], null, true, 'Haus C')
  const sheet = plain(JSON.stringify(returnPrint(v, 'Haus C', [])))
  for (const t of ['Geldfluss vor Finanzierung, vor Einkommensteuer', '22.800,00 €', 'Darlehenszinsen', '-9.000,00 €']) expect(sheet).toContain(t)
  expect(RETURN_CSV_HEADER.startsWith('Jahr;Objekt;Kaltmiete (EUR);Kaufpreis (EUR);Mietrendite vor Kosten (%);Hinweis;')).toBe(true)
  const [head, y2024, y2025] = propertyReturnCsv(returnFileBlocks(v, 'Haus C')).slice(1).split('\r\n').map((l) => l.split(';'))
  const at = (line: string[] | undefined, name: string) => line?.[head?.indexOf(name) ?? -1]
  expect([y2024?.length, y2025?.length]).toEqual([head?.length, head?.length])
  expect([at(y2024, 'Jahr'), at(y2024, 'Kaltmiete (EUR)'), at(y2024, 'Geldfluss vor Finanzierung (EUR)')]).toEqual(['2024', '', '-500,00'])
  expect([at(y2025, 'Vermutlich Finanzierung (EUR)'), at(y2025, 'Einnahmen (EUR)'), at(y2025, 'Kosten (EUR)'), at(y2025, 'Geldfluss vor Finanzierung (EUR)')]).toEqual(['-9000,00', '26400,00', '3600,00', '22800,00'])
})

test('mehrere Objekte: Geldfluss je Objekt im Block, Positionen mit Objekt', () => {
  const v = returnView([A, C], null, true, 'Alle Objekte')
  expect(v.blocks.map((b) => b.cash.tables.length)).toEqual([0, 1])
  expect(v.cash.financing.map((f) => f.name)).toEqual(['Haus C'])
})

// Durchsicht zu Schritt 2
test('Hinweis zum Geldfluss: Jahre in Folge als Spanne', () => {
  const v = returnView([part('G', [], { cash: [2014, 2015, 2016, 2017, 2020, 2021].map((y) => cash(y, { taxCosts: 100 }, { gap: 'noPayments' })) })], null, true, 'Haus G')
  expect(v.cash.notes).toEqual(['2014 bis 2017, 2020, 2021: Miete vereinbart, aber keine Zahlung erfasst.'])
})

test('Jahre ohne Mietverhältnis stehen in einer Zeile, auch mit gekürzten Jahren; die Datei nennt jedes Jahr, ohne Zahlen', () => {
  const gone = Array.from({ length: 17 }, (_, i) => ({ year: 2005 + i, rentCents: 0, priceCents: null, gap: 'noTenancy' as const }))
  const p = part('A', [...gone, { year: 2022, rentCents: 2_640_000, priceCents: 40_000_000 }])
  const v = returnView([p], null, true, 'Haus A')
  expect(cells(v.table.rows)).toEqual([['2005 bis 2021', '-', '-', '-', '-', 'Keine Mietverhältnisse erfasst.'], ['2022', '26.400,00 €', '400.000,00 €', '6,60 %', '-', '-']])
  expect(cells(returnView([p], { from: 2020, to: 2022 }, true, 'Haus A').table.rows)[0]?.[0]).toBe('2020 bis 2021')
  const lines = propertyReturnCsv(returnFileBlocks(v, 'Haus A')).trimEnd().split('\r\n')
  expect(lines).toHaveLength(19)
  expect(lines[1]?.startsWith('2005;Haus A;;;;Keine Mietverhältnisse erfasst.;')).toBe(true)
})

test('viele Objekte ohne Kaufpreis: in der Summe gekürzt, in der Datei alle', () => {
  const list = Array.from({ length: 14 }, (_, i) => part(String(i + 1), [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap: 'price' }]))
  const v = returnView(list, null, false, 'Alle')
  expect(v.rows[0]?.notes).toEqual(['Haus 1, Haus 2 und 12 weitere: Kaufpreis fehlt.'])
  expect(propertyReturnCsv(returnFileBlocks(v, 'Alle'))).toContain('Haus 12, Haus 13 und Haus 14: Kaufpreis fehlt.')
})

test('Blatt: Zwischensummen gekennzeichnet, kurze Tabellen bleiben zusammen, lange dürfen umbrechen', () => {
  const sections = returnPrint(returnView([C], null, true, 'Haus C'), 'Haus C', []).sections ?? []
  const flow = sections.find((s) => s.title?.startsWith('Geldfluss'))
  expect(flow?.groups[0]?.strong?.map((i) => flow.groups[0]?.rows[i]?.[0])).toEqual(['Einnahmen', 'Kosten'])
  expect(sections.every((s) => s.keepGroups)).toBe(true)
  // Eine längere bricht zwischen den Zeilen um, statt vor sich eine halbe Seite leer zu lassen; auf A4 quer stehen sieben Jahre nebeneinander
  const many = returnPrint(returnView([part('M', Array.from({ length: 8 }, (_, i) => ({ year: 2018 + i, rentCents: 1000 + i, priceCents: 40_000_000 })), { cash: Array.from({ length: 8 }, (_, i) => cash(2018 + i, { rent: 100_000, taxCosts: 10_000 })) })], null, true, 'M'), 'M', []).sections ?? []
  expect(many[0]?.keepGroups).toBeUndefined()
  expect(many.filter((s) => s.title?.startsWith('Geldfluss')).map((s) => s.columns?.slice(1).map((c) => c.label))).toEqual([['2018', '2019', '2020', '2021', '2022', '2023', '2024'], ['2025']])
  // Hinweise derselben Jahre stehen auf dem Blatt in einem Absatz, keiner fehlt
  const { cash: view } = returnView([C], null, true, 'Haus C')
  const noted = cashPrint({ ...view, notes: ['2025: Erstens.', '2024, 2025: Drittens.', '2025: Zweitens: Betrag.'] }, 'Haus C', false, false).flatMap((x) => x.notes ?? [])
  expect(noted).toEqual(['2025: Erstens. Zweitens: Betrag.', '2024, 2025: Drittens.'])
  const long = part('L', Array.from({ length: 30 }, (_, i) => ({ year: 1996 + i, rentCents: 1000 + i, priceCents: 40_000_000 })))
  expect(returnPrint(returnView([long], null, true, 'L'), 'L', []).sections?.[0]?.keepGroups).toBeUndefined()
})

test('Positionen vor dem Übergang: einzeln auf Bildschirm und Blatt, ohne Behauptung, wer gezahlt hat', () => {
  const early = { costItemId: 'k3', description: 'Renovierung', period: '2026-01', cents: 800_000 }
  const v = returnView([part('F', [], { cash: [cash(2025, { taxCosts: 800_000, costsBeforePurchase: -800_000 }, { beforePurchase: [early] })] })], null, true, 'Haus F')
  expect(v.cash.early.map((p) => [p.year, p.item.costItemId])).toEqual([[2025, 'k3']])
  const sheet = JSON.stringify(returnPrint(v, 'Haus F', []))
  expect(sheet).toContain('Renovierung')
  expect(sheet).not.toMatch(/Verkäufer/)
})

// ---------- Schritt 4: Geldfluss nach Raten ----------

const bank = { loanId: 'l1', label: 'Bank', source: 'bank' as const, interestCents: 1_093_684, principalCents: 646_316, extraCents: 0, restCents: 0 }
const subsidy = { ...bank, loanId: 'l2', label: 'Förder', interestCents: 213_432, principalCents: 233_214 }
test('Leitbeispiel: Zinsen, Tilgung, „Bleibt übrig“ 933,54 € und 104 % Deckung in eigener Tabelle, auch im Druck', () => {
  const booked = { costItemId: 'z', description: 'Zinsen laut Bank', period: '2026-01', cents: 1_093_684, decision: 'interest' as const, loanId: 'l1', loanLabel: 'Bank' }
  const v = returnView([part('A', [], { cash: [cash(2026, { rent: 2_640_000, taxCosts: 1_453_684, loanInterest: -1_093_684 }, { loans: [bank, subsidy], decided: [booked] })] })], null, true, 'Haus A')
  expect(v.cash.after).toHaveLength(1)
  expect(cells(v.cash.after[0]?.rows ?? [])).toEqual([
    ['Geldfluss vor Finanzierung', '22.800,00 €'], ['Zinsen', '13.071,16 €'], ['Tilgung', '8.795,30 €'], ['Bleibt übrig', '933,54 €'], ['Deckung der Raten', '104 %'],
  ])
  expect(v.cash.decided.map((p) => p.item.costItemId)).toEqual(['z'])
  expect(cells(positionTable('x', v.cash.decided, false).rows)[0]).toContain('Zinsen eines Darlehens|Bank')
  expect(v.cash.missing).toEqual([])
  expect(cashPrint(v.cash, 'Haus A', false, true).map((s) => plain(JSON.stringify(s))).join()).toContain('933,54 €')
})
test('ohne Darlehen keine zweite Tabelle; fehlt ein Jahreswert, ein Strich und der Weg zum jüngsten abgeschlossenen Jahr', () => {
  expect(returnView([part('A', [], { cash: [cash(2025, { rent: 100 })] })], null, true, 'Haus A').cash.after).toEqual([])
  const gap = { ...bank, interestCents: null, principalCents: null }
  const v = returnView([part('A', [], { cash: [cash(2024, { rent: 100 }, { loans: [gap] }), cash(2025, { rent: 100 }, { loans: [gap] }), cash(2026, { rent: 100 }, { loans: [gap], running: true })] })], null, true, 'Haus A')
  expect(cells(v.cash.after[0]?.rows ?? []).find((r) => r[0] === 'Bleibt übrig')).toEqual(['Bleibt übrig', '-', '-', '-'])
  expect(v.cash.missing).toEqual([{ key: 'l1', propertyId: 'A', loanId: 'l1', label: 'Bank', year: 2025 }])
})

// ---------- Schritt 5: Schätzung ----------

const guess = { ...bank, interestCents: null, principalCents: null, restCents: null, estimate: { until: null, interestCents: 1_093_684, principalCents: 646_316, restCents: 0 } }
const guessed = part('A', [], { cash: [cash(2025, { rent: 2_640_000, taxCosts: 360_000 }, { loans: [bank, subsidy] }), cash(2026, { rent: 2_640_000, taxCosts: 360_000 }, { loans: [guess, subsidy] })],
  loanEnds: [{ loanId: 'l1', label: 'Bank', date: '2030-06-30', balanceCents: 25_000_000, ownCents: 15_000_000 }, { loanId: 'l2', label: 'Förder', date: '2029-12-31', reason: 'missingRate' }] })
test('Schätzung: ohne Häkchen ein Strich, mit ihm das Wort an jeder Zahl aus dem geschätzten Darlehen, nicht an der Bank', () => {
  const off = returnView([guessed], null, true, 'Haus A').cash
  expect([off.offersEstimate, off.estimated, off.ends]).toEqual([true, false, null])
  expect(cells(off.after[0]?.rows ?? [])[1]).toEqual(['Zinsen', '13.071,16 €', '-'])
  const v = returnView([guessed], null, true, 'Haus A', true)
  expect(cells(v.cash.after[0]?.rows ?? [])).toEqual([
    ['Geldfluss vor Finanzierung', '22.800,00 €', '22.800,00 €'], ['Zinsen', '13.071,16 €', '13.071,16 €|Schätzung'], ['Tilgung', '8.795,30 €', '8.795,30 €|Schätzung'],
    ['Bleibt übrig', '933,54 €', '933,54 €|Schätzung'], ['Deckung der Raten', '104 %', '104 %|Schätzung'],
  ])
  expect(v.cash.missing.map((m) => m.year), 'der Bankwert bleibt gefragt').toEqual([2026])
  const rows = propertyReturnCsv(returnFileBlocks(v, 'Haus A')).trimEnd().split('\r\n')
  expect(rows.map((r) => r.split(';').at(-1))).toEqual(['Herkunft', 'Bank', 'Schätzung'])
  expect(propertyReturnCsv(returnFileBlocks(returnView([guessed], null, true, 'Haus A'), 'Haus A')).trimEnd().split('\r\n').at(-1)?.split(';').at(-1)).toBe('')
})
test('Schätzung über mehrere Objekte: ein geschätztes Darlehen macht die Summe zur Schätzung, das andere Objekt bleibt ohne', () => {
  const other = part('B', [], { cash: [cash(2026, { rent: 1_000_000 }, { loans: [{ ...subsidy, loanId: 'l3' }] })] })
  const v = returnView([guessed, other], null, true, 'Alle Objekte', true)
  expect(cells(v.cash.after[0]?.rows ?? []).find((r) => r[0] === 'Bleibt übrig')?.[2]).toMatch(/\|Schätzung$/)
  expect(JSON.stringify(v.blocks[1]?.cash.after)).not.toContain('Schätzung')
})
test('Restschuld am Ende der Zinsbindung: nach Tag, mit Anteil und Grund; Blatt mit Wort und Grenzen', () => {
  const v = returnView([guessed], null, true, 'Haus A', true)
  expect(cells(v.cash.ends?.rows ?? [])).toEqual([
    ['Förder', '31.12.2029', '-', '-', 'Dafür fehlt der Sollzins.'], ['Bank', '30.06.2030', '250.000,00 €|Schätzung', '150.000,00 €|Schätzung', '-'],
  ])
  const sheet = JSON.stringify(returnPrint(v, 'Haus A', []))
  for (const text of ['Schätzung', 'Restschuld am Ende der Zinsbindung', 'Bereitstellungszinsen', 'Steuererklärung']) expect(sheet).toContain(text)
  expect(JSON.stringify(returnPrint(returnView([guessed], null, true, 'Haus A'), 'Haus A', []))).not.toContain('Schätzung')
})
