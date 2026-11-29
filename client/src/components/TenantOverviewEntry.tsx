// „Ergebnis je Mieter“ auf der Seite Abrechnung (#773): der Knopf zum Ansehen (dieses Objekt oder alle Objekte) und, was
// daraus folgt: das Seitenfenster und der Druck. Gedruckt wird allein das Blatt (tenant-overview.css,
// `print-tenant-overview`), als Portal an `body` wie das Ableseformular; erst nach dem Rendern.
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

// Ein Knopf, der die Übersicht öffnet. „Alle Objekte“ gibt es nur ab zwei Objekten.
export function TenantOverviewLauncher({ settings, scope, label, className = 'btn secondary' }: { settings: Settings | null; scope: OverviewScope; label: string; className?: string }) {
  const { properties, property } = useProperty()
  const { key, param } = usePeriod()
  const [open, setOpen] = useState(false)
  const [printing, setPrinting] = useState<OverviewView | null>(null)
  if (scope === 'all' && properties.length < 2) return null
  const args = { propertyId: property?.id, periodParam: param, year: startYearOf(key) }
  const landlord = settings ? effectiveLandlord(property, settings).landlordName : ''
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <TenantOverviewDrawer
          scope={scope}
          path={overviewPath(scope, args)}
          csvPath={overviewPath(scope, args, 'csv')}
          landlord={landlord}
          propertyName={property?.name ?? ''}
          onPrint={setPrinting}
          onClose={() => setOpen(false)}
        />
      )}
      {printing && <OverviewPrinter view={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}

// Die Zeile unter „Mehr“.
export default function TenantOverviewEntry({ settings }: { settings: Settings | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <p className="muted m-0 min-w-0 flex-1 basis-80">
        Alle Mieter auf einen Blick: Guthaben, Nachzahlung und die neue Vorauszahlung, die der Brief ankündigt. Zum Ansehen, Drucken und als Datei für eine Tabellenkalkulation.
      </p>
      <div className="flex flex-wrap gap-2">
        <TenantOverviewLauncher settings={settings} scope="property" label="Ergebnis je Mieter ansehen" />
        <TenantOverviewLauncher settings={settings} scope="all" label="Ergebnis aller Objekte ansehen" />
      </div>
    </div>
  )
}
