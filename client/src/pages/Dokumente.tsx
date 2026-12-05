// Seite „Dokumente“ (#802, Entwurf 10.1, 10.5, 11.6): alle abgelegten Dokumente und Notizen des gewählten Objekts, neueste
// zuerst, mit Ablage. Was hier liegt, ist nie ein Beleg (#765 Punkt 5). Dokumente ehemaliger Mieter sind ausgeblendet,
// bis man sie zeigen lässt; je Mietverhältnis steht das Mietende daneben. Logik in documentForm.ts.
import { useCallback, useState } from 'react'
import { api, fmtDate } from '../api'
import DocumentDrawer from '../components/DocumentDrawer'
import DocumentList from '../components/DocumentList'
import EmptyState from '../components/EmptyState'
import LoadGate from '../components/LoadGate'
import PageHeader from '../components/PageHeader'
import { formerTenancyIds, subjectOptions } from '../documentForm'
import { localToday } from '../periodForm'
import { useOptionalProperty, withProperty } from '../property'
import type { StoredDocument } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import { useLoad } from '../useLoad'

export default function Dokumente({ units, tenancies, onOpenInbox }: {
  units: Unit[] | null
  tenancies: Tenancy[] | null
  onOpenInbox?: () => void
}) {
  const property = useOptionalProperty()?.property ?? null
  const propertyId = property?.id ?? null
  const [docs, setDocs] = useState<StoredDocument[]>([])
  const [adding, setAdding] = useState(false)
  const [showFormer, setShowFormer] = useState(false)
  const today = localToday()

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const all = await api<StoredDocument[]>(withProperty('/api/documents', propertyId), { signal })
    if (signal.aborted) return
    setDocs(all)
  }, [propertyId])
  const { state, retry, reload } = useLoad(fetchAll)

  // Ohne gewähltes Objekt (Seitentests) alle Wohnungen, wie die Route mit genau einem Objekt.
  const ownUnits = (units ?? []).filter((u) => propertyId === null || u.propertyId === propertyId)
  const unitIds = new Set(ownUnits.map((u) => u.id))
  const ownTenancies = (tenancies ?? []).filter((t) => unitIds.has(t.unitId))
  const former = formerTenancyIds(ownTenancies, today)
  const endOf = new Map(ownTenancies.map((t) => [t.id, t.end]))
  const hidden = docs.filter((d) => d.tenancyId !== null && former.has(d.tenancyId)).length
  const shown = showFormer ? docs : docs.filter((d) => d.tenancyId === null || !former.has(d.tenancyId))
  const subjects = subjectOptions(property?.name ?? '', ownUnits, ownTenancies)
  const subjectNote = (d: StoredDocument): string | null => {
    const end = d.tenancyId === null ? undefined : endOf.get(d.tenancyId)
    return end ? `Mietende ${fmtDate(end)}` : null
  }

  return (
    <>
      <PageHeader title="Dokumente" context="property"
        subtitle="Mietverträge, Protokolle, Schreiben, Nachweise und Notizen. Rechnungen zu Kosten gehören in den Eingang der Seite Belege."
        actions={<button className="btn" onClick={() => setAdding(true)}>+ Dokument anlegen</button>} />
      <LoadGate state={state} retry={retry} what="die Dokumente">
        {docs.length === 0
          ? <EmptyState action={{ label: '+ Dokument anlegen', onClick: () => setAdding(true) }}>Noch keine Dokumente in diesem Objekt.</EmptyState>
          : (
            <div className="card">
              {hidden > 0 && (
                <label className="checkline">
                  <input type="checkbox" checked={showFormer} onChange={(e) => setShowFormer(e.target.checked)} />
                  {' '}Ehemalige Mieter zeigen ({hidden})
                </label>
              )}
              <DocumentList docs={shown} today={today} propertyId={propertyId} subjects={subjects} onChanged={() => void reload()} subjectNote={subjectNote} />
            </div>
          )}
      </LoadGate>
      {adding && (
        <DocumentDrawer propertyId={propertyId} subjects={subjects} subject="p"
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload() }}
          onToInbox={onOpenInbox} />
      )}
    </>
  )
}
