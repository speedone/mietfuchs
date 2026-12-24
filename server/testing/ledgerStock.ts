// Ein Bestand für Mietkonto, offene Posten, Raten und Kautionen über die Schnittstelle (#1244), mit dem Stand 20.02.2026.
// Benutzt vom Vergleich mit den internen Routen und vom Vergleich mit dem Bericht „Offene Posten“ (client/).
import type { InstallmentOptions, Property, Tenancy, Unit } from '../../shared/types.ts'
import { eq } from 'drizzle-orm'
import { tenancies } from '../src/db/schema.ts'
import { inDatabase, type Server } from './api.ts'

export const LEDGER_TODAY = '2026-02-20'

// Ein Mietverhältnis in einer Wohnung eines anderen Objekts, obwohl eine Abrechnung des alten es nennt: Seit #1290 lehnt der
// Server den Wechsel ab, in Altbeständen gibt es ihn. Deshalb unmittelbar in der Datenbank.
export const moveTenancyInStock = (s: Pick<Server, 'dataDir'>, tenancyId: string, unitId: string): Promise<void> =>
  inDatabase(s, async (db) => { await db.update(tenancies).set({ unitId }).where(eq(tenancies.id, tenancyId)) })

export async function ledgerStock(s: Server) {
  const post = async <T>(url: string, body: unknown): Promise<T> => {
    const res = await fetch(`${s.base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`${url}: ${res.status} ${(await res.text()).slice(0, 1500)}`)
    return await res.json() as T
  }
  const first = (await s.api<Property[]>('/api/properties'))[0]
  if (!first) throw new Error('ohne Objekt')
  const second = await post<Property>('/api/properties', { name: 'Gartenweg 3', kind: 'etw' })
  const tenant = async (property: Property, name: string, start: string, end: string | null, more: object = {}): Promise<string> => {
    const unit = await post<Unit>(`/api/units?property=${property.id}`, { propertyId: property.id, name: `Wohnung ${name}`, areaM2: 50, participates: true })
    return (await post<Tenancy>(`/api/tenancies?property=${property.id}`, {
      unitId: unit.id, tenantName: name, persons: 1, start, end,
      prepayments: [{ from: start.slice(0, 7), monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 80000 }], ...more,
    })).id
  }
  const pay = (tenancyId: string, date: string, amountCents: number, more: object = {}) => post('/api/payments', { tenancyId, date, amountCents, kind: 'rent', note: 'Überweisung', ...more })
  const months = (from: string, count: number): string[] => Array.from({ length: count }, (_, k) => {
    const at = Number(from.slice(0, 4)) * 12 + Number(from.slice(5)) - 1 + k
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`
  })

  // Im Rückstand: November in Raten (die erste überfällig), Dezember nur zum Teil, Februar ganz offen
  const late = await tenant(first, 'Rosa Rückstand', '2025-10-01', null, { depositCents: 240000, depositStatus: 'offen' })
  await pay(late, '2025-10-02', 95000, { designatedMonth: '2025-10' })
  await pay(late, '2025-12-02', 30000, { designatedMonth: '2025-12' })
  await pay(late, '2026-01-02', 95000, { designatedMonth: '2026-01' })
  // Pünktlich mit Guthaben aus der Abrechnung; daneben eine Pauschale, deren Februar fehlt
  const even = await tenant(first, 'Paul Pünktlich', '2025-01-01', null, { depositCents: 90000, baseRents: [{ from: '2025-01', monthlyCents: 75000 }], prepayments: [{ from: '2025-01', monthlyCents: 20000 }] })
  for (const m of months('2025-01', 14)) await pay(even, `${m}-02`, 95000, { designatedMonth: m })
  const flat = await tenant(first, 'Petra Pauschal', '2025-01-01', null, { costModel: 'flatRate', prepayments: [], flatRates: [{ from: '2025-01', monthlyCents: 12000 }] })
  for (const m of months('2025-01', 13)) await pay(flat, `${m}-02`, 92000, { designatedMonth: m })
  // Ausgezogen, zu viel gezahlt, mit Schaden und nicht abgerechneter Kaution
  const gone = await tenant(first, 'Anton Ausgezogen', '2025-01-01', '2026-01-31', { depositCents: 240000 })
  for (const m of months('2025-01', 13)) await pay(gone, `${m}-02`, 95000, { designatedMonth: m })
  await pay(gone, '2026-01-20', 5000)
  // Dort führt ein anderes Programm die Mieten
  const away = await tenant(second, 'Erna Extern', '2025-01-01', null)
  await s.api(`/api/properties/${second.id}`, { method: 'PUT', body: JSON.stringify({ rentElsewhere: true, confirmRentElsewhere: true }) })
  // Nie eine Mietzahlung erfasst
  const third = await post<Property>('/api/properties', { name: 'Ahornweg 5', kind: 'etw' })
  const blind = await tenant(third, 'Olaf Ohne', '2025-01-01', null)

  for (const [date, kind, amountCents, more] of [['2025-01-02', 'received', 240000, {}], ['2025-12-31', 'interest', 1500, {}], ['2026-02-05', 'applied', 4000, { purpose: 'damage' }], ['2026-02-06', 'refunded', 100000, {}]] as const) {
    await post('/api/deposit-entries', { tenancyId: gone, date, kind, amountCents, note: 'Notiz zur Kaution', ...more })
  }
  await post('/api/deposit-entries', { tenancyId: even, date: '2025-01-02', kind: 'received', amountCents: 30000 })

  const claim = (tenancyId: string, kind: string, date: string, amountCents: number, reason: string) => post<{ id: string }>('/api/tenant-claims', { tenancyId, kind, date, amountCents, reason, taxable: false })
  const damage = await claim(gone, 'damage', '2026-02-01', 20000, 'Tür der Familie Ausgezogen')
  await pay(gone, '2026-02-10', 5000, { kind: 'tenantClaim', designatedClaim: `forderung:${damage.id}` })
  const key = await claim(even, 'key', '2026-01-15', 9000, 'Schlüssel verloren')
  await claim(away, 'other', '2026-03-05', 7000, 'Sperrmüll')
  await post(`/api/installment-plans?property=${first.id}`, { tenancyId: even, subject: 'claim', designation: `forderung:${key.id}`, agreedOn: '2026-02-01', rates: [{ dueOn: '2026-02-10', cents: 3000 }, { dueOn: '2026-03-10', cents: 6000 }], acceleration: true })
  const { months: open } = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${late}&property=${first.id}`)
  await post(`/api/installment-plans?property=${first.id}`, { tenancyId: late, subject: 'arrears', agreedOn: '2026-02-01', months: open.filter((m) => m.month === '2025-11'), rates: [{ dueOn: '2026-02-10', cents: 40000 }, { dueOn: '2026-03-16', cents: 55000 }] })

  // Eine versandte Abrechnung mit Nachzahlung und Guthaben, im zweiten Objekt eine nicht versandte
  for (const [property, amountCents, sentAt] of [[first, 900000, '2026-02-12'], [second, 300000, null]] as const) {
    await post(`/api/costitems?property=${property.id}`, { propertyId: property.id, year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents, key: 'area' })
    const url = `${s.base}/api/settlement/2025/close?property=${property.id}`
    const send = (body: object) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const body = sentAt === null ? {} : { sentAt }
    let res = await send(body)
    if (res.status === 409) {
      // Nicht ganz gezahlte Vorauszahlungen: angesetzt wird das Gezahlte, der offene Teil läuft nur noch über die Abrechnung
      const asked = await res.json() as { prepaymentToken?: string, prepaymentArrears?: { tenancyId: string }[] }
      res = await send({ ...body, prepaymentChoice: { token: asked.prepaymentToken, choices: Object.fromEntries((asked.prepaymentArrears ?? []).map((t) => [t.tenancyId, 'paid'])) } })
    }
    if (res.status !== 201) throw new Error(`Abschluss: ${res.status} ${(await res.text()).slice(0, 1500)}`)
  }
  // Umgezogen: Die Abrechnung bleibt beim alten Objekt, das Mietverhältnis gehört zum neuen. Ihre Nachzahlung ist in Raten
  const fourth = await post<Property>('/api/properties', { name: 'Umzugsweg 7', kind: 'etw' })
  const moved = await tenant(fourth, 'Uwe Umzug', '2025-01-01', null)
  await post(`/api/costitems?property=${fourth.id}`, { propertyId: fourth.id, year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
  await post(`/api/settlement/2025/close?property=${fourth.id}`, { sentAt: '2026-01-05' })
  const target = await post<Unit>(`/api/units?property=${third.id}`, { propertyId: third.id, name: 'Neue Wohnung', areaM2: 50, participates: true })
  await moveTenancyInStock(s, moved, target.id)
  // Im Vorjahr ausgezogen, danach ging noch eine Miete ein (#1288)
  const fifth = await post<Property>('/api/properties', { name: 'Auszugsgasse 1', kind: 'etw' })
  const former = await tenant(fifth, 'Frieda Früher', '2025-01-01', '2025-04-30', { prepayments: [], baseRents: [{ from: '2025-01', monthlyCents: 59000 }] })
  for (const m of months('2025-01', 5)) await pay(former, `${m}-02`, 59000)
  return { fifth, former, fourth, moved, first, second, third, late, even, flat, gone, away, blind }
}
