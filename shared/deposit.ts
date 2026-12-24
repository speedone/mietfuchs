// Die Kaution eines Mietverhältnisses (#228): der Stand aus den Kautionsbuchungen und die Höchstgrenze nach
// § 551 Abs. 1 BGB. Rein und für beide Seiten: Der Server prüft damit jede Buchung, die Oberfläche zeigt denselben
// Stand. Die Kaution ist keine Einnahme; nichts hier berührt das Mietkonto oder die Steuer.
import { bgbDepositMaxMonths } from './law/bgb-betrkv.ts'
import { valueAt } from './law/register.ts'
import type { DepositEntry, DepositStatus, Tenancy } from './types.ts'

export type DepositState = {
  // false: keine Buchung, es gilt der am Mietverhältnis gespeicherte Stand.
  derived: boolean
  status: DepositStatus
  receivedCents: number
  interestCents: number
  appliedCents: number
  refundedCents: number
  // #1169: dem Erwerber des Objekts übergeben, nie als Rückzahlung gezählt
  handedOverCents: number
  // received + interest − applied − refunded − handedOver: was beim Vermieter liegt.
  balanceCents: number
}

// Die Wirkung einer Buchung auf den Stand: Eingang und Ertrag erhöhen, Verrechnung, Rückzahlung und
// Übergabe an den Erwerber mindern.
export const depositDelta = (entry: Pick<DepositEntry, 'kind' | 'amountCents'>): number =>
  entry.kind === 'received' || entry.kind === 'interest' ? entry.amountCents : -entry.amountCents

// Der Stand. Die Regeln gelten in dieser Reihenfolge (Entwurf 2026-11-12, „Der Stand“):
// 1. ohne Buchung der gespeicherte Stand, sonst `offen`;
// 2. nichts eingegangen: `offen` (ein Ertrag allein ist kein Eingang);
// 3. verrechnet, ausgezahlt oder dem Erwerber übergeben und nichts mehr da: `zurückgezahlt` (der gespeicherte Name für
//    „nichts mehr beim Vermieter“; die Oberfläche nennt die Übergabe, depositForm.ts);
// 4. vereinbarte Kaution bekannt und weniger eingegangen: `teilweise`;
// 5. sonst `erhalten`.
// Der gespeicherte Stand wird nie überschrieben: Löscht jemand alle Buchungen, gilt er wieder.
export function depositState(tenancy: Pick<Tenancy, 'depositCents' | 'depositStatus'>, entries: readonly DepositEntry[]): DepositState {
  const sum = (kind: DepositEntry['kind']): number => entries.reduce((a, e) => (e.kind === kind ? a + e.amountCents : a), 0)
  const receivedCents = sum('received')
  const interestCents = sum('interest')
  const appliedCents = sum('applied')
  const refundedCents = sum('refunded')
  const handedOverCents = sum('handedOver')
  const outCents = appliedCents + refundedCents + handedOverCents
  const balanceCents = receivedCents + interestCents - outCents
  const amounts = { receivedCents, interestCents, appliedCents, refundedCents, handedOverCents, balanceCents }
  if (entries.length === 0) return { derived: false, status: tenancy.depositStatus ?? 'offen', ...amounts }
  const status: DepositStatus =
    receivedCents === 0 ? 'offen'
    : outCents > 0 && balanceCents <= 0 ? 'zurückgezahlt'
    : tenancy.depositCents !== undefined && receivedCents < tenancy.depositCents ? 'teilweise'
    : 'erhalten'
  return { derived: true, status, ...amounts }
}

// Bei verpfändetem Sparbuch und Bürgschaft fließt kein Geld an den Vermieter.
export const formWithoutMoney = (tenancy: Pick<Tenancy, 'depositForm'>): boolean => tenancy.depositForm === 'pledged' || tenancy.depositForm === 'guarantee'

// Was von der vereinbarten Kaution noch fehlt; `null`, wenn nichts, ohne Buchung, oder wenn sie zurückgezahlt oder dem Erwerber
// übergeben ist
export const depositMissing = (t: Pick<Tenancy, 'depositCents' | 'depositForm'>, state: DepositState): number | null => {
  const agreed = t.depositCents ?? null
  return state.derived && agreed !== null && !formWithoutMoney(t) && state.status !== 'zurückgezahlt' && state.receivedCents < agreed ? agreed - state.receivedCents : null
}

// Der erste Tag, an dem der Stand unter 0 fiele: Es kann nicht mehr verrechnet oder ausgezahlt werden, als bis dahin
// eingegangen ist. Geordnet nach dem Datum, am selben Tag in der Reihenfolge der Liste (die Sortierung ist stabil).
// ISO-Daten vergleichen sich Zeichen für Zeichen richtig, unabhängig von der Locale.
export function depositProblem(entries: readonly DepositEntry[]): { date: string; balanceCents: number } | null {
  const ordered = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  let balanceCents = 0
  for (const e of ordered) {
    balanceCents += depositDelta(e)
    if (balanceCents < 0) return { date: e.date, balanceCents }
  }
  return null
}

// Die Höchstgrenze nach § 551 Abs. 1 BGB in Cent: das Dreifache der Monatsmiete ohne die als Pauschale oder als
// Vorauszahlung ausgewiesenen Betriebskosten. Maßgeblich ist die Kaltmiete, mit der das Mietverhältnis beginnt; eine
// spätere Staffel ändert die Grenze nicht. Bei einer Inklusivmiete sind keine Betriebskosten ausgewiesen, also zählt
// die ganze Miete (sie steht in der Staffel der Kaltmiete). `null` heißt kein Wert und damit kein Hinweis: ohne
// Kaltmiete am Beginn, und bei teilweise inklusiver Miete, weil dort nicht feststeht, welcher Teil der Staffel Miete
// ist. `at` ist der Tag, dessen Fassung des Gesetzes gilt; ohne Angabe der Mietbeginn.
// Ein Stellplatz als eigener Posten (#829) zählt zur Monatsmiete: Wohnung und Stellplatz in einem Vertrag sind ein
// Mietverhältnis (BGH VIII ZR 249/23, Rn. 24 bis 26), und § 551 Abs. 1 BGB spricht von der Miete für einen Monat.
// Das ist eine Ableitung von Mietfuchs, wie `possibleDeposits` der Steuer.
type DepositLimitTenancy = Pick<Tenancy, 'start' | 'baseRents' | 'costModel' | 'heatingModel'> & Partial<Pick<Tenancy, 'parking' | 'parkingRents'>>
const atStart = (schedule: readonly { from: string; monthlyCents: number }[], startMonth: string): number | null => {
  let cents: number | null = null
  let from = ''
  for (const r of schedule) {
    if (r.from <= startMonth && r.from >= from) {
      cents = r.monthlyCents
      from = r.from
    }
  }
  return cents
}
// Diese Monatsmiete, `null` wie oben; auch das Maß für § 569 Abs. 2a BGB (depositRates.ts, dieselbe Bemessung nach Satz 2).
export function depositMonthlyRent(tenancy: DepositLimitTenancy): number | null {
  if ((tenancy.costModel === 'inclusive') !== (tenancy.heatingModel === 'inclusive')) return null
  const startMonth = tenancy.start.slice(0, 7)
  const rent = atStart(tenancy.baseRents, startMonth)
  if (rent === null || rent <= 0) return null
  const parking = tenancy.parking === 'separate' ? atStart(tenancy.parkingRents ?? [], startMonth) ?? 0 : 0
  return rent + parking
}
export function depositLimit(tenancy: DepositLimitTenancy, at?: string): number | null {
  const rent = depositMonthlyRent(tenancy)
  return rent === null ? null : valueAt(bgbDepositMaxMonths, at ?? tenancy.start) * rent
}

// Die Kautionen nach Auszug (#228, seit #190 in „Demnächst fällig“ im Cockpit, server/src/upcomingDeadlines.ts): Mietverhältnisse, deren Ende erreicht ist und bei denen laut den
// Buchungen noch Geld liegt. Ohne Buchungen keine Zeile: Dann weiß Mietfuchs nicht, was wo liegt. Keine Frist, denn eine
// gesetzliche gibt es nicht (§ 551 BGB); der Bundesgerichtshof gesteht eine angemessene Frist zu, deren Länge vom Einzelfall
// abhängt.
export function depositsAfterMoveOut(
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName' | 'end' | 'depositCents' | 'depositStatus'>[],
  entries: readonly DepositEntry[],
  today: string,
): { tenancyId: string; tenantName: string; end: string; balanceCents: number }[] {
  return tenancies.flatMap((t) => {
    if (t.end === null || t.end > today) return []
    const own = entries.filter((e) => e.tenancyId === t.id)
    if (own.length === 0) return []
    const balanceCents = depositState(t, own).balanceCents
    return balanceCents > 0 ? [{ tenancyId: t.id, tenantName: t.tenantName, end: t.end, balanceCents }] : []
  })
}

// Schreiben zur Freigabe nach dem Auszug (#899): Bei verpfändetem Sparbuch und Bürgschaft fließt kein Geld an den
// Vermieter, eine Aufstellung mit Auszahlung gibt es dort nicht. Freigegeben wird stattdessen die Sicherheit: das
// Pfandrecht durch Erklärung gegenüber dem Verpfänder (§ 1255 Abs. 1 BGB über § 1273 Abs. 2 Satz 1), die
// Bürgschaftsurkunde durch Rückgabe an den Bürgen (BGH, Urteil vom 04.07.2002, VII ZR 502/99, Rn. 16 und 22). Erst ab dem
// Mietende; eine Barkaution (`account`, `other`, keine Angabe) bekommt dieses Schreiben nie.
export type DepositReleaseForm = 'pledged' | 'guarantee'
export const depositReleaseForm = (tenancy: Pick<Tenancy, 'depositForm' | 'end'>, today: string): DepositReleaseForm | null =>
  (tenancy.depositForm === 'pledged' || tenancy.depositForm === 'guarantee') && tenancy.end !== null && tenancy.end <= today ? tenancy.depositForm : null

// Der Titel des Schreibens: Betreff des Briefs und Titel des Dokuments. Mit Einbehalt gibt das Schreiben nur frei, was
// über den Einbehalt hinausgeht (Sparbuch), bzw. begrenzt die Bürgschaft auf ihn und behält die Urkunde bis dahin.
export function depositReleaseTitle(form: DepositReleaseForm, hold: Pick<Tenancy, 'depositHoldCents'>): string {
  const partial = (hold.depositHoldCents ?? 0) > 0
  if (form === 'pledged') return partial ? 'Teilfreigabe des verpfändeten Sparbuchs' : 'Freigabe des verpfändeten Sparbuchs'
  return partial ? 'Bürgschaft: Begrenzung und spätere Rückgabe' : 'Rückgabe der Bürgschaft'
}
