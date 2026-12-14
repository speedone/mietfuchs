// Müllmeldung (#964): was das Seitenfenster und das Blatt zeigen, ohne DOM. Gerechnet wird im Server
// (server/src/wasteReport.ts); hier stehen nur Adresse, Auswahl des Zähltags und die Texte der Zellen.
import type { WasteCell, WasteReport } from '../../shared/wasteReport.ts'
import { MONTH_SHORT } from './monthText'
import { withProperty } from './property'

export const WASTE_DAY_DEFAULT = 1

// Der Zähltag: 1 bis 31, der Erste als Vorgabe. Ein gespeicherter Wert steht immer in den Optionen (1 bis 31 decken alles).
export function wasteDayOptions(): { value: number; label: string }[] {
  return Array.from({ length: 31 }, (_, i) => {
    const day = i + 1
    return { value: day, label: day === WASTE_DAY_DEFAULT ? '1. (Monatserster, Vorgabe)' : day >= 29 ? `${day}. (in kürzeren Monaten der letzte Tag)` : `${day}.` }
  })
}

export type WasteChoice = { year: number; day: number; includeSelf: boolean }

// Die Adresse der Route; ohne Angaben, die der Vorgabe entsprechen, damit sie kurz bleibt.
export function wasteReportPath(propertyId: string | undefined, c: WasteChoice, format?: 'csv'): string {
  const query = [`year=${c.year}`, c.day === WASTE_DAY_DEFAULT ? null : `day=${c.day}`, c.includeSelf ? null : 'self=0', format ? `format=${format}` : null]
    .filter((x): x is string => x !== null).join('&')
  return withProperty(`/api/waste-report?${query}`, propertyId)
}

// Was eine Zelle zeigt: die Zahl, bei 0 der Grund. Ohne Zahl nur, was nicht zählt (keine Wohnung).
export function cellText(c: WasteCell): string {
  switch (c.status) {
    case 'occupied': return String(c.persons)
    case 'self': return `${c.persons} selbst`
    case 'vacant': return '0 frei'
    case 'selfExcluded': return '0 selbst, nicht gezählt'
    case 'notDwelling': return 'keine Wohnung'
  }
}

export const WASTE_MONTHS: readonly string[] = MONTH_SHORT

// Der Satz zu den Monaten, in denen ein Eingang ganz leer war, oder `null`.
export function emptyMonthsText(empty: readonly boolean[]): string | null {
  const months = empty.flatMap((e, i) => (e ? [MONTH_SHORT[i] ?? ''] : []))
  if (months.length === 0) return null
  if (months.length === 12) return 'Ganz leer im ganzen Jahr'
  return `Ganz leer: ${months.join(', ')}`
}

// Der Kopf des Blatts: Objekt, Jahr, Zähltag, Selbstnutzung, Erstellt am.
export function wasteHead(r: WasteReport, today: string): { label: string; value: string }[] {
  const [y, m, d] = today.split('-')
  return [
    { label: 'Objekt', value: r.propertyName },
    { label: 'Jahr', value: String(r.year) },
    { label: 'Gezählt am', value: r.countDay === 1 ? 'Monatsersten' : `${r.countDay}. jedes Monats` },
    { label: 'Selbst genutzte Wohnungen', value: r.includeSelf ? 'mitgezählt' : 'nicht gezählt' },
    { label: 'Erstellt am', value: `${d}.${m}.${y}` },
  ]
}

export const WASTE_SOURCE_NOTE = 'Die Personen stammen aus den Mietverhältnissen (Personenzahl mit ihren Änderungen) und bei selbst genutzten Wohnungen aus den Angaben der Wohnung, nicht aus dem Melderegister. Eine freie Wohnung zählt 0; ob Ihre Gemeinde für sie eine Mindestzahl ansetzt, regelt deren Satzung.'
