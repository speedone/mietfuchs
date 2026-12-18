// Der Abrechnungszeitraum eines Belegs ohne Position (#1029) und die Zeiträume, deren Positionen beim Zuordnen in Frage
// kommen (#1030). Eine Regel für Gruppen, Filter, Zähler, Sprünge und Kandidaten in Eingang und Ordner
// (receipts.ts, belegeView.ts, BelegeEingang.tsx); geprüft in inboxPeriod.test.ts.
//
// Vorher galt das Kalenderjahr am Beleg (`uploads.year`): Beginnen zwei Zeiträume im selben Jahr (Rumpf und neuer
// Rhythmus), stand ein Beleg auf beiden Seiten, und nach einer Auswertung (Jahr = Kalenderjahr der Rechnung) bei Juli bis
// Juni unter dem folgenden Zeitraum. Beim Kalenderobjekt ergibt jede Stufe das Jahr am Beleg, es ändert sich nichts.
import type { PeriodKey, PeriodRules, UploadInfo, UploadLinks } from '../../shared/types.ts'
import { isCalendarRules, periodContaining, periodLabel, parsePeriodKey, periodOfKey, periodsBetween, periodStartingIn, startYearOf } from '../../shared/period.ts'

export type PeriodUpload = Pick<UploadInfo, 'year'> & Partial<Pick<UploadInfo, 'invoiceDate' | 'period' | 'propertyId'>> & {
  assessment?: (Pick<NonNullable<UploadLinks['assessment']>, 'period' | 'periods'>) | null
}

const isDay = (v: string | null | undefined): v is string => v != null && /^\d{4}-\d{2}-\d{2}$/.test(v)

// Was der Beleg selbst über seinen Zeitraum weiß, nach den Regeln `rules` seines Objekts, sonst `null`:
// 1. der Zeitraum, in den seine Auswertung bucht (`UploadLinks.assessment.period`, `bookingPeriod` im Server);
// 2. der beim Ablegen oder am Beleg gewählte (`uploads.period`), solange er im Jahr am Beleg beginnt und der Beleg ein
//    Objekt hat (ohne Objekt gilt er nach keinen Regeln, Durchsicht K2; `propertyId` nicht angegeben zählt als vorhanden).
// Ein Schlüssel, den es nach den Regeln nicht (mehr) gibt (Rhythmus geändert), zählt nicht.
export function knownPeriodKey(rules: PeriodRules, u: PeriodUpload): PeriodKey | null {
  const valid = (k: PeriodKey | null | undefined): k is PeriodKey => k != null && periodOfKey(rules, k) !== null
  const assessed = u.assessment?.period
  if (valid(assessed)) return assessed
  if (u.propertyId === null) return null
  return valid(u.period) && u.year !== null && startYearOf(u.period) === u.year ? u.period : null
}

// Der Zeitraum, aus dem Jahr und Rechnungsdatum am Beleg folgen: der mit dem Rechnungsdatum, wenn es im Jahr am Beleg liegt
// (ein von Hand geändertes Jahr gewinnt, wie `invoiceDayOfAssessment`), sonst der, der im Jahr beginnt (`periodStartingIn`,
// wie die Seite ihr Jahr nennt). `null` ohne Jahr.
export function yearPeriodKey(rules: PeriodRules, u: Pick<UploadInfo, 'year'> & { invoiceDate?: string | null }): PeriodKey | null {
  if (u.year === null) return null
  if (isDay(u.invoiceDate) && Number(u.invoiceDate.slice(0, 4)) === u.year) return periodContaining(rules, u.invoiceDate).key
  return periodStartingIn(rules, u.year).key
}

// Der Zeitraum, unter dem der Beleg im Posteingang steht. `null`: ohne Jahr, er steht in jedem Zeitraum (wie vorher ohne
// Jahr in jedem Jahr), denn er wartet auf genau diese Zuordnung.
export function inboxPeriodKey(rules: PeriodRules, u: PeriodUpload): PeriodKey | null {
  if (u.year === null) return null
  return knownPeriodKey(rules, u) ?? yearPeriodKey(rules, u)
}

// Die Zeiträume, deren Positionen beim Zuordnen in Frage kommen (#1030): die der Auswertung (Zielzeitraum, der gewählte als
// zweites Ziel nach #985 S1, die Zeiträume eines geteilten Leistungszeitraums nach #1027), sonst der Zeitraum im
// Posteingang. Leer ohne Jahr.
export function attachPeriods(rules: PeriodRules, u: PeriodUpload): PeriodKey[] {
  const own = u.year === null ? [] : (u.assessment?.periods ?? []).filter((k) => periodOfKey(rules, k) !== null)
  if (own.length > 0 && u.assessment?.period != null && own.includes(u.assessment.period)) return own
  const key = inboxPeriodKey(rules, u)
  return key === null ? [] : [key]
}

// Die Auswahl „Zeitraum“ an einem Beleg ohne Position bei abweichendem Rhythmus (#1029): die Zeiträume, die in einem der
// Jahre `years` beginnen, dazu der gespeicherte (`keep`), der neueste zuerst; Bezeichnung wie die Seitenleiste. Beim
// Kalenderobjekt `null`: Dann bleibt es bei der Auswahl „Jahr“.
export function inboxPeriodOptions(rules: PeriodRules, years: readonly number[], keep: PeriodKey | null): { value: PeriodKey; label: string }[] | null {
  if (isCalendarRules(rules)) return null
  const all = [...years, ...(keep === null ? [] : [startYearOf(keep)])]
  if (all.length === 0) return []
  const wanted = new Set(all)
  const periods = periodsBetween(rules, `${Math.min(...all)}-01-01`, `${Math.max(...all)}-12-31`)
    .filter((p) => wanted.has(startYearOf(p.key)))
  const options = periods.map((p) => ({ value: p.key, label: inboxPeriodLabel(rules, p.key) }))
  if (keep !== null && !options.some((o) => o.value === keep)) options.push({ value: keep, label: keep })
  return options.sort((a, b) => (a.value < b.value ? 1 : a.value > b.value ? -1 : 0))
}

// Ein Zeitraum in Worten wie in der Seitenleiste, ein Rumpf mit „(Rumpf)“ (Auswahl am Beleg, Sprung nach anderswo).
export function inboxPeriodLabel(rules: PeriodRules, key: PeriodKey): string {
  const p = periodOfKey(rules, key)
  if (p === null) return key
  return p.short ? `${periodLabel(p)} (Rumpf)` : periodLabel(p)
}

// Der Wert der Auswahl beim Wechsel des Objekts im Entwurf: ein Zeitraum bei abweichendem Rhythmus, sonst die Jahreszahl,
// so dass das Feld nie einen Wert zeigt, den es nicht anbietet. `value` ist eine Jahreszahl, ein Schlüssel oder leer.
export function placementValueFor(rules: PeriodRules, value: string): string {
  if (value === '') return ''
  const year = Number(value.slice(0, 4))
  if (isCalendarRules(rules)) return String(year)
  const key = parsePeriodKey(value)
  if (key !== null && periodOfKey(rules, key) !== null && startYearOf(key) === year) return key
  return periodStartingIn(rules, year).key
}
