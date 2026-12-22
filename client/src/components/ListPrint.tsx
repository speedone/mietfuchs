// „🖨 Liste drucken“ (#1125): druckt eine Liste (`PrintList`, printList.ts) als Blatt am Ende von `body` (`print-list` in
// tenant-overview.css, A4 quer), wie die Berichte. Kennt keine Seite: Titel, Kopf, Spalten und Zeilen bringt der Aufrufer mit.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmtDate } from '../api'
import type { PrintList } from '../printList'
import { localToday } from '../periodForm'
import { startPrint } from '../printJob'
import { softBreak } from '../softBreak'
import Table from './Table'

const PAGE_CSS = '@page { size: A4 landscape; }'
const BODY_CLASS = 'print-list'

function Printer({ list, onDone }: { list: PrintList; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove(BODY_CLASS)
    document.body.classList.add(BODY_CLASS)
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: [list.title, list.facts.find((f) => f.label === 'Objekt')?.value].filter(Boolean).join(' '), pageCss: PAGE_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [list])
  return createPortal(
    <div className="list-print">
      <h2>{list.title}</h2>
      <dl className="overview-head">
        {list.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{softBreak(f.value)}</dd></div>)}
        <div><dt>Stand</dt><dd>{fmtDate(localToday())}</dd></div>
      </dl>
      <Table aria-label={list.title}>
        <thead><tr>{list.columns.map((c) => <th key={c.label} scope="col" className={c.num && 'num'}>{c.label}</th>)}</tr></thead>
        <tbody>
          {list.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => <td key={j} className={list.columns[j]?.num && 'num'}>{cell.split('\n').map((line, k) => <div key={k}>{softBreak(line)}</div>)}</td>)}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>,
    document.body,
  )
}

export default function ListPrint({ list, className = '' }: { list: PrintList; className?: string }) {
  // Der Stand beim Klick: Ändert sich die Liste danach, druckt nichts von selbst noch einmal.
  const [printing, setPrinting] = useState<PrintList | null>(null)
  return (
    <>
      <button type="button" className={`btn small secondary no-print ${className}`.trim()} disabled={list.rows.length === 0 || printing !== null} onClick={() => setPrinting(list)}>🖨 Liste drucken</button>
      {printing && <Printer list={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
