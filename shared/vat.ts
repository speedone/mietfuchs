// Die eine Auflösung der Umsatzsteuer (#316, Spezifikation 5.3): Aus der Steuerstaffel des Mietverhältnisses, der Art
// der Einheit und dem Status des Vermieters wird die Behandlung eines Monats. Keine andere Stelle entscheidet das
// (Gegenprüfung M4); der Schnappschuss reicht die Monatsliste später herein, shared/monthRate.ts liest keine
// Einstellungen (M3). Stufe 0: noch ohne Aufrufer.
//
// Zustände, die das Modell erlaubt oder ein Backup mitbringt, aber nicht steuerpflichtig sein können, fallen immer auf
// **steuerfrei mit Rückfall** zurück; der Rückfall wird später mit dem Betrag der nicht berechneten Steuer gemeldet:
//
// | Zustand                                    | Ergebnis                         |
// | Status `none`, Stufe `parking`/`opted`      | steuerfrei, `status-missing`     |
// | Status `smallBusiness`, `parking`           | steuerfrei, kein Rückfall (§ 19) |
// | Status `smallBusiness`, `opted`             | steuerfrei, `option-small-business` (§ 19 Abs. 1 Satz 2) |
// | `opted` an einer Art ≠ `gewerbe` (auch ohne Art) | steuerfrei, `option-on-home` |
// | `parking` an einer Art ≠ `stellplatz` (auch ohne Art) | steuerfrei, `parking-not-parking` (#890) |
// | `opted`, Bestätigung des Jahres `no`        | steuerfrei, `option-refused`     |
// | `opted`, Bestätigung des Jahres `partial`   | steuerfrei, `option-partial`     |
// | Stufe `parking`/`opted`, Monat vor 2007     | steuerfrei, `before-register`    |
//
// `partial` (nur ein Teil der Räume, Fall E) rechnet erst die Teiloption in Stufe 2. Bis dahin wiese der volle Satz auf die
// ganze Fläche zu viel Steuer aus, die der Vermieter nach § 14c Abs. 1 UStG schuldete; deshalb steuerfrei mit Rückfall.
// Vor 2007 hat das Register keinen Regelsatz (shared/law/ustg.ts): Statt abzubrechen bleibt der Monat steuerfrei, und der
// Rückfall sagt es; `wouldBeRate` ist dann 0, weil kein Satz bekannt ist.
//
// Den Status eines Objekts mit eigenem Status löst der Aufrufer auf und reicht ihn als `status` herein.
//
// Dazu (Plan S1-3.2) die Regeln, die Mietkonto, Abrechnung, Steuer und Rechnung gleich sehen müssen: die Steuer im
// Gezahlten (`vatInPaid`), die Gewichte der Monate (`monthWeights`), die Teilung der Kosten eines Mieters mit
// Umsatzsteuer (`splitCharge`, Spezifikation 6.1 Nr. 3 und 3a), das Feld eines alten Stands (`chargeOf`) und ob eine
// E-Rechnung nötig ist (`eInvoiceDue`). Das Soll je Bestandteil mit Steuer steht in shared/monthRate.ts
// (`monthSollWithVat`, `vatOfRate`) und wird hier weitergereicht.
import type { LandlordVatStatus, LandlordVatStep, MonthVat, PrepaymentInvoicedStep, Statement, StatementCharge, Tenancy, TenancyVatStep, Unit, UnitKind, VatByRate, VatConfirmation, VatFallback } from './types.ts'
import { ustgSmallInvoiceLimit, ustgStandardRate } from './law/ustg.ts'
import { coversDate, valueAt } from './law/register.ts'
import { compareText, largestRemainder } from './apportion.ts'
import { tenancySpan } from './monthRate.ts'
import { daysIn } from './time/span.ts'

export { monthSollWithVat, vatOfRate, type MonthSollVat } from './monthRate.ts'

export type VatTenancyInput = { vat?: readonly TenancyVatStep[]; vatConfirmations?: readonly VatConfirmation[] }

// Die Stufe, die im Monat `month` (JJJJ-MM) gilt: die mit dem spätesten Beginn bis dahin, gleich in welcher Reihenfolge
// die Staffel gespeichert ist. Beginnen zwei im selben Monat, gilt die spätere in der Liste (wie ein Nachtrag). Vor der
// ersten Stufe gibt es keine.
export function vatStepAt(steps: readonly TenancyVatStep[] | undefined, month: string): TenancyVatStep | null {
  let found: TenancyVatStep | null = null
  for (const s of steps ?? []) {
    if (s.from <= month && (found === null || s.from >= found.from)) found = s
  }
  return found
}

// Die Bestätigung, die für ein Jahr gilt: die des Jahres, sonst die letzte frühere. Eine spätere gilt nicht zurück.
// Die Bestätigung, die für das Jahr gilt: die des Jahres, sonst die letzte frühere. Eine Stelle für die Behandlung des Monats
// (`vatTreatmentAt`) und den Grund einer Berichtigung (`lostCause` in server/src/invoice.ts, Durchsicht B5).
export function confirmationFor(confirmations: readonly VatConfirmation[] | undefined, year: number): VatConfirmation | null {
  let found: VatConfirmation | null = null
  for (const c of confirmations ?? []) {
    if (c.year <= year && (found === null || c.year > found.year)) found = c
  }
  return found
}

// Die Behandlung des Monats `month` (JJJJ-MM). `unitKind` ist die Art der Einheit am Monatsersten (Plan, E5), `status`
// der Status des Vermieters, der für die Einheit gilt. Der Satz kommt aus dem Rechtsregister am Monatsersten und ist
// keine Eingabe; `rate` ist 0, wenn der Monat steuerfrei ist. `wouldBeRate` trägt den Satz, wann immer die Staffel den
// Monat steuerpflichtig vermieten will (Stellplatz oder Option), auch beim Kleinunternehmer; sonst 0. `share` ist in
// Stufe 1 immer 1; die Antwort `partial` fällt deshalb auf steuerfrei zurück (oben).
export function vatTreatmentAt(t: VatTenancyInput, unitKind: UnitKind | null, status: LandlordVatStatus, month: string): MonthVat {
  const step = vatStepAt(t.vat, month)
  if (step === null || step.treatment === 'exempt') {
    return { month, taxable: false, rate: 0, share: 1, onTop: step?.onTop ?? 'no', fallback: null, wouldBeRate: 0 }
  }
  const first = `${month}-01`
  if (!coversDate(ustgStandardRate, first)) return { month, taxable: false, rate: 0, share: 1, onTop: step.onTop, fallback: 'before-register', wouldBeRate: 0 }
  const standard = valueAt(ustgStandardRate, first)
  const exempt = (fallback: VatFallback | null): MonthVat => ({ month, taxable: false, rate: 0, share: 1, onTop: agreedOnTop(step), fallback, wouldBeRate: standard })
  if (status === 'none') return exempt('status-missing')
  if (status === 'smallBusiness') return exempt(step.treatment === 'opted' ? 'option-small-business' : null)
  // #890, Durchsicht M1: Steuerpflichtig kraft Gesetzes ist nur die Vermietung eines Stellplatzes (§ 4 Nr. 12 Satz 2 UStG).
  // Ist die Einheit umgestellt worden oder hat sie keine Art, gilt die Stufe nicht.
  if (step.treatment === 'parking' && unitKind !== 'stellplatz') return exempt('parking-not-parking')
  if (step.treatment === 'opted') {
    if (unitKind !== 'gewerbe') return exempt('option-on-home')
    const answer = confirmationFor(t.vatConfirmations, Number(month.slice(0, 4)))?.answer
    if (answer === 'no') return exempt('option-refused')
    if (answer === 'partial') return exempt('option-partial')
  }
  return { month, taxable: true, rate: standard, share: 1, onTop: agreedOnTop(step), fallback: null, wouldBeRate: standard }
}

// In welcher Art die Beträge eines Monats geführt werden, auf die Umsatzsteuer hinzukommt (#316, Stelle 13; Durchsicht Geld
// S1-5, M1 und K1): netto nur, wenn der Monat steuerpflichtig ist und die Steuer hinzukommt. `onTop: 'yes'` setzt dabei schon
// den bestätigten Umstieg voraus (`agreedOnTop`). Jeder Rückfall (Status fehlt, Kleinunternehmer, keine Gewerbeeinheit,
// Antwort „Nein“) und das Ende der Option heißen brutto: Dort kommt keine Steuer hinzu, der Betrag gilt, wie er steht. Der
// Vorschlag der Abrechnung (`Statement.prepaymentBasis`) und die Übernahme eines angekündigten Betrags in die Staffel
// (server/src/prepaymentSteps.ts) lesen beide diese eine Regel; die Übernahme sperrt zusätzlich im Rückfall bei netto
// geführter Staffel (Geldprüfung S1-6a, S4).
export function chargedBasis(v: MonthVat | null): 'gross' | 'net' {
  return v !== null && v.taxable && v.rate !== 0 && v.onTop === 'yes' ? 'net' : 'gross'
}

// Ob ein Monat nur durch die Angaben steuerfrei ist, nicht durch die Staffel: jeder Rückfall (`fallback`) und ein Stellplatz
// mit Umsatzsteuer beim Kleinunternehmer (zulässig, deshalb kein Rückfall, Kann-Befund S1-6a). Beide haben einen Satz, den
// der Monat ohne den Status hätte (`wouldBeRate`); das Ende der Option (Stufe `exempt`) hat keinen. Die Übernahme in die
// Staffel sperrt dort bei netto geführter Staffel (server/src/prepaymentSteps.ts): Wechselt der Status später, käme sonst
// die Steuer auf einen brutto übernommenen Betrag.
export function exemptOnlyByStatus(v: MonthVat): boolean {
  return !v.taxable && (v.fallback !== null || v.wouldBeRate !== 0)
}

// Positionen, die ohne Angabe zur enthaltenen Umsatzsteuer als „keine“ gelten (Spezifikation 6.1, 15.1; Plan E13):
// Grundsteuer (keine Leistung gegen Entgelt), Sach- und Haftpflichtversicherung (§ 4 Nr. 10 Buchst. a UStG) und der
// Schlüssel „laut Gemeinschaftsabrechnung“ (BGH XII ZR 29/24 Leitsatz 3), dieser ohne Einschränkung, auch bei einer
// Gebühr (Geldprüfung S1-6a, S3). Eine Gebühr (Müll, Straßenreinigung, Niederschlagswasser, Wasser/Abwasser) mit eigenem
// Schlüssel nie: Dort entscheidet der Aussteller (`vat.municipal-ask`). Das Formular belegt danach „keine“ vor
// (client/src/inputVatForm.ts), die Abrechnung meldet alle übrigen ohne Angabe (`vat.input-unknown`).
const MUNICIPAL_CATEGORIES: ReadonlySet<string> = new Set(['Müllabfuhr', 'Straßenreinigung', 'Niederschlagswasser', 'Wasser/Abwasser'])
export const isMunicipalCategory = (category: string): boolean => MUNICIPAL_CATEGORIES.has(category)
export function inputVatAssumedNone(item: { category: string; key: string }): boolean {
  if (item.key === 'external') return true
  if (isMunicipalCategory(item.category)) return false
  return item.category === 'Grundsteuer' || item.category === 'Sach- und Haftpflichtversicherung'
}

// Der Status des Vermieters an einem Tag (JJJJ-MM-TT): die Stufe mit dem spätesten Beginn bis dahin, ohne Stufe `none`.
export function landlordStatusAt(steps: readonly LandlordVatStep[] | undefined, day: string): LandlordVatStatus {
  let status: LandlordVatStatus = 'none'
  for (const s of [...(steps ?? [])].sort((a, b) => compareText(a.from, b.from))) {
    if (s.from > day) break
    status = s.status
  }
  return status
}

// Ob ein Wechsel des Status (`before` → `after`) ein Mietverhältnis berührt: in einem Monat, in dem seine Staffel
// steuerpflichtig vermieten will (Stellplatz oder Option), gälte am Ersten ein anderer Status (Spezifikation Abschnitt 4,
// „Beim Vermieter“: ein solcher Wechsel fragt immer nach). Geprüft wird bis einen Monat nach dem letzten Stichtag, danach
// ändert sich nichts mehr; nach dem Auszug nicht.
export function statusChangeTouches(
  t: { vat?: readonly TenancyVatStep[]; end?: string | null },
  before: readonly LandlordVatStep[] | undefined,
  after: readonly LandlordVatStep[] | undefined,
): boolean {
  const taxed = (t.vat ?? []).filter((s) => s.treatment !== 'exempt')
  if (taxed.length === 0) return false
  const first = taxed.map((s) => s.from).sort(compareText)[0] ?? ''
  const stops = [...(t.vat ?? []).map((s) => s.from), ...[...(before ?? []), ...(after ?? [])].map((s) => s.from.slice(0, 7))].sort(compareText)
  const last = nextMonthOf(stops[stops.length - 1] ?? first)
  const end = t.end ? t.end.slice(0, 7) : null
  for (let m = first; compareText(m, last) <= 0 && (end === null || compareText(m, end) <= 0); m = nextMonthOf(m)) {
    const step = vatStepAt(t.vat, m)
    if (step === null || step.treatment === 'exempt') continue
    if (landlordStatusAt(before, `${m}-01`) !== landlordStatusAt(after, `${m}-01`)) return true
  }
  return false
}
function nextMonthOf(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Ein Umstieg der Staffeln, der nicht bestätigt ist (`amountsBasis: 'gross'`, 15.11), heißt: Die Beträge sind brutto wie
// bisher, die Steuer steckt darin; ein „zuzüglich“ gilt dann nicht (Plan E21).
function agreedOnTop(step: TenancyVatStep): TenancyVatStep['onTop'] {
  return step.amountsBasis === 'gross' && step.onTop === 'yes' ? 'no' : step.onTop
}

// ---------- Steuer im Gezahlten (Spezifikation 5.4, Plan S1-3.2, E16) ----------

// Ein gezahlter Betrag, der einem Monat und Bestandteil zugeordnet ist (aus der Tilgung, rentAllocation.ts). `month` ist
// der Schlüssel des Solls: ein Monat 'JJJJ-MM' oder für den Saldo einer Abrechnung `settlement:<Zeitraum>` mit dem
// Bestandteil `balance` (E16). `null`: nicht zugeordnet (Überzahlung, Rest).
export type PaidSlice = { paidOn: string; month: string | null; component: string; cents: number }
// Das Soll eines Schlüssels brutto und die Steuer darin, je Bestandteil. `MonthSollVat` passt; für den Saldo einer
// Abrechnung `{ gross: { balance: charge.balance.grossCents }, vat: { balance: charge.balance.vatCents } }`.
export type SollVat = { gross: Readonly<Partial<Record<string, number>>>; vat: Readonly<Partial<Record<string, number>>> }

// Die Steuer im Gezahlten, je Scheibe (#769, Spezifikation 5.4). Je Schlüssel und Bestandteil kumulativ nach dem Tag der
// Zahlung: Nach dem bisher Gezahlten p steckt darin round(p × Steuer / Brutto); eine Scheibe trägt den Zuwachs. So
// ergeben die Scheiben zusammen genau die Steuer des Solls, wenn das Soll bezahlt ist, und eine Rücknahme nimmt ihre
// Steuer zurück. Ohne Schlüssel oder ohne Soll für den Bestandteil: 0. Die Steuer gehört zum Tag der Zahlung (UStAE
// 17.1 Abs. 2 Satz 4, E16), auch beim Saldo einer Abrechnung; einen Wert mit dem Datum der Abrechnung gibt es nicht.
// Zahlungen desselben Tages zählen in der Reihenfolge der Eingabe; die Ausgabe hat die Reihenfolge der Eingabe.
export function vatInPaid(slices: readonly PaidSlice[], soll: ReadonlyMap<string, SollVat>): (PaidSlice & { vatCents: number })[] {
  const out: (PaidSlice & { vatCents: number })[] = slices.map((x) => ({ ...x, vatCents: 0 }))
  const order = slices.map((_, i) => i).sort((a, b) => {
    const pa = slices[a]?.paidOn ?? ''
    const pb = slices[b]?.paidOn ?? ''
    return pa < pb ? -1 : pa > pb ? 1 : a - b
  })
  const paid = new Map<string, { cents: number; vat: number }>()
  for (const i of order) {
    const x = slices[i]
    const target = out[i]
    if (!x || !target || x.month === null) continue
    const s = soll.get(x.month)
    const gross = s?.gross[x.component] ?? 0
    const vat = s?.vat[x.component] ?? 0
    if (gross === 0 || vat === 0) continue
    const key = `${x.month}|${x.component}`
    const before = paid.get(key) ?? { cents: 0, vat: 0 }
    const cents = before.cents + x.cents
    const cumulative = roundHalfAway((cents * vat) / gross)
    target.vatCents = cumulative - before.vat
    paid.set(key, { cents, vat: cumulative })
  }
  return out
}

// ---------- Gewichte der Monate ----------

const lastDayOf = (month: string): string => {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  return `${month}-${String(days).padStart(2, '0')}`
}
const nextMonth = (month: string): string => {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Je Monat des Zeitraums `from`..`to` (ISO-Tage, inklusiv) das Gewicht des Mietverhältnisses darin: Tage im
// Mietverhältnis und im Zeitraum durch die Tage des Kalendermonats (wie `monthShare`, #311). Monate ohne Tag fehlen. Die
// Teilung (`splitCharge`) nimmt die Gewichte als f nach Monaten (Spezifikation 2.3, Rz. 24; eine Option ab dem 15.
// zählt den Monat mit 17/31, Auslegung wie `monthShare`).
export function monthWeights(t: { start: string; end: string | null }, from: string, to: string): { month: string; weight: number }[] {
  const out: { month: string; weight: number }[] = []
  const last = to.slice(0, 7)
  for (let month = from.slice(0, 7); month <= last; month = nextMonth(month)) {
    const first = `${month}-01`
    const end = lastDayOf(month)
    const days = daysIn(tenancySpan(t), { from: first < from ? from : first, to: end > to ? to : end })
    if (days > 0) out.push({ month, weight: days / Number(end.slice(8, 10)) })
  }
  return out
}

// ---------- Teilung der Kosten eines Mieters (Spezifikation 6.1 Nr. 3 und 3a, siebte Fassung; Plan E21, E24) ----------

// Kaufmännisch gerundet, für negative Beträge spiegelbildlich (wie `vatOfRate`).
export const roundHalfAway = (x: number): number => Math.sign(x) * Math.round(Math.abs(x)) + 0

// Eine Zeile der Abrechnung: Anteil brutto und die Steuer darin (`distributeWithinShares`).
export type ChargeRow = { shareCents: number; inputVatCents: number }
export type ChargeSplit = Pick<StatementCharge, 'costsCents' | 'netCents' | 'exemptCents' | 'outputVatCents' | 'assignedInputVatCents' | 'byRate'>

// Die Teilung der Kosten eines Mieters in steuerpflichtig und steuerfrei, und die Steuer darauf, **einmal je
// Abrechnung** (6.1 Nr. 3, siebte Fassung; E24). f = Σ Gewichte der steuerpflichtigen Monate (mal `share`) / Σ Gewichte:
//
// - steuerpflichtig brutto B = round(f × Σ Anteile), steuerfrei = Σ Anteile − B (Rest, nicht eigens gerundet);
// - zugeordnete Vorsteuer V = round(f × Σ Steuer darin), höchstens B; steuerpflichtig netto N = B − V.
//   So wird kein Betrag negativ: Bei 101 Cent ohne Steuer und f = 1/2 sind es 51 + 50, Vorsteuer 0 (vorher 51 + 51 und
//   −1 Cent). G1 bleibt 1.252,00 / 102,00 / 1.150,00.
// - Je Satz r wird N (und B) nach den Gewichten der Monate mit diesem Satz mit dem Restcent-Verfahren geteilt
//   (`largestRemainder`, Satzwechsel G3). Ausgangssteuer einmal je Satz, kaufmännisch (6.1 Nr. 4):
//   bei `onTop: 'yes'` round(N_r × r / 100); sonst (Zuschlag nicht vereinbart, E21, 6.1 Nr. 3a) kommt keine Steuer hinzu,
//   sie wird aus B_r herausgerechnet, round(B_r × r / (100 + r)) (UStAE 10.1 Abs. 3 Satz 4), netto ist B_r − Steuer, und
//   der Mieter trägt Σ Anteile wie bisher.
// - Kosten = netto + steuerfrei + Steuer.
//
// Alle Sätze tragen den Satz der Hauptleistung des Monats, auch wenn eine Eingangsrechnung 7 % trägt (E15). Ohne
// steuerpflichtigen Monat: Kosten = Σ Anteile, alles steuerfrei, alle Steuerfelder 0 (wie `chargeOf`).
export function splitCharge(rows: readonly ChargeRow[], months: readonly { weight: number; vat: MonthVat }[]): ChargeSplit {
  const sum = rows.reduce((a, r) => a + r.shareCents, 0)
  const tax = rows.reduce((a, r) => a + r.inputVatCents, 0)
  const total = months.reduce((a, m) => a + m.weight, 0)
  // Gruppen der steuerpflichtigen Monate nach Satz und Art (zuzüglich vor enthalten), in fester Reihenfolge. Jede Gruppe
  // wird einmal gerundet und steht als eigener Eintrag in `byRate` (Durchsicht von S1-3, S4): Wechselt ein Jahr bei
  // gleichem Satz von „enthalten“ zu „zuzüglich“, wären es sonst zwei Rundungen in einem Eintrag.
  const groups = new Map<string, { rate: number; onTop: boolean; weight: number }>()
  for (const m of months) {
    if (!m.vat.taxable || m.vat.rate === 0 || m.weight <= 0) continue
    const onTop = m.vat.onTop === 'yes'
    const key = `${String(m.vat.rate).padStart(6, '0')}|${onTop ? 'a' : 'b'}`
    const g = groups.get(key) ?? { rate: m.vat.rate, onTop, weight: 0 }
    g.weight += m.weight * Math.min(1, Math.max(0, m.vat.share))
    groups.set(key, g)
  }
  const keys = [...groups.keys()].sort()
  const taxedWeight = keys.reduce((a, k) => a + (groups.get(k)?.weight ?? 0), 0)
  if (total <= 0 || taxedWeight <= 0) return { costsCents: sum, netCents: 0, exemptCents: sum, outputVatCents: 0, assignedInputVatCents: 0, byRate: [] }
  const f = Math.min(1, taxedWeight / total)
  const taxable = roundHalfAway(f * sum)
  const exempt = sum - taxable
  const assignedRaw = roundHalfAway(f * tax)
  const assigned = taxable >= 0 ? Math.min(assignedRaw, taxable) : Math.max(assignedRaw, taxable)
  const net = taxable - assigned
  const weights = keys.map((k) => groups.get(k)?.weight ?? 0)
  const netParts = splitSymmetric(net, weights, keys)
  const grossParts = splitSymmetric(taxable, weights, keys)
  const byRate: VatByRate[] = []
  let costs = exempt
  keys.forEach((k, i) => {
    const g = groups.get(k)
    if (!g) return
    if (g.onTop) {
      const n = netParts[i] ?? 0
      const v = roundHalfAway((n * g.rate) / 100)
      costs += n + v
      byRate.push({ rate: g.rate, included: false, netCents: n, vatCents: v })
    } else {
      const b = grossParts[i] ?? 0
      const v = roundHalfAway((b * g.rate) / (100 + g.rate))
      costs += b
      byRate.push({ rate: g.rate, included: true, netCents: b - v, vatCents: v })
    }
  })
  return {
    costsCents: costs,
    netCents: byRate.reduce((a, r) => a + r.netCents, 0),
    exemptCents: exempt,
    outputVatCents: byRate.reduce((a, r) => a + r.vatCents, 0),
    assignedInputVatCents: assigned,
    byRate,
  }
}

// Das Restcent-Verfahren spiegelbildlich (Durchsicht von S1-3, S3): Eine Gutschrift teilt wie die Rechnung mit
// umgekehrtem Vorzeichen, der Restcent fällt an dieselbe Stelle. `largestRemainder` rundet negative Rohanteile nach
// unten und gäbe den Restcent sonst woanders hin.
function splitSymmetric(totalCents: number, weights: readonly number[], keys: string[]): number[] {
  const all = weights.reduce((a, w) => a + w, 0)
  const magnitude = Math.abs(totalCents)
  const parts = largestRemainder(magnitude, weights.map((w) => (all > 0 ? (magnitude * w) / all : 0)), keys)
  return totalCents < 0 ? parts.map((p) => (p === 0 ? 0 : -p)) : parts
}

// ---------- Ein Feld für das, was der Mieter trägt (Spezifikation 5.5) ----------

// `Statement.charge`, oder für einen Stand ohne das Feld (alter Abschluss, Format 1) aus den alten Feldern: alles
// steuerfrei, Kosten = `totalShareCents`, Vorauszahlung und Saldo brutto = netto, alle Steuerfelder 0, `invoiced` false.
// So lesen alle Leser nur dieses eine Feld (M12).
export function chargeOf(st: Pick<Statement, 'totalShareCents' | 'prepaymentCents' | 'balanceCents'> & { charge?: StatementCharge }): StatementCharge {
  if (st.charge) return st.charge
  return {
    costsCents: st.totalShareCents, netCents: 0, exemptCents: st.totalShareCents, outputVatCents: 0, assignedInputVatCents: 0, byRate: [],
    prepayment: { grossCents: st.prepaymentCents, netCents: st.prepaymentCents, vatCents: 0, invoiced: false, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: st.balanceCents, netCents: st.balanceCents, vatCents: 0 },
  }
}

// Ob eine Abrechnung als E-Rechnung ausgestellt werden muss (Plan E7): steuerpflichtig, nicht vom Kleinunternehmer, an
// einen Unternehmer für dessen Unternehmen (§ 14 Abs. 2 Satz 2 Nr. 1 UStG; Durchsicht von S1-3, S2) und mit einem
// Gesamtbetrag über der Grenze der Kleinbetragsrechnung (§ 33 Satz 1 und 4 UStDV, `ustgSmallInvoiceLimit` am Tag der
// Ausstellung). `recipientIsBusiness` ist bei einer Option immer wahr (§ 9 Abs. 1 UStG setzt den Unternehmer voraus), beim
// Stellplatz die Antwort auf Frage 4. Maßgeblich ist der Gesamtbetrag (`costsCents`), nicht der Saldo nach den
// Vorauszahlungen. Darüber immer E-Rechnung, auch wo § 27 Abs. 38 UStG noch eine sonstige erlaubt (E7).
export function eInvoiceDue(
  charge: StatementCharge,
  o: { taxable: boolean; smallBusiness: boolean; recipientIsBusiness: boolean; issuedOn: string },
): boolean {
  if (!o.taxable || o.smallBusiness || !o.recipientIsBusiness) return false
  return charge.costsCents > valueAt(ustgSmallInvoiceLimit, o.issuedOn) * 100
}

// Was die Rechnung fordert (Plan E22): Gesamtbetrag abzüglich der vereinnahmten Vorauszahlungen. Negativ ist ein Guthaben.
export function invoicePayableCents(charge: StatementCharge): number {
  return charge.costsCents - charge.prepayment.grossCents
}

// Die Invarianten von `charge` gegen die alten Felder (Plan E22; Spezifikation 6.2 I4), als Liste der verletzten:
// I4a `balance.grossCents = balanceCents = prepaymentCents − costsCents`, I4b `prepayment.grossCents + openGrossCents =
// prepaymentCents`, dazu netto + Steuer = brutto bei Saldo und Vorauszahlung.
export function chargeInvariantProblems(st: Pick<Statement, 'prepaymentCents' | 'balanceCents'> & { charge: StatementCharge }): string[] {
  const c = st.charge
  const out: string[] = []
  if (c.balance.grossCents !== st.balanceCents || st.balanceCents !== st.prepaymentCents - c.costsCents) out.push('I4a')
  if (c.prepayment.grossCents + c.prepayment.openGrossCents !== st.prepaymentCents) out.push('I4b')
  if (c.balance.netCents + c.balance.vatCents !== c.balance.grossCents) out.push('balance netto + Steuer')
  if (c.prepayment.netCents + c.prepayment.vatCents !== c.prepayment.grossCents) out.push('prepayment netto + Steuer')
  return out
}

// Hat das Objekt ein Mietverhältnis mit Umsatzsteuer (Stufe `opted` oder `parking`, wie `vatTreatmentAt` sie
// steuerpflichtig rechnet), das in die Tage von `from` bis `to` fällt? Das Feld
// der enthaltenen Steuer an der Position (client/src/inputVatForm.ts) und die Vorbelegung aus der E-Rechnung im Eingang
// (db/booking.ts) fragen beide hiernach.
export function hasVatTenancyIn(tenancies: readonly Pick<Tenancy, 'unitId' | 'start' | 'end' | 'vat'>[], units: readonly Pick<Unit, 'id' | 'propertyId'>[], propertyId: string): (from: string, to: string) => boolean {
  const own = new Set(units.filter((u) => u.propertyId === propertyId).map((u) => u.id))
  const spans = tenancies.filter((t) => own.has(t.unitId)).flatMap((t) => {
    const steps = [...(t.vat ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    return steps.flatMap((s, i) => {
      if (s.treatment === 'exempt') return []
      const next = steps[i + 1]
      const start = `${s.from}-01` > t.start ? `${s.from}-01` : t.start
      // Bis zum Tag vor der nächsten Stufe (`YYYY-MM-00` liegt vor jedem Tag des Monats); `null`: ohne Ende.
      const end = next === undefined ? null : `${next.from}-00`
      const until = t.end !== null && (end === null || t.end < end) ? t.end : end
      return [{ from: start, to: until }]
    })
  })
  return (from, to) => spans.some((s) => s.from <= to && (s.to === null || s.to >= from))
}

// Die Antwort auf Frage 10, die für eine Abrechnung gilt (§ 14 Abs. 5 Satz 2 UStG, Plan E27): die letzte Stufe bis zum
// Ende des Zeitraums. Für die Heizvorauszahlung einer getrennten Heizkostenabrechnung (`heating`) eine eigene Stufe, solange
// es keine gibt, die Antwort für alle Vorauszahlungen (Durchsicht Recht S1-7, R4: „alle“ heißt auch die Heizvorauszahlung).
export function prepaymentInvoicedAt(steps: readonly PrepaymentInvoicedStep[] | undefined, periodEnd: string, scope: 'operating' | 'heating' = 'operating'): PrepaymentInvoicedStep | undefined {
  const until = periodEnd.slice(0, 7)
  const latest = (own: (x: PrepaymentInvoicedStep) => boolean) =>
    [...(steps ?? [])].filter((x) => own(x) && x.from <= until).sort((a, b) => compareText(a.from, b.from)).at(-1)
  const operating = (x: PrepaymentInvoicedStep) => x.scope !== 'heating'
  return scope === 'heating' ? latest((x) => x.scope === 'heating') ?? latest(operating) : latest(operating)
}
