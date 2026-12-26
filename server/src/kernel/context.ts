// Die Grundlagen einer Abrechnung (Schritt 7 des Umbaus, #1344): Zeitraum, Einheiten, Mietverhältnisse, Personentage und
// Zähler entstehen hier einmal, `computeSettlement` liest daraus. Bindet calc.ts nicht ein.
import { clip as clipSpan, days as spanDays, timeline, union } from '../../../shared/time/span.ts'
import { measure } from '../../../shared/time/measure.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import type { PersonEntry } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import type { SnapshotTenancy } from '../snapshot.ts'

// ---------- Belegung und Personen ----------


// Tage im Zeitraum [from, to], an denen mindestens eines der Mietverhältnisse besteht. Überlappen
// sie sich (ein Auszug nach dem nächsten Einzug), zählt jeder Tag nur einmal; die Lücke dazwischen
// ist der Leerstand (#177).
export function occupiedDays(tenancies: { start: string, end: string | null }[], from: string, to: string): number {
  const within = { from, to }
  return measure('days', union(tenancies.flatMap((t) => clipSpan(tenancySpan(t), within) ?? [])))
}

export function personHistoryOf(tenancy: SnapshotTenancy): PersonEntry[] {
  const h = Array.isArray(tenancy.personHistory) && tenancy.personHistory.length
    ? tenancy.personHistory
    : [{ from: tenancy.start, persons: tenancy.persons ?? 1 }]
  return h.slice().sort((a, b) => compareText(a.from, b.from))
}

// Personentage eines Mietverhältnisses im Zeitraum [from, to] (inklusiv)
export function personDaysInPeriod(tenancy: SnapshotTenancy, from: string, to: string): number {
  const h = personHistoryOf(tenancy)
  const own = clipSpan(tenancySpan(tenancy), { from, to })
  const first = h[0]
  if (own === null || first === undefined) return 0
  // Die erste Stufe gilt ab Einzug, und auch eine spätere zählt nie vor ihm (#1362): Verschiebt sich der Einzug nach
  // hinten, liegen mehrere Stufen davor, und es gilt die letzte. Genau das ist die Zeitleiste über die Tage des
  // Mietverhältnisses im Zeitraum, mit der ersten Stufe als Ausgangswert.
  // Aufeinanderfolgende Stufen mit derselben Zahl sind dabei ein Abschnitt. Mit gebrochenen Personenzahlen kann die letzte
  // Stelle deshalb anders sein als bei der Summe je Stufe (109,5 statt 109,49999999999999); kein Cent hängt daran
  // (personentage-bruch.test.ts, gegen den Kern von 0.29.0).
  let sum = 0
  for (const stage of timeline(own, first.persons, h.slice(1).map((x) => ({ from: x.from, value: x.persons })))) sum += stage.value * spanDays(stage)
  return sum
}

// Personen je Leerstandstag beim Personenschlüssel (#177): Wert und Begründung stehen seit
// Heizung PR 1 im Rechtsregister (`practice.vacancy-persons`, shared/law/practice.ts), verwendet
// über `vacancyPersons` in computeSettlement.

// Aktuelle Personenzahl zu einem Stichtag
export function personsAt(tenancy: SnapshotTenancy, dateIso: string): number {
  const h = personHistoryOf(tenancy)
  let p = h[0]?.persons ?? 0
  for (const e of h) if (e.from <= dateIso) p = e.persons
  return p
}
