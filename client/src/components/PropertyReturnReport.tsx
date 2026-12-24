// Bericht „Rendite und Geldfluss“ (#1148, Schritte 1, 2 und 4), geöffnet auf der Seite „Berichte“: je Kalenderjahr vereinbarte Kaltmiete,
// Kaufpreis und Mietrendite vor und nach Kosten, dazu der Geldfluss vor Finanzierung und nach Raten mit den Jahren nebeneinander (cashFlowView.ts).
// Lädt `GET /api/property-return` je gewähltem Objekt und rechnet nichts selbst (propertyReturnView.ts, shared/propertyReturn.ts,
// shared/cashFlow.ts). „Kaufpreis eintragen“ wechselt in das Objekt und öffnet „Objekt bearbeiten“ beim fehlenden Feld, „Position
// öffnen“ die Kostenposition in ihrem Objekt und Zeitraum. „Zuordnen“ öffnet den FinancingDrawer hier im Bericht, danach lädt er neu.
import { useMemo, useState, type ReactNode } from 'react'
import { api } from '../api'
import { DECIDED_TITLE, EARLY_TITLE, FINANCING_TITLE, positionTable, UNDATED_TITLE, type CashPosition, type CashView, type MissingYear } from '../cashFlowView'
import { saveBlob } from '../download'
import { useSwitchTo } from '../period'
import { withProperty } from '../property'
import { purchaseButton, type MissingPurchase, RETURN_EMPTY, RETURN_TITLE, returnFileBlocks, returnPrint, returnView, returnYears, silentReturnText } from '../propertyReturnView'
import { placeText, spanText } from '../reportFilter'
import { loanJump } from '../loanStatements'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { ESTIMATE_CHOICE, useStoredChoice } from '../storedChoice'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { AFTER_NOTE, AFTER_TITLE, CASH_NOTE, CASH_TITLE, DECIDED_NOTE, EARLY_NOTE, ESTIMATE_NOTE, FINANCING_NOTE, LOAN_ENDS_NOTE, LOAN_ENDS_TITLE, UNDATED_NOTE } from '../../../shared/cashFlow.ts'
import { NET_FORMULA, RETURN_FORMULA, RETURN_NOTE, type PropertyReturn } from '../../../shared/propertyReturn.ts'
import { propertyReturnCsv } from '../../../shared/propertyReturnCsv.ts'
import { useToast } from './feedback'
import FinancingDrawer from './FinancingDrawer'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import ReportTable from './ReportTable'
import Term from './Term'

const fetchReturn = (propertyId: string, signal: AbortSignal): Promise<PropertyReturn> => api<PropertyReturn>(withProperty('/api/property-return', propertyId), { signal })

// `shown`: Der Name des Objekts steht sichtbar im Knopf, wo keine Überschrift ihn nennt
function PurchaseButton({ missing, name, shown = false, onClick }: { shown?: boolean; missing: MissingPurchase | null; name: string | null; onClick: () => void }) {
  return (
    <div className="no-print">
      <button type="button" className={`btn small ${missing ? 'secondary' : 'ghost'}`} onClick={onClick}>{purchaseButton(missing)}{name !== null && <span className={shown ? undefined : 'sr-only'}>{`: ${name}`}</span>}</button>
    </div>
  )
}

// `children`: was zwischen dem Geldfluss vor Finanzierung und dem nach Raten steht
function CashTables({ cash, children }: { cash: CashView; children?: ReactNode }) {
  return (
    <>
      {cash.tables.map((t) => <ReportTable key={t.label} table={t} />)}
      {children}
      {cash.after.map((t) => <ReportTable key={t.label} table={t} />)}
      {cash.notes.length > 0 && <ul className="m-0">{cash.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </>
  )
}

function Positions({ title, note, list, several, onOpen, onAssign, assignLabel = '' }: { title: string; note: string; list: readonly CashPosition[]; several: boolean; onOpen: (p: CashPosition) => void; onAssign?: (p: CashPosition) => void; assignLabel?: string }) {
  const byKey = new Map(list.map((p) => [p.key, p]))
  const open = (key: string) => {
    const p = byKey.get(key)
    return p && (
      <div className="row no-print">
        {onAssign && <button type="button" className="btn small secondary" onClick={() => onAssign(p)}>{assignLabel}<span className="sr-only">{`: ${p.item.description}`}</span></button>}
        <button type="button" className="btn small ghost" onClick={() => onOpen(p)}>Position öffnen<span className="sr-only">{`: ${p.item.description}`}</span></button>
      </div>
    )
  }
  return <><p className="muted m-0">{note}</p><ReportTable table={positionTable(title, list, several)} action={open} /></>
}

export default function PropertyReturnReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('propertyReturn')
  const { filter, range, grouping, several, chosen } = sel
  // Zählt hoch, wenn eine Zuordnung gespeichert ist: Der Bericht lädt dann neu
  const [version, setVersion] = useState(0)
  const [assigning, setAssigning] = useState<CashPosition | null>(null)
  const { parts, failed, state, retry, fresh, progress } = useReportParts(chosen, String(version), fetchReturn)
  const switchTo = useSwitchTo()
  const toast = useToast()
  const place = placeText(filter, chosen)
  const [wanted, choose] = useStoredChoice(ESTIMATE_CHOICE)
  // Ohne eigene Wahl zählen nur Werte der Bank
  const estimates = wanted ?? false
  const view = useMemo(() => returnView(parts, range, grouping === 'property', place, estimates), [parts, range, grouping, place, estimates])
  const shown = useWhenFresh({ view, failed, several, range, none: chosen.length === 0, loaded: parts.length > 0, id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  const hasData = view.rows.length > 0 || view.cash.rows.length > 0
  const [undatedOpen, setUndatedOpen] = useState(false)
  const silent = silentReturnText(v)
  const csv = () => {
    saveBlob(new Blob([propertyReturnCsv(returnFileBlocks(view, place))], { type: 'text/csv;charset=utf-8' }), reportFilename('rendite-und-geldfluss', range ? view.years.replace(' bis ', '-') : '', sel, failed))
    toast(exportedText(RETURN_TITLE, sel, failed))
  }
  const print = () => returnPrint(view, place, reportFacts(sel, failed, [{ label: 'Kalenderjahre', value: view.years }, ...(view.cash.offersEstimate ? [{ label: 'Jahre ohne Bankwert', value: estimates ? 'geschätzt, wo es geht' : 'nicht geschätzt' }] : [])]))
  const edit = async (id: string, missing: MissingPurchase | null) => { if (await switchTo(id, undefined)) onNavigate('stammdaten:objekt', { kind: 'property', part: missing ?? 'purchase' }) }
  const openItem = async (p: CashPosition) => { if (await switchTo(p.propertyId, p.item.period)) onNavigate('kosten', { kind: 'costItem', id: p.item.costItemId }) }
  const enterYear = async (m: MissingYear) => { if (await switchTo(m.propertyId, undefined)) { const { tab, focus } = loanJump(m.loanId, m.year); onNavigate(tab, focus) } }
  const filled = v.rows.length > 0 || v.cash.rows.length > 0
  return (
    <ReportFrame title={RETURN_TITLE} subtitle="Je Kalenderjahr die Miete im Verhältnis zu Ihrem Kaufpreis und was nach Kosten und Raten übrig bleibt, vor Einkommensteuer." onClose={onClose}>
      <ReportBar sel={sel} choices={{ [ESTIMATE_CHOICE.id]: estimates }} groups={[]} ranges={[]} rows={0} dataYears={returnYears(parts)} print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      {(view.cash.offersEstimate || wanted === true) && (
        <div>
          <label className="checkline">
            <input type="checkbox" checked={estimates} onChange={(e) => choose(e.target.checked)} />
            Darlehen: Jahre ohne Bankwert schätzen
          </label>
          <p className="muted text-s m-0">{estimates ? 'Eingeschaltet: Zinsen und Tilgung ohne Wert der Bank rechnet Mietfuchs aus den Konditionen des Darlehens. Jede solche Zahl trägt das Wort „Schätzung“.' : 'Ausgeschaltet: Es zählen nur Werte der Bank, ohne sie steht ein Strich.'}</p>
        </div>
      )}
      <p className="m-0"><Term id="grossRentalYield">Mietrendite vor Kosten</Term>{RETURN_FORMULA.replace('Mietrendite vor Kosten', '')}</p>
      <p className="m-0"><Term id="netRentalYield">Mietrendite nach Kosten</Term>{NET_FORMULA.replace('Mietrendite nach Kosten', '')}</p>
      <p className="muted fine">{RETURN_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Bericht „${RETURN_TITLE}“${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !filled && <p className="empty m-0">{shown.range ? `Für ${spanText(shown.range)} gibt es zu dieser Auswahl keine Zahlen.` : RETURN_EMPTY}</p>}
          {shown.loaded && !shown.several && <PurchaseButton missing={v.missing} name={null} onClick={() => void edit(shown.id, v.missing)} />}
          {filled && (
            <>
              {shown.failed.length > 0 && <p className="m-0">{`Die Summe ist ${missingText(shown.failed)}.`}</p>}
              {v.blocks.length > 0 && <h3 className="m-0">Summe der Objekte</h3>}
              {v.rows.length > 0 && <ReportTable table={v.table} />}
              {v.open.length > 0 && <div className="row">{v.open.map((o) => <PurchaseButton key={o.id} missing={o.missing} name={o.name} shown onClick={() => void edit(o.id, o.missing)} />)}</div>}
              {silent && <p className="muted m-0">{silent}</p>}
              {v.gap && <p className="m-0">{v.gap}</p>}
              {v.cash.rows.length > 0 && (
                <>
                  <h3 className="m-0"><Term id="cashFlow">Geldfluss</Term>{CASH_TITLE.replace('Geldfluss', '')}</h3>
                  <p className="muted fine">{CASH_NOTE}</p>
                  <CashTables cash={v.cash}>
                    {v.cash.after.length > 0 && <><h3 className="m-0"><Term id="cashFlowAfterRates">Geldfluss nach Raten</Term>{AFTER_TITLE.replace('Geldfluss nach Raten', '')}</h3><p className="muted fine">{AFTER_NOTE}</p></>}
                  </CashTables>
                  {v.cash.estimated && <p className="m-0">{ESTIMATE_NOTE}</p>}
                  {v.cash.ends && <><h4 className="m-0">{LOAN_ENDS_TITLE}</h4><p className="muted m-0">{LOAN_ENDS_NOTE}</p><ReportTable table={v.cash.ends} /></>}
                  {v.cash.missing.length > 0 && (
                    <div className="row no-print">
                      {v.cash.missing.map((m) => <button key={m.key} type="button" className="btn small secondary" onClick={() => void enterYear(m)}>{`Jahreswerte eintragen: ${m.label} ${m.year}`}</button>)}
                    </div>
                  )}
                  {v.cash.decided.length > 0 && <><h4 className="m-0">{DECIDED_TITLE}</h4><Positions title={DECIDED_TITLE} note={DECIDED_NOTE} list={v.cash.decided} several={v.several} onOpen={(p) => void openItem(p)} onAssign={setAssigning} assignLabel="Zuordnung ändern" /></>}
                  {v.cash.financing.length > 0 && <><h4 className="m-0">{FINANCING_TITLE}</h4><Positions title={FINANCING_TITLE} note={FINANCING_NOTE} list={v.cash.financing} several={v.several} onOpen={(p) => void openItem(p)} onAssign={setAssigning} assignLabel="Zuordnen" /></>}
                  {v.cash.early.length > 0 && <><h4 className="m-0">{EARLY_TITLE}</h4><Positions title={EARLY_TITLE} note={EARLY_NOTE} list={v.cash.early} several={v.several} onOpen={(p) => void openItem(p)} /></>}
                  {v.cash.undated.length > 0 && (
                    <details className="no-print" open={undatedOpen} onToggle={(e) => setUndatedOpen(e.currentTarget.open)}>
                      <summary>{`${UNDATED_TITLE} (${v.cash.undated.length})`}</summary>
                      {undatedOpen && <Positions title={UNDATED_TITLE} note={UNDATED_NOTE} list={v.cash.undated} several={v.several} onOpen={(p) => void openItem(p)} />}
                    </details>
                  )}
                </>
              )}
              <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (
                <ReportSection key={b.id} name={b.name} sum={b.sum} count={v.blocks.length} className="stack">
                  <PurchaseButton missing={b.missing} name={b.name} onClick={() => void edit(b.id, b.missing)} />
                  {b.rows.length > 0 && <ReportTable table={b.table} />}
                  {b.gap && <p className="m-0">{b.gap}</p>}
                  {b.cash.rows.length > 0 && <CashTables cash={b.cash} />}
                </ReportSection>
              ))}</ReportSections>
            </>
          )}
        </div>
      </LoadGate>
      {assigning && <FinancingDrawer key={assigning.key} propertyId={assigning.propertyId} itemId={assigning.item.costItemId} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); setVersion((n) => n + 1) }} />}
    </ReportFrame>
  )
}
