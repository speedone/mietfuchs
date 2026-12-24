// „🖨 Liste drucken“ (#1125): druckt eine Liste (`PrintList`, printList.ts) als Blatt am Ende von `body` (`print-list` in
// tenant-overview.css, A4 quer), wie die Berichte. Kennt keine Seite: Titel, Kopf, Spalten und Zeilen bringt der Aufrufer mit.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmtDate } from '../api'
import { isDense, isHeaded, isPrintListEmpty, printSections, type PrintColumn, type PrintList, type PrintSection } from '../printList'
import { LIST_PDF, listPdfName, type PdfNoun } from '../pdfExport'
import { localToday } from '../periodForm'
import { startPrint, type PrintOutput } from '../printJob'
import { useSheetLandlord, withLandlord, type SheetProperties } from '../sheetLandlord'
import { softBreak } from '../softBreak'
import PrintButtons, { useSheetPdf } from './PrintButtons'
import Table from './Table'

const PAGE_CSS = '@page { size: A4 landscape; }'
const BODY_CLASS = 'print-list'
const numClass = (c: PrintColumn | undefined): string | undefined => (c?.fill ? 'fill' : c?.num ? (c.wraps ? 'num wraps' : 'num') : undefined)

// Soll eine Gruppe zusammenbleiben, braucht sie ihren eigenen Rumpf
const bodies = (part: PrintSection): (readonly PrintSection['groups'][number][])[] => (part.keepGroups ? part.groups.map((g) => [g]) : [[...part.groups]])

function Printer({ list, tag, output, noun, onDone }: { list: PrintList; tag: string; output: PrintOutput; noun: PdfNoun; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const place = list.facts.find((f) => f.label === 'Objekt' || f.label === 'Objekte')?.value ?? ''
  const pdf = useSheetPdf(output, listPdfName({ when: localToday(), title: tag.trim() ? `${list.title} ${tag}` : list.title, place }), 'body > .list-print', noun)
  useEffect(() => {
    const clear = () => document.body.classList.remove(BODY_CLASS)
    document.body.classList.add(BODY_CLASS)
    // `printToPDF` meldet `afterprint` auch; dort räumt der Auftrag selbst auf
    if (!pdf) window.addEventListener('afterprint', clear)
    const job = startPrint({ title: [list.title, place].filter(Boolean).join(' '), pageCss: PAGE_CSS, pdf, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [list])
  return createPortal(
    <div className={isDense(list) ? 'list-print dense' : 'list-print'}>
      <h2>{list.title}</h2>
      <dl className="overview-head">
        {list.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{softBreak(f.value)}</dd></div>)}
        <div><dt>Gedruckt am</dt><dd>{fmtDate(localToday())}</dd></div>
      </dl>
      {list.intro?.map((n) => <p key={n} className="list-note">{softBreak(n)}</p>)}
      {printSections(list).map((part, p) => {
        const columns = part.columns ?? list.columns
        return (
        <section key={p} className={part.ownPage && p > 0 ? 'own-page' : undefined}>
          {part.title !== null && !isHeaded(part) && <h3>{softBreak(part.title)}</h3>}
          <Table aria-label={part.title ?? list.title}>
            <thead>{part.title !== null && isHeaded(part) && <tr className="list-title"><th scope="colgroup" colSpan={columns.length}>{softBreak(part.title)}</th></tr>}<tr>{columns.map((c) => <th key={c.label} scope="col" className={c.fill ? 'fill' : c.num && 'num'}>{c.label}</th>)}</tr></thead>
            {bodies(part).map((groups, b) => <tbody key={b} className={part.keepGroups && 'keep-together'}>
              {groups.flatMap((g, k) => [
                ...(g.head !== null ? [<tr key={`kopf ${k}`} className="group-head"><th scope="colgroup" colSpan={columns.length}>{softBreak(g.head)}</th></tr>] : []),
                ...g.rows.map((row, i) => (
                  <tr key={`${k} ${i}`} className={g.strong?.includes(i) ? 'list-strong' : undefined}>
                    {row.map((cell, j) => <td key={j} className={numClass(columns[j])}>{cell.split('\n').map((line, n) => <div key={n}>{softBreak(line)}</div>)}</td>)}
                  </tr>
                )),
                ...(g.foot ? [<tr key={`summe ${k}`} className="list-foot">{g.foot.map((cell, j) => <td key={j} className={columns[j]?.num && 'num'}>{cell.split('\n').map((line, n) => <div key={n}>{softBreak(line)}</div>)}</td>)}</tr>] : []),
              ])}
            </tbody>)}
          </Table>
          {part.notes?.map((n) => <p key={n} className="list-note">{softBreak(n)}</p>)}
        </section>
        )
      })}
      {list.total && <p className="list-total">{`Gesamt: ${list.total}`}</p>}
      {list.notes?.map((n) => <p key={n} className="list-note">{softBreak(n)}</p>)}
    </div>,
    document.body,
  )
}

// `list` als Funktion: erst beim Klick gebaut, wo das Blatt aus Hunderten Zeilen entsteht; ob es etwas zu drucken gibt, weiß dann
// der Aufrufer. `quiet`: blasser Knopf in der Werkzeugzeile einer Liste (TableTools.tsx), kürzer beschriftet, statt im Kopf einer Karte; `disabled` nur mit
// `describedBy`, dem Satz, warum. `name`: Name für Vorleser, wo es keine Liste ist (Berichte: „Drucken“).
// `tag`: Zusatz im Namen der PDF wie im Namen der CSV, etwa das Jahr, das der Titel nicht nennt.
// `about`: die Objekte, von denen das Blatt handelt, für den Vermieter im Kopf (#1223, sheetLandlord.tsx); nennt das Blatt selbst welche
// (`PrintList.about`), gelten die.
export default function ListPrint({ list, about, className = '', quiet = false, disabled = false, describedBy, name = 'Liste drucken', noun = LIST_PDF, tag = '' }: { list: PrintList | (() => PrintList); about: SheetProperties; className?: string; quiet?: boolean; disabled?: boolean; describedBy?: string; name?: string; noun?: PdfNoun; tag?: string }) {
  // Der Stand beim Klick: Ändert sich die Liste danach, druckt nichts von selbst noch einmal.
  const [printing, setPrinting] = useState<{ list: PrintList; output: PrintOutput } | null>(null)
  const landlordOf = useSheetLandlord()
  const built = (): PrintList => {
    const sheet = typeof list === 'function' ? list() : list
    return { ...sheet, facts: withLandlord(sheet.facts, landlordOf(sheet.about ?? about)) }
  }
  const empty = typeof list !== 'function' && isPrintListEmpty(list)
  return (
    <>
      <PrintButtons className={`btn ${quiet ? 'ghost' : 'small secondary'} no-print ${className}`.trim()} pdfClassName={`btn ${quiet ? 'ghost' : 'small secondary'} no-print`}
        label={quiet ? '🖨 Drucken' : '🖨 Liste drucken'} pdfLabel={quiet ? 'Als PDF …' : undefined} name={quiet ? name : undefined} pdfName={quiet ? 'Als PDF speichern …' : undefined}
        describedBy={describedBy} disabled={disabled || empty || printing !== null} onPrint={(output) => setPrinting({ list: built(), output })} />
      {printing && <Printer list={printing.list} tag={tag} output={printing.output} noun={noun} onDone={() => setPrinting(null)} />}
    </>
  )
}
