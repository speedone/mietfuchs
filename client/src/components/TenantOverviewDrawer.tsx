// Das Seitenfenster „Ergebnis je Mieter“ (#773): die Übersicht eines Objekts oder aller Objekte, zum Ansehen, Drucken und
// als Datei für eine Tabellenkalkulation. Es lädt vom Server (`/api/settlement-overview`), rechnet nichts selbst.
import { useEffect, useMemo, useState } from 'react'
import Drawer from './Drawer'
import TenantOverviewTable from './TenantOverviewTable'
import { NoticeBox } from './Notice'
import { api, errorText } from '../api'
import { saveDownload } from '../download'
import { withProperty } from '../property'
import { useToast } from './feedback'
import { overviewView, type OverviewView } from '../tenantOverviewView'
import { localToday } from '../periodForm'
import type { SettlementOverview } from '../../../shared/tenantOverview.ts'

export type OverviewScope = 'property' | 'all'

// Die Adresse der Route: dieses Objekt im gewählten Zeitraum, alle Objekte im Jahr, in dem er beginnt.
export const overviewPath = (scope: OverviewScope, args: { propertyId: string | undefined; periodParam: string; year: number }, format?: 'csv'): string => {
  const query = scope === 'all' ? `scope=all&year=${args.year}` : `scope=property&period=${encodeURIComponent(args.periodParam)}`
  return withProperty(`/api/settlement-overview?${query}${format ? `&format=${format}` : ''}`, scope === 'all' ? undefined : args.propertyId)
}

export default function TenantOverviewDrawer({ scope, path, csvPath, landlord, propertyName, onPrint, onClose }: {
  scope: OverviewScope
  path: string
  csvPath: string
  landlord: string
  propertyName: string
  onPrint: (view: OverviewView) => void
  onClose: () => void
}) {
  const toast = useToast()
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
          <p className="muted fine">Die Zahlen sind die der Abrechnungen; bei abgeschlossenen Abrechnungen der eingefrorene Stand. Die neue Vorauszahlung steht, wie der Brief sie nennt.</p>
          <TenantOverviewTable view={view} />
        </>
      )}
    </Drawer>
  )
}
