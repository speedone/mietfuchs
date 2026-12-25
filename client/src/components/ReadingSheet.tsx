// Das leere Ableseformular (#320): je Gruppe eine Tabelle mit dem letzten Stand und leeren Feldern für Datum, Stand
// und Unterschrift. Gedruckt wird allein dieses Blatt (reading-sheet.css, `print-reading-sheet`). Eine Unterschrift
// ist nirgends vorgeschrieben; die Spalte steht wie die übrigen, ohne Hinweis darauf.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { fmtDate } from '../api'
import { listPdfName, SHEET_PDF } from '../pdfExport'
import { localToday } from '../periodForm'
import { startPrint, type PrintOutput } from '../printJob'
import { useSheetPdf } from './PrintButtons'
import Table from './Table'
import { tariffNote } from '../tariffInput'
import type { CalibrationMark, ReadingSheet as Sheet } from '../readingSheet'

export function markText(mark: CalibrationMark): string {
  return mark.kind === 'overdue' ? `Eichfrist abgelaufen (Ende ${mark.year})` : `Eichfrist endet ${mark.year}`
}

export default function ReadingSheet({ sheet, propertyName, subtitle }: { sheet: Sheet; propertyName: string; subtitle?: string }) {
  return (
    <div className="reading-sheet-print">
      <h2>Ableseformular</h2>
      <p>{[propertyName, subtitle].filter((x) => x !== undefined && x !== '').join(' · ')}</p>
      <p>Ablesung am: ______________ Abgelesen von: ______________________</p>
      {sheet.groups.map((g) => (
        <section key={g.key}>
          <h3>{g.title}</h3>
          <Table>
            <thead>
              <tr>
                <th scope="col">Bezeichnung und Ort</th><th scope="col">Zählernummer</th><th scope="col">Art</th><th scope="col">Einheit</th>
                <th scope="col">Letzter Stand</th><th scope="col">Datum</th><th scope="col">Stand</th><th scope="col">Unterschrift</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.name}
                    {r.mark && <div className="reading-mark">{markText(r.mark)}</div>}
                  </td>
                  <td>{r.meterNumber}</td>
                  <td>{r.typeLabel}</td>
                  <td>{r.unit}</td>
                  <td>{r.last ? <>{r.last.value.toLocaleString('de-DE')}{tariffNote(r.last) && <><br />{tariffNote(r.last)}</>}<br />{fmtDate(r.last.date)}</> : '-'}</td>
                  <td className="reading-fill" />
                  <td className="reading-fill">{r.twoTariffs && <>HT:<br /><br />NT:</>}</td>
                  <td className="reading-fill" />
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      ))}
    </div>
  )
}

/** Druckt das Blatt oder speichert es als PDF: als Portal an body, erst nach dem Rendern, aufgeräumt danach (printJob.ts). */
export function SheetPrinter({ sheet, propertyName, subtitle, output = 'print', onDone }: { sheet: Sheet; propertyName: string; subtitle?: string; output?: PrintOutput; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const pdf = useSheetPdf(output, listPdfName({ when: localToday(), title: 'Ableseformular', place: [propertyName, subtitle].filter(Boolean).join(' ') }), 'body > .reading-sheet-print', SHEET_PDF)
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-reading-sheet')
    document.body.classList.add('print-reading-sheet')
    const job = startPrint({ title: `Ableseformular ${propertyName}`.trim(), pdf, onDone: () => { clear(); doneRef.current() } })
    return () => { job.cancel(); clear() }
  }, [])
  return createPortal(<ReadingSheet sheet={sheet} propertyName={propertyName} subtitle={subtitle} />, document.body)
}
