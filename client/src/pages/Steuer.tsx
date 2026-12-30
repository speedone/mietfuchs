import { Fragment, useCallback, useEffect, useId, useState } from 'react'
import PrintButtons, { printLabel, usePrintInPage } from '../components/PrintButtons'
import { listPdfName, pdfBridge } from '../pdfExport'
import type { PrintOutput } from '../printJob'
import { ClosedStandNotesOfYear } from '../components/ClosedStandNote'
import { useSectionJump, type JumpProps, type JumpTarget } from '../focus'
import { TAX_HEADER_TARGET, SPREAD_REST_TARGET } from '../jumpTargets'
import type { DepositEntry, Settings, TaxExpenseItem, TaxOverview, TaxReceived, TaxReport, Tenancy, Unit } from '../types'
import { costsStep, emptyTax, taxStep } from '../emptyStock'
import EmptyState from '../components/EmptyState'
import { depositAppliedText } from '../depositSettlement'
import { api, errorText, fmtArea, fmtDate, fmtEuro, loadErrorText } from '../api'
import { OFFLINE_TEXT } from '../access'
import { useLoad, isFresh } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { useConfirm, useToast } from '../components/feedback'
import { useSaving } from '../useSaving'
import { localToday } from '../periodForm'
import { usePeriod } from '../period'
import { CalendarYearSelect } from '../components/PeriodSelect'
import { useOptionalProperty, useProperty, useSwitchProperty, withProperty } from '../property'
import { taxReceiptsPath } from '../documentForm'
import Card from '../components/Card'
import { OVERVIEW_NOTE, overviewMore, overviewView, showsOverview } from '../taxOverview'
import { effectiveLandlord, letterhead, sheetAddress } from '../landlord'
import PageHeader from '../components/PageHeader'
import Table from '../components/Table'
import { rentElsewhereTaxText, costModelLineTexts, acquisitionRelated, acquisitionRelatedText, acquisitionSumLevel, acquisitionSumText, ACQUISITION_RELATED_MORE, ACQUISITION_RELATED_TITLE, ACQUISITION_SUM_MORE, headerRows, allocationLabel, assignedUnitItems, DEFAULT_BASIS, excludedAreaDifference, incomeCentsFor, keyNotAreaDifference, keyNotAreaTitle, lateRentText, operatingPowerBalanceText, prepaymentNote, settlementSourcesText, showsSplit, stockCarryNote, surplusCentsFor, taxHints, maintenanceLineText, withdrawalLinesText, usageChangeTouchesWithdrawal, vatIncomeText, withdrawalSuspectDated, ETW_WITHDRAWAL_TEXT, type Basis, movedInLines, movedInText, movedOutLabels, movedOutLines, ownedTaxHint, unstatedText, type ShiftLine } from '../taxView'
import { StepList } from '../components/CalcSteps'
import DisclosureButton from '../components/DisclosureButton'
import Term from '../components/Term'
import { NoticeBox, TextNotice } from '../components/Notice'
import CheapRentCard from '../components/CheapRentCard'
import { ownedText, percentText, verdictText } from '../cheapRent'
import { andList } from '../../../shared/wording.ts'
import { LOAN_INTEREST_NOTE, LOAN_INTEREST_SPLIT_NOTE } from '../../../shared/surplusYears.ts'
import { monthSpanText } from '../../../shared/heatingPeriod.ts'
import { OPERATING_POWER_KEPT, OPERATING_POWER_REPORTED } from '../../../shared/operatingPower.ts'
import { anlageVLines } from '../anlageV'
import type { NoticeTab } from '../notices'
import { DEFERRED_COLUMN_NOTE, deferredCellText, deferredParts, deferredSumText, isSpreadItem, paidAfterTransfer, spreadAfterEnd, spreadEndedText, showsDeferred, spreadBlock, spreadCarriedText, spreadConditionsText, spreadIgnoredText, spreadItemText, spreadNothingDeductibleText, SPREAD_BLOCK_READING, SPREAD_CARRIED_MORE, spreadRestBeforeStartText, spreadRestText, SPREAD_REST_MORE, spreadUsageChangedText } from '../taxSpread'
import { arrearsClaimsText, claimsNotTaxedText, formerYearsText, incomeMore, incomeTable, lateDecemberText, OLD_LEASE_MORE, oldLeaseForwardText, possibleDepositText, TURN_OF_YEAR_MORE, turnOfYearLines, unallocatedText, unitRows } from '../taxIncome'
import { softBreak } from '../softBreak'
import { DEPOSIT_WAY } from '../../../shared/tenancyMenu.ts'

// `onNavigate`: der Sprung in die Stammdaten bei einer nicht eingetragenen Kopfangabe (#96 PR 2), dort zu den
// Steuerangaben des Objekts (#554).
// `units`: die Wohnungen des Objekts, für den Knopf im Jahr ohne Kosten (emptyStock.ts); ohne Angabe kein Knopf.
// `tenancies` (#765): für den ersten Schritt im Jahr ganz ohne Einnahmen und Kosten.
// `focus`: die Karte „Alle Objekte“ (`taxOverview`, #1100)
type Props = {
  settings: Settings | null; units?: readonly Unit[]; tenancies?: readonly Tenancy[]; onNavigate?: (tab: NoticeTab, focus?: JumpTarget) => void
  focus?: JumpTarget | null; onFocusDone?: () => void
}

export default function Steuer({ settings, units, tenancies, onNavigate, focus, onFocusDone }: Props) {
  const emptyStep = units && onNavigate ? costsStep(units) : null
  // Die Steuer rechnet im Kalenderjahr (#208, Entwurf 3.10).
  const { calendarYear: year } = usePeriod()
  const { property } = useProperty()
  const propertyId = property?.id
  // Vermieter, IBAN und Frist: am Objekt abweichend, sonst aus den Einstellungen (#92).
  const landlord = settings ? effectiveLandlord(property, settings) : null
  const landlordAddress = settings?.printLandlord === true ? sheetAddress(property, settings) : ''
  const [data, setData] = useState<TaxReport | null>(null)
  // Steuerlich maßgeblich ist das tatsächlich Zugeflossene; das vereinbarte Soll bleibt zum
  // Abgleich umschaltbar. Die Begründung steht in taxView.ts.
  const [basis, setBasis] = useState<Basis>(DEFAULT_BASIS)
  // „Verträge und Dokumente mitnehmen“ (#802, Entwurf 11.5): nur für diesen Download, an.
  const [withDocuments, setWithDocuments] = useState(true)
  const [error, setError] = useState('')

  // `fetchReport` wirft bei einem Fehler (useLoad, #758); `load` nach dem Speichern zeigt ihn als Satz über der Seite.
  const fetchReport = useCallback((signal: AbortSignal) => {
    return api<TaxReport>(withProperty(`/api/taxreport/${year}`, propertyId), { signal })
      .then((d) => { if (signal.aborted) return; setData(d); setError('') })
  }, [year, propertyId])
  const { state: loadState, retry, reload } = useLoad(fetchReport)
  const load = useCallback(() => reload().catch((e: unknown) => setError(loadErrorText(e))), [reload])
  const jumpAt = useSectionJump(focus, ['taxOverview'], loadState.phase === 'ready', onFocusDone)
  // Aus Kautionen einbehalten (#228): nicht in den Einnahmen, nur ein Hinweis mit Betrag.
  const [deposits, setDeposits] = useState<DepositEntry[]>([])
  useEffect(() => {
    api<DepositEntry[]>(withProperty('/api/deposit-entries', propertyId)).then((d) => setDeposits(Array.isArray(d) ? d : [])).catch(() => setDeposits([]))
  }, [propertyId])
  const depositApplied = depositAppliedText(deposits, year)
  // #765: ein Jahr ohne Einnahmen und Kosten (emptyStock.ts); Drucken und das ZIP der Belege stehen dann nicht da.
  const empty = data !== null && emptyTax(data, { depositApplied: depositApplied !== null })

  // Der Seitentitel wird zum Dateinamen beim „Als PDF speichern“; zurückgesetzt wird er erst bei der
  // nächsten Bedienung (Safari, siehe printJob.ts).
  const printSheet = usePrintInPage('[data-tax-sheet]')
  const print = (output: PrintOutput) => {
    const title = `Steuerübersicht Anlage V ${year}`
    printSheet(output, { title, pdfName: listPdfName({ when: localToday(), title, place: property?.name ?? '' }) })
  }

  const incomeCents = data ? incomeCentsFor(data, basis) : 0
  const surplusCents = data ? surplusCentsFor(data, basis) : 0
  // `null`, solange keine Fläche erfasst ist: Ein Prozentsatz von 0 wäre dort eine Aussage
  // über etwas, das niemand eingetragen hat.
  const sharePct = data && data.totalAreaM2 > 0
    ? Math.round((data.selfUsedAreaM2 / data.totalAreaM2) * 1000) / 10
    : null
  const ownedHint = ownedTaxHint(property, year)
  const hints = data ? taxHints(data, basis, property?.kind, property) : []
  const afterEnd = data ? spreadAfterEnd(data, property ?? null) : null
  // #1521: Nach dem Verkauf ist das Jahr meist leer; der Hinweis steht deshalb auch dort.
  const endedBySale = data && hints.includes('spreadEndedBySale')
    ? <NoticeBox level="hint" title={<>Die <Term id="spread82b">Verteilung</Term> endete mit dem Verkauf</>} action={spreadEndedText(data, property)} />
    : null
  const vatText = data ? vatIncomeText(data, basis) : null
  const acquisition = data ? acquisitionRelated(data, property ?? null) : null
  const note = data ? prepaymentNote(data) : null
  const sources = data ? settlementSourcesText(data) : null
  // Teilweise Eigennutzung (#163): Spalten privat und abziehbar nur, wenn es etwas Privates gibt.
  const split = data ? showsSplit(data) : false
  const keyDiff = data ? keyNotAreaDifference(data) : null
  const excludedDiff = data ? excludedAreaDifference(data) : null
  const assigned = data ? assignedUnitItems(data) : []

  return (
    <>
      <div className="no-print">
        {/* Drucken und das ZIP stehen oben rechts wie die Knöpfe jeder Seite (#991, ein Ort je Aktion); Jahr, Ansatz und der
            Haken für das ZIP bleiben in der Karte darunter. Gesperrt, solange Jahr und geladene Zahlen nicht zusammengehören
            (#758), sonst druckte der Knopf die Zahlen des alten Jahres unter der Überschrift des neuen. */}
        <PageHeader context="calendar" title="Steuer (Anlage V)" subtitle={`Jahresübersicht für die Einkünfte aus Vermietung - Einnahmen, Werbungskosten und Überschuss.${pdfBridge() ? '' : ' Als PDF speichern über „🖨 Drucken / PDF“.'}`}
          actions={!empty && (
            <>
              <PrintButtons className="btn" label={printLabel()} onPrint={print} disabled={!data || !isFresh(loadState) || data.year !== year} />
              {/* Dasselbe ZIP wie in den Unterlagen, Ansicht „Nach Kostenart“ (BelegeOrdner.tsx); hier, wo man es für die Erklärung sucht. */}
              <a className="btn secondary" href={withProperty(taxReceiptsPath(year, withDocuments), propertyId)} download>🧾 Belege für die Steuer (ZIP)</a>
            </>
          )} />
      </div>
      {error && loadState.phase === 'ready' && <NoticeBox level="error" action={error} />}
      {/* #762: Die Steuer rechnet mit den Zahlungen und Kosten von heute, den Eigenanteil aus dem abgeschlossenen Stand */}
      <div className="no-print mb-6"><ClosedStandNotesOfYear page="steuer" year={year} onNavigate={onNavigate ? () => onNavigate('abrechnung') : undefined} /></div>

      <div className="card no-print">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <CalendarYearSelect className="width-s" />
          <label className="field">
            Einnahmen ansetzen als
            <select value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
              <option value="ist">tatsächlich gezahlt (Zuflussprinzip)</option>
              <option value="soll">vereinbart (Soll) - nur zum Abgleich</option>
            </select>
          </label>
          <div className="field" />
          {!empty && (
            <label className="checkline">
              <input type="checkbox" checked={withDocuments} onChange={(e) => setWithDocuments(e.target.checked)} />
              {' '}Verträge und Dokumente mitnehmen
            </label>
          )}
        </div>
        {!empty && <p className="muted text-s">Das ZIP enthält alle Belege des Jahres nach den Gruppen der Anlage V, auch die nicht umlagefähigen, mit einer Übersicht; mit dem Haken dazu die Verträge der Mietverhältnisse des Jahres und Dokumente, die Sie dafür vorgesehen haben (Seite „Unterlagen“).</p>}
      </div>

      <LoadGate state={loadState} retry={retry} what="die Steuerübersicht">
      {/* #765: Ohne Einnahmen und ohne Kosten im Jahr der erste Schritt statt der Übersicht mit lauter Nullen. */}
      {empty && (() => {
        const step = taxStep(units ?? [], tenancies ?? null, year)
        return (
          <div className="card no-print">
            {endedBySale}
            <EmptyState
              action={units && onNavigate ? { label: step.label, onClick: () => onNavigate(step.tab, step.focus ?? undefined) } : null}
              secondary={units && onNavigate && step.secondary ? { label: step.secondary.label, onClick: () => onNavigate(step.secondary?.tab ?? 'kosten', step.secondary?.focus) } : null}
            >
              {step.text}
            </EmptyState>
          </div>
        )
      })()}

      {data && !empty && (
        <>
          <div className="kpis no-print">
            <div className="kpi">
              <div className="v">{fmtEuro(incomeCents)}</div>
              <div className="l">Einnahmen {year}</div>
            </div>
            {/* #163: Die Hauptzahl ist der abziehbare Teil, der private steht klein darunter. Ohne
                Eigennutzung sind beide dieselbe Zahl, und die Karte bleibt, wie sie war. */}
            <div className="kpi">
              <div className="v">{fmtEuro(data.expenses.deductibleCents)}</div>
              <div className="l">{split ? 'Werbungskosten (abziehbar)' : 'Werbungskosten'}</div>
              {split && (data.expenses.privateCents !== 0 || data.expenses.gratuitousCents || data.expenses.deferredCents) && (
                <div className="muted" style={{ fontSize: 12 }}>
                  gesamt {fmtEuro(data.expenses.totalCents)}
                  {data.expenses.privateCents !== 0 && <> · davon privat {fmtEuro(data.expenses.privateCents)}</>}
                  {data.expenses.gratuitousCents ? <> · unentgeltlich {fmtEuro(data.expenses.gratuitousCents)}</> : null}
                  {/* #262 PR 3, Durchsicht S1: nach Vorzeichen getrennt benannt, nie ein negatives „verschoben“. */}
                  {deferredParts(data).outCents > 0 && <> · in Folgejahre verschoben {fmtEuro(deferredParts(data).outCents)}</>}
                  {deferredParts(data).inCents > 0 && <> · aus Vorjahren {fmtEuro(deferredParts(data).inCents)}</>}
                </div>
              )}
            </div>
            <div className="kpi">
              <div className="v" style={{ color: surplusCents >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {fmtEuro(surplusCents)}
              </div>
              <div className="l">{surplusCents >= 0 ? 'Überschuss' : 'Verlust'} (Einkünfte)</div>
            </div>
          </div>

          <div className="card" data-tax-sheet="">
            {/* Kopfzeile mit dem Tag des Ausdrucks (N5, #341), wie auf der Abrechnung */}
            <div className="muted flex flex-wrap justify-between gap-x-4">
              <span>{letterhead(landlord?.landlordName, property)}</span>
              <span>Stand {fmtDate(localToday())}</span>
            </div>
            {/* #1223: Der Name steht schon in der Kopfzeile */}
            {landlordAddress !== '' && <div className="muted">{softBreak(`Anschrift des Vermieters: ${landlordAddress}`)}</div>}
            <h2>Steuerübersicht {year} - Einkünfte aus Vermietung und Verpachtung</h2>
            <div className="muted">
              Einnahmen angesetzt als {basis === 'soll' ? 'vereinbartes Soll' : 'tatsächlich gezahlt (Zuflussprinzip)'}.
              Werbungskosten im Jahr der Zahlung (§ 11 Abs. 2 EStG), wenn an der Kostenposition „Bezahlt am“
              eingetragen ist; ohne Datum im Jahr ihrer Abrechnung.
            </div>

            {/* Auch im Druck sichtbar: Ein ausgedrucktes Blatt auf Soll-Basis ginge sonst ohne
                jeden Vorbehalt zum Steuerberater oder ins Formular. */}
            {/* M8 (#346, Schritt 10): jeder Hinweis als Titel, ein Satz „was tun“ und der Rest unter „Mehr dazu“;
                im Druck steht der Rest mit da (NoticeBox). */}
            {/* Umsatzsteuer (#316, #884): die vereinnahmte steht als eigene Zeile der Einnahmen; der Hinweis nennt, was fehlt. */}
            {vatText && <NoticeBox level="hint" title="Umsatzsteuer in der Anlage V" action={vatText} />}
            {hints.includes('sollIsNotTaxBasis') && (
              <NoticeBox
                level="warning"
                title="Diese Ansicht rechnet mit dem vereinbarten Soll."
                action={<>Für die Steuererklärung bitte auf <em>tatsächlich gezahlt</em> umschalten.</>}
                more={<>
                  Für die Anlage V zählt, was tatsächlich zugeflossen ist (§ 11 Abs. 1 Satz 1 EStG) - eine vereinbarte,
                  aber nicht gezahlte Miete ist keine Einnahme. Das Soll ist zum Abgleich gedacht, etwa um Rückstände zu sehen.
                </>}
              />
            )}

            <h3>Kopf der Anlage V</h3>
            {/* #96 PR 2 (Entwurf B3): der Kopf der Anlage V, auch im Druck, vor den Einnahmen wie im Vordruck. Der Kommentar
                steht hinter der Überschrift: davor läse der Wächter S31 (uiRules.test.ts) die Karte als eine mit Überschrift. */}
            <Table className="stacked">
              <tbody>
                {headerRows(data, property, year).map((r) => (
                  <tr key={r.key}>
                    <td>
                      {r.label}
                      {r.line !== null && <div className="muted cell-sub">Zeile {r.line}{r.code !== undefined ? `, Kennzahl ${r.code}` : ''}</div>}
                    </td>
                    <td data-label="Angabe" className="num">
                      {r.value ?? <>
                        <span className="muted">nicht eingetragen</span>
                        {onNavigate && <> <button className="btn small ghost no-print" onClick={() => onNavigate('stammdaten', TAX_HEADER_TARGET)}>Hier eintragen → Stammdaten</button></>}
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="muted">
              {anlageVLines(year)?.header?.use !== undefined ? `Zeile ${anlageVLines(year)?.header?.use}: ` : ''}Eine Ferienwohnung oder kurzfristige
              Vermietung rechnet Mietfuchs nicht; dafür gibt es die Anlage V-FeWo. Die <Term id="cheapRent">verbilligte Vermietung</Term> an
              Angehörige prüft die Übersicht bei den Werbungskosten.
            </div>

            <h3>Einnahmen</h3>
            {/* #312 PR 3: eine Tabelle nach Zeilen der Anlage V mit zwei Betragsspalten, eingegangen (Ist) und vereinbart
                (Soll). Die Spalte der gewählten Grundlage steht vorn, die andere heißt „zum Abgleich“. Zeilen, Beträge
                und Bedingungen kommen aus taxIncome.ts; die Seite rendert nur. Am Handy `stacked`. */}
            <IncomeTableView report={data} basis={basis} />
            <p className="muted fine">
              Tragen Sie jede Zeile einzeln ein; die Summe ergibt sich {anlageVLines(year)?.income.total !== undefined ? `in Zeile ${anlageVLines(year)?.income.total}` : 'daraus'}.
              Eingegangen und vereinbart lassen sich nur in der Summe vergleichen: Ein Rückstand oder eine Vorauszahlung
              verschiebt Beträge zwischen den Zeilen und Jahren, und Nachzahlungen aus der Abrechnung und Mieten für frühere
              Jahre haben kein vereinbartes Gegenstück.
            </p>
            <IncomeMore year={year} />
            <UnitIncome report={data} year={year} />

            {/* #312 PR 3 (E8 nach der Durchsicht von PR 2): die Zehn-Tage-Regel nur mit Betrag. Mietfuchs wendet sie an, wo
                die Fälligkeit aus dem Gesetz folgt (§ 556b Abs. 1 BGB); vorwärts ruhig, ohne Vorbehalt. Nie ein Satz, der
                eine Verschiebung ins alte Jahr nahelegt, wenn die Fälligkeit außerhalb der kurzen Zeit lag. */}
            {hints.includes('turnOfYear') && (
              <NoticeBox
                level="hint"
                title={<><Term id="tenDayRule">Zehn-Tage-Regel</Term> am Jahreswechsel</>}
                action={<>{turnOfYearLines(data).map((l) => <span key={l} className="block">{l}</span>)}</>}
                more={TURN_OF_YEAR_MORE}
              />
            )}
            {hints.includes('turnOfYearOldLease') && (
              <NoticeBox
                level="hint"
                title="Januarmiete Ende Dezember: Fälligkeit laut Vertrag prüfen"
                action={oldLeaseForwardText(data)}
                more={OLD_LEASE_MORE}
              />
            )}
            {hints.includes('lateDecember') && <p className="muted fine">{lateDecemberText(data)}</p>}
            {hints.includes('unallocatedPayment') && (
              <NoticeBox
                level="hint"
                title={unallocatedText(data)}
                action={<>
                  Prüfen Sie im <em>Mietkonto</em>, wofür die Zahlung war, etwa eine Kaution, eine Zahlung nach dem Auszug oder
                  nach dem Ende einer Staffel. Mietfuchs zählt den Betrag zu den Mieten ohne Umlagen.
                </>}
              />
            )}
            {hints.includes('possibleDeposit') && (
              <NoticeBox
                level="warning"
                title="Ist das die Kaution?"
                context={possibleDepositText(data)}
                action={<>
                  Prüfen Sie im <em>Mietkonto</em> Art und Betrag. Ist es die Kaution, buchen Sie die Zahlung hier um; sie steht
                  dann {DEPOSIT_WAY}.
                  <DepositMoveButtons deposits={data.income.received?.possibleDeposits ?? []} onMoved={load} />
                </>}
                more="Der Vermieter hat die Kaution getrennt von seinem Vermögen anzulegen (§ 551 Abs. 3 BGB)."
              />
            )}
            {depositApplied && <NoticeBox level="hint" title="Einbehaltene Kaution" action={depositApplied} />}
            {(() => {
              const arrears = basis === 'ist' ? arrearsClaimsText(data.income.received?.arrearsClaimCents, data.income.received?.arrearsClaimVatCents, data.year) : null
              return arrears && <NoticeBox level="hint" title="Gezahlte Mietrückstände" action={arrears} />
            })()}
            {(() => {
              const notTaxed = claimsNotTaxedText(data.income.received?.claimsNotTaxedCents, data.income.received?.claimsNotTaxedUndated)
              return notTaxed && <NoticeBox level="hint" title="Nicht steuerbare Forderungen" action={notTaxed} />
            })()}
            {hints.includes('formerYears') && (
              <NoticeBox
                level="hint"
                title={<><Term id="formerYearsRent">Mieten für frühere Jahre</Term></>}
                action={formerYearsText(data)}
              />
            )}

            {hints.includes('rentElsewhere') && <NoticeBox level="warning" title="Einnahmen unvollständig" action={rentElsewhereTaxText(data)} />}

            {hints.includes('paymentsMissing') && (
              <NoticeBox
                level="warning"
                title={data.income.tenanciesWithoutPayment === data.income.tenanciesWithSoll
                  ? `Für ${year} ist keine einzige Mietzahlung erfasst.`
                  : `Für ${data.income.tenanciesWithoutPayment} von ${data.income.tenanciesWithSoll} Mietverhältnissen ist ${year} keine einzige Mietzahlung erfasst.`}
                action={<>
                  Die angesetzten Einnahmen sind dann zu niedrig, und das sieht man der Summe nicht an. Bitte
                  im <em>Mietkonto</em> nachtragen, bevor diese Zahl in die Anlage V geht.
                </>}
              />
            )}

            {/* #336 und #323: ein Satz für jeden, ohne Bedingung: Ob ein Mieter Kosten übernommen hat oder eine
                Garage umsatzsteuerpflichtig ist, kann Mietfuchs am Bestand nicht sicher erkennen (eine Einheit ohne
                Fläche kann auch eine Wohnung mit vergessener Fläche sein, und die Nebenleistung hängt am Mieter, nicht
                an der Einheit). Seit #890 rechnet es die Umsatzsteuer eines Stellplatzes, wenn sie am Mietverhältnis
                angegeben ist (Stufe `parking`); erkannt wird sie weiterhin nicht. */}
            <p className="muted fine">
              Kosten, die ein Mieter für Sie übernommen hat, etwa eine mit der Miete verrechnete Renovierung, rechnet
              Mietfuchs nicht (<Term id="tenantPaidCosts">vom Mieter übernommene Kosten</Term>). Die Umsatzsteuer, die
              bei einer getrennt vermieteten Garage oder einem Stellplatz anfallen kann, rechnet es nur, wenn Sie am
              Mietverhältnis angeben, dass Sie sie mit Umsatzsteuer vermieten
              (<Term id="garageVat">Umsatzsteuer bei Garage und Stellplatz</Term>).
            </p>

            {/* Der Befund aus #70: Abrechnung und Steuerübersicht nennen bei den Vorauszahlungen
                verschiedene Zahlen, und beide sind richtig. Bisher stand das nirgends, und wer sie
                verglich, hielt eine davon für falsch.
                **Keine Ursache behaupten.** Der Abstand kann aus der Jahreskorrektur kommen oder
                daraus, dass ein Mietverhältnis auf einer Wohnung außerhalb der Abrechnungseinheit
                liegt, und meistens aus beidem zu unbekannten Teilen. Der erste Entwurf schrieb ihn
                der Korrektur zu; gemessen kamen von 1.500 € Abstand nur 600 € von dort. */}
            {sources && <p className="muted">{sources}</p>}
            {lateRentText(data) && <p className="muted">{lateRentText(data)}</p>}
            {note && (
              <NoticeBox
                level="hint"
                title="Vorauszahlungen in Abrechnung und Steuerübersicht"
                action={<>
                  Die Abrechnung {year} setzt bei den Vorauszahlungen{' '}
                  <strong>{fmtEuro(note.settlementCents)}</strong> an, hier steht das vereinbarte Soll
                  von {fmtEuro(note.sollCents)}.
                </>}
                more={<>
                  Beide Zahlen sind richtig und beantworten verschiedene
                  Fragen: Die Abrechnung setzt die vereinbarten Vorauszahlungen an, oder den tatsächlich
                  gezahlten Betrag, wenn Sie ihn dort mit „✎ anpassen“ erfasst haben, und verteilt nur über
                  Wohnungen, die zur Abrechnungseinheit gehören.
                  {note.transferFrom && <> Das Soll endet hier mit dem Übergang des Objekts: Ab {monthSpanText([note.transferFrom])}{' '}
                  zählt es nicht mehr, die Abrechnung rechnet weiter.</>}
                  {note.jahreskorrektur && <> Für {year} ist dazu eine <strong>Jahreskorrektur der
                  Vorauszahlungen</strong> erfasst.</>}
                  {note.closed && <> Die Abrechnung {year} ist abgeschlossen: Ihr Ansatz steht so da, wie
                  er beim Abschluss gerechnet wurde, das Soll rechnet Mietfuchs heute. Rechnet Mietfuchs
                  inzwischen anders, zum Beispiel im angebrochenen Ein- oder Auszugsmonat, zeigt die Seite
                  Abrechnung den Unterschied.</>}
                </>}
              />
            )}

            <h3>Werbungskosten</h3>
            {data.expenses.groups.length === 0 ? (
              <div className="empty">
                Keine Kostenpositionen für {year} erfasst.
                {emptyStep && onNavigate && (
                  <div className="row centered no-print">
                    <button type="button" className="btn secondary" onClick={() => onNavigate(emptyStep.tab, emptyStep.focus ?? undefined)}>{emptyStep.label}</button>
                  </div>
                )}
              </div>
            ) : split ? (
              <SplitTable report={data} />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Position</th>
                    <th className="num">Betrag</th>
                  </tr>
                </thead>
                <tbody>
                  {data.expenses.groups.map((g) => (
                    <Fragment key={g.group}>
                      {g.categories.map((c) => (
                        <tr key={c.category}>
                          <td>
                            {softBreak(c.category)}
                            <div className="muted cell-sub">{g.group}</div>
                          </td>
                          <td className="num">{fmtEuro(c.amountCents)}</td>
                        </tr>
                      ))}
                      {g.categories.length > 1 && (
                        <tr className="subtotal">
                          <td>Summe {g.group}</td>
                          <td className="num">{fmtEuro(g.amountCents)}</td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Summe Werbungskosten</td>
                    <td className="num">{fmtEuro(data.expenses.totalCents)}</td>
                  </tr>
                </tfoot>
              </Table>
            )}

            {/* #96 PR 1 (A4.1): die Zeilen des Erhaltungsaufwands, auch im Druck. Vor der Kürzung nach den Zeilen 87/88, in
                der Reihenfolge des Vordrucks (Test in Steuer.test.tsx). */}
            {hints.includes('maintenanceLines') && (() => {
              const t = maintenanceLineText(data, isSpreadItem)
              return (
                <NoticeBox
                  level="hint"
                  title="Erhaltungsaufwand, einschließlich Entnahmen aus der Erhaltungsrücklage"
                  action={<>{t.unspread}{t.unspread && t.spread ? ' ' : ''}{t.spread}</>}
                  more="Eine Entnahme zählt im Jahr, in dem die Gemeinschaft das Geld für die Maßnahme ausgibt (BFH, Urteil vom 14.01.2025, IX R 19/24); das steht in ihrer Hausgeldabrechnung dieses Jahres."
                />
              )
            })()}
            {/* #262 PR 3 (E-5): der Block der Zeilen 57 bis 72 nach 55/56 und vor der Kürzung (87/88), auch im Druck. */}
            <SpreadBlockView report={data} />
            {hints.includes('spreadConditions') && (
              <NoticeBox
                level="warning"
                title={<><Term id="spread82b">Verteilung nach § 82b EStDV</Term>: Voraussetzungen prüfen</>}
                action={spreadConditionsText(data, property?.kind).action}
                more={spreadConditionsText(data, property?.kind).more}
              />
            )}
            {hints.includes('spreadCarried') && (
              <NoticeBox level="hint" title="Anteile verteilten Erhaltungsaufwands aus Vorjahren" action={spreadCarriedText(data)} more={SPREAD_CARRIED_MORE} />
            )}
            {hints.includes('spreadNothingDeductible') && (
              <NoticeBox level="hint" title="Verteilung ohne abziehbaren Teil" action={spreadNothingDeductibleText(data)} />
            )}
            {hints.includes('spreadIgnored') && (
              <NoticeBox level="warning" title="Verteilung gespeichert, aber nicht gerechnet" action={spreadIgnoredText(data)} />
            )}
            {/* #262 PR 4 (E-7): vorzeitiges Ende nach § 82b Abs. 2 EStDV am Objekt. */}
            {hints.includes('spreadRest') && (
              <NoticeBox level="hint" title={<>Rest der <Term id="spread82b">Verteilung</Term> in diesem Jahr (§ 82b Abs. 2 EStDV)</>} action={spreadRestText(data, property)} more={SPREAD_REST_MORE} />
            )}
            {hints.includes('spreadRestBeforeStart') && (
              <NoticeBox level={paidAfterTransfer(data, property) ? 'warning' : 'hint'} title={paidAfterTransfer(data, property) ? 'Nach dem Übergang bezahlt: nicht verteilt' : 'Verteilung endet im Jahr der Zahlung'} action={spreadRestBeforeStartText(data, property)} />
            )}
            {endedBySale}
            {/* #1521: archiviert oder nicht mehr vermietet, und die Anteile laufen weiter. */}
            {hints.includes('spreadAfterEnd') && afterEnd && (
              <NoticeBox level="warning" title={<>Die <Term id="spread82b">Verteilung</Term> läuft nach dem Ende weiter: Jahr prüfen</>} action={afterEnd.text} more={SPREAD_REST_MORE}
                fix={afterEnd.enter && onNavigate ? { label: 'Hier eintragen → Stammdaten', onClick: () => onNavigate('stammdaten', SPREAD_REST_TARGET) } : null} />
            )}

            {/* #96 PR 2 (A4.4, Durchsicht X6): anschaffungsnahe Herstellungskosten, auch im Druck. */}
            {/* #801 PR 7: Mit Anschaffungskosten am Objekt nennt er die Summe; ohne bleibt er, wie er war. */}
            {hints.includes('acquisitionRelated') && acquisition && (
              <NoticeBox
                level={data.acquisitionSum ? acquisitionSumLevel(data.acquisitionSum) : 'hint'}
                title={<><Term id="acquisitionRelatedCosts">Anschaffungsnahe Herstellungskosten</Term>: {ACQUISITION_RELATED_TITLE}</>}
                action={data.acquisitionSum ? acquisitionSumText(data.acquisitionSum) : acquisitionRelatedText(acquisition)}
                more={data.acquisitionSum ? ACQUISITION_SUM_MORE : ACQUISITION_RELATED_MORE}
              />
            )}
            {/* #257: Auch im Druck, denn der Steuerberater braucht Quote und Vergleichsmiete; je Wohnung alle Urteile, auch
                Prognose, Untergrenze und fehlende Vergleichsmiete (Durchsicht von PR #422, S2). */}
            {(() => {
              const cheap = data.cheapRent
              const law = cheap?.law
              if (!cheap || !law) return null
              const owned = ownedText(cheap, year)
              // Nicht mehr im Besitz und keine Quote davor: Der Hinweis steht dann allein, damit nichts still ungekürzt bleibt.
              if (cheap.quoteYear === null) return data.expenses.items.length > 0 && owned ? <NoticeBox level="hint" title="Verbilligte Vermietung" action={owned} /> : null
              return cheap.units.filter((u) => u.tenancies.length > 0).map((u) => (
                <NoticeBox key={u.unitId} level="hint"
                  title={<>Verbilligte Vermietung: {u.unitName}{u.tenancies.some((t) => t.verdict === 'lowerBound') ? (u.gratuitousCents === 0 ? ', Angabe fehlt, nicht gekürzt' : ', Angabe fehlt') : ''}</>}
                  action={<>
                    {owned && <span className="block">{owned}</span>}
                    {u.tenancies.map((t) => <span key={t.tenancyId} className="block">{verdictText(t, law, cheap.owned !== undefined)}</span>)}
                    {u.gratuitousCents !== 0 && (
                      <span className="block">
                        {fmtEuro(u.gratuitousCents)} der Werbungskosten dieser Wohnung sind als unentgeltlicher Teil nicht abziehbar
                        (entgeltlich {percentText(u.paidFactor)}); die Spalte „abziehbar“ zeigt sie schon gekürzt, bitte nicht ein zweites Mal
                        kürzen. Die Abschreibung der Wohnung und Schuldzinsen, die nicht unter den Kosten stehen, kürzen Sie nach derselben Quote.
                      </span>
                    )}
                    {u.notes?.map((text) => <span key={text} className="block">{text}</span>)}
                  </>}
                  more={<>Ortsübliche Warmmiete laut {u.sources.map((e) => `${e.source}, Stand ${fmtDate(e.sourceDate)}`).join('; ')}. {law.cite}.</>}
                />
              ))
            })()}
            {/* #143: Die Zuführung zur Erhaltungsrücklage steht neben den Werbungskosten. Auch im
                Druck, damit der Betrag beim Steuerberater nicht als vergessen gilt. */}
            {hints.includes('reserveContribution') && (
              <NoticeBox
                level="hint"
                title={<>{data.reserveContributionCents < 0
                  // Saldiert negativ, etwa durch eine Rückzahlung oder Korrektur: dann ist es keine Zuführung.
                  ? 'Erhaltungsrücklage, saldiert (Rückzahlung oder Korrektur)'
                  : 'Zuführung zur Erhaltungsrücklage'}: {fmtEuro(data.reserveContributionCents)}</>}
                action="Nicht in den Werbungskosten enthalten: Sie ist erst abziehbar, wenn und soweit die Gemeinschaft das Geld für Erhaltungsmaßnahmen ausgibt."
                more={<>
                  Erst dann steht fest, ob es Erhaltungsaufwand oder Herstellungskosten sind
                  (BFH, Urteil vom 14.01.2025, IX R 19/24). Die Ausgaben aus der Rücklage nennt die Hausgeldabrechnung des
                  Jahres, in dem die Gemeinschaft sie bezahlt; Ihren Anteil daran erfassen Sie dann als „Entnahme
                  Erhaltungsrücklage“.
                </>}
              />
            )}
            {hints.includes('reserveSuspected') && (
              <NoticeBox
                level="warning"
                title="Vielleicht eine Zuführung zur Erhaltungsrücklage"
                context={data.reserveSuspects.map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`).join(', ')}
                action={<>Ist es die Zuführung, stellen Sie unter <em>Kosten</em> die Kostenart „Zuführung Erhaltungsrücklage“ ein.</>}
                more={<>
                  {data.reserveSuspects.length === 1 ? 'Sie steht' : 'Sie stehen'} oben in den Werbungskosten. Abziehbar ist eine
                  Zuführung erst, wenn die Gemeinschaft das Geld ausgibt (BFH, Urteil vom 14.01.2025, IX R 19/24).
                </>}
              />
            )}
            {hints.includes('repaymentSuspected') && (
              <NoticeBox
                level="warning"
                title="Vielleicht Tilgung in den Werbungskosten"
                context={(data.repaymentSuspects ?? []).map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`).join(', ')}
                action={<>Nur die Zinsen sind Werbungskosten, die Tilgung nicht. Ändern Sie unter <em>Kosten</em> den Betrag auf den Zinsanteil laut Bank und nennen Sie die Position „Zinsanteil“.</>}
                more="Mietfuchs rechnet mit dem erfassten Betrag und ändert nichts von selbst (§ 9 Abs. 1 Satz 3 Nr. 1 EStG)."
              />
            )}
            {/* #96 PR 1 (A4.2): umgekehrt eine Entnahme unter „Nicht umlagefähig“. Die Zahl bleibt, nur die Zeile hängt daran. */}
            {hints.includes('reserveWithdrawalSuspected') && (
              <NoticeBox
                level="hint"
                title="Vielleicht eine Entnahme aus der Erhaltungsrücklage"
                context={(data.reserveWithdrawalSuspects ?? []).map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`).join(', ')}
                action={<>Stellen Sie unter <em>Kosten</em> die Kostenart „Entnahme Erhaltungsrücklage“ ein; an den Beträgen ändert sich nichts, nur die Zeile der Anlage V.</>}
                more={<>
                  {withdrawalLinesText(year)}
                  {withdrawalSuspectDated(data) && <> Für das Jahr zählt, wann die Gemeinschaft das Geld ausgibt, laut ihrer Hausgeldabrechnung,
                  nicht das Ihrer eigenen Hausgeldzahlung; beim Umstellen entfällt das Zahlungsdatum, und sein Jahr bleibt als Jahr der Zahlung stehen.</>}
                </>}
              />
            )}
            {/* #96 PR 1 (A4.3, R5): Sonderumlage. Auslegung nach derselben Begründung wie bei der Rücklage; nichts wird umgestellt. */}
            {hints.includes('specialLevy') && (
              <NoticeBox
                level="hint"
                title="Sonderumlage: Ihre eigene Zahlung an die Gemeinschaft zählt nicht"
                context={(data.specialLevySuspects ?? []).map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`).join(', ')}
                action={<>
                  Fließt die Sonderumlage in die Rücklage, ist sie eine Zuführung („Zuführung Erhaltungsrücklage“). Hat die Gemeinschaft damit
                  eine Maßnahme bezahlt, gilt Ihr Anteil laut Jahresabrechnung im Jahr der Ausgabe; erfassen Sie ihn als „Entnahme
                  Erhaltungsrücklage“ ohne Datum. Mietfuchs stellt nichts um.
                </>}
                more="Mietfuchs wendet dieselbe Begründung an wie bei der Erhaltungsrücklage (BFH, Urteil vom 14.01.2025, IX R 19/24): Abziehbar ist, was die Gemeinschaft für die Maßnahme ausgibt, nicht die Zahlung an die Gemeinschaft."
              />
            )}
            {/* #268: Betriebsstrom der Heizung. Die Stromrechnung zählt genau einmal zu den Werbungskosten. */}
            {hints.includes('operatingPowerBalance') && (
              <TextNotice level="hint" title="Betriebsstrom der Heizung" text={operatingPowerBalanceText(data) ?? ''} />
            )}
            {hints.includes('operatingPowerAmbiguous') && (
              <NoticeBox
                level="warning"
                title="Betriebsstrom: dem Messdienst gemeldet?"
                context={andList((data.operatingPowerAmbiguous ?? []).map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`))}
                action={<>
                  Geben Sie es unter <em>Kosten</em> am Abzug an. Ist der Betrag dem Messdienst nicht gemeldet, wählen Sie
                  „{OPERATING_POWER_KEPT}“: Dann tragen Sie diesen Betriebsstrom selbst, und die Übersicht zählt ihn zu Ihren
                  Werbungskosten (§ 9 Abs. 1 Satz 1 EStG). Ist er gemeldet, wählen Sie „{OPERATING_POWER_REPORTED}“; dann entfällt
                  dieser Hinweis.
                </>}
                more={<>
                  {(data.operatingPowerAmbiguous ?? []).length === 1 ? 'Er zählt' : 'Sie zählen'} als dem Messdienst gemeldet, denn im
                  Zeitraum heizt eine Anlage mit Messdienst. Zugleich heizt dort eine Anlage ohne Messdienst, etwa nach einem
                  Kesseltausch. Ob der Betrag dem Messdienst gemeldet ist, kann Mietfuchs ohne Ihre Angabe nicht erkennen.
                </>}
              />
            )}
            {hints.includes('unmarkedPowerCredits') && (
              <NoticeBox
                level="warning"
                title="Negativer Betrag beim Allgemeinstrom ohne Kennzeichnung"
                context={andList((data.unmarkedPowerCredits ?? []).map((r) => `„${r.description}“ (${fmtEuro(r.amountCents)})`))}
                action={<>
                  Ist es ein Abzug für den Betriebsstrom der Heizung, kennzeichnen Sie ihn unter <em>Kosten</em> bei der Frage
                  nach dem Abzug des Betriebsstroms; sonst fehlt er in Ihren Werbungskosten.
                </>}
                more="Die Übersicht zählt ihn wie erfasst."
              />
            )}

            {/* #255, PR 4: was zwischen den Jahren verschoben ist. Nur Auskunft, die Summe oben ist die der Positionen,
                die in diesem Jahr bezahlt sind. Auch im Druck, denn genau diese Positionen fragt der Steuerberater nach. */}
            {hints.includes('movedIn') && (
              <NoticeBox
                level="hint"
                title={`In ${year} bezahlt, aus einer anderen Abrechnung.`}
                action={<>
                  Diese Positionen stehen in den Werbungskosten {year}, denn Ausgaben sind für das Kalenderjahr abzusetzen, in
                  dem sie geleistet worden sind (§ 11 Abs. 2 Satz 1 EStG).{' '}
                  {/* Der Begriff ist ein Knopf am Bildschirm, im Druck fehlte ihm die Erklärung (N5). */}
                  <span className="no-print"><Term id="paymentDate">Was heißt das?</Term></span>
                </>}
                more={data.selfOccupiedExists
                  // Durchsicht von PR 4, K2: „Nicht umlagefähig“ wird nach Zuordnung oder Fläche geteilt, nicht nach der Abrechnung.
                  ? 'Den privaten Teil rechnet Mietfuchs wie im Zeitraum, zu dem sie gehören: umlagefähige Kosten nach dessen Abrechnung, die übrigen nach Zuordnung oder Fläche.'
                  : null}
              >
                <ShiftList lines={movedInLines(data)} />
              </NoticeBox>
            )}
            {hints.includes('movedOut') && (
              <NoticeBox
                level="hint"
                title={`In der Abrechnung ${andList(movedOutLabels(data))}, aber in einem anderen Jahr bezahlt.`}
                action={`Diese Positionen zählen nicht zu den Werbungskosten ${year}, sondern zu denen des Jahres, in dem sie bezahlt sind.`}
                more="Die Abrechnung an die Mieter enthält sie unverändert."
              >
                <ShiftList lines={movedOutLines(data)} />
              </NoticeBox>
            )}
            {hints.includes('unstated') && <p className="muted fine">{unstatedText(data)}</p>}

            <h3>Ergebnis</h3>
            <Table>
              <tbody>
                <tr>
                  <td>Einnahmen ({basis === 'soll' ? 'Soll' : 'Ist'})</td>
                  <td className="num">{fmtEuro(incomeCents)}</td>
                </tr>
                <tr>
                  <td>{split ? 'abzüglich abziehbarer Werbungskosten' : 'abzüglich Werbungskosten'}</td>
                  <td className="num">− {fmtEuro(data.expenses.deductibleCents)}</td>
                </tr>
                <tr className="subtotal">
                  <td><strong>{surplusCents >= 0 ? 'Überschuss (Einkünfte)' : 'Verlust (negative Einkünfte)'}</strong></td>
                  <td className="num">
                    <strong style={{ color: surplusCents >= 0 ? 'var(--green)' : 'var(--red)' }}>{fmtEuro(surplusCents)}</strong>
                  </td>
                </tr>
              </tbody>
            </Table>

            {data.expenses.labor35aCents > 0 && (
              <p className="muted">
                In den Werbungskosten enthaltene Arbeitskosten (§ 35a EStG, haushaltsnahe
                Dienstleistungen/Handwerker): <strong>{fmtEuro(data.expenses.labor35aCents)}</strong>.
                Diese werden den Mietern in der Betriebskostenabrechnung bescheinigt.
              </p>
            )}
            {/* Heizung PR 8 (N8): Brennstoff aus dem Vorrat; Abrechnung nach Verbrauch, Steuer nach Bezahltem. */}
            {stockCarryNote(data) && <p className="muted">{stockCarryNote(data)}</p>}

            {/* #96: Kopfzeilen der Anlage V, die am Mietmodell hängen; die Nummern nur aus `anlageVLines` (K4, taxView.ts).
                Die Pauschale nennt die Anleitung nicht ausdrücklich. */}
            {hints.includes('inclusiveLine24') && (
              <NoticeBox
                level="hint"
                title={costModelLineTexts(year).inclusiveTitle}
                action={costModelLineTexts(year).inclusiveAction}
                more="Bei einer Inklusivmiete sind die Nebenkosten nicht gesondert vereinbart."
              />
            )}
            {hints.includes('inclusiveLine24Mixed') && (
              <NoticeBox
                level="hint"
                title={costModelLineTexts(year).inclusiveTitle}
                action="Bei gemischten Verträgen klären Sie den Eintrag am besten mit Ihrem Steuerberater."
                more="Eine Inklusivmiete gilt hier nur für einen Teil der Mietverhältnisse oder nur für einen Teil der Nebenkosten (nur kalt oder nur die Heizung). Die Zeile fragt für das ganze Objekt, ob Nebenkosten gesondert vereinbart sind."
              />
            )}
            {hints.includes('flatRateLine20') && (
              <NoticeBox
                level="hint"
                title={costModelLineTexts(year).flatRateTitle}
                action="Eine Betriebskostenpauschale ist eine Einnahme wie die Miete."
                more={costModelLineTexts(year).flatRateMore}
              />
            )}
            {hints.includes('etwHousingMoney') && (
              <NoticeBox
                level="hint"
                title="Eigentumswohnung: abgeflossen ist das gezahlte Hausgeld."
                action="Gleichen Sie die Zahlen mit Ihren Kontoauszügen ab: Mietfuchs setzt die Kosten mit dem Jahr der Kostenposition an."
                more={<>
                  Werbungskosten sind im Jahr der Zahlung anzusetzen (§ 11 Abs. 2 EStG). Das sind die Hausgeld-Vorschüsse dieses
                  Jahres und eine Nachzahlung aus der Abrechnung des Vorjahres, nicht die Beträge der Hausgeldabrechnung dieses Jahres.
                  {' '}{ETW_WITHDRAWAL_TEXT}
                </>}
              />
            )}
            {/* **Zwei verschiedene Lagen, zwei verschiedene Sätze** (#68). Vorher gab es nur
                einen, und er fragte das zweiwertige „nicht vermietet“ ab; damit schlug eine
                ausdrücklich ausgenommene Wohnung als Eigennutzung durch, und der Vermieter sollte
                einen privaten Anteil herausrechnen, den es nicht gibt.
                **Genannt werden Quadratmeter und nicht nur ein Prozentsatz.** Genau diese beiden
                Zahlen fragt die Anlage V im Kopf ab, und ein bloßer Prozentsatz lädt dazu ein, den
                Rest für den abziehbaren Anteil zu halten. Das stimmt nur, solange es keine
                Wohnungen außerhalb der Abrechnungseinheit gibt; deshalb steht der Vorbehalt
                daneben, sobald es sie gibt. */}
            {/* #1434: Der Jahresbetrag enthält im Kauf- oder Verkaufsjahr auch den Teil der anderen Seite. */}
            {ownedHint && data.expenses.items.length > 0 && <NoticeBox level="hint" title={ownedHint.title} action={ownedHint.action} />}
            {data.selfOccupiedExists && (
              <NoticeBox
                level="hint"
                title="Gemischt genutztes Gebäude."
                action={<>
                  Von {fmtArea(data.totalAreaM2)} Gesamtfläche
                  sind <strong>{fmtArea(data.selfUsedAreaM2)}</strong> selbstgenutzt und damit privat
                  {sharePct !== null && <> ({sharePct.toLocaleString('de-DE')} %)</>}. Zusammen
                  sind <strong>{fmtEuro(data.expenses.privateCents)}</strong> privat
                  und <strong>{fmtEuro(data.expenses.deductibleCents)}</strong> abziehbar.{' '}
                  <span className="no-print"><Term id="mixedUse">Was heißt das?</Term></span>
                </>}
                more={<>
                  Werbungskosten sind nur abziehbar, soweit sie auf den vermieteten Teil entfallen
                  (§ 9 Abs. 1, § 12 Nr. 1 EStG). Diese Übersicht teilt deshalb jede Position auf: Was einer
                  Einheit direkt zugeordnet ist, gehört ganz zu ihr; Kosten des ganzen Gebäudes werden nach dem
                  Verhältnis der Wohn- und Nutzflächen aufgeteilt (BFH, Urteil vom 24.06.2008, IX R 26/06); bei
                  umlagefähigen Kosten gilt der Eigenanteil aus der Betriebskostenabrechnung, damit beide dasselbe
                  sagen{ownedHint ? ', hier nur für die Zeit, in der Ihnen das Objekt gehört' : ''}.
                </>}
              />
            )}
            {hints.includes('mixedUseSplit') && (
              <NoticeBox
                level="hint"
                title="In der Anlage V."
                action="Zeile 11 fragt die Gesamtwohnfläche, Zeile 12 den eigengenutzten oder unentgeltlich überlassenen Wohnraum darin; bitte stimmen Sie die Aufteilung mit Ihrem Steuerberater ab."
                more={<>
                  Dorthin gehört nur Wohnfläche:
                  Garagen, Keller und andere Zubehörräume zählen nicht mit; für die Aufteilung der Gebäudekosten zählt
                  eine eingetragene Fläche dagegen, denn maßgeblich sind Wohn- und Nutzflächen. Die Werbungskosten
                  gehören in die Zeilen „durch direkte Zuordnung ermittelt“ und „durch verhältnismäßige Zuordnung
                  ermittelt“, dort mit Gesamtbetrag und abzugsfähigem Anteil; beides steht oben je Position. Teilen
                  Sie zum ersten Mal verhältnismäßig auf, erläutern Sie Maßstab und Zuordnung in einer gesonderten
                  Aufstellung; dafür taugt der Ausdruck dieser Übersicht samt Rechenweg.
                </>}
              />
            )}
            {hints.includes('mixedUseKeyNotArea') && keyDiff && (
              <NoticeBox
                level="hint"
                title={keyNotAreaTitle(keyDiff.differenceCents)}
                action="Bitte klären Sie den Maßstab mit Ihrem Steuerberater."
                more={<div>
                  Bei {keyDiff.count === 1 ? 'einer Position' : `${keyDiff.count} Positionen`} verteilt die
                  Betriebskostenabrechnung nach Personen, Wohneinheiten oder vereinbarten Anteilen, und der private Teil
                  folgt diesem Schlüssel. Nach der Fläche gerechnet weicht er zusammen um <strong>{fmtEuro(keyDiff.differenceCents)}</strong> ab,
                  je Position nach oben oder nach unten.
                  Eine leerstehende Wohnung zählt beim Personenschlüssel mit einer Person je Tag; ihr Anteil bleibt als
                  Leerstand bei Ihnen und ist nicht privat. Kosten einer leerstehenden Wohnung bleiben abziehbar, solange
                  Sie sie vermieten wollen (Vermietungsabsicht).
                  Für Kosten, die sich nicht direkt zuordnen lassen, nennt der Bundesfinanzhof das Verhältnis der Wohn-
                  und Nutzflächen als Regelmaßstab; ob ein Umlageschlüssel als Maßstab anerkannt wird, ist nicht
                  entschieden. Mietfuchs übernimmt den Eigenanteil der Abrechnung{ownedHint ? ' für Ihre Besitzzeit' : ''}, damit Abrechnung und Steuer dasselbe
                  sagen; den Vergleich nach Fläche zeigt der Rechenweg der Position.
                </div>}
              />
            )}
            {hints.includes('mixedUseExcludedArea') && excludedDiff && (
              <NoticeBox
                level="hint"
                title="Einheiten außerhalb der Abrechnungseinheit: Aufteilung im ganzen Gebäude"
                action={<>
                  Für die Steuer teilt diese Übersicht {excludedDiff.count === 1 ? 'eine Position' : `${excludedDiff.count} Positionen`}{' '}
                  über das ganze Gebäude auf; gegenüber der Abrechnung sind das zusammen{' '}
                  {excludedDiff.lessPrivateCents > 0 && <><strong>{fmtEuro(excludedDiff.lessPrivateCents)}</strong> weniger</>}
                  {excludedDiff.lessPrivateCents > 0 && excludedDiff.morePrivateCents > 0 && ' und '}
                  {excludedDiff.morePrivateCents > 0 && <><strong>{fmtEuro(excludedDiff.morePrivateCents)}</strong> mehr</>}
                  {' '}privat.
                </>}
                more={<>
                  Zum Gebäude gehören Einheiten außerhalb der Abrechnungseinheit. Die Betriebskostenabrechnung verteilt
                  nur über die Abrechnungseinheit; ihr Eigenanteil lässt diese Einheiten außen vor und ist deshalb kein
                  Anteil am ganzen Gebäude. Hier geht zuerst der Teil dieser Einheiten nach Fläche ab, den Rest teilen die
                  übrigen im Verhältnis der Abrechnung. Den Eigenanteil laut Abrechnung zeigt der Rechenweg der Position.
                </>}
              />
            )}
            {hints.includes('mixedUseClosedItemsChanged') && (
              <p className="muted fine">
                {data.closedItemsChanged === 1 ? 'Eine Position wurde' : `${data.closedItemsChanged} Positionen wurden`} nach dem Abschluss der Abrechnung {year} erfasst
                oder geändert. Sie {data.closedItemsChanged === 1 ? 'steht' : 'stehen'} nicht so auf dem Papier beim Mieter; ihren privaten Teil rechnet die
                Übersicht deshalb mit den heutigen Daten.
              </p>
            )}
            {hints.includes('mixedUseAreaMissing') && (
              <NoticeBox
                level="warning"
                title="Fläche fehlt für die Aufteilung"
                action="Bitte tragen Sie die Fläche in den Stammdaten ein."
                more={<>
                  Mindestens eine Position ließ sich nicht aufteilen, weil für eine betroffene Einheit keine Fläche
                  hinterlegt ist. Sie steht ungekürzt bei den abziehbaren Werbungskosten.
                </>}
              />
            )}
            {hints.includes('mixedUseDirectOutside') && (
              <NoticeBox
                level="warning"
                title="Position einer Einheit außerhalb der Abrechnungseinheit"
                action="Nutzen Sie diese Einheit selbst, stellen Sie sie in den Stammdaten auf Eigennutzung; sonst sind die abziehbaren Werbungskosten zu hoch."
                more="Mindestens eine Position ist einer Einheit außerhalb der Abrechnungseinheit zugeordnet. Mietfuchs zählt sie als abziehbar."
              />
            )}
            {hints.includes('mixedUseAssignedUnits') && (
              <NoticeBox
                level="warning"
                title="„Nicht umlagefähig“ für die Steuer zugeordnet"
                action={<>
                  Betrifft eine Position das ganze Gebäude, wählen Sie unter <em>Kosten</em> bei
                  „Betrifft (für die Steuer)“ „das ganze Gebäude (nach Fläche)“; dann wird sie nach dem Verhältnis der
                  Flächen aufgeteilt.
                </>}
                more="Positionen aus Mietfuchs 0.8.0 oder älter können eine solche Zuordnung noch aus dem damaligen Umlageschlüssel tragen."
              >
                <div>
                  {assigned.length === 1 ? 'Eine Position' : `${assigned.length} Positionen`} „Nicht umlagefähig“{' '}
                  {assigned.length === 1 ? 'ist' : 'sind'} für die Steuer bestimmten Einheiten zugeordnet:{' '}
                  {assigned.map((x, k) => (
                    <Fragment key={x.costItemId}>
                      {k > 0 && '; '}
                      „{x.description || 'ohne Beschreibung'}“ ({fmtEuro(x.amountCents)}): {andList(x.units)},{' '}
                      {x.effect === 'private' ? 'ganz privat'
                        : x.effect === 'deductible' ? 'ganz abziehbar'
                          : x.effect === 'unsplittable' ? 'nicht aufteilbar (Fläche fehlt), ungekürzt abziehbar'
                            : 'nach der Fläche dieser Einheiten'}
                    </Fragment>
                  ))}.
                </div>
              </NoticeBox>
            )}
            {hints.includes('usageChangedInYear') && (
              <NoticeBox
                level="warning"
                title={`Die Nutzung wechselt in diesem Jahr: ${(data.usageChangedUnits ?? []).join(', ')}.`}
                action={<>
                  Die Übersicht teilt nach den Tagen der Eigennutzung: umlagefähige Kosten nach dem Eigenanteil der Abrechnung, die
                  übrigen nach Fläche und Tagen; auch die selbstgenutzte Fläche oben ist nach Tagen gerechnet. Steht die Wohnung nach
                  Ihrer Eigennutzung leer, bevor Sie sie vermieten, zählt Mietfuchs den Leerstand als abziehbar; das gilt nur, wenn Sie
                  ernsthafte und nachhaltige Vermietungsbemühungen belegen können.
                  {/* #96 (A4.5), Auslegung: ohne Datum der Gemeinschaft die bestmögliche Aufteilung. */}
                  {usageChangeTouchesWithdrawal(data) && <> Bei einer Entnahme aus der Erhaltungsrücklage zählt streng genommen die Nutzung am Tag,
                  an dem die Gemeinschaft bezahlt; ohne dieses Datum teilt Mietfuchs auch sie nach Tagen.</>}
                  {/* #262 (Durchsicht K2): Vermietung endet bei laufender Verteilung, § 82b Abs. 2. */}
                  {spreadUsageChangedText(data) !== null && <> {spreadUsageChangedText(data)}</>}
                </>}
                more={<>
                  Aufwendungen für eine zunächst selbst bewohnte, danach leer stehende und noch nicht vermietete Wohnung sind nur
                  abziehbar, wenn der endgültige Entschluss zu vermieten belegt ist (BFH, Urteil vom 28.10.2008, IX R 1/07).
                </>}
              />
            )}
            {hints.includes('mixedUseChangedInYear') && (
              <NoticeBox
                level="warning"
                title="Eine selbstgenutzte Einheit war in diesem Jahr auch vermietet."
                action="Für die Zeit der Vermietung sind ihre Kosten abziehbar; bitte rechnen Sie diesen Teil anteilig nach."
                more={<>
                  Ohne eingetragenen Nutzungswechsel zählt die Aufteilung nach Fläche die Einheit das ganze Jahr als privat.
                  Wohnen Sie dort nur einen Teil des Jahres, tragen Sie den Wechsel in den Stammdaten der Einheit unter
                  „Nutzungswechsel“ ein.
                </>}
              />
            )}
            {hints.includes('mixedUseClosedChanged') && (
              <p className="muted fine">
                Die Abrechnung {year} ist abgeschlossen. Für den privaten Teil der umlagefähigen Kosten gilt der eingefrorene Stand,
                auch wenn die heutige Rechnung etwas anderes ergäbe oder die Abrechnung den Eigenanteil je Position
                noch nicht festhielt; so nennt die Übersicht dieselbe Zahl wie das Papier beim Mieter.
              </p>
            )}
            {hints.includes('mixedUseLabor35a') && (
              <p className="muted fine">
                Bei Positionen mit Lohnanteil (§ 35a EStG) gehört der private Teil nicht zu den Werbungskosten. Ob
                Sie für den Lohnanteil, der auf Ihre eigene Wohnung entfällt, die Steuerermäßigung in Ihrer eigenen Steuererklärung
                nutzen können, klären Sie bitte mit Ihrem Steuerberater; Mietfuchs rechnet sie nicht aus.
              </p>
            )}
            {hints.includes('mixedUseNotCalculated') && (
              <NoticeBox
                level="hint"
                title="Was diese Übersicht nicht rechnet"
                action={`Die Abschreibung tragen Sie selbst ein; Mietfuchs kennt sie nicht. ${LOAN_INTEREST_NOTE} Größeren Erhaltungsaufwand verteilt Mietfuchs, wenn Sie es an der Position wählen (§ 82b EStDV). Die Kürzung bei verbilligter Vermietung rechnet Mietfuchs für die erfassten Kosten, wenn Sie unten die ortsübliche Miete eintragen.`}
                more={<>
                  Nicht gerechnet werden: die Abschreibung (AfA) des Gebäudes, die ebenfalls nur anteilig abziehbar
                  ist (Zeilen 33 und 34), und bei verbilligter Vermietung die Kürzung der Abschreibung und der Schuldzinsen, die nicht unter
                  den Kosten stehen. Wo der Vordruck die Kürzung bei verbilligter
                  Vermietung abfragt (bisher in den Zeilen 87 und 88 genannt, am Vordruck noch nicht geprüft), sehen Sie bitte im
                  Vordruck des Jahres nach; die Spalte „abziehbar“ dieser Übersicht ist schon gekürzt und darf nicht ein zweites
                  Mal gekürzt werden.{' '}
                  {LOAN_INTEREST_SPLIT_NOTE}
                </>}
              />
            )}

            {/* Der dritte Zustand, den es vorher nicht gab. Hier fallen zwei verschiedene Bestände
                zusammen, und Mietfuchs unterscheidet sie bewusst nicht (die Begründung steht in
                calc.ts): die getrennt abgerechnete Gewerbeeinheit und die eigene Wohnung aus einem
                alten Bestand. Der Satz fragt deshalb, statt zu behaupten. */}
            {data.excludedExists && (
              <NoticeBox
                level="warning"
                title="Wohnungen außerhalb der Abrechnungseinheit."
                action={<>
                  Nutzen Sie eine davon selbst, stellen Sie sie in den <em>Stammdaten</em> auf
                  <em> Eigennutzung</em>; dann teilt diese Übersicht die Werbungskosten auf.
                </>}
                more={<>
                  Diese Wohnungen sind weder
                  als vermietet noch als selbstgenutzt gekennzeichnet, und deshalb weiß Mietfuchs nicht, wie
                  sie steuerlich zu behandeln sind. Sind sie getrennt
                  vermietet, etwa eine Gewerbeeinheit mit eigener Abrechnung, dann stehen ihre Einnahmen hier
                  nur, wenn Sie das Mietverhältnis in Mietfuchs erfasst haben.
                  {data.selfOccupiedExists && (
                    <>
                      {' '}Bei der Aufteilung der Werbungskosten zählen sie mit ihrer Fläche zum vermieteten
                      Teil: Kosten des ganzen Gebäudes teilt diese Übersicht nach dem Verhältnis der Flächen auf. Bei den
                      umlagefähigen, die die Abrechnung nur über die Abrechnungseinheit verteilt, geht zuerst der Teil
                      dieser Wohnungen nach Fläche ab. Ist eine
                      dieser Wohnungen in Wahrheit privat, sind die abziehbaren Werbungskosten zu hoch.
                    </>
                  )}
                </>}
              />
            )}

            {/* Der Unterschied, den das Issue in die Oberfläche verlangt hat, und er hängt allein
                an den ausgenommenen Wohnungen. Ohne sie ist die Verteilbasis der Abrechnung
                (vermietet oder selbstgenutzt) genau das ganze Gebäude, die beiden Anteile können
                dann gar nicht auseinandergehen. Das ist der Regelfall des Zielbilds, und ein
                Absatz, der dort einen Unterschied erklärt, den es nicht gibt, ist schlechter als
                keiner. Damit bleibt die Bedingung eine reine Durchreichung vom Server und trägt
                keine eigene Aussage; sie gehört deshalb nicht nach taxView.ts.
                **Und sie verlangt zusätzlich den Kasten darüber.** Der Absatz verweist auf „den
                Flächenanteil hier", und den zeigt nur jener Kasten. Ohne ihn zeigte er ins Leere
                und behauptete von zwei nirgends angezeigten Zahlen, dass sie auseinandergehen -
                ausgerechnet auf der Seite des Vermieters mit altem Bestand, den diese Behebung
                schützen soll. „Können“ statt „gehen“, weil eine ausgenommene Wohnung ohne
                erfasste Fläche beide Grundmengen gleich lässt. */}
            {data.selfOccupiedExists && data.excludedExists && (
              <p className="muted fine">
                Der Flächenanteil hier rechnet über das <strong>ganze Gebäude</strong>. Die Abrechnung
                desselben Jahres verteilt dagegen nur über die Wohnungen, die zur Abrechnungseinheit
                gehören. Die beiden Anteile können deshalb auseinandergehen, und beide sind richtig: Die
                Abrechnung beantwortet, wer sich eine Rechnung teilt, diese Übersicht, wie viel Ihres
                Gebäudes privat genutzt wird.
              </p>
            )}

            <p className="muted fine">
              Diese Übersicht ist eine Aufbereitung der erfassten Daten und <strong>keine Steuerberatung</strong>.
              Maßgeblich sind die amtlichen Formulare und Hinweise der Anlage V des jeweiligen Jahres.
            </p>
          </div>
        </>
      )}
      {/* #257: die ortsübliche Warmmiete je Wohnung und die Quote; gekürzt wird in der Übersicht oben. */}
      <CheapRentCard propertyId={propertyId} year={year} report={data?.cheapRent} onSaved={() => void load()} />
      {/* #96 PR 3: die Gesamtsicht zuletzt, erst ab zwei Objekten; neu geladen mit dem Bericht des Objekts. */}
      <OverviewCard year={year} basis={basis} refresh={data} jumpProps={jumpAt('taxOverview')} />
      </LoadGate>
    </>
  )
}

// Die Werbungskosten je Position mit ihrer Aufteilung (#163). Die Spalten folgen dem Vordruck:
// Gesamtbetrag, privater und abzugsfähiger Teil, und ob direkt oder verhältnismäßig zugeordnet.
// Die Zuordnung steht auch im Druck, damit das Blatt als gesonderte Aufstellung taugt; der
// aufklappbare Rechenweg nur am Bildschirm.
function SplitTable({ report }: { report: TaxReport }) {
  const order = report.expenses.groups.map((g) => g.group)
  const items = [...report.expenses.items].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  // #257: die Spalte nur, wenn es einen unentgeltlichen Teil gibt; #262 PR 3 ebenso „verteilt“ (§ 82b EStDV). Am Handy
  // je Position eine Karte statt seitlichem Wischen (`stacked`, S23); der Rechenweg bleibt aufklappbar.
  const gratuitous = !!report.expenses.gratuitousCents
  const deferred = showsDeferred(report)
  return (
    <>
      <Table className="stacked print-compact" aria-label="Werbungskosten je Position">
        <thead>
          <tr>
            <th>Position</th>
            <th className="num">Gesamt</th>
            <th className="num">privat</th>
            {gratuitous && <th className="num">unentgeltlich</th>}
            {deferred && <th className="num">verteilt</th>}
            <th className="num">abziehbar</th>
            <th>Zuordnung</th>
            <th className="no-print" />
          </tr>
        </thead>
        <tbody>
          {items.map((x) => <SplitRow key={x.costItemId} item={x} gratuitous={gratuitous} deferred={deferred} />)}
        </tbody>
        <tfoot>
          <tr className="subtotal">
            <td data-label="Position">Summe Werbungskosten</td>
            <td data-label="Gesamt" className="num">{fmtEuro(report.expenses.totalCents)}</td>
            <td data-label="privat" className="num">{fmtEuro(report.expenses.privateCents)}</td>
            {gratuitous && <td data-label="unentgeltlich" className="num">{fmtEuro(report.expenses.gratuitousCents ?? 0)}</td>}
            {deferred && <td data-label="verteilt" className="num wraps">{deferredSumText(report)}</td>}
            <td data-label="abziehbar" className="num">{fmtEuro(report.expenses.deductibleCents)}</td>
            <td data-label="Zuordnung" />
            <td className="actions no-print" />
          </tr>
        </tfoot>
      </Table>
      {deferred && <p className="muted fine">{DEFERRED_COLUMN_NOTE}</p>}
    </>
  )
}

function SplitRow({ item, gratuitous, deferred }: { item: TaxExpenseItem; gratuitous: boolean; deferred: boolean }) {
  const [open, setOpen] = useState(false)
  const stepsId = useId()
  return (
    <>
      <tr>
        <td data-label="Position">
          {/* M8: die Beschreibung vorn, Gruppe und Kostenart darunter statt einer Brotkrumenzeile davor */}
          <span>{softBreak(item.description)}</span>
          <div className="muted cell-sub">{item.group} · {softBreak(item.category)}</div>
          {movedInText(item) && <div className="muted fine">{movedInText(item)}</div>}
          {spreadItemText(item) && <div className="muted fine">{spreadItemText(item)}</div>}
        </td>
        <td data-label="Gesamt" className="num">{fmtEuro(item.amountCents)}</td>
        <td data-label="privat" className="num">{fmtEuro(item.privateCents)}</td>
        {gratuitous && <td data-label="unentgeltlich" className="num">{fmtEuro(item.gratuitousCents ?? 0)}</td>}
        {deferred && <td data-label="verteilt" className="num wraps">{deferredCellText(item)}</td>}
        <td data-label="abziehbar" className="num">{fmtEuro(item.deductibleCents)}</td>
        <td data-label="Zuordnung">{allocationLabel(item)}</td>
        <td className="actions no-print">
          <DisclosureButton open={open} onToggle={() => setOpen((o) => !o)} closedLabel="Rechenweg" openLabel="Rechenweg schließen" controls={stepsId} className="btn small secondary calc-toggle" />
        </td>
      </tr>
      {open && (
        <tr id={stepsId} className="calc-steps no-print">
          <td colSpan={6 + (gratuitous ? 1 : 0) + (deferred ? 1 : 0)}><StepList steps={item.steps} /></td>
        </tr>
      )}
    </>
  )
}

// Der Block „Auf bis zu 5 Jahre zu verteilende Erhaltungsaufwendungen“ (#262 PR 3, E-5), gegliedert wie die Zeilen 57 bis
// 72 der Anlage V; Zeilen, Beträge und Beschriftungen aus taxSpread.ts. Die Spalte „Zeile“ nur, wo der Vordruck des Jahres
// eine Nummer kennt. Am Handy `stacked`.
function SpreadBlockView({ report }: { report: TaxReport }) {
  const b = spreadBlock(report)
  if (b === null) return null
  const thisYear = `in ${report.year} abzuziehen`
  // Durchsicht K3: je Abschnitt eine eigene Tabelle mit Überschrift, damit am Handy keine leere Karte für den Titel
  // entsteht; die Beschriftung jeder Zelle folgt dem Vordruck (Zeile 57: Gesamtaufwand und davon abzuziehen).
  return (
    <>
      <h4><Term id="spread82b">Zu verteilender Erhaltungsaufwand</Term></h4>
      {b.sections.map((sec) => (
        <Fragment key={sec.key}>
          <p className="font-strong keep-with-next">{sec.title}</p>
          <Table className="stacked" aria-label={`Zu verteilender Erhaltungsaufwand: ${sec.title}`}>
            <thead>
              <tr>
                {b.showsLines && <th>Zeile</th>}
                <th>Angabe</th>
                <th className="num">Gesamtbetrag</th>
                <th className="num">abzugsfähiger Anteil</th>
                <th className="num">{thisYear}</th>
              </tr>
            </thead>
            <tbody>
              {sec.rows.map((r) => {
                const total = r.kind === 'total'
                return (
                  <tr key={r.key} data-row={r.key} className={r.kind === 'sum' ? 'subtotal' : undefined}>
                    {b.showsLines && <td data-label="Zeile">{r.line ?? ''}{r.code !== undefined && <div className="muted cell-sub">Kennzahl {r.code}</div>}</td>}
                    <td data-label="Angabe">{softBreak(r.label)}</td>
                    <td data-label={total ? 'Gesamtaufwand' : 'Gesamtbetrag'} className="num">{r.grossCents === null ? '' : fmtEuro(r.grossCents)}</td>
                    <td data-label="abzugsfähiger Anteil" className="num">{r.percent === null ? '' : `${r.percent.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`}</td>
                    <td data-label={total ? `davon ${thisYear}` : thisYear} className="num">{fmtEuro(r.cents)}</td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </Fragment>
      ))}
      <p data-row="this-year" className="flex justify-between gap-x-4 font-strong">
        <span>In {report.year} abzuziehen, vor der Kürzung bei verbilligter Vermietung</span>
        <span>{fmtEuro(b.thisYearCents)}</span>
      </p>
      <p className="muted fine">
        Verteilte Positionen tragen Sie nur in diese Zeilen ein, nicht zusätzlich beim sofort abziehbaren Aufwand. Gekürzt bei
        verbilligter Vermietung wird nicht hier, sondern wie jede andere Ausgabe des Jahres bei der Kürzung der Werbungskosten.
        {' '}{SPREAD_BLOCK_READING}
      </p>
    </>
  )
}

// Die verschobenen Positionen (#255, PR 4). Ein Datum außerhalb der üblichen Spanne (R-4) fragt beim Eintragen nach,
// ein späterer Wechsel des Zeitraums aber nicht (Durchsicht von PR 3, K8); deshalb steht der Satz hier.
function ShiftList({ lines }: { lines: ShiftLine[] }) {
  return (
    <ul>
      {lines.map((l) => (
        <li key={l.costItemId}>
          {l.text}.
          {l.outsideSpan && ' Das Datum liegt außerhalb der üblichen Spanne (ein Jahr vor Beginn bis drei Jahre nach Ende des Abrechnungszeitraums); bitte prüfen Sie es.'}
        </li>
      ))}
    </ul>
  )
}

// Die Einnahmen nach Zeilen der Anlage V (#312 PR 3). Zwei Betragsspalten; die der gewählten Grundlage steht vorn und
// fett, die andere gedämpft „zum Abgleich“. Die Spalte „Zeile“ nur, wenn der Vordruck des Jahres eine Nummer kennt.
function IncomeTableView({ report, basis }: { report: TaxReport; basis: Basis }) {
  const t = incomeTable(report, basis)
  const cents = (c: number | null) => (c === null ? '–' : fmtEuro(c))
  const cols = basis === 'ist'
    ? [{ key: 'ist', head: 'eingegangen (Ist)', value: (r: { paidCents: number | null }) => r.paidCents, total: t.paidTotalCents, main: true },
       { key: 'soll', head: 'vereinbart (Soll), zum Abgleich', value: (r: { sollCents: number | null }) => r.sollCents, total: t.sollTotalCents, main: false }]
    : [{ key: 'soll', head: 'vereinbart (Soll)', value: (r: { sollCents: number | null }) => r.sollCents, total: t.sollTotalCents, main: true },
       { key: 'ist', head: 'eingegangen (Ist), zum Abgleich', value: (r: { paidCents: number | null }) => r.paidCents, total: t.paidTotalCents, main: false }]
  return (
    <Table className="stacked" aria-label="Einnahmen nach Zeilen der Anlage V">
      <thead>
        <tr>
          <th>Einnahme</th>
          {t.showsLines && <th>Zeile</th>}
          {cols.map((c) => <th key={c.key} className={`num${c.main ? '' : ' muted'}`}>{c.head}</th>)}
        </tr>
      </thead>
      <tbody>
        {t.rows.map((r) => {
          return (
            <tr key={r.key} data-row={r.key}>
              <td data-label="Einnahme" className={r.sub ? 'muted' : undefined}>{r.label}</td>
              {t.showsLines && <td data-label="Zeile">{r.line ?? ''}{r.line !== null && r.code !== null && <div className="muted cell-sub">Kennzahl {r.code}</div>}</td>}
              {cols.map((c) => (
                <td key={c.key} data-label={c.head} className={`num${c.main && !r.sub ? ' font-strong' : ''}${c.main && !r.sub ? '' : ' muted'}`}>
                  {cents(c.value(r))}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr data-row="total">
          <td data-label="Einnahme">Summe der Einnahmen</td>
          {t.showsLines && <td data-label="Zeile">{t.totalLine ?? ''}</td>}
          {cols.map((c) => <td key={c.key} data-label={c.head} className={`num${c.main ? '' : ' muted'}`}>{fmtEuro(c.total)}</td>)}
        </tr>
      </tfoot>
    </Table>
  )
}

// „Mehr dazu“ unter der Tabelle: nur Begründungen mit Fundstelle, eingeklappt, im Druck offen (wie im Hinweis).
function IncomeMore({ year }: { year: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      <div className="print:block" id={id} hidden={!open}>
        {incomeMore(year).map((m) => <p key={m} className="muted fine">{m}</p>)}
      </div>
      <div className="print:hidden">
        <DisclosureButton open={open} onToggle={() => setOpen((o) => !o)} closedLabel="Mehr dazu" openLabel="Weniger" controls={id} className="btn ghost small" />
      </div>
    </>
  )
}

// Je Wohnung für die Zeilen 13 und 14 (Wohnfläche und Miete ohne Umlagen), aufklappbar, im Druck offen.
function UnitIncome({ report, year }: { report: TaxReport; year: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const rows = unitRows(report)
  if (rows.length === 0) return null
  const i = anlageVLines(year)?.income
  const lines = i?.perUnit ? ` (für die Zeilen ${i.perUnit[0]} und ${i.perUnit[1]})` : ''
  return (
    <>
      <div className="print:hidden">
        <DisclosureButton open={open} onToggle={() => setOpen((o) => !o)} closedLabel={`Je Wohnung${lines}`} openLabel="Je Wohnung schließen" controls={id} className="btn ghost small" />
      </div>
      <div className="print:block" id={id} hidden={!open}>
        <h4>Je Wohnung{lines}</h4>
        <Table className="stacked" aria-label="Einnahmen je Wohnung">
          <thead>
            <tr><th>Wohnung</th><th className="num">Wohnfläche</th><th className="num">Miete ohne Umlagen</th></tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.unitId}>
                <td data-label="Wohnung">{softBreak(u.unitName)}{u.relative && <div className="muted cell-sub">an Angehörige vermietet{i?.relatives ? `: Zeile ${i.relatives.line}` : ''}</div>}</td>
                <td data-label="Wohnfläche" className="num">{u.areaM2 === null ? '–' : fmtArea(u.areaM2)}</td>
                <td data-label="Miete ohne Umlagen" className="num">{fmtEuro(u.rentCents)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="muted fine">
          Andere Räume als Wohnungen gehören zu den Einnahmen für andere Räume{i?.otherRooms ? ` (Summe in Zeile ${i.otherRooms.line})` : ''}, gesondert vermietete
          Garagen {i?.garages ? `in Zeile ${i.garages.line}` : 'zu den Einnahmen aus Garagen'}; Mietfuchs unterscheidet sie nicht von Wohnungen.
          Die Miete enthält Inklusivmieten und Zahlungen ohne vereinbarte Miete, nicht die Mieten für frühere Jahre.
        </p>
      </div>
    </>
  )
}

// Gesamtsicht über alle Objekte (#96 PR 3, Entwurf Teil C): installationsweit vom Server (`/api/tax/overview`), dieselben
// Zahlen wie die Steuerübersicht je Objekt; Auswahl und Texte in taxOverview.ts. Nicht im Druck: Das Blatt ist die
// Anlage V eines Objekts, und eine Summe über alle wäre dort eine Zahl, die in kein Feld gehört.
function OverviewCard({ year, basis, refresh, jumpProps }: { year: number; basis: Basis; refresh: unknown; jumpProps?: JumpProps }) {
  const { properties, property } = useProperty()
  const switchProperty = useSwitchProperty()
  const shows = showsOverview(properties.length)
  const [overview, setOverview] = useState<TaxOverview | null>(null)
  const [open, setOpen] = useState(false)
  const moreId = useId()
  // Die Gesamtsicht lädt für sich (useLoad, #758): „Lade …“ und bei einem Fehler „Erneut versuchen“ in der Karte
  const loadOverview = useCallback(
    (signal: AbortSignal) => (shows ? api<TaxOverview>(`/api/tax/overview?year=${year}`, { signal }).then((o) => { if (!signal.aborted) setOverview(o) }) : Promise.resolve()),
    // `refresh` lädt neu, wenn sich der Bericht des Objekts ändert
    [shows, year, refresh],
  )
  const { state: overviewState, retry: retryOverview } = useLoad(loadOverview)
  if (!shows) return null
  const v = overview && overview.year === year ? overviewView(overview, basis, property?.id) : null
  const amountCols = 4 + (v?.showsPrivate ? 1 : 0)
  const known = new Set(properties.map((p) => p.id))
  const jump = async (id: string) => {
    if (await switchProperty(id)) window.scrollTo(0, 0)
  }
  return (
    <Card title={`Alle Objekte ${year}`} {...jumpProps} className={jumpProps?.className ? `no-print ${jumpProps.className}` : 'no-print'}>
      <p className="muted">{OVERVIEW_NOTE}</p>
      {/* Netz weg nennt schon die Seite; derselbe Satz steht nur einmal da (#774, #758) */}
      <LoadGate state={overviewState.phase === 'failed' && overviewState.message === OFFLINE_TEXT ? { phase: 'ready', inert: false, loading: false, error: null } : overviewState} retry={retryOverview} what="die Übersicht aller Objekte">
      {/* K3: Auch hier gilt der Vorbehalt zum Soll; die Karte steht weit unter dem Hinweis der Übersicht. */}
      {basis === 'soll' && (
        <NoticeBox level="warning" title="Diese Ansicht rechnet mit dem vereinbarten Soll." action={<>Für die Steuererklärung bitte auf <em>tatsächlich gezahlt</em> umschalten.</>} />
      )}
      {v && (
        <>
          <Table className="stacked" aria-label={v.title}>
            <thead>
              <tr>
                <th>Objekt</th>
                <th className="num">Nr. der Anlage</th>
                <th className="num">{v.incomeHead}</th>
                <th className="num">Werbungskosten (abziehbar)</th>
                {v.showsPrivate && <th className="num">privat, nicht abziehbar</th>}
                <th className="num">Überschuss</th>
                <th><span className="sr-only">Aktion</span></th>
              </tr>
            </thead>
            <tbody>
              {v.lines.map((l) => (
                <tr key={l.propertyId} data-row={l.propertyId}>
                  <td data-label="Objekt">
                    {softBreak(l.name)}
                    {l.current && <div className="muted cell-sub">dieses Objekt</div>}
                    {l.archivedOn && <div className="muted cell-sub">archiviert seit {fmtDate(l.archivedOn)}</div>}
                  </td>
                  {l.state === 'rental' ? (
                    <>
                      <td data-label="Nr. der Anlage" className="num">{l.number ?? '–'}</td>
                      <td data-label={v.incomeHead} className="num">{fmtEuro(l.incomeCents)}</td>
                      <td data-label="Werbungskosten (abziehbar)" className="num">{fmtEuro(l.deductibleCents)}</td>
                      {v.showsPrivate && <td data-label="privat, nicht abziehbar" className="num muted">{fmtEuro(l.privateCents)}</td>}
                      <td data-label="Überschuss" className="num font-strong" style={{ color: l.surplusCents >= 0 ? 'var(--green)' : 'var(--red)' }}>{fmtEuro(l.surplusCents)}</td>
                    </>
                  ) : (
                    <td colSpan={amountCols} className={l.state === 'neutral' ? 'muted' : 'text-red'}>{l.text}</td>
                  )}
                  <td className="actions no-print">
                    {/* Kurz sichtbar, damit die Tabelle am Rechner nicht breiter als die Karte wird; der Name steht für
                        Vorleser dahinter (WCAG 2.5.3: der Name beginnt mit dem sichtbaren Wort). */}
                    {!l.current && known.has(l.propertyId) && (
                      <button type="button" className="btn small ghost" onClick={() => void jump(l.propertyId)}>Öffnen{' '}<span className="sr-only">{l.name}</span></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr data-row="total">
                <td data-label="Objekt">Summe zur Kontrolle</td>
                <td data-label="Nr. der Anlage" className="num"></td>
                <td data-label={v.incomeHead} className="num">{fmtEuro(v.totals.incomeCents)}</td>
                <td data-label="Werbungskosten (abziehbar)" className="num">{fmtEuro(v.totals.deductibleCents)}</td>
                {v.showsPrivate && <td data-label="privat, nicht abziehbar" className="num muted">{fmtEuro(v.totals.privateCents)}</td>}
                <td data-label="Überschuss" className="num font-strong">{fmtEuro(v.totals.surplusCents)}</td>
                <td className="actions no-print"></td>
              </tr>
            </tfoot>
          </Table>
          {v.failedText && <p className="fine">{v.failedText}</p>}
          {v.rentElsewhere && <p className="fine">{v.rentElsewhere}</p>}
          {v.arrearsClaims && <p className="muted fine">{v.arrearsClaims}</p>}
          {v.claimsNotTaxed && <p className="muted fine">{v.claimsNotTaxed}</p>}
          <div id={moreId} hidden={!open}>
            {overviewMore(year).map((m) => <p key={m} className="muted fine">{m}</p>)}
          </div>
          <DisclosureButton open={open} onToggle={() => setOpen((o) => !o)} closedLabel="Mehr dazu" openLabel="Weniger" controls={moreId} className="btn ghost small" />
        </>
      )}
      </LoadGate>
    </Card>
  )
}

// Je Zahlung, die wie die Kaution aussieht, ein Knopf zum Umbuchen (#228): Die Mietzahlung wird zum Eingang der
// Kaution. Die Rückfrage sagt, dass die Monate, die sie gedeckt hat, wieder offen sind.
function DepositMoveButtons({ deposits, onMoved }: { deposits: TaxReceived['possibleDeposits']; onMoved: () => Promise<unknown> }) {
  const propertyId = useOptionalProperty()?.property?.id
  const confirm = useConfirm()
  const toast = useToast()
  const saving = useSaving()
  async function move(d: TaxReceived['possibleDeposits'][number]) {
    const ok = await confirm({
      title: 'Als Kaution umbuchen?',
      message: `Zahlung vom ${fmtDate(d.paidOn)} über ${fmtEuro(d.cents)} (${d.tenantName}). Die Zahlung zählt danach nicht mehr als Miete; Monate, die sie gedeckt hat, sind wieder offen.`,
      confirmLabel: 'Umbuchen',
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/deposit-entries/from-payment/${d.paymentId}`, propertyId), { method: 'POST' })
    } catch (e) {
      toast(errorText(e), 'error')
      return
    }
    await onMoved()
    toast('Zahlung als Kaution umgebucht.')
  }
  return (
    <span className="no-print">
      {deposits.map((d) => (
        <span key={d.paymentId}>{' '}<button className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => move(d))}
          {...(deposits.length > 1 ? { 'aria-label': `Als Kaution umbuchen: Zahlung vom ${fmtDate(d.paidOn)}` } : {})}>Als Kaution umbuchen</button></span>
      ))}
    </span>
  )
}
