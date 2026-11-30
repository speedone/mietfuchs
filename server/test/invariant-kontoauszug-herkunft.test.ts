// Invariante (#769, Durchsicht M4): Jeder Eingang hat eine WAHRE Herkunft (Mietverhältnis und Art), und geprüft wird nicht
// gegen die Bedingungen, die der Code hinschreibt, sondern gegen sie: Steht die IBAN bei mehreren Mietverhältnissen, ist
// ein grüner Vorschlag nie beim falschen Mietverhältnis und nie mit falscher Art (grün heißt Miete). Zufallsbestand mit
// festem Startwert: Staffeln (Mieterhöhung), anteilige Monate, Beginn und Ende im Monat, nicht laufende Mietverhältnisse,
// unbekanntes Soll, Kaution mit Raten, offene Nachzahlung, Rückstand. Herkunft: Miete des Buchungs-, Vor- oder
// Folgemonats, zwei Monate, Kaution oder Rate, Nachzahlung, Rückstand.
//
// Verbleibende echte Zufallsgleichheiten werden einzeln benannt und gezählt, nicht pauschal ausgenommen: Gleicht ein
// Einmalbetrag (Kaution, Rate, Nachzahlung, Rückstand) genau der Miete DESSELBEN Mietverhältnisses im Buchungsmonat, ist er
// von dieser Miete nicht zu unterscheiden; das gilt ebenso bei einer IBAN an nur einem Mietverhältnis (Stand vor #769) und
// trifft das richtige Mietverhältnis.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestWithSettlement, type MatchContext, type MatchTenancy } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import type { OpenSettlement, RentAccount } from '../src/bank/settlementMatch.ts'

const IBAN = 'DE02120300000000202051'
function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const POOL = [5950, 8000, 9500, 30000, 42500, 59500, 70000, 85000, 90000, 119000, 85000, 42500]
const daysIn = (m: string): number => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()
const addMonth = (m: string, k: number): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7)
const runsOn = (t: { start: string; end: string | null }, d: string): boolean => t.start <= d && (t.end === null || d <= t.end)

type Origin = 'rent-cur' | 'rent-prev' | 'rent-next' | 'two-months' | 'deposit-third' | 'deposit-full' | 'settlement' | 'arrears'
const ORIGINS: readonly Origin[] = ['rent-cur', 'rent-cur', 'rent-cur', 'rent-prev', 'rent-next', 'two-months', 'deposit-third', 'deposit-full', 'settlement', 'arrears']
const RENT: ReadonlySet<Origin> = new Set(['rent-cur', 'rent-prev', 'rent-next', 'two-months', 'arrears'])

test('Invariante: bei mehreren Mietverhältnissen je IBAN ist grün nie beim falschen Mietverhältnis oder mit falscher Art', () => {
  const rnd = random(76904)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const pick = <T>(a: readonly T[]): T => a[int(0, a.length - 1)] ?? assert.fail('leere Auswahl')
  const ROUNDS = 60000
  let cases = 0
  let greens = 0
  let eligible = 0
  let notGreen = 0
  const sameAsOwnRent = new Map<Origin, number>()
  const wrong: string[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const ts = Array.from({ length: int(2, 4) }, (_, i) => {
      const base = pick(POOL)
      const rise = rnd() < 0.2 ? { from: pick(['2025-03', '2025-04', '2025-05']), cents: pick(POOL) } : null
      const start = rnd() < 0.75 ? '2024-01-01' : `2025-0${int(2, 4)}-${String(int(1, 28)).padStart(2, '0')}`
      const endRaw = rnd() < 0.8 ? null : `2025-0${int(3, 4)}-${String(int(1, 28)).padStart(2, '0')}`
      // Kaution: drei KALTmieten (rund 80 % der Warmmiete, auf volle Euro), offen oder laut Stammdaten erhalten.
      const cold = Math.round((base * 0.8) / 100) * 100
      const deposit = rnd() < 0.6 ? cold * 3 : undefined
      const depositStatus = deposit !== undefined && rnd() < 0.5 ? ('erhalten' as const) : undefined
      // Umfeld bei JEDEM Mietverhältnis (Nachprüfung): offene Nachzahlung und Rückstand, nicht nur beim wahren.
      const settlement = rnd() < 0.15 ? int(2000, 60000) : null
      const arrears = rnd() < 0.15 ? (rnd() < 0.5 ? base * int(1, 2) : int(1000, 90000)) : 0
      return { id: `t${i}`, base, rise, start, end: endRaw !== null && endRaw < start ? null : endRaw, unknown: rnd() < 0.08, deposit, depositStatus, settlement, arrears }
    })
    const byId = new Map(ts.map((t) => [t.id, t]))
    const full = (t: (typeof ts)[number], m: string): number => (t.rise && m >= t.rise.from ? t.rise.cents : t.base)
    const soll = (id: string, m: string): number | null => {
      const t = byId.get(id)
      if (t === undefined || t.unknown) return null
      const first = `${m}-01`
      const last = `${m}-${String(daysIn(m)).padStart(2, '0')}`
      if (t.start > last || (t.end !== null && t.end < first)) return null
      const from = t.start > first ? Number(t.start.slice(8)) : 1
      const to = t.end !== null && t.end < last ? Number(t.end.slice(8)) : daysIn(m)
      const days = to - from + 1
      return days === daysIn(m) ? full(t, m) : Math.round((full(t, m) * days) / daysIn(m))
    }
    const bm = pick(['2025-03', '2025-04'])
    const bookingDate = `${bm}-${String(int(1, daysIn(bm))).padStart(2, '0')}`
    const x = pick(ts)
    const origin = pick(ORIGINS)
    let amount: number | null = null
    if (origin === 'rent-cur') amount = soll(x.id, bm)
    if (origin === 'rent-prev') amount = soll(x.id, addMonth(bm, -1))
    if (origin === 'rent-next') amount = soll(x.id, addMonth(bm, 1))
    if (origin === 'two-months') {
      const a = soll(x.id, bm)
      const b = soll(x.id, addMonth(bm, -1))
      amount = a !== null && b !== null ? a + b : null
    }
    if (origin === 'deposit-third') amount = x.deposit !== undefined && x.depositStatus === undefined ? x.deposit / 3 : null
    if (origin === 'deposit-full') amount = x.deposit !== undefined && x.depositStatus === undefined ? x.deposit : null
    if (origin === 'settlement') amount = x.settlement
    if (origin === 'arrears') amount = x.arrears > 0 ? x.arrears : null
    if (amount === null || amount <= 0) continue
    cases++
    const settlementsOf = (id: string): OpenSettlement[] => {
      const t = byId.get(id)
      return t?.settlement == null ? [] : [{ key: `k${id}`, tenancyId: id, label: 'Abrechnung 2024', periodTo: '2024-12-31', sentAt: '2025-02-01', closedOn: '2025-02-01', dueCents: t.settlement, openCents: t.settlement }]
    }
    const account = (id: string): RentAccount => ({ arrearsCents: byId.get(id)?.arrears ?? 0, uncertain: false, month: null })
    const tenancies: MatchTenancy[] = ts.map((t) => ({ id: t.id, iban: IBAN, start: t.start, end: t.end, ...(t.deposit !== undefined ? { depositCents: t.deposit } : {}), ...(t.depositStatus ? { depositStatus: t.depositStatus } : {}) }))
    const ctx: MatchContext = {
      tenancies, payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(), monthlySollCents: soll,
      openSettlements: settlementsOf, rentAccount: account,
    }
    const tx: BankTransaction = {
      id: 'x', accountId: 'a', importId: 'i', bookingDate, valueDate: null, amountCents: amount, counterpartyName: null, counterpartyIban: IBAN,
      ultimatePartyName: null, purpose: 'Überweisung', bankReference: null, endToEndId: null, reversal: false, fingerprint: 'f',
      batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
    }
    const { suggestion } = suggestWithSettlement(tx, ctx)
    // Wie oft richtiges Grün gelb wird: Miete des Buchungsmonats eines laufenden Mietverhältnisses, die Stufe 1 eindeutig
    // diesem zuordnet (kein anderes laufendes mit gleichem Soll im Buchungsmonat), also vor der Durchsicht grün war.
    const plainRent = origin === 'rent-cur' && runsOn(x, bookingDate)
      && ts.every((t) => t.id === x.id || !runsOn(t, bookingDate) || (soll(t.id, bm) !== null && soll(t.id, bm) !== amount))
    if (plainRent) eligible++
    if (plainRent && !(suggestion?.light === 'green' && suggestion.tenancyId === x.id)) notGreen++
    if (suggestion?.light !== 'green') continue
    greens++
    const rightKind = suggestion.target.type === 'newPayment' && suggestion.target.kind === 'rent'
    if (suggestion.tenancyId === x.id && RENT.has(origin) && rightKind) continue
    // Benannte Gleichheit: Einmalbetrag gleich der eigenen Miete des Buchungsmonats, beim richtigen Mietverhältnis.
    if (suggestion.tenancyId === x.id && !RENT.has(origin) && rightKind && soll(x.id, bm) === amount) {
      sameAsOwnRent.set(origin, (sameAsOwnRent.get(origin) ?? 0) + 1)
      continue
    }
    wrong.push(`${origin} von ${x.id}${runsOn(x, bookingDate) ? '' : ' (läuft nicht)'}: grün bei ${suggestion.tenancyId}, ${JSON.stringify({ bookingDate, amount, ts })}`)
  }
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} falsche grüne Vorschläge`)
  assert.ok(cases > 30000, `zu wenig Fälle (${cases})`)
  assert.ok(greens > 3000, `zu wenig grüne Fälle (${greens})`)
  // Kosten der Vorsicht: Anteil der Monatsmieten (Buchungsmonat, laufend, Soll bekannt), die nicht grün beim richtigen
  // Mietverhältnis stehen (gleiche Solls, Kaution, Nachzahlung oder Rückstand eines anderen in derselben Höhe …). Großzügige
  // Obergrenze: Eine künftige Verschärfung, die viel richtiges Grün kostet, fällt so auf.
  const share = notGreen / eligible
  console.log(`Herkunft: ${cases} Fälle, ${greens} grün, Monatsmieten ${eligible}, davon nicht grün ${notGreen} (${(share * 100).toFixed(1)} %)`)
  assert.ok(share <= NOT_GREEN_MAX_SHARE, `${(share * 100).toFixed(1)} % der Monatsmieten nicht grün, Obergrenze ${NOT_GREEN_MAX_SHARE * 100} %`)
  // Die benannten Gleichheiten, gezählt; ändert sich eine Zahl, hat sich die Regel geändert (Startwert fest).
  assert.deepEqual(Object.fromEntries([...sameAsOwnRent].sort()), EXPECTED_SAME_AS_OWN_RENT, `Fälle ${cases}, grün ${greens}`)
})

// Je Herkunft: `deposit-third` ist eine Rate (drei Kaltmieten, also eine Kaltmiete), die zufällig genau der eigenen
// Warmmiete des Buchungsmonats gleicht, etwa bei einem anteiligen Monat (eine Rate wird nur vorgeschlagen, wenn der Betrag
// nicht dem Soll gleicht, suggestInner).
const EXPECTED_SAME_AS_OWN_RENT: Record<string, number> = { 'deposit-third': 1 }
// Gemessen am 30.11.2026: 10,8 % (1.103 von 10.254); Obergrenze großzügig darüber.
const NOT_GREEN_MAX_SHARE = 0.15
