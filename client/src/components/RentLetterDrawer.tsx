// Druckfenster des Mietkontos für ein Mietverhältnis (#696): Auszug des Jahres oder Zahlungserinnerung zur Miete. Das
// Fenster holt die Zahlen beim Öffnen vom Server (`GET /api/rentledger/:year/statement/:tenancyId`) und das Briefpapier;
// Absender und Bankverbindung (`landlord`) und die Posten aus Abrechnungen (`claims`, aus `GET /api/settlement-claims`)
// reicht die Seite herein, die sie ohnehin geladen hat. Es rechnet nichts und speichert nichts. `value` ist die Wahl
// samt Tag und freiem Zusatz: Wer etwas eingibt und schließt, wird gefragt (wie bei jedem Fenster).
import { useEffect, useState } from 'react'
import { api, errorText, fmtEuro } from '../api'
import { DEPOSIT_SENDER_MISSING_TEXT, depositSenderMissing } from '../depositLetter'
import { asLetterDesigns, browserLinesNote, canPagePaper, pageEdges, printDesign } from '../letterDesignView'
import { IBAN_MISSING_TITLE } from '../letterView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { reminderQrReason, rentReminderLetter, rentStatementLetter } from '../rentLetter'
import { defaultPayBy, formerAddressText, payByProblem, remindable, REMINDER_IBAN_MISSING } from '../settlementReminder'
import type { EffectiveLandlord, EntranceUnit } from '../../../shared/landlord.ts'
import type { Property, RentStatementView, SettlementClaim, Tenancy } from '../types'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import { NoticeBox } from './Notice'
import { RentLetterBody, RentLetterPrint, type RentLetterView } from './RentLetter'

type Kind = 'statement' | 'reminder'
const kindOptions = (year: number): { value: Kind; label: string }[] => [
  { value: 'statement', label: `Auszug des Mietkontos ${year}` },
  { value: 'reminder', label: 'Zahlungserinnerung' },
]

export default function RentLetterDrawer({ tenancy, year, property, unit = null, units = [], landlord, qrDefault, claims, start = 'statement', onClose }: {
  tenancy: Pick<Tenancy, 'id' | 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'end'>
  year: number
  property: Pick<Property, 'id' | 'name' | 'address'> | null
  // #964: die Wohnung des Mietverhältnisses, für die Briefanschrift ohne abweichende Anschrift
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt
  units?: readonly EntranceUnit[]
  landlord: EffectiveLandlord
  // Vorbelegung des QR-Codes: die Druckeinstellung der Abrechnung; hier gilt das Häkchen nur für diesen Druck.
  qrDefault: boolean
  // Posten aus Abrechnungen, die das Mietkonto für dieses Jahr zeigt (`claimsForYear`); der Brief nimmt die des Mieters.
  claims: readonly SettlementClaim[]
  // Vorbelegt: aus der Liste der Ausgezogenen die Erinnerung, sonst der Auszug.
  start?: Kind
  onClose: () => void
}) {
  const today = localToday()
  const [choice, setChoice] = useState<{ kind: Kind; payBy: string; extra: string; qr: boolean }>(() => ({ kind: start, payBy: defaultPayBy(today), extra: '', qr: qrDefault }))
  const [view, setView] = useState<RentStatementView | null>(null)
  const [error, setError] = useState('')
  const errors = useFormError<'payBy'>()
  // Bis zur Antwort gilt das Briefpapier als vorhanden, damit die Warnungen nicht kurz aufblinken (wie im Fenster „Kaution“).
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const [printing, setPrinting] = useState<RentLetterView | null>(null)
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

  const qrReason = reminderQrReason(landlord)
  const problem = payByProblem(choice.payBy, today)
  const ownClaims = claims.filter((c) => c.tenancyId === tenancy.id)
  const letter: RentLetterView | null = view === null ? null
    : choice.kind === 'statement'
      ? { kind: 'statement', letter: rentStatementLetter({ tenancy, property, unit, units, landlord, view, today, claims: ownClaims }) }
      : { kind: 'reminder', letter: rentReminderLetter({ tenancy, property, unit, units, landlord, view, today, payBy: problem === null ? choice.payBy : defaultPayBy(today), extra: choice.extra, qr: choice.qr && qrReason === null }) }
  const unitName = view?.statement.unitName ?? ''
  const former = formerAddressText(tenancy, unitName, today)
  const openClaim = ownClaims.find(remindable)
  const linesNote = browserLinesNote(pageEdges())
  const offset = view?.reminder.arrearsOffset
  const offsetSources = offset ? offset.labels.map((l) => `der ${l}`).join(' und ') : ''
  // Was den Druck verhindert, steht als Satz am Knopf.
  const blocked = error !== '' ? 'Das Mietkonto ließ sich nicht laden.'
    : view === null ? 'Das Mietkonto wird geladen …'
      : choice.kind === 'statement' && view.statement.row === null ? `Im Jahr ${year} bestand dieses Mietverhältnis nicht; einen Auszug gibt es nur für Jahre mit Mietverhältnis.`
        : choice.kind === 'reminder' && view.reminder.totalCents <= 0 ? 'Aus fälligen Monaten ist nichts offen; es gibt nichts zu erinnern.'
          // Integrationsdurchsicht 0.21 S1: ganz ausgeglichen mit nachgezahlten Vorauszahlungen (#790)
          : choice.kind === 'reminder' && offset && offset.remainingCents <= 0 ? `Der Rückstand gleicht sich ganz mit nachgezahlten Vorauszahlungen aus ${offsetSources} aus; es gibt nichts zu erinnern.`
            : null
  function print() {
    if (blocked !== null || letter === null) return
    if (choice.kind === 'reminder' && problem !== null) {
      errors.report([{ field: 'payBy', short: 'Tag prüfen', text: `Bitte zahlen bis: ${problem}` }])
      return
    }
    errors.clear()
    setPrinting(letter)
  }
  return (
    <Drawer open title={start === 'reminder' ? `Zahlungserinnerung an ${tenancy.tenantName}` : `Auszug oder Zahlungserinnerung: ${tenancy.tenantName}`} width={620} cancelLabel="Schließen" hint="Strg+S druckt · Esc schließt"
      onClose={onClose} onSubmit={print} value={choice} errors={errors}
      actions={<>
        <button className="btn" disabled={blocked !== null} aria-describedby={blocked !== null ? 'rent-letter-blocked' : undefined} onClick={print}>Drucken</button>
        {blocked !== null && <span id="rent-letter-blocked" className="muted">{blocked}</span>}
      </>}>
      {error && <NoticeBox level="error" action={error} />}
      <Field label="Was drucken?">
        <select value={choice.kind} onChange={(e) => {
          const kind = kindOptions(year).find((o) => o.value === e.target.value)?.value
          if (kind) setChoice({ ...choice, kind })
        }}>
          {kindOptions(year).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {choice.kind === 'statement' ? (
        <p className="muted m-0">Ein Brief an diesen Mieter mit Soll, angerechneten Zahlungen und offenem Betrag je Monat, ohne die Daten anderer Mieter. Im laufenden Jahr zeigt er den Stand von heute, ein vergangenes Jahr den Stand zum 31.12. wie das Mietkonto. Nachzahlungen und Guthaben aus Abrechnungen stehen gesondert darunter.</p>
      ) : (
        <>
          {view && view.reminder.totalCents > 0 && (
            <p className="m-0">Offen aus fälligen Monaten: <strong>{fmtEuro(view.reminder.totalCents)}</strong> in {view.reminder.open.length === 1 ? 'einem Monat' : `${view.reminder.open.length} Monaten`}, Stand heute über alle Jahre{offset ? `; davon gleichen sich ${fmtEuro(offset.cents)} mit nachgezahlten Vorauszahlungen aus ${offsetSources} aus; gefordert werden ${fmtEuro(offset.remainingCents)}.` : '.'}</p>
          )}
          <Field label="Bitte zahlen bis" required hint="Ein Tag Ihrer Wahl; vorgeschlagen sind zwei Wochen ab heute." {...errors.field('payBy')}>
            <input type="date" value={choice.payBy} onChange={(e) => setChoice({ ...choice, payBy: e.target.value })} />
          </Field>
          <p className="muted m-0">Der Brief nennt die offenen Monate mit Fälligkeit und Betrag und bittet um Zahlung bis zu diesem Tag. Kosten, Zinsen oder Folgen nennt er nicht; ob und wann ein Mieter in Verzug ist, prüft Mietfuchs nicht. Vorauszahlungen, die das Mietkonto als nicht mehr einzeln einforderbar führt, stehen nicht darin.</p>
          <Field label="Zusätzlicher Absatz" hint="Steht unter der Bitte um Zahlung. Er gilt nur für diesen Druck und wird nicht gespeichert.">
            <textarea rows={4} value={choice.extra} onChange={(e) => setChoice({ ...choice, extra: e.target.value })} />
          </Field>
          <label className="checkline">
            <input type="checkbox" checked={choice.qr && qrReason === null} disabled={qrReason !== null} aria-describedby={qrReason !== null ? 'rent-letter-qr-reason' : undefined}
              onChange={(e) => setChoice({ ...choice, qr: e.target.checked })} />
            <span>QR-Code zum Bezahlen mitdrucken{qrReason !== null && <span id="rent-letter-qr-reason" className="muted"> {qrReason}</span>}</span>
          </label>
          {offset && offset.remainingCents > 0 && <p className="m-0">{`Mit diesem Schreiben verrechnen Sie ${fmtEuro(offset.cents)} des Guthabens mit dem Rückstand. Zahlen Sie diesen Betrag danach nicht zusätzlich aus.`}</p>}
          {landlord.iban.trim() === '' && <NoticeBox level="warning" title={IBAN_MISSING_TITLE} action={REMINDER_IBAN_MISSING} />}
          {openClaim && <p className="muted m-0">{`${openClaim.dueCents > 0 ? 'Die offene Nachzahlung' : `Der zurückzufordernde Betrag`} aus der ${openClaim.label}${openClaim.dueCents < 0 ? ' (zu viel ausgezahltes Guthaben)' : openClaim.dueCents === 0 ? ' (zu viel ausgezahlt)' : ''} steht nicht in diesem Brief; dafür gibt es „Zahlungserinnerung drucken …“ in der Karte „Nachzahlungen und Guthaben aus Abrechnungen“.`}</p>}
        </>
      )}
      <p className="muted m-0">Der Brief zeigt den Stand von heute und wird nicht gespeichert; ein späterer Druck kann anders ausfallen.</p>
      {former && <NoticeBox level="warning" title="Anschrift nach dem Auszug fehlt" action={former} />}
      {paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {letter && depositSenderMissing(letter.letter, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
      {letter && blocked === null && (
        <section aria-label="Vorschau" className="field-group"><h3>Vorschau</h3><div className="letter-body"><RentLetterBody view={letter} /></div></section>
      )}
      {printing && <RentLetterPrint title={`${printing.kind === 'statement' ? `Mietkonto ${year}` : 'Zahlungserinnerung'} ${tenancy.tenantName}`} view={printing} propertyId={propertyId} onDone={() => setPrinting(null)} />}
    </Drawer>
  )
}
