// Druckfenster des Mietkontos für ein Mietverhältnis (#696): Auszug des Jahres, Stand des Mietverhältnisses (#1140) oder
// Zahlungserinnerung zur Miete. Das
// Fenster holt die Zahlen beim Öffnen vom Server (`GET /api/rentledger/:year/statement/:tenancyId`) und das Briefpapier;
// Absender und Bankverbindung (`landlord`) und die Posten aus Abrechnungen (`claims`, aus `GET /api/settlement-claims`)
// reicht die Seite herein, die sie ohnehin geladen hat. Es rechnet nichts und speichert nichts. `value` ist die Wahl
// samt Tag und freiem Zusatz: Wer etwas eingibt und schließt, wird gefragt (wie bei jedem Fenster).
import { useEffect, useState } from 'react'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { DEPOSIT_SENDER_MISSING_TEXT, depositSenderMissing } from '../depositLetter'
import { asLetterDesigns, browserLinesNote, canPagePaper, pageEdges, printDesign } from '../letterDesignView'
import { IBAN_MISSING_TITLE } from '../letterView'
import { letterPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import type { PrintOutput } from '../printJob'
import { withProperty } from '../property'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { reminderGapText } from '../ledgerView'
import { reminderQrReason, rentReminderLetter, rentStatementLetter } from '../rentLetter'
import { unsentLabels, tenancyStanding, tenancyStandingTitle, type StandingData } from '../tenancyStanding'
import { loadStanding } from '../standingLoad'
import { defaultPayBy, formerAddressText, payByProblem, remindable, REMINDER_IBAN_MISSING } from '../settlementReminder'
import type { EffectiveLandlord, EntranceUnit } from '../../../shared/landlord.ts'
import type { Property, RentStatementView, SettlementClaim, Tenancy } from '../types'
import DemandLetterTextsSection, { demandTextProblems, demandTextsOf, emptyDemandTexts, useDemandTemplates, type DemandOwnTexts } from './DemandLetterTexts'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import { NoticeBox } from './Notice'
import PrintButtons from './PrintButtons'
import { RentLetterBody, RentLetterPrint, type RentLetterView } from './RentLetter'

type Kind = 'statement' | 'standing' | 'reminder'
const kindOptions = (year: number, today: string): { value: Kind; label: string }[] => [
  { value: 'statement', label: `Auszug des Mietkontos ${year}` },
  { value: 'standing', label: `Stand heute (${fmtDate(today)})` },
  { value: 'reminder', label: 'Zahlungserinnerung' },
]

// #1297: nur im Fenster, nie auf dem Blatt an den Mieter
const gapNotice = (view: RentStatementView | null, sheet: 'letter' | 'standing') => {
  const reminder = view?.reminder
  return reminder?.rentGap && (reminder.totalCents > 0 || reminder.rentGap.possiblyMoreCents > 0)
    ? <NoticeBox level="warning" title="Der Rückstand ist unsicher" action={reminderGapText(reminder.rentGap, sheet)} /> : null
}

export default function RentLetterDrawer({ tenancy, year, property, unit = null, units = [], landlord, qrDefault, claims, start = 'statement', onRentElsewhere, onClose }: {
  tenancy: Tenancy
  year: number
  property: Pick<Property, 'id' | 'name' | 'address' | 'rentElsewhereFrom'> | null
  // #964: die Wohnung des Mietverhältnisses, für die Briefanschrift ohne abweichende Anschrift
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt
  units?: readonly EntranceUnit[]
  landlord: EffectiveLandlord
  // Vorbelegung des QR-Codes: die Druckeinstellung der Abrechnung; hier gilt das Häkchen nur für diesen Druck.
  qrDefault: boolean
  // Posten aus Abrechnungen, die das Mietkonto für dieses Jahr zeigt (`claimsForYear`); der Brief nimmt die des Mieters.
  claims: readonly SettlementClaim[]
  // Vorbelegt: aus der Liste der Ausgezogenen die Erinnerung oder der Stand, sonst der Auszug.
  start?: Kind
  // Führt zum Häkchen „Mieteinzug“ am Objekt; der Stand nennt den Weg, wenn im Objekt keine Miete erfasst ist.
  onRentElsewhere?: () => void
  onClose: () => void
}) {
  const today = localToday()
  const [choice, setChoice] = useState<{ kind: Kind; payBy: string; extra: string; qr: boolean; texts: DemandOwnTexts }>(() => ({ kind: start, payBy: defaultPayBy(today), extra: '', qr: qrDefault, texts: emptyDemandTexts('rentReminder') }))
  const [view, setView] = useState<RentStatementView | null>(null)
  const [error, setError] = useState('')
  const errors = useFormError<string>()
  // Bis zur Antwort gilt das Briefpapier als vorhanden, damit die Warnungen nicht kurz aufblinken (wie im Fenster „Kaution“).
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const [printing, setPrinting] = useState<{ view: RentLetterView; output: PrintOutput } | null>(null)
  const savingPdf = printing?.output === 'pdf'
  const propertyId = property?.id
  useEffect(() => {
    let alive = true
    api<RentStatementView>(withProperty(`/api/rentledger/${year}/statement/${tenancy.id}`, propertyId))
      .then((v) => { if (alive) { setView(v); setError('') } })
      .catch((e: unknown) => { if (alive) setError(errorText(e)) })
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => {
        if (!alive) return
        const planned = printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() })
        setPaper(planned.paper !== null)
        setPaperSkipped(planned.paperSkipped)
      })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [year, tenancy.id, propertyId])
  // #1140: Der Stand holt alles selbst und erst, wenn er gewählt ist, immer für heute, gleich welches Jahr die Seite zeigt.
  // Fehlt ein Teil, druckt nichts: Ein Blatt ohne die Forderungen sähe aus, als gäbe es keine.
  const [standing, setStanding] = useState<StandingData | null>(null)
  const [standingError, setStandingError] = useState('')
  const wanted = choice.kind === 'standing'
  useEffect(() => {
    if (!wanted) return
    let alive = true
    setStandingError('')
    loadStanding(tenancy.id, propertyId, today).then((loaded) => {
      if (alive) setStanding(loaded)
    }).catch((e: unknown) => { if (alive) setStandingError(errorText(e)) })
    return () => { alive = false }
  }, [wanted, today, tenancy.id, propertyId])

  // Verglichen wird, was eingegeben ist: Die Wahl der Art allein ist nichts, das beim Schließen verloren geht.
  const { kind: _kind, ...entered } = choice
  // Was auf dem Blatt anders steht, als der Vermieter es auf der Seite sieht, und was er dafür tun kann.
  const notSent = standing === null ? [] : unsentLabels({ tenancy, ...standing })
  const noRent = standing !== null && !standing.view.statement.recording.rentRecorded && property?.rentElsewhereFrom === undefined && tenancy.start <= today
  const templates = useDemandTemplates(choice.kind === 'reminder' ? 'rentReminder' : null, propertyId)
  const qrReason = reminderQrReason(landlord)
  const problem = payByProblem(choice.payBy, today)
  const ownClaims = claims.filter((c) => c.tenancyId === tenancy.id)
  const letter: RentLetterView | null = choice.kind === 'standing'
    ? (standing === null ? null : { kind: 'standing', letter: tenancyStanding({ tenancy, property, unit, units, landlord, today, ...standing }) })
    : view === null ? null
    : choice.kind === 'statement'
      ? { kind: 'statement', letter: rentStatementLetter({ tenancy, property, unit, units, landlord, view, today, claims: ownClaims }) }
      : { kind: 'reminder', letter: rentReminderLetter({ tenancy, property, unit, units, landlord, view, today, payBy: problem === null ? choice.payBy : defaultPayBy(today), extra: choice.extra, qr: choice.qr && qrReason === null, texts: demandTextsOf(templates, choice.texts) }) }
  const unitName = (view ?? standing?.view)?.statement.unitName ?? ''
  const former = formerAddressText(tenancy, unitName, today)
  const openClaim = ownClaims.find(remindable)
  const linesNote = browserLinesNote(pageEdges())
  const offset = view?.reminder.arrearsOffset
  const offsetSources = offset ? offset.labels.map((l) => `der ${l}`).join(' und ') : ''
  // Was den Druck verhindert, steht als Satz am Knopf.
  const blocked = choice.kind === 'standing'
    ? (standingError !== '' ? 'Der Stand ließ sich nicht vollständig laden.' : standing === null ? 'Der Stand wird geladen …' : null)
    : error !== '' ? 'Das Mietkonto ließ sich nicht laden.'
    : view === null ? 'Das Mietkonto wird geladen …'
      : choice.kind === 'statement' && view.statement.row === null ? `Im Jahr ${year} bestand dieses Mietverhältnis nicht; einen Auszug gibt es nur für Jahre mit Mietverhältnis.`
        : choice.kind === 'reminder' && view.reminder.totalCents <= 0 ? 'Aus fälligen Monaten ist nichts offen; es gibt nichts zu erinnern.'
          // Integrationsdurchsicht 0.21 S1: ganz ausgeglichen mit nachgezahlten Vorauszahlungen (#790)
          : choice.kind === 'reminder' && offset && offset.remainingCents <= 0 ? `Der Rückstand gleicht sich ganz mit nachgezahlten Vorauszahlungen aus ${offsetSources} aus; es gibt nichts zu erinnern.`
            : templates?.blocked ?? null
  function print(output: PrintOutput) {
    if (blocked !== null || letter === null) return
    const problems = letter.kind !== 'reminder' ? [] : [
      ...(problem === null ? [] : [{ field: 'payBy', short: 'Tag prüfen', text: `Bitte zahlen bis: ${problem}` }]),
      ...demandTextProblems('rentReminder', choice.texts, letter.letter.purposeProblem),
    ]
    if (problems.length > 0) { errors.report(problems); return }
    errors.clear()
    setPrinting({ view: letter, output })
  }
  return (
    <Drawer open title={start === 'reminder' ? `Zahlungserinnerung an ${tenancy.tenantName}` : start === 'standing' ? `Stand des Mietverhältnisses: ${tenancy.tenantName}` : `Auszug, Stand oder Erinnerung: ${tenancy.tenantName}`} width={620} cancelLabel="Schließen" hint="Strg+S druckt · Esc schließt"
      onClose={onClose} onSubmit={() => print('print')} busy={savingPdf} value={entered} errors={errors}
      actions={<>
        <PrintButtons className="btn" disabled={blocked !== null || savingPdf} describedBy={blocked !== null ? 'rent-letter-blocked' : undefined} onPrint={print} />
        {blocked !== null && <span id="rent-letter-blocked" className="muted">{blocked}</span>}
      </>}>
      {(choice.kind === 'standing' ? standingError : error) && <NoticeBox level="error" action={choice.kind === 'standing' ? standingError : error} />}
      <Field label="Was drucken?">
        <select value={choice.kind} onChange={(e) => {
          const kind = kindOptions(year, today).find((o) => o.value === e.target.value)?.value
          if (kind) setChoice({ ...choice, kind })
        }}>
          {kindOptions(year, today).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {choice.kind === 'statement' ? (
        <p className="muted m-0">Ein Brief an diesen Mieter mit Soll, angerechneten Zahlungen und offenem Betrag je Monat, ohne die Daten anderer Mieter. Im laufenden Jahr zeigt er den Stand von heute, ein vergangenes Jahr den Stand zum 31.12. wie das Mietkonto. Nachzahlungen und Guthaben aus Abrechnungen stehen gesondert darunter.</p>
      ) : choice.kind === 'standing' ? (
        <>
        <p className="muted m-0">Eine Übersicht nur zu diesem Mietverhältnis: Mietkonto, Ergebnisse der Abrechnungen, offene Forderungen mit Raten und Kaution, ohne die Daten anderer Mieter. Ihre Notizen und ein vorgemerkter Einbehalt stehen nicht darauf, Bezeichnung und Grund einer Forderung schon. Beträge werden nicht miteinander verrechnet. Für einen früheren Tag gibt es das Blatt nicht, denn Forderungen, Raten und Kaution kennt Mietfuchs nur mit dem Stand von heute.</p>
        {noRent && (
          <NoticeBox level="hint" title="In diesem Objekt ist keine Miete erfasst" fix={onRentElsewhere ? { label: 'Am Objekt einstellen', onClick: onRentElsewhere } : null}
            action="Das Blatt nennt deshalb keinen Rückstand. Erfassen Sie die eingegangenen Mieten im Mietkonto mit „+ Zahlung anlegen“ oder „Monate als bezahlt erfassen …“. Ziehen Sie die Mieten in einem anderen Programm ein, setzen Sie das Häkchen dafür am Objekt unter „Mieteinzug“; dann sagt das Blatt es." />
        )}
        {gapNotice(standing?.view ?? null, 'standing')}
        {notSent.length > 0 && (
          <NoticeBox level="hint" title="Abrechnung noch nicht als versendet markiert"
            action={`${notSent.join(', ')}: Das Blatt nennt das Ergebnis mit „noch nicht versandt“ und nicht als offen, außer es ist in Raten vereinbart. Ist die Abrechnung schon beim Mieter, klicken Sie dort auf „Als versendet markieren“.`} />
        )}
        </>
      ) : (
        <>
          {view && view.reminder.totalCents > 0 && (
            <p className="m-0">Offen aus fälligen Monaten: <strong>{fmtEuro(view.reminder.totalCents)}</strong> in {view.reminder.open.length === 1 ? 'einem Monat' : `${view.reminder.open.length} Monaten`}, Stand heute über alle Jahre{offset ? `; davon gleichen sich ${fmtEuro(offset.cents)} mit nachgezahlten Vorauszahlungen aus ${offsetSources} aus; gefordert werden ${fmtEuro(offset.remainingCents)}.` : '.'}</p>
          )}
          {gapNotice(view, 'letter')}
          <Field label="Bitte zahlen bis" required hint="Ein Tag Ihrer Wahl; vorgeschlagen sind zwei Wochen ab heute." {...errors.field('payBy')}>
            <input type="date" value={choice.payBy} onChange={(e) => setChoice({ ...choice, payBy: e.target.value })} />
          </Field>
          <p className="muted m-0">Der Brief nennt die offenen Monate mit Fälligkeit und Betrag und bittet um Zahlung bis zu diesem Tag. Kosten, Zinsen oder Folgen nennt er von sich aus nicht; ob und wann ein Mieter in Verzug ist, prüft Mietfuchs nicht. Vorauszahlungen, die das Mietkonto als nicht mehr einzeln einforderbar führt, stehen nicht darin.</p>
          <Field label="Zusätzlicher Absatz" hint="Steht unter der Bitte um Zahlung. Er gilt nur für diesen Druck und wird nicht gespeichert.">
            <textarea rows={4} value={choice.extra} onChange={(e) => setChoice({ ...choice, extra: e.target.value })} />
          </Field>
          <label className="checkline">
            <input type="checkbox" checked={choice.qr && qrReason === null} disabled={qrReason !== null} aria-describedby={qrReason !== null ? 'rent-letter-qr-reason' : undefined}
              onChange={(e) => setChoice({ ...choice, qr: e.target.checked })} />
            <span>QR-Code zum Bezahlen mitdrucken{qrReason !== null && <span id="rent-letter-qr-reason" className="muted"> {qrReason}</span>}</span>
          </label>
          {templates && letter?.kind === 'reminder' && <DemandLetterTextsSection state={templates} propertyId={propertyId} own={choice.texts} values={letter.letter.values} errors={errors}
            onChange={(f) => setChoice((c) => ({ ...c, texts: f(c.texts) }))} />}
          {offset && offset.remainingCents > 0 && <p className="m-0">{`Mit diesem Schreiben verrechnen Sie ${fmtEuro(offset.cents)} des Guthabens mit dem Rückstand. Zahlen Sie diesen Betrag danach nicht zusätzlich aus.`}</p>}
          {landlord.iban.trim() === '' && <NoticeBox level="warning" title={IBAN_MISSING_TITLE} action={REMINDER_IBAN_MISSING} />}
          {openClaim && <p className="muted m-0">{`${openClaim.dueCents > 0 ? 'Die offene Nachzahlung' : `Der zurückzufordernde Betrag`} aus der ${openClaim.label}${openClaim.dueCents < 0 ? ' (zu viel ausgezahltes Guthaben)' : openClaim.dueCents === 0 ? ' (zu viel ausgezahlt)' : ''} steht nicht in diesem Brief; dafür gibt es „Zahlungserinnerung drucken …“ in der Karte „Nachzahlungen und Guthaben aus Abrechnungen“.`}</p>}
        </>
      )}
      <p className="muted m-0">{choice.kind === 'standing' ? 'Das Blatt' : 'Der Brief'} zeigt den Stand von heute und wird nicht gespeichert; ein späterer Druck kann anders ausfallen.</p>
      {former && <NoticeBox level="warning" title="Anschrift nach dem Auszug fehlt" action={former} />}
      {paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {letter && depositSenderMissing(letter.letter, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
      {letter && blocked === null && (
        <section aria-label="Vorschau" className="field-group"><h3>Vorschau</h3><div className="letter-body"><RentLetterBody view={letter} /></div></section>
      )}
      {printing && <RentLetterPrint title={printing.view.kind === 'standing' && standing ? tenancyStandingTitle({ tenancy, view: standing.view }) : `${printing.view.kind === 'statement' ? `Mietkonto ${year}` : 'Zahlungserinnerung'} ${tenancy.tenantName}`} output={printing.output} view={printing.view}
        pdfName={letterPdfName({ when: today, what: printing.view.kind === 'standing' ? 'Stand des Mietverhältnisses' : printing.view.kind === 'statement' ? `Mietkonto ${year}` : 'Zahlungserinnerung', unit: unitName, tenant: tenancy.tenantName })} propertyId={propertyId} onDone={() => setPrinting(null)} />}
    </Drawer>
  )
}
