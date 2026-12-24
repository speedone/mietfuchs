// Übersicht über alle Objekte (#700): eine Zeile je Objekt aus der Checkliste des Cockpits und den Fristen des Servers,
// ohne DOM. Die Zahl der offenen Punkte muss die der Checkliste sein, eine zweite Regel gibt es nicht.
import { assert, expect, test } from 'vitest'
import type { CostItem, Property, Settings, Settlement, SettlementClaims, Statement, Tenancy, Unit, UpcomingDeadline, UpcomingDeadlines } from './types'
import { checklistSummary, cockpitChecklist } from './cockpitChecklist'
import { periodView } from './periodForm'
import { overviewRow, overviewSubtitle, sortByUrgency, splitQuiet, upcomingOfAll, type OverviewRow, type OverviewShared, type PropertyLoad } from './propertyOverview'
import { rulesOf, settlementDeadline, settlementPeriod } from '../../shared/period.ts'

const TODAY = '2026-11-21'
const shared: OverviewShared = { settings: { landlordName: 'Erika Beispiel', landlordAddress: '', iban: '', paymentDeadlineDays: 30 } as Settings, uploadFiles: null, bookedFiles: new Map(), today: TODAY }

const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: `${name}, 12345 Musterstadt`, landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const unit = (id: string, propertyId: string): Unit => ({ id, propertyId, name: id.toUpperCase(), areaM2: 80, participates: true })
const tenancy = (id: string, unitId: string): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})

// Ein Objekt mit einer Wohnung, einem Mietverhältnis und einer Kostenposition ohne Beleg im Zeitraum, in dem sein
// Cockpit ohne eigene Wahl steht (der letzte beendete).
function load(p: Property, patch: { closed?: Settlement['closed']; items?: CostItem[]; upcoming?: UpcomingDeadline[] | null; statements?: boolean } = {}): PropertyLoad {
  const view = periodView(rulesOf(p), { anchor: null, calendarYear: null }, TODAY)
  const u = unit(`${p.id}-u1`, p.id)
  const t = tenancy(`${p.id}-t1`, u.id)
  const statement: Statement = {
    tenancyId: t.id, unitId: u.id, tenantName: t.tenantName, unitName: u.name, persons: 1, days: 365, personDays: 365,
    periodStart: view.period.from, periodEnd: view.period.to, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
    prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0,
  }
  const settlement: Settlement = {
    year: view.year, daysInYear: 365, period: settlementPeriod(view.period), deadline: settlementDeadline(view.period), landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 10000, warnings: [], notices: [], closed: patch.closed ?? null,
    statements: patch.statements === false ? [] : [statement],
  }
  const items = patch.items ?? [{ id: `${p.id}-k1`, propertyId: p.id, period: view.key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'area' }]
  const upcoming: UpcomingDeadlines | null = patch.upcoming === null ? null : { today: TODAY, until: '2027-02-19', items: patch.upcoming ?? [] }
  return {
    property: p, view, error: null,
    data: { settlement, costItems: items, meters: [], consumption: [], units: [u], tenancies: patch.statements === false ? [] : [t], heatingList: [], plants: [], steps: null, claims: null, upcoming },
  }
}

const haus = property('haus', 'Lindenweg 12')
// Abrechnungszeitraum Mai bis April
const hof = property('hof', 'Birkenhof 3', { periodRules: { startMonth: 5, changes: [] } })

test('je Objekt der eigene Zeitraum: Kalenderjahr und abweichender Zeitraum nebeneinander', () => {
  const a = overviewRow(load(haus), shared)
  const b = overviewRow(load(hof), shared)
  expect([a.periodKind, a.periodLabel]).toEqual(['Abrechnungsjahr', '2025'])
  expect([b.periodKind, b.periodLabel]).toEqual(['Abrechnungszeitraum', '2025/2026'])
})

test('offene Punkte sind die der Checkliste des Cockpits, mit denselben Titeln', () => {
  const l = load(haus)
  const row = overviewRow(l, shared)
  const data = l.data ?? assert.fail('Bestand fehlt')
  const { openTitles } = checklistSummary(cockpitChecklist({ ...data, ...shared, property: l.property, view: l.view }))
  expect(row.open).toBe(openTitles.length)
  expect(row.openTitles).toEqual(openTitles)
  // Eine Position ohne Beleg, und die Abrechnung ist noch nicht versendet
  expect(row.openTitles).toEqual(['Belege vollständig', 'Abgeschlossen & versendet'])
  expect([row.state, row.stateText, row.stateBadge]).toEqual(['draft', 'Entwurf', 'badge gray'])
})

test('Stand: abgeschlossen ohne Versanddatum, versendet, und der leere Zeitraum ohne Checkliste', () => {
  const closed = overviewRow(load(haus, { closed: { closedAt: '2026-03-01T10:00:00Z', sentAt: null } }), shared)
  expect([closed.state, closed.stateText, closed.stateBadge]).toEqual(['closed', 'abgeschlossen', 'badge'])
  const sent = overviewRow(load(haus, { closed: { closedAt: '2026-03-01T10:00:00Z', sentAt: '2026-03-02' } }), shared)
  expect([sent.state, sent.stateText, sent.stateBadge]).toEqual(['sent', 'versendet', 'badge green'])
  expect(sent.next).toBeNull()
  const fresh = overviewRow(load(haus, { items: [], statements: false }), shared)
  expect([fresh.state, fresh.stateText, fresh.open, fresh.next]).toEqual(['fresh', 'noch nichts erfasst', null, null])
})

test('nächste Frist: die Abrechnungsfrist des Zeitraums, auch wenn der Server sie noch nicht nennt', () => {
  // Kalenderjahr 2025: Frist 31.12.2026, in 40 Tagen
  expect(overviewRow(load(haus), shared).next).toEqual({ level: 'open', levelText: 'offen', title: 'Abrechnung 2025 versenden', when: 'Frist bis 31.12.2026 (in 40 Tagen)' })
  // Mai 2025 bis April 2026: Frist 30.04.2027, außerhalb der 90 Tage des Servers
  expect(overviewRow(load(hof), shared).next).toEqual({ level: 'open', levelText: 'offen', title: 'Abrechnung 2025/2026 versenden', when: 'Frist bis 30.04.2027 (in 160 Tagen)' })
})

test('nächste Frist: eine abgelaufene Frist eines früheren Zeitraums geht vor; Kaution und bloße Information zählen nicht', () => {
  const view = periodView(rulesOf(haus), { anchor: null, calendarYear: null }, TODAY)
  const upcoming: UpcomingDeadline[] = [
    { kind: 'deposit', id: 'deposit:t9', date: '2024-06-30', tenancyId: 't9', tenantName: 'Frau Alt', balanceCents: 50000 },
    { kind: 'settlement', id: 'settlement:2024-01', date: '2025-12-31', period: view.at.previous, label: '2024', closed: false },
    { kind: 'objection', id: 'objection:2023-01', date: '2026-12-31', period: view.at.previous, label: '2023', sentAt: '2025-12-10' },
    { kind: 'settlement', id: `settlement:${view.key}`, date: '2026-12-31', period: view.key, label: '2025', closed: false },
  ]
  const row = overviewRow(load(haus, { upcoming }), shared)
  expect(row.next).toEqual({ level: 'overdue', levelText: 'abgelaufen', title: 'Abrechnung 2024 versenden', when: 'Frist am 31.12.2025 abgelaufen' })
})

test('ein Objekt, dessen Stand sich nicht laden ließ, steht mit dem Satz da', () => {
  const l = load(haus)
  const row = overviewRow({ ...l, data: null, error: 'Der Einzug von „Frau Alt“ ist kein Datum.' }, shared)
  expect([row.state, row.open, row.next, row.error]).toEqual([null, null, null, 'Der Einzug von „Frau Alt“ ist kein Datum.'])
})

test('„Demnächst fällig“ über alle Objekte: nach Tag geordnet, jede Zeile mit ihrem Objekt und eindeutiger Kennung', () => {
  const view = periodView(rulesOf(haus), { anchor: null, calendarYear: null }, TODAY)
  const a = load(haus, { upcoming: [{ kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: view.key, label: '2025', closed: false }] })
  const b = load(hof, { upcoming: [
    { kind: 'calibration', id: 'calibration:m1', date: '2026-12-31', meterId: 'm1', meterName: 'Wasser EG' },
    { kind: 'deposit', id: 'deposit:t9', date: '2026-06-30', tenancyId: 't9', tenantName: 'Frau Alt', balanceCents: 50000 },
  ] })
  const all = upcomingOfAll([a, b]) ?? assert.fail('Liste fehlt')
  expect(all.until).toBe('2027-02-19')
  expect(all.rows.map((r) => [r.propertyName, r.title, r.key])).toEqual([
    ['Birkenhof 3', 'Kaution abrechnen', 'hof:deposit:t9'],
    ['Birkenhof 3', 'Eichfrist Wasser EG', 'hof:calibration:m1'],
    ['Lindenweg 12', 'Abrechnung 2025 versenden', 'haus:settlement:2025-01'],
  ])
  // Der Sprung bleibt der des Eintrags, mit seinem Zeitraum
  expect(all.rows[2]?.action).toEqual({ label: 'Zur Abrechnung', tab: 'abrechnung', period: view.key })
  // Ohne lesbare Fristen in jedem Objekt keine Karte
  expect(upcomingOfAll([load(haus, { upcoming: null })])).toBeNull()
})

test('ein eigener Termin für alle Objekte steht über alle Objekte nur einmal (#801, PR 4)', () => {
  const custom = { kind: 'custom' as const, id: 'custom:r1', date: '2026-12-20', reminderId: 'r1', title: 'Rauchmelder-Firma anrufen', unitName: null, repeatMonths: null, allProperties: true, note: null }
  const own = { ...custom, id: 'custom:r2', reminderId: 'r2', title: 'Hecke schneiden', allProperties: false }
  const all = upcomingOfAll([load(haus, { upcoming: [custom] }), load(hof, { upcoming: [custom, own] })]) ?? assert.fail('Liste fehlt')
  expect(all.rows.map((r) => [r.propertyName, r.title, r.key])).toEqual([
    ['Alle Objekte', 'Rauchmelder-Firma anrufen', 'all:custom:r1'],
    ['Birkenhof 3', 'Hecke schneiden', 'hof:custom:r2'],
  ])
})

test('#1148: das Ende der Zinsbindung eines Darlehens zweier Objekte steht einmal, mit beiden Namen, und ist keine nächste Frist', () => {
  const item = { kind: 'loanFixedRate' as const, id: 'loanFixedRate:l1', date: '2027-10-31', loanId: 'l1', label: 'Kauf 2019', propertyIds: ['haus', 'hof'] }
  const loads = [load(haus, { upcoming: [item] }), load(hof, { upcoming: [item] })]
  const all = upcomingOfAll(loads) ?? assert.fail('Liste fehlt')
  expect(all.rows.map((r) => [r.propertyName, r.title, r.propertyIds])).toEqual([['Lindenweg 12 und Birkenhof 3', 'Zinsbindung endet, Kauf 2019', ['haus', 'hof']]])
  expect(all.rows[0]?.action).toMatchObject({ tab: 'stammdaten:objekt', focus: { kind: 'loan', id: 'l1' } })
  expect(`${all.rows[0]?.detail}`).not.toMatch(/€|künd/i)
  expect(loads.map((l) => overviewRow(l, shared).next?.title ?? '')).not.toContain('Zinsbindung endet, Kauf 2019')
})

test('Unterzeile: abgelaufene Frist vor offenen Punkten', () => {
  const open = overviewRow(load(haus), shared)
  const done = overviewRow(load(hof, { closed: { closedAt: '2026-06-01T10:00:00Z', sentAt: '2026-06-02' } }), { ...shared, uploadFiles: null })
  expect(overviewSubtitle([open, done], true)).toBe('Lade den Stand aller Objekte …')
  expect(overviewSubtitle([open], false)).toBe('Bei 1 Objekt sind noch Punkte offen.')
  const overdue = { ...open, next: { level: 'overdue' as const, levelText: 'abgelaufen', title: 'x', when: 'y' } }
  expect(overviewSubtitle([overdue, open], false)).toBe('Bei 1 Objekt ist eine Frist abgelaufen.')
})

test('nach dem Versand: die offenen Posten zählen nur im eigenen Objekt, wie im Cockpit des Objekts (keine Vermischung)', () => {
  const sent = { closedAt: '2026-03-01T10:00:00Z', sentAt: '2026-03-02' }
  const a = load(haus, { closed: sent })
  const b = load(hof, { closed: sent })
  const claimOf = (l: PropertyLoad): SettlementClaims['claims'][number] => ({
    key: `${l.property.id}-t1|${l.view.key}`, designation: l.view.key, tenancyId: `${l.property.id}-t1`, tenantName: `Mieter ${l.property.id}-t1`, unitName: 'U1',
    tenancyEnd: null, label: `Abrechnung ${l.view.label}`, source: { kind: 'property', propertyId: l.property.id, period: l.view.key },
    periodTo: l.view.period.to, sentAt: '2026-03-02', closedOn: '2026-03-01', dueCents: 12000, openCents: 12000, payments: [],
  })
  // Dieselbe Antwort an beiden Objekten: Nur die Nachzahlung im Lindenweg ist offen.
  const claims: SettlementClaims = { claims: [claimOf(a)], unassigned: [], staleDesignations: [] }
  const withClaims = (l: PropertyLoad): PropertyLoad => ({ ...l, data: { ...(l.data ?? assert.fail('Bestand fehlt')), claims } })
  expect(overviewRow(withClaims(a), shared).openTitles).toContain('Zahlungen aus der Abrechnung')
  expect(overviewRow(withClaims(b), shared).openTitles).not.toContain('Zahlungen aus der Abrechnung')
})

// Gefunden bei der Durchsicht zu #801: Seit „Demnächst fällig“ gleiche Prüfungen in einer Zeile zusammenfasst, ist die
// Liste der Zeilen kürzer als die der Einträge. Die Übersicht paarte beide nach Stelle; danach trug eine Zeile Tag und Art
// eines anderen Eintrags, und die letzten fielen weg.
test('„Demnächst fällig“ über alle Objekte: zusammengefasste Prüfungen verschieben die übrigen Zeilen nicht', () => {
  const alarm = (unitId: string): UpcomingDeadline => ({
    kind: 'duty', id: `duty:${unitId}:smokeAlarm.law`, date: '2026-12-01', dutyId: `${unitId}:smokeAlarm.law`, equipmentId: unitId, equipmentLabel: 'Rauchwarnmelder',
    unitName: unitId.toUpperCase(), title: 'Betriebsbereitschaft', rank: 'due', latest: null, byCommunity: false, norm: null,
  })
  const a = load(haus, { upcoming: [alarm('u1'), alarm('u2'), alarm('u3'), { kind: 'calibration', id: 'calibration:m1', date: '2026-12-31', meterId: 'm1', meterName: 'Wasser EG' }] })
  const b = load(hof, { upcoming: [{ kind: 'calibration', id: 'calibration:m2', date: '2026-12-15', meterId: 'm2', meterName: 'Wasser Hof' }] })
  const all = upcomingOfAll([a, b]) ?? assert.fail('Liste fehlt')
  expect(all.rows.map((r) => r.title)).toEqual(['Betriebsbereitschaft, Rauchwarnmelder: 3 Wohnungen', 'Eichfrist Wasser Hof', 'Eichfrist Wasser EG'])
})

// #991, Schritt 6 (Konzept Abschnitt 3, Cockpit „Alle Objekte“): nach Dringlichkeit, die nächste Frist zuerst; was nichts
// offen hat, steht eingeklappt darunter. Ein Objekt, dessen Stand sich nicht laden ließ, gilt nie als ruhig.
test('Stand je Objekt: nach Dringlichkeit geordnet, Objekte ohne Offenes eingeklappt', () => {
  const row = (name: string, patch: Partial<OverviewRow>): OverviewRow => ({
    archived: null, archiveOpen: 0, propertyId: name, name, periodKind: 'Abrechnungsjahr', periodLabel: '2025', state: 'draft', stateText: 'Entwurf',
    stateBadge: 'badge gray', open: 0, openTitles: [], next: null, nextDate: null, error: null, ...patch,
  })
  const next = (level: 'overdue' | 'open' | 'info') => ({ level, levelText: level, title: 'Frist', when: 'bald' })
  const rows = [
    row('Ruhig', {}),
    row('Offen ohne Frist', { open: 2 }),
    row('Frist später', { next: next('open'), nextDate: '2027-03-01' }),
    row('Abgelaufen', { next: next('overdue'), nextDate: '2026-11-30' }),
    row('Frist bald', { next: next('open'), nextDate: '2027-01-10', open: 1 }),
    row('Nicht lesbar', { open: null, error: 'Der Stand ließ sich nicht laden.' }),
    row('Auch ruhig', { next: next('info'), nextDate: '2027-02-01' }),
  ]
  expect(sortByUrgency(rows).map((r) => r.name)).toEqual(['Abgelaufen', 'Nicht lesbar', 'Frist bald', 'Frist später', 'Offen ohne Frist', 'Auch ruhig', 'Ruhig'])
  const { busy, quiet } = splitQuiet(sortByUrgency(rows))
  expect(busy.map((r) => r.name)).toEqual(['Abgelaufen', 'Nicht lesbar', 'Frist bald', 'Frist später', 'Offen ohne Frist'])
  expect(quiet.map((r) => r.name)).toEqual(['Auch ruhig', 'Ruhig'])
})

// Vollständigkeitsdurchsicht (#991): Ein archiviertes Objekt, bei dem vom Archivieren noch etwas offen ist („2 Dinge
// offen“), ist nicht ruhig und wird nicht eingeklappt; ohne Offenes schon.
test('Stand je Objekt: archiviert mit offenen Dingen bleibt sichtbar', () => {
  const row = (name: string, patch: Partial<OverviewRow>): OverviewRow => ({
    archived: null, archiveOpen: 0, propertyId: name, name, periodKind: 'Abrechnungsjahr', periodLabel: '2025', state: 'draft', stateText: 'Entwurf',
    stateBadge: 'badge gray', open: 0, openTitles: [], next: null, nextDate: null, error: null, ...patch,
  })
  const rows = [row('Verkauft, erledigt', { archived: 'Verkauft (archiviert): nichts offen' }), row('Verkauft, offen', { archived: 'Verkauft (archiviert): 2 Dinge offen', archiveOpen: 2 })]
  const { busy, quiet } = splitQuiet(sortByUrgency(rows))
  expect(busy.map((r) => r.name)).toEqual(['Verkauft, offen'])
  expect(quiet.map((r) => r.name)).toEqual(['Verkauft, erledigt'])
})

test('#699: Fehlt der Versand noch einem Mieter, ist der Zeitraum nicht versendet, und die Frist nennt ihn', () => {
  const row = overviewRow(load(haus, { closed: { closedAt: '2026-03-01T10:00:00Z', sentAt: '2026-03-02', dispatches: [{ tenancyId: 'haus-t1', ownDate: true, sentAt: null, delivery: null }] } }), shared)
  expect([row.state, row.stateText, row.stateBadge]).toEqual(['closed', 'teilweise versendet', 'badge'])
  expect(row.next?.title).toMatch(/^Abrechnung 2025 an .+ versenden$/)
})

test('#1233: die Frist einer getrennten Heizkostenabrechnung ersetzt die des Objekts im selben Zeitraum nicht', () => {
  const view = periodView(rulesOf(haus), { anchor: null, calendarYear: null }, TODAY)
  const upcoming: UpcomingDeadline[] = [{ kind: 'settlement', id: 'settlement:heating:h1:2024-05', date: '2027-01-31', period: view.key, label: '2024/2025', closed: false, heating: 'h1|2024-05' }]
  expect(overviewRow(load(haus, { upcoming }), shared).next?.title).toBe('Abrechnung 2025 versenden')
})
