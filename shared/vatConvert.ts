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
import type { LandlordVatStep, MonthVat, RentEntry, PrepaymentEntry, Tenancy, TenancyVatStep, VatFallback } from './types.ts'
import { coversDate, valueAt } from './law/register.ts'
import { ustgStandardRate } from './law/ustg.ts'
import { landlordStatusAt, vatStepAt, vatTreatmentAt } from './vat.ts'
import { kindAt, kindChangesOf, type KindUnit } from './unitKind.ts'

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

// Umgestellt wird nur, wo die Option im Monat gilt (Durchsicht S1-4): `vatTreatmentAt` mit der Art der Einheit, dem
// Status des Vermieters und der Antwort des Jahres. Ein Monat ohne Umsatzsteuer (Status fehlt, Kleinunternehmer, keine
// Gewerbeeinheit, Antwort „Nein oder weiß nicht“) behält seine Beträge; die Vorschau nennt ihn mit Grund (`skipped`).
// Umgestellt wird der erste zusammenhängende Abschnitt mit Umsatzsteuer; die Steuerstufe wird an seinen Grenzen geteilt,
// danach steht wieder eine Stufe mit brutto erfassten Beträgen, die sich später eigens umstellen lässt.
export type ConvertContext = {
  treatmentAt: (month: string) => MonthVat
  // Ab diesem Monat ändert sich die Behandlung nicht mehr (letzte Stufe, letzter Status, letzte Antwort, letzter Umbau).
  horizon: string
}
export type SkippedRange = { from: string; until: string | null; reason: VatFallback | 'separate' | null }
export type ConvertPlan = {
  from: string; until: string | null; rows: (ConvertedStep & { component: ConvertComponent })[]; skipped: SkippedRange[]
  patch: Partial<Schedules> & { vat: TenancyVatStep[] }
}
export type ConvertRefusal = { refused: true; skipped: SkippedRange[] }

const nextMonth = (month: string): string => {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Die Behandlung je Monat für ein Mietverhältnis: Art der Einheit am Ersten (auch über die Wohnung eines Zimmers) und der
// Status, der für das Objekt gilt (`ownVatEntity` am Objekt, sonst die Einstellungen), wie im Schnappschuss.
export function conversionContext(
  t: Pick<Tenancy, 'vat' | 'vatConfirmations'>, unit: KindUnit | undefined, parent: KindUnit | undefined, statusSteps: readonly LandlordVatStep[] | undefined,
): ConvertContext {
  const changes = [
    ...(t.vat ?? []).map((s) => s.from),
    ...(statusSteps ?? []).map((s) => s.from.slice(0, 7)),
    ...(t.vatConfirmations ?? []).flatMap((c) => [`${c.year}-01`, `${c.year + 1}-01`]),
    ...[unit, parent].flatMap((u) => (u === undefined ? [] : kindChangesOf(u).map((c) => nextMonth(c.from.slice(0, 7))))),
  ].sort()
  return {
    treatmentAt: (month) => vatTreatmentAt(t, unit ? kindAt(unit, `${month}-01`, parent) : null, landlordStatusAt(statusSteps, `${month}-01`), month),
    horizon: changes.at(-1) ?? '0000-01',
  }
}

// Monate gleicher Art zusammengefasst: [Beginn, Ende) mit dem Grund, warum dort nicht umgestellt wird. Ein Monat mit
// Umsatzsteuer nach einer Lücke heißt `separate`: Er wird in einem eigenen Schritt umgestellt.
function rangesOf(months: readonly MonthVat[], end: string | null): SkippedRange[] {
  const out: SkippedRange[] = []
  for (const m of months) {
    const reason = m.taxable ? 'separate' : m.fallback
    const last = out.at(-1)
    if (last !== undefined && last.reason === reason) continue
    if (last !== undefined) last.until = m.month
    out.push({ from: m.month, until: null, reason })
  }
  const last = out.at(-1)
  if (last !== undefined) last.until = end
  return out
}

// Vorschau und Schreibrumpf des Umstiegs ab der Steuerstufe `from`. `null`: Diese Stufe ist nicht umzustellen;
// `refused`: In keinem ihrer Monate gilt die Option.
export function planConversion(t: ConvertTenancy, from: string, ctx: ConvertContext, rateAt: (month: string) => number = standardRateAt): ConvertPlan | ConvertRefusal | null {
  const steps = [...(t.vat ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1))
  const index = steps.findIndex((s) => s.from === from)
  const step = steps[index]
  if (step === undefined || step.treatment !== 'opted' || step.onTop !== 'yes' || step.amountsBasis !== 'gross') return null
  const stepUntil = steps[index + 1]?.from ?? null
  // Die Monate der Stufe bis zum Horizont; danach ändert sich nichts mehr.
  const months: MonthVat[] = []
  for (let m = from; stepUntil === null ? m <= (ctx.horizon > from ? ctx.horizon : from) : m < stepUntil; m = nextMonth(m)) months.push(ctx.treatmentAt(m))
  const start = months.findIndex((m) => m.taxable)
  if (start < 0) return { refused: true, skipped: rangesOf(months, stepUntil) }
  const stopIndex = months.findIndex((m, i) => i > start && !m.taxable)
  const begin = months[start]?.month ?? from
  const until = stopIndex < 0 ? stepUntil : months[stopIndex]?.month ?? stepUntil
  const skipped = [
    ...rangesOf(months.slice(0, start), begin),
    ...(stopIndex < 0 ? [] : rangesOf(months.slice(stopIndex), stepUntil)),
  ]
  const vat = steps.flatMap((s, i): TenancyVatStep[] => {
    if (i !== index) return [s]
    return [
      ...(begin > from ? [s] : []),
      { ...s, from: begin, amountsBasis: 'net' },
      ...(until !== null && until !== stepUntil ? [{ ...s, from: until }] : []),
    ]
  })
  const rows: ConvertPlan['rows'] = []
  const patch: ConvertPlan['patch'] = { vat }
  for (const component of CONVERT_COMPONENTS) {
    const list = t[component]
    if (list === undefined || list.length === 0) continue
    rows.push(...convertSteps(list, begin, rateAt, until).map((r) => ({ ...r, component })))
    // Die Kaltmiete trägt die Art ihrer Stufe (#191) mit; ein Typ je Liste, sonst verlöre der Übersetzer ihn.
    if (component === 'baseRents') patch.baseRents = convertSchedule(t.baseRents, begin, rateAt, until)
    else patch[component] = convertSchedule(list, begin, rateAt, until)
  }
  return { from: begin, until, rows, skipped, patch }
}

// Warum in einem Abschnitt nichts umgestellt wird; für die Vorschau und die Antwort 409.
export function skippedReason(reason: SkippedRange['reason']): string {
  switch (reason) {
    case 'status-missing': return 'für diese Monate ist bei Ihnen kein Status zur Umsatzsteuer eingetragen'
    case 'option-small-business': return 'Sie sind in diesen Monaten als Kleinunternehmer eingetragen (§ 19 UStG)'
    case 'option-on-home': return 'die Einheit ist in diesen Monaten nicht als Gewerbe eingetragen'
    case 'option-refused': return 'der Mieter nutzt die Räume in diesem Jahr laut Ihrer Antwort nicht nur für Umsätze mit Vorsteuerabzug (§ 9 Abs. 2 UStG)'
    case 'option-partial': return 'eine Option nur für einen Teil der Räume rechnet Mietfuchs noch nicht'
    case 'before-register': return 'für Monate vor 2007 kennt Mietfuchs keinen Steuersatz'
    case 'separate': return 'nach einer Lücke stellen Sie diese Monate in einem eigenen Schritt um'
    case null: return 'in diesen Monaten fällt keine Umsatzsteuer an'
  }
}

// ---------- Netto nur aus dem Umstieg (Durchsicht S1-4) ----------
// Ob die Beträge eines Monats netto erfasst sind, ist eine Tatsache über die gespeicherten Staffeln: Nur der bestätigte
// Umstieg stellt sie um und setzt `amountsBasis: 'net'`. Ein gewöhnliches Speichern übernimmt deshalb je Monat die
// gespeicherte Angabe (`keepAmountsBasis`, Formular), und der Server lehnt ein „netto“ für einen Monat ab, den der Umstieg
// nicht umgestellt hat (`netWithoutConversion`). Am Ende der Option (steuerfrei) rechnet die Angabe nichts; geprüft wird
// dort nur der erste Monat.
const sortSteps = (steps: readonly TenancyVatStep[]): TenancyVatStep[] => [...steps].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
export const amountsBasisAt = (steps: readonly TenancyVatStep[] | undefined, month: string): 'gross' | 'net' => vatStepAt(steps, month)?.amountsBasis ?? 'gross'
// Ob auf die Beträge des Monats laut Staffel Umsatzsteuer hinzukommt: netto erfasst und „zuzüglich“, nicht am Ende der
// Option (dort rechnet `amountsBasis` nichts, der Betrag gilt, wie er steht). Für die Übernahme eines angekündigten
// Betrags in die Staffel (Durchsicht Geld S1-5, M1); Rückfälle des Status sieht diese Regel nicht, sie sperrt dann eher.
export const chargedBasisAt = (steps: readonly TenancyVatStep[] | undefined, month: string): 'gross' | 'net' => {
  const step = vatStepAt(steps, month)
  return step !== null && step.treatment !== 'exempt' && step.onTop === 'yes' && step.amountsBasis === 'net' ? 'net' : 'gross'
}

// Die neue Staffel mit der gespeicherten Angabe je Monat: Eine Option, die vor den umgestellten Monaten beginnt, wird an
// deren Beginn geteilt (davor brutto, ab dort netto). **Auch das Ende der Option** (steuerfrei) wird an jeder Grenze
// geteilt (S1-5, Lücke aus S1-4): Wird das Ende vorgezogen, bleibt so festgehalten, ab wann die Staffel wieder brutto
// ist; entfernt der Vermieter das Ende später, beginnt dort eine Stufe „brutto“, und das Soll legt keine Steuer auf
// brutto erfasste Beträge.
export function keepAmountsBasis(stored: readonly TenancyVatStep[] | undefined, next: readonly TenancyVatStep[]): TenancyVatStep[] {
  const steps = sortSteps(next)
  const boundaries = [...new Set((stored ?? []).map((s) => s.from))]
  const out: TenancyVatStep[] = []
  steps.forEach((step, i) => {
    out.push({ ...step, amountsBasis: amountsBasisAt(stored, step.from) })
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
