// Die Kaution in drei Raten (#1036, § 551 Abs. 2 BGB): wann welche Rate fällig ist und was laut den Kautionsbuchungen davon
// eingegangen ist. Rein, für Fenster „Kaution führen“ und „Demnächst fällig“. Nichts davon wird gespeichert: Raten und Stand
// folgen aus dem Mietverhältnis und `deposit_entries`.
//
// - **Immer die drei gesetzlichen Raten**, auch wenn der Vertrag eine Summe nennt: Der Mieter darf eine Geldsumme so zahlen,
//   und eine Abweichung zu seinem Nachteil ist unwirksam (§ 551 Abs. 2 Satz 1, Abs. 4 BGB). Früher zahlen darf er.
// - **Fällig**: die erste zu Beginn des Mietverhältnisses (nach § 193 BGB verschoben), die weiteren „zusammen mit den
//   unmittelbar folgenden Mietzahlungen“. Auslegung von Mietfuchs, weil es monatliche Teilzahlungen sind: bei Miete zu Beginn
//   des Monats die Mieten der beiden Folgemonate, bei Miete nach Ablauf die des ersten und zweiten Monats.
// - **Überfällig** erst nach dem erwarteten Eingang einer am Fälligkeitstag beauftragten Überweisung (`creditExpectedBy`),
//   wie bei der Miete, mit der die Raten zusammen kommen.
// - Gezahltes geht der Reihe nach auf die Raten; eine Verrechnung oder Rückzahlung öffnet keine bezahlte Rate wieder.
import { depositMonthlyRent, depositState } from './deposit.ts'
import { FIRST_YEAR } from './holidays.ts'
import { equalRates } from './installments.ts'
import { bgbDepositRates, bgbDepositTerminationMonths } from './law/bgb-betrkv.ts'
import { coversDate, valueAt } from './law/register.ts'
import { shiftMonths } from './time/month.ts'
import { creditExpectedBy, effectiveRentDue, rentDueOn } from './rentDue.ts'
import type { DepositEntry, FederalState, InstallmentRateView, Tenancy, UnitKind } from './types.ts'
import { isNonResidential } from './unitKind.ts'

export type DepositRateView = InstallmentRateView & { expectedBy: string }
export type DepositRates = {
  rates: DepositRateView[]
  openCents: number
  overdueCents: number
  // § 569 Abs. 2a BGB: Der überfällige Betrag erreicht zwei Monatsmieten ohne Betriebskosten.
  termination: boolean
}

// So lange nach dem Mietbeginn stehen Raten auch ohne einen einzigen gebuchten Eingang da. Danach führt der Vermieter die
// Kaution offenbar nicht in Mietfuchs, und drei „überfällige“ Raten eines alten Mietverhältnisses wären falscher Alarm.
export const DEPOSIT_RATES_WITHOUT_ENTRIES_MONTHS = 6

export type DepositRatesTenancy = Pick<Tenancy, 'start' | 'end' | 'depositCents' | 'depositStatus' | 'depositForm' | 'contractDate' | 'rentDue' | 'rentDueDay' | 'firstRentAtStart' | 'baseRents' | 'costModel' | 'heatingModel' | 'parking' | 'parkingRents'>

// `null`: keine Raten zu zeigen (keine Geldkaution vereinbart, kein Wohnraum, alles eingegangen, ausgezogen, das Objekt
// übergegangen (`archivedOn`), oder ohne Eingang und nicht als offen erkennbar). `entries` sind die Buchungen dieses Mietverhältnisses, `kind` die Art der Einheit
// zum Mietbeginn.
export function depositRates(t: DepositRatesTenancy, entries: readonly DepositEntry[], kind: UnitKind | null, state: FederalState | null, today: string, archivedOn?: string | null): DepositRates | null {
  const agreed = t.depositCents ?? 0
  if (agreed <= 0 || t.depositForm === 'pledged' || t.depositForm === 'guarantee' || isNonResidential(kind)) return null
  if (Number(t.start.slice(0, 4)) < FIRST_YEAR || (t.end !== null && t.end <= today)) return null
  if (archivedOn && archivedOn < today) return null
  const stand = depositState(t, entries)
  if (stand.receivedCents >= agreed || stand.status === 'zurückgezahlt') return null
  // Ein Ertrag allein (Zinsen) ist kein Eingang: Der Stand aus den Stammdaten bleibt dann der einzige Hinweis.
  if (stand.receivedCents === 0 && ((t.depositStatus ?? 'offen') !== 'offen' || shiftMonths(t.start, DEPOSIT_RATES_WITHOUT_ENTRIES_MONTHS) < today)) return null
  const count = valueAt(bgbDepositRates, t.start)
  if (agreed < count) return null
  // Das Mietende ändert keine Fälligkeit: Ein kürzeres Mietverhältnis hätte sonst im Folgemonat keinen Tag.
  const terms = { start: t.start, end: null, contractDate: t.contractDate, rentDue: t.rentDue, rentDueDay: t.rentDueDay, firstRentAtStart: t.firstRentAtStart }
  const startMonth = `${t.start.slice(0, 7)}-01`
  const later = effectiveRentDue(terms) === 'inArrears' ? 1 : 0
  const first = rentDueOn({ ...terms, firstRentAtStart: true }, startMonth.slice(0, 7), state)
  const withRent = (months: number): string => rentDueOn({ ...terms, firstRentAtStart: false }, shiftMonths(startMonth, months).slice(0, 7), state)
  // Einzug am Monatsende: § 193 BGB kann die erste Rate auf den Tag der nächsten Miete schieben. Zwei Raten an einem Tag
  // wären keine monatlichen mehr, die übrigen folgen dann einen Monat später.
  const skip = withRent(1 - later) <= first ? 1 : 0
  let left = stand.receivedCents
  const rates = equalRates(agreed, count, t.start).map(({ cents }, k): DepositRateView => {
    const dueOn = k === 0 ? first : withRent(k - later + skip)
    const expectedBy = creditExpectedBy(dueOn)
    const paidCents = Math.min(cents, left)
    left -= paidCents
    return { dueOn, cents, paidCents, expectedBy, state: paidCents >= cents ? 'paid' : today > expectedBy ? 'overdue' : paidCents > 0 ? 'partial' : 'open' }
  })
  const overdueCents = rates.filter((r) => r.state === 'overdue').reduce((a, r) => a + r.cents - r.paidCents, 0)
  return { rates, openCents: agreed - stand.receivedCents, overdueCents, termination: terminationReached(t, overdueCents) }
}

// § 569 Abs. 2a Satz 1 und 2 BGB, nicht für ein vor dem 01.05.2013 entstandenes Mietverhältnis (Art. 229 § 29 Abs. 2 EGBGB);
// entstanden ist es mit dem Vertrag, ohne Vertragsdatum zählt der Mietbeginn. Ohne bekannte Monatsmiete kein Hinweis.
function terminationReached(t: DepositRatesTenancy, overdueCents: number): boolean {
  const since = t.contractDate && t.contractDate < t.start ? t.contractDate : t.start
  const rent = depositMonthlyRent(t)
  if (rent === null || !coversDate(bgbDepositTerminationMonths, since)) return false
  return overdueCents >= valueAt(bgbDepositTerminationMonths, since) * rent
}
