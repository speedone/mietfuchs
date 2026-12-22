// „Leerstand und Mietausfall“ über mehrere Objekte, gefiltert und gruppiert (#1144), als reine Regel. Tage, Schätzung und Rückstand
// kommen je Objekt vom Server (`GET /api/vacancy/:year`); hier werden nur Zeilen weggelassen und Cent addiert. Ein Rückstand, den
// Mietfuchs nicht kennt (Mietkonto nicht zu rechnen, Mieten in einem anderen Programm, #1119), steht als solcher da, nie als 0.
import { elsewhereArrearsNote } from '../../shared/rentArrears.ts'
import { NOT_COUNTED_REASON } from '../../shared/countWindow.ts'
import { dayText, VACANCY_NOTE, type VacancyReport } from '../../shared/vacancy.ts'
import { unbasedText, vacanciesCsv } from '../../shared/vacancyCsv.ts'
import { fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import type { PrintColumn, PrintList, PrintSection } from './printList'
import { unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { arrearsLine, NOT_ESTIMATED, vacancyArrearsRows, vacancyUnitRows, windowText, type VacancyArrearsRow, type VacancyUnitRow } from './vacancyView'

export type VacancyPart = {
  id: string; name: string; report: VacancyReport
  units: ReadonlyMap<string, UnitFacts>
  // Die Einheit je Mietverhältnis, für den Filter auf Rückstände
  unitOf: ReadonlyMap<string, string>
}
type Sums = { lostRentCents: number; arrearsCents: number }
export type VacancyBlock = Sums & {
  key: string
  title: string | null
  // Der gezählte Zeitraum; über mehrere Objekte in einer Tabelle steht er unter den Lücken
  counted: string | null
  units: VacancyUnitRow[]
  arrears: VacancyArrearsRow[]
  // `null`: Mit einem Filter gehört kein Rückstand dazu; das sagt einmal der Satz über alle (`arrearsTotal`)
  arrearsText: string | null
  lostText: string
}
export type VacancyView = {
  parts: { id: string; name: string; report: VacancyReport; flats: VacancyReport['units'] }[]
  several: boolean
  grouping: GroupingId
  year: number | null
  blocks: VacancyBlock[]
  // Je Objekt die Zellen zu `VACANCY_SUM_COLUMNS`
  perProperty: { id: string; cells: string[] }[]
  foot: string[]
  total: Sums
  arrearsTotal: string
  hidden: Sums & { units: number; arrears: number; lostText: string }
  narrowed: boolean
  gaps: string[]
  empty: boolean
}

const UNKNOWN = { error: 'nicht berechnet', elsewhere: 'anderes Programm' } as const
// Warum der Rückstand eines Objekts nicht bekannt ist; `null`: Er ist es. Was vor dem Wechsel offen blieb, bleibt ein Betrag.
const unknownOf = (r: VacancyReport): keyof typeof UNKNOWN | null => (r.arrearsError !== null ? 'error' : r.rentElsewhere && r.totals.arrearsCents === 0 ? 'elsewhere' : null)
export const VACANCY_SUM_COLUMNS = ['Einheiten mit Leerstand', 'Entgangene Kaltmiete (Schätzung)', 'Mietrückstand'] as const
export const vacantUnits = (r: VacancyReport): number => r.units.filter((u) => u.vacantDays > 0).length

// Eine Summe, zu der sich nichts schätzen ließ, ist kein „0,00 €“ (wie die Zeile, vacancyView.ts)
export function lostText(units: VacancyReport['units']): string {
  const free = units.filter((u) => u.vacantDays > 0)
  return free.length > 0 && free.every((u) => u.withoutBasisDays >= u.vacantDays) ? NOT_ESTIMATED : fmtEuro(units.reduce((sum, u) => sum + u.lostRentCents, 0))
}

export function vacancyView(given: readonly VacancyPart[], filter: ReportFilter, grouping: GroupingId, several = given.length > 1): VacancyView {
  const test = unitTest(filter)
  const parts = given.map((p): VacancyView['parts'][number] => {
    const base = { id: p.id, name: p.name, flats: p.report.units }
    if (!test) return { ...base, report: p.report }
    const keep = (id: string | undefined): boolean => { const facts = id === undefined ? undefined : p.units.get(id); return facts !== undefined && test(facts) }
    const units = p.report.units.filter((u) => keep(u.unitId))
    const arrears = p.report.arrears.filter((a) => keep(p.unitOf.get(a.tenancyId)))
    return { ...base, report: { ...p.report, units, arrears, totals: { lostRentCents: units.reduce((s, u) => s + u.lostRentCents, 0), arrearsCents: arrears.reduce((s, a) => s + a.cents, 0) } } }
  })
  const sums = (list: readonly { report: VacancyReport }[]): Sums => ({
    lostRentCents: list.reduce((s, p) => s + p.report.totals.lostRentCents, 0), arrearsCents: list.reduce((s, p) => s + p.report.totals.arrearsCents, 0),
  })
  const total = sums(parts)
  const all = sums(given)
  const allUnits = parts.flatMap((p) => p.report.units)
  const hiddenUnits = given.flatMap((p, i) => { const kept = new Set(parts[i]?.report.units); return p.report.units.filter((u) => !kept.has(u)) })
  const unbased = allUnits.filter((u) => u.withoutBasisDays > 0).length
  const year = given[0]?.report.year ?? null
  const counts = (r: VacancyReport): boolean => r.window !== null
  // Zählt kein Tag, stünde sonst an jeder Einheit „kein Leerstand“
  const unitRows = (p: VacancyView['parts'][number]): VacancyUnitRow[] => (counts(p.report) ? vacancyUnitRows(p.report, p.flats) : [])
  const knownParts = parts.filter((p) => unknownOf(p.report) === null)
  const reasons = [...new Set(parts.flatMap((p) => unknownOf(p.report) ?? []))]
  const lineOf = (r: VacancyReport): string => {
    if (!test || r.arrears.length > 0 || r.arrearsError !== null) return arrearsLine(r)
    return `Zu dieser Auswahl gehört kein Mietrückstand (laut Mietkonto ${r.year}, Stand ${dayText(r.arrearsAsOf)}).${r.rentElsewhere ? ` ${elsewhereArrearsNote()}` : ''}`
  }
  const totalLine = (): string => {
    const [first] = parts
    if (!first) return ''
    if (!several) return lineOf(first.report)
    if (knownParts.length === 0) return reasons.includes('error') ? `Der Mietrückstand ${year} ist nicht berechnet.` : `Die Mieten ${year} führt ein anderes Programm, einen Rückstand kennt Mietfuchs nicht.`
    // Der gemeinsame Satz ohne die Zusätze einzelner Objekte; die stehen unter den Lücken
    return lineOf({ ...first.report, arrears: parts.flatMap((p) => p.report.arrears), arrearsError: null, rentElsewhere: undefined, totals: total } as VacancyReport)
  }
  const blocks: VacancyBlock[] = grouping === 'property' || !several
    ? parts.map((p) => ({
      key: p.id, title: grouping === 'property' && several ? p.name : null, counted: counts(p.report) ? `Gezählt: ${windowText(p.report)}` : windowText(p.report),
      units: unitRows(p), arrears: vacancyArrearsRows(p.report), arrearsText: test && several && p.report.arrears.length === 0 && p.report.arrearsError === null ? null : lineOf(p.report), lostText: lostText(p.report.units), ...p.report.totals,
    })).filter((b) => !test || !several || b.units.length + b.arrears.length > 0)
    : [{
      key: 'alle', title: null, counted: null, arrearsText: totalLine(), lostText: lostText(allUnits), ...total,
      units: parts.flatMap((p) => unitRows(p).map((u) => ({ ...u, key: `${p.id}:${u.key}`, name: `${p.name} · ${u.name}` }))),
      arrears: parts.flatMap((p) => vacancyArrearsRows(p.report).map((a) => ({ ...a, key: `${p.id}:${a.key}`, unit: `${p.name} · ${a.unit}` }))),
    }]
  const names = (keep: (r: VacancyReport) => boolean): string[] => given.filter((p) => keep(p.report)).map((p) => p.name)
  const outside = names((r) => !counts(r))
  const elsewhere = names((r) => r.rentElsewhere === true)
  const windows = [...new Set(given.flatMap((p) => (p.report.window ? [windowText(p.report)] : [])))]
  return {
    parts, several, grouping, year, blocks, total, arrearsTotal: totalLine(), narrowed: test !== null,
    perProperty: parts.map((p) => {
      const unknown = unknownOf(p.report)
      const cents = p.report.totals.arrearsCents
      return { id: p.id, cells: [
        p.name, ...(counts(p.report) ? [String(vacantUnits(p.report)), lostText(p.report.units)] : ['-', '-']),
        unknown !== null ? UNKNOWN[unknown] : `${fmtEuro(cents)}${p.report.rentElsewhere ? '\nohne das andere Programm' : ''}`,
      ] }
    }),
    foot: [
      several ? overallLabel(given.length) : 'Summe', String(parts.reduce((s, p) => s + vacantUnits(p.report), 0)), lostText(allUnits),
      knownParts.length > 0 ? fmtEuro(total.arrearsCents) : UNKNOWN[reasons.includes('error') ? 'error' : 'elsewhere'],
    ],
    hidden: {
      lostRentCents: all.lostRentCents - total.lostRentCents, arrearsCents: all.arrearsCents - total.arrearsCents,
      units: hiddenUnits.length, lostText: lostText(hiddenUnits), arrears: given.reduce((s, p, i) => s + p.report.arrears.length - (parts[i]?.report.arrears.length ?? 0), 0),
    },
    gaps: !several ? [] : [
      ...(outside.length > 0 ? [`In ${outside.join(', ')} zählt im Jahr ${year} kein Tag (${NOT_COUNTED_REASON}).`] : []),
      ...(windows.length > 1 ? [`Gezählt ist nicht überall das ganze Jahr: ${windows.map((w) => `${w} (${names((r) => r.window !== null && windowText(r) === w).join(', ')})`).join(', ')}.`] : []),
      ...given.flatMap((p) => (p.report.arrearsError !== null ? [`Der Mietrückstand fehlt für ${p.name}, das Mietkonto ${year} lässt sich nicht rechnen: ${p.report.arrearsError}`] : [])),
      ...(elsewhere.length > 0 ? [elsewhereArrearsNote(elsewhere)] : []),
      ...(unbased > 0 ? [`${unbasedText(unbased)}.`] : []),
      ...(parts.some((p) => p.report.units.some((u) => u.room)) ? ['Zimmer zählen als eigene Einheit.'] : []),
    ],
    empty: blocks.every((b) => b.units.length + b.arrears.length === 0),
  }
}

// Der Satz über dem Rückstand aller Objekte
export const arrearsTotalText = (v: Pick<VacancyView, 'arrearsTotal'>): string => v.arrearsTotal
export function hiddenVacancyText({ hidden: h }: Pick<VacancyView, 'hidden'>): string | null {
  const parts = [
    ...(h.units > 0 ? [`${h.units} ${h.units === 1 ? 'Einheit' : 'Einheiten'} (entgangene Kaltmiete ${h.lostText})`] : []),
    ...(h.arrears > 0 ? [`${h.arrears} ${h.arrears === 1 ? 'Mietrückstand' : 'Mietrückstände'} (${fmtEuro(h.arrearsCents)})`] : []),
  ]
  return parts.length > 0 ? `Nicht enthalten: ${parts.join(' und ')}.` : null
}
// Ein Objekt, von dem der Filter nichts übrig lässt, stünde sonst mit „Summe 0,00“ da
export const vacancyReportCsv = (v: VacancyView): string => vacanciesCsv(v.parts.filter((p) => !v.narrowed || p.report.units.length + p.report.arrears.length > 0)
  .map((p) => ({ report: v.several ? { ...p.report, propertyName: p.name } : p.report, flats: p.flats, filtered: v.narrowed })))

// ---------- Blatt ----------

const UNIT_COLUMNS: PrintColumn[] = [{ label: 'Einheit' }, { label: 'Leerstand' }, { label: 'Zeiträume' }, { label: 'Zuletzt vereinbarte Kaltmiete', num: true, wraps: true }, { label: 'Entgangene Kaltmiete (Schätzung)', num: true }]
const ARREARS_COLUMNS: PrintColumn[] = [{ label: 'Mieter' }, { label: 'Einheit' }, { label: 'Rückstand', num: true }]
const joined = (...parts: string[]): string => parts.filter((t) => t !== '').join('\n')

export function vacancyPrint(v: VacancyView, facts: PrintList['facts']): PrintList {
  const hidden = hiddenVacancyText(v)
  const sections: PrintSection[] = [
    ...(v.several ? [{ title: 'Summe je Objekt', columns: [{ label: 'Objekt' }, ...VACANCY_SUM_COLUMNS.map((label) => ({ label, num: true as const }))], groups: [{ head: null, rows: v.perProperty.map((p) => p.cells), foot: v.foot }] }] : []),
    ...v.blocks.flatMap((b): PrintSection[] => {
      const place = b.title !== null ? `${b.title}: ` : ''
      return [
        ...(b.units.length > 0 ? [{
          title: `${place}Leerstand je Einheit`, notes: v.several && b.counted !== null ? [b.counted] : [],
          groups: [{ head: null, rows: b.units.map((u) => [joined(u.name, u.note), joined(u.vacant, u.months), u.spans, u.basis, u.lost]), foot: ['Summe der Schätzung', '', '', '', b.lostText] }],
        }] : []),
        ...(b.arrears.length > 0 ? [{
          title: `${place}Mietrückstand laut Mietkonto`, columns: ARREARS_COLUMNS, notes: b.arrearsText !== null ? [b.arrearsText] : [],
          groups: [{ head: null, rows: b.arrears.map((a) => [joined(a.tenant, a.note), a.unit, a.amount]), foot: ['Summe', '', fmtEuro(b.arrearsCents)] }],
        }] : []),
      ]
    }),
  ]
  return {
    title: `Leerstand und Mietausfall ${v.year ?? ''}`.trim(), facts, columns: UNIT_COLUMNS, rows: [],
    sections: sections.map((s, i) => (i === 0 && hidden !== null ? { ...s, notes: [hidden, ...(s.notes ?? [])] } : s)),
    notes: [...v.gaps, ...(v.several && v.grouping === 'property' ? [v.arrearsTotal] : []), ...v.blocks.flatMap((b) => (b.arrears.length > 0 || b.arrearsText === null ? [] : [b.arrearsText].map((t) => (b.title !== null ? `${b.title}: ${t}` : t)))), VACANCY_NOTE],
  }
}
