// Zahlungserinnerung zu einer offenen Nachzahlung (#763): Seitenfenster im Mietkonto mit dem Tag „Bitte zahlen bis“ und
// der Vorschau, gedruckt als Brief mit dem Briefkopf des Anschreibens (`LetterHead`), Logo und Briefpapier des Objekts wie
// die Aufstellung der Kaution (DepositLetter.tsx). Text aus settlementReminder.ts; nichts wird gespeichert.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, fmtEuro } from '../api'
import { DEPOSIT_SENDER_MISSING_TEXT, depositSenderMissing } from '../depositLetter'
import { asLetterDesigns, browserLinesNote, canPagePaper, PAPER_PAGE_CSS, pageEdges, paperVars, printDesign, type PrintedDesign } from '../letterDesignView'
import { letterPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import { startPrint, type PrintOutput } from '../printJob'
import { withProperty } from '../property'
import { defaultPayBy, formerAddressText, payByProblem, REMINDER_IBAN_MISSING, reminderView, type ReminderView } from '../settlementReminder'
import { NoticeBox } from './Notice'
import { softBreak } from '../softBreak'
import type { EffectiveLandlord, EntranceUnit } from '../../../shared/landlord.ts'
import type { Property, SettlementClaim, Tenancy } from '../types'
import DemandLetterTextsSection, { demandTextProblems, demandTextsOf, emptyDemandTexts, useDemandTemplates, type DemandOwnTexts } from './DemandLetterTexts'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import { LetterClose, LetterHead, PrintPages } from './Letter'
import PrintButtons, { useSheetPdf } from './PrintButtons'
import { useLetterDesign } from './RentIncreaseLetter'
import Table from './Table'

function ReminderBody({ view: v }: { view: ReminderView }) {
  return (
    <>
      <p className="letter-subject">{v.subject}</p>
      <p>{v.salutation}</p>
      {v.lead !== null && <p>{softBreak(v.lead)}</p>}
      {v.paragraphs.slice(0, 1).map((p) => <p key={p}>{p}</p>)}
      <div className="reminder-letter-table">
        <Table aria-label={v.tableLabel}>
          <tbody>
            {v.rows.map((r) => <tr key={r.label}><td>{softBreak(r.label)}</td><td className="num">{fmtEuro(r.cents)}</td></tr>)}
            <tr><td><strong>{v.openLabel}</strong></td><td className="num"><strong>{fmtEuro(v.openCents)}</strong></td></tr>
          </tbody>
        </Table>
      </div>
      {v.paragraphs.slice(1).map((p) => <p key={p}>{p}</p>)}
      <LetterClose greeting={v.greeting} signature={v.signature} />
    </>
  )
}

export function ReminderSheet({ view: v, design = null }: { view: ReminderView; design?: PrintedDesign | null }) {
  const paged = !!design?.paper
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
      <div className="letter-body"><ReminderBody view={v} /></div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null}>{letter}</PrintPages> : letter
}

function ReminderPrint({ title, output, pdfName, view, propertyId, onDone }: { title: string; output: PrintOutput; pdfName: string; view: ReminderView; propertyId: string | null | undefined; onDone: () => void }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .reminder-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-reminder')
    const job = startPrint({
      title,
      pdf,
      onDone: () => {
        document.body.classList.remove('print-reminder')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-reminder')
    }
    // `output`: Wer nach dem Drucken speichert, bekommt einen neuen Auftrag, auch wenn das Blatt noch steht (#1150).
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'reminder-print paper-print' : 'reminder-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      <ReminderSheet view={view} design={design} />
    </div>,
    document.body,
  )
}

export default function SettlementReminderDrawer({ claim, tenancy, property, unit = null, units = [], landlord, creditNote = null, onClose }: {
  claim: SettlementClaim
  // #1021: Dem Mieter steht zugleich ein Guthaben zu (`reminderCreditNote`)
  creditNote?: string | null
  tenancy: Pick<Tenancy, 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'end'>
  property: (Pick<Property, 'id' | 'name' | 'address'>) | null
  // #964: die Wohnung des Mietverhältnisses, für die Briefanschrift ohne abweichende Anschrift
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt
  units?: readonly EntranceUnit[]
  landlord: EffectiveLandlord
  onClose: () => void
}) {
  const today = localToday()
  const [payBy, setPayBy] = useState(() => defaultPayBy(today))
  const [own, setOwn] = useState<DemandOwnTexts>(() => emptyDemandTexts('settlementReminder'))
  const errors = useFormError<string>()
  const [printing, setPrinting] = useState<{ view: ReminderView; output: PrintOutput } | null>(null)
  const savingPdf = printing?.output === 'pdf'
  const [paper, setPaper] = useState<boolean | null>(null)
  const propertyId = property?.id
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => { if (alive) setPaper(printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() }).paper !== null) })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [propertyId])
  const templates = useDemandTemplates('settlementReminder', propertyId)
  const blocked = templates?.blocked ?? null
  const problem = payByProblem(payBy, today)
  const view = reminderView({ claim, tenancy, property, unit, units, landlord, today, payBy: problem === null ? payBy : defaultPayBy(today), texts: demandTextsOf(templates, own) })
  const linesNote = browserLinesNote(pageEdges())
  function print(output: PrintOutput) {
    if (blocked !== null) return
    const problems = [
      ...(problem === null ? [] : [{ field: 'payBy', short: 'Tag prüfen', text: `Bitte zahlen bis: ${problem}` }]),
      ...demandTextProblems('settlementReminder', own, view.purposeProblem),
    ]
    if (problems.length > 0) { errors.report(problems); return }
    errors.clear()
    setPrinting({ view, output })
  }
  return (
    <Drawer open title={`Zahlungserinnerung an ${claim.tenantName}`} width={620} cancelLabel="Schließen" onClose={onClose}
      value={{ payBy, own }} errors={errors} busy={savingPdf} onSubmit={() => print('print')} hint="Strg+S druckt · Esc schließt"
      actions={<>
        <PrintButtons className="btn" disabled={blocked !== null || savingPdf} describedBy={blocked !== null ? 'settlement-reminder-blocked' : undefined} onPrint={print} />
        {blocked !== null && <span id="settlement-reminder-blocked" className="muted">{blocked}</span>}
      </>}>
      <p className="m-0">{view.summary}</p>
      {creditNote && <NoticeBox level="warning" title="Guthaben desselben Mieters offen" action={creditNote} />}
      <Field label="Bitte zahlen bis" required hint="Ein Tag Ihrer Wahl; vorgeschlagen sind zwei Wochen ab heute." {...errors.field('payBy')}>
        <input type="date" value={payBy} onChange={(e) => setPayBy(e.target.value)} />
      </Field>
      <p className="muted m-0">Die Erinnerung nennt nur das Ergebnis, verbuchte Zahlungen, den offenen Rest und Ihre Bitte um Zahlung. Kosten, Zinsen oder Folgen nennt sie von sich aus nicht. Sie wird nicht gespeichert.</p>
      {templates && <DemandLetterTextsSection state={templates} propertyId={propertyId} own={own} values={view.values} errors={errors} onChange={setOwn} />}
      {formerAddressText(tenancy, claim.unitName, today) && <NoticeBox level="warning" title="Anschrift nach dem Auszug fehlt" action={formerAddressText(tenancy, claim.unitName, today)} />}
      {landlord.iban.trim() === '' && <NoticeBox level="warning" title="Bankverbindung fehlt" action={REMINDER_IBAN_MISSING} />}
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {depositSenderMissing(view, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
      {blocked === null && <section aria-label="Vorschau" className="field-group"><h3>Vorschau</h3><div className="letter-body"><ReminderBody view={view} /></div></section>}
      {printing && <ReminderPrint title={`Zahlungserinnerung ${claim.tenantName}`} output={printing.output} pdfName={letterPdfName({ when: today, what: 'Zahlungserinnerung', unit: claim.unitName, tenant: claim.tenantName })} view={printing.view} propertyId={propertyId} onDone={() => setPrinting(null)} />}
    </Drawer>
  )
}
