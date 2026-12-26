// Das Seitenfenster „Kaution“ eines Mietverhältnisses (#228): Stand in einem Satz, die Kautionsbuchungen und das
// Formular für eine neue oder, nach „Ändern“ an einer Zeile, für diese. Logik in depositForm.ts und shared/deposit.ts;
// gespeichert wird je Buchung über /api/deposit-entries, der Aufrufer lädt danach neu (`onChanged`).
import { everyClaim } from '../../../shared/claims.ts'
import { readableOr } from '../../../shared/time/day.ts'
import { useEffect, useRef, useState } from 'react'
import { depositReleaseForm, depositReleaseTitle, depositState } from '../../../shared/deposit.ts'
import { depositRates } from '../../../shared/depositRates.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import {
  arrearsBeyondRest, claimBeyondDue, HAND_OVER_QUESTION_TITLE, depositKindOptions, DEPOSIT_HAND_OVER_CHECK_TEXT, DEPOSIT_HAND_OVER_FIRST_TEXT, DEPOSIT_HANDED_OVER_TEXT, handOverDepositForm, DEPOSIT_PURPOSE_OPTIONS, NO_MONEY_FORM_TEXT, depositEntryBody, depositFormOf, depositKindText, depositPurposeHint, depositStateText, emptyDepositForm, formWithoutMoney,
  holdBody, holdFormOf, rentBeyondOpen, signedCents, withKind, withPurpose, type DepositField, type DepositHoldField, appliedDuringTenancy, APPLIED_DURING_TENANCY_TEXT, DEPOSIT_DEADLINE_TEXT, DEPOSIT_RATES_TEXT, DEPOSIT_TERMINATION_TEXT, rateDepositForm } from '../depositForm'
import { DEPOSIT_SENDER_MISSING_TEXT, depositLetterView, depositSenderMissing } from '../depositLetter'
import { depositSettlement, rentCreditText } from '../depositSettlement'
import { ACQUIRER_TEXTS, acquirerAttention, handOverToCheck } from '../depositOverview'
import { handOverProblem, handOverQuestion } from '../../../shared/archive.ts'
import { RATE_STATE_LABELS, rateStateTone } from '../installmentForm'
import { DEPOSIT_RELEASE_DONE_TEXT, DEPOSIT_RELEASE_HEADINGS, DEPOSIT_RELEASE_HOLD_HINT, DEPOSIT_RELEASE_HOLD_UNSAVED, DEPOSIT_RELEASE_TEXTS, depositReleaseView, holdUnsavedOf } from '../depositRelease'
import { effectiveLandlord } from '../landlord'
import { asLetterDesigns, browserLinesNote, canPagePaper, logoPrintNote, pageEdges, printDesign, type LogoSpace } from '../letterDesignView'
import { withProperty } from '../property'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { NoticeBox } from './Notice'
import { localToday } from '../periodForm'
import type { DepositEntry, DepositStatementInfo, Property, Settings, Tenancy, TenantClaims, TenantClaimView, Unit } from '../types'
import { arrearsOffsetHint, depositClaimOptions, tenantClaimsOf } from '../tenantClaimsView'
import type { DepositFormState } from '../depositForm'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import Table from './Table'
import { DepositLetterPrint, DepositReleasePrint, SettlementView } from './DepositLetter'
import PrintButtons from './PrintButtons'
import { letterPdfName } from '../pdfExport'
import type { PrintOutput } from '../printJob'

type LandlordFields = 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'

export default function DepositDrawer({ tenancy, entries, info, unit, units = [], property = null, settings = null, onChanged, onClose }: {
  tenancy: Tenancy
  entries: DepositEntry[]
  // Für den Brief der Aufstellung: Wohnung und Objekt im Betreff, der Absender aus Objekt und Einstellungen.
  unit?: Pick<Unit, 'name'> & Partial<Pick<Unit, 'id' | 'address' | 'parentUnitId' | 'kind' | 'kindChanges'>>
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt
  units?: readonly (Pick<Unit, 'id' | 'address' | 'parentUnitId'> & Partial<Pick<Unit, 'kind' | 'kindChanges'>>)[]
  // `state`: das Land für die Feiertage der Fälligkeit (#1036)
  property?: Pick<Property, 'id' | 'name' | 'address' | LandlordFields> & Partial<Pick<Property, 'state' | 'archivedOn' | 'archiveReason' | 'rentElsewhereFrom'>> | null
  settings?: Pick<Settings, LandlordFields> | null
  // Die letzte Abrechnung und was aussteht, für die Aufstellung zum Auszug (GET /api/deposit-entries/statements).
  info?: DepositStatementInfo
  // Nach jeder gespeicherten Änderung, auch am Einbehalt (der am Mietverhältnis steht): Der Aufrufer lädt neu.
  onChanged: () => void
  onClose: () => void
}) {
  const [form, setForm] = useState(() => emptyDepositForm(localToday()))
  // #900: die sonstigen Forderungen des Objekts für „Für Forderung“; ein Fehler lässt die Auswahl leer.
  const [claims, setClaims] = useState<TenantClaimView[]>([])
  // Neu laden, wenn sich die Buchungen ändern (eine Verrechnung mindert eine Forderung), nicht bei jedem neuen Array.
  const entriesKey = entries.map((e) => `${e.id}:${e.kind}:${e.amountCents}:${e.designatedClaim ?? ''}`).join('|')
  // Der Stand, mit dem das Formular zuletzt geladen wurde (leer, nach dem Anlegen mit stehendem Datum, oder die Buchung
  // nach „Ändern“). Weicht `form` davon ab, ist etwas eingegeben (Durchsicht W3).
  const [formBase, setFormBase] = useState(form)
  const [prefill, setPrefill] = useState<DepositFormState | null>(null)
  // Die Buchung, die das Formular gerade ändert; `null` heißt eine neue.
  const [editing, setEditing] = useState<DepositEntry | null>(null)
  // Nach dem Anlegen baut sich das Fenster neu auf (Durchsicht G1): Das stehen gebliebene Datum ist dann der neue
  // Ausgangsstand, und „Schließen“ fragt nicht nach Änderungen, die keine sind.
  const [round, setRound] = useState(0)
  const errors = useFormError<DepositField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const state = depositState(tenancy, entries)
  const claimOptions = depositClaimOptions(claims, tenancy.id, form.claim, form.purpose === '' ? undefined : form.purpose)
  // #1036: die drei Raten, solange die Kaution nicht ganz eingegangen ist
  // Der Einzug kommt wie gespeichert; mit einem krummen gibt es keine Raten statt eines Absturzes (`readableOr`).
  const rates = readableOr(() => depositRates(tenancy, entries, unit ? kindAt(unit, tenancy.start, units.find((u) => u.id === unit.parentUnitId)) : null, property?.state ?? null, localToday(), property?.archivedOn), null)
  // #1169: Übergabe an den Erwerber, nur bei verkauftem oder übertragenem Objekt (dieselbe Regel wie der Server)
  const mayHandOver = property !== null && handOverProblem(property) === null
  const recheck = property !== null && handOverToCheck(entries, property)
  const acquirer = property === null ? null : acquirerAttention(tenancy, state, property, localToday())
  const handOverFirst = mayHandOver && !state.derived && (state.status === 'erhalten' || state.status === 'teilweise') && !formWithoutMoney(tenancy)
  const kindOptions = depositKindOptions(mayHandOver, editing?.kind === 'handedOver' ? 'handedOver' : form.kind)
  const [hold, setHold] = useState(() => holdFormOf(tenancy))
  const holdErrors = useFormError<DepositHoldField>()
  // Strg+S speichert, woran man gerade schreibt: im Einbehalt ihn, sonst die neue Buchung (Durchsicht G1).
  const holdSection = useRef<HTMLElement>(null)
  const releaseSection = useRef<HTMLElement>(null)
  const entrySection = useRef<HTMLDivElement>(null)
  const settlement = depositSettlement(tenancy, entries, info, localToday(), claims.filter((c) => c.tenancyId === tenancy.id))
  const holdShown = settlement !== null && (settlement.balanceCents > 0 || tenancy.depositHoldCents !== undefined || tenancy.depositHoldNote !== undefined)
  const [printing, setPrinting] = useState<PrintOutput | null>(null)
  // #899: Bei verpfändetem Sparbuch und Bürgschaft nach dem Auszug das Schreiben zur Freigabe, auch ohne Buchung. Den
  // Einbehalt trägt es aus dem Mietverhältnis; steht sein Feld schon in der Aufstellung, nicht noch einmal.
  const releaseForm = depositReleaseForm(tenancy, localToday())
  const [printingRelease, setPrintingRelease] = useState<PrintOutput | null>(null)
  const holdUnsaved = holdUnsavedOf(hold, tenancy)
  // Gedruckt wird ein Brief (DepositLetter.tsx, Text in depositLetter.ts). Ohne Namen des Vermieters warnt die Aufstellung
  // nur, und nicht, wenn ein Briefpapier den Absender trägt. Das fragt das Fenster beim Öffnen (wie das der Mieterhöhung);
  // bis zur Antwort gilt das Briefpapier als vorhanden, damit die Warnung nicht kurz aufblinkt. Es zählt, was dieser
  // Browser druckt: Ohne Ränder je Druckseite (`canPagePaper`, etwa Safari) druckt der Brief wie ohne Briefpapier, und
  // das Fenster sagt es (`paperSkipped`).
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const linesNote = browserLinesNote(pageEdges())
  // #691: Logo auf Briefpapier ohne oder mit wenig Platz, gesagt beim Drucken (`logoPrintNote`)
  const [logoSpace, setLogoSpace] = useState<LogoSpace>(null)
  const logoNote = logoPrintNote(logoSpace)
  const pdfNameOf = (what: string) => letterPdfName({ when: localToday(), what, unit: unit?.name, tenant: tenancy.tenantName })
  const propertyId = property?.id
  useEffect(() => {
    let alive = true
    api<TenantClaims>(withProperty('/api/tenant-claims', propertyId))
      .then((a) => { const c = tenantClaimsOf(a); if (alive) setClaims(c ? everyClaim(c) : []) })
      .catch(() => { if (alive) setClaims([]) })
    return () => { alive = false }
  }, [propertyId, entriesKey])
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => {
        if (!alive) return
        const planned = printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() })
        setPaper(planned.paper !== null)
        setPaperSkipped(planned.paperSkipped)
        setLogoSpace(planned.logoSpace)
      })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [propertyId])
  const letter = settlement && tenancy.end !== null && depositLetterView({
    tenancy, end: tenancy.end, unitName: unit?.name ?? '', unit, units, property, settlement, today: localToday(),
    landlord: effectiveLandlord(property, settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' }),
  })

  const landlord = effectiveLandlord(property, settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' })
  const release = releaseForm !== null && tenancy.end !== null
    ? depositReleaseView({ tenancy: { ...tenancy, end: tenancy.end }, form: releaseForm, unitName: unit?.name ?? '', unit, units, property, landlord, today: localToday() })
    : null
  const releaseTitle = releaseForm !== null ? depositReleaseTitle(releaseForm, tenancy) : ''

  // Als versendet markieren (#899): legt das Schreiben als Eintrag „von Mietfuchs“ beim Mietverhältnis ab.
  async function markReleaseSent() {
    const ok = await confirm({
      title: 'Schreiben als versendet markieren?',
      message: `Mietfuchs legt „${releaseTitle}“ mit dem Datum von heute unter „Unterlagen“ beim Mietverhältnis ab. Den Text speichert Mietfuchs nicht; die gedruckte PDF können Sie dort dazulegen.`,
      confirmLabel: 'Als versendet markieren',
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/tenancies/${tenancy.id}/deposit-release`, propertyId), { method: 'POST', body: '{}' })
      toast('Schreiben unter „Unterlagen“ abgelegt.')
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  async function saveHold() {
    const result = holdBody(hold)
    if ('problems' in result) {
      holdErrors.report(result.problems)
      return
    }
    try {
      await api(withProperty(`/api/tenancies/${tenancy.id}`, propertyId), { method: 'PUT', body: JSON.stringify(result.body) })
      // Durchsicht M1: Das Feld zeigt danach den gespeicherten Stand („300“ wird „300,00“). Die Seite zeichnet das Fenster
      // ohne `key` neu, sonst bliebe die rohe Eingabe stehen.
      setHold(holdFormOf({ depositHoldCents: result.body.depositHoldCents ?? undefined, depositHoldNote: result.body.depositHoldNote ?? undefined }))
      holdErrors.set('')
      toast('Einbehalt gespeichert.')
      // Wie nach dem Anlegen: Der gespeicherte Stand ist der neue Ausgangsstand, „Schließen“ fragt nicht nach. Nicht, wenn
      // im Formular einer Buchung schon etwas steht (Abschlussdurchsicht G5).
      if (editing === null && form.amount.trim() === '' && form.note.trim() === '' && form.kind === 'received') setRound((r) => r + 1)
      onChanged()
    } catch (e) {
      holdErrors.show(errorText(e))
    }
  }
  // Der Knopf nur an der nächsten offenen Rate: Ein Eingang zählt immer der Reihe nach.
  const firstOpen = rates?.rates.findIndex((r) => r.state !== 'paid') ?? -1
  // Angezeigt nach Datum, am selben Tag in Einfügereihenfolge: Eine nachgetragene alte Rate steht an ihrem Platz.
  const shown = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  // Anlegen oder, nach „Ändern“, Speichern der Buchung im Formular. Vorher zwei Rückfragen: ein Datum nach heute
  // (meist ein Tippfehler im Jahr) und eine Verrechnung mit Miete über das hinaus, was laut Mietkonto offen ist.
  async function submit() {
    const result = depositEntryBody(form, tenancy.id)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    const verb = editing ? 'Speichern' : 'Anlegen'
    if (result.body.date > localToday()) {
      const ok = await confirm({
        title: 'Datum in der Zukunft?',
        message: `Die Buchung trägt den ${fmtDate(result.body.date)}, einen Tag nach heute oder später. Der Stand der Kaution zählt sie trotzdem gleich mit.`,
        confirmLabel: verb,
      })
      if (!ok) return
    }
    if (appliedDuringTenancy(result.body, tenancy.end, editing)) {
      const ok = await confirm({ title: 'Verrechnen, solange das Mietverhältnis läuft?', message: APPLIED_DURING_TENANCY_TEXT, confirmLabel: 'Trotzdem verrechnen' })
      if (!ok) return
    }
    // #1169: Endete das Mietverhältnis vor dem Übergang, bleibt die Kaution nach dem Auszug beim bisherigen Vermieter
    const question = result.body.kind === 'handedOver' && editing?.kind !== 'handedOver' && property !== null ? handOverQuestion(tenancy, property) : null
    if (question !== null && !await confirm({ title: HAND_OVER_QUESTION_TITLE, message: question, confirmLabel: 'Übergabe buchen' })) return
    const undue = claimBeyondDue(result.body, claims.filter((c) => c.tenancyId === tenancy.id), editing)
    if (undue) {
      const ok = await confirm({
        title: 'Mehr als der fällige Teil?',
        message: `Diese Forderung ist in Raten vereinbart; fällig sind heute ${fmtEuro(undue.dueCents)}. Mit dem gestundeten Rest können Sie nicht einseitig verrechnen (§ 387 BGB), nur wenn der Mieter einverstanden ist.`,
        confirmLabel: 'Trotzdem verrechnen',
      })
      if (!ok) return
    }
    const over = arrearsBeyondRest(result.body, claims.filter((c) => c.tenancyId === tenancy.id), editing)
    if (over) {
      const ok = await confirm({
        title: 'Mehr als dieser Mietrückstand?',
        message: `Von dieser Forderung sind ${fmtEuro(over.restCents)} offen. Die übrigen ${fmtEuro(over.beyondCents)} stehen dort dann als zu viel gezahlt, Sie schulden sie dem Mieter, und in der Steuer zählen sie als Einnahme.`,
        confirmLabel: 'Trotzdem verrechnen',
      })
      if (!ok) return
    }
    // Führt ein anderes Programm die Mieten, lehnt der Server mehr ab, als offen ist (#1119): keine Rückfrage davor.
    const beyond = rentBeyondOpen(result.body, property?.rentElsewhereFrom === undefined ? info?.openRentCents : undefined, editing)
    if (beyond) {
      const ok = await confirm({
        title: 'Mehr als der Mietrückstand?',
        message: `Laut Mietkonto sind heute ${fmtEuro(beyond.openCents)} offen. Die übrigen ${fmtEuro(beyond.beyondCents)} stehen im Mietkonto dann als Überzahlung und zählen in der Steuer als Mieteinnahme.`,
        confirmLabel: 'Trotzdem verrechnen',
      })
      if (!ok) return
    }
    try {
      if (editing) await api(withProperty(`/api/deposit-entries/${editing.id}`, propertyId), { method: 'PUT', body: JSON.stringify(result.body) })
      else await api(withProperty('/api/deposit-entries', propertyId), { method: 'POST', body: JSON.stringify(result.body) })
      // Das Fenster bleibt offen: Raten und Zinsen kommen oft in einem Zug. Das Datum bleibt nach dem Anlegen stehen.
      // Neu aufbauen nur, wenn der Einbehalt nichts Ungespeichertes trägt; sonst ginge er beim Schließen ohne Rückfrage
      // verloren (Abschlussdurchsicht G5, in `load`).
      load({ ...emptyDepositForm(localToday()), date: editing ? localToday() : form.date }, null)
      toast(editing ? 'Kautionsbuchung gespeichert.' : 'Kautionsbuchung angelegt.')
      onChanged()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  // Das Formular neu laden. Trägt der Einbehalt nichts Ungespeichertes, baut sich das Fenster neu auf: Das Laden allein
  // ist keine Änderung, „Schließen“ fragt dann nicht (Durchsicht W2).
  function load(next: DepositFormState, entry: DepositEntry | null) {
    setEditing(entry)
    setForm(next)
    setFormBase(next)
    errors.set('')
    const savedHold = holdFormOf(tenancy)
    if (hold.amount === savedHold.amount && hold.note === savedHold.note) setRound((r) => r + 1)
  }
  // Die eigene Vorbelegung (Rate, Übergabe), unverändert, ist keine Eingabe.
  const dirty = !sameForm(form, formBase) && !(prefill && sameForm(form, prefill))
  function mayReplaceForm(next: string): Promise<boolean> {
    return confirm({
      title: 'Eingabe verwerfen?',
      message: `Im Formular steht eine Eingabe, die noch nicht gespeichert ist. Sie geht verloren, wenn Sie jetzt ${next}.`,
      confirmLabel: 'Verwerfen',
      danger: true,
    })
  }
  async function startEdit(entry: DepositEntry) {
    if (!dirty || await mayReplaceForm('eine andere Buchung ändern')) load(depositFormOf(entry), entry)
  }
  const takeRate = (rate: { cents: number; paidCents: number }, k: number) => takePrefill(rateDepositForm(rate, k, localToday()), 'den Eingang einer Rate erfassen')
  // Nur vorbelegen; gebucht wird erst mit „Anlegen“. Deshalb gilt das Formular danach als geändert (`setFormBase` bleibt).
  async function takePrefill(next: DepositFormState, what: string) {
    if (dirty && !await mayReplaceForm(what)) return
    setEditing(null)
    setFormBase(emptyDepositForm(localToday()))
    setPrefill(next)
    setForm(next)
    errors.set('')
    entrySection.current?.scrollIntoView?.({ block: 'start' })
    entrySection.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }
  function stopEdit() {
    load(emptyDepositForm(localToday()), null)
  }

  async function remove(entry: DepositEntry) {
    const ok = await confirm({
      title: 'Kautionsbuchung löschen?',
      message: `${depositKindText(entry)} vom ${fmtDate(entry.date)} über ${fmtEuro(entry.amountCents)} wird gelöscht. Der Stand der Kaution rechnet sich neu.${entry.paymentId ? ' Die Zahlung im Mietkonto fällt mit weg.' : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/deposit-entries/${entry.id}`, propertyId), { method: 'DELETE' })
      if (editing?.id === entry.id) stopEdit()
      errors.set('')
      onChanged()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  // Solange ein Brief als PDF geschrieben wird (#1017), bleibt das Fenster offen und das Blatt stehen, und der andere Brief
  // wartet: Beide hängen an `print-deposit` und stünden sonst in einer Datei (Durchsicht M1, S1).
  const savingPdf = printing === 'pdf' || printingRelease === 'pdf'
  const busy = saving.busy || savingPdf

  return (
    <Drawer key={`${tenancy.id}-${round}`} open title={`Kaution führen: ${tenancy.tenantName}`} width={620} cancelLabel="Schließen"
      onClose={onClose} value={{ form, hold }} busy={busy} errors={errors}
      onSubmit={() => void saving.run(holdSection.current?.contains(document.activeElement) || releaseSection.current?.contains(document.activeElement) ? saveHold : submit)}
      actions={<button className="btn" disabled={busy} onClick={() => void saving.run(submit)}>{editing ? 'Speichern' : 'Anlegen'}</button>}>
      <p className="m-0">{depositStateText(state, tenancy)}</p>
      {acquirer !== null && (
        <section aria-label="Übergabe an den Erwerber" className="field-group">
          <h3>Übergabe an den Erwerber</h3>
          <p className="m-0">{ACQUIRER_TEXTS[acquirer]}</p>
          <div><button type="button" className="btn small secondary" disabled={busy} onClick={() => void takePrefill(handOverDepositForm(state.balanceCents, localToday()), 'die Übergabe erfassen')}>Übergabe erfassen</button></div>
        </section>
      )}
      {recheck && <p className="m-0">{DEPOSIT_HAND_OVER_CHECK_TEXT}</p>}
      {mayHandOver && acquirer === null && state.handedOverCents > 0 && form.kind !== 'handedOver' && <p className="muted m-0">{DEPOSIT_HANDED_OVER_TEXT}</p>}
      {handOverFirst && <p className="m-0">{DEPOSIT_HAND_OVER_FIRST_TEXT}</p>}
      {settlement && (
        <section aria-label="Aufstellung zum Auszug" className="field-group" ref={holdSection}>
          <h3>Aufstellung zum Auszug</h3>
          <SettlementView settlement={settlement} />
          {/* #1288: gehört nicht zur Kaution, wird beim Auszug aber mit ihr ausgezahlt; nur hier, nicht auf dem Blatt */}
          {info?.rentCreditCents !== undefined && <p>{rentCreditText(info.rentCreditCents)}</p>}
          {/* Ganz dem Erwerber übergeben (#1169): Abzurechnen ist hier nichts mehr */}
          {!(state.handedOverCents > 0 && state.balanceCents <= 0) && <p className="muted">{DEPOSIT_DEADLINE_TEXT}</p>}
          {/* Bei Stand 0 gibt es nichts zurückzuhalten; ein gespeicherter Einbehalt bleibt sichtbar, damit er sich leeren lässt. */}
          {holdShown && (
            <>
              <ErrorSummary errors={holdErrors} />
              <Field label="Einbehalt €" {...holdErrors.field('holdAmount')} hint="Was Sie vorerst zurückhalten, wenn aus einer noch ausstehenden Betriebskostenabrechnung eine Nachzahlung zu erwarten ist: ein angemessener Teil, längstens bis zum Ablauf der Abrechnungsfrist (BGH, Urteil vom 18.01.2006, VIII ZR 71/05). Leer heißt keiner. Mehr als der Stand der Kaution zählt nicht.">
                <input value={hold.amount} inputMode="decimal" placeholder="z. B. 300,00" onChange={(e) => setHold({ ...hold, amount: e.target.value })} />
              </Field>
              <Field label="Grund" {...holdErrors.field('holdNote')}>
                <input value={hold.note} placeholder="z. B. Betriebskosten 2025" onChange={(e) => setHold({ ...hold, note: e.target.value })} />
              </Field>
            </>
          )}
          <div className="flex gap-2">
            {holdShown && <button className="btn secondary" disabled={busy} onClick={() => void saving.run(saveHold)}>Einbehalt speichern</button>}
            <PrintButtons label="Aufstellung drucken" about="Aufstellung" disabled={savingPdf} onPrint={setPrinting} />
          </div>
          <p className="muted m-0">Der Brief zeigt den Stand von heute und wird in Mietfuchs nicht gespeichert; ein späterer Druck kann anders ausfallen.</p>
          {/* #735: wo der Browser seine Kopf- und Fußzeilen trotzdem druckt (Safari), der Weg, sie abzuschalten */}
          {letter && linesNote && <p className="muted m-0">{linesNote}</p>}
          {letter && paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
          {letter && logoNote && <NoticeBox level="info" title={logoNote.title} action={logoNote.text} />}
          {letter && depositSenderMissing(letter, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
        </section>
      )}
      {release && releaseForm && (
        <section aria-label={DEPOSIT_RELEASE_HEADINGS[releaseForm]} className="field-group" ref={releaseSection}>
          <h3>{DEPOSIT_RELEASE_HEADINGS[releaseForm]}</h3>
          <p className="muted m-0">{DEPOSIT_RELEASE_TEXTS[releaseForm]}</p>
          {state.status === 'zurückgezahlt' && <p className="muted m-0">{DEPOSIT_RELEASE_DONE_TEXT}</p>}
          {!holdShown && (
            <>
              <ErrorSummary errors={holdErrors} />
              <Field label="Einbehalt €" {...holdErrors.field('holdAmount')} hint={DEPOSIT_RELEASE_HOLD_HINT}>
                <input value={hold.amount} inputMode="decimal" placeholder="z. B. 300,00" onChange={(e) => setHold({ ...hold, amount: e.target.value })} />
              </Field>
              <Field label="Grund" {...holdErrors.field('holdNote')}>
                <input value={hold.note} placeholder="z. B. Betriebskosten 2025" onChange={(e) => setHold({ ...hold, note: e.target.value })} />
              </Field>
            </>
          )}
          <div className="flex gap-2 flex-wrap">
            {!holdShown && <button className="btn secondary" disabled={busy} onClick={() => void saving.run(saveHold)}>Einbehalt speichern</button>}
            <PrintButtons label="Schreiben zur Freigabe drucken" about="Schreiben zur Freigabe" disabled={holdUnsaved || savingPdf} describedBy={holdUnsaved ? 'deposit-release-unsaved' : undefined} onPrint={setPrintingRelease} />
            <button className="btn secondary" disabled={holdUnsaved || busy} aria-describedby={holdUnsaved ? 'deposit-release-unsaved' : undefined} onClick={() => void saving.run(markReleaseSent)}>Als versendet markieren …</button>
          </div>
          {holdUnsaved && <p className="muted m-0" id="deposit-release-unsaved">{DEPOSIT_RELEASE_HOLD_UNSAVED}</p>}
          <p className="muted m-0">Das Schreiben zeigt den Stand von heute und wird in Mietfuchs nicht gespeichert; „Als versendet markieren“ legt einen Eintrag unter „Unterlagen“ an.</p>
          {!settlement && linesNote && <p className="muted m-0">{linesNote}</p>}
          {!settlement && paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
          {!settlement && logoNote && <NoticeBox level="info" title={logoNote.title} action={logoNote.text} />}
          {!settlement && depositSenderMissing(release, paper ?? true) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
        </section>
      )}
      {printingRelease && release && <DepositReleasePrint title={`Freigabe der Kaution ${tenancy.tenantName}`} output={printingRelease} pdfName={pdfNameOf('Freigabe der Kaution')} view={release} propertyId={property?.id} onDone={() => setPrintingRelease(null)} />}
      {printing && settlement && letter && <DepositLetterPrint title={`Kaution ${tenancy.tenantName}`} output={printing} pdfName={pdfNameOf('Kaution')} view={letter} settlement={settlement} propertyId={property?.id} onDone={() => setPrinting(null)} />}
      {formWithoutMoney(tenancy) && <p className="muted">{NO_MONEY_FORM_TEXT}</p>}
      {rates && (
        <section className="field-group" aria-label="Raten der Kaution">
          <h3>Raten der Kaution</h3>
          <p className="muted m-0">{DEPOSIT_RATES_TEXT}</p>
          {rates.termination && <NoticeBox level="warning" title={`Überfällig sind ${fmtEuro(rates.overdueCents)}`} action={DEPOSIT_TERMINATION_TEXT} />}
          <Table className="stacked" aria-label="Raten der Kaution">
            <thead><tr><th>Fällig am</th><th className="num">Betrag</th><th className="num">Gezahlt</th><th>Stand</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
            <tbody>
              {rates.rates.map((r, k) => (
                <tr key={k}>
                  <td data-label="Fällig am">{fmtDate(r.dueOn)}</td>
                  <td className="num" data-label="Betrag">{fmtEuro(r.cents)}</td>
                  <td className="num" data-label="Gezahlt">{fmtEuro(r.paidCents)}</td>
                  <td data-label="Stand"><span className={`badge ${rateStateTone(r.state) === 'neutral' ? 'gray' : rateStateTone(r.state)}`}>{RATE_STATE_LABELS[r.state]}</span></td>
                  <td className="actions">{k === firstOpen && <button type="button" data-autofocus={round === 0 && !editing ? true : undefined} className="btn small secondary" disabled={busy} onClick={() => void takeRate(r, k)}>Eingang erfassen<span className="sr-only">{`: Rate vom ${fmtDate(r.dueOn)}`}</span></button>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      )}
      {entries.length > 0 && (
        <Table aria-label="Kautionsbuchungen">
          <thead>
            <tr><th>Datum</th><th>Art</th><th className="num">Betrag</th><th>Notiz</th><th><span className="sr-only">Aktionen</span></th></tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id}>
                <td>{fmtDate(e.date)}</td>
                <td>{depositKindText(e)}</td>
                <td className="num">{fmtEuro(signedCents(e))}</td>
                <td>{e.note ?? ''}</td>
                <td>
                  <div className="flex gap-2">
                    <button className="btn small secondary" disabled={busy || editing?.id === e.id} onClick={() => void startEdit(e)}>✎ Bearbeiten<span className="sr-only">{`: ${depositKindText(e)} vom ${fmtDate(e.date)}`}</span></button>
                    <button className="btn small ghost danger-ghost" disabled={busy} onClick={() => void saving.run(() => remove(e))}>Löschen …<span className="sr-only">{`: ${depositKindText(e)} vom ${fmtDate(e.date)}`}</span></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <div className="flex gap-2">
        <h3>{editing ? 'Kautionsbuchung bearbeiten' : 'Kautionsbuchung anlegen'}</h3>
        {editing && <button className="btn small ghost ml-auto" disabled={busy} onClick={stopEdit}>Nicht ändern</button>}
      </div>
      {editing?.paymentId && <p className="muted m-0">Die Zahlung im Mietkonto folgt dieser Buchung: Datum, Betrag und Art ziehen mit.</p>}
      <div className="field-group" ref={entrySection}>
        <Field label="Datum" required {...errors.field('date')}>
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label="Art" hint={form.kind === 'handedOver' && mayHandOver ? DEPOSIT_HANDED_OVER_TEXT : undefined}>
          <select value={form.kind} onChange={(e) => {
            const kind = kindOptions.find((o) => o.value === e.target.value)?.value
            if (kind) setForm(withKind(form, kind))
          }}>
            {kindOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {form.kind === 'applied' && (
          <Field label="Verrechnet mit" required {...errors.field('purpose')} hint={depositPurposeHint(form.purpose, form.claim) ?? undefined}>
            <select value={form.purpose} onChange={(e) => {
              const purpose = DEPOSIT_PURPOSE_OPTIONS.find((o) => o.value === e.target.value)?.value
              if (purpose) setForm(withPurpose(form, purpose))
            }}>
              {DEPOSIT_PURPOSE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        {form.kind === 'applied' && form.purpose === 'rent' && arrearsOffsetHint(claims, tenancy.id, form.claim) !== null && <p className="muted m-0">{arrearsOffsetHint(claims, tenancy.id, form.claim)}</p>}
        {/* #900: Mit welcher Forderung verrechnet wird, wahlweise; gespeist aus den Forderungen des Mietverhältnisses.
            #1119: bei Mietrückstand nur, wenn es einen aus einem anderen Programm gibt. */}
        {form.kind === 'applied' && (form.purpose === 'damage' || form.purpose === 'other' || (form.purpose === 'rent' && claimOptions.length > 1)) && (
          <Field label="Für Forderung (optional)">
            <select value={form.claim} onChange={(e) => setForm({ ...form, claim: e.target.value })}>
              {claimOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="Betrag €" required {...errors.field('amount')}>
          <input value={form.amount} inputMode="decimal" placeholder="z. B. 2.400,00" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label="Notiz">
          <input value={form.note} placeholder="z. B. erste Rate, Zinsen 2025" onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </div>
    </Drawer>
  )
}

const sameForm = (a: DepositFormState, b: DepositFormState): boolean =>
  a.date === b.date && a.kind === b.kind && a.purpose === b.purpose && a.amount === b.amount && a.note === b.note && a.claim === b.claim
