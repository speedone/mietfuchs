// „Ergebnis je Mieter“ (#773): die Übersicht eines Objekts oder aller Objekte, zum Ansehen, Drucken und als Datei für eine
// Tabellenkalkulation. Seit #1128 die Berichte `tenantResults` und `tenantResultsAll` der Seite „Berichte“ (vorher ein
// Seitenfenster der Seite Abrechnung). Lädt vom Server (`/api/settlement-overview`), rechnet nichts selbst. Gedruckt wird
// allein das Blatt (tenant-overview.css, `print-tenant-overview`), als Portal an `body`; erst nach dem Rendern.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ReportFrame from './ReportFrame'
import Field from './Field'
import TenantOverviewTable from './TenantOverviewTable'
import { NoticeBox } from './Notice'
import { api, errorText } from '../api'
import { saveDownload } from '../download'
import { useProperty, withProperty } from '../property'
import { usePeriod } from '../period'
import { effectiveLandlord } from '../landlord'
import { startPrint } from '../printJob'
import { startYearOf } from '../../../shared/period.ts'
import type { ReportViewProps } from '../reportViews'
import { useToast } from './feedback'
import { overviewResultOptions, overviewView, type OverviewResultChoice, type OverviewView } from '../tenantOverviewView'
import { localToday } from '../periodForm'
import type { SettlementOverview } from '../../../shared/tenantOverview.ts'

export type OverviewScope = 'property' | 'all'

// Die Adresse der Route: dieses Objekt im gewählten Zeitraum, alle Objekte im Jahr, in dem er beginnt.
// #947: `result` filtert auf Guthaben bzw. Nachzahlungen; ohne ihn alle Mieter, wie bisher.
export const overviewPath = (scope: OverviewScope, args: { propertyId: string | undefined; periodParam: string; year: number }, format?: 'csv', result: OverviewResultChoice = 'all'): string => {
  const query = scope === 'all' ? `scope=all&year=${args.year}` : `scope=property&period=${encodeURIComponent(args.periodParam)}`
  return withProperty(`/api/settlement-overview?${query}${format ? `&format=${format}` : ''}${result === 'all' ? '' : `&result=${result}`}`, scope === 'all' ? undefined : args.propertyId)
}

/** Das Blatt: Kopf mit Vermieter, Objekt, Abrechnungsjahr und Erstellungsdatum, darunter die Tabelle. Am Bildschirm unsichtbar. */
export function OverviewSheet({ view }: { view: OverviewView }) {
  return (
    <div className="tenant-overview-print">
      <h2>Ergebnis je Mieter</h2>
      <dl className="overview-head">
        {view.head.map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{h.value}</dd></div>)}
      </dl>
      <TenantOverviewTable view={view} />
    </div>
  )
}

function OverviewPrinter({ view, onDone }: { view: OverviewView; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-tenant-overview')
    document.body.classList.add('print-tenant-overview')
    // Das Blatt verdrängt die Oberfläche nur für den Druck: Nach dem Druckdialog ist sie sofort wieder da (`afterprint`),
    // der Titel des Dokuments und der Druckauftrag räumen sich bei der nächsten Bedienung auf (`startPrint`).
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: view.title, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [view])
  return createPortal(<OverviewSheet view={view} />, document.body)
}

// Dieses Objekt im gewählten Zeitraum bzw. alle Objekte im Jahr, in dem er beginnt.
function TenantOverviewReport({ scope, settings, onClose }: { scope: OverviewScope; onClose: () => void } & Pick<ReportViewProps, 'settings'>) {
  const toast = useToast()
  const { property } = useProperty()
  const { key, param } = usePeriod()
  const args = { propertyId: property?.id, periodParam: param, year: startYearOf(key) }
  const landlord = settings ? effectiveLandlord(property, settings).landlordName : ''
  const propertyName = property?.name ?? ''
  const [printing, setPrinting] = useState<OverviewView | null>(null)
  const [result, setResult] = useState<OverviewResultChoice>('all')
  const path = overviewPath(scope, args, undefined, result)
  const csvPath = overviewPath(scope, args, 'csv', result)
  const [data, setData] = useState<SettlementOverview | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    setData(null)
    setError('')
    api<SettlementOverview>(path).then((d) => { if (alive) setData(d) }, (e: unknown) => { if (alive) setError(errorText(e)) })
    return () => { alive = false }
  }, [path])
  const today = localToday()
  const view = useMemo(() => (data ? overviewView(data, { landlord, propertyName, today }) : null), [data, landlord, propertyName, today])
  const empty = view === null || view.parts.every((p) => p.rows.length === 0)
  async function csv() {
    try {
      await saveDownload(csvPath, 'ergebnis-je-mieter.csv')
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <ReportFrame
        title={scope === 'all' ? 'Ergebnis aller Objekte' : 'Ergebnis je Mieter'}
        subtitle={scope === 'all' ? 'Alle Objekte, nach Objekten gruppiert.' : 'Dieses Objekt im gewählten Zeitraum.'}
        onClose={onClose}
        actions={<>
          <button type="button" className="btn" disabled={empty} onClick={() => view && setPrinting(view)}>Drucken</button>
          <button type="button" className="btn secondary" disabled={view === null} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}
      >
        {error !== '' && <NoticeBox level="error" action={error} />}
        {error === '' && view === null && <p className="muted" role="status">Wird geladen …</p>}
        {view && (
          <>
            <Field label="Zeigen" hint="Guthaben und Nachzahlungen getrennt, mit eigener Summe; Druck und Datei zeigen dasselbe.">
              <select value={result} onChange={(e) => setResult(e.target.value as OverviewResultChoice)}>
                {overviewResultOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <p className="muted fine">Die Zahlen sind die der Abrechnungen; bei abgeschlossenen Abrechnungen der eingefrorene Stand. Die neue Vorauszahlung steht, wie der Brief sie nennt.</p>
            <TenantOverviewTable view={view} />
          </>
        )}
      </ReportFrame>
      {printing && <OverviewPrinter view={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}

export function TenantResultsReport({ onClose, settings }: ReportViewProps) {
  return <TenantOverviewReport scope="property" settings={settings} onClose={onClose} />
}
export function TenantResultsAllReport({ onClose, settings }: ReportViewProps) {
  return <TenantOverviewReport scope="all" settings={settings} onClose={onClose} />
}
