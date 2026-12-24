// Druckfenster zu Forderungen gegen einen Mieter (#1071): „Schreiben zur Forderung“ (Aufstellung mit Bitte um Zahlung) oder
// „Zahlungserinnerung“, für eine oder mehrere offene Forderungen desselben Mietverhältnisses. Text in claimLetter.ts, Druck
// über RentLetterPrint (Art `claims`) mit Briefkopf und Briefpapier wie die Erinnerung zur Miete (RentLetterDrawer.tsx).
// Die Zahlen hat die Seite schon (`GET /api/tenant-claims`); das Fenster rechnet nichts und speichert nur
// die Nummer der Forderung (#1250), beim Drucken: Was auf dem Papier steht, soll an der Forderung stehen. `value` ist die Wahl samt
// Tag, Zusatz und ungespeicherter Nummer: Wer etwas eingibt und schließt, wird gefragt.
import { useEffect, useState } from 'react'
import { claimNumberOf, claimNumberProblem } from '../../../shared/claimNumber.ts'
import { api, errorText } from '../api'
import { claimLetter, claimLetterChoices, claimLimitationNotice, type ClaimLetterMode } from '../claimLetter'
import { CLAIM_NUMBER_HINT, claimNumberPurposeNote } from '../claimNumberForm'
import { DEPOSIT_SENDER_MISSING_TEXT, depositSenderMissing } from '../depositLetter'
import { asLetterDesigns, browserLinesNote, canPagePaper, pageEdges, printDesign } from '../letterDesignView'
import { IBAN_MISSING_TITLE } from '../letterView'
import { letterPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import type { PrintOutput } from '../printJob'
import { withProperty } from '../property'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { reminderQrReason } from '../rentLetter'
import { defaultPayBy, formerAddressText, payByProblem, REMINDER_IBAN_MISSING } from '../settlementReminder'
import type { EffectiveLandlord, EntranceUnit } from '../../../shared/landlord.ts'
import type { Property, Tenancy, TenantClaimView } from '../types'
import ClaimNumberField, { useTakenClaimNumbers } from './ClaimNumberField'
import DemandLetterTextsSection, { demandTextProblems, demandTextsOf, emptyDemandTexts, useDemandTemplates, type DemandOwnTexts } from './DemandLetterTexts'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import { NoticeBox } from './Notice'
import PrintButtons from './PrintButtons'
import { RentLetterBody, RentLetterPrint, type RentLetterView } from './RentLetter'

const MODE_OPTIONS: { value: ClaimLetterMode; label: string }[] = [
  { value: 'statement', label: 'Schreiben zur Forderung' },
  { value: 'reminder', label: 'Zahlungserinnerung' },
]

const numberField = (designation: string): string => `number:${designation}`
const letterName = (mode: ClaimLetterMode): string => (mode === 'reminder' ? 'Zahlungserinnerung' : 'Forderung')

export default function ClaimLetterDrawer({ tenancy, first, claims, property, unit = null, units = [], landlord, qrDefault, onSaved, onClose }: {
  tenancy: Pick<Tenancy, 'id' | 'tenantName' | 'correspondenceAddress' | 'letterSalutation' | 'end'>
  // Die Forderung, an deren Zeile „Schreiben drucken …“ stand; sie ist vorgewählt.
  first: string
  claims: readonly TenantClaimView[]
  property: Pick<Property, 'id' | 'name' | 'address'> | null
  unit?: EntranceUnit | null
  units?: readonly EntranceUnit[]
  landlord: EffectiveLandlord
  qrDefault: boolean
  // Eine Nummer ist gespeichert, die Seite lädt neu.
  onSaved?: () => void
  onClose: () => void
}) {
  const today = localToday()
  const choices = claimLetterChoices(claims, tenancy.id, first)
  const [choice, setChoice] = useState<{ mode: ClaimLetterMode; picked: string[]; payBy: string; extra: string; qr: boolean; texts: Record<ClaimLetterMode, DemandOwnTexts> }>(
    () => ({ mode: 'statement', picked: [first], payBy: defaultPayBy(today), extra: '', qr: qrDefault, texts: { statement: emptyDemandTexts('claimStatement'), reminder: emptyDemandTexts('claimReminder') } }))
  const errors = useFormError<string>()
  // #1250: je Forderung, was im Feld steht, und was dieses Fenster schon gespeichert hat
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({})
  const [saved, setSaved] = useState<Readonly<Record<string, string>>>({})
  const [saving, setSaving] = useState(false)
  const taken = useTakenClaimNumbers(true)
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const [printing, setPrinting] = useState<{ view: RentLetterView; mode: ClaimLetterMode; output: PrintOutput } | null>(null)
  const savingPdf = printing?.output === 'pdf'
  const propertyId = property?.id
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => {
        if (!alive) return
        const planned = printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() })
        setPaper(planned.paper !== null)
        setPaperSkipped(planned.paperSkipped)
      })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [propertyId])

  const kind = choice.mode === 'reminder' ? 'claimReminder' : 'claimStatement'
  const templates = useDemandTemplates(kind, propertyId)
  const own = choice.texts[choice.mode]
  const storedNumber = (c: TenantClaimView): string => saved[c.designation] ?? c.number ?? ''
  const picked = choices.filter((c) => choice.picked.includes(c.designation)).map((c) => ({ ...c, shown: typed[c.designation] ?? storedNumber(c) }))
  const unsaved = picked.filter((c) => claimNumberOf(c.shown) !== storedNumber(c))
  // Ohne Nummer fehlt das Feld, wie vom Server
  const numbered = picked.map(({ shown, number: _, ...c }): TenantClaimView => (claimNumberOf(shown) === '' ? c : { ...c, number: claimNumberOf(shown) }))
  const qrReason = reminderQrReason(landlord)
  const problem = payByProblem(choice.payBy, today)
  const letter: Extract<RentLetterView, { kind: 'claims' }> | null = picked.length === 0 ? null : {
    kind: 'claims',
    letter: claimLetter({ tenancy, property, unit, units, landlord, today, mode: choice.mode, claims: numbered, payBy: problem === null ? choice.payBy : defaultPayBy(today), extra: choice.extra, qr: choice.qr && qrReason === null, texts: demandTextsOf(templates, own) }),
  }
  const blocked = choices.length === 0 ? 'Keine offene Forderung; es gibt nichts zu fordern.'
    : picked.length === 0 ? 'Wählen Sie mindestens eine Forderung.' : templates?.blocked ?? null
  const limitation = claimLimitationNotice(picked)
  const former = formerAddressText(tenancy, picked[0]?.unitName ?? '', today)
  const purposeNote = claimNumberPurposeNote(picked.map((c) => c.shown))
  const linesNote = browserLinesNote(pageEdges())
  async function print(output: PrintOutput) {
    if (blocked !== null || letter === null || saving) return
    const problems = [
      ...(problem === null ? [] : [{ field: 'payBy', short: 'Tag prüfen', text: `Bitte zahlen bis: ${problem}` }]),
      ...picked.flatMap((c) => {
        const wrong = claimNumberProblem(c.shown)
        return wrong === null ? [] : [{ field: numberField(c.designation), short: 'Nummer prüfen', text: `Nummer: ${wrong}` }]
      }),
      ...demandTextProblems(kind, own, letter.letter.purposeProblem),
    ]
    if (problems.length > 0) { errors.report(problems); return }
    errors.clear()
    if (unsaved.length > 0) {
      const numbers = unsaved.map((c) => ({ designation: c.designation, number: claimNumberOf(c.shown) || null, previous: storedNumber(c) || null }))
      setSaving(true)
      try {
        await api(withProperty('/api/claim-numbers', propertyId), { method: 'PUT', body: JSON.stringify({ tenancyId: tenancy.id, numbers }) })
      } catch (e) {
        errors.set(`Nicht gedruckt, die Nummer ließ sich nicht speichern: ${errorText(e)}`)
        return
      } finally {
        setSaving(false)
      }
      setSaved((old) => ({ ...old, ...Object.fromEntries(numbers.map((n) => [n.designation, n.number ?? ''])) }))
      onSaved?.()
    }
    setPrinting({ view: letter, mode: choice.mode, output })
  }
  const toggle = (designation: string, on: boolean) =>
    setChoice({ ...choice, picked: on ? [...choice.picked, designation] : choice.picked.filter((d) => d !== designation) })
  return (
    <Drawer open title={`Schreiben zur Forderung: ${tenancy.tenantName}`} width={620} cancelLabel="Schließen" hint="Strg+S druckt · Esc schließt"
      onClose={onClose} onSubmit={() => void print('print')} busy={savingPdf || saving} value={{ ...choice, numbers: unsaved.map((c) => [c.designation, claimNumberOf(c.shown)]) }} errors={errors}
      actions={<>
        <PrintButtons className="btn" disabled={blocked !== null || savingPdf || saving} describedBy={blocked !== null ? 'claim-letter-blocked' : undefined} onPrint={(output) => void print(output)} />
        {blocked !== null && <span id="claim-letter-blocked" className="muted">{blocked}</span>}
      </>}>
      <Field label="Was drucken?">
        <select value={choice.mode} onChange={(e) => {
          const mode = MODE_OPTIONS.find((o) => o.value === e.target.value)?.value
          if (mode) setChoice({ ...choice, mode })
        }}>
          {MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {choices.length > 1 && (
        <fieldset className="field-group">
          <legend className="field-legend">Welche Forderungen?</legend>
          {choices.map((c) => (
            <label key={c.designation} className="checkline">
              <input type="checkbox" checked={choice.picked.includes(c.designation)} onChange={(e) => toggle(c.designation, e.target.checked)} />
              <span>{c.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {picked.map((c, k) => (
        <ClaimNumberField key={c.designation} label={picked.length > 1 ? c.label : null} {...(k === 0 ? { hint: CLAIM_NUMBER_HINT } : {})} value={c.shown} stored={storedNumber(c)} self={{ tenancyId: tenancy.id, designation: c.designation }}
          taken={taken} siblings={picked.map((x) => ({ designation: x.designation, label: x.label, number: x.shown }))} error={errors.field(numberField(c.designation))}
          onChange={(number) => setTyped((old) => ({ ...old, [c.designation]: number }))} />
      ))}
      {purposeNote && <p className="muted m-0">{purposeNote}</p>}
      <Field label="Bitte zahlen bis" required hint="Ein Tag Ihrer Wahl; vorgeschlagen sind zwei Wochen ab heute." {...errors.field('payBy')}>
        <input type="date" value={choice.payBy} onChange={(e) => setChoice({ ...choice, payBy: e.target.value })} />
      </Field>
      <p className="muted m-0">Der Brief nennt je Forderung Betrag, Gezahltes und Offenes und bittet um Zahlung bis zu diesem Tag. Kosten, Zinsen oder Folgen nennt er von sich aus nicht; ob und wann ein Mieter in Verzug ist (§ 286 BGB), prüft Mietfuchs nicht.</p>
      <Field label="Zusätzlicher Absatz" hint="Etwa eine Beschreibung des Schadens. Er gilt nur für diesen Druck und wird nicht gespeichert.">
        <textarea rows={4} value={choice.extra} onChange={(e) => setChoice({ ...choice, extra: e.target.value })} />
      </Field>
      <label className="checkline">
        <input type="checkbox" checked={choice.qr && qrReason === null} disabled={qrReason !== null} aria-describedby={qrReason !== null ? 'claim-letter-qr-reason' : undefined}
          onChange={(e) => setChoice({ ...choice, qr: e.target.checked })} />
        <span>QR-Code zum Bezahlen mitdrucken{qrReason !== null && <span id="claim-letter-qr-reason" className="muted"> {qrReason}</span>}</span>
      </label>
      {templates && letter && <DemandLetterTextsSection key={kind} state={templates} propertyId={propertyId} own={own} values={letter.letter.values} purposeValues={letter.letter.purposeValues} errors={errors}
        onChange={(f) => setChoice((c) => ({ ...c, texts: { ...c.texts, [c.mode]: f(c.texts[c.mode]) } }))} />}
      {limitation && <NoticeBox level="info" title="Verjährung" action={limitation} />}
      {landlord.iban.trim() === '' && <NoticeBox level="warning" title={IBAN_MISSING_TITLE} action={REMINDER_IBAN_MISSING} />}
      <p className="muted m-0">Der Brief zeigt den Stand von heute und wird nicht gespeichert; nur die Nummer merkt sich Mietfuchs beim Drucken an der Forderung.</p>
      {former && <NoticeBox level="warning" title="Anschrift nach dem Auszug fehlt" action={former} />}
      {paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {letter && depositSenderMissing(letter.letter, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
      {letter && blocked === null && (
        <section aria-label="Vorschau" className="field-group"><h3>Vorschau</h3><div className="letter-body"><RentLetterBody view={letter} /></div></section>
      )}
      {printing && <RentLetterPrint title={`${letterName(printing.mode)} ${tenancy.tenantName}`} output={printing.output} view={printing.view}
        pdfName={letterPdfName({ when: today, what: letterName(printing.mode), unit: picked[0]?.unitName, tenant: tenancy.tenantName })} propertyId={propertyId} onDone={() => setPrinting(null)} />}
    </Drawer>
  )
}
