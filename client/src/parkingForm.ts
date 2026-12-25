// Stellplatz am Mietverhältnis (#829) im Formular der Stammdaten: Auswahl der Art, Formular aus dem Gespeicherten und
// der Rumpf beim Speichern. Gerechnet wird im Server (shared/monthRate.ts, calc.ts); hier steht nur, wie es heißt und
// was gesendet wird. Ohne Stellplatz geht `null` mit, das der Server als „keiner“ liest.
import { isParkingUnit, linkedWithoutRent } from '../../shared/parking.ts'
import type { ParkingMode, Tenancy, Unit } from './types'
import type { Problem } from './formProblems'
import { buildSchedule, scheduleField, scheduleMonthText, type ScheduleField } from './tenancyModel'
import { FLAT_WORD, UNIT_WORDS, dative, genitive, type UnitWord } from './unitWord'

export type ParkingChoice = ParkingMode | ''
export type ParkingForm = { parking: ParkingChoice; parkingLabel: string; parkingUnitId: string; parkingRents: { from: string; amount: string }[] }
export type ParkingBody = { parking: ParkingMode | null; parkingLabel: string | null; parkingUnitId: string | null; parkingRents: { from: string; monthlyCents: number }[] | null }

// #890, #881: Die Einheit des Mietverhältnisses nach ihrer Art (`tenancyUnitWord`); ohne Art wörtlich wie bisher, denn die
// Anleitung zitiert „Mit der Wohnung vermietet, in der Kaltmiete enthalten“ (shared/guides.ts). Die Werte bleiben gleich.
const INCLUDED_LABEL = 'Mit der Wohnung vermietet, in der Kaltmiete enthalten'
export function parkingOptions(w: UnitWord = FLAT_WORD): readonly { value: ParkingChoice; label: string }[] {
  return [
    { value: '', label: 'Kein Stellplatz' },
    { value: 'included', label: INCLUDED_LABEL.replace('der Wohnung', dative(w)) },
    { value: 'separate', label: 'Eigener Posten mit eigener Miete' },
  ]
}
export const PARKING_OPTIONS = parkingOptions()

// Ist die Einheit selbst ein Stellplatz, hieße „mit einem Stellplatz mit Stellplatz“ nichts; dann sagen die Sätze es
// ohne das Wort der Einheit.
export function parkingHints(w: UnitWord = FLAT_WORD): Record<ParkingMode, string> {
  const parking = w.noun === UNIT_WORDS.stellplatz.noun
  const residential = w !== UNIT_WORDS.gewerbe && w !== UNIT_WORDS.lager && w !== UNIT_WORDS.stellplatz
  const indefinite = `${w.gender === 'f' ? 'einer' : 'einem'} ${w.noun}`
  return {
    // Durchsicht S2: Den Vergleich bei einer Mieterhöhung gibt es nur bei Wohnraum (§ 558 BGB); ohne Wohnzweck entfällt er.
    included: residential
      ? `Die Kaltmiete schließt den Stellplatz ein. Mietfuchs rechnet nichts zusätzlich; bei einer Mieterhöhung vergleichen Sie mit ${indefinite} mit Stellplatz.`
      : 'Die Kaltmiete schließt den Stellplatz ein. Mietfuchs rechnet nichts zusätzlich.',
    separate: 'Die Stellplatzmiete steht im Mietkonto neben der Kaltmiete und in der Steuer bei den Mieteinnahmen. In die Betriebskostenabrechnung geht sie nicht ein; ' +
      (parking ? 'eine Erhöhung der Kaltmiete lässt sie unverändert.' : `eine Mieterhöhung ${genitive(w)} lässt sie unverändert.`),
  }
}
export const PARKING_HINTS: Record<ParkingMode, string> = parkingHints()

// Der Hinweis am Feld, solange kein Stellplatz gewählt ist (#829, #881).
export function parkingNoneHint(w: UnitWord = FLAT_WORD): string {
  const head = w.noun === UNIT_WORDS.stellplatz.noun
    ? 'Nur für einen weiteren Stellplatz, den derselbe Mieter zusammen mit diesem Stellplatz mietet.'
    : `Nur für einen Stellplatz, den derselbe Mieter mit ${dative(w)} mietet.`
  return `${head} Eine Garage mit eigenem Vertrag ist eine eigene Einheit.`
}

export function parkingFormOf(t: Pick<Tenancy, 'parking' | 'parkingLabel' | 'parkingRents' | 'parkingUnitId'>): ParkingForm {
  return {
    parking: t.parking ?? '',
    parkingLabel: t.parkingLabel ?? '',
    parkingUnitId: t.parkingUnitId ?? '',
    parkingRents: (t.parkingRents ?? []).map((p) => ({ from: scheduleMonthText(p.from), amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) })),
  }
}

// Der angelegte Stellplatz dazu (#1313): Einheiten der Art „Stellplatz oder Garage“ desselben Objekts, am Einzug oder heute; ob er in der
// Zeit frei ist, prüft der Server. Der gespeicherte steht immer dabei, sonst zeigte die Auswahl etwas anderes als den Bestand.
export const PARKING_UNIT_NONE = 'Nicht zugeordnet, nur eingetragen'
export function parkingUnitChoices(units: readonly Unit[], ownUnitId: string, start: string, today: string, stored: string): { value: string; label: string }[] {
  return units.filter((u) => u.id === stored || (u.id !== ownUnitId && (isParkingUnit(u, start || today, units) || isParkingUnit(u, today, units))))
    .map((u) => ({ value: u.id, label: u.name }))
}
// Beim Wählen füllt der Name der Einheit eine leere Bezeichnung oder die der vorigen Wahl; eine eigene bleibt
export function withParkingUnit<F extends ParkingForm>(form: F, unitId: string, units: readonly Pick<Unit, 'id' | 'name'>[]): F {
  const name = (id: string): string => units.find((u) => u.id === id)?.name ?? ''
  const label = form.parkingLabel.trim()
  const free = label === '' || (form.parkingUnitId !== '' && label === name(form.parkingUnitId))
  return { ...form, parkingUnitId: unitId, parkingLabel: free && unitId !== '' ? name(unitId).slice(0, 100) : form.parkingLabel }
}
// Heißt genau ein angelegter Stellplatz wie die Bezeichnung, wird er vorgeschlagen, nie von selbst zugeordnet
export function parkingUnitSuggestion(form: ParkingForm, choices: readonly { value: string; label: string }[]): { value: string; label: string } | null {
  const key = (s: string): string => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de')
  if (form.parking === '' || form.parkingUnitId !== '' || key(form.parkingLabel) === '') return null
  const same = choices.filter((c) => key(c.label) === key(form.parkingLabel))
  return same.length === 1 ? same[0] ?? null : null
}
export function parkingUnitHint(form: Pick<ParkingForm, 'parking' | 'parkingUnitId'>): string {
  if (form.parkingUnitId === '') return 'Ist der Stellplatz als eigene Einheit angelegt, wählen Sie ihn hier; dann zeigt der Bericht „Belegung“ ihn als vermietet.'
  return 'Er gilt für diese Zeit als vermietet. An der Abrechnung ändert die Auswahl nichts: Einen Anteil des Stellplatzes an Kosten tragen weiter Sie, nicht dieser Mieter.' +
    (form.parking === 'separate'
      ? ' Gibt der Mieter ihn früher zurück, tragen Sie ab diesem Monat 0 € ein; mietet er ihn später wieder, ab dann die neue Miete. Dazwischen ist er frei.'
      : ' In der Kaltmiete enthalten gilt er vom Einzug bis zum Auszug. Kam er erst später dazu, geht das nur als eigener Posten mit seiner Miete ab diesem Monat.')
}

// Der Rumpf: Bezeichnung nur mit Stellplatz, die Staffel nur beim eigenen Posten (der Server rückt es ebenso gerade).
// Ein eigener Posten braucht einen Betrag, sonst stünde ein Stellplatz ohne Miete im Mietkonto.
export function parkingBody(form: ParkingForm, start: string, w: UnitWord = FLAT_WORD): { body: ParkingBody } | { problems: Problem<ScheduleField>[] } {
  if (form.parking === '') return { body: { parking: null, parkingLabel: null, parkingUnitId: null, parkingRents: null } }
  const parkingLabel = form.parkingLabel.trim().replace(/\s+/g, ' ') || null
  const parkingUnitId = form.parkingUnitId || null
  if (form.parking === 'included') return { body: { parking: 'included', parkingLabel, parkingUnitId, parkingRents: null } }
  const built = buildSchedule(form.parkingRents, start, 'parkingRent')
  if ('problems' in built) return built
  if (built.schedule.length === 0) {
    return { problems: [{ field: scheduleField('parkingRent', 0, 'amount'), short: 'Kein Betrag', text: `Stellplatz: Geben Sie die Miete des Stellplatzes je Monat ein, etwa „50,00“, oder wählen Sie „Mit ${dative(w)} vermietet“.` }] }
  }
  if (linkedWithoutRent({ parking: 'separate', parkingUnitId: parkingUnitId ?? undefined, parkingRents: built.schedule })) {
    const included = parkingOptions(w).find((o) => o.value === 'included')?.label ?? ''
    return { problems: [{ field: scheduleField('parkingRent', 0, 'amount'), short: 'Keine Miete über 0 €', text: `Stellplatz: Mit 0 € gilt der angelegte Stellplatz als nicht gemietet. Geben Sie eine Miete über 0 € ein, oder wählen Sie „${included}“, wenn Sie ihn kostenlos überlassen.` }] }
  }
  return { body: { parking: 'separate', parkingLabel, parkingUnitId, parkingRents: built.schedule } }
}
