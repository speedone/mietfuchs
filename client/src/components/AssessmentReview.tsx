// „Auswertung prüfen“ (Belegbuchung, #170): die Zeilen eines ausgewerteten Belegs mit Ampel,
// Vorschlag und Kandidaten, die Vorschau des Servers und das Buchen genau dieser Vorschau.
// Der Eingang und die KI auf der Kostenseite benutzen sie; „Weiter prüfen“ an einem Beleg ohne
// Position springt zu ihr (#490). Die Entscheidungslogik steht in client/src/assessment.ts.
import { descriptionHint, INTEREST_ONLY_LABEL, interestOnlyDescription } from '../costForm'
import { useEffect, useRef, useState } from 'react'
import type { AssessmentView, BookingPreview, EquipmentKind, MeterType, Unit } from '../types'
import { errorText, fmtDate, fmtEuro } from '../api'
import {
  ampelNote, bookDecisions, lineVatNote, editedGreenLines, bookedLines, categoryOptions, combinableLines, combineTitle, linkAllRows, openCredits, sameReceiptTargets, changeAssessmentYear, changeByPayment, lineServiceText, decisionsOf, fromSameReceipt, initialRows, linesShape, linkChoices, noteGroups, openReasons, planDecisions, previewLines, shownLaborKind, bookingTarget, reasonChips, shownRow, withConfirmed, yearOptions, rowsBesides, confirmLabel, confirmTitle, PREPAID_ADVICE, taxUnitChoices, taxUnitPatch, type RowAction, type RowDraft,
} from '../assessment'
import { aiPositionDefaults, type KeyContext } from '../costForm'
import AiKeyCell from './AiKeyCell'
import Table from './Table'
import { useConfirm } from './feedback'
import DraftActions from './DraftActions'
import { useDraft, useOpenWhenDiffers } from '../useDraft'
import { useOptionalPeriod } from '../period'
import { ClosedStandNote } from './ClosedStandNote'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { NoticeBox } from './Notice'
import { receiptHref } from '../eInvoiceView'
import Term from './Term'
import Labor35aKindField from './Labor35aKindField'
import CombineLinesDrawer from './CombineLinesDrawer'
import { plausiblePaidOn } from '../../../shared/assessment.ts'
import { showsTaxUnitField } from '../../../shared/costItem.ts'

type Props = {
  assessment: AssessmentView
  units: Unit[]
  // Woraus der Schlüssel einer geänderten Kostenart vorgeschlagen wird (#141)
  keyContext?: KeyContext
  // Zählertypen der Wohnungen des Objekts der Auswertung (#795); ohne sie kein „nach Verbrauch“ in der Zeile.
  meterTypes?: readonly MeterType[]
  // Arten mit Geräten im Objekt der Auswertung (#801); ohne sie kein „nach Anzahl der Geräte“ in der Zeile.
  deviceKinds?: readonly EquipmentKind[]
  onChange: (next: AssessmentView) => void
  onOpenItem?: (costItemId: string) => void
  // Ob das Jahr der Buchung einen ungespeicherten Entwurf hat (Durchsicht zu #309, MUSS 1) oder eine grüne Zeile vom
  // Vorschlag abweicht (Durchsicht zu #795, S2): „Alle grünen übernehmen“ im Eingang bucht eine solche Auswertung nicht.
  onYearDraft?: (assessmentId: string, dirty: boolean) => void
  // #762: Bucht die Auswertung in einen abgeschlossenen Zeitraum, sagt es ein Hinweis mit Sprung zur Abrechnung dieses
  // Zeitraums (wechselt vorher dorthin).
  onOpenSettlement?: (propertyId: string, periodKey: string) => void
  // Der Abrechnungszeitraum des Objekts dieser Auswertung, in dem ein Tag liegt (#1033): zeigt gleich nach dem Ändern des
  // Zahlungsdatums, wohin der Beleg kommt. Ohne die Angabe steht es erst nach dem Speichern da.
  periodLabelAt?: (day: string) => string
}

const ACTIONS: readonly string[] = ['', 'create', 'dismiss', 'release']
const isAction = (v: string): v is RowAction => ACTIONS.includes(v) || v.startsWith('link:')

export default function AssessmentReview({ assessment: a, units, keyContext, meterTypes, deviceKinds, onChange, onOpenItem, onYearDraft, onOpenSettlement, periodLabelAt }: Props) {
  const confirm = useConfirm()
  const [rows, setRows] = useState<Record<number, RowDraft>>(() => initialRows(a))
  const [preview, setPreview] = useState<BookingPreview | null>(null)
  // Zeitraum und Umsatzsteuer nach den Entscheidungen, sobald eine Vorschau sie nennt (#985, Gegenprüfung).
  const target = bookingTarget(a, preview)
  // Die Erfolgsmeldung samt der Gestalt der Zeilen, die die Buchung hinterlassen hat
  const [booked, setBooked] = useState<{ lines: string[]; shape: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // Fehler als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  // Die Eingaben beginnen von vorn, wenn sich Zustand oder Nummern der Zeilen ändern, also nach
  // einer Buchung dieses Belegs. Nicht bei jeder neuen Antwort: Bucht der Nutzer einen anderen
  // Beleg, lädt die Seite alle Auswertungen neu, und was er hier gerade eingibt, bliebe sonst
  // nicht stehen (Durchsicht zu #170).
  // Zurückgesetzt wird beim Rendern und nicht in einem Effekt: Ein Effekt lief auch beim ersten
  // Einfügen der Karte und erst nach dem Zeichnen, und eine Eingabe, die in diese Lücke fiel, war
  // danach still verschwunden (in Abnahme A wurde so nur eine von zwei Zeilen verknüpft).
  // Vorschau und Erfolgsmeldung gehen mit: Eine Vorschau sah den alten Stand, und ein „✓ Gebucht“
  // gilt nur für den Stand, den die eigene Buchung hinterlassen hat. Ändert sich die Gestalt von
  // außen (ein anderer Tab löscht die Position), wäre er für einen Augenblick irreführend.
  const shape = linesShape(a)
  const [rowsShape, setRowsShape] = useState(shape)
  if (rowsShape !== shape) {
    setRowsShape(shape)
    setRows(initialRows(a))
    setPreview(null)
    setBooked((b) => (b && b.shape === shape ? b : null))
  }
  // Eine Vorschau gilt nur für den Stand, den sie gesehen hat: Kommt die Auswertung neu (anderes
  // Jahr, eine andere Karte gebucht, Neuladen), verschwindet sie. Gebucht würde ohnehin nicht an
  // ihr vorbei (die Marke ergäbe „veraltet“), aber sie soll nichts zeigen, was nicht mehr gilt.
  useEffect(() => {
    setPreview(null)
  }, [a])
  // Was gezeigt wird, wird gebucht (shownRow): ein nicht mehr angebotenes Ziel gilt als offen.
  const shown: Record<number, RowDraft> = {}
  for (const line of a.lines) {
    const row = rows[line.idx]
    if (row) shown[line.idx] = shownRow(line, row)
  }
  const decisions = decisionsOf(a, shown)
  // Gewählte Aktionen und Korrekturen je Zeile zählen als offenes Formular (#346, 7a): Die Auswertung bleibt
  // auf dem Server, die Eingaben dieser Karte nicht. Verglichen wird mit dem Vorschlag, wie die Karte beginnt.
  useOpenWhenDiffers(rows, initialRows(a))

  const patch = (idx: number, p: Partial<RowDraft>) => {
    setRows((r) => {
      const current = r[idx]
      return current ? { ...r, [idx]: { ...current, ...(p.action === undefined ? {} : { besides: undefined }), ...p } } : r
    })
    // Eine Vorschau gilt nur für das, was sie gesehen hat.
    setPreview(null)
    setBooked(null)
  }

  async function showPreview(planned = decisions) {
    setBusy(true)
    setError('')
    try {
      setPreview(await planDecisions(a.id, planned))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function book() {
    if (!preview || busy) return
    let toSend = decisions
    if (preview.confirm.length > 0) {
      const idxs = preview.confirm.flatMap((c) => (c.idx === null ? [] : [c.idx]))
      // Ersetzt eine Zeile einen schon abgerechneten Betrag (#1360), ist beides eine echte Wahl: keine ist vorgewählt
      const replaces = preview.confirm.some((c) => c.topic === 'replace')
      const ok = await confirm({
        title: confirmTitle(preview.confirm),
        message: preview.confirm.map((c) => c.message).join(' '),
        confirmLabel: confirmLabel(decisions, preview.confirm),
        cancelLabel: 'Abbrechen',
        ...(replaces ? { defaultChoice: 'cancel' as const } : {}),
        // Danach steht die Vorschau der neuen Position da; gebucht wird erst sie
        ...(preview.confirm.some((c) => c.besides) ? { alternativeLabel: 'Zusätzlich anlegen', onAlternative: () => previewRows(rowsBesides(rows, preview.confirm)) } : {}),
      })
      if (!ok) return
      toSend = withConfirmed(decisions, idxs)
    }
    setBusy(true)
    setError('')
    try {
      const result = await bookDecisions(a.id, toSend, preview.token)
      if (result.kind === 'done') {
        setBooked({ lines: bookedLines(result.preview), shape: linesShape(result.assessment) })
        setPreview(null)
        onChange(result.assessment)
      } else if (result.kind === 'conflict') {
        setError(result.message)
        setPreview(null)
        onChange(result.assessment)
      } else {
        // Abgelehnt oder auf einem anderen Stand: die neue Vorschau zeigen, nichts ist gebucht.
        setError(result.message)
        setPreview(result.preview)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // Das Jahr der Buchung ist ein Entwurf am Feld (#309): Erst „Speichern“ schickt es. Solange er offen
  // ist, gibt es weder Vorschau noch Buchung, denn beide gälten noch für das bisherige Jahr.
  // Die Liste der Jahre hängt am gespeicherten Jahr; zieht es sich von außen nach, verfällt ein Entwurf
  // außerhalb der neuen Liste (MUSS 2). Das gewählte Jahr steht immer darin (`yearOptions`).
  const years = yearOptions(a)
  const year = useDraft(a.year, { scope: a.id, isValid: (y) => years.includes(y) })
  // Nach Leistungszeitraum oder nach Zahlung (#1033), ein Entwurf wie das Jahr
  // Bei abweichendem Abrechnungsjahr gehört das Zahlungsdatum dazu: Erst der Tag bestimmt den Zeitraum, nicht das Jahr.
  const asksPaidOn = a.paymentChoice?.paidOn !== undefined
  const payment = useDraft({ byPayment: a.byPayment === true, paidOn: a.paymentChoice?.paidOn ?? '' }, { scope: a.id })
  const paidOn = payment.value.paidOn
  const paidLabel = paidOn === (a.paymentChoice?.paidOn ?? '') ? a.paymentChoice?.label : plausiblePaidOn(a, paidOn) ? periodLabelAt?.(paidOn) : undefined
  const yearByPaidOn = asksPaidOn && a.byPayment === true
  const drafting = year.dirty || year.saving || payment.dirty || payment.saving
  const reportYear = useRef(onYearDraft)
  reportYear.current = onYearDraft
  const greenEdited = editedGreenLines(a, rows).length > 0
  useEffect(() => {
    reportYear.current?.(a.id, year.dirty || payment.dirty || greenEdited)
    return () => reportYear.current?.(a.id, false)
  }, [a.id, year.dirty, payment.dirty, greenEdited])
  // Als Text mit „Jahr ändern“, solange es zum gewählten Jahr passt (Nutzerrückmeldung zu #490: am Handy kostete das Feld
  // je Auswertung eine Zeile). Offen, sobald es abweicht, ein Entwurf besteht oder jemand ändern will.
  const pageYear = useOptionalPeriod()?.year ?? null
  const [askYear, setAskYear] = useState(false)
  const yearOpen = askYear || year.dirty || year.saving || pageYear === null || a.year !== pageYear
  const yearBox = useRef<HTMLSelectElement>(null)
  const focusYear = useRef(false)
  useEffect(() => {
    if (!focusYear.current || !yearOpen) return
    focusYear.current = false
    yearBox.current?.focus()
  })
  async function saveYear(next: number) {
    setError('')
    onChange(await changeAssessmentYear(a.id, next))
  }
  async function savePayment(next: { byPayment: boolean; paidOn: string }) {
    setError('')
    onChange(await changeByPayment(a.id, next.byPayment, asksPaidOn ? next.paidOn : undefined))
  }

  const notes = noteGroups(a)
  // „Alle Zeilen als eine Position anlegen“ (CombineLinesDrawer): der ausdrückliche Weg für eine Rechnung mit vielen Zeilen
  const [combining, setCombining] = useState(false)
  // Ist aus diesem Beleg schon eine Position gebucht (Teilzustand), legt die Karte keine zweite an: Sie verknüpft alle
  // offenen Zeilen mit ihr, über die gewohnte Vorschau.
  const ownTargets = sameReceiptTargets(a)
  const [ownChoice, setOwnChoice] = useState('')
  const ownTarget = ownTargets.find((c) => c.id === ownChoice) ?? ownTargets[0] ?? null
  const credit = openCredits(a)
  function linkAll(costItemId: string) {
    previewRows(linkAllRows(a, rows, costItemId))
  }
  // Die Eingaben ersetzen und gleich die Vorschau dazu zeigen
  function previewRows(next: Record<number, RowDraft>) {
    setRows(next)
    setBooked(null)
    const nextShown: Record<number, RowDraft> = {}
    for (const line of a.lines) {
      const row = next[line.idx]
      if (row) nextShown[line.idx] = shownRow(line, row)
    }
    void showPreview(decisionsOf(a, nextShown))
  }
  // Nach „Anlegen“ im Fenster ist sein Knopf verschwunden: Der Fokus geht auf die Erfolgsmeldung, nicht auf die Seite.
  const bookedBox = useRef<HTMLDivElement>(null)
  const focusBooked = useRef(false)
  useEffect(() => {
    if (!focusBooked.current || !booked) return
    focusBooked.current = false
    bookedBox.current?.focus()
  })

  return (
    <div className="stack assessment-review">
      {/* Nach Zahlung bei abweichendem Abrechnungsjahr sagt das Zahlungsdatum unten, wohin gebucht wird */}
      {yearByPaidOn ? null : yearOpen ? (
        <div className="row center">
          <label className="field">
            Jahr der Buchung
            <select ref={yearBox} aria-label="Jahr der Buchung" value={year.value} disabled={busy || year.saving || payment.dirty || payment.saving} onChange={(e) => { year.set(Number(e.target.value)); setPreview(null) }}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <DraftActions draft={year} onSave={saveYear} what="Jahr der Buchung" />
        </div>
      ) : (
        <div className="row center">
          <span>Jahr der Buchung: {a.year}</span>
          <button type="button" className="btn small ghost" onClick={() => { setAskYear(true); focusYear.current = true }}>Jahr ändern</button>
        </div>
      )}
      {a.paymentChoice ? (
        <fieldset>
          <legend className="field-legend">Diesen Beleg buchen</legend>
          <label className="checkline">
            <input type="radio" name={`${a.id}-by-payment`} checked={!payment.value.byPayment} disabled={busy || payment.saving || year.dirty || year.saving} onChange={() => { payment.set({ byPayment: false, paidOn: a.paymentChoice?.paidOn ?? '' }); setPreview(null) }} /> nach Leistungszeitraum
          </label>
          <label className="checkline">
            <input type="radio" name={`${a.id}-by-payment`} checked={payment.value.byPayment} disabled={busy || payment.saving || year.dirty || year.saving} onChange={() => { payment.set({ ...payment.value, byPayment: true }); setPreview(null) }} /> nach Zahlung{paidLabel && `, alles in ${paidLabel}`}
          </label>
          {asksPaidOn && payment.value.byPayment && (
            <label className="field">
              Bezahlt am
              <input type="date" value={payment.value.paidOn} disabled={busy || payment.saving} onChange={(e) => { payment.set({ byPayment: true, paidOn: e.target.value }); setPreview(null) }} />
            </label>
          )}
          {asksPaidOn && payment.value.byPayment && a.invoiceDate !== null && plausiblePaidOn(a, paidOn) && paidOn < a.invoiceDate && (
            <div className="muted" role="status">Der Tag liegt vor dem Rechnungsdatum {fmtDate(a.invoiceDate)}. Stimmt das, etwa bei einer Vorauszahlung, speichern Sie ihn so.</div>
          )}
          <DraftActions draft={payment} onSave={savePayment} what="Diesen Beleg buchen" />
          <div className="muted">
            {asksPaidOn
              ? 'Bei „nach Zahlung“ kommt der Beleg in den Abrechnungszeitraum, in dem Sie gezahlt haben. Vorgegeben ist das Rechnungsdatum; haben Sie an einem anderen Tag gezahlt, tragen Sie ihn ein.'
              : '„Nach Zahlung“ geht vom Rechnungsdatum aus. Haben Sie in einem anderen Jahr gezahlt, ändern Sie danach das Jahr der Buchung.'}
            {a.paymentChoice.heating && ' Heizkosten bleiben beim Zeitraum der Leistung, denn nach Verbrauch abgerechnet gehören sie dorthin.'}
          </div>
        </fieldset>
      ) : a.byPayment === true && (
        <div className="muted">Dieser Beleg wird nach Zahlung gebucht. Ändern lässt sich das, solange keine Zeile gebucht ist.</div>
      )}
      {a.heatingPeriodLabel && a.targetLabel && (
        <div className="muted">Die Heizkosten kommen in die Heizperiode {a.heatingPeriodLabel}; abgerechnet wird sie in {a.targetLabel}.</div>
      )}
      {a.heatingElsewhere && (
        <div className="muted">Die Heizkosten dieses Belegs kommen in die Heizperiode {a.heatingElsewhere.heatingPeriodLabel}; abgerechnet wird sie in {a.heatingElsewhere.targetLabel}. Das Jahr der Buchung oben zeigt, wohin die übrigen Zeilen kommen.</div>
      )}
      {a.propertyId === null && (
        <div className="warn">Zu welchem Objekt gehört dieser Beleg? Wählen Sie es bitte am Beleg unter „Ohne Position“; gebucht wird nur innerhalb eines Objekts.</div>
      )}
      {a.propertyId !== null && target.targetPeriod && (
        <ClosedStandNote page="beleg" propertyId={a.propertyId} period={{ param: target.targetPeriod, label: target.targetLabel ?? target.targetPeriod }}
          onNavigate={onOpenSettlement && a.propertyId !== null && target.targetPeriod ? () => onOpenSettlement(a.propertyId ?? '', target.targetPeriod ?? '') : undefined} />
      )}
      {a.sumWarning && <div className="warn">⚠ {a.sumWarning}</div>}
      {/* E-Rechnung (#189): woher die Angaben stammen und was dazu zu wissen ist */}
      {a.source === 'e-rechnung' && (
        <NoticeBox level="hint" action={<>Aus der <Term id="eInvoice">E-Rechnung</Term> übernommen: Betrag, Datum und Positionen stehen maschinenlesbar in der Rechnung, die KI wurde nicht gefragt.</>} />
      )}
      {notes.doubts.length > 0 && (
        <NoticeBox level="warning" action={<>{notes.doubts.map((n) => <span key={n} className="block">{n}</span>)}</>} />
      )}
      {/* Was nur informiert (bezahlte Abschläge), färbt keine Zeile und steht als Hinweis da */}
      {notes.info.length > 0 && (
        <NoticeBox level="hint" action={<>{notes.info.map((n) => <span key={n} className="block">{n}</span>)}<span className="block">{PREPAID_ADVICE}</span></>} />
      )}
      {/* Gerechnetes benennen, damit es geprüft werden kann (#34) */}
      {a.amountsAdjusted === 'netto' && (
        <NoticeBox level="warning" action={<>
          Die Positionen standen ohne Umsatzsteuer auf der Rechnung. Mietfuchs hat sie auf den Rechnungsbetrag hochgerechnet. Bitte die Beträge kurz prüfen.
        </>} />
      )}
      {a.laborFromTotal && (
        <NoticeBox level="warning" action={<>
          Der Arbeitskostenanteil nach § 35a EStG stand nur als ein Betrag auf der Rechnung. Mietfuchs hat ihn nach Beträgen auf die Positionen verteilt; Material gehört nicht dazu, Maschinen- und Fahrtkosten schon.
        </>} />
      )}
      <Table className="assessment-table row-groups">
        <thead>
          <tr>
            <th><span className="sr-only">Ampel</span></th>
            <th>Beschreibung</th>
            <th>Kostenart</th>
            <th>Umlageschlüssel</th>
            <th className="num">Betrag €<br />§35a-Lohn €</th>
          </tr>
        </thead>
          {a.lines.map((line) => {
            const row = shown[line.idx]
            if (!row) return null
            if (line.state === 'created' || line.state === 'linked') {
              return (
                <tbody key={line.idx}><tr>
                  <td><span className="ampel gruen" /></td>
                  <td colSpan={3}>
                    {line.description}{line.category && ` · ${line.category}`}
                    <div className="muted">{line.itemParts && line.partsDeleted
                      // Teile gelöscht (#1027): nur, was übrig ist; der Betrag der Zeile steht so nicht mehr in den Kosten.
                      ? `✓ ${line.state === 'created' ? 'angelegt' : 'verknüpft'}; übrig ist ${line.itemParts.map((p) => `${p.periodLabel} ${fmtEuro(p.amountCents)}`).join(', ')}, übrige Teile gelöscht`
                      : line.itemParts
                      // Nach Tagen geteilt (#1027, Durchsicht S4): alle Teile mit Zeitraum und Betrag.
                      ? `✓ ${line.state === 'created' ? `angelegt als ${line.itemParts.length} Teile` : `verknüpft mit den ${line.itemParts.length} Teilen`}: ${line.itemParts.map((p) => `${p.periodLabel} ${fmtEuro(p.amountCents)}`).join(', ')}`
                      : line.state === 'created' ? `✓ angelegt als „${line.itemDescription ?? '?'}“` : `✓ verknüpft mit „${line.itemDescription ?? '?'}“`}</div>
                    {line.state === 'linked' && (
                      <label className="checkline badge-next">
                        <input type="checkbox" aria-label={`„${line.description}“ lösen`} checked={row.action === 'release'}
                          onChange={(e) => patch(line.idx, { action: e.target.checked ? 'release' : '' })} /> lösen
                      </label>
                    )}
                    {/* Der Rückweg einer angelegten Zeile: Sie wird wieder offen, wenn ihre Position gelöscht ist. Gelöscht
                        wird in der Liste der Seite Kosten (das Fenster „Kostenposition bearbeiten“ hat kein Löschen). */}
                    {line.state === 'created' && onOpenItem && line.costItemId && (() => {
                      const id = line.costItemId
                      return (
                        <div className="muted">
                          <span>{line.itemParts
                            ? `Rückgängig: ${line.itemParts.length === 1 ? 'den übrigen Teil' : `alle ${line.itemParts.length} Teile`} löschen. Das geht auf der Seite Kosten: Öffnen Sie jeden Teil mit „✎ Bearbeiten“ und löschen Sie ihn dort mit „Löschen …“; mit dem letzten ist die Zeile wieder offen.`
                            : 'Rückgängig machen Sie das auf der Seite Kosten: Öffnen Sie die Position mit „✎ Bearbeiten“ und löschen Sie sie dort mit „Löschen …“.'}</span>{' '}
                          <button type="button" className="btn small secondary" onClick={() => onOpenItem(id)}>Position öffnen{' '}<span className="sr-only">({line.itemDescription ?? line.description})</span></button>
                        </div>
                      )
                    })()}
                  </td>
                  <td className="num">
                    {line.partsDeleted ? 'übrige Teile gelöscht' : line.amountCents === null ? '-' : fmtEuro(line.amountCents)}
                    <div className="muted">{line.labor35aCents === null ? '-' : fmtEuro(line.labor35aCents)}</div>
                  </td>
                </tr></tbody>
              )
            }
            const s = line.suggestion
            const laborKind = shownLaborKind(row, line)
            return (
              <tbody key={line.idx}>
                {/* Zwei Zeilen je Position (M10 aus #341): „Was geschieht?“ mit den langen Einträgen zum Verknüpfen über drei
                    Spalten, darunter die Felder der Position. In einer Zeile mit sieben Spalten musste die Tabelle bei
                    1440 px seitlich scrollen. Ampel und Betrag stehen in der ersten Zeile wie vorher neben der Wahl, der Lohn darunter.
                    Je Position ein <tbody>, damit die zwei Zeilen als Gruppe erkennbar sind (row-groups, Durchsicht von M10). */}
                <tr>
                  <td rowSpan={2}>
                    <span className={`ampel ${s?.level ?? 'gruen'}`} title={openReasons(line, row).join('\n')} />
                    {ampelNote(a, line) && <span className="sr-only" data-ampel-note>{ampelNote(a, line)}</span>}
                  </td>
                  <td colSpan={3}>
                    {/* Der Name der Auswahl nennt die Position; die sichtbare Frage hören Vorleser nicht doppelt */}
                    <span className="muted" aria-hidden="true">Was geschieht? </span>
                    <select className="select-wide" aria-label={`Was geschieht mit „${line.description}“?`} value={row.action}
                      onChange={(e) => { if (isAction(e.target.value)) patch(line.idx, { action: e.target.value }) }}>
                      {/* Eine verworfene Zeile steht als verworfen da. Wieder öffnen kennt der Server
                          nicht; anlegen oder verknüpfen lässt sie sich weiterhin. */}
                      {line.state === 'dismissed'
                        ? <option value="dismiss">✗ verworfen</option>
                        : <option value="">Offen lassen</option>}
                      <option value="create">Neu anlegen</option>
                      {linkChoices(line, row).map((c) => (fromSameReceipt(line, c.id)
                        // Eine Rechnung mit vielen Zeilen als eine Position. Ohne Betrag: Was aus ihm wird, sagt die Vorschau.
                        ? <option key={c.id} value={`link:${c.id}`}>Mit „{c.description}“ aus diesem Beleg verknüpfen</option>
                        : <option key={c.id} value={`link:${c.id}`}>Mit „{c.description}“ ({fmtEuro(c.amountCents)}{c.invoiceFile ? '' : ', ohne Beleg'}) verknüpfen</option>
                      ))}
                      {line.state !== 'dismissed' && <option value="dismiss">Verwerfen</option>}
                    </select>
                    {/* Eigener Leistungszeitraum laut E-Rechnung (#1033): Die Gründe unter der Tabelle nennen ihn, hier steht, welche Zeile gemeint ist */}
                    {lineServiceText(line) !== null && <div className="muted">{lineServiceText(line)}</div>}
                  </td>
                  <td className="num wraps" data-label="Betrag €">
                    <input aria-label="Betrag €" value={row.amount} onChange={(e) => patch(line.idx, { amount: e.target.value })} className="input-num" />
                    {lineVatNote(target, line, row) !== null && <small className="muted">{lineVatNote(target, line, row)}</small>}
                  </td>
                </tr>
                <tr>
                  <td data-label="Beschreibung">
                    <input aria-label="Beschreibung" value={row.description} onChange={(e) => patch(line.idx, { description: e.target.value })} className="input-wide" />
                    {/* #714: derselbe Satz wie im Kostenformular, wenn eine umlagefähige Zeile Rauchwarnmelder nennt; solange
                        die Zeile offen ist oder angelegt wird (bei „Verwerfen“ oder „Verknüpfen“ gibt es hier nichts zu entscheiden) */}
                    {(row.action === 'create' || row.action === '') && descriptionHint(row) !== null && !openReasons(line, row).includes(descriptionHint(row) ?? '') && <small className="muted">{descriptionHint(row)}</small>}
                    {(row.action === 'create' || row.action === '') && interestOnlyDescription(row) !== null && (
                      <div className="below-field"><button type="button" className="btn small secondary" onClick={(e) => {
                        patch(line.idx, { description: interestOnlyDescription(row) ?? row.description })
                        e.currentTarget.closest('td')?.querySelector('input')?.focus()
                      }}>{INTEREST_ONLY_LABEL}</button></div>
                    )}
                  </td>
                  <td data-label="Kostenart">
                    <select aria-label="Kostenart" value={row.category}
                      onChange={(e) => patch(line.idx, { category: e.target.value, externalTotalAmount: '', taxUnitId: undefined, ...aiPositionDefaults(e.target.value, units, [], keyContext, row.description) })}>
                      {row.category === '' && <option value="">Bitte wählen</option>}
                      {categoryOptions(row.category).map((c) => <option key={c}>{c}</option>)}
                    </select>
                    {/* #698: unter der Kostenart, aus der sie vorgeschlagen ist (die Betragsspalte ist zu schmal); beim Verknüpfen
                        nur, wenn die Position noch keine nennt (`shownLaborKind`) */}
                    {laborKind !== null && (
                      <Labor35aKindField compact value={laborKind.kind} suggested={laborKind.suggested} onChange={(labor35aKind) => patch(line.idx, { labor35aKind })} />
                    )}
                  </td>
                  <td data-label="Umlageschlüssel">
                    <AiKeyCell position={row} units={units} meterTypes={meterTypes} deviceKinds={deviceKinds} onChange={(p) => patch(line.idx, p)} />
                    {/* #932: nicht umlagefähige Kosten einer Wohnung zuordnen wie „Betrifft (für die Steuer)“ im Formular (#163),
                        damit „Kosten je Wohnung“ sie dort zeigt. Ohne Wahl das ganze Gebäude wie bisher. */}
                    {showsTaxUnitField(row.category) && taxUnitChoices(units, a.propertyId, row.taxUnitId ?? '').length > 0 && (
                      <div>
                        <span className="muted"><Term id="mixedUse">Betrifft (für die Steuer)</Term> </span>
                        <select aria-label="Betrifft (für die Steuer)" value={row.taxUnitId ?? ''} onChange={(e) => patch(line.idx, taxUnitPatch(e.target.value))}>
                          {taxUnitChoices(units, a.propertyId, row.taxUnitId ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </div>
                    )}
                  </td>
                  <td className="num" data-label="§35a-Lohn €"><input aria-label="§35a-Lohn €" value={row.labor35a} onChange={(e) => patch(line.idx, { labor35a: e.target.value })} className="input-num" placeholder="-" /></td>
                </tr>
              </tbody>
            )
          })}
      </Table>
      {ownTarget ? (
        <div className="row center">
          <span className="muted">Aus diesem Beleg ist schon eine Position gebucht.</span>
          {ownTargets.length > 1 && (
            <select aria-label="Position für alle offenen Zeilen" value={ownTarget.id} disabled={busy} onChange={(e) => { setOwnChoice(e.target.value); setPreview(null) }}>
              {ownTargets.map((c) => <option key={c.id} value={c.id}>{c.description}</option>)}
            </select>
          )}
          <button type="button" className="btn small secondary" disabled={busy || drafting} onClick={() => linkAll(ownTarget.id)}>Alle offenen Zeilen mit „{ownTarget.description}“ verknüpfen</button>
        </div>
      ) : combinableLines(a).length > 0 && (
        <div className="row center">
          <span className="muted">Eine Rechnung, eine Kostenposition (etwa Strom, Gas, Wasser)?</span>
          <button type="button" className="btn small secondary" disabled={busy || drafting} onClick={() => setCombining(true)}>{combineTitle(a)}</button>
        </div>
      )}
      {credit && (
        <NoticeBox level="warning" action={<>
          {credit.count === 1 ? `Eine Gutschrift über ${fmtEuro(credit.cents)} ist noch offen.` : `${credit.count} Gutschriften über zusammen ${fmtEuro(credit.cents)} sind noch offen.`}{' '}
          Gutschriften werden nie verrechnet: Legen Sie sie als eigene Position an (Neu anlegen), sonst legen Sie {fmtEuro(credit.cents)} zu viel um.
        </>} />
      )}
      {combining && (
        <CombineLinesDrawer key={a.id} assessment={a} units={units} keyContext={keyContext} onClose={() => setCombining(false)}
          onBooked={(result) => {
            setCombining(false)
            setPreview(null)
            if (result.kind === 'done') {
              setBooked({ lines: result.lines, shape: linesShape(result.assessment) })
              focusBooked.current = true
            } else setError(result.message)
            onChange(result.assessment)
          }} />
      )}
      {/* Begründungen und Positionen, die im Formular gepflegt werden, stehen unter der Tabelle:
          in einer Zeile scrollten sie auf dem Handy mit (Durchsicht zu #170). */}
      <div>
        {/* Jede Begründung einmal (`reasonChips`): Eine Rechnung mit vielen Zeilen nannte sonst dieselbe je Zeile. */}
        {reasonChips(a, shown).map((c) => <span key={c.text} className={`chip ${c.level}`}>{c.text}</span>)}
      </div>
      {a.lines.flatMap((l) => (l.state === 'open' ? (l.suggestion?.candidates ?? []).filter((c) => c.formOnly).map((c) => (
        <div key={`${l.idx}-${c.id}`} className="warn">
          {c.splitLine
            ? `„${l.description}“ wird nach Tagen auf die Abrechnungszeiträume geteilt; mit „${c.description}“ lässt sie sich deshalb nicht verknüpfen. Ist „${c.description}“ dieselbe Rechnung (etwa eine Schätzung), löschen Sie sie nach dem Buchen; ist „${c.description}“ schon die ganze Rechnung, verwerfen Sie die Zeile.`
            : `„${l.description}“: „${c.description}“ ${c.part ? 'ist ein Teil einer aufgeteilten Rechnung' : `wird ${c.key === 'amounts' ? 'mit Einzelbeträgen je Mieter' : 'laut Gemeinschaftsabrechnung'} verteilt`}; ihren Betrag pflegen Sie im Formular. Haben Sie die Position dort aktualisiert, verwerfen Sie diese Zeile hier danach, damit der Beleg nicht offen bleibt.`}{' '}
          {onOpenItem && <button className="btn small secondary" onClick={() => onOpenItem(c.id)}>Position öffnen<span className="sr-only">{` (${c.description})`}</span></button>}
        </div>
      )) : []))}
      {preview && (
        <div className="card inset" aria-label="Vorschau">
          <strong>Vorschau</strong>
          <ul>{previewLines(preview).map((t) => <li key={t}>{t}</li>)}</ul>
          {preview.notices.map((n) => <NoticeBox key={n} level="warning" action={n} />)}
          {/* Was „Buchen“ gleich fragt, steht schon hier (#1033): Sonst käme die Frage nach einer Vorschau, die davon nichts sagt */}
          {preview.errors.length === 0 && preview.confirm.length > 0 && (
            <NoticeBox level="warning" action={<><span className="block">Vor dem Buchen fragt Mietfuchs nach:</span>{preview.confirm.map((c) => <span key={`${c.idx}-${c.message}`} className="block">{c.message}</span>)}</>} />
          )}
          {preview.errors.map((e, i) => {
            const id = e.openItemId
            return (
              <NoticeBox key={i} level="error">
                {e.message}{' '}
                {id && onOpenItem && <button className="btn small secondary" onClick={() => onOpenItem(id)}>Position öffnen</button>}
              </NoticeBox>
            )
          })}
        </div>
      )}
      <ErrorSummary errors={errors} />
      {/* Ein Erfolg, kein Hinweis (Durchsicht der Hinweiskästen): grün, als Statusmeldung; das aria-label braucht die Rolle */}
      {booked && <div ref={bookedBox} tabIndex={-1} className="ok" role="status" aria-label="Gebucht">✓ Gebucht: {booked.lines.join(' · ')}</div>}
      <div className="row center">
        <a href={receiptHref(a.file)} target="_blank" rel="noreferrer">📎 Beleg ansehen</a>
        <div className="grow" />
        {/* Sichtprüfung E30: Was fehlt, steht neben den gesperrten Knöpfen */}
        {!busy && payment.dirty && <span className="muted">Erst speichern oder verwerfen, wonach der Beleg gebucht wird.</span>}
        {!busy && year.dirty && <span className="muted">Erst das Jahr speichern oder verwerfen.</span>}
        {!busy && !drafting && decisions.length === 0 && <span className="muted">Wählen Sie zuerst je Zeile, was geschieht.</span>}
        {!busy && !drafting && decisions.length > 0 && !preview && <span className="muted">Erst die Vorschau, dann buchen.</span>}
        <button className="btn secondary" disabled={busy || drafting || decisions.length === 0} onClick={() => void showPreview()}>Vorschau</button>
        <button className="btn" disabled={busy || drafting || !preview || preview.errors.length > 0} onClick={() => void book()}>Buchen</button>
      </div>
    </div>
  )
}
