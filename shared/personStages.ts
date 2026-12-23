// Die Personen eines Mietverhältnisses als Stufen „ab Tag“ (#1206). Mit Staffel zählt nur sie; ohne Staffel (nur über die
// Schnittstelle möglich) gilt `persons` ab Einzug, wie in der Abrechnung (`personHistoryOf` in calc.ts). Beide Seiten
// fragen das hier, damit eine Garage und eine Wohnung mit vergessener Fläche überall gleich erkannt werden.
import type { PersonEntry, Tenancy } from './types.ts'

type WithPersons = Partial<Pick<Tenancy, 'start' | 'persons' | 'personHistory'>>

export const personStages = (t: WithPersons & Pick<Tenancy, 'start'>): readonly PersonEntry[] =>
  t.personHistory?.length ? t.personHistory : typeof t.persons === 'number' ? [{ from: t.start, persons: t.persons }] : []

// Ob dort laut Mietverhältnis je jemand wohnt: irgendeine Stufe über 0, auch eine vergangene oder künftige
export const everInhabited = (t: WithPersons): boolean =>
  t.personHistory?.length ? t.personHistory.some((p) => p.persons > 0) : (t.persons ?? 0) > 0
