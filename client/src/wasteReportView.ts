// Müllmeldung (#964): was das Seitenfenster und das Blatt zeigen, ohne DOM. Gerechnet wird im Server
// (server/src/wasteReport.ts); hier stehen nur Adresse, Auswahl des Zähltags und die Texte der Zellen.
import { namesText } from './tenantResultsView'
import { NOT_COUNTED_REASON } from '../../shared/countWindow.ts'
import { dayText } from '../../shared/vacancy.ts'
import { sumIssues } from '../../shared/wasteReportCsv.ts'
import { countedMonths, type WasteCell, type WasteGroup, type WasteReport, type WasteRow } from '../../shared/wasteReport.ts'
import { MONTH_SHORT } from './monthText'
import type { PrintColumn, PrintList, PrintSection } from './printList'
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

// ---------- Kurzfassung (#1251) ----------

// Ein gezeigter Monat; `until`: bis zu diesem Monat ändert sich danach nichts, `null`, wo gleich der nächste gezeigte folgt
export type ShownMonth = { index: number; label: string; until: string | null }
const ALL_MONTHS: readonly ShownMonth[] = MONTH_SHORT.map((label, index) => ({ index, label, until: null }))
export const untilText = (m: Pick<ShownMonth, 'until'>): string | null => (m.until === null ? null : `unverändert bis ${m.until}`)

// Der erste und der letzte gezählte Monat und jeder, in dem auch nur eine Einheit anders dasteht als im Monat davor: Die Meldung geht je
// Eingang hinaus. Verglichen wird die ganze Zelle, denn „0 frei“ und „Personenzahl fehlt“ sind zweierlei, und bei einem Tausch
// bliebe die Summe gleich.
export function shownMonths(r: Pick<WasteReport, 'days' | 'counted'>, rows: readonly Pick<WasteRow, 'cells'>[]): ShownMonth[] {
  const text = (row: Pick<WasteRow, 'cells'>, i: number): string => { const c = row.cells[i]; return c ? cellText(c) : '' }
  return monthsWith(r, (i) => rows.some((row) => text(row, i) !== text(row, i - 1)))
}
// Nur Summen (#1392): Ohne Einheiten zählt nur, ob sich die Summe eines Eingangs ändert
export const shownSumMonths = (r: Pick<WasteReport, 'days' | 'counted' | 'groups'>): ShownMonth[] => monthsWith(r, (i) => r.groups.some((g) => g.sums[i] !== g.sums[i - 1]))
function monthsWith(r: Pick<WasteReport, 'days' | 'counted'>, changed: (i: number) => boolean): ShownMonth[] {
  const counted = countedMonths(r).flatMap((c, i) => (c ? [i] : []))
  const shown = counted.filter((i, k) => k === 0 || k === counted.length - 1 || changed(i))
  return shown.map((index, k) => {
    const next = shown[k + 1]
    return { index, label: MONTH_SHORT[index] ?? '', until: next !== undefined && next > index + 1 ? MONTH_SHORT[next - 1] ?? null : null }
  })
}

// Die Tabellen eines Objekts, für Schirm und Blatt gleich. Ganz: eine mit allen Eingängen. Kurz: je Eingang eine, denn jeder hat seine
// Monate, und ab zwei Eingängen zuletzt ihre Summen (`entrances`). `total`: Hier steht die Summe gesamt.
// Nur Summen (`sums`, #1392): eine Tabelle, je Eingang eine Zeile; bei einem Eingang nur die Summe gesamt unter seiner Anschrift.
export type WasteBlock = { key: string; head: string | null; months: readonly ShownMonth[]; groups: readonly WasteGroup[]; entrances: readonly WasteGroup[]; total: boolean }
export function wasteBlocks(r: WasteReport, short: boolean, sums = false): WasteBlock[] {
  if (sums) {
    const [first, second] = r.groups
    if (first === undefined) return []
    const only = second === undefined
    return [{ key: 'summen', head: only ? `Eingang ${first.address}` : null, months: short ? shownSumMonths(r) : ALL_MONTHS, groups: [], entrances: only ? [] : r.groups, total: true }]
  }
  if (!short) return [{ key: 'alle', head: null, months: ALL_MONTHS, groups: r.groups, entrances: [], total: true }]
  const several = r.groups.length > 1
  return [
    ...r.groups.map((g) => ({ key: g.address, head: null, months: shownMonths(r, g.rows), groups: [g], entrances: [], total: !several })),
    ...(several ? [{ key: 'summe', head: ENTRANCES_TITLE, months: shownMonths(r, r.groups.flatMap((g) => g.rows)), groups: [], entrances: r.groups, total: true }] : []),
  ]
}
export const ENTRANCES_TITLE = 'Alle Eingänge'
export const WASTE_SHORT_NOTE = 'Kurzfassung: Gezeigt sind je Eingang der erste und der letzte gezählte Monat und jeder Monat, in dem sich an einer Einheit etwas geändert hat. Die Personenmonate zählen alle Monate.'
export const WASTE_SHORT_SUMS_NOTE = 'Kurzfassung: Gezeigt sind der erste und der letzte gezählte Monat und jeder Monat, in dem sich die Summe eines Eingangs geändert hat. Die Personenmonate zählen alle Monate.'
export const WASTE_SUMS_NOTE = 'Nur Summen: Blatt und CSV-Datei nennen keine einzelne Wohnung. Was vor dem Melden zu prüfen ist, etwa eine fehlende Personenzahl, steht dort nur je Eingang.'
// Was die Meldung nach „Als CSV“ zum Umfang der Datei sagt, oder `null`
export const wasteCsvNote = (short: boolean, sums: boolean): string | null => (sums ? `Die Datei enthält nur die Summen${short ? ', für alle Monate' : ''}.` : short ? 'Die Datei enthält alle Monate.' : null)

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

// Nur Summen (#1392): dieselben Fälle je Eingang ohne Namen, denn eine 0 aus fehlender Personenzahl läse sich auf dem Blatt als leer.
// Davor die Monate ohne Bewohner, die in der ganzen Ansicht am Eingang stehen.
export const wasteEmptyNotes = (r: Pick<WasteReport, 'groups'>): string[] => r.groups.flatMap((g) => { const text = emptyMonthsText(g.empty); return text === null ? [] : [`Eingang ${g.address} · ${text}`] })
export function wasteSumIssues(r: Pick<WasteReport, 'groups'>): string[] {
  return r.groups.flatMap((g) => {
    const issues = sumIssues(g.rows)
    const [overlap, missing] = [monthRanges(issues.overlap), monthRanges(issues.personsMissing)]
    return [
      ...(overlap !== '' ? [`In mindestens einer Wohnung überschneiden sich zwei Mietverhältnisse (${overlap}); gezählt sind beide.`] : []),
      ...(missing !== '' ? [`Für mindestens eine vermietete Wohnung fehlt die Personenzahl (${missing}); sie zählt hier 0.`] : []),
      ...(issues.missingStart ? ['Bei mindestens einem Mietverhältnis fehlt das Einzugsdatum; es zählt in jedem Monat bis zum Auszug.'] : []),
    ].map((t) => `Eingang ${g.address}: ${t}`)
  })
}
// „Jan bis Apr, Dez“
const monthRanges = (flags: readonly boolean[]): string => flags.flatMap((on, i) => {
  if (!on || flags[i - 1]) return []
  const off = flags.indexOf(false, i)
  const last = (off < 0 ? flags.length : off) - 1
  return [last === i ? MONTH_SHORT[i] ?? '' : `${MONTH_SHORT[i] ?? ''} bis ${MONTH_SHORT[last] ?? ''}`]
}).join(', ')

// #1204: die Einheiten ohne gewählte Art, die der Server als Garage oder Stellplatz weglässt, oder `null`. Keine Warnung,
// denn meist stimmt es; still fehlen dürfte eine Wohnung aber nicht.
export function wasteOmitted(r: Pick<WasteReport, 'omitted'>): string | null {
  const names = r.omitted ?? []
  if (names.length === 0) return null
  return `Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: ${names.join(', ')}. ${names.length === 1 ? 'Ist das eine Wohnung, tragen Sie' : 'Ist eine davon eine Wohnung, tragen Sie dort'} Fläche und Personenzahl ein.`
}

// Die eigenen Angaben des Berichts im Kopf des Blatts, neben Objekt und Jahr
export const wasteFacts = (c: Pick<WasteChoice, 'day' | 'includeSelf'> & { short?: boolean; sums?: boolean }): { label: string; value: string }[] => [
  { label: 'Gezählt am', value: c.day === 1 ? 'Monatsersten' : `${c.day}. jedes Monats` },
  { label: 'Selbst genutzte Wohnungen', value: c.includeSelf ? 'mitgezählt' : 'nicht gezählt' },
  ...(c.short || c.sums ? [{ label: 'Umfang', value: [...(c.sums ? ['nur Summen, ohne einzelne Wohnungen'] : []), ...(c.short ? [`nur Monate mit ${c.sums ? 'geänderter Summe' : 'Änderung'}, dazu der erste und der letzte`] : [])].join('; ') }] : []),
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

// A4 quer (ListPrint): je Objekt ein Teil auf eigener Seite, darin je Eingang eine Gruppe mit Summe, zuletzt die Summe gesamt. In der
// Kurzfassung (`short`) je Tabelle ein Teil mit eigenen Spalten; die Hinweise stehen unter der letzten des Objekts.
// Nur Summen (`sums`, #1392): Das Blatt geht an den Entsorger und nennt keine Einheit, auch nicht in einem Hinweis (`wasteSumIssues`).
// `chosen`: wie viele Objekte gewählt sind, auch die nicht geladenen
const wasteColumns = (months: readonly ShownMonth[], first = 'Einheit'): PrintColumn[] => [
  { label: first }, ...months.map((m) => ({ label: [m.label, untilText(m)].filter((t) => t !== null).join(', '), num: true as const, wraps: true as const })), { label: 'Personen\u00admonate', num: true, wraps: true },
]
export function wastePrint(parts: readonly WastePart[], several: boolean, year: number, facts: PrintList['facts'], chosen = parts.length, short = false, sums = false): PrintList {
  const filled = parts.filter((p) => p.report.groups.length > 0)
  const missing = wasteMissing(parts, year, several)
  return {
    title: `Müllmeldung ${year}`, about: filled.map((p) => p.id), facts: missing.length > 0 && several ? facts.map((f) => (f.label === 'Objekte' ? { ...f, value: `${filled.length} von ${chosen}` } : f)) : facts, rows: [],
    columns: short || sums ? [] : wasteColumns(ALL_MONTHS),
    sections: filled.flatMap(({ name, report: r }) => wasteBlocks(r, short, sums).map((b, k, blocks): PrintSection => {
      const pick = (texts: readonly string[]): string[] => b.months.map((m) => texts[m.index] ?? '')
      return {
        // Steht im Tabellenkopf und damit auf jeder Seite: Jedes Blatt geht für sich an die Gemeinde
        title: `${name} · Müllmeldung ${year} · Zähltag ${r.countDay}.`, ...(k === 0 ? { ownPage: true } : { headed: true }), ...(short || sums ? { columns: wasteColumns(b.months, b.groups.length > 0 ? 'Einheit' : 'Eingang') } : {}),
        notes: k < blocks.length - 1 ? [] : [countedText(r), ...(sums ? [...wasteEmptyNotes(r), ...wasteSumIssues(r)] : [...wasteIssues(r), wasteOmitted(r)])].filter((n) => n !== null),
        groups: [
          ...b.groups.map((g) => ({
            head: [`Eingang ${g.address}`, emptyMonthsText(g.empty)].filter((t) => t !== null).join(' · '),
            rows: g.rows.map((row) => [row.unitName, ...pick(row.cells.map(cellText)), String(row.personMonths)]), foot: ['Summe Eingang', ...pick(sumTexts(r, g.sums)), String(g.personMonths)],
          })),
          ...(b.total ? [{
            head: b.head, rows: b.entrances.map((g) => [g.address, ...pick(sumTexts(r, g.sums)), String(g.personMonths)]),
            foot: ['Summe gesamt', ...pick(sumTexts(r, r.sums)), String(r.personMonths)],
          }] : []),
        ],
      }
    })),
    notes: [...(short ? [sums ? WASTE_SHORT_SUMS_NOTE : WASTE_SHORT_NOTE] : []), ...missing, ...(sums ? [] : wasteOmittedElsewhere(parts, several)), ...(several ? [WASTE_SEPARATE_NOTE] : []), WASTE_SOURCE_NOTE],
  }
}
