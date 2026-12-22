// Die Bereitschafts-Checkliste des Cockpits (cockpitChecklist.ts), ohne DOM.
import { assert, expect, test } from 'vitest'
import type { CostItem, Notice, PeriodKey, Property, Settings, Settlement, Statement, Tenancy, TenancyVatStep, Unit } from './types'
import { cockpitChecklist } from './cockpitChecklist'
import { periodView } from './periodForm'
import { STAFFEL_CONVERT_CHECK } from './vatConvert'
import { periodKey, rulesOf, settlementDeadline, settlementPeriod, type PeriodContext } from '../../shared/period.ts'

const TODAY = '2026-11-21'
const property: Property = { id: 'haus', name: 'Lindenweg 12', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const unit: Unit = { id: 'u1', propertyId: 'haus', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }
const step: TenancyVatStep = { from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }
const shop: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Bäckerei Korn', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat: [step],
}

function checklist(notices: Notice[], tenancies: Tenancy[] = [shop], closed = false, costs?: { changes: PeriodKey[]; year: number; items: (at: PeriodContext) => CostItem[] }) {
  const view = periodView(costs ? { startMonth: 1, changes: costs.changes } : rulesOf(property), { anchor: null, calendarYear: costs?.year ?? null }, TODAY)
  const statement: Statement = {
    tenancyId: 't1', unitId: 'u1', tenantName: shop.tenantName, unitName: 'Laden', persons: 1, days: 365, personDays: 365,
    periodStart: view.period.from, periodEnd: view.period.to, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
    prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0,
  }
  const settlement: Settlement = {
    year: view.year, daysInYear: 365, period: settlementPeriod(view.period), deadline: settlementDeadline(view.period), landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 10000, warnings: notices.map((n) => n.text), notices, closed: closed ? { closedAt: '2026-11-01T10:00:00.000Z', sentAt: null } : null, statements: [statement],
  }
  return cockpitChecklist({
    settings: { landlordName: 'Erika Beispiel', landlordAddress: '', iban: '', paymentDeadlineDays: 30 } as Settings, property, view, settlement,
    units: [unit], tenancies, costItems: costs?.items(view.at) ?? [], meters: [], consumption: [], heatingList: [], plants: [], uploadFiles: null, bookedFiles: new Map(),
    steps: null, claims: null, today: TODAY, nowMs: Date.parse(`${TODAY}T10:00:00Z`),
  })
}

// Geldprüfung S1-6a, K3: `vat.staffel-convert` steht als Hinweis der Abrechnung und als eigene Zeile des Cockpits. Im Cockpit
// erscheint er einmal, in der Zeile mit dem Weg zum Umstieg („Beträge umstellen“); die Seite Abrechnung zeigt ihn beziffert.
test('K3: vat.staffel-convert erscheint im Cockpit einmal, in der Zeile „Beträge umstellen“', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const list = checklist([convert])
  const row = list.find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile zum Umstieg fehlt')
  expect(row.cta).toBe('Beträge umstellen')
  const texts = list.flatMap((c) => [c.title, c.detail, ...(c.lines ?? [])])
  expect(texts.filter((t) => t.includes(convert.title))).toEqual([])
  expect(list.find((c) => c.title === 'Hinweise der Berechnung')).toBeUndefined()
})

test('K3: andere Hinweise bleiben in „Hinweise der Berechnung“, auch neben vat.staffel-convert', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const other: Notice = { code: 'vat.on-top-unknown', level: 'hint', title: 'Umsatzsteuer: Zuschlag im Vertrag nicht geklärt', text: 'Bäckerei Korn: Zuschlag offen.', subject: { kind: 'tenancy', id: 't1' } }
  const row = checklist([convert, other]).find((c) => c.title === 'Hinweise der Berechnung') ?? assert.fail('Zeile fehlt')
  expect(row.lines).toEqual([other.title])
  expect(row.level).toBe('gelb')
})

// Geldprüfung S1-6a, K3: Ausgeblendet wird nach Mietverhältnis, nicht nach Text. Ein beendetes und ein laufendes
// Mietverhältnis mit gleichem Namen und Betrag haben denselben Text; die Zeile zum Umstieg nennt nur das laufende, der
// Hinweis des beendeten bleibt unter „Hinweise der Berechnung“.
test('K3: gleicher Text bei beendetem und laufendem Mietverhältnis: der Hinweis des beendeten bleibt', () => {
  const ended: Tenancy = { ...shop, id: 't0', start: '2019-01-01', end: '2025-12-31' }
  const text = 'Bäckerei Korn: Laut Ihrer Angabe kommt die Umsatzsteuer hinzu … 12,00 € …'
  const convert = (id: string): Notice => ({ code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text, subject: { kind: 'tenancy', id } })
  const list = checklist([convert('t0'), convert('t1')], [ended, shop])
  const row = list.find((c) => c.title === 'Hinweise der Berechnung') ?? assert.fail('Hinweis des beendeten Mietverhältnisses fehlt')
  expect(row.lines).toEqual([convert('t0').title])
})

// Geldprüfung S1-6a, K3: Die Zeile „Beträge umstellen“ ist ein offener Punkt, keine Hilfe (#409): Der Vermieter kann ihn
// erledigen, und bis dahin trägt er die Steuer aus dem vereinbarten Betrag. Sie zählt zum Fortschritt und ändert offen eine
// Zahl der Abrechnung; nach dem Abschluss macht sie den Zeitraum nicht wieder unfertig (#762).
test('K3: Zeile zum Umstieg zählt offen zum Fortschritt, abgeschlossen nur als Hilfe', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const open = checklist([convert]).find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile fehlt')
  expect(open.level).toBe('gelb')
  expect(open.hint).toBeUndefined()
  expect(open.changesNumbers).toBe(true)
  const closed = checklist([convert], [shop], true).find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile fehlt')
  expect(closed.hint).toBe(true)
})

// #1173: Ein kurzer Zeitraum neben einem Jahr ergibt „-50 %“, ohne dass sich etwas geändert hat
test('Plausibilität zum Vorjahr: Zeiträume, die nicht zusammenpassen, vergleicht das Cockpit nicht', () => {
  const cost = (category: string, period: PeriodKey, amountCents: number): CostItem => ({ id: `${category}-${period}`, propertyId: 'haus', period, category, description: category, amountCents, key: 'area' })
  const row = (changes: PeriodKey[], missing = false) => {
    const list = checklist([], [shop], false, { changes, year: 2025, items: (at) => [cost('Grundsteuer', at.previous, 100000), cost('Grundsteuer', at.key, 50000), ...(missing ? [cost('Hausmeister', at.previous, 30000)] : [])] })
    return list.find((c) => c.title === 'Plausibilität zum Vorjahr') ?? assert.fail('Zeile fehlt')
  }
  expect(row([])).toMatchObject({ level: 'gelb', detail: expect.stringContaining('Grundsteuer (-50 %)') })
  const short = row([periodKey('2025-07')])
  expect(short.level).toBe('leer')
  expect(short.detail).toContain('verschieden lang')
  // Die Frage nach einer fehlenden Rechnung bleibt, als Hilfe
  const lacking = row([periodKey('2025-07')], true)
  expect(lacking).toMatchObject({ level: 'gelb', hint: true })
  expect(lacking.detail).toContain('Hausmeister')
  expect(lacking.detail).not.toContain('%')
})
