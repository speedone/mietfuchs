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
  const ROUNDS = 40000
  let cases = 0
  let greens = 0
  const sameAsOwnRent = new Map<Origin, number>()
  const wrong: string[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const ts = Array.from({ length: int(2, 4) }, (_, i) => {
      const base = pick(POOL)
      const rise = rnd() < 0.2 ? { from: pick(['2025-03', '2025-04', '2025-05']), cents: pick(POOL) } : null
      const start = rnd() < 0.75 ? '2024-01-01' : `2025-0${int(2, 4)}-${String(int(1, 28)).padStart(2, '0')}`
      const endRaw = rnd() < 0.8 ? null : `2025-0${int(3, 4)}-${String(int(1, 28)).padStart(2, '0')}`
      return { id: `t${i}`, base, rise, start, end: endRaw !== null && endRaw < start ? null : endRaw, unknown: rnd() < 0.08, deposit: rnd() < 0.5 ? base * 3 : undefined }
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
    if (origin === 'deposit-third') amount = x.deposit !== undefined ? x.deposit / 3 : null
    if (origin === 'deposit-full') amount = x.deposit ?? null
    if (origin === 'settlement' || origin === 'arrears') amount = int(1, 300) * 500
    if (amount === null || amount <= 0) continue
    cases++
    const settlement: OpenSettlement = { key: 'k', tenancyId: x.id, label: 'Abrechnung 2024', periodTo: '2024-12-31', sentAt: '2025-02-01', closedOn: '2025-02-01', dueCents: amount, openCents: amount }
    const account = (id: string): RentAccount => ({ arrearsCents: origin === 'arrears' && id === x.id ? amount ?? 0 : 0, uncertain: false, month: null })
    const tenancies: MatchTenancy[] = ts.map((t) => ({ id: t.id, iban: IBAN, start: t.start, end: t.end, ...(t.deposit !== undefined ? { depositCents: t.deposit } : {}) }))
    const ctx: MatchContext = {
      tenancies, payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(), monthlySollCents: soll,
      openSettlements: (id) => (origin === 'settlement' && id === x.id ? [settlement] : []), rentAccount: (id) => account(id),
    }
    const tx: BankTransaction = {
      id: 'x', accountId: 'a', importId: 'i', bookingDate, valueDate: null, amountCents: amount, counterpartyName: null, counterpartyIban: IBAN,
      ultimatePartyName: null, purpose: 'Überweisung', bankReference: null, endToEndId: null, reversal: false, fingerprint: 'f',
      batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null,
    }
    const { suggestion } = suggestWithSettlement(tx, ctx)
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
  assert.ok(cases > 25000, `zu wenig Fälle (${cases})`)
  assert.ok(greens > 3000, `zu wenig grüne Fälle (${greens})`)
  // Die benannten Gleichheiten, gezählt; ändert sich eine Zahl, hat sich die Regel geändert (Startwert fest).
  assert.deepEqual(Object.fromEntries([...sameAsOwnRent].sort()), EXPECTED_SAME_AS_OWN_RENT, `Fälle ${cases}, grün ${greens}`)
})

// Je Herkunft: `deposit-third` ist im Zufallsbestand eine Kaution von genau drei Monatsmieten, deren Rate also der Miete
// gleicht (eine Rate wird nur vorgeschlagen, wenn der Betrag nicht dem Soll gleicht, suggestInner); `settlement` eine
// Nachzahlung, die zufällig genau der Monatsmiete gleicht (matchSettlement nimmt sie dann nicht).
const EXPECTED_SAME_AS_OWN_RENT: Record<string, number> = { 'deposit-third': 767, settlement: 2 }
