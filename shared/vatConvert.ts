// Umstieg brutto erfasster Staffeln auf netto (#316, Plan S1-4.4, Spezifikation 15.11). Wer heute einen Mieter mit Option
// hat, hat Miete und Vorauszahlungen brutto erfasst (238,00 € statt 200,00 € zuzüglich Steuer). Setzt er „Umsatzsteuer
// kommt hinzu“, rechnet Mietfuchs bis zur Bestätigung weiter mit den Beträgen als brutto (`amountsBasis: 'gross'`, E21,
// `agreedOnTop` in vat.ts). Bestätigt er den Umstieg, werden die Stufen ab dem Monat der Option netto:
// netto = round(brutto × 100 / (100 + Satz)), Steuer = round(netto × Satz / 100). Ergibt netto plus Steuer nicht wieder
// den alten Betrag, nennt die Vorschau die Abweichung in Cent (`offCents`): Dann ist der Vertragsbetrag zu prüfen.
//
// Hier und nicht im Client, weil Vorschau (Oberfläche) und Umstieg (Route) dieselbe Rechnung brauchen. Geändert werden
// nur Stufen, die in der Zeit der Option gelten: Gilt eine Stufe schon vor dem Monat, entsteht im Monat eine neue Stufe
// mit dem Nettobetrag; endet die Option (eine spätere Stufe der Steuerstaffel), gilt ab dann wieder der alte Betrag.
// Monate davor bleiben, wie sie sind, abgeschlossene Abrechnungen sind ohnehin eingefroren.
import type { RentEntry, PrepaymentEntry, Tenancy, TenancyVatStep } from './types.ts'
import { coversDate, valueAt } from './law/register.ts'
import { ustgStandardRate } from './law/ustg.ts'
import { vatStepAt } from './vat.ts'

export type ConvertedStep = { from: string; grossCents: number; netCents: number; vatCents: number; offCents: number }

const net = (gross: number, rate: number): number => Math.round((gross * 100) / (100 + rate))

// Die Stufen, die in den Monaten `from` bis vor `until` gelten, umgerechnet; die erste trägt `from` als Beginn.
export function convertSteps(
  steps: readonly { from: string; monthlyCents: number }[], from: string, rateAt: (month: string) => number, until: string | null = null,
): ConvertedStep[] {
  const sorted = [...steps].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const current = sorted.filter((s) => s.from <= from).at(-1)
  const within = [
    ...(current === undefined ? [] : [{ from, monthlyCents: current.monthlyCents }]),
    ...sorted.filter((s) => s.from > from && (until === null || s.from < until)),
  ]
  return within.map((s) => {
    const rate = rateAt(s.from)
    const n = net(s.monthlyCents, rate)
    const vat = Math.round((n * rate) / 100)
    return { from: s.from, grossCents: s.monthlyCents, netCents: n, vatCents: vat, offCents: n + vat - s.monthlyCents }
  })
}

// Die ganze Staffel nach dem Umstieg. Weitere Felder einer Stufe (die Art einer Mietstufe, #191) gehen mit.
export function convertSchedule<T extends { from: string; monthlyCents: number }>(
  steps: readonly T[], from: string, rateAt: (month: string) => number, until: string | null = null,
): T[] {
  const sorted = [...steps].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const at = (month: string): T | undefined => sorted.filter((s) => s.from <= month).at(-1)
  const converted = new Map(convertSteps(sorted, from, rateAt, until).map((c) => [c.from, c.netCents]))
  const out: T[] = []
  for (const s of sorted.filter((x) => x.from < from)) out.push(s)
  const startStep = at(from)
  if (startStep !== undefined) out.push({ ...startStep, from, monthlyCents: converted.get(from) ?? startStep.monthlyCents })
  for (const s of sorted.filter((x) => x.from > from && (until === null || x.from < until))) out.push({ ...s, monthlyCents: converted.get(s.from) ?? s.monthlyCents })
  if (until !== null) {
    const endStep = at(until)
    // Die Stufe, die am Ende der Option gilt, ist umgerechnet worden; ab dem Ende gilt wieder ihr alter Betrag.
    if (endStep !== undefined && endStep.from < until) out.push({ ...endStep, from: until })
    for (const s of sorted.filter((x) => x.from >= until)) out.push(s)
  }
  return out
}

// Der Satz, mit dem umgerechnet wird: der Regelsatz des Registers im Monat (wie `vatTreatmentAt`); vor 2007 kennt das
// Register keinen, dann ist es 0 und nichts ändert sich.
export const standardRateAt = (month: string): number => (coversDate(ustgStandardRate, `${month}-01`) ? valueAt(ustgStandardRate, `${month}-01`) : 0)

// Die fünf Staffeln des Solls (shared/monthRate.ts), in der Reihenfolge der Vorschau.
export const CONVERT_COMPONENTS = ['baseRents', 'prepayments', 'heatingPrepayments', 'flatRates', 'parkingRents'] as const
export type ConvertComponent = typeof CONVERT_COMPONENTS[number]
type Schedules = { baseRents: RentEntry[]; prepayments: PrepaymentEntry[]; heatingPrepayments?: PrepaymentEntry[]; flatRates?: PrepaymentEntry[]; parkingRents?: PrepaymentEntry[] }
export type ConvertTenancy = Pick<Tenancy, 'baseRents' | 'prepayments' | 'heatingPrepayments' | 'flatRates' | 'parkingRents' | 'vat'>

// Die Stufe der Steuerstaffel, deren Beträge noch brutto erfasst sind, obwohl die Steuer hinzukommt (Hinweis
// `vat.staffel-convert`). `null`: nichts umzustellen.
export function pendingConversion(t: Pick<Tenancy, 'vat'>): TenancyVatStep | null {
  return [...(t.vat ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1)).find((s) => s.treatment === 'opted' && s.onTop === 'yes' && s.amountsBasis === 'gross') ?? null
}

export type ConvertPlan = { from: string; until: string | null; rows: (ConvertedStep & { component: ConvertComponent })[]; patch: Partial<Schedules> & { vat: TenancyVatStep[] } }

// Vorschau und Schreibrumpf des Umstiegs ab der Steuerstufe `from`. `null`: Diese Stufe ist nicht umzustellen.
export function planConversion(t: ConvertTenancy, from: string, rateAt: (month: string) => number = standardRateAt): ConvertPlan | null {
  const steps = [...(t.vat ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1))
  const index = steps.findIndex((s) => s.from === from)
  const step = steps[index]
  if (step === undefined || step.treatment !== 'opted' || step.onTop !== 'yes' || step.amountsBasis !== 'gross') return null
  const until = steps[index + 1]?.from ?? null
  const rows: ConvertPlan['rows'] = []
  const patch: ConvertPlan['patch'] = { vat: steps.map((s, i) => (i === index ? { ...s, amountsBasis: 'net' } : s)) }
  for (const component of CONVERT_COMPONENTS) {
    const list = t[component]
    if (list === undefined || list.length === 0) continue
    rows.push(...convertSteps(list, from, rateAt, until).map((r) => ({ ...r, component })))
    // Die Kaltmiete trägt die Art ihrer Stufe (#191) mit; ein Typ je Liste, sonst verlöre der Übersetzer ihn.
    if (component === 'baseRents') patch.baseRents = convertSchedule(t.baseRents, from, rateAt, until)
    else patch[component] = convertSchedule(list, from, rateAt, until)
  }
  return { from, until, rows, patch }
}

// ---------- Netto nur aus dem Umstieg (Durchsicht S1-4) ----------
// Ob die Beträge eines Monats netto erfasst sind, ist eine Tatsache über die gespeicherten Staffeln: Nur der bestätigte
// Umstieg stellt sie um und setzt `amountsBasis: 'net'`. Ein gewöhnliches Speichern übernimmt deshalb je Monat die
// gespeicherte Angabe (`keepAmountsBasis`, Formular), und der Server lehnt ein „netto“ für einen Monat ab, den der Umstieg
// nicht umgestellt hat (`netWithoutConversion`). Am Ende der Option (steuerfrei) rechnet die Angabe nichts; geprüft wird
// dort nur der erste Monat.
const sortSteps = (steps: readonly TenancyVatStep[]): TenancyVatStep[] => [...steps].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
export const amountsBasisAt = (steps: readonly TenancyVatStep[] | undefined, month: string): 'gross' | 'net' => vatStepAt(steps, month)?.amountsBasis ?? 'gross'

// Die neue Staffel mit der gespeicherten Angabe je Monat: Eine Option, die vor den umgestellten Monaten beginnt, wird an
// deren Beginn geteilt (davor brutto, ab dort netto).
export function keepAmountsBasis(stored: readonly TenancyVatStep[] | undefined, next: readonly TenancyVatStep[]): TenancyVatStep[] {
  const steps = sortSteps(next)
  const boundaries = [...new Set((stored ?? []).map((s) => s.from))]
  const out: TenancyVatStep[] = []
  steps.forEach((step, i) => {
    out.push({ ...step, amountsBasis: amountsBasisAt(stored, step.from) })
    if (step.treatment === 'exempt') return
    const end = steps[i + 1]?.from ?? null
    for (const b of boundaries.filter((m) => m > step.from && (end === null || m < end)).sort()) {
      const basis = amountsBasisAt(stored, b)
      if (basis !== out.at(-1)?.amountsBasis) out.push({ ...step, from: b, amountsBasis: basis })
    }
  })
  return out
}

// Die Monate, für die `after` netto sagt, die gespeicherte Staffel `before` aber nicht. Leer: nichts zu beanstanden.
export function netWithoutConversion(before: readonly TenancyVatStep[] | undefined, after: readonly TenancyVatStep[] | undefined): string[] {
  const months = [...new Set([...(before ?? []), ...(after ?? [])].map((s) => s.from))].sort()
  return months.filter((m) => {
    const step = vatStepAt(after, m)
    if (step === null || step.amountsBasis !== 'net') return false
    if (step.treatment === 'exempt' && step.from !== m) return false
    return amountsBasisAt(before, m) !== 'net'
  })
}
