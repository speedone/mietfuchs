// Geht die Abrechnung eines Mieters in sich auf? (#1339) Gerechnet aus ihren eigenen Zeilen und den Tagen des Mietverhältnisses.
// Damit prüft der Vergleich mit 0.29.0, wofür es keine alte Zahl gibt (eine Abrechnung, die es damals nicht gab) und was aus einer
// geänderten Verteilung folgt (Saldo, § 35a, Vorschlag). Ohne Befund `null`, sonst ein Satz, was nicht stimmt.
//
//   - Anteil: die Summe der Zeilen. § 35a EStG: die Summe der Lohnanteile, die Aufteilung nach Art zusammen dieselbe.
//   - Saldo: Vorauszahlungen minus Anteil. Mit Umsatzsteuer minus die Kosten samt Steuer (`charge`), die in sich aufgehen.
//   - Vorschlag nach § 560 Abs. 4 BGB: ein Zwölftel des Anteils, von den Tagen des Mieters auf den Zeitraum gerechnet, auf volle
//     Euro, nie unter 0; ohne künftige Vorauszahlung (Auszug bis zum Ende des Zeitraums) 0. Es zählt nicht: die einmalige
//     CO₂-Erstattung, bei Beträgen netto die enthaltene Steuer und die Heizung, die künftig getrennt abgerechnet wird. Ob sie das
//     wird, sagt die Abrechnung nicht; deshalb gilt der Vorschlag mit und ohne Heizung. Dazu der Teil für die Heizung.
//
// Im Rumpfzeitraum zählt jede Position mit ihrem Faktor aufs Jahr (`factors`, aus prepaymentSuggestion.ts, das die Verteilung nicht
// kennt). **Offen:** Die Faktoren selbst rechnet hier nichts nach, und wo einer fehlt (Heizperiode mit anderem Beginn, Abzugszeilen),
// binden nur Grenzen. Ob die Vorauszahlungen selbst stimmen, rechnet hier nichts nach.
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { usageSpans, type UsageUnit } from '../../shared/unitUsage.ts'
import { eachDay } from './dayByDay.ts'

type Loose = Record<string, unknown>
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const num = (o: unknown, key: string): number => (isRecord(o) && typeof o[key] === 'number' ? o[key] : 0)
const sum = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)

export type StatementPlace = {
  period: { from: string; to: string; short: boolean }
  tenancy: Loose | undefined
  unit: Loose | undefined
  // Die Abrechnung sagt selbst, dass sie im Rumpf nichts vorschlägt (`prepayment.no-suggestion`).
  noSuggestion: boolean
  // Im Rumpf je Position, womit sie aufs Jahr zählt (1 = der Betrag gilt schon für ein Jahr).
  factors?: ReadonlyMap<string, number> | undefined
  // Der Schlüssel einer Position: Zeilen der eigenen Heizkostenabrechnung zählen für die ganze Zeit des Mietverhältnisses.
  keyOf: (costItemId: string) => unknown
  // Der Vorschlag, mit Heizperioden und Gradtagen nachgerechnet (`suggestionOf` in kernelDifferences.ts); `null`, wo das nicht geht
  // (Umsatzsteuer, im Rumpf eine Zeile ohne Faktor aufs Jahr). Dann gilt die Rechnung nach Tagen hier.
  suggestionHolds?: boolean | null
}

// Ein genau halber Euro wird aufgerundet, auch wenn ihn die Gleitkommazahl um ein Rechenrauschen verfehlt (#1614).
const toEuro = (yearly: number): number => Math.max(0, Math.floor((yearly + 600 + 1e-6) / 1200) * 100)

export function statementFault(st: Loose, place: StatementPlace): string | null {
  const rows = records(st.rows)
  const share = num(st, 'totalShareCents')
  if (sum(rows.map((r) => num(r, 'shareCents'))) !== share) return 'Der Anteil ist nicht die Summe der Zeilen'
  if (sum(rows.map((r) => num(r, 'labor35aCents'))) !== num(st, 'total35aCents')) return 'Der Lohnanteil ist nicht die Summe der Zeilen'
  if (isRecord(st.total35aByKind) && sum(Object.values(st.total35aByKind).map(Number)) !== num(st, 'total35aCents')) return 'Die Lohnanteile nach Art ergeben nicht den Lohnanteil'
  // Die Tage: die des Mietverhältnisses im Zeitraum (nur für eine frühere Heizperiode sind es deren).
  if (typeof place.tenancy?.start === 'string' && st.heatingOnly !== true) {
    const [t, { from, to }] = [place.tenancy, place.period]
    const [start, end] = [String(t.start), typeof t.end === 'string' && t.end !== '' ? t.end : to]
    const days = eachDay(start > from ? start : from, end < to ? end : to)
    if (num(st, 'days') !== days.length || (days.length > 0 && (st.periodStart !== days[0] || st.periodEnd !== days.at(-1)))) return 'Die Tage sind nicht die des Mietverhältnisses'
  }
  let costs = share
  if (isRecord(st.charge)) {
    const c = st.charge
    costs = num(c, 'costsCents')
    const parts = records(c.byRate)
    // Ohne Umsatzsteuer ist alles steuerfrei (so nennt es der Export für jeden Mieter): Die Kosten sind der Anteil.
    if (parts.length === 0 && (costs !== share || num(c, 'exemptCents') !== share || num(c, 'assignedInputVatCents') !== 0)) return 'Die Kosten sind nicht der Anteil'
    if (num(c, 'netCents') + num(c, 'exemptCents') + num(c, 'outputVatCents') !== costs) return 'Netto, steuerfrei und Steuer ergeben nicht die Kosten'
    if (sum(parts.map((b) => num(b, 'vatCents'))) !== num(c, 'outputVatCents') || sum(parts.map((b) => num(b, 'netCents'))) !== num(c, 'netCents')) return 'Die Steuersätze ergeben nicht die Steuer'
    // Jeder Monat trägt seinen Teil des Anteils: mit „zuzüglich Steuer“ ohne die enthaltene Vorsteuer, sonst (Steuer enthalten
    // oder steuerfrei) ganz. Die Teile zusammen sind ein ganzer Zeitraum, je Teil auf den Cent gerundet.
    const inputVat = sum(rows.map((r) => num(r, 'inputVatCents')))
    const whole = num(c, 'exemptCents') + sum(parts.filter((b) => b.included === true).map((b) => num(b, 'netCents') + num(b, 'vatCents')))
    const without = sum(parts.filter((b) => b.included !== true).map((b) => num(b, 'netCents')))
    const base = share - inputVat
    if (Math.abs(whole * base + without * share - share * base) > (parts.length + 2) * Math.max(Math.abs(share), Math.abs(base), 1)) return 'Die Kosten ohne Steuer passen nicht zum Anteil'
    if (num(c.balance, 'grossCents') !== num(st, 'balanceCents') || num(c.balance, 'netCents') + num(c.balance, 'vatCents') !== num(st, 'balanceCents')) return 'Das Ergebnis mit Steuer ist nicht der Saldo'
    if (num(c.prepayment, 'grossCents') !== num(st, 'prepaymentCents')) return 'Die Vorauszahlungen mit Steuer sind nicht die der Abrechnung'
    if (num(c.prepayment, 'vatCents') - num(c, 'outputVatCents') !== num(c.balance, 'vatCents')) return 'Die Steuer im Ergebnis ist nicht die der Vorauszahlungen minus die der Kosten'
  }
  if (num(st, 'prepaymentCents') - costs !== num(st, 'balanceCents')) return 'Der Saldo ist nicht Vorauszahlungen minus Kosten'
  if (typeof place.suggestionHolds === 'boolean') return place.suggestionHolds ? null : 'Der Vorschlag ist nicht der aus den Zeilen nachgerechnete'
  return suggestionFault(st, rows, place)
}

function suggestionFault(st: Loose, rows: Loose[], place: StatementPlace): string | null {
  const [given, givenHeating] = [num(st, 'suggestedMonthlyCents'), num(st, 'suggestedHeatingMonthlyCents')]
  const { from, to, short } = place.period
  const t = place.tenancy
  const [start, end] = [String(t?.start ?? st.periodStart), typeof t?.end === 'string' && t.end !== '' ? t.end : null]
  const days = num(st, 'days')
  if (st.heatingOnly === true || days <= 0 || (end !== null && end <= to)) return given === 0 && givenHeating === 0 ? null : 'Ein Vorschlag ohne künftige Vorauszahlung'
  if (short && place.noSuggestion) return given === 0 && givenHeating === 0 ? null : 'Ein Vorschlag, obwohl die Abrechnung keinen macht'
  if (!Number.isInteger(given / 100) || given < 0) return 'Der Vorschlag ist kein voller Betrag in Euro'
  const year = eachDay(from, to).length
  const [first, last] = [start > from ? start : from, end !== null && end < to ? end : to]
  // Kosten trägt ein Mietverhältnis nur in seinem ersten vermieteten Abschnitt des Zeitraums.
  const rented = place.unit === undefined ? days : usageSpans(place.unit as unknown as UsageUnit, first, last).find((x) => x.usage === 'vermietet')?.days ?? 0
  const net = st.prepaymentBasis === 'net'
  const heatingRow = (r: Loose): boolean => r.kind === 'co2Relief' || r.kind === 'gmodgRelief' || r.category === HEATING_CATEGORY
  const waterRow = (r: Loose): boolean => st.secondPrepaymentCoversWater === true && r.category === 'Wasser/Abwasser'
  const counted = rows.filter((r) => r.kind !== 'co2Refund')
  const cents = (r: Loose): number => num(r, 'shareCents') - (net ? num(r, 'inputVatCents') : 0)
  const wholeTime = (r: Loose): boolean => r.kind === 'co2Relief' || r.kind === 'gmodgRelief' || place.keyOf(String(r.costItemId)) === 'heatingSystem'
  // Die Tage einer Zeile: die mit Kosten (vermietet), in der eigenen Heizkostenabrechnung alle des Mietverhältnisses.
  // Erst die Cent zusammen, dann geteilt: Je Zeile geteilt läge eine genaue Hälfte (21,60 € aus 18 Tagen sind 36,50 €) darunter.
  const yearly = (list: Loose[], both: boolean, factorOf: (r: Loose) => number = () => 1): number => {
    const partial = (r: Loose): boolean => both && !wholeTime(r) && rented > 0 && rented !== days
    const together = (part: boolean): number => sum(list.filter((r) => partial(r) === part).map((r) => cents(r) * factorOf(r)))
    return (together(false) * year) / days + (rented > 0 ? (together(true) * year) / rented : 0)
  }
  const choices = [counted, counted.filter((r) => !heatingRow(r))].flatMap((list) => [true, false].map((both) => ({ list, both })))
  if (short) {
    const factors = place.factors
    if (factors !== undefined && rows.every((r) => factors.has(String(r.costItemId)))) {
      return choices.some(({ list, both }) => toEuro(yearly(list, both, (r) => factors.get(String(r.costItemId)) ?? 0)) === given) && givenHeating <= given ? null : 'Der Vorschlag ist nicht ein Zwölftel der Kosten, die der Rumpf fürs Jahr ergibt'
    }
    // Vom Rumpf auf ein Jahr: höchstens im Verhältnis der Tage.
    const most = choices.some(({ list, both }) => {
      const up = (keep: (r: Loose) => boolean): number => yearly(list.filter(keep), both)
      const [plus, minus] = [up((r) => cents(r) > 0), up((r) => cents(r) < 0)]
      const factor = 366 / year
      return given >= toEuro(plus + minus * factor) - 100 && given <= toEuro(plus * factor + minus) + 100
    })
    return most && givenHeating <= given ? null : 'Der Vorschlag liegt außerhalb dessen, was der Rumpf hochgerechnet ergibt'
  }
  if (!choices.some(({ list, both }) => toEuro(yearly(list, both)) === given)) return 'Der Vorschlag ist nicht ein Zwölftel der Kosten eines Jahres'
  if (st.suggestedHeatingMonthlyCents === undefined) return null
  const heating = counted.filter((r) => heatingRow(r) || waterRow(r))
  return givenHeating > 0 && givenHeating < given && [true, false].some((both) => toEuro(yearly(heating, both)) === givenHeating) ? null : 'Der Teil für die Heizung ist nicht ein Zwölftel der Heizkosten'
}
