// Bericht „Rendite und Geldfluss“ (#1148, Schritt 1), geöffnet auf der Seite „Berichte“: je Kalenderjahr vereinbarte Kaltmiete, Kaufpreis
// und Mietrendite vor Kosten. Lädt `GET /api/property-return` je gewähltem Objekt und rechnet nichts selbst (propertyReturnView.ts,
// shared/propertyReturn.ts). „Kaufpreis eintragen“ wechselt in das Objekt und öffnet „Objekt bearbeiten“ beim Abschnitt „Kauf“.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { useSwitchTo } from '../period'
import { withProperty } from '../property'
import { purchaseButton, type MissingPurchase, RETURN_EMPTY, RETURN_TITLE, returnFileBlocks, returnPrint, returnView, returnYears, silentReturnText } from '../propertyReturnView'
import { placeText, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { RETURN_FORMULA, RETURN_NOTE, type PropertyReturn } from '../../../shared/propertyReturn.ts'
import { propertyReturnCsv } from '../../../shared/propertyReturnCsv.ts'
import { useToast } from './feedback'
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

export default function PropertyReturnReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('propertyReturn')
  const { filter, range, grouping, several, chosen } = sel
  const { parts, failed, state, retry, fresh, progress } = useReportParts(chosen, '', fetchReturn)
  const switchTo = useSwitchTo()
  const toast = useToast()
  const place = placeText(filter, chosen)
  const view = useMemo(() => returnView(parts, range, grouping === 'property', place), [parts, range, grouping, place])
  const shown = useWhenFresh({ view, failed, several, range, none: chosen.length === 0, loaded: parts.length > 0, id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  const hasData = view.rows.length > 0
  const silent = silentReturnText(v)
  const csv = () => {
    saveBlob(new Blob([propertyReturnCsv(returnFileBlocks(view, place))], { type: 'text/csv;charset=utf-8' }), reportFilename('rendite-und-geldfluss', range ? view.years.replace(' bis ', '-') : '', sel, failed))
    toast(exportedText(RETURN_TITLE, sel, failed))
  }
  const print = () => returnPrint(view, place, reportFacts(sel, failed, [{ label: 'Kalenderjahre', value: view.years }]))
  const edit = async (id: string, missing: MissingPurchase | null) => { if (await switchTo(id, undefined)) onNavigate('stammdaten:objekt', { kind: 'property', part: missing ?? 'purchase' }) }
  return (
    <ReportFrame title={RETURN_TITLE} subtitle="Je Kalenderjahr die vereinbarte Kaltmiete im Verhältnis zu Ihrem Kaufpreis." onClose={onClose}>
      <ReportBar sel={sel} groups={[]} ranges={[]} rows={0} dataYears={returnYears(parts)} print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <p className="m-0"><Term id="grossRentalYield">Mietrendite vor Kosten</Term>{RETURN_FORMULA.replace('Mietrendite vor Kosten', '')}</p>
      <p className="muted fine">{RETURN_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Bericht „${RETURN_TITLE}“${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && v.rows.length === 0 && <p className="empty m-0">{shown.range ? `Für ${spanText(shown.range)} gibt es zu dieser Auswahl keine Zahlen.` : RETURN_EMPTY}</p>}
          {shown.loaded && !shown.several && <PurchaseButton missing={v.missing} name={null} onClick={() => void edit(shown.id, v.missing)} />}
          {v.rows.length > 0 && (
            <>
              {shown.failed.length > 0 && <p className="m-0">{`Die Summe ist ${missingText(shown.failed)}.`}</p>}
              {v.blocks.length > 0 && <h3 className="m-0">Summe der Objekte</h3>}
              <ReportTable table={v.table} />
              {v.open.length > 0 && <div className="row">{v.open.map((o) => <PurchaseButton key={o.id} missing={o.missing} name={o.name} shown onClick={() => void edit(o.id, o.missing)} />)}</div>}
              {silent && <p className="muted m-0">{silent}</p>}
              {v.gap && <p className="m-0">{v.gap}</p>}
              <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (
                <ReportSection key={b.id} name={b.name} sum={b.sum} count={v.blocks.length} className="stack">
                  <PurchaseButton missing={b.missing} name={b.name} onClick={() => void edit(b.id, b.missing)} />
                  <ReportTable table={b.table} />
                  {b.gap && <p className="m-0">{b.gap}</p>}
                </ReportSection>
              ))}</ReportSections>
            </>
          )}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
