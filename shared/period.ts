// Abrechnungszeiträume (#208), berechnet aus Beginnmonat und Wechseln, nie gespeichert.
//
// Ein Objekt rechnet im Kalenderjahr ab oder in einem eigenen Rhythmus, etwa Mai bis April wie
// sein Messdienst. Wechselt der Rhythmus, endet der letzte Zeitraum des alten am Tag vor dem
// Wechsel (Rumpfzeitraum). So sind die Zeiträume lückenlos, überschneidungsfrei und nie länger als
// zwölf Monate, und zwar aus der Konstruktion und nicht aus einer Prüfung. Eine Tabelle mit einer
// Zeile je Zeitraum müsste jedes Jahr fortgeschrieben werden, und jede Zeile könnte eine Lücke
// erzeugen.
//
// Server und Oberfläche rechnen mit dieser Datei, deshalb liegt sie in shared/ (ein Laufzeitanteil
// wie heating.ts und glossary.ts). Sie hängt an keiner Uhr und an keiner Locale.

import { isCalendarDay, isCalendarMonth } from './calendarDay.ts'
import { looseDayNumber, UnreadableDate } from './time/day.ts'
import { firstDay, lastDay, monthAt, monthNumber } from './time/month.ts'
import type { BillingPeriod, PeriodKey, PeriodRules, SettlementPeriod } from './types.ts'
import { eventPeriodEnd, valueAt } from './law/register.ts'
import { bgbDeadlineMonths, bgbMaxPeriodMonths, bgbObjectionMonths } from './law/bgb-betrkv.ts'
import { practiceObjectionEndOfMonth } from './law/practice.ts'

export const CALENDAR_RULES: PeriodRules = { startMonth: 1, changes: [] }


const KEY = /^\d{4}-(0[1-9]|1[0-2])$/
const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

// Monate als fortlaufende Zahl (`monthNumber` aus shared/time): „zwölf Monate später“ ist dann + 12.
//
// **Die Meldung nennt den Wert, wie er hereinkam.** Wer mit einem Jahr oder Text fragt, aus dem kein Zeitraum wird,
// bekommt den Satz von `periodKey` mit genau diesem Wert („20260-01“, „2025-1-5“), nie mit einer Zwischengröße der
// Rechnung („NaN“). Deshalb wird am Eingang geprüft (`januaryOf`, `asked`), nicht erst beim Schreiben des Schlüssels.
const notKey = (text: string): Error => new Error(`„${text}“ ist kein Zeitraumschlüssel (JJJJ-MM).`)
// Der Januar eines Jahres. Ein Jahr als Text aus Ziffern zählt wie bisher als Zahl; alles andere als eine ganze Zahl
// von 0 bis 9999 ist kein Jahr eines Zeitraums.
function januaryOf(year: number): number {
  const y = year === undefined ? NaN : Number(year)
  if (!Number.isInteger(y) || y < 0 || y > 9999) throw notKey(`${String(year).padStart(4, '0')}-01`)
  return monthNumber(`${String(y).padStart(4, '0')}-01`)
}
// Für die Eingänge, die genau einen Zeitraum liefern: Führt die Rechnung aus den Jahren 0000 bis 9999 hinaus, ist es
// derselbe Satz mit dem gefragten Wert, nicht die Meldung der Zeitlogik.
function asked<T>(incoming: string, run: (index: number) => T): T {
  const index = indexOfDate(incoming)
  if (Number.isNaN(index)) throw notKey(incoming)
  try {
    return run(index)
  } catch (e) {
    throw e instanceof UnreadableDate ? notKey(incoming) : e
  }
}
const monthOfYear = (index: number): number => Number(monthAt(index).slice(5, 7))
const firstOf = (index: number): string => firstDay(monthAt(index))
const lastOf = (index: number): string => lastDay(monthAt(index))
// Der Monat eines Tages oder Schlüssels, aus dem Text: Der 30.02. eines alten Bestands bleibt im Februar. Ein Text ohne
// lesbaren Monat ist `NaN`: `periodsBetween` und `periodMonths` ergeben dann wie bisher nichts (ein Leistungszeitraum
// aus einem alten Bestand, ein leeres Jahr), `periodContaining` scheitert mit dem Satz von `periodKey` (`asked`).
const indexOfDate = (date: string): number => (isCalendarMonth(date.slice(0, 7)) ? monthNumber(date.slice(0, 7)) : NaN)
const germanDate = (date: string): string => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`

// Die beiden einzigen Stellen, an denen aus Text ein Schlüssel wird.
export function parsePeriodKey(value: unknown): PeriodKey | null {
  return typeof value === 'string' && KEY.test(value) ? (value as PeriodKey) : null
}
export function periodKey(text: string): PeriodKey {
  const key = parsePeriodKey(text)
  if (key === null) throw notKey(text)
  return key
}

const keyOf = (index: number): PeriodKey => periodKey(monthAt(index))

// Der Zeitraum eines Kalenderjahres beginnt im Januar.
export const calendarPeriod = (year: number): PeriodKey => keyOf(januaryOf(year))
// Das Kalenderjahr, in dem ein Zeitraum beginnt.
export const startYearOf = (key: PeriodKey): number => Number(key.slice(0, 4))

export const isCalendarRules = (rules: PeriodRules): boolean => rules.startMonth === 1 && rules.changes.length === 0
// Der Rhythmus eines Objekts. Fehlt die Angabe (ein Objekt aus einem Tab von vor dem Update, ein
// Test), gilt das Kalenderjahr.
export const rulesOf = (property?: { periodRules?: PeriodRules } | null): PeriodRules => property?.periodRules ?? CALENDAR_RULES

// ---------- Der Rhythmus als Folge von Abschnitten ----------

// Bis zum ersten Wechsel gilt der Beginnmonat, ab jedem Wechsel dessen Monat. Ungültige Wechsel
// fallen weg; die Datenbank lässt sie gar nicht erst zu (Prüfbedingung), verlassen wird sich darauf
// nicht.
type Rhythm = { initial: number; changes: number[] }

function rhythmOf(rules: PeriodRules): Rhythm {
  if (!Number.isInteger(rules.startMonth) || rules.startMonth < 1 || rules.startMonth > 12) {
    throw new Error(`Beginnmonat ${rules.startMonth} liegt nicht zwischen 1 und 12.`)
  }
  const changes = new Set<number>()
  for (const change of rules.changes) {
    const key = parsePeriodKey(change)
    if (key !== null) changes.add(indexOfDate(key))
  }
  return { initial: rules.startMonth, changes: [...changes].sort((a, b) => a - b) }
}

// Der Monat, in dem die Zeiträume am Monat `index` beginnen (1..12). Die 12 in `startOf` ist die
// Zahl der Monate eines Jahres, kein Rechtswert: Der Rhythmus wiederholt sich jährlich.
function anchorAt(r: Rhythm, index: number): number {
  let anchor = r.initial
  for (const change of r.changes) if (change <= index) anchor = monthOfYear(change)
  return anchor
}

// Der Beginn des Zeitraums, der den Monat `index` enthält. Ein Wechsel beginnt in seinem eigenen
// Monat, also im Takt seines Abschnitts; der gesuchte Beginn liegt deshalb nie vor ihm.
function startOf(r: Rhythm, index: number): number {
  const anchor = anchorAt(r, index)
  return index - ((((index - (anchor - 1)) % 12) + 12) % 12)
}

// § 556 Abs. 3 BGB aus dem Rechtsregister (#208, Entwurf 4.3), Zeitregel `periodStart`: es gilt die
// Fassung am Beginn des Zeitraums.
const maxPeriodMonths = (start: number): number => valueAt(bgbMaxPeriodMonths, firstOf(start))

// Der Beginn des nächsten Zeitraums: zwölf Monate später, außer ein Wechsel kommt früher.
function nextStart(r: Rhythm, start: number): number {
  let next = start + maxPeriodMonths(start)
  for (const change of r.changes) if (change > start && change < next) next = change
  return next
}

function periodAt(r: Rhythm, start: number): BillingPeriod {
  const next = nextStart(r, start)
  return { key: keyOf(start), from: firstOf(start), to: lastOf(next - 1), short: next - start < maxPeriodMonths(start) }
}

// ---------- Zeiträume ----------

export function periodContaining(rules: PeriodRules, date: string): BillingPeriod {
  const r = rhythmOf(rules)
  return asked(date, (index) => periodAt(r, startOf(r, index)))
}

// `null`, wenn in diesem Monat kein Zeitraum beginnt.
export function periodOfKey(rules: PeriodRules, key: PeriodKey): BillingPeriod | null {
  const r = rhythmOf(rules)
  const index = indexOfDate(key)
  return startOf(r, index) === index ? periodAt(r, index) : null
}

// Alle Zeiträume, die die Spanne [from, to] berühren, in ihrer Reihenfolge.
export function periodsBetween(rules: PeriodRules, from: string, to: string): BillingPeriod[] {
  const r = rhythmOf(rules)
  const end = indexOfDate(to)
  const result: BillingPeriod[] = []
  try {
    for (let start = startOf(r, indexOfDate(from)); start <= end; start = nextStart(r, start)) result.push(periodAt(r, start))
  } catch (e) {
    // Führt die Rechnung aus den Jahren 0000 bis 9999 hinaus, der Satz mit dem gefragten Wert wie in `asked`: Der erste
    // Zeitraum liegt am Beginn der Spanne (vor dem Jahr 0000), jeder weitere an ihrem Ende (nach 9999). Ein Text ohne
    // lesbaren Monat kommt hier nicht an, mit ihm läuft die Schleife nicht.
    throw e instanceof UnreadableDate ? notKey(result.length === 0 ? from : to) : e
  }
  return result
}

// Der Zeitraum, den eine Jahreszahl der Oberfläche meint (#985): der erste, der in diesem Kalenderjahr beginnt, so wie die
// Seitenleiste das Jahr eines Zeitraums nennt (`startYearOf`) und Belege im Eingang danach ablegt. Beginnt keiner darin
// (nur bei einem Rhythmus, den es nicht gibt), der Zeitraum mit dem 1. Januar. **Die eine Stelle für „Jahr der Seite →
// Zeitraum“**: gewählter Zeitraum einer Auswertung (db/assessments.ts), Sprünge und Mappen im Eingang und Ordner. Nicht
// zu verwechseln mit `periodForYear` (größte Überschneidung eines Kalenderjahres, für das Jahr aus einem Beleg).
export function periodStartingIn(rules: PeriodRules, year: number): BillingPeriod {
  const first = `${year}-01-01`
  return periodsBetween(rules, first, `${year}-12-31`).find((p) => p.from.startsWith(`${year}-`)) ?? periodContaining(rules, first)
}

// Der eine Abrechnungszeitraum, in dem ein Leistungszeitraum ganz liegt (#983); reicht er über mehrere, ist er kein
// gültiges Datum oder endet er vor dem Beginn, keiner. **Die eine Stelle für die Frage „wohin gehört diese Leistung“**:
// Belegbuchung (`bookingPeriod`), Speichern einer Position (repository.ts) und Formular fragen hier.
export function periodOfService(rules: PeriodRules, from: string | null | undefined, to: string | null | undefined): BillingPeriod | null {
  const touched = periodsOfService(rules, from, to)
  return touched.length === 1 ? touched[0] ?? null : null
}

// Alle Abrechnungszeiträume, die ein Leistungszeitraum berührt (#1027), der Reihe nach; ohne gültigen Leistungszeitraum
// keiner. Reicht er über mehrere, teilt das Buchen aus dem Eingang ihn nach Tagen wie das Formular (serviceSplit.ts).
export function periodsOfService(rules: PeriodRules, from: string | null | undefined, to: string | null | undefined): BillingPeriod[] {
  if (!isCalendarDay(from) || !isCalendarDay(to) || from > to) return []
  return periodsBetween(rules, from, to)
}

// Die Rückfrage, wenn eine Position in einem Zeitraum stehen soll, ihr Leistungszeitraum aber ganz in einem anderen liegt
// (#983). Ein Satz für Server (409 `question: 'servicePeriod'`) und Formular.
export function servicePeriodQuestion(description: string, from: string, to: string, home: BillingPeriod, chosen: BillingPeriod): string {
  return `Der Leistungszeitraum ${formatDayRange(from, to)} von „${description}“ liegt ganz im Abrechnungszeitraum ${periodLabel(home)}, ` +
    `gespeichert werden soll die Position in ${periodLabel(chosen)}. Kosten gehören in den Zeitraum, in dem die Leistung erbracht wurde; ` +
    `in ${periodLabel(chosen)} verteilt, fehlen sie in ${periodLabel(home)}.`
}

export function previousPeriod(rules: PeriodRules, period: BillingPeriod): BillingPeriod {
  const r = rhythmOf(rules)
  return asked(period.key, (index) => periodAt(r, startOf(r, index - 1)))
}

// #1050: der Zeitraum nach `period`, nach demselben Rhythmus (über einen Wechsel hinweg der Rumpf).
export function nextPeriod(rules: PeriodRules, period: BillingPeriod): BillingPeriod {
  const r = rhythmOf(rules)
  return asked(period.key, (index) => periodAt(r, nextStart(r, index)))
}

export const calendarYearPeriod = (year: number): BillingPeriod => periodAt(rhythmOf(CALENDAR_RULES), januaryOf(year))

// „2025“ für ein Kalenderjahr, „2025/2026“ für zwölf Monate über den Jahreswechsel, sonst die
// Grenzen des Rumpfs („01.01.–30.04.2025“, über den Jahreswechsel „01.11.2025–30.04.2026“).
export function periodLabel(p: BillingPeriod): string {
  const fromYear = p.from.slice(0, 4)
  const toYear = p.to.slice(0, 4)
  if (!p.short) return p.from.slice(5) === '01-01' ? fromYear : `${fromYear}/${toYear}`
  return fromYear === toYear ? `${p.from.slice(8, 10)}.${p.from.slice(5, 7)}.–${germanDate(p.to)}` : `${germanDate(p.from)}–${germanDate(p.to)}`
}

export const settlementPeriod = (p: BillingPeriod): SettlementPeriod => ({ ...p, label: periodLabel(p) })

// § 556 Abs. 3 S. 2 BGB: Die Abrechnung muss spätestens bis zum Ablauf des zwölften Monats nach
// Ende des Abrechnungszeitraums zugehen. Ein Zeitraum endet immer an einem Monatsende, die Frist
// also am Ende desselben Monats im Folgejahr. `months` reicht die Berechnung aus dem Rechtsregister
// herein, damit der Wert in `legalBasis.values` einfriert; ohne ihn gilt die Fassung am Beginn des
// Zeitraums (`bgb.deadline-months`, #208).
export function settlementDeadline(p: Pick<BillingPeriod, 'from' | 'to'>, months: number = valueAt(bgbDeadlineMonths, p.from)): string {
  // Ein Ende ohne lesbaren Monat hat keine Frist: Zurück kommt es selbst, wie es hereinkam.
  const index = indexOfDate(p.to)
  return Number.isNaN(index) ? p.to : lastOf(index + months)
}

// § 556 Abs. 3 Satz 5 BGB (#190): Einwendungen gegen die Abrechnung bis zum Ablauf des zwölften Monats nach Zugang.
// Den Zugang kennt Mietfuchs nicht; gerechnet wird ab dem Versanddatum, das nie nach dem Zugang liegt. Das Ende ist der
// Tag gleicher Zahl (§ 188 Abs. 2 und 3 BGB) oder, nach `practice.objection-end-of-month`, der Monatsletzte, das
// spätere der beiden, weil der Vermieter sich auf den Ablauf verlässt. Ohne Verschiebung nach § 193 BGB; die Oberfläche
// sagt, dass sich das Ende dadurch und durch einen späteren Zugang nach hinten verschieben kann. Ob eine Einwendung verspätet
// ist, rechnet mit der Verschiebung (`objectionLastDay` in shared/objection.ts).
export function objectionDeadline(sentAt: string): string {
  const end = eventPeriodEnd(sentAt, valueAt(bgbObjectionMonths, sentAt))
  return valueAt(practiceObjectionEndOfMonth, sentAt) ? lastOf(indexOfDate(end)) : end
}

export function periodDays(p: Pick<BillingPeriod, 'from' | 'to'>): number {
  // Keine Zahl (`NaN`) bei einem unlesbaren Tag, wie bisher; die Listen fragen auch mit gespeicherten Zeiträumen.
  return looseDayNumber(p.to) - looseDayNumber(p.from) + 1
}

// Die Monate eines Zeitraums als 'JJJJ-MM', aufsteigend.
export function periodMonths(p: Pick<BillingPeriod, 'from' | 'to'>): string[] {
  const months: string[] = []
  for (let i = indexOfDate(p.from); i <= indexOfDate(p.to); i++) months.push(monthAt(i))
  return months
}

// ---------- Ein Zeitraum und sein Vorzeitraum ----------

// Ob sich die Summen zweier Zeiträume vergleichen lassen (#1147): gleich lang **und** im selben Monat begonnen. Zwei halbe Jahre
// nach einer Umstellung sind gleich lang, stellten aber Winter neben Sommer („-57 %“ Wärme). `null`: vergleichbar.
export type PeriodMismatch = 'length' | 'startMonth'
export function periodMismatch(a: Pick<BillingPeriod, 'from' | 'to'>, b: Pick<BillingPeriod, 'from' | 'to'>): PeriodMismatch | null {
  if (periodMonths(a).length !== periodMonths(b).length) return 'length'
  return a.from.slice(5, 7) === b.from.slice(5, 7) ? null : 'startMonth'
}

// Was der Vergleich mit dem Vorzeitraum braucht (gemerkter Schlüssel, Doppelungen, #141): beide
// Schlüssel, ihre Bezeichnungen und die Kalenderjahre des Beginns für Beschreibungen wie
// „Grundsteuer 2025“.
// `mismatch`: warum sich die Beträge beider nicht vergleichen lassen, sonst `null`.
export type PeriodContext = { key: PeriodKey; previous: PeriodKey; label: string; previousLabel: string; year: number; previousYear: number; mismatch: PeriodMismatch | null }

export function contextOf(p: BillingPeriod, previous: BillingPeriod): PeriodContext {
  return { key: p.key, previous: previous.key, label: periodLabel(p), previousLabel: periodLabel(previous), year: startYearOf(p.key), previousYear: startYearOf(previous.key), mismatch: periodMismatch(previous, p) }
}

export const periodContext = (rules: PeriodRules, p: BillingPeriod): PeriodContext => contextOf(p, previousPeriod(rules, p))

export const calendarContext = (year: number): PeriodContext => periodContext(CALENDAR_RULES, calendarYearPeriod(year))

// ---------- Der Zeitraum einer Anfrage ----------

export type PeriodResolution = { period: BillingPeriod } | { status: 400 | 404; error: string }

const orList = (items: string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} oder ${items[items.length - 1] ?? ''}`

// `JJJJ-MM`, oder die nackte Jahreszahl **nur bei einem reinen Kalenderobjekt** (G-C6). Sonst nennt
// die Ablehnung, was gemeint sein könnte: Ein Tab von vor einem Wechsel bekäme sonst still den
// Rumpf, der zufällig im Januar beginnt.
// Bezeichnung und Schlüssel: „2024 (2024-01)“. Die Bezeichnung allein reicht nicht, denn ein
// Zeitraum vor einem Wechsel heißt wie die Jahreszahl, die gerade abgelehnt wird (Durchsicht von
// #222, M4); die Route erwartet den Schlüssel.
const labelWithKey = (p: BillingPeriod): string => `${periodLabel(p)} (${p.key})`

export function resolvePeriodParam(rules: PeriodRules, text: string): PeriodResolution {
  if (/^\d{4}$/.test(text)) {
    if (isCalendarRules(rules)) return { period: calendarYearPeriod(Number(text)) }
    const starting = periodsBetween(rules, `${text}-01-01`, `${text}-12-31`).filter((p) => p.from.startsWith(`${text}-`)).map(labelWithKey)
    return { status: 404, error: `Den Zeitraum ${text} gibt es für dieses Objekt nicht; meinen Sie ${orList(starting)}?` }
  }
  const key = parsePeriodKey(text)
  if (key === null) return { status: 400, error: 'Ungültiger Zeitraum: erwartet wird der Monat des Beginns als JJJJ-MM, etwa 2025-05.' }
  const period = periodOfKey(rules, key)
  if (period) return { period }
  const month = MONTH_NAMES[Number(key.slice(5, 7)) - 1] ?? key.slice(5, 7)
  return {
    status: 404,
    error: `Einen Abrechnungszeitraum, der im ${month} ${key.slice(0, 4)} beginnt, gibt es für dieses Objekt nicht; meinen Sie ${labelWithKey(periodContaining(rules, `${key}-01`))}?`,
  }
}

// Reicht ein Zeitraum über zwei Kalenderjahre? Dann ist das Jahr der Zahlung einer Position Pflicht
// (#208, Entwurf 3.10), und die Steuer schöpft aus zwei Abrechnungen.
export const spansTwoYears = (p: Pick<BillingPeriod, 'from' | 'to'>): boolean => p.from.slice(0, 4) !== p.to.slice(0, 4)

// Eine Tagesspanne in Worten: „01.01.–30.04.2025“, über den Jahreswechsel „01.11.2025–30.04.2026“,
// ein einzelner Tag „15.03.2025“. Für Leistungszeiträume und Anteile; einen Abrechnungszeitraum
// bezeichnet `periodLabel`.
export function formatDayRange(from: string, to: string): string {
  if (from === to) return germanDate(from)
  return from.slice(0, 4) === to.slice(0, 4) ? `${from.slice(8, 10)}.${from.slice(5, 7)}.–${germanDate(to)}` : `${germanDate(from)}–${germanDate(to)}`
}

// Das Jahr der Zahlung einer Rechnung zu einem Zeitraum über zwei Kalenderjahre (Entwurf 3.10,
// Durchsicht von #231): das Jahr des Rechnungsdatums, sonst die Vorgabe des Aufrufers, sonst das Jahr
// des Endes (eine Messdienstabrechnung 2025/2026 wird typischerweise 2026 bezahlt); immer geklemmt in
// die Spanne, die repository.ts annimmt, vom ersten Jahr bis ein Jahr nach dem Ende. `clamped` sagt,
// ob der gewählte Wert außerhalb lag. Eine Regel für Formular, Belegbuchung und Repository.
export function paymentYear(span: Pick<BillingPeriod, 'from' | 'to'>, invoiceDate: string | null | undefined, fallbackYear?: number): { year: number, clamped: boolean } {
  const first = Number(span.from.slice(0, 4))
  const last = Number(span.to.slice(0, 4)) + 1
  const fromInvoice = invoiceDate && /^\d{4}/.test(invoiceDate) ? Number(invoiceDate.slice(0, 4)) : undefined
  const wanted = fromInvoice ?? fallbackYear ?? Number(span.to.slice(0, 4))
  const year = Math.min(last, Math.max(first, wanted))
  return { year, clamped: year !== wanted }
}
