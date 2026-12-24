// Vorauszahlungen, die eine abgeschlossene Abrechnung nicht anrechnet, obwohl sie gezahlt sind (#790, zweite Durchsicht
// M1). Rein.
//
// Rechnet eine Abrechnung nur das damals Gezahlte an („Gezahlte ansetzen“ oder eine Jahreskorrektur von Hand), steckt die
// offene Vorauszahlung schon in ihrem Saldo: Das Guthaben ist kleiner bzw. die Nachzahlung größer. Zahlt der Mieter sie
// danach (oder wurde eine frühere Zahlung erst nach dem Abschluss erfasst), tilgt die Zahlung im Mietkonto zwar den Monat
// (§ 366 BGB, die eine Tilgung in rentAllocation.ts, samt Monat laut Verwendungszweck), die Forderung ist aber über die
// Abrechnung schon eingezogen. Der Betrag steht deshalb dem Mieter zu und mindert den offenen Posten der Abrechnung
// (settlementClaims.ts), statt still zu verschwinden.
//
// Je Abrechnung und Mietverhältnis, über die Vorauszahlungen, die die Abrechnung anrechnet (`covers`), nie unter 0:
//   gezahlt in erfassten Monaten bis `asOf` − (angerechnet − Soll der Monate vor der Erfassung, nie unter 0).
// Rechnet sie die vereinbarten an, ist eine spätere Zahlung schon angerechnet (gezahlt ist nie mehr als das Soll), und es
// bleibt 0. Lag die Anrechnung schon beim Abschluss unter dem Gezahlten (Hinweis `prepayment.override-below-paid`), zählt
// der Unterschied ebenso: Geleistet ist geleistet (BGH VIII ZR 240/10, Rn. 16). Das gilt auch für eine Zahlung ohne Monat,
// die bis zum Tag des Abschlusses geleistet und erst danach erfasst ist: Sie tilgt wie ohne Abschluss. Erst eine spätere
// Zahlung ohne Monat füllt die Monate nur bis zur Anrechnung (`AbsorbedPrepayment` in rentAllocation.ts) und zählt hier
// nur, soweit sie danach ohne andere Forderung bliebe (Schritt 3b).
// **Monate vor der Erfassung** (`ledgerStart`) sind kein Geld (vierte Durchsicht M1): Das Mietkonto weiß über sie nichts
// und rechnet sie nur als gezahlt, damit es keinen Rückstand erfindet (`verdictOf` in calc.ts). Hier erfänden sie dem
// Mieter ein Guthaben (Abrechnung 2023 mit Korrektur von Hand, Mietkonto ab 2024). Deshalb geht die Anrechnung zuerst auf
// sie, bis zu ihrem Soll (so setzt „Gezahlte ansetzen“ sie an: Soll davor plus erfasst Gezahltes), und nur der Rest steht
// den erfassten Zahlungen gegenüber.
// **Monate, die ein anderes Programm führt** (#1119), gelten ebenso als laut Staffel gezahlt; tatsächlich kann dort weniger
// eingegangen sein, und die Anrechnung („2 von 6 Monaten gezahlt“) sagt es dann richtig. Ihr Soll abzuziehen ergäbe ein
// „nachgezahlt“, das niemand gezahlt hat. In einem Zeitraum mit solchen Monaten zählt deshalb höchstens, was nach dem Tag
// des Abschlusses auf die erfassten Monate eingegangen ist.
import { dayOfStamp } from '../../shared/today.ts'
import { monthShare, monthSoll } from '../../shared/monthRate.ts'
import { compareText } from './apportion.ts'
import type { LedgerStatement, PrepaymentComponent } from './calc.ts'
import { allocateRentPayments, asIfKept, isTrackedMonth, ledgerTenancy, monthCoverage, paymentsOfTenancy, rentElsewhereOf, type AllocationSlice } from './rentAllocation.ts'
import type { Snapshot } from './snapshot.ts'

const COMPONENTS: readonly PrepaymentComponent[] = ['prepayment', 'heatingPrepayment']

// Schlüssel des Postens (`<owner>|<Mietverhältnis>`, wie in settlementClaims.ts) → Cent.
export function laterPrepayments(snapshot: Pick<Snapshot, 'tenancies' | 'payments'>, statements: readonly LedgerStatement[], asOf: string): Map<string, number> {
  const out = new Map<string, number>()
  // #1084: Die Tilgung eines Mietverhältnisses hängt nur an ihm, seinen Zahlungen und dem Beginn des Kontos; sie ist für
  // jede abgeschlossene Abrechnung dieselbe, solange der Beginn gleich bleibt, und wird hier je Beginn einmal gerechnet
  // (vorher je Abrechnung, auf dem Messbestand `xl` gut die Hälfte aller Tilgungen nach dem Start).
  const allocated = new Map<string, AllocationSlice[]>()
  for (const s of statements) {
    if (!s.closed || s.credited === null || s.owner === undefined) continue
    const firstMonth = s.months[0]
    if (firstMonth === undefined) continue
    for (const [tenancyId, credited] of s.credited) {
      const t = snapshot.tenancies.find((x) => x.id === tenancyId)
      if (!t) continue
      const own = paymentsOfTenancy(snapshot.payments, t.id)
      const ledger = ledgerTenancy(t, snapshot.payments, Number(firstMonth.slice(0, 4)), snapshot.tenancies)
      // #1161: Hier zählt, was wirklich gezahlt ist, auch in Monaten nach dem Übergang eines verkauften Objekts; unten der
      // zweite Maßstab, nach dem die Abrechnung diese Monate laut Vertrag als gezahlt annimmt.
      const tracked = asIfKept(ledger)
      let sollBefore = 0
      for (const m of s.months) {
        if (isTrackedMonth(tracked, m)) continue
        const soll = monthSoll(t, m)
        for (const comp of COMPONENTS) if (s.covers(t.id, m, comp)) sollBefore += Math.max(0, soll[comp])
      }
      let paidRecorded = 0
      const recorded = s.months.filter((m) => isTrackedMonth(tracked, m))
      const key = `${t.id}|${tracked.start}|${tracked.end ?? ''}`
      const slices = allocated.get(key) ?? allocateRentPayments(ledger, own)
      allocated.set(key, slices)
      for (const c of monthCoverage(tracked, slices, recorded, asOf)) {
        for (const comp of COMPONENTS) if (s.covers(t.id, c.month, comp)) paidRecorded += c.paid[comp]
      }
      let later = paidRecorded - Math.max(0, credited - sollBefore)
      const elsewhere = rentElsewhereOf(t, snapshot.payments, Number(firstMonth.slice(0, 4)), snapshot.tenancies)
      if (later > 0 && elsewhere !== null && s.months.some((m) => (elsewhere.from === null || compareText(m, elsewhere.from) >= 0) && !isTrackedMonth(tracked, m) && monthShare(t, m).days > 0)) {
        const closedOn = s.closedAt ? dayOfStamp(s.closedAt) : asOf
        const since = slices.reduce((a, x) => {
          const c = x.component
          if (x.month === null || !recorded.includes(x.month) || (c !== 'prepayment' && c !== 'heatingPrepayment') || !s.covers(t.id, x.month, c)) return a
          return compareText(x.paidOn, closedOn) > 0 && compareText(x.paidOn, asOf) <= 0 ? a + x.cents : a
        }, 0)
        later = Math.min(later, since)
      }
      // #1161: Hat die Anrechnung Monate nach dem Übergang als gezahlt angenommen, steckt nur der Rest davor im Saldo. Dagegen
      // zählt höchstens, was nach dem Abschluss einging, sonst ergäbe eine Anrechnung nach Gezahltem ein erfundenes Guthaben.
      if (t.rentTransferFrom !== undefined) {
        const covered = (m: string | null, c: string | null): boolean => m !== null && s.months.includes(m) && (c === 'prepayment' || c === 'heatingPrepayment') && s.covers(t.id, m, c)
        const closedOn = s.closedAt ? dayOfStamp(s.closedAt) : asOf
        let assumed = 0
        let owned = 0
        for (const c of monthCoverage(ledger, slices, s.months.filter((m) => isTrackedMonth(ledger, m)), asOf)) for (const comp of COMPONENTS) if (s.covers(t.id, c.month, comp)) owned += c.paid[comp]
        for (const m of s.months) if (!isTrackedMonth(ledger, m)) for (const comp of COMPONENTS) if (s.covers(t.id, m, comp)) assumed += Math.max(0, monthSoll(t, m)[comp])
        const since = slices.reduce((a, x) => (covered(x.month, x.component) && compareText(x.paidOn, closedOn) > 0 && compareText(x.paidOn, asOf) <= 0 ? a + x.cents : a), 0)
        later = Math.max(later, Math.min(owned - Math.max(0, credited - assumed), since))
      }
      if (later > 0) out.set(`${s.owner}|${tenancyId}`, later)
    }
  }
  return out
}
