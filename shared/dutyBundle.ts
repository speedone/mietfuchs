// Gleiche Prüfungen mehrerer Geräte (Praxisrunde A): Zeile in „Demnächst fällig“ (client/src/upcomingView.ts) und
// Ereignis der Kalenderdatei (server/src/calendar.ts) fassen nach derselben Regel zusammen. Der Server nennt jedes Gerät
// einzeln; zusammengefasst wird erst bei der Anzeige.
import type { UpcomingDeadline } from './types.ts'

export type DutyItem = Extract<UpcomingDeadline, { kind: 'duty' }>

// Pflicht (ohne Gerät), Art, Titel, Termin, Stufe, spätester Tag und Gemeinschaft gleich. Die Wohnung zählt nicht:
// sechsmal dieselbe Prüfung bei sechs Wohnungen ist eine Zeile.
export function dutyBundleKey(d: DutyItem): string {
  return [d.dutyId.slice(d.dutyId.indexOf(':') + 1), d.equipmentLabel, d.title, d.date, d.rank, d.latest ?? '', d.byCommunity].join('|')
}

// „6 Wohnungen“, wenn jedes Gerät in einer anderen Wohnung steht, sonst „6 Geräte“.
export function dutyBundleCount(group: readonly DutyItem[]): string {
  const units = new Set(group.map((d) => d.unitName))
  return !units.has(null) && units.size === group.length ? `${group.length} Wohnungen` : `${group.length} Geräte`
}
