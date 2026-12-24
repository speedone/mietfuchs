// Was „Stand des Mietverhältnisses“ (#1140) und die Akte (#1168) laden, immer für heute, gleich welches Jahr die Seite zeigt.
// Fehlt ein Teil, scheitert das Ganze: Ohne die Forderungen sähe es aus, als gäbe es keine.
import { api } from './api'
import { withProperty } from './property'
import { tenantClaimsOf } from './tenantClaimsView'
import type { StandingData } from './tenancyStanding'
import type { TenancyObjection, UpcomingDeadlines } from '../../shared/types.ts'
import type { DepositEntry, InstallmentPlanView, RentStatementView, SettlementClaims, TenantClaims } from './types'

export const INCOMPLETE_ANSWER = 'Die Antwort des Servers ist unvollständig. Bitte laden Sie die Seite neu.'

// Offene Einwendungen (#1016) aller Mieter des Objekts, für die Akten von Wohnung und Objekt
export async function loadOpenObjections(propertyId: string | null | undefined, signal: AbortSignal): Promise<TenancyObjection[]> {
  const { items } = await api<UpcomingDeadlines>(withProperty('/api/upcoming', propertyId), { signal })
  if (!Array.isArray(items)) throw new Error(INCOMPLETE_ANSWER)
  return items.flatMap((x) => (x.kind === 'openObjection' ? [{ ...x, status: 'open' as const }] : []))
}

export async function loadStanding(tenancyId: string, propertyId: string | null | undefined, today: string, signal?: AbortSignal): Promise<StandingData> {
  const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, propertyId), signal ? { signal } : undefined)
  const [view, settlements, answer, plans, deposits] = await Promise.all([
    get<RentStatementView>(`/api/rentledger/${today.slice(0, 4)}/statement/${tenancyId}`), get<SettlementClaims>('/api/settlement-claims'), get<TenantClaims>('/api/tenant-claims'),
    get<InstallmentPlanView[]>('/api/installment-plans'), get<DepositEntry[]>('/api/deposit-entries'),
  ])
  const claims = tenantClaimsOf(answer)
  const whole = view.statement?.account !== undefined && view.statement.recording !== undefined && [settlements.claims, settlements.unassigned, plans, deposits].every((x) => Array.isArray(x))
  if (claims === null || !whole) throw new Error(INCOMPLETE_ANSWER)
  return { view, settlements, claims, plans, deposits }
}
