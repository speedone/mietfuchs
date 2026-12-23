// Was die Akten von Wohnung und Objekt laden (#1168), immer für heute und immer das ganze Objekt: Die Belegung einer Wohnung
// hängt an ihren Zimmern, eine Sammelprüfung an Geräten mehrerer Wohnungen. Fehlt ein Teil, scheitert das Ganze.
import { api } from './api'
import { withProperty } from './property'
import { INCOMPLETE_ANSWER, loadOpenObjections } from './standingLoad'
import { tenantClaimsOf } from './tenantClaimsView'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder, Damage, DepositEntry, Equipment, InstallmentPlanView, Meter, Reading, RentIncrease, RentStatementView, SettlementClaims, Tenancy, TenantClaims, Unit, WorkEntry } from '../../shared/types.ts'
import type { PlaceData, PlaceMoney } from './placeFile'

const whole = (lists: readonly unknown[]): boolean => lists.every((x) => Array.isArray(x))

export async function loadPlace(propertyId: string, signal: AbortSignal): Promise<PlaceData> {
  const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, propertyId), { signal })
  const [units, tenancies, damages, works, equipment, meters, readings, duties, reminders] = await Promise.all([
    get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'), get<Damage[]>('/api/damages'), get<WorkEntry[]>('/api/works'),
    get<Equipment[]>('/api/equipment'), get<Meter[]>('/api/meters'), get<Reading[]>('/api/readings'),
    get<{ items: DutyListItem[] }>('/api/duties'), get<CustomReminder[]>('/api/custom-reminders'),
  ])
  if (!whole([units, tenancies, damages, works, equipment, meters, readings, duties.items, reminders])) throw new Error(INCOMPLETE_ANSWER)
  return { units, tenancies, damages, works, equipment, meters, readings, duties: duties.items, reminders }
}

// `unitId`: nur die Auszüge dieser Einheit und ihrer Zimmer
export async function loadPlaceMoney(propertyId: string, unitId: string | null, today: string, signal: AbortSignal): Promise<PlaceMoney> {
  const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, propertyId), { signal })
  const [views, settlements, answer, plans, deposits, increases, objections] = await Promise.all([
    get<RentStatementView[]>(`/api/rentledger/${today.slice(0, 4)}/statements${unitId === null ? '' : `?unit=${encodeURIComponent(unitId)}`}`),
    get<SettlementClaims>('/api/settlement-claims'), get<TenantClaims>('/api/tenant-claims'), get<InstallmentPlanView[]>('/api/installment-plans'),
    get<DepositEntry[]>('/api/deposit-entries'), get<RentIncrease[]>('/api/rent-increases'),
    loadOpenObjections(propertyId, signal),
  ])
  const claims = tenantClaimsOf(answer)
  if (claims === null || !whole([views, settlements.claims, settlements.unassigned, plans, deposits, increases])) throw new Error(INCOMPLETE_ANSWER)
  return { views, settlements, claims, plans, deposits, increases, objections }
}
