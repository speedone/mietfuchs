// Auszug des Mietkontos und Zahlungserinnerung zur Miete im Druck (#696): je ein Brief mit dem Briefkopf des Anschreibens
// (`LetterHead`, letter.css), Logo und Briefpapier des Objekts wie die Aufstellung der Kaution und die Zahlungserinnerung
// zur Nachzahlung (SettlementReminder.tsx). Text und Zahlen kommen aus rentLetter.ts (die Zahlen vom Server, hier wird
// nichts gerechnet). Das Blatt hängt am Ende von body und erscheint nur im Druck (`print-rent-letter`, letter.css);
// gespeichert wird nichts.
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { PAPER_PAGE_CSS, paperVars, type PrintedDesign } from '../letterDesignView'
import { startPrint, type PrintOutput } from '../printJob'
import type { FreeLetterContent } from '../../../shared/types.ts'
import type { ClaimLetter } from '../claimLetter'
import { letterParagraphs } from '../freeLetter'
import type { RentReminderLetter, RentStatementLetter } from '../rentLetter'
import type { StandingTable, TenancyStanding } from '../tenancyStanding'
import { softBreak } from '../softBreak'
import { LetterClose, LetterHead, PrintPages, StatementHead } from './Letter'
import PaymentQr from './PaymentQr'
import { useSheetPdf } from './PrintButtons'
import { useLetterDesign } from './RentIncreaseLetter'
import Table from './Table'

// `claims` (#1071): Schreiben oder Zahlungserinnerung zu Forderungen gegen den Mieter (claimLetter.ts), derselbe Druckweg.
export type RentLetterView = { kind: 'statement'; letter: RentStatementLetter } | { kind: 'reminder'; letter: RentReminderLetter } | { kind: 'claims'; letter: ClaimLetter }
// `standing` (#1140): der Stand des Mietverhältnisses (tenancyStanding.ts), ein Blatt ohne Anrede, Gruß und Unterschrift.
  | { kind: 'standing'; letter: TenancyStanding }
// `free` (#1226): ein freier Brief (freeLetter.ts), nur Text.
  | { kind: 'free'; letter: FreeLetterContent }

function StatementBody({ letter: v }: { letter: RentStatementLetter }) {
  return (
    <>
      <p>{v.intro}</p>
      <div className="rent-letter-table">
        <Table aria-label="Mietkonto je Monat">
          <thead>
            <tr><th>Monat</th><th className="num">Soll</th><th>Zahlungen</th><th className="num">Offen</th></tr>
          </thead>
          <tbody>
            {v.rows.map((r) => (
              <tr key={r.month}>
                <td>{r.month}</td>
                <td className="num">{r.soll}</td>
                <td>{r.payments.length === 0 ? 'keine' : r.payments.map((p, k) => <div key={k}>{p}</div>)}</td>
                <td className="num">{r.open}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {v.notDueNote && <p className="rent-letter-note">{v.notDueNote}</p>}
      {v.deferredNote && <p className="rent-letter-note">{v.deferredNote}</p>}
      {v.notDemandableNote && <p className="rent-letter-note">{v.notDemandableNote}</p>}
      {v.transferNotes.map((n) => <p key={n} className="rent-letter-note">{n}</p>)}
      {v.claims.length > 0 && (
        <div className="rent-letter-table">
          <Table aria-label="Nachzahlungen und Guthaben aus Abrechnungen">
            <thead>
              <tr><th>Abrechnung</th><th>Ergebnis</th><th>Stand</th></tr>
            </thead>
            <tbody>
              {v.claims.map((c) => (
                <tr key={c.key}>
                  <td>{softBreak(c.label)}</td>
                  <td>{c.result}{c.paid && <div>{c.paid}</div>}{c.notes.map((n) => <div key={n}>{n}</div>)}</td>
                  <td>{c.state}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </>
  )
}
// Die Summen des Auszugs; sie stehen im Schlussblock bei Gruß und Unterschrift (`LetterClose`).
function StatementSummary({ letter: v }: { letter: RentStatementLetter }) {
  if (v.summary.length === 0) return null
  return (
    <div className="rent-letter-table">
      <Table aria-label="Summen des Mietkontos">
        <tbody>
          {v.summary.map((l) => <tr key={l.label}><td>{l.label}</td><td className="num">{l.value}</td></tr>)}
        </tbody>
      </Table>
    </div>
  )
}

function ReminderBody({ letter: v }: { letter: RentReminderLetter }) {
  return (
    <>
      {v.lead !== null && <p>{softBreak(v.lead)}</p>}
      <p>{v.intro}</p>
      <div className="rent-letter-table">
        <Table aria-label="Offene Monate">
          <thead>
            <tr><th>Monat</th><th>Fällig am</th><th className="num">Offen</th></tr>
          </thead>
          <tbody>
            {v.rows.map((r) => <tr key={r.month}><td>{r.month}</td><td>{r.due}</td><td className="num">{r.open}</td></tr>)}
            <tr className="rent-letter-total"><td><strong>Summe</strong></td><td></td><td className="num"><strong>{v.total}</strong></td></tr>
            {v.offset && <tr><td colSpan={2}>{v.offset.label}</td><td className="num">{v.offset.value}</td></tr>}
            {v.offset && <tr className="rent-letter-total"><td><strong>Zu zahlen</strong></td><td></td><td className="num"><strong>{v.offset.remaining}</strong></td></tr>}
          </tbody>
        </Table>
      </div>
      {v.offset && <p>{v.offset.note}</p>}
      <p>{v.payment}</p>
      {v.qr && <PaymentQr data={v.qr} />}
      {v.extra.map((p, k) => <p key={k}>{softBreak(p)}</p>)}
    </>
  )
}

function ClaimsBody({ letter: v }: { letter: ClaimLetter }) {
  return (
    <>
      {v.lead !== null && <p>{softBreak(v.lead)}</p>}
      <p>{v.intro}</p>
      <div className="rent-letter-table">
        <Table aria-label="Offene Forderungen">
          <thead>
            <tr><th>Forderung</th><th className="num">Betrag</th><th>Gezahlt</th><th className="num">{v.dueOnly ? 'Fällig' : 'Offen'}</th></tr>
          </thead>
          <tbody>
            {v.rows.map((r) => <tr key={r.key}><td>{softBreak(r.label)}{r.number !== null && <div>{softBreak(`Nummer: ${r.number}`)}</div>}</td><td className="num">{r.amount}</td><td>{r.paid ?? 'nichts'}</td><td className="num">{r.open}</td></tr>)}
            <tr className="rent-letter-total"><td><strong>{v.dueOnly ? 'Summe fällig' : 'Summe offen'}</strong></td><td></td><td></td><td className="num"><strong>{v.total}</strong></td></tr>
          </tbody>
        </Table>
      </div>
      <p>{v.payment}</p>
      {v.qr && <PaymentQr data={v.qr} />}
      {v.extra.map((p, k) => <p key={k}>{softBreak(p)}</p>)}
    </>
  )
}

function StandingTableView({ table: t }: { table: StandingTable }) {
  // Ohne Kopf stehen Bezeichnung und Wert nebeneinander, kurz genug für eine Seite (`rent-standing-lines`); stehen Beträge
  // darin, ist die ganze Spalte rechtsbündig, auch die Wörter zwischen ihnen.
  const amounts = t.rows.some((r) => /€$/.test(r[1] ?? ''))
  const num = (k: number): string | undefined => (t.head ? (t.head[k]?.num ? 'num' : undefined) : k > 0 && amounts ? 'num wraps' : undefined)
  return (
    <div className={t.head ? 'rent-letter-table' : 'rent-letter-table rent-standing-lines'}>
      <Table aria-label={t.label}>
        {t.head && <thead><tr>{t.head.map((h) => <th key={h.text} className={h.num ? 'num' : undefined}>{h.text}</th>)}</tr></thead>}
        <tbody>
          {t.rows.map((r, n) => (
            <tr key={n}>{r.map((c, k) => <td key={k} className={num(k)}>{c.split('\n').map((l, j) => (j === 0 ? softBreak(l) : <div key={j}>{softBreak(l)}</div>))}</td>)}</tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}
function StandingBody({ letter: v }: { letter: TenancyStanding }) {
  return (
    <div className="rent-standing">
      <p className="letter-subject">{v.subject}</p>
      <StandingTableView table={v.facts} />
      {v.sections.map((s) => (
        <section key={s.title} aria-label={s.title} className="rent-standing-section">
          <h3>{s.title}</h3>
          {s.tables.map((t, n) => <div key={n}>{t.before && <p className="rent-standing-before">{softBreak(t.before)}</p>}<StandingTableView table={t.table} /></div>)}
          {s.notes.map((n) => <p key={n} className="rent-letter-note">{n}</p>)}
        </section>
      ))}
      <div className="letter-close">{v.closing.map((c) => <p key={c}>{c}</p>)}</div>
    </div>
  )
}

// Der letzte Absatz bleibt beim Gruß, solange er kurz ist; ein langer darf über die Seite laufen.
function FreeBody({ letter: v }: { letter: FreeLetterContent }) {
  const paragraphs = letterParagraphs(v.body)
  const last = paragraphs.length > 1 && (paragraphs.at(-1) ?? '').length <= 600 ? paragraphs.pop() : undefined
  return (
    <>
      {v.subject && <p className="letter-subject">{softBreak(v.subject)}</p>}
      <p>{softBreak(v.salutation)}</p>
      {paragraphs.map((p, k) => <p key={k}>{softBreak(p)}</p>)}
      <LetterClose greeting={v.greeting} signature={v.signature}>{last !== undefined && <p>{softBreak(last)}</p>}</LetterClose>
    </>
  )
}

// Betreff bis Unterschrift; dieselbe Fassung zeigt das Druckfenster als Vorschau.
export function RentLetterBody({ view }: { view: RentLetterView }) {
  if (view.kind === 'standing') return <StandingBody letter={view.letter} />
  if (view.kind === 'free') return <FreeBody letter={view.letter} />
  const v = view.letter
  return (
    <>
      <p className="letter-subject">{v.subject}</p>
      <p>{v.salutation}</p>
      {view.kind === 'statement' ? <StatementBody letter={view.letter} /> : view.kind === 'claims' ? <ClaimsBody letter={view.letter} /> : <ReminderBody letter={view.letter} />}
      {/* Der Schluss bleibt im Druck zusammen (letter.css): Passt er nicht mehr auf die Seite, wechselt er als Ganzes,
          beim Auszug also die Summen samt Gruß und Unterschrift; nie stehen Gruß oder Unterschrift allein. */}
      <LetterClose greeting={v.greeting} signature={v.signature}>
        {view.kind === 'statement' ? <StatementSummary letter={view.letter} /> : view.letter.closing !== null && <p>{softBreak(view.letter.closing)}</p>}
      </LetterClose>
    </>
  )
}

export function RentLetterSheet({ view, design = null }: { view: RentLetterView; design?: PrintedDesign | null }) {
  // Mit Briefpapier druckt die Seite ohne Seitenrand, und ein Auszug mit vielen Zahlungen läuft über mehr als eine
  // Seite: Die Ränder hält dann je Druckseite der Rahmen der Hülle `PrintPages` (`letter-paged`, letter.css), derselbe
  // Weg wie bei der Aufstellung der Kaution. Ohne Briefpapier bleibt der Aufbau ohne Hülle.
  const paged = !!design?.paper
  const v = view.letter
  // #1140: Der Stand geht über mehr als eine Seite, und jede trägt Mieter, Mietsache und Stichtag: Kopf und Hülle wie die
  // Abrechnung ohne Anschreiben, der Vermerk im Fuß der Hülle (`PrintPages`; Safari druckt ihn einmal am Ende).
  if (view.kind === 'standing') {
    return (
      <>
        <StatementHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
        <PrintPages footnote={softBreak(view.letter.footnote)} paper={paged} follow={design?.follow ?? null}><RentLetterBody view={view} /></PrintPages>
      </>
    )
  }
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
      <div className="letter-body"><RentLetterBody view={view} /></div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null}>{letter}</PrintPages> : letter
}

// Druckt den Brief, sobald Logo und Briefpapier geladen sind, wie die Zahlungserinnerung zur Nachzahlung: über
// `startPrint` (Dateiname aus `title`), danach `onDone`.
export function RentLetterPrint({ title, output, pdfName, view, propertyId, onDone }: { title: string; output: PrintOutput; pdfName: string; view: RentLetterView; propertyId: string | null | undefined; onDone: () => void }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .rent-letter-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-rent-letter')
    const job = startPrint({
      title,
      pdf,
      onDone: () => {
        document.body.classList.remove('print-rent-letter')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-rent-letter')
    }
    // `output`: Wer nach dem Drucken speichert, bekommt einen neuen Auftrag, auch wenn das Blatt noch steht (#1150).
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'rent-letter-print paper-print' : 'rent-letter-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      <RentLetterSheet view={view} design={design} />
    </div>,
    document.body,
  )
}
