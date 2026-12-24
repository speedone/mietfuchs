// „Brief schreiben“ an einen Mieter (#1226), aus dem Menü des Mietverhältnisses und aus seiner Akte. Lädt die abgelegten Briefe
// an ihn als möglichen Ausgangstext; scheitert das, fehlt nur diese Auswahl.
import { useEffect, useState } from 'react'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import type { StoredDocument } from '../../../shared/types.ts'
import { api } from '../api'
import { tenantRecipient } from '../freeLetter'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import type { Property, Settings, Tenancy, Unit } from '../types'
import FreeLetterDrawer from './FreeLetterDrawer'

export default function TenantLetterDrawer({ tenancy, units, property, settings, onClose }: {
  tenancy: Tenancy
  units: readonly Unit[]
  property: Property | null
  settings: Settings
  onClose: () => void
}) {
  const [filed, setFiled] = useState<StoredDocument[]>([])
  const propertyId = property?.id
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty(`/api/documents?tenancy=${encodeURIComponent(tenancy.id)}`, propertyId))
      .then((d) => { if (alive && Array.isArray(d)) setFiled(d as StoredDocument[]) })
      .catch(() => {})
    return () => { alive = false }
  }, [tenancy.id, propertyId])
  const unit = units.find((u) => u.id === tenancy.unitId) ?? null
  const recipient = tenantRecipient({ tenancy, unit, units, property, landlord: effectiveLandlord(property, settings), today: localToday() })
  return (
    <FreeLetterDrawer title={`Brief schreiben: ${tenancy.tenantName}`} recipients={[recipient]} propertyName={() => property?.name ?? ''} filed={filed}
      fileLabel="In den Unterlagen des Mieters ablegen." onClose={onClose} />
  )
}
