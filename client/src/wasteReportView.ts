// Müllmeldung (#964): was das Seitenfenster und das Blatt zeigen, ohne DOM. Gerechnet wird im Server
// (server/src/wasteReport.ts); hier stehen nur Adresse, Auswahl des Zähltags und die Texte der Zellen.
import { namesText } from './tenantResultsView'
import { NOT_COUNTED_REASON } from '../../shared/countWindow.ts'
import { dayText } from '../../shared/vacancy.ts'
import { countedMonths, type WasteCell, type WasteReport } from '../../shared/wasteReport.ts'
import { MONTH_SHORT } from './monthText'
import type { PrintList, PrintSection } from './printList'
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
export function wasteReportPath(propertyId: string | undefined, c: WasteChoice): string {
  const query = [`year=${c.year}`, c.day === WASTE_DAY_DEFAULT ? null : `day=${c.day}`, c.includeSelf ? null : 'self=0'].filter((x): x is string => x !== null).join('&')
  return withProperty(`/api/waste-report?${query}`, propertyId)
}

// Ein Monat, der nicht zählt (vor dem Eigentumsübergang, nach dem Archivieren), auch in den Summen
export const NOT_COUNTED = '-'
export const sumTexts = (r: WasteReport, sums: readonly number[]): string[] => { const counted = countedMonths(r); return sums.map((n, i) => (counted[i] ? String(n) : NOT_COUNTED)) }
// Warum in der Tabelle Striche stehen, oder `null`
export const countedText = (r: Pick<WasteReport, 'counted'>): string | null => (r.counted ? `Gezählt ist nur vom ${dayText(r.counted.from)} bis ${dayText(r.counted.to)} (Eigentumsübergang oder Archivierung).` : null)

// Was eine Zelle zeigt: die Zahl, bei 0 der Grund. Ohne Zahl nur, was nicht zählt (keine Wohnung).
// Eine Überschneidung zweier Mietverhältnisse (Durchsicht S1) steht an der Zahl, denn gezählt sind beide.
export function cellText(c: WasteCell): string {
  const text = baseCellText(c)
  return c.overlap ? `${text} (überschneidend)` : text
}

function baseCellText(c: WasteCell): string {
  switch (c.status) {
    case 'occupied': return String(c.persons)
    case 'personsMissing': return 'Personenzahl fehlt'
    case 'self': return `${c.persons} selbst`
    case 'vacant': return '0 frei'
    case 'selfExcluded': return '0 selbst, nicht gezählt'
    case 'notDwelling': return 'keine Wohnung'
    case 'outside': return NOT_COUNTED
  }
}

export const WASTE_MONTHS: readonly string[] = MONTH_SHORT

const monthsOf = (flags: readonly boolean[]): string[] => flags.flatMap((e, i) => (e ? [MONTH_SHORT[i] ?? ''] : []))

// Der Satz zu den Monaten, in denen im Eingang niemand wohnte, oder `null`. „Keine Bewohner“ statt „ganz leer“ (Durchsicht
// K5): Ein vermieteter Laden im Eingang hat keine Bewohner, leer ist er nicht.
export function emptyMonthsText(empty: readonly boolean[]): string | null {
  const months = monthsOf(empty)
  if (months.length === 0) return null
  if (months.length === 12) return 'Keine Bewohner im ganzen Jahr'
  return `Keine Bewohner: ${months.join(', ')}`
}

// Was vor dem Melden zu prüfen ist (Durchsicht S1, S2, K4), je Einheit ein Satz: überschneidende Mietverhältnisse,
// fehlende Personenzahl, fehlendes Einzugsdatum. Dieselben Fälle nennt der Vermerk der CSV-Datei.
export function wasteIssues(r: WasteReport): string[] {
  return r.groups.flatMap((g) => g.rows.flatMap((row) => {
    const out: string[] = []
    const overlap = monthsOf(row.cells.map((c) => c.overlap === true))
    if (overlap.length > 0) out.push(`${row.unitName}: Zwei Mietverhältnisse überschneiden sich (${overlap.join(', ')}); gezählt sind beide. Prüfen Sie Auszug und Einzug in den Stammdaten.`)
    const missing = monthsOf(row.cells.map((c) => c.status === 'personsMissing'))
    if (missing.length > 0) out.push(`${row.unitName}: Beim Mietverhältnis fehlt die Personenzahl (${missing.join(', ')}); gezählt ist 0. Tragen Sie sie im Mietverhältnis ein.`)
    if (row.missingStart) out.push(`${row.unitName}: Ein Mietverhältnis hat kein Einzugsdatum; es zählt in jedem Monat bis zum Auszug.`)
    return out
  }))
}

// #1204: die Einheiten ohne gewählte Art, die der Server als Garage oder Stellplatz weglässt, oder `null`. Keine Warnung,
// denn meist stimmt es; still fehlen dürfte eine Wohnung aber nicht.
export function wasteOmitted(r: Pick<WasteReport, 'omitted'>): string | null {
  const names = r.omitted ?? []
  if (names.length === 0) return null
  return `Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: ${names.join(', ')}. ${names.length === 1 ? 'Ist das eine Wohnung, tragen Sie' : 'Ist eine davon eine Wohnung, tragen Sie dort'} Fläche und Personenzahl ein.`
}

// Die eigenen Angaben des Berichts im Kopf des Blatts, neben Objekt und Jahr
export const wasteFacts = (c: Pick<WasteChoice, 'day' | 'includeSelf'>): { label: string; value: string }[] => [
  { label: 'Gezählt am', value: c.day === 1 ? 'Monatsersten' : `${c.day}. jedes Monats` },
  { label: 'Selbst genutzte Wohnungen', value: c.includeSelf ? 'mitgezählt' : 'nicht gezählt' },
]

export const WASTE_SOURCE_NOTE = 'Die Personen stammen aus den Mietverhältnissen (Personenzahl mit ihren Änderungen) und bei selbst genutzten Wohnungen aus den Angaben der Wohnung, nicht aus dem Melderegister. Eine freie Wohnung zählt 0; ob Ihre Gemeinde für sie eine Mindestzahl ansetzt, regelt deren Satzung.'

// ---------- Mehrere Objekte und Blatt (#1144) ----------

export type WastePart = { id: string; name: string; report: WasteReport }
// Jedes Objekt ist eine Meldung für sich (Satzung, Entsorger), deshalb steht nirgends eine Summe über mehrere
export const WASTE_SEPARATE_NOTE = 'Jedes Objekt ist eine eigene Meldung, deshalb gibt es keine Summe über alle.'

// Die Objekte ohne Meldung und warum; `short` gekürzt für die Meldung zur Datei
export function wasteMissing(parts: readonly WastePart[], year: number, several: boolean, short = false): string[] {
  const out = parts.filter((p) => p.report.counted === null)
  const bare = parts.filter((p) => p.report.counted !== null && p.report.groups.length === 0)
  if (!several) return [...(out.length > 0 ? [`Im Jahr ${year} zählt in diesem Objekt kein Monat (${NOT_COUNTED_REASON}).`] : []), ...(bare.length > 0 ? ['In diesem Objekt gibt es keine Wohnung.'] : [])]
  const names = (list: readonly WastePart[]): string => (short ? namesText(list.map((p) => p.name)) : list.map((p) => p.name).join(', '))
  return [
    ...(out.length > 0 ? [`Im Jahr ${year} nicht gezählt (${NOT_COUNTED_REASON}): ${names(out)}.`] : []),
    ...(bare.length > 0 ? [`Ohne Wohnung und deshalb nicht dabei: ${names(bare)}.`] : []),
  ]
}

// Für die Meldung zur CSV-Datei, gekürzt; die Datei selbst nennt sie nicht
export function wasteOmittedShort(parts: readonly WastePart[], several: boolean): string[] {
  const names = parts.flatMap((p) => (p.report.omitted ?? []).map((n) => (several ? `${p.name} · ${n}` : n)))
  return names.length === 0 ? [] : [`Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: ${namesText(names)}.`]
}

// Dasselbe für die Objekte ganz ohne Wohnung, die keine Tabelle haben
export const wasteOmittedElsewhere = (parts: readonly WastePart[], several: boolean): string[] =>
  parts.filter((p) => p.report.groups.length === 0).flatMap((p) => { const text = wasteOmitted(p.report); return text === null ? [] : [several ? `${p.name}: ${text}` : text] })

// A4 quer (ListPrint): je Objekt ein Teil auf eigener Seite, darin je Eingang eine Gruppe mit Summe, zuletzt die Summe gesamt
// `chosen`: wie viele Objekte gewählt sind, auch die nicht geladenen
export function wastePrint(parts: readonly WastePart[], several: boolean, year: number, facts: PrintList['facts'], chosen = parts.length): PrintList {
  const filled = parts.filter((p) => p.report.groups.length > 0)
  const missing = wasteMissing(parts, year, several)
  return {
    title: `Müllmeldung ${year}`, about: filled.map((p) => p.id), facts: missing.length > 0 && several ? facts.map((f) => (f.label === 'Objekte' ? { ...f, value: `${filled.length} von ${chosen}` } : f)) : facts, rows: [],
    columns: [{ label: 'Einheit' }, ...WASTE_MONTHS.map((label) => ({ label, num: true as const, wraps: true as const })), { label: 'Personen\u00admonate', num: true, wraps: true }],
    sections: filled.map(({ name, report: r }): PrintSection => ({
      // Steht im Tabellenkopf und damit auf jeder Seite: Jedes Blatt geht für sich an die Gemeinde
      title: `${name} · Müllmeldung ${year} · Zähltag ${r.countDay}.`, ownPage: true, notes: [countedText(r), ...wasteIssues(r), wasteOmitted(r)].filter((n) => n !== null),
      groups: [
        ...r.groups.map((g) => ({
          head: [`Eingang ${g.address}`, emptyMonthsText(g.empty)].filter((t) => t !== null).join(' · '),
          rows: g.rows.map((row) => [row.unitName, ...row.cells.map(cellText), String(row.personMonths)]), foot: ['Summe Eingang', ...sumTexts(r, g.sums), String(g.personMonths)],
        })),
        { head: null, rows: [], foot: ['Summe gesamt', ...sumTexts(r, r.sums), String(r.personMonths)] },
      ],
    })),
    notes: [...missing, ...wasteOmittedElsewhere(parts, several), ...(several ? [WASTE_SEPARATE_NOTE] : []), WASTE_SOURCE_NOTE],
  }
}
