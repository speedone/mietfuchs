// Das Seitenfenster „Ergebnis je Mieter“ (#773): die Übersicht eines Objekts oder aller Objekte, zum Ansehen, Drucken und
// als Datei für eine Tabellenkalkulation. Es lädt vom Server (`/api/settlement-overview`), rechnet nichts selbst.
import { useEffect, useMemo, useState } from 'react'
import Drawer from './Drawer'
import Field from './Field'
import TenantOverviewTable from './TenantOverviewTable'
import { NoticeBox } from './Notice'
import { api, errorText } from '../api'
import { saveDownload } from '../download'
import { withProperty } from '../property'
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

export default function TenantOverviewDrawer({ scope, pathFor, landlord, propertyName, onPrint, onClose }: {
  scope: OverviewScope
  pathFor: (format: 'csv' | undefined, result: OverviewResultChoice) => string
  landlord: string
  propertyName: string
  onPrint: (view: OverviewView) => void
  onClose: () => void
}) {
  const toast = useToast()
  const [result, setResult] = useState<OverviewResultChoice>('all')
  const path = pathFor(undefined, result)
  const csvPath = pathFor('csv', result)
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
    <Drawer
      open
      title="Ergebnis je Mieter"
      subtitle={scope === 'all' ? 'Alle Objekte, nach Objekten gruppiert.' : 'Dieses Objekt.'}
      hint="Esc schließt"
      cancelLabel="Schließen"
      width={880}
      onClose={onClose}
      value={scope}
      actions={<>
        <button className="btn" disabled={empty} onClick={() => view && onPrint(view)}>Drucken</button>
        <button className="btn secondary" disabled={view === null} onClick={() => void csv()}>Als CSV exportieren</button>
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
    </Drawer>
  )
}
