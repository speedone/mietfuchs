// Die Kontrollansicht der Abrechnung (#321): reine Anzeige aus der vorhandenen Abrechnung.
import { expect, test } from 'vitest'
import type { LandlordPart, Settlement, SettlementRow, Statement } from './types'
import { fmtEuro } from './api'
import { controlView } from './controlView'
import { landlordReasonText } from './landlordReasons'

const row = (id: string, share: number, extra: Partial<SettlementRow> = {}): SettlementRow => ({
  costItemId: id, category: 'Grundsteuer', description: `Position ${id}`, totalCents: 1000, keyLabel: 'Wohnfläche', shareCents: share, ...extra,
})
const landlordRow = (id: string, parts: LandlordPart[], extra: Partial<SettlementRow> = {}): SettlementRow =>
  row(id, parts.reduce((a, p) => a + p.cents, 0), { landlordParts: parts, ...extra })

function statement(id: string, name: string, rows: SettlementRow[], prepayment = 0): Statement {
  const total = rows.reduce((a, r) => a + r.shareCents, 0)
  return {
    tenancyId: id, unitId: `u-${id}`, tenantName: name, unitName: `Wohnung ${id}`, persons: 1, days: 365, personDays: 365,
    periodStart: '2025-01-01', periodEnd: '2025-12-31', rows, totalShareCents: total, total35aCents: 0,
    prepaymentCents: prepayment, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: prepayment - total,
  }
}

type Parts = Pick<Settlement, 'statements' | 'landlord'>
const settle = (statements: Statement[], landlordRows: SettlementRow[]): Parts => ({
  statements,
  landlord: { rows: landlordRows, totalCents: landlordRows.reduce((a, r) => a + r.shareCents, 0) },
})

test('je Position stehen Mieter und Gründe des Vermieters nebeneinander, die Summe geht gegen den Rechnungsbetrag auf', () => {
  const view = controlView(settle(
    [statement('a', 'Anna', [row('k1', 400)], 500), statement('b', 'Ben', [row('k1', 300)], 200)],
    [landlordRow('k1', [{ reason: 'selfUse', cents: 200 }, { reason: 'vacancy', cents: 100 }])],
  ))
  expect(view.tenants.map((t) => t.name)).toEqual(['Anna', 'Ben'])
  expect(view.landlordColumns.map((c) => c.label)).toEqual(['Eigennutzung', 'Leerstand'])
  const [item] = view.items
  expect(item).toMatchObject({ id: 'k1', totalCents: 1000, tenantCents: [400, 300], landlordCents: [200, 100], sumCents: 1000, differenceCents: 0 })
  expect(view.hasDifference).toBe(false)
  expect(view.tenants.map((t) => [t.costCents, t.prepaymentCents, t.balanceCents])).toEqual([[400, 500, 100], [300, 200, -100]])
})

// Systemprüfung: Die Zeile hieß „Saldo (Nachzahlung, bei Guthaben negativ)“ und zeigte den Saldo der Abrechnung, der bei
// einem Guthaben positiv ist (Vorauszahlung minus Kosten). Jetzt steht das Ergebnis in Worten wie in der Übersicht.
test('das Ergebnis je Mieter steht in Worten: Guthaben bei mehr Vorauszahlung als Kosten, sonst Nachzahlung', () => {
  const view = controlView(settle(
    [statement('a', 'Anna', [row('k1', 30000)], 180000), statement('b', 'Ben', [row('k1', 50000)], 20000), statement('c', 'Cem', [row('k1', 20000)], 20000)],
    [],
  ))
  expect(view.tenants.map((t) => t.result.replace(/[\u00a0\u202f]/g, ' '))).toEqual(['Guthaben 1.500,00 €', 'Nachzahlung 300,00 €', 'ausgeglichen'])
})

test('ein Mieter ohne Zeile in einer Position steht dort mit 0, ein Grund ohne Wert ebenfalls', () => {
  const view = controlView(settle(
    [statement('a', 'Anna', [row('k1', 600), row('k2', 500)]), statement('b', 'Ben', [row('k1', 400)])],
    [landlordRow('k2', [{ reason: 'flatRate', cents: 500 }], { totalCents: 1000 })],
  ))
  expect(view.landlordColumns.map((c) => c.label)).toEqual(['Betriebskostenpauschale'])
  expect(view.items.map((i) => [i.id, i.tenantCents, i.landlordCents, i.differenceCents])).toEqual([
    ['k1', [600, 400], [0], 0],
    ['k2', [500, 0], [500], 0],
  ])
})

test('eine Differenz wird benannt und nicht verborgen', () => {
  const view = controlView(settle([statement('a', 'Anna', [row('k1', 400)])], [landlordRow('k1', [{ reason: 'selfUse', cents: 500 }])]))
  expect(view.items[0]).toMatchObject({ sumCents: 900, differenceCents: -100 })
  expect(view.hasDifference).toBe(true)
})

test('Zeilen ohne eigene Kostenposition stehen gesondert und fließen nicht in die Summenprüfung', () => {
  const view = controlView(settle(
    [statement('a', 'Anna', [row('k1', 700), row('co2:p1:2025', -50, { kind: 'co2Relief', category: 'Heizung', description: 'CO₂-Anteil Vermieter', totalCents: 0 })]),
     statement('b', 'Ben', [row('k1', 300)])],
    [landlordRow('co2:p1:2025', [{ reason: 'co2Share', cents: 50 }], { totalCents: 0 })],
  ))
  expect(view.items.map((i) => i.id)).toEqual(['k1'])
  expect(view.items[0]).toMatchObject({ sumCents: 1000, differenceCents: 0 })
  expect(view.hasDifference).toBe(false)
  expect(view.extras).toHaveLength(1)
  expect(view.extras[0]).toMatchObject({ id: 'co2:p1:2025', tenantCents: [-50, 0], landlordCents: 50, sumCents: 0 })
  expect(view.tenants[0]).toMatchObject({ costCents: 650 })
})

test('Pseudo-Kennungen ohne kind (Zeile des Vermieters) zählen ebenfalls als Zeile ohne Position', () => {
  const view = controlView(settle([], [landlordRow('gmodg:p1:2025', [{ reason: 'gmodgShare', cents: 80 }], { totalCents: 80 })]))
  expect(view.items).toEqual([])
  expect(view.extras.map((e) => e.id)).toEqual(['gmodg:p1:2025'])
})

test('eine ältere Abrechnung ohne Zerlegung zeigt den Grund pauschal in einer Spalte', () => {
  const view = controlView(settle(
    [statement('a', 'Anna', [row('k1', 700)])],
    [row('k1', 300)],
  ))
  expect(view.landlordColumns).toEqual([{ key: 'legacy', label: 'Vermieter (Grund pauschal)' }])
  expect(view.items[0]).toMatchObject({ landlordCents: [300], differenceCents: 0 })
  expect(view.legacy).toBe(true)
})

test('weicht die Summe der Zeilen eines Mieters von seinen Gesamtkosten ab, steht das als Abweichung am Mieter', () => {
  const st = statement('a', 'Anna', [row('k1', 1000)])
  st.totalShareCents = 900
  const view = controlView(settle([st], []))
  expect(view.tenants[0]).toMatchObject({ rowsCents: 1000, costCents: 900, rowsDifferenceCents: 100 })
  expect(view.hasDifference).toBe(true)
})

test('die Sonderzeilen zusammen müssen 0 ergeben, sonst zählt das als Differenz', () => {
  const ok = controlView(settle(
    [statement('a', 'Anna', [row('k1', 1000), row('fuel:l1:h1:h2:k1', 80, { kind: 'fuelCarry' })])],
    [landlordRow('fuel:l1:h1:h2', [{ reason: 'fuelCarry', cents: -80 }], { totalCents: 0 })],
  ))
  expect(ok.extrasSumCents).toBe(0)
  expect(ok.hasDifference).toBe(false)
  const bad = controlView(settle(
    [statement('a', 'Anna', [row('k1', 1000), row('stock:p:h:in', 80)])],
    [],
  ))
  expect(bad.extrasSumCents).toBe(80)
  expect(bad.hasDifference).toBe(true)
})

test('die Kennung mit Doppelpunkt entscheidet allein, kind ist nicht nötig', () => {
  const view = controlView(settle([statement('a', 'Anna', [row('k1', 1000), row('co2:p:h', 5)])], []))
  expect(view.extras.map((e) => e.id)).toEqual(['co2:p:h'])
})

// #316, S1-6b: Abschnitt „Umsatzsteuer“ je Mieter mit Steuer und Position: Anteil, darin Steuer, netto, dazu die Rechnung.
test('USt: Kontrollansicht listet die Umsatzsteuer je Mieter und Position; Wohnungen fehlen darin', () => {
  const shop = statement('l', 'Laden GmbH', [row('strom', 13333, { category: 'Allgemeinstrom', description: 'Allgemeinstrom', inputVatCents: 2129 }), row('gs', 5000, { inputVatCents: 0 })], 20000)
  const charge = {
    costsCents: 21000, netCents: 16204, exemptCents: 0, outputVatCents: 3079, assignedInputVatCents: 2129, byRate: [{ rate: 19, included: false, netCents: 16204, vatCents: 3079 }],
    prepayment: { grossCents: 20000, netCents: 16807, vatCents: 3193, invoiced: true, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: -1000, netCents: -603, vatCents: -397 },
  }
  const v = controlView(settle([{ ...shop, charge, balanceCents: -1000 }, statement('w', 'Erika', [row('strom', 10000, { inputVatCents: 1597 })])], []))
  expect(v.vat.map((t) => t.name)).toEqual(['Laden GmbH'])
  expect(v.vat[0]?.lines).toEqual([
    { label: 'Allgemeinstrom', grossCents: 13333, vatCents: 2129, netCents: 11204 },
    { label: 'Grundsteuer: Position gs', grossCents: 5000, vatCents: 0, netCents: 5000 },
  ])
  expect(v.vat[0]?.columns).toBe(true)
  expect(v.vat[0]?.summary[0]).toEqual({ label: 'Entgelt (Summe netto)', cents: 16204 })
  expect(v.tenants[0]?.costCents).toBe(21000)
})

test('USt: ohne Mieter mit Steuer kein Abschnitt, Kosten wie bisher', () => {
  const v = controlView(settle([statement('w', 'Erika', [row('a', 400)])], []))
  expect(v.vat).toEqual([])
  expect(v.tenants[0]?.costCents).toBe(400)
})

// Durchsicht von S1-6b, M1: Die Kontrollansicht nimmt dieselben Zeilen wie die Rechnung: Spalten der Vorsteuer nur bei
// „zuzüglich“ ohne steuerfreien Teil, dazu die Sätze darunter.
test('Durchsicht M1: Kontrollansicht ohne Spalten der Vorsteuer bei „enthalten“, mit bei „zuzüglich“', () => {
  const included = {
    costsCents: 20000, netCents: 16807, exemptCents: 0, outputVatCents: 3193, assignedInputVatCents: 2129, byRate: [{ rate: 19, included: true, netCents: 16807, vatCents: 3193 }],
    prepayment: { grossCents: 20000, netCents: 16807, vatCents: 3193, invoiced: true, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: 0, netCents: 0, vatCents: 0 },
  }
  const shop = statement('l', 'Laden GmbH', [row('strom', 13333, { inputVatCents: 2129 }), row('gs', 6667, { inputVatCents: 0 })], 20000)
  const v = controlView(settle([{ ...shop, charge: included }], []))
  expect(v.vat[0]?.columns).toBe(false)
  expect(v.vat[0]?.summary[0]).toEqual({ label: 'Summe Ihrer Kosten (brutto)', cents: 20000, strong: true, costs: true })
  expect(v.vat[0]?.notes).toEqual([])
})

test('#1436: Heben sich die Teile des Vermieters auf, stehen beide Beträge da, und die Summe geht auf', () => {
  const zero = landlordRow('k1', [{ reason: 'selfUse', cents: 200 }, { reason: 'vacancy', cents: -200 }])
  const view = controlView(settle([statement('a', 'Anna', [row('k1', 800)]), statement('b', 'Ben', [row('k1', 200)])], [zero]))
  expect(view.landlordColumns.map((c) => c.label)).toEqual(['Eigennutzung', 'Leerstand'])
  expect(view.items[0]).toMatchObject({ landlordCents: [200, -200], sumCents: 1000, differenceCents: 0 })
  expect([view.legacy, view.hasDifference]).toEqual([false, false])
  expect(landlordReasonText(zero)).toBe(`Eigennutzung ${fmtEuro(200)} · Leerstand ${fmtEuro(-200)}`)
})
