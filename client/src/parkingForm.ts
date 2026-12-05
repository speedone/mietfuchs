// Stellplatz am Mietverhältnis (#829) im Formular der Stammdaten: Auswahl der Art, Formular aus dem Gespeicherten und
// der Rumpf beim Speichern. Gerechnet wird im Server (shared/monthRate.ts, calc.ts); hier steht nur, wie es heißt und
// was gesendet wird. Ohne Stellplatz geht `null` mit, das der Server als „keiner“ liest.
import type { ParkingMode, Tenancy } from './types'
import type { Problem } from './formProblems'
import { buildSchedule, scheduleField, scheduleMonthText, type ScheduleField } from './tenancyModel'

export type ParkingChoice = ParkingMode | ''
export type ParkingForm = { parking: ParkingChoice; parkingLabel: string; parkingRents: { from: string; amount: string }[] }
export type ParkingBody = { parking: ParkingMode | null; parkingLabel: string | null; parkingRents: { from: string; monthlyCents: number }[] | null }

export const PARKING_OPTIONS: readonly { value: ParkingChoice; label: string }[] = [
  { value: '', label: 'Kein Stellplatz' },
  { value: 'included', label: 'Mit der Wohnung vermietet, in der Kaltmiete enthalten' },
  { value: 'separate', label: 'Eigener Posten mit eigener Miete' },
]

export const PARKING_HINTS: Record<ParkingMode, string> = {
  included: 'Die Kaltmiete schließt den Stellplatz ein. Mietfuchs rechnet nichts zusätzlich; bei einer Mieterhöhung vergleichen Sie mit einer Wohnung mit Stellplatz.',
  separate: 'Die Stellplatzmiete steht im Mietkonto neben der Kaltmiete und in der Steuer bei den Mieteinnahmen. In die Nebenkostenabrechnung geht sie nicht ein; eine Mieterhöhung der Wohnung lässt sie unverändert.',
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
export function parkingBody(form: ParkingForm, start: string): { body: ParkingBody } | { problems: Problem<ScheduleField>[] } {
  if (form.parking === '') return { body: { parking: null, parkingLabel: null, parkingRents: null } }
  const parkingLabel = form.parkingLabel.trim().replace(/\s+/g, ' ') || null
  if (form.parking === 'included') return { body: { parking: 'included', parkingLabel, parkingRents: null } }
  const built = buildSchedule(form.parkingRents, start, 'parkingRent')
  if ('problems' in built) return built
  if (built.schedule.length === 0) {
    return { problems: [{ field: scheduleField('parkingRent', 0, 'amount'), short: 'Kein Betrag', text: 'Stellplatz: Geben Sie die Miete des Stellplatzes je Monat ein, etwa „50,00“, oder wählen Sie „Mit der Wohnung vermietet“.' }] }
  }
  return { body: { parking: 'separate', parkingLabel, parkingRents: built.schedule } }
}
