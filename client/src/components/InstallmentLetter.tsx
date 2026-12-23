// Der Ausdruck „Ratenzahlungsvereinbarung“ (#988): Briefkopf des Anschreibens (`LetterHead`), Logo und Briefpapier des
// Objekts wie die Aufstellung der Kaution (DepositLetter.tsx), die Raten als Tabelle zwischen den Absätzen, darunter Platz
// für die Unterschriften beider Seiten. Der Text kommt aus installmentLetter.ts. Das Blatt hängt am Ende von body und
// erscheint nur im Druck (`print-installment`, letter.css).
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { fmtDate, fmtEuro } from '../api'
import type { InstallmentLetterView } from '../installmentLetter'
import { PAPER_PAGE_CSS, paperVars, type PrintedDesign } from '../letterDesignView'
import { startPrint, type PrintOutput } from '../printJob'
import { LetterClose, LetterHead, PrintPages } from './Letter'
import { useSheetPdf } from './PrintButtons'
import { useLetterDesign } from './RentIncreaseLetter'
import Table from './Table'

export function InstallmentLetterSheet({ view: v, design = null }: { view: InstallmentLetterView; design?: PrintedDesign | null }) {
  const paged = !!design?.paper
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
      <div className="letter-body">
        <p className="letter-subject">{v.subject}</p>
        <p>{v.salutation}</p>
        {v.intro.map((text, i) => <p key={i}>{text}</p>)}
        <div className="installment-letter-table">
          <Table aria-label="Raten">
            <thead><tr><th>Rate</th><th>Fällig am</th><th className="num">Betrag</th></tr></thead>
            <tbody>
              {v.rates.map((r, k) => <tr key={k}><td>{`${k + 1}.`}</td><td>{fmtDate(r.dueOn)}</td><td className="num">{fmtEuro(r.cents)}</td></tr>)}
              <tr><td colSpan={2}><strong>Zusammen</strong></td><td className="num"><strong>{fmtEuro(v.totalCents)}</strong></td></tr>
            </tbody>
          </Table>
        </div>
        {v.after.map((text, i) => <p key={i}>{text}</p>)}
        <LetterClose greeting={v.greeting} lines={(
          <div className="installment-signatures">
            <div><span className="installment-signature-line" />{`Ort, Datum, Unterschrift ${v.signatures.landlord}`}</div>
            <div><span className="installment-signature-line" />{`Ort, Datum, Unterschrift ${v.signatures.tenant}`}</div>
          </div>
        )} />
      </div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null}>{letter}</PrintPages> : letter
}

// Druckt den Brief, sobald Logo und Briefpapier geladen sind, wie die Briefe der Kaution: über `startPrint`, danach `onDone`.
export function InstallmentLetterPrint({ title, output, pdfName, view, propertyId, onDone }: { title: string; output: PrintOutput; pdfName: string; view: InstallmentLetterView; propertyId: string | null | undefined; onDone: () => void }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .installment-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-installment')
    const job = startPrint({
      title,
      pdf,
      onDone: () => {
        document.body.classList.remove('print-installment')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-installment')
    }
    // `output`: Wer nach dem Drucken speichert, bekommt einen neuen Auftrag, auch wenn das Blatt noch steht (#1150).
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'installment-print paper-print' : 'installment-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      <InstallmentLetterSheet view={view} design={design} />
    </div>,
    document.body,
  )
}
