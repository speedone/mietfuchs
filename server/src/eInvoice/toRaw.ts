// Eine geprüfte E-Rechnung als `RawExtraction` (#189), damit sie denselben Weg geht wie eine
// KI-Antwort: normalizeAmounts → toExtraction → Belegbuchung.
//
// **Brutto je Position.** Die Positionen einer E-Rechnung sind netto (BT-131), die Belegbuchung
// rechnet brutto. Je Steuergruppe (BG-23) wird deren Brutto (BT-116 + BT-117) im Verhältnis
// Netto × (1 + Satz) auf ihre Positionen verteilt; Zu- und Abschläge auf Dokumentebene gehen so
// anteilig ein. Rest-Cents bekommen nur Positionen mit dem Vorzeichen der Gruppe, damit keine
// das Vorzeichen wechselt. Eine Gruppe ohne Position (nur ein Zuschlag) wird eine eigene Position.
// Zusammen ergeben die Positionen genau BT-112; kein Hochrechnen mit einem angenommenen Satz.
// Mietfuchs setzt deshalb weder `positionsAreNet` noch `labor35aTotalEur`, und normalizeAmounts
// ändert nichts.
//
// **§35a nie geschätzt** (§ 35a Abs. 5 EStG, BMF 09.11.2016, geändert 01.09.2021, Rn. 39 f.): Vorgeschlagen wird nur
// der Betrag einer Position, die erkennbar Arbeit ist, brutto, abzüglich ihres Anteils an
// Abschlägen auf Dokumentebene, ohne Zuschläge (eine Entsorgungspauschale ist keine
// ausgewiesene Arbeit). Jeder Vorschlag ist in `laborGuessed` vermerkt und will bestätigt sein.

import { largestRemainder } from '../apportion.ts'
import { clip } from '../bank/statement.ts'
import type { RawExtraction } from '../invoiceAmounts.ts'
import type { EInvoice, EInvoiceLine, VatKey } from './model.ts'
import type { VatByRate } from '../../../shared/types.ts'

const DESCRIPTION_MAX = 200
// Zeiteinheiten nach UN/ECE Rec. 20. Nicht DAY: Versorger rechnen den Grundpreis in Tagen ab.
const TIME_UNITS = new Set(['HUR', 'MIN'])
const WORK = /arbeitszeit|arbeitslohn|\blohn|monteur|gesellen|meisterstunde|maschinenstunde|anfahrt|fahrtkosten|fahrtzeit/i
// `miete\b`: Gerätemiete ja, „Mieter“ nicht (eine Zeile nennt oft die Wohnung des Mieters).
const NOT_WORK = /material|gutachten|planung|miete\b/i

const keyOf = (v: VatKey) => `${v.category}|${v.rateBasisPoints}`
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const toEur = (cents: number) => cents / 100
// Je Schlüssel, in der Reihenfolge der Rechnung. Einmal gruppiert statt je Steuergruppe gefiltert: Die Datei kommt von außen,
// und Positionen mal Gruppen hielten den Server Minuten an (#1247).
function byVat<T>(items: readonly T[], vatOf: (item: T) => VatKey): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const k = keyOf(vatOf(item))
    const known = out.get(k)
    if (known) known.push(item)
    else out.set(k, [item])
  }
  return out
}
const indexKey = (i: number) => String(i).padStart(6, '0')

function isWork(l: EInvoiceLine): boolean {
  const words = `${l.name} ${l.description ?? ''}`
  if (NOT_WORK.test(words)) return false
  return (l.unitCode !== null && TIME_UNITS.has(l.unitCode.toUpperCase())) || WORK.test(words)
}

function descriptionOf(l: EInvoiceLine): string {
  const text = l.description && l.description !== l.name ? `${l.name} - ${l.description}` : l.name
  return clip(text, DESCRIPTION_MAX)
}

// Das Brutto einer Gruppe auf ihre Positionen, Index → Cent.
function spread(gross: number, members: { index: number, line: EInvoiceLine }[], rate: number): Map<number, number> {
  const weights = members.map((m) => m.line.netCents * (10000 + rate) / 10000)
  const weightSum = sum(weights)
  const raw = weights.map((w) => (gross * w) / weightSum)
  const sign = Math.sign(gross)
  const same = members.map((m, i) => i).filter((i) => Math.sign(members[i].line.netCents) === sign)
  const pool = same.length > 0 ? same : members.map((_, i) => i)
  const inPool = new Set(pool)
  const out = new Map<number, number>()
  members.forEach((m, i) => { if (!inPool.has(i)) out.set(m.index, Math.round(raw[i])) })
  const rest = gross - sum([...out.values()])
  const shares = largestRemainder(rest, pool.map((i) => raw[i]), pool.map((i) => indexKey(members[i].index)))
  pool.forEach((i, k) => out.set(members[i].index, shares[k]))
  return out
}

// Der eigene Leistungszeitraum einer Position (#1033), oder null: dann gilt der der Rechnung. Nennt sie nur Beginn oder nur
// Ende, begrenzt der Zeitraum der Rechnung die andere Seite, wenn der genannte Tag darin liegt; sonst fehlt sie, und die
// Ampel sagt es (`unclearService` in shared/assessment.ts), ebenso bei einem Ende vor dem Beginn.
// Derselbe Zeitraum wie der der Rechnung ist keine eigene Angabe.
export type PositionService = { from: string | null, to: string | null } | null
function serviceOfLine(l: EInvoiceLine, docFrom: string | null, docTo: string | null): PositionService {
  const named = l.periodStart ?? l.periodEnd
  if (named === undefined) return null
  const inside = docFrom !== null && docTo !== null && docFrom <= named && named <= docTo
  const from = l.periodStart ?? (inside ? docFrom : null)
  const to = l.periodEnd ?? (inside ? docTo : null)
  return from === docFrom && to === docTo ? null : { from, to }
}

export function toRawExtraction(inv: EInvoice): { raw: RawExtraction, laborGuessed: boolean[], inputVat: PositionInputVat[], service: PositionService[] } {
  const credit = inv.syntax === 'ubl-credit-note' || inv.typeCode === '381'
  const sign = credit ? -1 : 1
  const total = inv.totals.taxInclusive ?? 0

  // Gruppen aus der Aufschlüsselung; eine Position, deren Satz dort fehlt, bildet eine eigene
  // Gruppe mit gerundetem Brutto (dann stimmen die Summenregeln ohnehin nicht, check.ts sagt es).
  const groups = new Map<string, { vat: VatKey, gross: number | null }>()
  for (const g of inv.vatGroups) {
    const k = keyOf(g.vat)
    const prev = groups.get(k)
    groups.set(k, { vat: g.vat, gross: (prev?.gross ?? 0) + g.basisCents + g.taxCents })
  }
  for (const l of inv.lines) if (!groups.has(keyOf(l.vat))) groups.set(keyOf(l.vat), { vat: l.vat, gross: null })

  const amounts: number[] = inv.lines.map(() => 0)
  const extra: { description: string, cents: number }[] = []
  const membersOf = byVat(inv.lines.map((line, index) => ({ index, line })), (m) => m.line.vat)
  const chargesOf = byVat(inv.charges, (c) => c.vat)
  for (const [k, g] of groups) {
    const members = membersOf.get(k) ?? []
    const gross = g.gross ?? Math.round(sum(members.map((m) => m.line.netCents)) * (10000 + g.vat.rateBasisPoints) / 10000)
    const chargeOnly = (cents: number) => {
      if (cents === 0) return
      const reasons = (chargesOf.get(k) ?? []).map((c) => c.reason).filter((r) => r !== null)
      extra.push({ description: reasons.length > 0 ? reasons.join(', ') : cents > 0 ? 'Zuschlag' : 'Nachlass', cents })
    }
    if (members.length === 0) {
      chargeOnly(gross)
      continue
    }
    // Heben sich die Positionen einer Gruppe auf (Arbeit und Abzug einer Abschlagsrechnung) oder
    // ist ihr Brutto 0, gibt es nichts anteilig zu verteilen: Jede Position bekommt ihr eigenes
    // Brutto, und was die Gruppe darüber hinaus trägt, ist ein Zu- oder Abschlag für sich.
    if (sum(members.map((m) => m.line.netCents)) === 0 || gross === 0) {
      for (const m of members) amounts[m.index] = Math.round(m.line.netCents * (10000 + g.vat.rateBasisPoints) / 10000)
      chargeOnly(gross - sum(members.map((m) => amounts[m.index])))
      continue
    }
    for (const [index, cents] of spread(gross, members, g.vat.rateBasisPoints)) amounts[index] = cents
  }

  // Weicht die Summe der Gruppen von BT-112 ab (die Rechnung verletzt dann eine Summenregel, und
  // check.ts hat das als Notiz), trägt die betragsgrößte Position den Unterschied: Die Positionen
  // sollen genau den Rechnungsbetrag ergeben, den die Auswertung zeigt.
  const all = [...amounts, ...extra.map((e) => e.cents)]
  const gap = total - sum(all)
  if (gap !== 0 && all.length > 0) {
    const biggest = all.reduce((best, c, i) => (Math.abs(c) > Math.abs(all[best]) ? i : best), 0)
    if (biggest < amounts.length) amounts[biggest] += gap
    else extra[biggest - amounts.length].cents += gap
  }

  // Abschläge je Gruppe, netto, für den Lohnanteil.
  const allowanceByGroup = new Map<string, number>()
  for (const c of inv.charges) if (!c.charge) allowanceByGroup.set(keyOf(c.vat), (allowanceByGroup.get(keyOf(c.vat)) ?? 0) + c.cents)
  const positiveNetByGroup = new Map<string, number>()
  for (const l of inv.lines) if (l.netCents > 0) positiveNetByGroup.set(keyOf(l.vat), (positiveNetByGroup.get(keyOf(l.vat)) ?? 0) + l.netCents)

  const laborGuessed: boolean[] = []
  const positions = inv.lines.map((l, i) => {
    let labor: number | null = null
    if (!credit && l.netCents > 0 && isWork(l)) {
      const rate = l.vat.rateBasisPoints
      const own = l.netCents + Math.round(l.netCents * rate / 10000)
      const groupNet = positiveNetByGroup.get(keyOf(l.vat)) ?? 0
      const allowance = allowanceByGroup.get(keyOf(l.vat)) ?? 0
      const share = groupNet > 0 ? Math.round(allowance * (10000 + rate) / 10000 * l.netCents / groupNet) : 0
      labor = Math.min(Math.max(own - share, 0), Math.max(amounts[i], 0))
    }
    laborGuessed.push(labor !== null)
    return { description: descriptionOf(l), amountEur: toEur(sign * amounts[i]), labor35aEur: labor === null ? null : toEur(labor) }
  })
  for (const e of extra) {
    laborGuessed.push(false)
    positions.push({ description: clip(e.description, DESCRIPTION_MAX), amountEur: toEur(sign * e.cents), labor35aEur: null })
  }

  const positionCents = positions.map((p) => Math.round(p.amountEur * 100))
  // Das Lieferdatum gilt nur, wenn kein Ende des Rechnungszeitraums dasteht; gemischt ergäbe
  // es einen Zeitraum, den die Rechnung nicht nennt.
  const undated = inv.periodStart === null && inv.periodEnd === null
  const periodStart = undated ? inv.deliveryDate : inv.periodStart
  const periodEnd = undated ? inv.deliveryDate : inv.periodEnd
  return {
    // Ein Zu- oder Abschlag, der eine eigene Position wurde, gehört zur ganzen Rechnung.
    service: positions.map((_, i) => { const l = inv.lines[i]; return l === undefined ? null : serviceOfLine(l, periodStart, periodEnd) }),
    inputVat: inputVatOfPositions(inv, positionCents),
    raw: {
      vendor: inv.seller,
      invoiceDate: inv.issueDate,
      periodStart,
      periodEnd,
      totalGrossEur: toEur(sign * total),
      positions,
    },
    laborGuessed,
  }
}

// Die enthaltene Umsatzsteuer für die Kostenposition (#316, Plan S1-4.3), aus der Aufschlüsselung (BG-23: BT-116 Basis,
// BT-117 Steuer) ohne Hochrechnen mit einem angenommenen Satz. Gruppen ohne Steuersatz (steuerfrei, Kategorie E, AE …)
// tragen nichts bei. `lineIds`: nur diese Positionen (eine Rechnung, die auf mehrere Kostenpositionen geht); je Gruppe
// geht deren Steuer und Basis nach dem Netto der Positionen (BT-131) auf die Positionen der Gruppe, den Rest-Cent
// verteilt `largestRemainder`, sodass alle Positionen zusammen wieder die ganze Steuer ergeben. Eine Gutschrift trägt
// das Vorzeichen.
export function inputVatFromEInvoice(inv: EInvoice, lineIds?: readonly string[]): { inputVatCents: number; inputVatByRate: VatByRate[] } {
  const chosen = lineIds === undefined ? null : new Set(lineIds)
  const pick = chosen === null ? null : (l: EInvoiceLine) => chosen.has(l.id)
  const sign = inv.syntax === 'ubl-credit-note' || inv.typeCode === '381' ? -1 : 1
  const byRate = new Map<number, VatByRate>()
  for (const g of inv.vatGroups) {
    if (g.vat.rateBasisPoints <= 0) continue
    let basis = g.basisCents
    let tax = g.taxCents
    if (pick !== null) {
      const members = inv.lines.map((line, index) => ({ line, index })).filter((m) => keyOf(m.line.vat) === keyOf(g.vat))
      const weights = members.map((m) => Math.abs(m.line.netCents))
      const total = sum(weights)
      const share = (cents: number): number => {
        if (members.length === 0 || total === 0) return 0
        const parts = largestRemainder(Math.abs(cents), weights.map((w) => (Math.abs(cents) * w) / total), members.map((m) => indexKey(m.index)))
        return Math.sign(cents) * sum(members.map((m, i) => (pick(m.line) ? parts[i] ?? 0 : 0)))
      }
      basis = share(basis)
      tax = share(tax)
    }
    const rate = g.vat.rateBasisPoints / 100
    const was = byRate.get(rate)
    byRate.set(rate, { rate, included: false, netCents: (was?.netCents ?? 0) + sign * basis, vatCents: (was?.vatCents ?? 0) + sign * tax })
  }
  const rows = [...byRate.values()].filter((r) => r.vatCents !== 0 || r.netCents !== 0).sort((a, b) => a.rate - b.rate)
  return { inputVatCents: sum(rows.map((r) => r.vatCents)), inputVatByRate: rows }
}

// Die enthaltene Umsatzsteuer je Position der Auswertung (#316, Plan S1-4.3), in der Reihenfolge von `positions` aus
// `toRawExtraction`: je Position ihr Teil der Steuer ihrer Gruppe wie `inputVatFromEInvoice` mit ihr allein, sodass alle
// Positionen zusammen die Steuer der Rechnung ergeben. `null` heißt „nicht bekannt“: ein Zu- oder Abschlag auf
// Dokumentebene als eigene Position, ein Satz ohne Gruppe in der Aufschlüsselung, oder eine Steuer, die nicht zwischen 0 und
// dem Betrag der Position liegt (Vorzeichen gemischt, Rundung bei Kleinstbeträgen). Steuerfrei (Satz 0) ist eine Angabe:
// 0 ohne Sätze.
export type PositionInputVat = { inputVatCents: number; inputVatByRate: VatByRate[] | null } | null
export function inputVatOfPositions(inv: EInvoice, positionCents: readonly number[]): PositionInputVat[] {
  const sign = inv.syntax === 'ubl-credit-note' || inv.typeCode === '381' ? -1 : 1
  const membersOf = byVat(inv.lines.map((line, index) => ({ index, line })), (m) => m.line.vat)
  const grouped = byVat(inv.vatGroups, (g) => g.vat)
  const shares = new Map<number, { basis: number, tax: number }>()
  for (const [k, groups] of grouped) {
    const members = membersOf.get(k) ?? []
    const weights = members.map((m) => Math.abs(m.line.netCents))
    const total = sum(weights)
    if (total === 0) continue
    const split = (cents: number): number[] =>
      largestRemainder(Math.abs(cents), weights.map((w) => (Math.abs(cents) * w) / total), members.map((m) => indexKey(m.index))).map((part) => Math.sign(cents) * part)
    const basis = split(sum(groups.map((g) => g.basisCents)))
    const tax = split(sum(groups.map((g) => g.taxCents)))
    members.forEach((m, i) => shares.set(m.index, { basis: basis[i] ?? 0, tax: tax[i] ?? 0 }))
  }
  return positionCents.map((cents, i) => {
    const l = inv.lines[i]
    if (l === undefined) return null
    if (l.vat.rateBasisPoints > 0 && !grouped.has(keyOf(l.vat))) return null
    const share = l.vat.rateBasisPoints > 0 ? shares.get(i) : undefined
    const vatCents = 0 + sign * (share?.tax ?? 0)
    const netCents = 0 + sign * (share?.basis ?? 0)
    const inRange = cents >= 0 ? vatCents >= 0 && vatCents <= cents : vatCents <= 0 && vatCents >= cents
    if (!inRange) return null
    return { inputVatCents: vatCents, inputVatByRate: vatCents !== 0 || netCents !== 0 ? [{ rate: l.vat.rateBasisPoints / 100, included: false, netCents, vatCents }] : null }
  })
}
