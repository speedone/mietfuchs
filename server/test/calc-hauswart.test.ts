// Mieter mit Hauswarttätigkeiten (#830). Übernimmt ein Mieter Treppenhausreinigung, Winterdienst oder Gartenpflege
// selbst (`caretakerTasks`, je Art ab und bis), trägt er eine als vom Mieter erledigt markierte Position dieser Art für
// die Tage der Tätigkeit nicht; sein Anteil geht an den Vermieter, nie an die übrigen Mieter (wie „nicht vereinbart“, #258). Eine Vergütung je Monat (`caretakerFees`) ist mit der Miete verrechnet: Das
// Mietkonto führt sie als Tilgung, die Steuer als Zufluss, und die Abrechnung erinnert daran, sie als Kosten für den
// Hauswart zu erfassen (§ 2 Nr. 14 BetrKV). Jede Zahl ist von Hand nachgerechnet.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, rentStatement, taxReport, type ComputedSettlement } from '../src/calc.ts'
import { GLOSSARY } from '../../shared/glossary.ts'
import { exampled } from '../testing/glossaryText.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import type { CaretakerTask, CaretakerTaskSpan, LandlordPart, Notice } from '../../shared/types.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const span = (task: CaretakerTask, from = '2025-01', until?: string): CaretakerTaskSpan => ({ task, from, ...(until === undefined ? {} : { until }) })
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const item = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Gartenpflege', amountCents: 100000, key: 'area', doneByCaretaker: true, ...over,
})
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [unit('u1'), unit('u2')], tenancies: [tenancy('t1', 'u1'), tenancy('t2', 'u2')], costItems: [item()],
  meters: [], readings: [], payments: [], closedSettlements: [], ...s,
})
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf(source(s), 2025))
const shareOf = (s: ComputedSettlement, tenancyId: string, itemId = 'k'): number => {
  const st = s.statements.find((x) => x.tenancyId === tenancyId) ?? assert.fail(`keine Abrechnung für ${tenancyId}`)
  return st.rows.filter((r) => r.costItemId === itemId).reduce((a, r) => a + r.shareCents, 0)
}
const partsOf = (s: ComputedSettlement, itemId = 'k'): LandlordPart[] => {
  const row = s.landlord.rows.find((r) => r.costItemId === itemId) ?? assert.fail(`keine Zeile des Vermieteranteils für ${itemId}`)
  return row.landlordParts ?? assert.fail(`Zeile ${itemId} ohne Zerlegung`)
}
const noticesOf = (s: ComputedSettlement, code: string): Notice[] => s.notices.filter((n) => n.code === code)
const only = (list: Notice[]): Notice => {
  assert.equal(list.length, 1, `erwartet genau einen Hinweis, gefunden ${list.length}`)
  return list[0] ?? assert.fail('kein Hinweis')
}

test('ohne Hauswarttätigkeit: wie bisher, kein Hinweis', () => {
  const s = settle({})
  assert.equal(shareOf(s, 't1'), 50000)
  assert.equal(shareOf(s, 't2'), 50000)
  assert.equal(noticesOf(s, 'caretaker.exempt').length, 0)
  assert.equal(noticesOf(s, 'caretaker.fee').length, 0)
})

test('Gartenpflege selbst übernommen: der Anteil von t1 geht an den Vermieter, t2 trägt unverändert die Hälfte', () => {
  const s = settle({ tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege')] }), tenancy('t2', 'u2')] })
  assert.equal(shareOf(s, 't1'), 0)
  assert.equal(shareOf(s, 't2'), 50000)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 50000 }])
  const n = only(noticesOf(s, 'caretaker.exempt'))
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't1' })
  assert.match(n.text, /Mieter t1 \(u1\)/)
  assert.match(n.text, /„Gartenpflege“ \(500,00\s€\)/)
  assert.match(n.text, /nicht die übrigen Mieter/)
  // Der Hinweis zu nicht vereinbarten Kosten bleibt dem Eintrag an der Position vorbehalten.
  assert.equal(noticesOf(s, 'allocation.not-agreed').length, 0)
})

test('Hauswarttätigkeit wirkt nur auf ihre Kostenart', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Straßenreinigung')] }), tenancy('t2', 'u2')],
    costItems: [item(), item({ id: 'w', category: 'Straßenreinigung', description: 'Winterdienst', amountCents: 20000 })],
  })
  assert.equal(shareOf(s, 't1'), 50000)
  assert.equal(shareOf(s, 't1', 'w'), 0)
  assert.equal(shareOf(s, 't2', 'w'), 10000)
})

test('Hauswarttätigkeit und Eintrag an der Position: ein Anteil, kein doppelter Abzug', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege')] }), tenancy('t2', 'u2')],
    costItems: [item({ notAgreedTenancyIds: ['t1'] })],
  })
  assert.equal(shareOf(s, 't1'), 0)
  assert.equal(shareOf(s, 't2'), 50000)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 50000 }])
  // Steht er an der Position, nennt ihn der Hinweis zur Position; zweimal derselbe Betrag wäre verwirrend.
  assert.equal(noticesOf(s, 'allocation.not-agreed').length, 1)
  assert.equal(noticesOf(s, 'caretaker.exempt').length, 0)
})

test('Durchsicht M2: ohne Markierung an der Position trägt der Mieter wie jeder andere (Gebührenbescheid der Gemeinde)', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Straßenreinigung')] }), tenancy('t2', 'u2')],
    costItems: [item({ id: 'g', category: 'Straßenreinigung', description: 'Gemeindegebühr Straßenreinigung', amountCents: 20000, doneByCaretaker: undefined })],
  })
  assert.equal(shareOf(s, 't1', 'g'), 10000)
  assert.equal(shareOf(s, 't2', 'g'), 10000)
  assert.equal(noticesOf(s, 'caretaker.exempt').length, 0)
})

test('Durchsicht M2: markiert trägt der Vermieter den Anteil, nicht die übrigen Mieter', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Straßenreinigung')] }), tenancy('t2', 'u2')],
    costItems: [item({ id: 'g', category: 'Straßenreinigung', description: 'Winterdienst Material', amountCents: 20000 })],
  })
  assert.equal(shareOf(s, 't1', 'g'), 0)
  assert.equal(shareOf(s, 't2', 'g'), 10000)
  assert.deepEqual(partsOf(s, 'g'), [{ reason: 'notAgreed', cents: 10000 }])
})

test('Durchsicht M2: eine Firma für die Glasreinigung, nicht markiert, trifft die Treppenhausreinigung des Mieters nicht', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gebäudereinigung')] }), tenancy('t2', 'u2')],
    costItems: [item({ id: 'f', category: 'Gebäudereinigung', description: 'Glasreinigung Firma', amountCents: 30000, doneByCaretaker: undefined })],
  })
  assert.equal(shareOf(s, 't1', 'f'), 15000)
  assert.equal(shareOf(s, 't2', 'f'), 15000)
})

test('Durchsicht M3: Tätigkeit erst ab Juli: t1 trägt die Tage bis Juni, den Rest der Vermieter', () => {
  // 01.01. bis 30.06.2025 sind 181 von 365 Tagen; t1 rechnerisch 500,00 €, davon 184/365 selbst erledigt:
  // 500 × 184/365 = 252,05 € trägt der Vermieter, t1 trägt 247,95 €.
  const s = settle({ tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege', '2025-07')] }), tenancy('t2', 'u2')] })
  assert.equal(shareOf(s, 't1'), 24795)
  assert.equal(shareOf(s, 't2'), 50000)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 25205 }])
  const st = s.statements.find((x) => x.tenancyId === 't1') ?? assert.fail('keine Abrechnung für t1')
  const row = st.rows.find((r) => r.costItemId === 'k') ?? assert.fail('keine Zeile')
  assert.ok(row.steps?.some((x) => x.label === 'abzüglich Hauswarttätigkeit' && /184 von 365 Tagen/.test(x.value)), JSON.stringify(row.steps))
  assert.match(only(noticesOf(s, 'caretaker.exempt')).text, /für 184 von 365 Tagen, 252,05\s€/)
})

test('Hinweis „selbst erledigt“: Eine gekürzte Position steht mit dem übrigen Betrag in der Abrechnung, eine ganz erledigte fehlt (#1486)', () => {
  const garden = (from: string, ...more: SnapshotCostItem[]) => only(noticesOf(settle({ tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege', from), span('Gebäudereinigung')] }), tenancy('t2', 'u2')], costItems: [item(), ...more] }), 'caretaker.exempt')).text
  const cleaning = item({ id: 'r', category: 'Gebäudereinigung', description: 'Treppenhaus' })
  assert.match(garden('2025-01'), /In der Abrechnung von Mieter t1 \(u1\) fehlt sie\. /)
  assert.match(garden('2025-07'), /In der Abrechnung von Mieter t1 \(u1\) steht sie mit dem übrigen Betrag\. /)
  assert.match(garden('2025-01', cleaning), /In der Abrechnung von Mieter t1 \(u1\) fehlen sie\. /)
  assert.match(garden('2025-07', cleaning), /In der Abrechnung von Mieter t1 \(u1\) fehlt „Treppenhaus“; „Gartenpflege“ steht dort mit dem übrigen Betrag\. /)
})

test('Durchsicht M3: Tätigkeit bis März, dann nicht mehr: nur Januar bis März beim Vermieter', () => {
  // 90 von 365 Tagen: 500 × 90/365 = 123,29 €.
  const s = settle({ tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege', '2024-05', '2025-03')] }), tenancy('t2', 'u2')] })
  assert.equal(shareOf(s, 't1'), 50000 - 12329)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 12329 }])
})

test('Durchsicht M3: Tätigkeit ganz außerhalb des Zeitraums: keine Wirkung', () => {
  const s = settle({ tenancies: [tenancy('t1', 'u1', { caretakerTasks: [span('Gartenpflege', '2026-01')] }), tenancy('t2', 'u2')] })
  assert.equal(shareOf(s, 't1'), 50000)
  assert.equal(noticesOf(s, 'caretaker.exempt').length, 0)
})

// ---------- Selbst erledigt und zeitweise nicht in der Abrechnung (#1476) ----------

type Changes = NonNullable<SnapshotUnit['usageChanges']>
const outFrom = (from: string, back?: string): Changes => [{ from, usage: 'ausgenommen' }, ...(back === undefined ? [] : [{ from: back, usage: 'vermietet' as const }])]
const work = (...spans: [string, string?][]): CaretakerTaskSpan[] => spans.map(([from, until]) => span('Gartenpflege', from, until))
// Gartenpflege 1.200 €, zwei gleich große Wohnungen; t1 in u1 mit `changes`, die Arbeit nach `tasks`.
const garden = (changes: Changes, tasks: CaretakerTaskSpan[], over: Partial<SnapshotTenancy> = {}, more: Partial<SnapshotCostItem> = {}, year = 2025): ComputedSettlement =>
  computeSettlement(snapshotOf(source({
    units: [unit('u1', { usageChanges: changes }), unit('u2')],
    tenancies: [tenancy('t1', 'u1', { start: '2020-01-01', caretakerTasks: tasks, ...over }), tenancy('t2', 'u2', { start: '2020-01-01' })],
    costItems: [item({ amountCents: 120000, period: calendarPeriod(year), ...more })],
  }), year))
const notAgreedOf = (s: ComputedSettlement): number => (s.landlord.rows.find((r) => r.costItemId === 'k')?.landlordParts ?? []).filter((p) => p.reason === 'notAgreed').reduce((a, p) => a + p.cents, 0)

test('Selbst erledigt erst in der Zeit außerhalb der Abrechnung: t1 trägt seine abgerechneten Tage ganz (#1476)', () => {
  // Bis 30.06. teilen sich beide 1.200 € × 181/365, t1 trägt die Hälfte: 297,53 €. Ab 01.07. ist t1 nicht dabei; was er dann selbst erledigt,
  // mindert nichts. Bisher 297,53 € × 181/365 = 147,54 €.
  const s = garden(outFrom('2025-07-01'), work(['2025-07']))
  assert.equal(shareOf(s, 't1'), 29753)
  assert.equal(shareOf(s, 't2'), 90247)
  assert.equal(s.landlord.totalCents, 0)
  assert.equal(noticesOf(s, 'caretaker.exempt').length, 0)
})

test('Selbst erledigt in der ganzen abgerechneten Zeit: t1 trägt nichts (#1476)', () => {
  // Bisher 297,53 € × 184/365 = 149,99 €.
  const s = garden(outFrom('2025-07-01'), work(['2025-01', '2025-06']))
  assert.equal(shareOf(s, 't1'), 0)
  assert.equal(shareOf(s, 't2'), 90247)
  assert.equal(notAgreedOf(s), 29753)
  assert.match(only(noticesOf(s, 'caretaker.exempt')).text, /„Gartenpflege“ \(297,53\s€\)/)
})

test('Selbst erledigt und zeitweise außerhalb: Es zählen nur die abgerechneten Tage, im Zähler und im Nenner (#1476)', () => {
  const cases: [string, ComputedSettlement, number, number][] = [
    // Der Zustand wechselt in der Tätigkeit: April bis September, abgerechnet bis Juni. 297,534 € × 90/181 = 147,95 € bleiben (Januar bis März).
    ['Wechsel in der Tätigkeit', garden(outFrom('2025-07-01'), work(['2025-04', '2025-09'])), 14795, 14959],
    // Februar (28), Mai und Juni (61), Oktober bis Dezember außerhalb: 89 von 181 Tagen. 297,534 € × 92/181 = 151,23 €.
    ['mehrere Zeiträume', garden(outFrom('2025-07-01'), work(['2025-02', '2025-02'], ['2025-05', '2025-06'], ['2025-10'])), 15123, 14630],
    // Einzug 01.03., abgerechnet 122 Tage: 1.200 € × 122/365 / 2 = 200,548 €; Mai und Juni selbst: die Hälfte.
    ['Einzug im Jahr', garden(outFrom('2025-07-01'), work(['2025-05']), { start: '2025-03-01' }), 10027, 10027],
    // Auszug 30.09. aus der Zeit außerhalb: wie ohne Auszug.
    ['Auszug nach dem Wechsel', garden(outFrom('2025-07-01'), work(['2025-07']), { end: '2025-09-30' }), 29753, 0],
    // Auszug 31.05., vor dem Wechsel: 1.200 € × 151/365 / 2 = 248,219 €; Mai selbst: × 120/151 = 197,26 €.
    ['Auszug vor dem Wechsel', garden(outFrom('2025-07-01'), work(['2025-05']), { end: '2025-05-31' }), 19726, 5096],
    // Bis 31.03. außerhalb und bis dahin selbst erledigt: abgerechnet 275 Tage, 1.200 € × 275/365 / 2 = 452,05 €.
    ['anfangs außerhalb', garden([{ from: '2020-01-01', usage: 'ausgenommen' }, { from: '2025-04-01', usage: 'vermietet' }], work(['2024-01', '2025-03'])), 45205, 0],
    // Vom Vermieter selbst genutzt ab 01.07.: dieselben Tage; u1 bleibt in der Basis, 600 € × 181/365.
    ['ab Juli selbst genutzt', garden([{ from: '2025-07-01', usage: 'eigen' }], work(['2025-07'])), 29753, 0],
    // April bis Juni außerhalb: Abgerechnet wird nur der erste Abschnitt (90 Tage), 1.200 € × 90/365 / 2 = 147,95 €. Ab Juli selbst mindert ihn nicht.
    ['zurück ab Juli', garden(outFrom('2025-04-01', '2025-07-01'), work(['2025-07'])), 14795, 0],
    // Schaltjahr: 182 von 366 Tagen, 1.200 € × 182/366 / 2 = 298,36 €; Februar (29) selbst: × 153/182 = 250,82 €.
    ['Schaltjahr', garden(outFrom('2024-07-01'), work(['2024-02', '2024-02'], ['2024-07']), {}, {}, 2024), 25082, 4754],
    // Ein vereinbarter Einzelbetrag gilt für alle vermieteten Tage, auch nach der Rückkehr: 274 Tage, davon 184 selbst erledigt. 100 € × 90/274.
    ['Einzelbetrag', garden(outFrom('2025-04-01', '2025-07-01'), work(['2025-07']), {}, { key: 'amounts', tenancyAmounts: { t1: 10000, t2: 110000 } }), 3285, 6715],
  ]
  for (const [name, s, tenant, landlord] of cases) {
    assert.ok(Math.abs(shareOf(s, 't1') - tenant) <= 1, `${name}: t1 ${shareOf(s, 't1')} statt ${tenant}`)
    assert.ok(Math.abs(notAgreedOf(s) - landlord) <= 1, `${name}: Vermieter ${notAgreedOf(s)} statt ${landlord}`)
  }
})

test('Selbst erledigt, Zimmer zeitweise außerhalb: dieselbe Regel (#1476)', () => {
  // Wohnung 60 m² mit zwei gleichen Zimmern, daneben u2 mit 60 m². Bis 30.06. trägt z1 ein Viertel von 1.200 € × 181/365: 148,77 €.
  const of = (...tasks: [string, string?][]) => settle({
    units: [unit('w', { areaM2: 60 }), unit('z1', { areaM2: 20, parentUnitId: 'w', usageChanges: outFrom('2025-07-01') }), unit('z2', { areaM2: 20, parentUnitId: 'w' }), unit('u2', { areaM2: 60 })],
    tenancies: [tenancy('t1', 'z1', { caretakerTasks: work(...tasks) }), tenancy('t2', 'z2'), tenancy('t3', 'u2')], costItems: [item({ amountCents: 120000 })],
  })
  assert.equal(shareOf(of(['2025-07']), 't1'), 14877)
  assert.equal(shareOf(of(['2025-01', '2025-06']), 't1'), 0)
})

test('Selbst erledigt und zeitweise außerhalb: Hinweis und Rechenweg nennen die abgerechneten Tage (#1476)', () => {
  const s = garden(outFrom('2025-07-01'), work(['2025-04', '2025-09']))
  assert.match(only(noticesOf(s, 'caretaker.exempt')).text, /für 91 von 181 abgerechneten Tagen, 149,59\s€/)
  const row = s.statements.find((x) => x.tenancyId === 't1')?.rows.find((r) => r.costItemId === 'k') ?? assert.fail('keine Zeile')
  assert.match(row.steps?.find((x) => x.label === 'abzüglich Hauswarttätigkeit')?.value ?? '', /^91 von 181 abgerechneten Tagen selbst erledigt: /)
})

test('Vergütung ohne Position „Hauswart“: Hinweis mit Jahresbetrag, Fundstellen und dem Rat, sie zu erfassen', () => {
  const s = settle({ tenancies: [tenancy('t1', 'u1', { caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2')] })
  const n = only(noticesOf(s, 'caretaker.fee'))
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't1' })
  assert.match(n.text, /600,00\s€/)
  assert.match(n.text, /§ 2 Nr\. 14 BetrKV/)
  assert.match(n.text, /VIII ZR 27\/07/)
  assert.match(n.text, /keine Position der Kostenart „Hauswart“/)
  // Die Vergütung selbst verteilt die Abrechnung nicht: Nur erfasste Kosten werden umgelegt.
  assert.equal(s.totalCostsCents, 100000)
})

test('Vergütung mit Position „Hauswart“: kein Rat zum Erfassen; bei selbst erledigter Kostenart der Satz zu § 2 Nr. 14 Halbsatz 2', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1', { caretakerFees: [{ from: '2025-07', monthlyCents: 5000 }], caretakerTasks: [span('Gartenpflege')] }), tenancy('t2', 'u2')],
    costItems: [item(), item({ id: 'h', category: 'Hauswart', description: 'Hauswart Mieter t1', amountCents: 30000 })],
  })
  const n = only(noticesOf(s, 'caretaker.fee'))
  assert.match(n.text, /300,00\s€/)
  assert.doesNotMatch(n.text, /keine Position/)
  assert.match(n.text, /Nummern 2 bis 10 und 16/)
})

test('Vergütung im angebrochenen Monat anteilig, nur in der Zeit des Mietverhältnisses', () => {
  // Einzug 16.07.2025: Juli 16/31 von 50,00 € = 25,81 €, dazu August bis Dezember 250,00 €.
  const s = settle({ tenancies: [tenancy('t1', 'u1', { start: '2025-07-16', caretakerFees: [{ from: '2025-07', monthlyCents: 5000 }] }), tenancy('t2', 'u2')] })
  assert.match(only(noticesOf(s, 'caretaker.fee')).text, /275,81\s€/)
})

test('Durchsicht S1: Vergütung über der Miete: verrechnet wird höchstens die Miete, der Rest getrennt ausgezahlt', () => {
  const s = settle({ tenancies: [tenancy('t1', 'u1', { baseRents: [{ from: '2025-01', monthlyCents: 50000 }], caretakerFees: [{ from: '2025-01', monthlyCents: 60000 }] }), tenancy('t2', 'u2')] })
  const n = only(noticesOf(s, 'caretaker.fee'))
  assert.match(n.text, /7\.200,00\s€/)
  assert.match(n.text, /verrechnet werden 6\.000,00\s€/)
  assert.match(n.text, /übrigen 1\.200,00\s€ werden getrennt ausgezahlt/)
})

// ---------- Mietkonto und Steuer ----------

const rentPayments = (tenancyId: string, cents: number, months = 12) =>
  Array.from({ length: months }, (_, k) => ({ id: `${tenancyId}-${k}`, tenancyId, date: `2025-${String(k + 1).padStart(2, '0')}-03`, amountCents: cents, kind: 'rent' as const }))

test('Mietkonto: die verrechnete Vergütung tilgt die Miete; wer Miete minus Vergütung zahlt, hat keinen Rückstand', () => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const mit = rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: [...rentPayments('t1', 45000), ...rentPayments('t2', 50000)],
  }), 2025), { asOf: '2026-01-31' })
  const row = mit.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.arrearsCents, 0)
  assert.ok(row.months.every((m) => m.status === 'paid'), JSON.stringify(row.months.map((m) => m.status)))
  assert.equal(row.paidYearCents, 600000)
  assert.equal(row.caretakerOffsetCents, 60000)
  const other = mit.rows.find((r) => r.tenancyId === 't2') ?? assert.fail('keine Zeile für t2')
  assert.equal(other.caretakerOffsetCents, undefined)
  // Gegenprobe ohne Vergütung: dieselben Zahlungen lassen je Monat 50,00 € offen.
  const ohne = rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: [...rentPayments('t1', 45000), ...rentPayments('t2', 50000)],
  }), 2025), { asOf: '2026-01-31' })
  assert.equal(ohne.rows.find((r) => r.tenancyId === 't1')?.arrearsCents, 60000)
})

test('Mietkonto: Ohne erfasste Mietzahlung im Objekt verrechnet nichts; die Zeilen sind dieselben wie ohne Vergütung', () => {
  // Ohne Mietzahlung zählt das angezeigte Jahr für sich (#281); eine Verrechnung allein beginnt keine Erfassung, sonst
  // stünde für den anderen Mieter plötzlich ein anderes Konto da.
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const ledgerWith = (fees: boolean) => rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, ...(fees ? { caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] } : {}) }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: [],
  }), 2025), { asOf: '2026-01-31' })
  assert.deepEqual(ledgerWith(true), ledgerWith(false))
})

test('Mietkonto: Die Verrechnung beginnt die Erfassung nicht; der andere Mieter behält sein Konto', () => {
  // Die erste erfasste Zahlung des Objekts ist die von t2 am 03.03.2025; ab März führt das Konto beide.
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const l = rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: rentPayments('t2', 50000).slice(2),
  }), 2025), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.ledgerStart, '2025-03-01')
  // März bis Dezember je 450,00 € offen; Januar und Februar sind nicht erfasst.
  assert.equal(row.arrearsCents, 450000)
  assert.equal(row.caretakerOffsetCents, 50000)
})

test('Mietkonto: vor dem Beginn der Erfassung verrechnet nichts', () => {
  // Die erste erfasste Zahlung des Objekts ist vom 03.07.2025; Januar bis Juni sind nicht erfasst und bleiben es.
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const l = rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: rentPayments('t1', 45000).slice(6),
  }), 2025), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.deepEqual(row.months.map((m) => m.status), [...Array(6).fill('notRecorded'), ...Array(6).fill('paid')])
  assert.equal(row.arrearsCents, 0)
  assert.equal(row.closingBalanceCents, 0)
})

test('Steuer: die verrechnete Vergütung ist zugeflossene Miete; die Vergütung selbst nur über eine Kostenposition', () => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const r = taxReport(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    costItems: [item({ id: 'h', category: 'Hauswart', description: 'Hauswart Mieter t1', amountCents: 60000 })],
    payments: [...rentPayments('t1', 45000), ...rentPayments('t2', 50000)],
  }), 2025))
  assert.equal(r.income.paidCents, 1200000)
  assert.equal(r.income.received?.totalCents, 1200000)
  assert.equal(r.income.received?.rentCents, 1200000)
  assert.equal(r.income.tenanciesWithoutPayment, 0)
  assert.equal(r.expenses.totalCents, 60000)
})

// #915 (Invariante X9 f, Startwert 1970, reduziert): Einzug am 15.04.2025, Miete 500 €, Vergütung bis Juni 600 € (über
// der Miete), ab Juli 50 €. Bis Juni zahlt der Mieter nichts, denn die Vergütung tilgt die ganze Miete; die erste
// Überweisung kommt im Juli (450 €). Die Verrechnung von April bis Juni ist zugeflossene Miete, auch wenn das Objekt erst
// ab Juli Zahlungen erfasst: Für diese Monate war nichts zu erfassen. Steuer 2025: 16/30 × 500 € = 266,67 € für April,
// 2 × 500 € für Mai und Juni, 6 × 500 € (450 € Überweisung + 50 € Verrechnung) für Juli bis Dezember = 4.266,67 €.
// Vorher 3.000,00 €, denn das Konto begann erst mit der Überweisung im Juli.
const fullOffsetFirst = (neighbour: boolean) => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const t1 = tenancy('t1', 'u1', { start: '2025-04-15', baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 60000 }, { from: '2025-07', monthlyCents: 5000 }] })
  return snapshotOf(source({
    units: neighbour ? [unit('u1'), unit('u2')] : [unit('u1')],
    tenancies: neighbour ? [t1, tenancy('t2', 'u2', { baseRents: rents })] : [t1],
    payments: [...rentPayments('t1', 45000).slice(6), ...(neighbour ? rentPayments('t2', 50000) : [])],
  }), 2025)
}

test('#915 Steuer: ganz verrechnete Monate vor der ersten Überweisung sind zugeflossene Miete', () => {
  for (const neighbour of [false, true]) {
    const r = taxReport(fullOffsetFirst(neighbour))
    const own = r.income.received?.byTenancy.find((b) => b.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
    assert.equal(own.rentCents, 426667, neighbour ? 'mit Nachbar' : 'allein im Objekt')
    assert.equal(own.unallocatedCents, 0)
  }
})

test('#915 Mietkonto: ganz verrechnete Monate vor der ersten Überweisung sind bezahlt, nicht „nicht erfasst“', () => {
  const l = rentLedger(fullOffsetFirst(false), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  // `ledgerStart` steht nur da, wenn das Konto nach dem Mietbeginn beginnt; vorher stand '2025-07-01'.
  assert.equal(row.ledgerStart, undefined)
  // April bis Juni bezahlt durch die Verrechnung; vorher standen sie als „nicht erfasst“ da (Januar bis März ohne Soll).
  assert.deepEqual(row.months.slice(3, 6).map((m) => [m.month, m.status, m.paidCents]), [[4, 'paid', 26667], [5, 'paid', 50000], [6, 'paid', 50000]])
  assert.ok(row.months.every((m) => m.status === 'paid'), JSON.stringify(row.months.map((m) => m.status)))
  assert.equal(row.caretakerOffsetCents, 26667 + 2 * 50000 + 6 * 5000)
  assert.equal(row.arrearsCents, 0)
  assert.equal(row.closingBalanceCents, 0)
})

test('#915 Steuer und Mietkonto: Vergütung immer über der Miete, keine Überweisung im Objekt: die Miete fließt zu', () => {
  // Invariante X9 f, Startwert 1935, reduziert: allein im Objekt, Miete 500 €, Vergütung 600 €. Der Mieter überweist nie
  // etwas, es gibt nichts zu erfassen. Steuer 2025: 12 × 500 € = 6.000,00 € zugeflossen (vorher 0,00 €).
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const snap = snapshotOf(source({ units: [unit('u1')], tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 60000 }] })], payments: [] }), 2025)
  assert.equal(taxReport(snap).income.received?.rentCents, 600000)
  const row = rentLedger(snap, { asOf: '2026-01-31' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.ok(row.months.every((m) => m.status === 'paid'), JSON.stringify(row.months.map((m) => m.status)))
  assert.equal(row.caretakerOffsetCents, 600000)
  assert.equal(row.arrearsCents, 0)
})

// #924: Mieter A (Kaltmiete 500 €) verrechnet seine Vergütung Januar bis März ganz (500 €), ab April 400 € von 500 €.
// A überweist nichts, B (Kaltmiete 500 €) höchstens einmal. Die Verrechnung tilgt jeden Monat, ob erfasst wird oder
// nicht (H 11 EStH, BFH vom 19.04.1977): 3 × 500 € + 9 × 400 € = 5.100 € sind A zugeflossen, gleich ob und wann B etwas
// erfasst hat. Vorher 1.500 € (ohne Zahlung von B), 400 € (B am 03.12.) und 5.100 € (B am 03.01.). Das Mietkonto bleibt,
// wie es war: Es führt die Verrechnung erst ab dem Beginn der Erfassung.
const neighbourPaid = (date: string | null) => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  return snapshotOf(source({
    tenancies: [
      tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 50000 }, { from: '2025-04', monthlyCents: 40000 }] }),
      tenancy('t2', 'u2', { baseRents: rents }),
    ],
    payments: date === null ? [] : [{ id: 'b', tenancyId: 't2', date, amountCents: 50000, kind: 'rent' as const }],
  }), 2025)
}

test('#924 Steuer: die Verrechnung von A fließt zu, gleich ob und wann B eine Zahlung erfasst hat', () => {
  for (const [date, b] of [[null, 0], ['2025-12-03', 50000], ['2025-01-03', 50000]] as const) {
    const r = taxReport(neighbourPaid(date))
    const own = r.income.received?.byTenancy.find((x) => x.tenancyId === 't1') ?? assert.fail(`keine Zeile für t1 (B: ${date})`)
    assert.equal(own.rentCents, 510000, `B: ${date}`)
    assert.equal(own.unallocatedCents, 0, `B: ${date}`)
    assert.equal(own.formerYearsCents, 0, `B: ${date}`)
    // Zeile 32 und Gezahlt nach Datum zählen dieselbe Verrechnung, die Summe der Zeilen bleibt.
    assert.equal(r.income.received?.totalCents, 510000 + b, `B: ${date}`)
    assert.equal(r.income.paidCents, 510000 + b, `B: ${date}`)
  }
})

// Durchsicht #924, M1: Verrechnet der einzige Mieter nur einen Teil der Miete und ist keine Zahlung erfasst, fehlt der Rest
// (12 × 100 €) in den Einnahmen. Der Hinweis „Zahlungen fehlen“ muss stehen bleiben; die Verrechnungen nur für die Steuer
// sind keine erfasste Zahlung. Tilgt die Vergütung jeden Monat ganz, gibt es nichts zu überweisen, und der Hinweis schweigt.
test('#924 Durchsicht M1: nur teilweise verrechnet und nichts erfasst: der Mieter zählt als ohne Zahlung', () => {
  const alone = (feeCents: number) => taxReport(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: [{ from: '2025-01', monthlyCents: 50000 }], caretakerFees: [{ from: '2025-01', monthlyCents: feeCents }] })],
    payments: [],
  }), 2025)).income
  const part = alone(40000)
  assert.equal(part.received?.totalCents, 480000)
  assert.deepEqual([part.tenanciesWithSoll, part.tenanciesWithoutPayment], [1, 1])
  const whole = alone(50000)
  assert.deepEqual([whole.tenanciesWithSoll, whole.tenanciesWithoutPayment], [1, 0])
})

test('#924 Mietkonto: die Steuer ändert das Konto von A nicht', () => {
  const rowOf = (date: string | null) => rentLedger(neighbourPaid(date), { asOf: '2026-01-31' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  // Ohne Zahlung im Objekt: nur die ganz verrechneten Monate (#915), April bis Dezember offen.
  const none = rowOf(null)
  assert.deepEqual([none.ledgerStart, none.caretakerOffsetCents, none.arrearsCents], [undefined, 150000, 450000])
  // B am 03.12.: das Konto beginnt im Dezember.
  const december = rowOf('2025-12-03')
  assert.deepEqual([december.ledgerStart, december.caretakerOffsetCents, december.arrearsCents], ['2025-12-01', 40000, 10000])
  // B am 03.01.: das ganze Jahr.
  const january = rowOf('2025-01-03')
  assert.deepEqual([january.ledgerStart, january.caretakerOffsetCents, january.arrearsCents], [undefined, 510000, 90000])
})

test('#915 Mietkonto: ein nur teilweise verrechneter Monat vor der ersten Überweisung bleibt nicht erfasst', () => {
  // Gegenprobe: Im Juni verrechnet die Vergütung nur 400 € von 500 €; ob die übrigen 100 € kamen, weiß niemand. Das Konto
  // beginnt deshalb im Juli wie bisher, auch April und Mai (ganz verrechnet) zählen nicht, denn sie hängen nicht am Juli.
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const t1 = tenancy('t1', 'u1', { start: '2025-04-15', baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 60000 }, { from: '2025-06', monthlyCents: 40000 }, { from: '2025-07', monthlyCents: 5000 }] })
  const l = rentLedger(snapshotOf(source({ units: [unit('u1')], tenancies: [t1], payments: rentPayments('t1', 45000).slice(6) }), 2025), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.ledgerStart, '2025-07-01')
  assert.equal(row.caretakerOffsetCents, 6 * 5000)
})

test('Auszug: die Verrechnung steht als eigener Teil mit Kennzeichen, die Überweisung ohne', () => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const st = rentStatement(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: rentPayments('t1', 45000),
  }), 2025), 't1', { asOf: '2026-01-31' }) ?? assert.fail('kein Auszug')
  const jan = st.months[0] ?? assert.fail('kein Januar')
  assert.deepEqual(jan.payments.map((p) => [p.date, p.cents, p.caretakerOffset ?? false]), [['2025-01-01', 5000, true], ['2025-01-03', 45000, false]])
})

test('Durchsicht S1: im Mietkonto verrechnet höchstens die Miete des Monats', () => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const l = rentLedger(snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2025-01', monthlyCents: 60000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    payments: rentPayments('t2', 50000),
  }), 2025), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.caretakerOffsetCents, 600000)
  assert.equal(row.paidYearCents, 600000)
  assert.equal(row.arrearsCents, 0)
  assert.equal(row.closingBalanceCents, 0)
})

// #829 und #830 zusammen: Der Stellplatz als eigener Posten gehört zum Soll des Monats; die Obergrenze zählt ihn mit.
test('Stellplatz als eigener Posten: Miete 500 €, Stellplatz 50 €, Vergütung 520 € verrechnet 520 € je Monat', () => {
  const rents = [{ from: '2025-01', monthlyCents: 50000 }]
  const t1 = tenancy('t1', 'u1', { baseRents: rents, parking: 'separate', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }], caretakerFees: [{ from: '2025-01', monthlyCents: 52000 }] })
  const l = rentLedger(snapshotOf(source({ tenancies: [t1, tenancy('t2', 'u2', { baseRents: rents })], payments: rentPayments('t2', 50000) }), 2025), { asOf: '2026-01-31' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.caretakerOffsetCents, 12 * 52000)
  // Offen bleiben je Monat 30 €: 550 € Soll, 520 € verrechnet.
  assert.equal(row.closingBalanceCents, -12 * 3000)
  const n = only(noticesOf(settle({ tenancies: [t1, tenancy('t2', 'u2')] }), 'caretaker.fee'))
  assert.doesNotMatch(n.text, /getrennt ausgezahlt/)
})

// Durchsicht M1: Stichtag 15.06.2026 im laufenden Jahr. Die Verrechnung zählt bis Juni, nicht bis Dezember.
const runningYear = () => {
  const rents = [{ from: '2026-01', monthlyCents: 50000 }]
  const pay = (tenancyId: string, cents: number) => Array.from({ length: 6 }, (_, k) => ({ id: `${tenancyId}-${k}`, tenancyId, date: `2026-${String(k + 1).padStart(2, '0')}-03`, amountCents: cents, kind: 'rent' as const }))
  return snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { baseRents: rents, caretakerFees: [{ from: '2026-01', monthlyCents: 5000 }] }), tenancy('t2', 'u2', { baseRents: rents })],
    costItems: [],
    payments: [...pay('t1', 45000), ...pay('t2', 50000)],
  }), 2026)
}

test('Durchsicht M1: Mietkonto und Auszug zum 15.06.2026 ohne Verrechnung nach dem Stichtag', () => {
  const l = rentLedger(runningYear(), { asOf: '2026-06-15' })
  const row = l.rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.paidYearCents, 300000)
  assert.equal(row.caretakerOffsetCents, 30000)
  const st = rentStatement(runningYear(), 't1', { asOf: '2026-06-15' }) ?? assert.fail('kein Auszug')
  const later = st.months.flatMap((m) => m.payments).filter((p) => p.date > '2026-06-15')
  assert.deepEqual(later, [])
})

test('Durchsicht M1: Steuer 2026 zum 15.06.2026 zählt 3.000 € von t1, nicht 3.300 €', () => {
  const r = taxReport(runningYear(), undefined, { asOf: '2026-06-15' })
  assert.equal(r.income.received?.rentCents, 600000)
  assert.equal(r.income.paidCents, 600000)
})

// Gegenprüfung von M1: Der Endsaldo zum 31.12. führt das Soll bis Dezember, also auch die Verrechnung bis Dezember. Miete
// 500 €, Vergütung 100 €, Auszug 31.12.2026, Überweisungen von 400 € bis Oktober, Stichtag 15.10.2026: Soll 6.000 €,
// überwiesen 4.000 €, verrechnet 1.200 €, Endsaldo -800 € (nicht -1.000 €, die zu viel gegen die Kaution liefen).
// Status, Gezahlt und Rückstand zählen die Verrechnung weiter nur bis zum Stichtag.
test('Gegenprüfung M1: Endsaldo zum 31.12. mit der Verrechnung bis Dezember, Gezahlt nur bis zum Stichtag', () => {
  const rents = [{ from: '2026-01', monthlyCents: 50000 }]
  const pay = Array.from({ length: 10 }, (_, k) => ({ id: `p${k}`, tenancyId: 't1', date: `2026-${String(k + 1).padStart(2, '0')}-03`, amountCents: 40000, kind: 'rent' as const }))
  const snap = () => snapshotOf(source({
    tenancies: [tenancy('t1', 'u1', { start: '2026-01-01', end: '2026-12-31', baseRents: rents, caretakerFees: [{ from: '2026-01', monthlyCents: 10000 }] })],
    units: [unit('u1')], costItems: [], payments: pay,
  }), 2026)
  const row = rentLedger(snap(), { asOf: '2026-10-15' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile für t1')
  assert.equal(row.closingBalanceCents, -80000)
  assert.equal(row.paidYearCents, 500000)
  assert.equal(row.caretakerOffsetCents, 100000)
  const st = rentStatement(snap(), 't1', { asOf: '2026-10-15' }) ?? assert.fail('kein Auszug')
  assert.equal(st.row?.closingBalanceCents, -80000)
})

test('Lexikon: das Beispiel rechnet wie die Abrechnung', () => {
  assert.match(exampled(GLOSSARY.caretakerTenant), /1\.000 € × 50\/100 = 500 €, und die übrigen 500 € tragen Sie/)
  assert.match(exampled(GLOSSARY.caretakerTenant), /600 € im Jahr/)
  assert.match(GLOSSARY.caretakerTenant.norm ?? '', /VIII ZR 27\/07/)
  assert.match(GLOSSARY.caretakerTenant.norm ?? '', /VIII ZR 41\/12/)
})

// Durchsicht #915, Muss 1: Liegt die erste Überweisung in einem späteren Jahr als die ganz verrechneten Monate, bildete der
// Schnappschuss des früheren Jahres die Verrechnungen nur bis Dezember; die Kette zum Beginn riss ab, 2024 stand „nicht
// erfasst“ mit 6.000 € Guthaben, während 2025 mit 0 € begann.
const offsetYearBefore = (year: number) => {
  const rents = [{ from: '2024-01', monthlyCents: 50000 }]
  const t1 = tenancy('t1', 'u1', { start: '2024-01-01', personHistory: [{ from: '2024-01-01', persons: 1 }], baseRents: rents, caretakerFees: [{ from: '2024-01', monthlyCents: 60000 }, { from: '2025-07', monthlyCents: 5000 }] })
  return snapshotOf(source({ units: [unit('u1')], tenancies: [t1], costItems: [], payments: rentPayments('t1', 45000).slice(6) }), year)
}

test('#915 Durchsicht: ganz verrechnete Monate im Vorjahr der ersten Überweisung sind bezahlt, die Salden schließen an', () => {
  const y2024 = rentLedger(offsetYearBefore(2024), { asOf: '2026-01-31' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile 2024')
  const y2025 = rentLedger(offsetYearBefore(2025), { asOf: '2026-01-31' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile 2025')
  assert.equal(y2024.ledgerStart, undefined)
  assert.ok(y2024.months.every((m) => m.status === 'paid'), JSON.stringify(y2024.months.map((m) => m.status)))
  assert.equal(y2024.closingBalanceCents, 0)
  assert.equal(y2025.openingBalanceCents, y2024.closingBalanceCents)
  assert.equal(y2025.closingBalanceCents, 0)
  const income = taxReport(offsetYearBefore(2024)).income.received?.byTenancy.find((b) => b.tenancyId === 't1') ?? assert.fail('keine Steuerzeile 2024')
  assert.equal(income.rentCents, 600000)
  assert.equal(income.unallocatedCents, 0)
})

// Integrationsdurchsicht Daten (#915): Reichen die ganz verrechneten Monate nicht bis zum Mietbeginn, beginnt das Konto mit
// dem ersten von ihnen. Die Zeile nennt dann den Grund (`ledgerStartOffset`), nicht „erste erfasste Mietzahlung“: In
// diesem Monat gibt es keine Zahlung, nur die Verrechnung.
test('#915 Integrationsdurchsicht: Beginn ab dem ersten ganz verrechneten Monat trägt ledgerStartOffset', () => {
  const rents = [{ from: '2024-01', monthlyCents: 50000 }]
  const t1 = tenancy('t1', 'u1', { start: '2024-01-01', personHistory: [{ from: '2024-01-01', persons: 1 }], baseRents: rents, caretakerFees: [{ from: '2024-06', monthlyCents: 60000 }, { from: '2025-07', monthlyCents: 5000 }] })
  const snap = snapshotOf(source({ units: [unit('u1')], tenancies: [t1], costItems: [], payments: rentPayments('t1', 45000).slice(6) }), 2024)
  const row = rentLedger(snap, { asOf: '2026-01-31' }).rows.find((r) => r.tenancyId === 't1') ?? assert.fail('keine Zeile 2024')
  assert.equal(row.ledgerStart, '2024-06-01')
  assert.equal(row.ledgerStartOffset, true)
  assert.equal(row.ledgerStartNamed, undefined)
  assert.equal(row.ledgerStartPaidOn, undefined)
})
