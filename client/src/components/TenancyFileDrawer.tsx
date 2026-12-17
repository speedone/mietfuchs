// Die Akte eines Mietverhältnisses (#192, #802, Entwurf 10.5): oben eine Zeile zur Kaution aus der Kautionsführung (#228)
// mit Sprung dorthin, die Notiz des Mietverhältnisses zum Lesen (#886, „Notiz bearbeiten“ öffnet das Formular), darunter
// „Dokumente (n)“ mit Liste und Ablage. Keine zweite Angabe zur Kaution.
import { useCallback, useState } from 'react'
import { api } from '../api'
import { documentKindFor, subjectOptions } from '../documentForm'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import type { StoredDocument } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import { isFresh, useLoad } from '../useLoad'
import DocumentDrawer from './DocumentDrawer'
import DocumentList from './DocumentList'
import Drawer from './Drawer'
import { CardHeader } from './Card'
import LoadGate from './LoadGate'

export default function TenancyFileDrawer({ tenancy, unit, unitNoun = 'Wohnung', propertyId, propertyName, depositLine, onOpenDeposit, onEditNote, onClose }: {
  tenancy: Tenancy
  unit: Pick<Unit, 'id' | 'name'> | undefined
  // #881: die Einheit nach ihrer Art am Einzug (`tenancyUnitWord`), ohne Angabe „Wohnung“ wie bisher.
  unitNoun?: string
  propertyId: string | null
  propertyName: string
  // Der Stand der Kaution in einem Satz (depositStateText), wie im Fenster „Kaution“.
  depositLine: string
  onOpenDeposit: () => void
  // Öffnet das Formular des Mietverhältnisses (die Notiz steht dort)
  onEditNote: () => void
  onClose: () => void
}) {
  const [docs, setDocs] = useState<StoredDocument[]>([])
  const [adding, setAdding] = useState(false)
  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const all = await api<StoredDocument[]>(withProperty(`/api/documents?tenancy=${encodeURIComponent(tenancy.id)}`, propertyId), { signal })
    if (signal.aborted) return
    setDocs(all)
  }, [tenancy.id, propertyId])
  const { state, retry, reload } = useLoad(fetchAll)
  const today = localToday()
  const subjects = subjectOptions(propertyName, unit ? [unit] : [], [tenancy])

  return (
    <Drawer open title={`Akte: ${tenancy.tenantName}`} subtitle={unit ? `${unitNoun} ${unit.name}` : undefined} width={680} cancelLabel="Schließen"
      onClose={onClose} value={adding}>
      <section aria-label="Kaution" className="field-group">
        {/* Alle drei Abschnitte der Akte mit dem Knopf im Kopf (#991, dritte Durchsicht) */}
        <CardHeader level={3} title="Kaution" aside={<button type="button" className="btn small secondary" onClick={onOpenDeposit}>Kaution führen</button>} />
        <p className="m-0">{depositLine}</p>
      </section>
      {(tenancy.notes ?? '').trim() !== '' && (
        <section aria-label="Notiz" className="field-group">
          <CardHeader level={3} title="Notiz" aside={<button type="button" className="btn small secondary" onClick={onEditNote}>✎ Bearbeiten<span className="sr-only">: Notiz</span></button>} />
          <p className="m-0 whitespace-pre-wrap">{tenancy.notes}</p>
        </section>
      )}
      <section aria-label="Dokumente" className="field-group">
        {/* Kopf wie in AttachedDocuments (#991): Überschrift mit dem Knopf im Kartenkopf */}
        <CardHeader level={3} title={`Dokumente (${docs.length})`} aside={<button type="button" className="btn small secondary" onClick={() => setAdding(true)}>+ Dokument anlegen</button>} />
        <LoadGate state={state} retry={retry} what="die Dokumente">
          {docs.length === 0
            ? <p className="muted m-0">Noch keine Dokumente zu diesem Mietverhältnis, etwa Mietvertrag, Übergabeprotokoll oder Schriftwechsel.</p>
            : <DocumentList docs={docs} today={today} propertyId={propertyId} subjects={subjects} onChanged={() => void reload()} label={`Dokumente von ${tenancy.tenantName}`} />}
        </LoadGate>
      </section>
      {adding && (
        <DocumentDrawer propertyId={propertyId} subjects={subjects} subject={`t:${tenancy.id}`}
          kind={documentKindFor(`t:${tenancy.id}`, { contractFiled: isFresh(state) ? docs.some((d) => d.kind === 'mietvertrag' && d.tenancyId === tenancy.id) : undefined })}
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload() }} />
      )}
    </Drawer>
  )
}
