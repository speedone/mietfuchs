// Versand je Mieter (#699): was die Routen und Fristen aus einem Abschluss dazu lesen. Rein; die Regel selbst steht in
// shared/sentAt.ts (`tenantSentAt`, `dispatchOverview`).
import { dispatchOverview, type DispatchOverview, type SentSource } from '../../shared/sentAt.ts'
import type { ClosedInfo, SettlementDispatch } from '../../shared/types.ts'
import { openFrozen } from './frozenStand.ts'
import { standExtract } from './db/standText.ts'

export type SettledTenant = { tenancyId: string; tenantName: string }

// Die Mieter eines eingefrorenen Stands, je Mietverhältnis einmal, mit dem Namen von damals.
export function settledTenantsIn(raw: unknown): SettledTenant[] {
  const stand = openFrozen(raw)
  const list: unknown = stand === null ? null : Reflect.get(stand, 'statements')
  const out = new Map<string, SettledTenant>()
  for (const st of Array.isArray(list) ? list : []) {
    if (st === null || typeof st !== 'object') continue
    const tenancyId: unknown = Reflect.get(st, 'tenancyId')
    const tenantName: unknown = Reflect.get(st, 'tenantName')
    if (typeof tenancyId === 'string' && !out.has(tenancyId)) out.set(tenancyId, { tenancyId, tenantName: typeof tenantName === 'string' ? tenantName : '' })
  }
  return [...out.values()]
}
const tenantsOfEntry = standExtract((stand) => settledTenantsIn(stand))

// Dieselben Mieter für die Fristen (#1239), nach dem Vorab-Auszug ohne den Stand zu entpacken. Lässt er sich nicht lesen,
// eine leere Liste: Die Frist darf daran nicht scheitern, sie fragt dann den Bestand von heute.
export function frozenTenantsOf(closed: object): readonly SettledTenant[] {
  if (!('settlement' in closed)) return []
  try {
    return tenantsOfEntry(closed)
  } catch {
    return []
  }
}

// Ohne Angaben je Mieter zählt allein das gemeinsame Datum, und der Stand bleibt zu (#1084: Fristen aller Objekte öffnen
// sonst jeden Abschluss).
export function dispatchOf(closed: SentSource & object): DispatchOverview<SettledTenant> {
  return dispatchOverview(closed, closed.dispatches === undefined ? [] : tenantsOfEntry(closed))
}

// Der Abschluss, wie die Routen ihn ausgeben: `dispatches` nur, wenn es Angaben gibt.
export const closedInfoOf = (c: { closedAt: string; sentAt: string | null; dispatches?: SettlementDispatch[] }): ClosedInfo =>
  ({ closedAt: c.closedAt, sentAt: c.sentAt, ...(c.dispatches ? { dispatches: c.dispatches } : {}) })

// Dazu, was eine Liste ohne die Mieter braucht (`HeatingSettlementInfo`).
export function closedListInfoOf(c: Parameters<typeof closedInfoOf>[0]): ClosedInfo & { notSentTo?: string[]; lastSentAt?: string } {
  const o = dispatchOf(c)
  return {
    ...closedInfoOf(c),
    ...(o.partly ? { notSentTo: o.missing.map((t) => t.tenantName) } : {}),
    ...(o.last !== null && (o.groups.length > 1 || o.last !== c.sentAt) ? { lastSentAt: o.last } : {}),
  }
}
