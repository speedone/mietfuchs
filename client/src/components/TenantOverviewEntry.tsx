// „Ergebnis je Mieter“ unter „Mehr“ auf der Seite Abrechnung (#773): eine Zeile mit den Knöpfen zum Ansehen (dieses Objekt,
// bei mehreren Objekten auch alle) und, was daraus folgt: das Seitenfenster und der Druck. Gedruckt wird allein das Blatt
// (tenant-overview.css, `print-tenant-overview`), als Portal an `body` wie das Ableseformular; erst nach dem Rendern.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import TenantOverviewDrawer, { overviewPath, type OverviewScope } from './TenantOverviewDrawer'
import TenantOverviewTable from './TenantOverviewTable'
import { startPrint } from '../printJob'
import { usePeriod } from '../period'
import { useProperty } from '../property'
import { effectiveLandlord } from '../landlord'
import { startYearOf } from '../../../shared/period.ts'
import type { Settings } from '../types'
import type { OverviewView } from '../tenantOverviewView'

/** Das Blatt: Kopf mit Vermieter, Objekt, Abrechnungsjahr und Stand, darunter die Tabelle. Am Bildschirm unsichtbar. */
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

export default function TenantOverviewEntry({ settings }: { settings: Settings | null }) {
  const { properties, property } = useProperty()
  const { key, param } = usePeriod()
  const [scope, setScope] = useState<OverviewScope | null>(null)
  const [printing, setPrinting] = useState<OverviewView | null>(null)
  const year = startYearOf(key)
  const args = { propertyId: property?.id, periodParam: param, year }
  const landlord = settings ? effectiveLandlord(property, settings).landlordName : ''
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <p className="muted m-0 min-w-0 flex-1 basis-80">
        Alle Mieter auf einen Blick: Guthaben, Nachzahlung und die neue Vorauszahlung, die der Brief ankündigt. Zum Ansehen, Drucken und als Datei für eine Tabellenkalkulation.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="btn secondary" onClick={() => setScope('property')}>Ergebnis je Mieter ansehen</button>
        {properties.length > 1 && <button className="btn secondary" onClick={() => setScope('all')}>Ergebnis aller Objekte ansehen</button>}
      </div>
      {scope !== null && (
        <TenantOverviewDrawer
          key={scope}
          scope={scope}
          path={overviewPath(scope, args)}
          csvPath={overviewPath(scope, args, 'csv')}
          landlord={landlord}
          propertyName={property?.name ?? ''}
          onPrint={setPrinting}
          onClose={() => setScope(null)}
        />
      )}
      {printing && <OverviewPrinter view={printing} onDone={() => setPrinting(null)} />}
    </div>
  )
}
