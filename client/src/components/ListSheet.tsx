// Das Blatt zu „Liste drucken“ (#1139): Titel, Objekt, Stand, was gesucht und gefiltert ist, darunter die Liste, wie sie auf
// dem Bildschirm steht. Ein Blatt für alle Listen, gefüllt aus `listPlan` (listExport.ts). Portal am Ende von body
// (tables.css, `print-list`), gedruckt wie die Berichte über `startPrint`, erst nach dem Rendern.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { startPrint } from '../printJob'
import { softBreak } from '../softBreak'
import Table from './Table'
import type { PrintedList } from './TableTools'

const WIDE_FROM = 7
export const isWideList = (columns: number): boolean => columns >= WIDE_FROM

export function ListSheet({ printed: { title, head, plan } }: { printed: PrintedList }) {
  return (
    <div className={isWideList(plan.columns.length) ? 'list-print wide' : 'list-print'}>
      <h2>{title}</h2>
      <dl className="overview-head">
        {head.map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{softBreak(h.value)}</dd></div>)}
      </dl>
      {plan.sections.map((s, i) => (
        <section key={s.title ?? i}>
          {s.title !== null && <h3>{s.title}</h3>}
          <Table>
            <thead>
              <tr>{plan.columns.map((c) => <th key={c.id} scope="col" className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {s.groups.flatMap((g) => [
                ...(g.head !== null ? [<tr key={`gruppe:${g.key}`} className="group-head"><th scope="colgroup" colSpan={plan.columns.length}>{softBreak(g.head)}</th></tr>] : []),
                ...g.rows.map((r) => (
                  <tr key={r.key}>{r.cells.map((cell, k) => <td key={plan.columns[k]?.id ?? k} className={plan.columns[k]?.num ? 'num' : undefined}>{softBreak(cell)}</td>)}</tr>
                )),
              ])}
            </tbody>
          </Table>
        </section>
      ))}
      {plan.total !== null && <p className="list-total">{`Gesamt: ${plan.total}`}</p>}
    </div>
  )
}

export default function ListPrinter({ printed, onDone }: { printed: PrintedList; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-list')
    document.body.classList.add('print-list')
    window.addEventListener('afterprint', clear)
    const place = printed.head.find((h) => h.label === 'Objekt')?.value ?? ''
    const job = startPrint({
      title: [printed.title, place].filter(Boolean).join(' '),
      ...(isWideList(printed.plan.columns.length) ? { pageCss: '@page { size: A4 landscape; }' } : {}),
      onDone: () => { clear(); doneRef.current() },
    })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [printed])
  return createPortal(<ListSheet printed={printed} />, document.body)
}
