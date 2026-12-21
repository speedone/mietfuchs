// „Ergebnis je Mieter“ auf der Seite Abrechnung (#773): der Knopf zum Ansehen (dieses Objekt oder alle Objekte) und, was
// daraus folgt: das Seitenfenster und der Druck. Gedruckt wird allein das Blatt (tenant-overview.css,
// `print-tenant-overview`), als Portal an `body` wie das Ableseformular; erst nach dem Rendern.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import TenantOverviewDrawer, { overviewPath, type OverviewScope } from './TenantOverviewDrawer'
import TenantOverviewTable from './TenantOverviewTable'
import MoreRow from './MoreRow'
import { startPrint } from '../printJob'
import { focusPageTitle, useDrawerTarget, type FocusProps } from '../focus'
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

// Das offene Fenster samt Druck, für den Knopf und für den Sprung (#1099).
function OpenOverview({ settings, scope, onClose }: { settings: Settings | null; scope: OverviewScope; onClose: () => void }) {
  const { property } = useProperty()
  const { key, param } = usePeriod()
  const [printing, setPrinting] = useState<OverviewView | null>(null)
  const args = { propertyId: property?.id, periodParam: param, year: startYearOf(key) }
  const landlord = settings ? effectiveLandlord(property, settings).landlordName : ''
  return (
    <>
      <TenantOverviewDrawer
        scope={scope}
        pathFor={(format, result) => overviewPath(scope, args, format, result)}
        landlord={landlord}
        propertyName={property?.name ?? ''}
        onPrint={setPrinting}
        onClose={onClose}
      />
      {printing && <OverviewPrinter view={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}

// Ein Knopf, der die Übersicht öffnet. „Alle Objekte“ gibt es nur ab zwei Objekten.
export function TenantOverviewLauncher({ settings, scope, label, className = 'btn secondary' }: { settings: Settings | null; scope: OverviewScope; label: string; className?: string }) {
  const { properties } = useProperty()
  const [open, setOpen] = useState(false)
  if (scope === 'all' && properties.length < 2) return null
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && <OpenOverview settings={settings} scope={scope} onClose={() => setOpen(false)} />}
    </>
  )
}

// Der Sprung aus der Seite „Auswertungen“ (#1099): Die Seite Abrechnung zeigt den Knopf nicht immer (nur mit Abrechnungen
// im Zeitraum, „alle Objekte“ unter „Mehr“), deshalb öffnet der Sprung das Fenster selbst. Der Fokus steht vorher auf dem
// Titel der Seite, dorthin kehrt er beim Schließen zurück. Die Kachel steht erst ab zwei nicht archivierten Objekten.
export function TenantOverviewJump({ settings, focus, onFocusDone }: { settings: Settings | null } & FocusProps) {
  const [scope, setScope] = useState<OverviewScope | null>(null)
  const open = (s: OverviewScope) => () => { focusPageTitle(); setScope(s) }
  useDrawerTarget(focus, 'tenantOverview', true, open('property'), onFocusDone)
  useDrawerTarget(focus, 'tenantOverviewAll', true, open('all'), onFocusDone)
  return scope && <OpenOverview settings={settings} scope={scope} onClose={() => setScope(null)} />
}

// Die Zeile unter „Mehr“: das Ergebnis aller Objekte, ab zwei Objekten. „Ergebnis je Mieter ansehen“ steht an der Karte
// „Abrechnungen je Mieter“ und nicht noch einmal hier (#991, ein Ort je Aktion).
export default function TenantOverviewEntry({ settings }: { settings: Settings | null }) {
  const { properties } = useProperty()
  if (properties.length < 2) return null
  return (
    <MoreRow title="Ergebnis aller Objekte" text="Guthaben, Nachzahlung und neue Vorauszahlung aller Mieter aller Objekte, zum Ansehen, Drucken und als Tabelle.">
      <TenantOverviewLauncher settings={settings} scope="all" label="Ergebnis aller Objekte ansehen" />
    </MoreRow>
  )
}
