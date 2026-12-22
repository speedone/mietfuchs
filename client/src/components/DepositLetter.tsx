// Die Aufstellung zum Auszug der Kaution (#228): am Bildschirm im Seitenfenster (`SettlementView`), gedruckt als Brief
// mit dem Briefkopf des Anschreibens (`LetterHead`, letter.css), Logo und Briefpapier des Objekts wie beim Schreiben der
// Mieterhöhung. Der Text kommt aus depositLetter.ts. Das Blatt hängt am Ende von body und erscheint nur im Druck
// (`print-deposit`, letter.css).
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fmtDate, fmtEuro } from '../api'
import type { DepositLetterView } from '../depositLetter'
import type { DepositReleaseView } from '../depositRelease'
import type { DepositSettlement } from '../depositSettlement'
import { PAPER_PAGE_CSS, paperVars, type PrintedDesign } from '../letterDesignView'
import { startPrint, type PrintOutput } from '../printJob'
import { softBreak } from '../softBreak'
import { LetterHead, PrintPages } from './Letter'
import { useSheetPdf } from './PrintButtons'
import { useLetterDesign } from './RentIncreaseLetter'
import Table from './Table'

// Die Aufstellung selbst, gleich am Bildschirm und im Druck.
// Gedruckt geht das Blatt an den Mieter; „Ihnen“ hieße dort ihn (Durchsicht G2). Freie Notizen, die letzte Abrechnung
// und Ausstehendes sind Orientierung für den Vermieter und stehen nicht darauf (Abschlussdurchsicht G4).
export function SettlementView({ settlement: s, printed = false }: { settlement: DepositSettlement; printed?: boolean }) {
  return (
    <>
      <Table aria-label="Buchungen der Kaution">
        <tbody>
          {s.rows.map((r, i) => (
            <tr key={i}><td>{fmtDate(r.date)}</td><td>{softBreak(`${r.label}${printed ? (r.printNote ? ` (${r.printNote})` : '') : r.note ? ` (${r.note})` : ''}`)}</td><td className="num">{fmtEuro(r.cents)}</td></tr>
          ))}
        </tbody>
      </Table>
      <p className="m-0">{printed ? 'Beim Vermieter liegen' : 'Bei Ihnen liegen'} {fmtEuro(s.balanceCents)}.</p>
      {s.hold && <p className="m-0">Einbehalten: {fmtEuro(s.hold.cents)} ({s.hold.note})</p>}
      <p className="m-0"><strong>Bleibt auszuzahlen: {fmtEuro(s.payoutCents)}</strong></p>
      {!printed && s.lastStatement && <p className="muted m-0">{s.lastStatement}</p>}
      {!printed && s.lastHeatingStatement && <p className="muted m-0">{s.lastHeatingStatement}</p>}
      {!printed && s.pending.map((line) => <p key={line} className="muted m-0">{line}</p>)}
      {/* #900: offene Forderungen als Orientierung für den Vermieter, nicht auf dem Blatt an den Mieter. */}
      {!printed && s.claims.length > 0 && <p className="muted m-0">Offene Forderungen: {s.claims.join('; ')}</p>}
      {!printed && s.beyondDeposit && <p className="m-0">{s.beyondDeposit}</p>}
      {!printed && s.credits.length > 0 && <p className="muted m-0">Zu viel gezahlt: {s.credits.join('; ')}</p>}
      {!printed && s.creditText && <p className="m-0">{s.creditText}</p>}
    </>
  )
}

export function DepositLetterSheet({ view: v, settlement, design = null }: { view: DepositLetterView; settlement: DepositSettlement; design?: PrintedDesign | null }) {
  // Mit Briefpapier druckt die Seite ohne Seitenrand, und mit vielen Buchungen läuft der Brief über mehr als eine Seite:
  // Die Ränder der Gestaltung hält dann auf jeder Druckseite der Rahmen der Hülle `PrintPages`, in ihrem Kopf liegt das
  // Briefpapier der Folgeseiten; `letter-paged` stellt den Brief im Rahmen an die Blattkante (letter.css, derselbe Weg
  // wie beim Schreiben der Mieterhöhung). Ohne Briefpapier bleibt der Aufbau ohne Hülle.
  const paged = !!design?.paper
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
      <div className="letter-body">
        <p className="letter-subject">{v.subject}</p>
        <p>{v.salutation}</p>
        <p>{v.intro}</p>
        <div className="deposit-letter-settlement"><SettlementView settlement={settlement} printed /></div>
        <p>{v.result}</p>
        <p className="letter-greeting">{v.greeting}</p>
        <p className="letter-signature">{v.signature}</p>
      </div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null}>{letter}</PrintPages> : letter
}

// Das Schreiben zur Freigabe der Kaution (#899, Text in depositRelease.ts): derselbe Briefkopf und dieselbe Hülle wie die
// Aufstellung, statt der Tabelle nur Absätze. Die Zeile „Zurückbehalten: …“ ist einer davon.
export function DepositReleaseSheet({ view: v, design = null }: { view: DepositReleaseView; design?: PrintedDesign | null }) {
  const paged = !!design?.paper
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
      <div className="letter-body">
        <p className="letter-subject">{v.subject}</p>
        <p>{v.salutation}</p>
        {v.body.map((text, i) => <p key={i}>{text}</p>)}
        <p className="letter-greeting">{v.greeting}</p>
        <p className="letter-signature">{v.signature}</p>
      </div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null}>{letter}</PrintPages> : letter
}

// Druckt den Brief, sobald Logo und Briefpapier geladen sind, wie `RentIncreasePrint`: über `startPrint` (Dateiname aus
// `title`, aufgeräumt erst bei der nächsten Bedienung, nicht bei `afterprint`; printJob.ts), danach `onDone`. Mit
// `output` „pdf“ schreibt derselbe Auftrag im Programmfenster die Datei `pdfName` (#1017).
type PrintProps = { title: string; output: PrintOutput; pdfName: string; propertyId: string | null | undefined; onDone: () => void }
export function DepositLetterPrint({ view, settlement, ...print }: PrintProps & { view: DepositLetterView; settlement: DepositSettlement }) {
  return <DepositPrint {...print} sheet={(design) => <DepositLetterSheet view={view} settlement={settlement} design={design} />} />
}
export function DepositReleasePrint({ view, ...print }: PrintProps & { view: DepositReleaseView }) {
  return <DepositPrint {...print} sheet={(design) => <DepositReleaseSheet view={view} design={design} />} />
}

// Gemeinsam für beide Briefe der Kaution: dasselbe Blatt am Ende von body (`print-deposit`, letter.css).
function DepositPrint({ title, output, pdfName, propertyId, onDone, sheet }: PrintProps & { sheet: (design: PrintedDesign) => ReactNode }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .deposit-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-deposit')
    const job = startPrint({
      title,
      pdf,
      onDone: () => {
        document.body.classList.remove('print-deposit')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-deposit')
    }
    // `output`: Wer nach dem Drucken speichert, bekommt einen neuen Auftrag, auch wenn das Blatt noch steht.
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'deposit-print paper-print' : 'deposit-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      {sheet(design)}
    </div>,
    document.body,
  )
}
