// Jahresplan im Reiter „Anstehend“ (#801, Entwurf 2026-12-05 9.3, Logik in yearPlan.ts): je Zeile der Liste die zwölf
// Monate eines Jahres. Ein Punkt ist fällig (Farbe wie die Liste: rot überfällig, sonst gelb), ein Haken erledigt. Klick
// auf einen fälligen Punkt öffnet „Erledigt eintragen“ vorbelegt, auf einen Haken die Arbeit. Das Jahr blättert mit ‹ ›
// (keine Auswahl des Zeitraums, S18). Am Handy (unter 640 px) stehen die Quartale untereinander, gezeichnet nach
// `useMediaQuery`, damit nichts doppelt im Baum steht; „Jahresplan drucken“ druckt eine A4-Seite quer.
import { useState } from 'react'
import { dutyDoneByWork } from '../../../shared/works.ts'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { WorkEntry } from '../../../shared/types.ts'
import type { DutyGroup } from '../dutyView'
import { MONTH_NAMES, MONTH_SHORT } from '../monthText'
import { startPrint } from '../printJob'
import { softBreak } from '../softBreak'
import { yearPlan, type YearPlanCell, type YearPlanRow } from '../yearPlan'
import { useMediaQuery } from './MobileNav'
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

export default function YearPlan({ groups, works, today, onDone, onOpenWork }: {
  groups: readonly DutyGroup[]
  works: readonly WorkEntry[]
  today: string
  onDone?: (items: DutyListItem[]) => void
  onOpenWork?: (work: WorkEntry) => void
}) {
  const [year, setYear] = useState(() => Number(today.slice(0, 4)))
  const narrow = useMediaQuery(NARROW)
  const rows = yearPlan(groups, works, year, today)

  const cell = (row: YearPlanRow, month: number) => {
    const c: YearPlanCell | undefined = row.months.find((m) => m.month === month)
    const when = `${MONTH_NAMES[month - 1]} ${year}`
    if (!c) return <span aria-hidden="true" className="muted">·</span>
    if (c.state === 'done') {
      const work = works.find((w) => w.id === c.ref.id)
      const label = `${row.label}, ${row.where}: erledigt im ${when}`
      return work && onOpenWork
        ? <button type="button" className="btn small ghost" onClick={() => onOpenWork(work)} aria-label={`${label}, Arbeit öffnen`}><span className="badge green">✓</span></button>
        : <span className="badge green" role="img" aria-label={label}>✓</span>
    }
    const word = c.state === 'overdue' ? 'überfällig seit' : 'fällig im'
    const label = `${row.label}, ${row.where}: ${word} ${when}`
    const badge = <span className={c.state === 'overdue' ? 'badge red' : 'badge amber'}>●</span>
    // Erledigt eintragen nur, wo eine Arbeit die Pflicht erledigen kann (wie in der Liste, `dutyDoneByWork`).
    const doneable = onDone !== undefined && row.bundle.rows.every((r) => r.settable && dutyDoneByWork(r.item.dutyKey))
    return doneable
      ? <button type="button" className="btn small ghost" onClick={() => onDone?.(row.bundle.rows.map((r) => r.item))} aria-label={`${label}, Erledigt eintragen`}>{badge}</button>
      : <span role="img" aria-label={label}>{badge}</span>
  }

  const table = (months: readonly number[], caption: string) => (
    <Table key={caption} aria-label={caption} className="print-compact">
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
              <p className="muted m-0">{softBreak(row.where)}{row.missing && ` · ${row.missing}`}</p>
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
        <h3 className="m-0" aria-live="polite">{`Jahresplan ${year}`}</h3>
        <button type="button" className="btn small secondary no-print" onClick={() => setYear((y) => y + 1)} aria-label="Folgejahr">›</button>
        <button type="button" className="btn small secondary no-print ml-auto" onClick={() => startPrint({ title: `Jahresplan ${year}`, pageCss: YEAR_PLAN_PRINT_CSS })}>
          🖨 Jahresplan drucken
        </button>
      </div>
      {rows.length === 0
        ? <p className="muted">Keine Prüfung mit Termin.</p>
        : narrow
          ? QUARTERS.map((months, i) => table(months, `Jahresplan ${year}, ${i + 1}. Quartal`))
          : table(QUARTERS.flat(), `Jahresplan ${year}`)}
      <p className="muted">● fällig (rot: überfällig) · ✓ erledigt. Ohne Datum der letzten Prüfung steht eine Zeile ohne Termin; eigene Termine stehen in der Liste.</p>
    </div>
  )
}
