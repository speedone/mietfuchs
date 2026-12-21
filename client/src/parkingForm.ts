// Stellplatz am Mietverhältnis (#829) im Formular der Stammdaten: Auswahl der Art, Formular aus dem Gespeicherten und
// der Rumpf beim Speichern. Gerechnet wird im Server (shared/monthRate.ts, calc.ts); hier steht nur, wie es heißt und
// was gesendet wird. Ohne Stellplatz geht `null` mit, das der Server als „keiner“ liest.
import type { ParkingMode, Tenancy } from './types'
import type { Problem } from './formProblems'
import { buildSchedule, scheduleField, scheduleMonthText, type ScheduleField } from './tenancyModel'
import { FLAT_WORD, UNIT_WORDS, dative, genitive, type UnitWord } from './unitWord'

export type ParkingChoice = ParkingMode | ''
export type ParkingForm = { parking: ParkingChoice; parkingLabel: string; parkingRents: { from: string; amount: string }[] }
export type ParkingBody = { parking: ParkingMode | null; parkingLabel: string | null; parkingRents: { from: string; monthlyCents: number }[] | null }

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

export function parkingFormOf(t: Pick<Tenancy, 'parking' | 'parkingLabel' | 'parkingRents'>): ParkingForm {
  return {
    parking: t.parking ?? '',
    parkingLabel: t.parkingLabel ?? '',
    parkingRents: (t.parkingRents ?? []).map((p) => ({ from: scheduleMonthText(p.from), amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) })),
  }
}

// Der Rumpf: Bezeichnung nur mit Stellplatz, die Staffel nur beim eigenen Posten (der Server rückt es ebenso gerade).
// Ein eigener Posten braucht einen Betrag, sonst stünde ein Stellplatz ohne Miete im Mietkonto.
export function parkingBody(form: ParkingForm, start: string, w: UnitWord = FLAT_WORD): { body: ParkingBody } | { problems: Problem<ScheduleField>[] } {
  if (form.parking === '') return { body: { parking: null, parkingLabel: null, parkingRents: null } }
  const parkingLabel = form.parkingLabel.trim().replace(/\s+/g, ' ') || null
  if (form.parking === 'included') return { body: { parking: 'included', parkingLabel, parkingRents: null } }
  const built = buildSchedule(form.parkingRents, start, 'parkingRent')
  if ('problems' in built) return built
  if (built.schedule.length === 0) {
    return { problems: [{ field: scheduleField('parkingRent', 0, 'amount'), short: 'Kein Betrag', text: `Stellplatz: Geben Sie die Miete des Stellplatzes je Monat ein, etwa „50,00“, oder wählen Sie „Mit ${dative(w)} vermietet“.` }] }
  }
  return { body: { parking: 'separate', parkingLabel, parkingRents: built.schedule } }
}
