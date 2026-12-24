// Jahresplan im Reiter „Anstehend“ (#801, Entwurf 2026-12-05 9.3, Logik in yearPlan.ts): je Zeile der Liste die zwölf
// Monate eines Jahres. Fällig ist ein Punkt, überfällig ein Dreieck (eigenes Zeichen, nicht nur die Farbe, WCAG 1.4.1),
// erledigt ein Haken; die Farbe rechnet `dutyLevelAt` wie in der Liste. Klick auf einen fälligen Termin öffnet „Erledigt
// eintragen“ vorbelegt, auf einen Haken die Arbeit. Die Zelle ist ein Knopf ohne Rahmen über die ganze Zelle
// (`plan-cell` in tw.css), die Monatsspalten gleich breit (`year-plan-table`). Das Jahr blättert mit ‹ › (keine Auswahl
// des Zeitraums, S18). Am Handy (unter 640 px) stehen die Quartale untereinander, gezeichnet nach `useMediaQuery`; gedruckt
// wird immer die breite Tabelle (dort `print-only`, die Quartale `no-print`). „Jahresplan drucken“ druckt eine A4-Seite
// quer mit Objekt und Jahr in einer Druckzeile.
import { useState } from 'react'
import { dutyDoneByWork } from '../../../shared/works.ts'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { WorkEntry } from '../../../shared/types.ts'
import type { DutyGroup, DutyLevel } from '../dutyView'
import { MONTH_NAMES, MONTH_SHORT } from '../monthText'
import { listPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import { useOptionalProperty } from '../property'
import { useSheetLandlord } from '../sheetLandlord'
import { softBreak } from '../softBreak'
import { yearPlan, type YearPlanCell, type YearPlanRow } from '../yearPlan'
import { useMediaQuery } from './MobileNav'
import PrintButtons, { usePrintInPage } from './PrintButtons'
import Table from './Table'

// Nur für diesen Druck (`startPrint` mit `pageCss`, danach entfernt): A4 quer, und gedruckt wird nur der Plan. Weg fällt
// alles, was den Plan weder ist noch enthält (`:has`); was ihn enthält, bleibt als Rahmen stehen. So entstehen keine
// leeren Seiten aus verborgenem Inhalt.
export const YEAR_PLAN_PRINT_CSS = [
  '@page { size: A4 landscape; }',
  '@media print {',
  '  body :not(:has([data-year-plan])):not([data-year-plan]):not([data-year-plan] *) { display: none !important; }',
  '}',
].join('\n')
const NARROW = '(max-width: 639px)'
const QUARTERS = [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]] as const

export const PLAN_SYMBOLS = { due: '●', overdue: '▲', done: '✓' } as const
const LEVEL_BADGE: Record<DutyLevel, string> = { overdue: 'badge red', open: 'badge amber', info: 'badge gray', neutral: 'badge gray' }

export default function YearPlan({ groups, works, today, propertyName = '', onDone, onOpenWork }: {
  groups: readonly DutyGroup[]
  // Für die Druckzeile („Lindenweg 12: Jahresplan 2026“)
  propertyName?: string
  works: readonly WorkEntry[]
  today: string
  onDone?: (items: DutyListItem[]) => void
  onOpenWork?: (work: WorkEntry) => void
}) {
  const [year, setYear] = useState(() => Number(today.slice(0, 4)))
  const narrow = useMediaQuery(NARROW)
  const property = useOptionalProperty()?.property
  // Wie im Kopf der Listen und Berichte (#1223)
  const landlordOf = useSheetLandlord()
  const landlord = property ? landlordOf([property.id]) : null
  const rows = yearPlan(groups, works, year, today)
  const printPlan = usePrintInPage('[data-year-plan]')

  const cell = (row: YearPlanRow, month: number) => {
    const c: YearPlanCell | undefined = row.months.find((m) => m.month === month)
    const when = `${MONTH_NAMES[month - 1]} ${year}`
    if (!c) return <span aria-hidden="true" className="muted">·</span>
    if (c.state === 'done') {
      const work = works.find((w) => w.id === c.ref.id)
      const label = `${row.label}, ${row.where}: erledigt im ${when}`
      return work && onOpenWork
        ? <button type="button" className="plan-cell" onClick={() => onOpenWork(work)} aria-label={`${label}, Arbeit öffnen`}><span className="badge green">{PLAN_SYMBOLS.done}</span></button>
        : <span className="badge green" role="img" aria-label={label}>{PLAN_SYMBOLS.done}</span>
    }
    const word = c.state === 'overdue' ? 'überfällig seit' : 'fällig im'
    // Überfällig seit einem Vorjahr: Die Marke steht im Monat von heute, genannt wird der Termin (`overdueSince`).
    const label = `${row.label}, ${row.where}: ${word} ${row.overdueSince && c.state === 'overdue' ? row.overdueSince : when}`
    const badge = <span className={LEVEL_BADGE[c.level]}>{c.state === 'overdue' ? PLAN_SYMBOLS.overdue : PLAN_SYMBOLS.due}</span>
    // Erledigt eintragen nur, wo eine Arbeit die Pflicht erledigen kann (wie in der Liste, `dutyDoneByWork`).
    const doneable = onDone !== undefined && row.bundle.rows.every((r) => r.settable && dutyDoneByWork(r.item.dutyKey))
    return doneable
      ? <button type="button" className="plan-cell" onClick={() => onDone?.(row.bundle.rows.map((r) => r.item))} aria-label={`${label}, Erledigt eintragen`}>{badge}</button>
      : <span role="img" aria-label={label}>{badge}</span>
  }

  const table = (months: readonly number[], caption: string, className = '') => (
    <Table key={caption} aria-label={caption} className={`print-compact year-plan-table ${className}`.trim()}>
      <colgroup>
        <col className="year-plan-first" />
        {months.map((m) => <col key={m} />)}
      </colgroup>
      <thead>
        <tr>
          <th>Prüfung</th>
          {months.map((m) => <th key={m} className="text-center"><abbr title={MONTH_NAMES[m - 1]}>{MONTH_SHORT[m - 1]}</abbr></th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <td>
              {softBreak(row.label)}
              <p className="muted m-0">
                {softBreak(row.where)}{row.missing && ` · ${row.missing}`}{row.overdueSince && ` · überfällig seit ${row.overdueSince}`}
              </p>
            </td>
            {months.map((m) => <td key={m} className="text-center">{cell(row, m)}</td>)}
          </tr>
        ))}
      </tbody>
    </Table>
  )

  return (
    <div data-year-plan="">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <button type="button" className="btn small secondary no-print" onClick={() => setYear((y) => y - 1)} aria-label="Vorjahr">‹</button>
        <span className="no-print" aria-live="polite">{String(year)}</span>
        <button type="button" className="btn small secondary no-print" onClick={() => setYear((y) => y + 1)} aria-label="Folgejahr">›</button>
        <span className="no-print ml-auto flex flex-wrap gap-2">
          <PrintButtons className="btn small secondary" pdfClassName="btn small secondary" label="🖨 Jahresplan drucken"
            onPrint={(output) => printPlan(output, { title: `Jahresplan ${year}`, pdfName: listPdfName({ when: localToday(), title: `Jahresplan ${year}`, place: propertyName }), pageCss: YEAR_PLAN_PRINT_CSS })} />
        </span>
      </div>
      <p className="print-only">{`${propertyName ? `${propertyName}: ` : ''}Jahresplan ${year}`}</p>
      {landlord !== null && <p className="print-only">{softBreak(`Vermieter: ${landlord}`)}</p>}
      {rows.length === 0
        ? <p className="muted">Keine Prüfung mit Termin.</p>
        : narrow
          ? (
            <>
              {QUARTERS.map((months, i) => table(months, `Jahresplan ${year}, ${i + 1}. Quartal`, 'no-print year-plan-quarter'))}
              {table(QUARTERS.flat(), `Jahresplan ${year}`, 'print-only')}
            </>
          )
          : table(QUARTERS.flat(), `Jahresplan ${year}`)}
      <p className="muted" data-year-plan-legend="">{`${PLAN_SYMBOLS.due} fällig · ${PLAN_SYMBOLS.overdue} überfällig · ${PLAN_SYMBOLS.done} erledigt.`} Ohne Datum der letzten Prüfung steht eine Zeile ohne Termin; eigene Termine stehen in der Liste.</p>
    </div>
  )
}
