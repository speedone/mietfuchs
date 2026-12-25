// Die Art einer Einheit als Staffel „ab Tag“ (Umsatzsteuer Stufe 1, #316, #697; Spezifikation
// docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, Abschnitt 4 „An der Einheit“ und 5.2). **Die eine Stelle für
// „Art am Tag t“**: Abrechnung, Fristen, Anschreiben und Oberfläche fragen nur diese Funktionen.
//
// Die erste Stufe ist `Unit.kind`, jeder Eintrag in `kindChanges` gilt ab seinem Tag (Umbau). Keine Voreinstellung, auch
// nicht bei neuen Einheiten: `null` heißt „nicht gewählt“, und dafür gilt die Vermutung von #135 unverändert
// (`isGarageLike` in calc.ts, `outsideHeating`). Mit gewählter Art entscheidet nur noch die Art. Ein Zimmer einer Wohnung
// (#573) hat die Art der Wohnung (Spezifikation 7, Stelle 50).

import { dayOf, looseDayNumber } from './time/day.ts'
import { isCalendarDay } from './calendarDay.ts'
import type { Unit, UnitKind, UnitKindChange } from './types.ts'

export const UNIT_KINDS: readonly UnitKind[] = ['wohnung', 'gewerbe', 'stellplatz', 'lager']

// Die Antworten auf „Was ist diese Einheit?“ (Spezifikation 4).
export const UNIT_KIND_LABELS: Record<UnitKind, string> = {
  wohnung: 'Wohnung',
  gewerbe: 'Gewerbe (Laden, Praxis, Büro)',
  stellplatz: 'Stellplatz oder Garage',
  lager: 'Lager oder Keller',
}

// Das Wort für die Einheit in Betreff und Kopf der Abrechnung (Praxistest 0.22): Ein Laden heißt dort nicht „Wohnung“.
// Ohne gewählte Art „Wohnung“ wie bisher.
export const UNIT_KIND_NOUNS: Record<UnitKind, string> = {
  wohnung: 'Wohnung',
  gewerbe: 'Gewerbeeinheit',
  stellplatz: 'Stellplatz',
  lager: 'Lager',
}
export const unitNounOf = (kind: UnitKind | null | undefined): string => (kind ? UNIT_KIND_NOUNS[kind] : 'Wohnung')

export const isUnitKind = (x: unknown): x is UnitKind => typeof x === 'string' && (UNIT_KINDS as readonly string[]).includes(x)

export type KindUnit = Partial<Pick<Unit, 'kind' | 'kindChanges' | 'parentUnitId'>>

// Die Wechsel nach Datum, am selben Tag der letzte; ungültige fallen weg (krumm, nicht kaputt), wie `usageChangesOf`.
export function kindChangesOf(u: Pick<KindUnit, 'kindChanges'>): UnitKindChange[] {
  const last = new Map<string, UnitKindChange>()
  for (const c of u.kindChanges ?? []) if (isCalendarDay(c.from) && isUnitKind(c.kind)) last.set(c.from, { from: c.from, kind: c.kind })
  return [...last.values()].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
}

// Die Art am Tag `day` (JJJJ-MM-TT); `null` heißt nicht gewählt. Ein Zimmer fragt die Wohnung (`parent`), wenn es sie gibt.
export function kindAt(u: KindUnit, day: string, parent?: Pick<KindUnit, 'kind' | 'kindChanges'>): UnitKind | null {
  const source = u.parentUnitId && parent ? parent : u
  let kind: UnitKind | null = isUnitKind(source.kind) ? source.kind : null
  for (const c of kindChangesOf(source)) {
    if (c.from > day) break
    kind = c.kind
  }
  return kind
}

// Kein Wohnraum: Für Gewerbe, Stellplatz und Lager gelten die Normen des Wohnraummietrechts nicht (§ 578 BGB).
// Ohne gewählte Art bleibt alles wie bisher, also Wohnraum.
export const isNonResidential = (kind: UnitKind | null): boolean => kind === 'gewerbe' || kind === 'stellplatz' || kind === 'lager'

// Garagenähnlich (#135): ohne gewählte Art die Vermutung aus calc.ts (`presumed`), sonst Stellplatz und Lager ohne Fläche.
// Mit Fläche nie (Durchsicht S3): Ein beheiztes Lager mit Fläche bleibt in der Heizkostenabrechnung wie bisher.
export const garageLike = (kind: UnitKind | null, presumed: boolean, areaM2 = 0): boolean =>
  (kind === null ? presumed : areaM2 <= 0 && (kind === 'stellplatz' || kind === 'lager'))

// Gefragt wird auch mit dem gespeicherten Bestand: Ein unlesbarer Tag hat keine Tage (`NaN`, die Vergleiche unten sind
// dann falsch), ein unlesbarer Wechsel zählt nicht.
const dayNo = looseDayNumber
const dayAt = dayOf

// Wie viele Tage von `from` bis `to` (beide eingeschlossen) die Einheit die Art `kind` hat; ein Zimmer nach der Wohnung.
// Gerechnet in Abschnitten zwischen den Wechseln, nicht Tag für Tag.
export function daysOfKind(u: KindUnit, kind: UnitKind, from: string, to: string, parent?: Pick<KindUnit, 'kind' | 'kindChanges'>): number {
  const start = dayNo(from)
  const end = dayNo(to)
  if (!(end >= start)) return 0
  const source = u.parentUnitId && parent ? parent : u
  const bounds = kindChangesOf(source).map((c) => dayNo(c.from)).filter((n) => n > start && n <= end)
  let days = 0
  let a = start
  for (const b of [...bounds, end + 1]) {
    if (kindAt(u, dayAt(a), parent) === kind) days += b - a
    a = b
  }
  return days
}
