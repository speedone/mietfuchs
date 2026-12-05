// Die Ausstattung der Wohnung im Fenster „Mieterhöhung“ (#801, Entwurf 10.6, mit der Rechtsprechung von 2018): eingeklappt
// die Geräte der Wohnung (Seite „Ausstattung & Wartung“), dazu ein Knopf, der vom Mieter Eingebautes ohne Erstattung als
// Merkmal „vom Mieter geschaffen“ in die Liste setzt (`tenantFixtureFeatures`). Kein zweiter Weg: Gerechnet und geschrieben
// wird nur über die Merkmale (`RentIncreaseRequest.features` mit `byTenant`). Lädt die Ausstattung selbst; scheitert das,
// fehlt der Abschnitt (die Merkmale lassen sich weiter von Hand eintragen).
import { useEffect, useState } from 'react'
import { api } from '../api'
import { TENANT_FIXTURES_NOTE, tenantFixtureFeatures, unitEquipmentLines } from '../equipmentForm'
import { withProperty } from '../property'
import type { RentFeatureValue } from '../rentIncreaseForm'
import type { Equipment } from '../../../shared/types.ts'

export default function RentEquipmentSection({ propertyId, unitId, tenancyId, features, day, onAdd }: {
  propertyId: string | null | undefined
  unitId: string
  tenancyId: string
  features: readonly RentFeatureValue[]
  // Tag, an dem die Ausstattung bestehen muss (Wirksamwerden, sonst heute)
  day: string
  onAdd: (added: RentFeatureValue[]) => void
}) {
  const [all, setAll] = useState<Equipment[] | null>(null)
  useEffect(() => {
    let alive = true
    api<Equipment[]>(withProperty('/api/equipment', propertyId ?? null))
      .then((list) => { if (alive) setAll(Array.isArray(list) ? list : null) })
      .catch(() => { if (alive) setAll(null) })
    return () => { alive = false }
  }, [propertyId])
  if (all === null) return null
  const lines = unitEquipmentLines(all, unitId, day)
  if (lines.length === 0) return null
  const existing = features.map((f) => ({ label: f.label, kind: f.kind, amount: 0, byTenant: f.byTenant }))
  const offered = tenantFixtureFeatures(all, unitId, tenancyId, existing, day)
  const tenantBuilt = all.some((e) => e.unitId === unitId && e.ownership === 'tenant' && e.tenantReimbursed !== true)
  return (
    <details data-rent-equipment="">
      <summary>{`Ausstattung der Wohnung (${lines.length})`}</summary>
      <ul className="m-0">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      {tenantBuilt && <p className="m-0">{TENANT_FIXTURES_NOTE}</p>}
      {offered.length > 0 && (
        <button type="button" className="btn secondary" onClick={() => onAdd(offered.map((f) => ({ label: f.label, direction: 'surcharge', kind: 'percent', amount: '', byTenant: true })))}>
          {`Vom Mieter Eingebautes als Merkmal eintragen (${offered.length})`}
        </button>
      )}
    </details>
  )
}
