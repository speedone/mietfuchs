// Die Schnittstelle (#1244) nennt je Mieter dieselben Summen wie der Bericht „Offene Posten“: fällig, noch nicht fällig, Guthaben.
// Die Regel der Fälligkeit steht auf beiden Seiten (openItemsView.ts und server/src/api/ledger.ts), hier fällt auf, wenn sie
// auseinanderlaufen. Server und Bestand werden wie in formBodies.server.test.ts geladen.
import { afterAll, beforeAll, expect, test } from 'vitest'
import { openItemsView, type OpenItem, type OpenItemsPart } from './openItemsView'
import { EMPTY_REPORT_FILTER } from './reportFilter'
import { rentMissingIn, rentRecorded } from '../../shared/rentRecorded.ts'
import type { InstallmentPlanView, PaymentListItem, Property, RentLedger, RentStatementView, SettlementClaims, Settings, Tenancy, TenantClaims } from './types'

type Server = { base: string; stop: () => void; api: <T>(path: string, init?: RequestInit) => Promise<T> }
type Loaded = { startServerIn: (dir: string, env: object) => Promise<Server>; newDir: () => string; createKey: (s: Server) => Promise<{ key: string }>; ledgerStock: (s: Server) => Promise<unknown>; LEDGER_TODAY: string }
const load = async (file: string): Promise<Loaded> => (await import(/* @vite-ignore */ new URL(`../../server/testing/${file}`, import.meta.url).href)) as Loaded
const { startServerIn } = await load('api.ts')
const { newDir, createKey } = await load('apiV1.ts')
const { ledgerStock, LEDGER_TODAY } = await load('ledgerStock.ts')

let s: Server
beforeAll(async () => { s = await startServerIn(newDir(), { NKA_TEST_TODAY: LEDGER_TODAY }); await ledgerStock(s) }, 60_000)
afterAll(() => s.stop())

type Account = { tenancyId: string; dueCents: number | null; notDueCents: number; creditCents: number; dueSince: string | null }
// Der Tag des ältesten fälligen Postens eines Mieters
const oldest = (items: readonly OpenItem[], tenancyId: string): string | null => items.filter((i) => i.tenancyId === tenancyId && i.age !== 'notDue').map((i) => i.dueOn).sort()[0] ?? null
test('Offene Posten: Schnittstelle und Bericht, je Mieter auf den Cent', async () => {
  const { key } = await createKey(s)
  const settings = await s.api<Settings>('/api/settings')
  let seen = 0
  for (const p of await s.api<Property[]>('/api/properties')) {
    const get = <T,>(path: string): Promise<T> => s.api<T>(`${path}?property=${p.id}`)
    const ledger = await get<RentLedger>('/api/rentledger/2026')
    const late = [...ledger.rows.filter((r) => r.arrearsCents > 0), ...ledger.carriedOnly.filter((c) => c.openCents > 0)].map((r) => r.tenancyId)
    const openMonths = new Map<string, RentStatementView['statement']['open']>()
    for (const t of late) openMonths.set(t, (await get<RentStatementView>(`/api/rentledger/2026/statement/${t}`)).statement.open)
    const payments = await get<PaymentListItem[]>('/api/payments')
    const part: OpenItemsPart = {
      id: p.id, name: p.name, ledger, openMonths, claims: await get<TenantClaims>('/api/tenant-claims'), settlements: (await get<SettlementClaims>('/api/settlement-claims')).claims,
      plans: await get<InstallmentPlanView[]>('/api/installment-plans'), tenancies: await get<Tenancy[]>('/api/tenancies'), units: new Map(),
      rentRecorded: rentRecorded(payments), rentMissing: rentMissingIn(ledger, payments),
      deadlineDays: p.paymentDeadlineDays ?? settings.paymentDeadlineDays ?? null, archivedOn: null, ownedFrom: null, rentElsewhere: p.rentElsewhereFrom !== undefined,
    }
    const report = openItemsView([part], EMPTY_REPORT_FILTER, 'none', false, LEDGER_TODAY)
    const res = await fetch(`${s.base}/api/v1/properties/${p.id}/open-items`, { headers: { authorization: `Bearer ${key}` } })
    const { accounts, rentPaymentsRecorded, rentPaymentsMissing } = (await res.json()) as { accounts: Account[]; rentPaymentsRecorded: boolean; rentPaymentsMissing: boolean }
    expect([rentPaymentsRecorded, rentPaymentsMissing]).toEqual([part.rentRecorded, part.rentMissing])
    const sorted = <T extends { id: string }>(list: T[]): T[] => list.sort((a, b) => (a.id < b.id ? -1 : 1))
    expect(sorted(accounts.map((a) => ({ id: a.tenancyId, due: a.dueCents, notDue: a.notDueCents, credit: a.creditCents, since: a.dueSince })))).toEqual(sorted(report.people.map((x) => ({ id: x.tenancyId, due: x.due, notDue: x.sums.notDue, credit: x.sums.credit, since: oldest(report.items, x.tenancyId) }))))
    seen += accounts.length
  }
  // Das umgezogene Mietverhältnis steht zweimal: mit der Nachzahlung beim alten, mit der Miete beim neuen Objekt
  expect(seen).toBe(9)
}, 60_000)
