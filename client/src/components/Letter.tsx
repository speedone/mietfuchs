// Das Anschreiben als erste Seite jeder Mieterabrechnung (#415): ein Brief nach DIN 5008 Form B. Am
// Bildschirm eine Vorschau im Kasten, im Druck mit den Maßen der Norm in letter.css (Anschriftfeld für
// Fensterumschläge, Informationsblock, Betreff ab 98,46 mm; Falz- und Lochmarken nur auf Wunsch).
//
// Teil 2: Ohne Anschreiben beginnt die Aufstellung mit demselben Kopf (`StatementHead`): Absender,
// Rücksendeangabe und Anschrift im Fensterfeld, Datum; den Betreff setzt die Aufstellung als Überschrift.
// Die Aufstellung trägt im Druck einen Fußvermerk (`PrintPages`), wo der Browser es kann auf jeder Seite.
//
// Druck nach DIN 5008 (#415): Rechts neben dem Anschriftfeld steht der Informationsblock mit Ansprechpartner, Kontakt, Ort
// und Datum (`infoRows` in letterView.ts), wie ein Geschäftsbrief ihn trägt.
import { Fragment, type ReactNode } from 'react'
import type { LabeledRow, LetterParagraph } from '../letterView'
import PaymentQr from './PaymentQr'
import type { PaymentQrData } from '../paymentQr'

export type HeadProps = {
  sender: string // der Absender oben, meist der Name des Vermieters
  senderAddress?: string // seine Anschrift darunter (Teil 2), ohne Angabe nichts
  returnLine: string // die Rücksendeangabe über der Anschrift
  recipient: string[]
  info: LabeledRow[] // Informationsblock: Ansprechpartner, Kontakt, Ort und Datum (schon formatiert)
  foldMarks: boolean
  draftMark?: string | null // „Entwurf, nicht versenden“, nur im Druck
  logo?: string | null // Teil 2b: Adresse des Logos, oben rechts im Briefkopf
  paper?: string | null // Teil 2b: Briefpapier der ersten Seite (Adresse oder gerendertes Bild), nur im Druck
  // #691 mit #735: Ohne Anschreiben liegt das Papier der Folgeseiten auch auf Seite 1; ist es dasselbe, zeichnet der Kopf
  // es nicht noch einmal (eine Ebene). Der Absender bleibt weg, denn das Papier trägt ihn.
  paperFromFollow?: boolean
}

type Props = HeadProps & {
  paragraphs: LetterParagraph[]
  footer?: string | null // Teil 2: Fußzeile mit Kontakt und Bank, nur auf Wunsch
  paymentQr?: PaymentQrData | null // #624: der Zahlungs-QR-Code, direkt nach dem Satz zur Nachzahlung
}

// Eine E-Mail darf nach dem @ und vor jedem Punkt umbrechen, statt über den rechten Rand zu ragen (Druck in Safari, #286).
// Nur nach dem @ genügte nicht: Ein langer Teil davor oder danach brach mitten im Wort um („…wegen|er-musterstadt@…“,
// nachgemessen), denn was dann noch zu lang ist, bricht `overflow-wrap: anywhere` (letter.css). Das bleibt die Notbremse
// für ein Stück, das allein nicht in die Zeile passt. Ein Wert ohne @ (Name, Telefon) bleibt, wie er ist.
export function breakAfterAt(text: string): ReactNode {
  if (!text.includes('@')) return text
  // Stücke, vor denen umgebrochen werden darf: nach jedem @, vor jedem Punkt. Ohne Lookbehind im Muster, das ältere
  // Safari nicht lesen (die ganze Datei fiele dort aus).
  const pieces: string[] = []
  let from = 0
  for (let i = 0; i < text.length; i += 1) {
    const cut = text[i] === '@' ? i + 1 : text[i] === '.' ? i : -1
    if (cut <= from || cut >= text.length) continue
    pieces.push(text.slice(from, cut))
    from = cut
  }
  pieces.push(text.slice(from))
  return pieces.map((p, i) => (i === 0 ? p : <Fragment key={i}><wbr />{p}</Fragment>))
}

const FLOW: readonly LetterParagraph['block'][] = ['intro', 'provisional', 'correction', 'credit', 'creditMovedOut', 'backPayment', 'backPaymentDebit', 'balanced', 'adjustSuggestion', 'adjustCustom', 'reservation', 'receipts', 'attachments', 'closing']

export function LetterHead({ sender, senderAddress, returnLine, recipient, info, foldMarks, draftMark, logo, paper, paperFromFollow = false }: HeadProps) {
  return (
    <>
      {/* Das Briefpapier liegt unter allem auf der ganzen Seite; mit ihm entfällt der Absender von Mietfuchs (der Kopf
          des Briefpapiers nennt ihn). Die Rücksendeangabe im Fenster bleibt. Immer ein Bild (PNG, JPG, gerenderte PDF). */}
      {paper && !paperFromFollow && <img className="letter-paper" src={paper} alt="" aria-hidden="true" />}
      {logo && <img className="letter-logo" src={logo} alt="Logo" />}
      {foldMarks && (
        <>
          <span className="letter-mark letter-fold-1" aria-hidden="true" />
          <span className="letter-mark letter-punch" aria-hidden="true" />
          <span className="letter-mark letter-fold-2" aria-hidden="true" />
        </>
      )}
      {draftMark && <div className="print-only draft-mark letter-draft">{draftMark}</div>}
      {sender && !paper && (
        <div className="letter-head">
          {sender}
          {senderAddress && <div className="letter-head-address">{senderAddress}</div>}
        </div>
      )}
      <div className="letter-window">
        {returnLine && <div className="letter-return">{returnLine}</div>}
        <address className="letter-address">
          {recipient.map((l, i) => <div key={i}>{l}</div>)}
        </address>
      </div>
      <div className="letter-info">
        {info.map((r, i) => (r.label ? (
          <Fragment key={i}>
            <span className="letter-info-label">{r.label}</span>
            <span>{breakAfterAt(r.value)}</span>
          </Fragment>
        ) : (
          <span key={i} className={i === info.length - 1 && i > 0 ? 'letter-info-wide letter-info-date' : 'letter-info-wide'}>{r.value}</span>
        )))}
      </div>
    </>
  )
}

// Der Schluss jedes Briefs: Gruß und Unterschrift, im Druck nie getrennt (`letter-close`, letter.css), sonst stünde auf der
// letzten Seite nur der Name (Durchsicht #1017). `children` stehen davor und wechseln mit, etwa die Summen des
// Kontoauszugs; `lines` sind Zeilen zum Unterschreiben statt eines Namens.
export function LetterClose({ greeting, signature = null, lines = null, children = null }: { greeting: string | null; signature?: string | null; lines?: ReactNode; children?: ReactNode }) {
  return (
    <div className="letter-close">
      {children}
      {greeting && <p className="letter-greeting">{greeting}</p>}
      {signature && <p className="letter-signature">{signature}</p>}
      {lines}
    </div>
  )
}

export default function Letter({ paragraphs, footer, paymentQr = null, ...head }: Props) {
  const text = (b: LetterParagraph['block']) => paragraphs.find((p) => p.block === b)?.text ?? null
  const subject = text('subject')
  const salutation = text('salutation')
  const greeting = text('greeting')
  const signature = text('signature')
  return (
    // Mit Fußzeile hält der Brieftext unten Platz frei (Durchsicht zu PR #427, S1, letter.css).
    <section className={footer ? 'letter letter-with-footer' : 'letter'} aria-label={`Anschreiben an ${head.recipient[0] ?? ''}`}>
      <LetterHead {...head} />
      <div className="letter-body">
        {subject && <p className="letter-subject">{subject}</p>}
        {salutation && <p>{salutation}</p>}
        {paragraphs.filter((p) => FLOW.includes(p.block)).map((p) => (
          <Fragment key={p.block}>
            <p>{p.text}</p>
            {p.block === 'backPayment' && paymentQr && <PaymentQr data={paymentQr} />}
          </Fragment>
        ))}
        <LetterClose greeting={greeting} signature={signature} />
      </div>
      {footer && <div className="letter-footer">{footer}</div>}
    </section>
  )
}

// Ohne Anschreiben (Teil 2): der Kopf des Briefs über der Aufstellung, im Druck mit denselben Maßen; danach
// beginnt die Aufstellung auf der Höhe des Betreffs.
export function StatementHead(props: HeadProps) {
  return (
    <div className="letter letter-top">
      <LetterHead {...props} />
    </div>
  )
}

// Der Fußvermerk der Aufstellung (Teil 2, Durchsicht K8 zu #421) steht im Fuß einer echten Tabelle: Chromium und Firefox
// wiederholen ihn auf jeder Druckseite, eine Tabelle aus CSS dagegen nicht (nachgemessen); Safari druckt ihn einmal am
// Ende der Aufstellung (WebKit wiederholt `tfoot` nicht, Druck in Safari #286). Er steht damit immer mindestens einmal im
// Fluss, und je Seite, wo der Browser es kann. Am Bildschirm ist die Hülle unsichtbar und der Fuß ausgeblendet. Ohne
// Vermerk keine Hülle.
//
// Teil 2b: Mit Briefpapier druckt die Seite ohne Seitenrand; dann liegt die Hülle in einem Rahmen, dessen Innenabstand
// oben und unten sich auf jeder Druckseite wiederholt (`box-decoration-break: clone`, letter.css), und die Zelle hält die
// seitlichen Ränder (`paper`). Im Kopf der Hülle liegt das Briefpapier der Folgeseiten (`follow`), ohne eigene Höhe: Den
// Kopf wiederholen Chromium und Firefox auf jeder Seite, und so trägt nur diese Hülle es, nicht die der Belegkopien
// dahinter (Durchsicht S2; ein fest positioniertes Bild läge unter jeder Seite). `newPage`: Die Hülle beginnt auf einer
// neuen Seite; ein Umbruch vor dem ersten Inhalt der Zelle wirkte nicht (nachgemessen).
export function PrintPages({ footnote, paper = false, follow = null, newPage = false, children }: { footnote: ReactNode | null, paper?: boolean, follow?: string | null, newPage?: boolean, children: ReactNode }) {
  if (footnote === null && !paper) return <>{children}</>
  const table = (
    <table className="print-pages" role="presentation">
      {paper && follow && (
        <thead>
          <tr><td className="print-pages-cell"><div className="print-pages-follow"><img className="paper-follow" src={follow} alt="" aria-hidden="true" /></div></td></tr>
        </thead>
      )}
      <tfoot>
        <tr><td className="print-pages-cell">{footnote !== null && <div className="statement-footnote">{footnote}</div>}</td></tr>
      </tfoot>
      <tbody>
        <tr><td className="print-pages-cell">{children}</td></tr>
      </tbody>
    </table>
  )
  const frame = [paper ? 'print-pages-frame' : '', newPage ? 'print-pages-new' : ''].filter((c) => c !== '').join(' ')
  return frame ? <div className={frame}>{table}</div> : table
}
