// Was die Akte (#1168) und das Druckblatt „Stand des Mietverhältnisses“ (#1140) zur Miete und aus Abrechnungen als offen nennen,
// ergibt zusammen genau das, was der Mieter schuldet: nichts doppelt (#1213), nichts verschwiegen (#1215). Zufällige Bestände mit
// festem Startwert durch die echte Rechnung des Servers (Mietkonto, Abrechnungsreife, Posten der Abrechnungen).
//
// Der Maßstab ist von Hand gerechnet und kennt weder Tilgung noch Gründe: Kaltmiete aller fälligen Monate, je Jahr mit
// erteilter Abrechnung deren Kosten, sonst die vereinbarten Vorauszahlungen, weniger alles Gezahlte.
import { expect, test } from 'vitest'
import type { LedgerStatement } from '../../server/src/calc.ts'
import { rentStatement } from '../../server/src/calc.ts'
import { laterPrepayments } from '../../server/src/laterPrepayments.ts'
import { ledgerStatementsFor } from '../../server/src/ledgerStatements.ts'
import { allocateRentPayments, monthCoverage } from '../../server/src/rentAllocation.ts'
import { claimsOfStock, settlementClaimsView } from '../../server/src/settlementClaims.ts'
import { snapshotFor } from '../../server/src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import type { Payment, RentStatementView, Tenancy } from '../../shared/types.ts'
import { fileOpenItems } from './tenancyFile'
import { tenancyStanding, type TenancyStandingInput } from './tenancyStanding'

const TODAY = '2026-12-23'
const FROM = Number(import.meta.env.INV_FROM ?? 1)
const TO = Number(import.meta.env.INV_TO ?? 300)
const YEARS = [2024, 2025]
function rngOf(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Credit = 'paid' | 'between' | 'agreed'
type Year = { year: number; costs: number; closed: boolean; sent: boolean; included: boolean; credit: Credit }

function stockOf(seed: number) {
  const rnd = rngOf(seed)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const pick = <X,>(list: readonly [X, ...X[]]): X => list[Math.floor(rnd() * list.length)] ?? list[0]
  const rent = int(30000, 90000), prepay = int(5000, 25000)
  const end = pick([null, null, '2025-12-31', '2025-06-30', '2024-12-31'])
  const tenancy: Tenancy = {
    id: 't1', unitId: 'u1', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2024-01-01', end, prepayments: [{ from: '2024-01', monthlyCents: prepay }],
    prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: rent }],
  }
  const months = Array.from({ length: 36 }, (_, k) => `${2024 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`).filter((m) => end === null || m <= end.slice(0, 7))
  // Entweder nennt jede Zahlung ihren Monat, dann auch spätere Nachzahlungen, oder keine; nie mehr als das Soll des Monats,
  // damit nichts im Voraus gezahlt ist.
  const named = rnd() < 0.6
  const payments: Payment[] = []
  const pay = (date: string, amountCents: number, more: Partial<Payment>) => { if (amountCents > 0) payments.push({ id: `p${String(payments.length).padStart(3, '0')}`, tenancyId: 't1', date, amountCents, kind: 'rent', note: '', ...more } as Payment) }
  months.forEach((m, k) => {
    const paid = k === 0 ? rent + prepay : pick([rent + prepay, rent + prepay, rent + prepay, rent, 0, int(1, rent + prepay)])
    pay(`${m}-02`, paid, named ? { designatedMonth: m } : {})
    if (named && rnd() < 0.3) pay(pick([`${m}-20`, '2026-11-10']), int(0, rent + prepay - paid), { designatedMonth: m })
  })
  const years = YEARS.map((year): Year => {
    const closed = rnd() < 0.75
    return { year, costs: int(0, 400000), closed, sent: closed && rnd() < 0.85, included: rnd() < 0.8, credit: pick(['paid', 'between', 'agreed']) }
  }).filter((y) => end === null || y.year <= Number(end.slice(0, 4)))
  const closedSettlements = years.filter((y) => y.closed).map((y) => {
    const closedAt = `${y.year + 1}-03-15`
    const own = months.filter((m) => m.startsWith(String(y.year)))
    const agreed = own.length * prepay
    // „Gezahlte ansetzen“: was bis zum Abschluss auf die Vorauszahlungen des Jahres gezahlt ist
    const paid = monthCoverage(tenancy, allocateRentPayments(tenancy, payments.filter((p) => p.date <= closedAt)), own, closedAt).reduce((a, c) => a + c.paid.prepayment, 0)
    const credited = y.credit === 'agreed' ? agreed : y.credit === 'paid' ? paid : int(paid, agreed)
    return { y, credited, entry: { propertyId: 'h', period: calendarPeriod(y.year), closedAt: `${closedAt}T10:00:00.000Z`, sentAt: y.sent ? `${y.year + 1}-03-20` : null,
      settlement: { statements: y.included ? [{ tenancyId: 't1', prepaymentCents: credited, balanceCents: credited - y.costs }] : [] } } }
  })
  // Die Nachzahlung ganz oder zum Teil gezahlt, mit oder ohne Bestimmung; manche Abrechnung ist danach wieder geöffnet
  // Ohne Bestimmung tilgt eine Zahlung die älteste offene Abrechnung, auch eine noch nicht versandte; die zählt der Maßstab
  // nicht mit. Gibt es eine, nennt die Zahlung deshalb ihre Abrechnung, und keine wird wieder geöffnet (dann gälte die
  // Bestimmung nicht mehr).
  const unsent = years.some((y) => y.closed && !y.sent)
  const reopened = new Set<number>()
  for (const { y, credited } of closedSettlements) {
    if (!y.included || !y.sent || y.costs <= credited || rnd() < 0.4) continue
    const designated = rnd() < 0.5 || unsent
    pay(`${y.year + 1}-04-10`, rnd() < 0.6 ? y.costs - credited : int(1, y.costs - credited), { kind: 'settlement', ...(designated ? { designatedSettlement: `objekt:h|${calendarPeriod(y.year)}` } : {}) })
    if (!unsent && rnd() < 0.25) reopened.add(y.year)
  }
  const left = closedSettlements.filter(({ y }) => !reopened.has(y.year))
  return { tenancy, rent, prepay, months, payments, left, reopened }
}

function answersOf(s: ReturnType<typeof stockOf>): TenancyStandingInput & { reasons: string[] } {
  const units = [{ id: 'u1', propertyId: 'h', name: 'EG', areaM2: 50, participates: true }]
  const property = { id: 'h', name: 'Haus Birke', address: '' }
  const closedSettlements = s.left.map((x) => x.entry)
  const source = { properties: [property], units, tenancies: [s.tenancy], costItems: [], meters: [], readings: [], payments: s.payments, closedSettlements, closedHeatingSettlements: [], heatingPlants: [] }
  const snapshot = snapshotFor(source as unknown as Parameters<typeof snapshotFor>[0], 'h', calendarYearPeriod(2026))
  const statements: LedgerStatement[] = ledgerStatementsFor(snapshot, closedSettlements, [], '2027-12-31', 'h')
  const statement = rentStatement(snapshot, 't1', { asOf: TODAY, statements })
  if (!statement) throw new Error('kein Auszug')
  const claims = { ...source, laterPrepayments: laterPrepayments(snapshot, statements, TODAY) } as unknown as Parameters<typeof settlementClaimsView>[0]
  const view: RentStatementView = { statement, depositRentCents: 0, reminder: { asOf: TODAY, open: statement.open, totalCents: statement.openTotalCents } }
  return {
    tenancy: s.tenancy, property, today: TODAY, landlord: { landlordName: '', landlordAddress: '', landlordContact: '', iban: '' },
    view, settlements: settlementClaimsView(claims, 'h', claimsOfStock(claims)), claims: { claims: [], stale: [] }, plans: [], deposits: [],
    reasons: (statement.account?.notDemandable ?? []).map((n) => n.reason),
  }
}

// Kaltmiete und Vorauszahlungen sind ganze Monate; eine Abrechnung zählt erst, wenn sie erteilt ist und den Mieter enthält
function owedOf(s: ReturnType<typeof stockOf>): number {
  const issued = new Map(s.left.filter(({ y }) => y.sent && y.included).map(({ y }) => [y.year, y.costs]))
  const prepay = s.months.filter((m) => !issued.has(Number(m.slice(0, 4)))).length * s.prepay
  return s.months.length * s.rent + prepay + [...issued.values()].reduce((a, c) => a + c, 0) - s.payments.reduce((a, p) => a + p.amountCents, 0)
}
const amounts = (text: string): number[] => [...text.matchAll(/([\d.]+),(\d\d)\s€/g)].map((m) => Number((m[1] ?? '').replaceAll('.', '')) * 100 + Number(m[2]))
const first = (text: string): number => amounts(text)[0] ?? 0
const standOf = (text: string): number => (/zu erstatten/.test(text) ? -first(text) : first(text))

const fileSum = (i: TenancyStandingInput): number => fileOpenItems({ ...i, increases: [], objections: [], damages: [], works: [] })
  .filter((o) => !o.text.includes('noch nicht als versendet markiert'))
  .reduce((a, o) => a + (o.key.startsWith('settlement:') ? standOf(o.text) : o.key.startsWith('loose:') || o.key === 'rent:credit' ? -first(o.text) : first(o.text)), 0)

function sheetSum(i: TenancyStandingInput): number {
  const sections = tenancyStanding(i).sections
  const rent = sections.find((x) => x.title === 'Mietkonto')?.tables[0]?.table.rows ?? []
  const settlements = sections.find((x) => x.title === 'Abrechnungen')
  return rent.filter(([label]) => /Rückstand aus fälligen|nicht mehr einzeln|zählt noch nicht/.test(label ?? '')).reduce((a, [, cents]) => a + first(cents ?? ''), 0)
    + (settlements?.tables[0]?.table.rows ?? []).filter(([label]) => label?.includes('versandt am')).reduce((a, r) => a + standOf(r[2] ?? ''), 0)
    - (settlements?.notes ?? []).filter((n) => n.startsWith('Keiner Abrechnung zugeordnet')).reduce((a, n) => a + amounts(n).reduce((x, c) => x + c, 0), 0)
}

test('Zufallsbestände: Akte und Druckblatt nennen zusammen genau, was der Mieter aus Miete und Abrechnungen schuldet', () => {
  const seen = new Map<string, number>()
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  const wrong: string[] = []
  for (let seed = FROM; seed <= TO; seed++) {
    const stock = stockOf(seed)
    const answers = answersOf(stock)
    const owed = owedOf(stock), file = fileSum(answers), sheet = sheetSum(answers)
    if (file !== owed || sheet !== owed) wrong.push(`Startwert ${seed}: geschuldet ${owed}, Akte ${file}, Druckblatt ${sheet} (${answers.reasons.join(', ')})`)
    for (const r of answers.reasons) count(r)
    if (stock.reopened.size > 0) count('wieder geöffnet')
    if (stock.left.some(({ y }) => y.sent && !y.included)) count('fehlt in der Abrechnung')
    if (answers.view.statement.row === null) count('ohne Zeile')
  }
  expect(wrong).toEqual([])
  // Die Startwerte treffen jeden Fall; sonst prüfte der Test nichts.
  if (TO - FROM >= 299) for (const what of ['inStatement', 'creditedAsPaid', 'deadlinePassed', 'wieder geöffnet', 'fehlt in der Abrechnung', 'ohne Zeile']) expect(seen.get(what) ?? 0, what).toBeGreaterThan(5)
})
