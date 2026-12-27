// Der Generator der Zufallsabläufe für die Invariante des Rücksprungs (#318, Schritt 4; invariant-ruecksprung.test.ts).
// Jeder Schritt geht über die echten Routen. Ein Schritt darf scheitern (eine Schreibprüfung lehnt ab, etwa in einem
// abgeschlossenen Zeitraum); dann entsteht keine Gruppe, und der Ablauf geht weiter.
//
// **Abdeckung**: Jede Route mit Satz (journalRoutes.ts) steht in `routes` eines Schritts oder mit Grund in
// `UNCOVERED_ROUTES`. Der Test prüft beides am Ende eines Laufs gegen die Routen, die wirklich eine Gruppe ergeben
// haben (sie stehen im Verlauf). Die Ausnahmeliste soll nur kürzer werden (`UNCOVERED_MAX`).
import { bearer, createKey } from './apiV1.ts'
import fs from 'node:fs'
import path from 'node:path'
import { type Server, uploadBelegFile } from './api.ts'
import { openPriceYear } from './openPrice.ts'
import { allowsSpread, spreadRestQuestions } from '../../shared/spread.ts'
import type { CostItem, Property } from '../../shared/types.ts'
import { costItemMark, isBulkKey } from '../../shared/costBulk.ts'

export type Rng = () => number

// Fester Startwert, damit ein roter Lauf sich wiederholen lässt (mulberry32).
export function rngOf(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const P = 'objekt-1'
const Q = `?property=${P}`

type Row = { id: string, [key: string]: unknown }
export type Ctx = {
  s: Server
  rng: Rng
  units: Row[]
  tenancies: Row[]
  meters: Row[]
  readings: Row[]
  payments: Row[]
  costItems: Row[]
  plants: Row[]
  deliveries: Row[]
  refunds: Row[]
  uploads: string[]
  properties: Row[]
}

const send = async (s: Server, method: string, url: string, body?: unknown): Promise<Response> =>
  fetch(`${s.base}${url}`, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
const json = async <T>(res: Response): Promise<T | null> => (res.ok ? ((await res.json()) as T) : null)
const get = async <T>(s: Server, url: string, fallback: T): Promise<T> => (await json<T>(await send(s, 'GET', url))) ?? fallback

// Einlesen aus einer Tabelle (#695): Vorschau, dann mit ihrer Marke einlesen. Scheitert die Vorschau oder ist sie nicht
// bereit, scheitert der Lauf mit Ansage, statt dass die Routen still nichts mehr üben.
let tableTurn = 0
// Der schreibende Zugang je Server; er steht nicht im Bestand und übersteht deshalb jeden Rücksprung
const writingKeys = new WeakMap<Server, string>()
async function writingKey(s: Server): Promise<string> {
  const key = writingKeys.get(s) ?? (await createKey(s, { name: 'Generator', permissions: ['writeReadings', 'addReceipts'] })).key
  writingKeys.set(s, key)
  return key
}
async function sent(res: Response): Promise<void> {
  if (res.status !== 201) throw new Error(`Schnittstelle: ${res.status} ${await res.text()}`)
}
async function importTable(s: Server, kind: 'readings' | 'tenancies' | 'contractors' | 'costs' | 'payments' | 'units', csv: string): Promise<void> {
  const form = (fields: Record<string, string>): FormData => {
    const fd = new FormData()
    fd.append('table', new Blob([csv], { type: 'text/csv' }), 'tabelle.csv')
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    return fd
  }
  const planned = await fetch(`${s.base}/api/import/${kind}/plan${Q}`, { method: 'POST', body: form({}) })
  const plan = await json<{ ready: boolean, token: string }>(planned)
  if (!plan?.ready) throw new Error(`Tabelle einlesen (${kind}): Vorschau nicht bereit: ${JSON.stringify(plan)}`)
  const done = await fetch(`${s.base}/api/import/${kind}${Q}`, { method: 'POST', body: form({ token: plan.token }) })
  if (!done.ok) throw new Error(`Tabelle einlesen (${kind}): HTTP ${done.status}: ${await done.text()}`)
}

const RENT_ANSWERS =['agreed', 'partial', 'withdrawn', 'refused'] as const
let rentAnswerTurn = 0
// Zähler der Schritte zu den Texten der Mieterhöhung (#793), statt `ctx.rng`.
let rentTextTurn = 0
let rentPropertyTextTurn = 0
let demandTextTurn = 0
let demandPropertyTextTurn = 0
let documentTurn = 0
let installmentTurn = 0
let claimTurn = 0
// Tage der Ratenvereinbarung im Generator (#988), fest wie der Tag der Mietzahlung davor.
const INSTALLMENT_AGREED_ON = '2025-06-15'
const INSTALLMENT_DUE_ON = '2025-07-01'
let folderTurn = 0
let archiveTurn = 0
let intakeTurn = 0
let equipmentTurn = 0
let reminderTurn = 0
let viewTurn = 0
let workTurn = 0
let damageTurn = 0
// Räumt offene Verlangen eines Mietverhältnisses weg (Entwurf löschen, versandtes ablehnen) und setzt freie Miete mit
// einer Staffel ab Mietbeginn, damit eine Mieterhöhung angelegt werden kann.
async function rentIncreaseReady(ctx: Ctx, t: Row & { start: string }): Promise<void> {
  const listed = await get<(Row & { token: string; status: string; kind: string })[]>(ctx.s, `/api/tenancies/${t.id}/rent-increases`, [])
  for (const x of listed) {
    if (x.status === 'draft') await send(ctx.s, 'DELETE', `/api/rent-increases/${x.id}`, { token: x.token })
    else if (x.status === 'sent' && x.kind === 'comparison') await send(ctx.s, 'POST', `/api/rent-increases/${x.id}/status`, { status: 'refused', decidedOn: String(x.receivedOn), token: x.token })
  }
  await send(ctx.s, 'PUT', `/api/tenancies/${t.id}`, { rentKind: 'free', rentIncreaseExcluded: false, baseRents: [{ from: t.start.slice(0, 7), monthlyCents: 50000 }] })
}
// Ein Entwurf einer Mieterhöhung am ersten laufenden Mietverhältnis (Schritte oben), oder `null`. Ohne `ctx.rng` (siehe oben).
async function rentIncreaseDraft(ctx: Ctx): Promise<(Row & { token: string; createdOn: string }) | null> {
  const t = ctx.tenancies.find((x) => x.end == null && typeof x.start === 'string')
  if (!t || typeof t.start !== 'string') return null
  await rentIncreaseReady(ctx, { ...t, start: t.start })
  const request = { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, comparisonCentsPerM2: 2000, rentCap: 'yes' }
  const plan = await json<{ token: string }>(await send(ctx.s, 'POST', `/api/tenancies/${t.id}/rent-increase/plan`, request))
  if (!plan) return null
  const letter = { justification: 'database', database: { name: 'Mietdatenbank Musterstadt', date: '2026-01-15' }, qualifiedSurvey: 'no', recipientName: String(t.tenantName), allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' }
  // Ein Bestand ohne Namen des Vermieters gehört dazu (der Entwurf entsteht dann mit Warnung der Oberfläche). Nach dem
  // Aufräumen oben und mit frischer Marke gibt es keinen Grund für eine Ablehnung: Scheitert das Anlegen, scheitert der
  // Lauf mit Ansage, statt dass die Schritte der Mieterhöhung still nichts mehr üben.
  const created = await send(ctx.s, 'POST', `/api/tenancies/${t.id}/rent-increases`, { request, letter, token: plan.token })
  if (!created.ok) throw new Error(`Mieterhöhung: Entwurf nicht angelegt (HTTP ${created.status}): ${await created.text()}`)
  return json(created)
}

export async function refresh(ctx: Ctx): Promise<void> {
  const { s } = ctx
  ctx.units = await get<Row[]>(s, `/api/units${Q}`, [])
  ctx.tenancies = await get<Row[]>(s, `/api/tenancies${Q}`, [])
  ctx.meters = await get<Row[]>(s, `/api/meters${Q}`, [])
  ctx.readings = await get<Row[]>(s, `/api/readings${Q}`, [])
  ctx.payments = await get<Row[]>(s, `/api/payments${Q}`, [])
  ctx.costItems = await get<Row[]>(s, `/api/costItems${Q}`, [])
  ctx.plants = await get<Row[]>(s, `/api/heating-plants${Q}`, [])
  ctx.deliveries = []
  for (const p of ctx.plants) ctx.deliveries.push(...(await get<Row[]>(s, `/api/heating-plants/${p.id}/deliveries`, [])))
  ctx.refunds = await get<Row[]>(s, `/api/co2-refunds${Q}`, [])
  const uploads = await get<{ file: string }[]>(s, '/api/uploads', [])
  ctx.uploads = uploads.map((u) => u.file)
  ctx.properties = await get<Row[]>(s, '/api/properties', [])
}

// Rechnungen wie aus „Kostenposition anlegen“, umlagefähig und mit einem der drei Schlüssel; fehlen welche, legt der Schritt
// sie an (#1012), ohne `ctx.rng`, damit die übrigen Schritte dieselben Zufallszahlen bekommen. Die Positionen der Heizung, des Betriebsstroms und der Abschlüsse brauchen spätere Schritte.
const ownBill = (c: Row) => typeof c.description === 'string' && c.description.startsWith('Rechnung ') && c.category !== 'Nicht umlagefähig'
  && typeof c.key === 'string' && isBulkKey(c.key) && !c.operatingPower && !c.operatingPowerItemId && !c.sourceId
async function ownBills(ctx: Ctx, least: number): Promise<Row[]> {
  for (let n = ctx.costItems.filter(ownBill).length; n < least; n++) {
    await send(ctx.s, 'POST', '/api/costItems', { propertyId: P, period: '2025-01', category: 'Müllabfuhr', description: `Rechnung Sammel ${n}`, amountCents: 30000 + n * 100, key: 'area' })
  }
  ctx.costItems = await get<Row[]>(ctx.s, `/api/costItems${Q}`, [])
  return ctx.costItems.filter(ownBill)
}
const pick = <T>(rng: Rng, list: readonly T[]): T | undefined => (list.length === 0 ? undefined : list[Math.floor(rng() * list.length)])
const int = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1))
const day = (rng: Rng, year = 2025) => `${year}-${String(int(rng, 1, 12)).padStart(2, '0')}-${String(int(rng, 1, 28)).padStart(2, '0')}`
const word = (rng: Rng) => pick(rng, ['Nord', 'Süd', 'Ost', 'West', 'Mitte', 'Garten', 'Dach', 'Keller']) ?? 'Mitte'

// `unchanged`: Der Schritt speichert, was schon dasteht, und soll dann keinen Eintrag ergeben und den Bestand nicht ändern,
// auch keine `rowid` (#494). Der Test verlangt, dass jeder solche Schritt das in den Läufen wirklich mindestens einmal tut.
// `fixedOnly`: nur im festen Teil eines Laufs, nie im zufälligen Vorrat (siehe den Schritt der Dokumente).
export type Step = { name: string, routes: string[], unchanged?: true, fixedOnly?: true, run: (ctx: Ctx) => Promise<unknown> }

const heatingSelf = { period: '2025-01', heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'combined', capture: 'heatMeter', dhwHeatMeter: true, totalHeatMeter: false }
const ownPlant = (ctx: Ctx) => ctx.plants.find((p) => p.method === 'self' && p.endsOn === null)
// Der Schlüssel der Heizperiode 2025 nach dem Rhythmus der Anlage (ohne eigenen: Kalenderjahr).
const periodOf = (p: Row) => `2025-${String(typeof p.periodStartMonth === 'number' ? p.periodStartMonth : 1).padStart(2, '0')}`
const livePlant = (ctx: Ctx, energy?: string) => ctx.plants.find((p) => p.endsOn === null && (energy === undefined || p.energy === energy))

export const STEPS: readonly Step[] = [
  { name: 'Wohnung anlegen', routes: ['POST /api/units'], run: ({ s, rng }) => send(s, 'POST', '/api/units', { propertyId: P, name: `${word(rng)} ${int(rng, 1, 99)}`, areaM2: int(rng, 20, 120), participates: rng() < 0.85, selfUsed: false }) },
  { name: 'Wohnung ändern', routes: ['PUT /api/units/:id'], run: async (ctx) => { const u = pick(ctx.rng, ctx.units); if (u) await send(ctx.s, 'PUT', `/api/units/${u.id}`, { areaM2: int(ctx.rng, 20, 120), notes: word(ctx.rng) }) } },
  {
    // #1156: Begriffe an zwei Wohnungen, umbenannt, zusammengeführt, gelöscht. Ohne Zufall und `fixedOnly`, damit die Folge
    // der übrigen Schritte dieselbe bleibt.
    name: 'Merkmale eintragen, umbenennen, zusammenführen, löschen', fixedOnly: true, routes: ['PUT /api/units/:id', 'POST /api/unit-features/rename', 'POST /api/unit-features/delete'],
    run: async ({ s, units }) => {
      for (const [i, u] of units.slice(0, 2).entries()) await send(s, 'PUT', `/api/units/${u.id}`, { features: i === 0 ? ['Balkon', 'Keller', 'Dusche'] : ['Balkon'] })
      await send(s, 'POST', '/api/unit-features/rename', { from: 'Balkon', to: 'Loggia' })
      await send(s, 'POST', '/api/unit-features/rename', { from: 'Loggia', to: 'Keller', merge: true })
      await send(s, 'POST', '/api/unit-features/delete', { name: 'Dusche' })
    },
  },
  { name: 'Wohnung löschen', routes: ['DELETE /api/units/:id'], run: async (ctx) => { const u = pick(ctx.rng, ctx.units); if (u && ctx.units.length > 2) await send(ctx.s, 'DELETE', `/api/units/${u.id}`) } },
  {
    name: 'Wohnung anlegen und gleich wieder löschen', routes: ['POST /api/units', 'DELETE /api/units/:id'],
    run: async ({ s, rng }) => {
      const u = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: `Abstellraum ${word(rng)}`, areaM2: 0, participates: false, selfUsed: false }))
      if (u) await send(s, 'DELETE', `/api/units/${u.id}`)
    },
  },
  {
    name: 'Mietverhältnis anlegen', routes: ['POST /api/tenancies'],
    run: async (ctx) => {
      const u = pick(ctx.rng, ctx.units)
      if (u) await send(ctx.s, 'POST', '/api/tenancies', { unitId: u.id, tenantName: `Mieter ${word(ctx.rng)}`, persons: int(ctx.rng, 1, 4), start: day(ctx.rng, 2024), prepayments: [{ from: '2024-01', monthlyCents: int(ctx.rng, 50, 300) * 100 }] })
    },
  },
  // „An Angehörige vermietet“ (#96 PR 2) wird mitgesetzt und zurückgenommen, abgeleitet aus der Personenzahl: Ein
  // weiterer Zug aus `rng` verschöbe alle folgenden Abläufe, und die Abdeckung der Routen hängt an ihnen.
  { name: 'Mietverhältnis ändern', routes: ['PUT /api/tenancies/:id'], run: async (ctx) => {
    const t = pick(ctx.rng, ctx.tenancies)
    if (!t) return
    const phone = `0${int(ctx.rng, 1000, 9999)}`
    const persons = int(ctx.rng, 1, 4)
    const relative = persons === 1 ? { relative: true } : persons === 2 ? { relative: false } : {}
    await send(ctx.s, 'PUT', `/api/tenancies/${t.id}`, { phone, persons, ...relative })
  } },
  { name: 'Mietverhältnis löschen', routes: ['DELETE /api/tenancies/:id'], run: async (ctx) => { const t = pick(ctx.rng, ctx.tenancies); if (t && ctx.rng() < 0.5) await send(ctx.s, 'DELETE', `/api/tenancies/${t.id}`) } },
  {
    name: 'Mieterwechsel', routes: ['POST /api/tenancies/:id/change'],
    run: async (ctx) => {
      const t = pick(ctx.rng, ctx.tenancies.filter((x) => x.end === null))
      if (!t) return
      const meters = ctx.meters.filter((m) => m.unitId === t.unitId)
      await send(ctx.s, 'POST', `/api/tenancies/${t.id}/change`, {
        end: '2025-06-30', readings: meters.map((m) => ({ meterId: m.id, value: int(ctx.rng, 50, 90) })), newTenancy: { tenantName: `Nachmieter ${word(ctx.rng)}`, persons: 1, start: '2025-07-01' },
      })
    },
  },
  {
    name: 'Zähler anlegen', routes: ['POST /api/meters'],
    run: async (ctx) => { const u = pick(ctx.rng, ctx.units); await send(ctx.s, 'POST', '/api/meters', { propertyId: P, name: `Wasser ${word(ctx.rng)}`, unitId: u?.id ?? null, type: 'kaltwasser', unit: 'm³' }) },
  },
  { name: 'Zähler ändern', routes: ['PUT /api/meters/:id'], run: async (ctx) => { const m = pick(ctx.rng, ctx.meters); if (m) await send(ctx.s, 'PUT', `/api/meters/${m.id}`, { name: `Zähler ${word(ctx.rng)}` }) } },
  { name: 'Zähler löschen', routes: ['DELETE /api/meters/:id'], run: async (ctx) => { const m = pick(ctx.rng, ctx.meters); if (m && ctx.rng() < 0.4) await send(ctx.s, 'DELETE', `/api/meters/${m.id}`) } },
  {
    name: 'Ablesung anlegen', routes: ['POST /api/readings'],
    // Gelegentlich zwei am selben Tag: Die Reihenfolge (rowid) entscheidet dann über den Verbrauch.
    run: async (ctx) => { const m = pick(ctx.rng, ctx.meters); if (m) await send(ctx.s, 'POST', '/api/readings', { meterId: m.id, date: ctx.rng() < 0.3 ? '2025-01-01' : day(ctx.rng), value: int(ctx.rng, 1, 100) }) },
  },
  { name: 'Ablesung ändern', routes: ['PUT /api/readings/:id'], run: async (ctx) => { const r = pick(ctx.rng, ctx.readings); if (r) await send(ctx.s, 'PUT', `/api/readings/${r.id}`, { value: int(ctx.rng, 1, 100) }) } },
  { name: 'Ablesung löschen', routes: ['DELETE /api/readings/:id'], run: async (ctx) => { const r = pick(ctx.rng, ctx.readings); if (r) await send(ctx.s, 'DELETE', `/api/readings/${r.id}`) } },
  { name: 'Zahlung anlegen', routes: ['POST /api/payments'], run: async (ctx) => { const t = pick(ctx.rng, ctx.tenancies); if (t) await send(ctx.s, 'POST', '/api/payments', { tenancyId: t.id, date: day(ctx.rng), amountCents: int(ctx.rng, 100, 900) * 100 }) } },
  // Der Monat laut Verwendungszweck (#281) wird mitgesetzt und geleert: der Monat des Beginns liegt immer im
  // Mietverhältnis; eine Zahlung aus der Abrechnung lehnt ihn ab (400), das ist dann eben keine Änderung.
  { name: 'Zahlung ändern', routes: ['PUT /api/payments/:id'], run: async (ctx) => {
    const p = pick(ctx.rng, ctx.payments)
    if (!p) return
    const t = ctx.tenancies.find((x) => x.id === p.tenancyId)
    const start = typeof t?.start === 'string' ? t.start.slice(0, 7) : null
    const choice = int(ctx.rng, 0, 2)
    const month = choice === 0 && start !== null ? { designatedMonth: start } : choice === 1 ? { designatedMonth: null } : {}
    await send(ctx.s, 'PUT', `/api/payments/${p.id}`, { amountCents: int(ctx.rng, 100, 900) * 100, ...month })
  } },
  { name: 'Zahlung löschen', routes: ['DELETE /api/payments/:id'], run: async (ctx) => { const p = pick(ctx.rng, ctx.payments); if (p) await send(ctx.s, 'DELETE', `/api/payments/${p.id}`) } },
  // #608: Vorschau, dann Anlegen mit ihrer Marke; ein Mietverhältnis oder alle, bis zu einem Monat 2025.
  {
    name: 'Monate als bezahlt erfassen', routes: ['POST /api/rentledger/:year/mark-paid'],
    run: async (ctx) => {
      const t = pick(ctx.rng, ctx.tenancies)
      if (!t) return
      const tenancyIds = ctx.rng() < 0.5 ? [t.id] : ctx.tenancies.map((x) => x.id)
      const through = `2025-${String(int(ctx.rng, 1, 12)).padStart(2, '0')}`
      const plan = await json<{ token: string }>(await send(ctx.s, 'POST', `/api/rentledger/2025/mark-paid/plan${Q}`, { tenancyIds, through }))
      if (plan) await send(ctx.s, 'POST', `/api/rentledger/2025/mark-paid${Q}`, { tenancyIds, through, token: plan.token })
    },
  },
  {
    name: 'Kostenposition anlegen', routes: ['POST /api/costItems'],
    run: ({ s, rng }) => send(s, 'POST', '/api/costItems', {
      propertyId: P, period: '2025-01', category: pick(rng, ['Grundsteuer', 'Müllabfuhr', 'Hauswart', 'Wasser/Abwasser', 'Nicht umlagefähig']), description: `Rechnung ${word(rng)}`, amountCents: int(rng, 50, 2000) * 100, key: pick(rng, ['area', 'units', 'persons']),
    }),
  },
  // Die Verteilung nach § 82b EStDV (#262) wird mitgesetzt und geleert, bestätigt, aber nur an einer Position, die sie
  // erlaubt (`allowsSpread` mit dem neuen Betrag): Sonst lehnte der Server ab (400), und die Änderung des Betrags fiele
  // mit weg (Durchsicht K-a).
  { name: 'Kostenposition ändern', routes: ['PUT /api/costItems/:id'], run: async (ctx) => {
    const c = pick(ctx.rng, ctx.costItems)
    if (!c) return
    // Der neue Betrag liegt immer über 0. An einer Position, die nicht verteilt werden kann, wird nichts weiter aus `rng`
    // gezogen: Die Abläufe der festen Startwerte bleiben dort wie vor #262.
    const spreadable = typeof c.category === 'string' && allowsSpread({ category: c.category, amountCents: 1, operatingPower: c.operatingPower === 'deduction' ? 'deduction' : undefined })
    const choice = spreadable ? int(ctx.rng, 0, 2) : 2
    const spread = choice === 0 ? { spreadYears: int(ctx.rng, 2, 5), confirmSpread: true } : choice === 1 ? { spreadYears: null, confirmSpread: true } : {}
    await send(ctx.s, 'PUT', `/api/costItems/${c.id}`, { amountCents: int(ctx.rng, 50, 2000) * 100, ...spread })
  } },
  // Umsatzsteuer nachtragen (#316, S1-4.3): die ersten beiden Positionen, Steuer höchstens der Betrag (sonst 400 für
  // alle). Zieht nichts aus `rng`, damit die Abläufe der festen Startwerte gleich bleiben.
  { name: 'Umsatzsteuer nachtragen', routes: ['PUT /api/cost-items/input-vat'], run: async (ctx) => {
    const chosen = ctx.costItems.filter((c) => typeof c.amountCents === 'number' && c.amountCents >= 0).slice(0, 2)
    if (chosen.length === 0) return
    await send(ctx.s, 'PUT', `/api/cost-items/input-vat${Q}`, { items: chosen.map((c, i) => ({ id: c.id, inputVatCents: Math.round(Number(c.amountCents) * 19 / 119), inputVatByRate: null, invoiceDate: i === 0 ? '2025-03-01' : null })) })
  } },
  // #1012: mehrere Positionen gemeinsam (`ownBills`). Nur im festen Teil, ohne Zufallszahlen: Im Vorrat verschöben sie die
  // Auswahl der übrigen Schritte, und eine Route mit Zufallsbedingung fiele aus der Abdeckung.
  { name: 'Kostenpositionen gemeinsam umschlüsseln', routes: ['POST /api/costItems', 'PUT /api/cost-items/bulk'], fixedOnly: true, run: async (ctx) => {
    const chosen = (await ownBills(ctx, 2)).filter((c) => c.category !== 'Nicht umlagefähig').slice(0, 3)
    if (chosen.length < 2) throw new Error('Generator: keine zwei Rechnungen zum Umschlüsseln')
    await send(ctx.s, 'PUT', `/api/cost-items/bulk${Q}`, { items: chosen.map((c) => ({ id: c.id, mark: costItemMark(c) })), change: { key: chosen[0]?.key === 'persons' ? 'units' : 'persons' } })
  } },
  { name: 'Kostenpositionen gemeinsam löschen', routes: ['POST /api/costItems', 'POST /api/cost-items/delete'], fixedOnly: true, run: async (ctx) => {
    const chosen = (await ownBills(ctx, 2)).slice(-2)
    await send(ctx.s, 'POST', `/api/cost-items/delete${Q}`, { items: chosen.map((c) => ({ id: c.id, mark: costItemMark(c) })) })
  } },
  { name: 'Kostenposition löschen', routes: ['DELETE /api/costItems/:id'], run: async (ctx) => { const c = pick(ctx.rng, ctx.costItems); if (c) await send(ctx.s, 'DELETE', `/api/costItems/${c.id}`) } },
  { name: 'Einstellungen ändern', routes: ['PUT /api/settings'], run: ({ s, rng }) => send(s, 'PUT', '/api/settings', { landlordName: `Vermieter ${word(rng)}`, paymentDeadlineDays: int(rng, 14, 30) }) },
  { name: 'KI-Übermittlung bestätigen', routes: ['POST /api/ai/consent'], run: ({ s }) => send(s, 'POST', '/api/ai/consent', { slot: 'text' }) },
  { name: 'KI-Bestätigung zurücknehmen', routes: ['DELETE /api/ai/consent/:slot'], run: ({ s }) => send(s, 'DELETE', '/api/ai/consent/text') },
  {
    name: 'Objekt anlegen, ändern, löschen', routes: ['POST /api/properties', 'PUT /api/properties/:id', 'DELETE /api/properties/:id'],
    run: async ({ s, rng }) => {
      const created = await json<Row>(await send(s, 'POST', '/api/properties', { name: `Haus ${word(rng)}` }))
      if (!created) return
      await send(s, 'PUT', `/api/properties/${created.id}`, { name: `Haus ${word(rng)} neu` })
      if (rng() < 0.7) await send(s, 'DELETE', `/api/properties/${created.id}`)
    },
  },
  // Mit den Kopfangaben der Anlage V (#96 PR 2), gesetzt und geleert; abgeleitet aus der Hausnummer, ohne weiteren Zug
  // aus `rng` (siehe „Mietverhältnis ändern“). Ebenso das Jahr des vorzeitigen Endes nach § 82b Abs. 2 EStDV (#262).
  {
    // #1148: ein Darlehen mit allem, was daran hängt; ein zweites wird samt Beleg gelöscht. Ohne Zufall und `fixedOnly`.
    name: 'Darlehen anlegen, ändern, löschen', fixedOnly: true,
    routes: ['POST /api/loans', 'PUT /api/loans/:id', 'DELETE /api/loans/:id', 'PUT /api/loans/:id/years/:year', 'DELETE /api/loans/:id/years/:year', 'POST /api/loans/:id/repayments',
      'PUT /api/loans/:id/repayments/:repaymentId', 'DELETE /api/loans/:id/repayments/:repaymentId', 'POST /api/loans/:id/files', 'DELETE /api/loans/:id/files/:file', 'PUT /api/costItems/:id/financing', 'DELETE /api/costItems/:id/financing'],
    run: async ({ s, units }) => {
      for (const keep of [true, false]) {
        const loan = await json<Row>(await send(s, 'POST', `/api/loans${Q}`, { label: keep ? 'Kauf' : 'Umbau', amountCents: 10_000_000 }))
        if (!loan) throw new Error('Generator: kein Darlehen')
        const at = (rest = '') => `/api/loans/${loan.id}${rest}${Q}`
        await send(s, 'PUT', at(), { paidOutOn: '2022-12-01', firstPaymentOn: '2023-01-31', terms: [{ validFrom: null, fixedUntil: '2030-06-30' }], splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: units[0]?.id ?? null, amountCents: 4_000_000 }] }] })
        for (const year of [2023, 2024]) await send(s, 'PUT', at(`/years/${year}`), { interestCents: 200_000, balanceCents: 9_000_000 })
        await send(s, 'PUT', at('/years/2024'), { principalCents: 300_000 })
        await send(s, 'DELETE', at('/years/2023'))
        for (const date of ['2024-05-02', '2024-06-03']) await send(s, 'POST', at('/repayments'), { kind: 'extra', date, amountCents: 50_000 })
        const [first, second] = ((await json<Row[]>(await send(s, 'GET', `/api/loans${Q}`)))?.find((l) => l.id === loan.id)?.repayments ?? []) as Row[]
        await send(s, 'PUT', at(`/repayments/${first?.id}`), { kind: 'grant' })
        const next = await json<Row>(await send(s, 'POST', `/api/loans${Q}`, { label: 'Umschuldung' }))
        await send(s, 'POST', at('/repayments'), { kind: 'payoff', date: '2024-07-01', amountCents: 100_000, newLoanId: next?.id })
        await send(s, 'DELETE', `/api/loans/${next?.id}${Q}`)
        await send(s, 'DELETE', at(`/repayments/${second?.id}`))
        for (const name of ['auszug', 'vertrag']) {
          const file = await uploadBelegFile(s, `%PDF-1.4\n${name} ${loan.id}`, `${name}.pdf`)
          await send(s, 'POST', at('/files'), { file, year: name === 'auszug' ? 2024 : null })
          if (name === 'vertrag') await send(s, 'DELETE', at(`/files/${file}`))
        }
        // Zuordnung zur Finanzierung, mit dem Auszug als Beleg; die zweite Position fällt mit dem gelöschten Darlehen zurück
        const statement = ((await json<Row[]>(await send(s, 'GET', `/api/loans${Q}`)))?.find((l) => l.id === loan.id)?.files as Row[] | undefined)?.[0]?.file
        const item = await json<Row>(await send(s, 'POST', `/api/costItems${Q}`, { period: '2024-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 200_000, key: 'area' }))
        if (!item) throw new Error('Generator: keine Zinsposition')
        const financing = `/api/costItems/${item.id}/financing${Q}`
        await send(s, 'PUT', financing, { decision: 'interest', loanId: loan.id, statementFile: statement })
        if (keep) {
          await send(s, 'PUT', financing, { decision: 'other', loanId: loan.id })
          await send(s, 'DELETE', financing)
          await send(s, 'PUT', financing, { decision: 'none', loanId: null })
        }
        if (!keep) await send(s, 'DELETE', at())
      }
    },
  },
  { name: 'Objekt ändern', routes: ['PUT /api/properties/:id'], run: async ({ s, rng }) => {
    const n = int(rng, 1, 40)
    const header = n % 3 === 0
      ? { groundTaxFileNumber: `2141/${100 + n}/45678`, ownershipTransferOn: `20${10 + n}-07-01`, completedOn: `19${50 + n}-11-30` }
      : n % 3 === 1 ? { groundTaxFileNumber: null, ownershipTransferOn: null, completedOn: null } : {}
    // Bestätigt wird nur, wenn die Rückfrage etwas meldet (Durchsicht K4); sonst muss der Server ohne Bestätigung speichern.
    const rest = n % 2 === 0 ? null : 2025 + (n % 6)
    const before = (await get<Property[]>(s, '/api/properties', [])).find((p) => p.id === P)?.spreadRestYear ?? null
    const items = await get<CostItem[]>(s, `/api/costItems${Q}`, [])
    const asks = spreadRestQuestions(before, rest, items.filter((c) => c.spreadYears != null)).length > 0
    const res = await send(s, 'PUT', `/api/properties/${P}`, { name: `Lindenweg ${n}`, ...header, spreadRestYear: rest, ...(asks ? { confirmSpread: true } : {}) })
    if (!asks && res.status !== 200) throw new Error(`Objekt ändern ohne Rückfrage: ${res.status} ${await res.clone().text()}`)
    return res
  } },
  {
    name: 'Abrechnungszeitraum ändern', routes: ['PUT /api/properties/:id/period'],
    run: async ({ s, rng }) => {
      const rules = rng() < 0.5 ? { startMonth: 1, changes: ['2025-05'] } : { startMonth: 1, changes: [] }
      const preview = await json<{ token: string }>(await send(s, 'POST', `/api/properties/${P}/period/preview`, { rules }))
      if (preview) await send(s, 'PUT', `/api/properties/${P}/period`, { rules, answers: { understood: true, token: preview.token } })
    },
  },
  { name: 'Rechtswert eintragen', routes: ['PUT /api/law-overrides/:paramId/:year'], run: ({ s, rng }) => send(s, 'PUT', `/api/law-overrides/co2.price/${openPriceYear}`, { value: int(rng, 55, 70), source: 'UBA' }) },
  { name: 'Rechtswert entfernen', routes: ['DELETE /api/law-overrides/:paramId/:year'], run: ({ s }) => send(s, 'DELETE', `/api/law-overrides/co2.price/${openPriceYear}`) },
  { name: 'Texte des Anschreibens', routes: ['PUT /api/letter-texts'], run: ({ s, rng }) => {
      // #947, #1038: Vorgaben der Anpassung oder Termine aus dem gezogenen Wort, ohne weitere Ziehung (sonst verschöbe sich der Lauf)
      const w = word(rng)
      return send(s, 'PUT', '/api/letter-texts', { texts: { greeting: `Viele Grüße aus dem ${w}` }, ...(w.length % 2 === 0 ? { adjustRules: { raiseMinCents: w.length % 3 === 0 ? null : w.length * 100, lower: w.length % 4 !== 0 } } : { letterDates: { creditDays: w.length % 3 === 0 ? null : w.length, adjustFromMonths: (w.length % 12) + 1 } }) })
    } },
  { name: 'Texte des Anschreibens am Objekt', routes: ['PUT /api/properties/:id/letter-texts'], run: ({ s, rng }) => {
      // #947, #1038: ohne eigenen Text nimmt das Objekt Vorgaben und Termine weg, mit eigenem setzt es welche (ohne weitere Ziehung)
      const closing = rng() < 0.5 ? null : `Danke, {Name}. ${word(rng)}`
      return send(s, 'PUT', `/api/properties/${P}/letter-texts`, { texts: { closing }, adjustRules: closing === null ? { stepCents: null, raise: null } : { stepCents: 500, raise: closing.length % 2 === 0 }, letterDates: closing === null ? { debitDays: null } : { debitDays: 14 + (closing.length % 20) } })
    } },
  // Texte des Schreibens zur Mieterhöhung (#793). Wie die Dokumente ohne Zug aus `ctx.rng` und nur im festen Teil
  // (`fixedOnly`): Ein neuer Schritt im zufälligen Vorrat verschöbe die Folge aller übrigen und damit, welche Routen die
  // festen Startwerte erreichen. Jeder zweite Aufruf nimmt die Zeile wieder weg.
  {
    name: 'Texte des Schreibens zur Mieterhöhung', routes: ['PUT /api/rent-letter-texts/:kind'], fixedOnly: true,
    run: ({ s }) => send(s, 'PUT', `/api/rent-letter-texts/${rentTextTurn % 4 < 2 ? 'comparison' : 'index'}`, { texts: { greeting: rentTextTurn++ % 2 === 1 ? null : `Viele Grüße (${rentTextTurn})` } }),
  },
  {
    name: 'Texte des Schreibens zur Mieterhöhung am Objekt', routes: ['PUT /api/properties/:id/rent-letter-texts/:kind'], fixedOnly: true,
    run: ({ s }) => send(s, 'PUT', `/api/properties/${P}/rent-letter-texts/${rentPropertyTextTurn % 4 < 2 ? 'comparison' : 'index'}`, { texts: { intro: rentPropertyTextTurn++ % 2 === 1 ? null : `Wie besprochen, {Mieter}. (${rentPropertyTextTurn})` } }),
  },
  {
    name: 'Texte der Zahlungserinnerung', routes: ['PUT /api/demand-letter-texts/:kind'], fixedOnly: true,
    run: ({ s }) => send(s, 'PUT', `/api/demand-letter-texts/${demandTextTurn % 4 < 2 ? 'rentReminder' : 'claimStatement'}`, { texts: { greeting: demandTextTurn++ % 2 === 1 ? null : `Viele Grüße (${demandTextTurn})` } }),
  },
  {
    name: 'Texte der Zahlungserinnerung am Objekt', routes: ['PUT /api/properties/:id/demand-letter-texts/:kind'], fixedOnly: true,
    run: ({ s }) => send(s, 'PUT', `/api/properties/${P}/demand-letter-texts/settlementReminder`, { texts: { intro: demandPropertyTextTurn++ % 2 === 1 ? null : `Wie besprochen, {Mieter}. (${demandPropertyTextTurn})` } }),
  },
  {
    // #1013: manchmal mit gewählter Aufrechnung (Zeile in tenancy_letter_offsets), damit der Rücksprung sie mitnimmt;
    // entschieden am Wort, nicht mit einem weiteren Zufallswert, damit die festen Startwerte dieselben Schritte treffen.
    name: 'Anschreiben an einen Mieter', routes: ['PUT /api/settlement/:period/letters/:tenancyId'],
    run: async (ctx) => { const t = pick(ctx.rng, ctx.tenancies); if (t) { const w = word(ctx.rng); await send(ctx.s, 'PUT', `/api/settlement/2025-01/letters/${t.id}${Q}`, { texts: { greeting: `Bis bald, ${w}` }, ...(w.length % 3 === 0 ? { offset: true, offsetBenefitsConfirmed: true } : {}) }) } },
  },
  {
    name: 'Fehlende Zwischenablesung beantworten und entfernen', routes: ['PUT /api/units/:id/interim-gaps/:date', 'DELETE /api/units/:id/interim-gaps/:date'],
    run: async (ctx) => {
      const u = pick(ctx.rng, ctx.units)
      if (!u) return
      await send(ctx.s, 'PUT', `/api/units/${u.id}/interim-gaps/2025-06-30`, { status: 'missed', reason: '' })
      if (ctx.rng() < 0.5) await send(ctx.s, 'DELETE', `/api/units/${u.id}/interim-gaps/2025-06-30`)
    },
  },
  // Unverändert erneut gespeichert (#494): Die Route löscht die Zeilen und fügt sie neu ein. Ohne Änderung entsteht kein
  // Eintrag, und die Zeilen behalten ihre `rowid`; sonst scheiterte ein späterer Rücksprung über ein Löschen in derselben
  // Tabelle. Die erste Wohnung bzw. das älteste Mietverhältnis, damit dahinter Zeilen mit höherer `rowid` stehen.
  {
    name: 'Fehlende Zwischenablesung unverändert erneut beantworten', routes: ['PUT /api/units/:id/interim-gaps/:date'], unchanged: true,
    run: async (ctx) => { const u = ctx.units[0]; if (u) await send(ctx.s, 'PUT', `/api/units/${u.id}/interim-gaps/2025-06-30`, { status: 'missed', reason: '' }) },
  },
  {
    name: 'Mietverhältnis unverändert speichern', routes: ['PUT /api/tenancies/:id'], unchanged: true,
    run: async (ctx) => { const t = ctx.tenancies[0]; if (t) await send(ctx.s, 'PUT', `/api/tenancies/${t.id}`, { prepayments: t.prepayments }) },
  },
  // ---------- Heizung ----------
  // Eine Linie je Objekt: zuerst eine Ölheizung mit Messdienst (Vorrat, CO₂, eigene Heizperiode), nach dem Kesseltausch eine
  // Gasheizung, die selbst abrechnet (Schätzung, Warmwasser).
  { name: 'Heizanlage anlegen', routes: ['POST /api/heating-plants'], run: ({ s }) => send(s, 'POST', '/api/heating-plants', { propertyId: P, energy: 'oil', method: 'service' }) },
  { name: 'Heizanlage ändern', routes: ['PUT /api/heating-plants/:id'], run: async (ctx) => { const p = pick(ctx.rng, ctx.plants); if (p) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}`, { devicesRemote: pick(ctx.rng, ['all', 'none']) }) } },
  // Ab der zweiten Anlage immer, sonst selten: Die Abdeckung hinge sonst am Zufall des Laufs (#262 verschob die Abläufe).
  { name: 'Heizanlage entfernen', routes: ['DELETE /api/heating-plants/:id'], run: async (ctx) => { const p = pick(ctx.rng, ctx.plants); if (p && (ctx.plants.length > 1 || ctx.rng() < 0.3)) await send(ctx.s, 'DELETE', `/api/heating-plants/${p.id}`) } },
  { name: 'Eigene Heizkostenabrechnung einrichten', routes: ['PUT /api/heating-plants/:id/self'], run: async (ctx) => { const p = ctx.plants.find((x) => x.method === 'manual' && x.endsOn === null); if (p) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/self`, { ...heatingSelf, period: periodOf(p) }) } },
  {
    name: 'Schätzung nach § 9a speichern', routes: ['PUT /api/heating-plants/:id/periods/:period/estimates/:unitId/:part'],
    run: async (ctx) => {
      const p = ownPlant(ctx)
      const u = pick(ctx.rng, ctx.units)
      if (!p || !u) return
      const value = int(ctx.rng, 1000, 9000)
      // Einen Stellplatz versorgt die Anlage nicht; dann die nächste Einheit, sonst hinge die Abdeckung am Zufall
      for (const x of [u, ...ctx.units.filter((y) => y.id !== u.id)]) {
        const res = await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/estimates/${x.id}/heat`, { value, method: 'buildingAverage', reason: 'Zähler defekt', confirmed: true, cause: 'deviceFailure' })
        if (res.ok) return
      }
    },
  },
  {
    name: 'Schätzung nach § 9a entfernen', routes: ['DELETE /api/heating-plants/:id/periods/:period/estimates/:unitId/:part'],
    run: async (ctx) => {
      const p = ownPlant(ctx)
      if (!p) return
      for (const u of ctx.units) {
        const res = await send(ctx.s, 'DELETE', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/estimates/${u.id}/heat`)
        if (res.ok && (await res.json() as { removed?: boolean }).removed !== false) return
      }
    },
  },
  { name: 'Warmwasser angeben', routes: ['PUT /api/heating-plants/:id/periods/:period/hot-water'], run: async (ctx) => { const p = ownPlant(ctx); if (p) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/hot-water`, { dhwMethod: 'volumeFormula', dhwVolumeM3: int(ctx.rng, 50, 150), dhwTempC: 60 }) } },
  {
    name: 'CO₂-Angaben speichern', routes: ['PUT /api/heating-plants/:id/periods/:period/co2'],
    run: async (ctx) => {
      const p = ctx.plants.find((x) => x.method === 'service' && x.endsOn === null)
      if (p) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/co2`, { method: 'serviceDeducted', serviceUsersTotalCents: int(ctx.rng, 500, 2000) * 100, serviceLandlordCents: 500, serviceUnitsCount: 1 })
    },
  },
  { name: 'CO₂-Angaben entfernen', routes: ['DELETE /api/heating-plants/:id/periods/:period/co2'], run: async (ctx) => { const p = ctx.plants.find((x) => x.method === 'service' && x.endsOn === null); if (p) await send(ctx.s, 'DELETE', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/co2`) } },
  {
    name: 'Lieferung anlegen', routes: ['POST /api/heating-plants/:id/deliveries'],
    run: async (ctx) => {
      const p = livePlant(ctx)
      if (!p) return
      const oil = p.energy === 'oil' ? { deliveredAt: '2025-03-15', quantity: int(ctx.rng, 1000, 3000), quantityUnit: 'l' } : {}
      await send(ctx.s, 'POST', `/api/heating-plants/${p.id}/deliveries`, { label: `Lieferung ${word(ctx.rng)}`, invoiceFrom: '2025-07-01', invoiceTo: '2025-12-31', emissionsKg: int(ctx.rng, 1000, 6000), ...oil })
    },
  },
  // Ohne Lieferung legt der Schritt eine an der laufenden Anlage an: Sonst hinge die Abdeckung der Route daran, ob die
  // Zufallsfolge zuvor eine Lieferung stehen lässt (gefunden bei #695, als zwei neue Schritte die Folge verschoben).
  {
    name: 'Lieferung ändern', routes: ['POST /api/heating-plants/:id/deliveries', 'PUT /api/fuel-deliveries/:id'],
    run: async (ctx) => {
      const p = livePlant(ctx)
      const d = pick(ctx.rng, ctx.deliveries) ?? (p ? await json<Row>(await send(ctx.s, 'POST', `/api/heating-plants/${p.id}/deliveries`, { label: 'Lieferung Nachtrag', invoiceFrom: '2025-07-01', invoiceTo: '2025-12-31', emissionsKg: 2000, ...(p.energy === 'oil' ? { deliveredAt: '2025-03-15', quantity: 1500, quantityUnit: 'l' } : {}) })) : null)
      if (d) await send(ctx.s, 'PUT', `/api/fuel-deliveries/${d.id}`, { label: `Lieferung ${word(ctx.rng)}` })
    },
  },
  { name: 'Lieferung löschen', routes: ['DELETE /api/fuel-deliveries/:id'], run: async (ctx) => { const d = pick(ctx.rng, ctx.deliveries); if (d) await send(ctx.s, 'DELETE', `/api/fuel-deliveries/${d.id}`) } },
  {
    name: 'Brennstoffvorrat speichern', routes: ['PUT /api/heating-plants/:id/periods/:period/stock'],
    run: async (ctx) => {
      const p = livePlant(ctx, 'oil')
      if (p) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/stock`, { stockUnit: 'l', openingQuantity: int(ctx.rng, 500, 2000), openingCostCents: 95000, openingEmissionsKg: 2676.3, openingCo2Cents: 0, openingInvoicedBefore2023: true, closingQuantity: int(ctx.rng, 0, 400) })
    },
  },
  { name: 'Brennstoffvorrat entfernen', routes: ['DELETE /api/heating-plants/:id/periods/:period/stock'], run: async (ctx) => { const p = livePlant(ctx, 'oil'); if (p) await send(ctx.s, 'DELETE', `/api/heating-plants/${p.id}/periods/${periodOf(p)}/stock`) } },
  {
    name: 'Heizperiode der Anlage umstellen', routes: ['PUT /api/heating-plants/:id/period'],
    run: async (ctx) => {
      const p = ctx.plants.find((x) => x.method === 'service' && x.endsOn === null)
      if (!p) return
      const rules = { startMonth: p.periodStartMonth === 5 ? 1 : 5, changes: [] }
      const preview = await json<{ token: string }>(await send(ctx.s, 'POST', `/api/heating-plants/${p.id}/period/preview`, { rules }))
      if (preview) await send(ctx.s, 'PUT', `/api/heating-plants/${p.id}/period`, { rules, answers: { understood: true, token: preview.token } })
    },
  },
  {
    name: 'Kesseltausch', routes: ['POST /api/heating-plants/:id/replace'],
    run: async (ctx) => { const p = livePlant(ctx); if (p) await send(ctx.s, 'POST', `/api/heating-plants/${p.id}/replace`, { date: '2025-07-01', energy: 'gas', method: 'manual', name: `Neu ${word(ctx.rng)}`, previousName: `Alt ${word(ctx.rng)}` }) },
  },
  {
    name: 'CO₂-Erstattung anlegen, ändern, löschen', routes: ['POST /api/co2-refunds', 'PUT /api/co2-refunds/:id', 'DELETE /api/co2-refunds/:id'],
    run: async (ctx) => {
      const t = pick(ctx.rng, ctx.tenancies)
      if (!t) return
      await send(ctx.s, 'PUT', `/api/tenancies/${t.id}`, { heatingModel: 'selfSupply' })
      const created = await json<Row>(await send(ctx.s, 'POST', '/api/co2-refunds', { tenancyId: t.id, supplierBilledAt: '2025-01-20', claimedAt: '2025-03-01', amountCents: int(ctx.rng, 50, 300) * 100, settlePeriod: '2025-01' }))
      if (!created) return
      await send(ctx.s, 'PUT', `/api/co2-refunds/${created.id}`, { amountCents: int(ctx.rng, 50, 300) * 100 })
      if (ctx.rng() < 0.5) await send(ctx.s, 'DELETE', `/api/co2-refunds/${created.id}`)
    },
  },
  {
    name: 'Kautionsbuchung anlegen, ändern, löschen', routes: ['POST /api/deposit-entries', 'PUT /api/deposit-entries/:id', 'DELETE /api/deposit-entries/:id'],
    run: async (ctx) => {
      const t = pick(ctx.rng, ctx.tenancies)
      if (!t) return
      const created = await json<Row>(await send(ctx.s, 'POST', '/api/deposit-entries', { tenancyId: t.id, date: day(ctx.rng), kind: 'received', amountCents: int(ctx.rng, 500, 2400) * 100 }))
      if (!created) return
      await send(ctx.s, 'PUT', `/api/deposit-entries/${created.id}`, { amountCents: int(ctx.rng, 500, 2400) * 100, note: word(ctx.rng) })
      if (ctx.rng() < 0.5) await send(ctx.s, 'DELETE', `/api/deposit-entries/${created.id}`)
    },
  },
  // Dokumentenablage (#802): eine Notiz (ohne Datei; das Ablegen mit Datei nimmt dieselbe Route, die Dateien und den
  // Papierkorb prüft api-dokumente.test.ts). Ohne Zug aus `ctx.rng` und nur im festen Teil der Läufe (`fixedOnly`): Ein
  // weiterer Zug oder ein größerer Vorrat verschöbe alle folgenden Abläufe, und die Abdeckung der Routen hängt an ihnen.
  {
    name: 'Dokument ablegen, ändern, löschen', routes: ['POST /api/documents', 'PUT /api/documents/:id', 'DELETE /api/documents/:id'], fixedOnly: true,
    run: async (ctx) => {
      const t = ctx.tenancies[0]
      if (!t) return
      documentTurn += 1
      const created = await json<Row>(await send(ctx.s, 'POST', '/api/documents', { kind: 'notiz', tenancyId: t.id, date: '2025-03-01', title: `Absprache ${documentTurn}`, text: 'Fenster zieht' }))
      if (!created) return
      await send(ctx.s, 'PUT', `/api/documents/${created.id}`, { text: 'Fenster getauscht' })
      if (documentTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/documents/${created.id}`)
    },
  },
  // Ratenvereinbarung (#988) über einen Mietrückstand: eine Mietzahlung, dann das erste Mietverhältnis mit offenem Monat,
  // eine Rate über den Betrag
  // des ältesten offenen Monats, dann Notiz und Verfallklausel ändern, jedes zweite Mal löschen. Ohne Zug aus `ctx.rng`, nur
  // im festen Teil (`fixedOnly`).
  {
    name: 'Ratenvereinbarung anlegen, ändern, löschen', routes: ['POST /api/payments', 'POST /api/installment-plans', 'PUT /api/installment-plans/:id', 'DELETE /api/installment-plans/:id'], fixedOnly: true,
    run: async (ctx) => {
      installmentTurn += 1
      // Eine Mietzahlung, damit das Mietkonto geführt wird und offene Monate kennt.
      const first = ctx.tenancies.find((x) => x.end === null || x.end === undefined)
      if (first) await send(ctx.s, 'POST', '/api/payments', { tenancyId: first.id, date: '2025-01-03', amountCents: 1000, kind: 'rent' })
      for (const t of ctx.tenancies) {
        const q = `?property=${String(ctx.units.find((u) => u.id === t.unitId)?.propertyId ?? P)}`
        const options = await get<{ months: { month: string, cents: number }[] }>(ctx.s, `/api/installment-plans/options${q}&tenancyId=${String(t.id)}`, { months: [] })
        const month = options.months[0]
        if (!month) continue
        // Feste Tage statt der Uhr: Derselbe Startwert schickt so in jedem Lauf dieselben Rümpfe. Welche Monate offen sind,
        // sagt der Server; der Tag der Vereinbarung prüft er nur gegen die Raten.
        const created = await json<Row>(await send(ctx.s, 'POST', `/api/installment-plans${q}`, { tenancyId: t.id, subject: 'arrears', agreedOn: INSTALLMENT_AGREED_ON, months: [month], rates: [{ dueOn: INSTALLMENT_DUE_ON, cents: month.cents }] }))
        if (!created) return
        await send(ctx.s, 'PUT', `/api/installment-plans/${String(created.id)}${q}`, { note: `Absprache ${installmentTurn}`, acceleration: true })
        if (installmentTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/installment-plans/${String(created.id)}${q}`)
        return
      }
    },
  },
  // Sonstige Forderung (#900): ein Schaden über einen festen Betrag am ersten Mietverhältnis, eine Zahlung darauf, Grund
  // und Steuer ändern; jedes zweite Mal Zahlung und Forderung wieder löschen. Ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Forderung anlegen, bezahlen, ändern, löschen', routes: ['PUT /api/claim-numbers', 'POST /api/tenant-claims', 'PUT /api/tenant-claims/:id', 'DELETE /api/tenant-claims/:id', 'POST /api/payments', 'DELETE /api/payments/:id'], fixedOnly: true,
    run: async (ctx) => {
      claimTurn += 1
      const t = ctx.tenancies[0]
      if (!t) return
      const q = `?property=${String(ctx.units.find((u) => u.id === t.unitId)?.propertyId ?? P)}`
      const created = await json<Row>(await send(ctx.s, 'POST', `/api/tenant-claims${q}`, { tenancyId: t.id, kind: 'damage', date: '2025-03-10', amountCents: 12000 + claimTurn, reason: `Brandfleck ${claimTurn}` }))
      if (!created) return
      const paid = await json<Row>(await send(ctx.s, 'POST', '/api/payments', { tenancyId: t.id, date: '2025-04-01', amountCents: 5000, kind: 'tenantClaim', designatedClaim: `forderung:${String(created.id)}` }))
      await send(ctx.s, 'PUT', `/api/tenant-claims/${String(created.id)}${q}`, { reason: `Brandfleck ${claimTurn}, Wohnzimmer`, taxable: false, number: `F-${claimTurn}` })
      await send(ctx.s, 'PUT', `/api/claim-numbers${q}`, { tenancyId: t.id, numbers: [{ designation: `forderung:${String(created.id)}`, number: claimTurn % 3 === 0 ? null : `N-${claimTurn}`, previous: `F-${claimTurn}` }] })
      if (claimTurn % 2 === 0) {
        if (paid) await send(ctx.s, 'DELETE', `/api/payments/${String(paid.id)}`)
        await send(ctx.s, 'DELETE', `/api/tenant-claims/${String(created.id)}${q}`)
      }
    },
  },
  // Schreiben zur Freigabe der Kaution (#899): ein beendetes Mietverhältnis bekommt die Form verpfändetes Sparbuch, der
  // Versand wird vermerkt (legt einen Eintrag „von Mietfuchs“ in den Unterlagen an). Wie die Dokumente ohne Zug aus
  // `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Kaution: Schreiben zur Freigabe vermerken', routes: ['PUT /api/tenancies/:id', 'POST /api/tenancies/:id/deposit-release'], fixedOnly: true,
    run: async (ctx) => {
      const t = ctx.tenancies.find((x) => typeof x.end === 'string' && x.end <= '2025-12-31')
      if (!t) return
      await send(ctx.s, 'PUT', `/api/tenancies/${t.id}`, { depositForm: 'pledged' })
      await send(ctx.s, 'POST', `/api/tenancies/${t.id}/deposit-release`)
    },
  },
  // Eigene Ordner der Unterlagen (#802): Ordner am Mietverhältnis, Unterordner, eine Notiz hinein, den Ordner mit
  // Rückfrage an die Wohnung verschieben, umbenennen, den Unterordner löschen; dazu ein Beleg an einer Position in einen
  // Ordner des Hauses. Wie die Dokumente ohne Zug aus `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Ordner der Unterlagen anlegen, verschieben, löschen',
    routes: ['POST /api/document-folders', 'PUT /api/document-folders/:id', 'DELETE /api/document-folders/:id', 'PUT /api/documents/:id/place', 'PUT /api/uploads/:file/place'],
    fixedOnly: true,
    run: async (ctx) => {
      const t = ctx.tenancies[0]
      const u = ctx.units.find((x) => x.id === t?.unitId)
      if (!t || !u) return
      folderTurn += 1
      const top = await json<Row>(await send(ctx.s, 'POST', '/api/document-folders', { name: `Schriftverkehr ${folderTurn}`, anchor: { tenancyId: t.id } }))
      if (!top) return
      const sub = await json<Row>(await send(ctx.s, 'POST', '/api/document-folders', { name: 'Mängel', parentFolderId: top.id }))
      const note = await json<Row>(await send(ctx.s, 'POST', '/api/documents', { kind: 'notiz', tenancyId: t.id, date: '2025-04-01', title: `Mangel ${folderTurn}`, text: 'Tür klemmt' }))
      if (note && sub) await send(ctx.s, 'PUT', `/api/documents/${note.id}/place`, { folderId: sub.id })
      await send(ctx.s, 'PUT', `/api/document-folders/${top.id}?confirm=1`, { parentFolderId: null, anchor: { unitId: u.id } })
      await send(ctx.s, 'PUT', `/api/document-folders/${top.id}`, { name: `Wohnung ${folderTurn}` })
      if (sub) await send(ctx.s, 'DELETE', `/api/document-folders/${sub.id}`)
      const fd = new FormData()
      fd.append('file', new Blob([`%PDF-1.4\n%Ordner ${folderTurn}\n`], { type: 'application/pdf' }), `ordner-${folderTurn}.pdf`)
      const uploaded = await json<{ file: string }>(await fetch(`${ctx.s.base}/api/upload`, { method: 'POST', body: fd }))
      if (!uploaded) return
      await send(ctx.s, 'POST', `/api/costItems${Q}`, { period: '2025-01', category: 'Versicherung', description: `Police ${folderTurn}`, amountCents: 12000, key: 'area', invoiceFile: uploaded.file })
      const house = await json<Row>(await send(ctx.s, 'POST', '/api/document-folders', { name: `Versicherung ${folderTurn}`, anchor: { propertyId: String(u.propertyId) } }))
      if (house) await send(ctx.s, 'PUT', `/api/uploads/${uploaded.file}/place`, { folderId: house.id })
    },
  },
  // Objekte archivieren (#802, PR 3): ein eigenes Objekt archivieren und jedes zweite Mal wiederherstellen; das Objekt der
  // übrigen Schritte bleibt im Alltag. Wie die Dokumente ohne Zug aus `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Objekt archivieren und wiederherstellen', routes: ['PUT /api/properties/:id/archive'], fixedOnly: true,
    run: async (ctx) => {
      archiveTurn += 1
      const created = await json<Row>(await send(ctx.s, 'POST', '/api/properties', { name: `Verkauftes Haus ${archiveTurn}` }))
      if (!created) return
      await send(ctx.s, 'PUT', `/api/properties/${created.id}/archive`, { archivedOn: '2025-06-30', reason: 'verkauft', saleContractOn: '2025-04-01' })
      if (archiveTurn % 2 === 0) await send(ctx.s, 'PUT', `/api/properties/${created.id}/archive`, { archivedOn: null })
    },
  },
  // Eingang für jede Datei (#802, PR 3): eine hochgeladene PDF als Mietvertrag zum Mietverhältnis ablegen. Ohne Zug aus
  // `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Beleg aus dem Eingang als Dokument ablegen', routes: ['POST /api/uploads/:file/as-document'], fixedOnly: true,
    run: async (ctx) => {
      const t = ctx.tenancies[0]
      if (!t) return
      intakeTurn += 1
      const fd = new FormData()
      fd.append('file', new Blob([`%PDF-1.4\n%Vertrag ${intakeTurn}\n`], { type: 'application/pdf' }), `vertrag-${intakeTurn}.pdf`)
      const uploaded = await json<{ file: string }>(await fetch(`${ctx.s.base}/api/upload`, { method: 'POST', body: fd }))
      if (!uploaded) return
      await send(ctx.s, 'POST', `/api/uploads/${encodeURIComponent(uploaded.file)}/as-document`, { kind: 'mietvertrag', date: '2024-12-15', title: `Mietvertrag ${intakeTurn}`, tenancyId: t.id })
    },
  },
  // Umstieg brutto erfasster Staffeln (#316, S1-4.4): ein Laden mit Option ab März, Beträge brutto, dann der bestätigte
  // Umstieg; danach wieder gelöscht. Ohne Zug aus `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Beträge auf netto umstellen', routes: ['PUT /api/tenancies/:id/vat-convert'], fixedOnly: true,
    run: async (ctx) => {
      const unit = await json<Row>(await send(ctx.s, 'POST', `/api/units${Q}`, { propertyId: P, name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' }))
      if (!unit) return
      const tenancy = await json<Row>(await send(ctx.s, 'POST', `/api/tenancies${Q}`, {
        unitId: unit.id, tenantName: 'Laden mit Option', persons: 1, start: '2025-01-01', end: null,
        prepayments: [{ from: '2025-01', monthlyCents: 35700 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 238000 }],
        vat: [{ from: '2025-03', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
      }))
      if (tenancy) {
        await send(ctx.s, 'PUT', `/api/tenancies/${tenancy.id}/vat-convert${Q}`, { from: '2025-03' })
        // Wieder weg, damit die folgenden Schritte (Mieterhöhung, Kaution) keinen Laden ziehen.
        await send(ctx.s, 'DELETE', `/api/tenancies/${tenancy.id}${Q}`)
      }
      await send(ctx.s, 'DELETE', `/api/units/${unit.id}${Q}`)
    },
  },
  // Ausstattung (#801): Rauchwarnmelder für eine Wohnung, ändern, erneuern, eine Küche anlegen und löschen. Wie die
  // Dokumente ohne Zug aus `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Ausstattung anlegen, ändern, erneuern, löschen',
    routes: ['POST /api/equipment/smoke-alarms', 'POST /api/equipment', 'PUT /api/equipment/:id', 'POST /api/equipment/:id/renew', 'DELETE /api/equipment/:id'],
    fixedOnly: true,
    run: async (ctx) => {
      const u = ctx.units[0]
      if (!u) return
      equipmentTurn += 1
      const smoke = await json<Row[]>(await send(ctx.s, 'POST', `/api/equipment/smoke-alarms?property=${String(u.propertyId)}`, { installedOn: '2015', units: [{ unitId: u.id, quantity: 2 }] }))
      const first = smoke?.[0]
      if (first) {
        await send(ctx.s, 'PUT', `/api/equipment/${first.id}`, { manufacturer: `Hersteller ${equipmentTurn}` })
        await send(ctx.s, 'POST', `/api/equipment/${first.id}/renew`, { installedOn: '2025-03-01', quantity: 3 })
      }
      const kitchen = await json<Row>(await send(ctx.s, 'POST', '/api/equipment', { unitId: u.id, kind: 'kitchen', condition: 'good' }))
      if (kitchen && equipmentTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/equipment/${kitchen.id}`)
    },
  },
  // Prüfungen und eigene Termine (#801, PR 4): Einstellung einer Pflicht setzen und leeren, ein Termin der Wohnung und
  // einer für alle Objekte, ändern, erledigen, löschen. Wie die Ausstattung nur im festen Teil.
  {
    name: 'Prüfung einstellen, eigene Termine anlegen, ändern, erledigen, löschen',
    routes: ['PUT /api/equipment/:id/duties/:dutyKey', 'POST /api/custom-reminders', 'PUT /api/custom-reminders/:id', 'POST /api/custom-reminders/:id/done', 'DELETE /api/custom-reminders/:id'],
    fixedOnly: true,
    run: async (ctx) => {
      const u = ctx.units[0]
      if (!u) return
      reminderTurn += 1
      const alarm = await json<Row>(await send(ctx.s, 'POST', '/api/equipment', { unitId: u.id, kind: 'smokeAlarm', quantity: 1, installedOn: '2020' }))
      if (alarm) {
        await send(ctx.s, 'PUT', `/api/equipment/${alarm.id}/duties/smokeAlarm.inspection`, { lastDoneOn: '2024-01-15' })
        if (reminderTurn % 2 === 0) await send(ctx.s, 'PUT', `/api/equipment/${alarm.id}/duties/smokeAlarm.inspection`, {})
      }
      const own = await json<Row>(await send(ctx.s, 'POST', `/api/custom-reminders?property=${String(u.propertyId)}`, { title: `Termin ${reminderTurn}`, dueOn: '2024-03-31', unitId: u.id }))
      const all = await json<Row>(await send(ctx.s, 'POST', '/api/custom-reminders', { title: 'Für alle', dueOn: '2024-01-31', repeatMonths: 1, allProperties: true }))
      if (own) {
        await send(ctx.s, 'PUT', `/api/custom-reminders/${own.id}`, { note: 'Notiz' })
        await send(ctx.s, 'POST', `/api/custom-reminders/${own.id}/done`, {})
      }
      if (all) {
        await send(ctx.s, 'POST', `/api/custom-reminders/${all.id}/done`, {})
        if (reminderTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/custom-reminders/${all.id}`)
      }
    },
  },
  // Gespeicherte Ansichten der Berichte (#1147): anlegen, umbenennen, jede zweite löschen. Nur im festen Teil wie die Ausstattung.
  {
    name: 'Ansicht eines Berichts speichern, umbenennen, löschen',
    routes: ['POST /api/report-views', 'PUT /api/report-views/:id', 'DELETE /api/report-views/:id'],
    fixedOnly: true,
    run: async (ctx) => {
      viewTurn += 1
      const settings = { v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: [] }
      const view = await json<Row>(await send(ctx.s, 'POST', '/api/report-views', { name: `Ansicht ${viewTurn}`, report: 'openItems', settings }))
      if (!view) return
      await send(ctx.s, 'PUT', `/api/report-views/${view.id}`, { name: `Umbenannt ${viewTurn}` })
      if (viewTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/report-views/${view.id}`)
    },
  },
  // Erledigte Arbeiten (#801, PR 5): eine Wartung mit Pflicht am Gerät, verknüpft mit einer Kostenposition desselben
  // Objekts, ein Dokument an der Arbeit, ändern, löschen. Nur im festen Teil wie die Ausstattung.
  {
    name: 'Arbeit eintragen, ändern, löschen',
    routes: ['POST /api/works', 'PUT /api/works/:id', 'DELETE /api/works/:id'],
    fixedOnly: true,
    run: async (ctx) => {
      const u = ctx.units[0]
      if (!u) return
      workTurn += 1
      const property = String(u.propertyId)
      const alarm = await json<Row>(await send(ctx.s, 'POST', `/api/equipment?property=${property}`, { unitId: u.id, kind: 'smokeAlarm', quantity: 1, installedOn: '2020' }))
      const cost = ctx.costItems.find((c) => c.propertyId === u.propertyId)
      const work = await json<Row>(await send(ctx.s, 'POST', `/api/works?property=${property}`, {
        equipmentId: alarm?.id ?? null, unitId: alarm ? null : u.id, kind: alarm ? 'maintenance' : 'repair', dutyKey: alarm ? 'smokeAlarm.inspection' : null,
        doneOn: '2024-02-10', contractor: `Firma ${workTurn}`, costItemIds: cost ? [cost.id] : [],
      }))
      if (!work) return
      await send(ctx.s, 'POST', `/api/documents?property=${property}`, { kind: 'notiz', date: '2024-02-10', text: 'Protokoll', workId: work.id })
      await send(ctx.s, 'PUT', `/api/works/${work.id}`, { note: 'Notiz', costItemIds: [] })
      if (workTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/works/${work.id}`)
      // Sammelerledigung (Schritt 0123): eine Prüfung für zwei Melder, dann einer abgewählt.
      const second = await json<Row>(await send(ctx.s, 'POST', `/api/equipment?property=${property}`, { unitId: u.id, kind: 'smokeAlarm', quantity: 1, installedOn: '2021' }))
      if (alarm && second) {
        const bulk = await json<Row>(await send(ctx.s, 'POST', `/api/works?property=${property}`, {
          kind: 'inspection', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: [alarm.id, second.id], doneOn: '2024-03-01',
        }))
        if (bulk && workTurn % 2 === 1) await send(ctx.s, 'PUT', `/api/works/${bulk.id}`, { dutyEquipmentIds: [second.id, alarm.id], note: 'Firma' })
      }
    },
  },
  // Schäden (#801, PR 7): ein Schaden an der Wohnung mit Mietverhältnis, eine Arbeit und ein Dokument daran, ändern bis
  // erledigt, löschen (leert die Verweise ohne Fremdschlüssel). Nur im festen Teil wie die Arbeiten.
  {
    name: 'Schaden erfassen, ändern, löschen',
    routes: ['POST /api/damages', 'PUT /api/damages/:id', 'DELETE /api/damages/:id'],
    fixedOnly: true,
    run: async (ctx) => {
      const u = ctx.units[0]
      if (!u) return
      damageTurn += 1
      const property = String(u.propertyId)
      const tenancy = ctx.tenancies.find((t) => t.unitId === u.id)
      const damage = await json<Row>(await send(ctx.s, 'POST', `/api/damages?property=${property}`, {
        unitId: u.id, tenancyId: tenancy?.id ?? null, title: `Schaden ${damageTurn}`, noticedOn: '2024-02-01', cause: 'tenant', reportedBy: 'Mieter',
      }))
      if (!damage) return
      await send(ctx.s, 'POST', `/api/works?property=${property}`, { unitId: u.id, kind: 'repair', doneOn: '2024-02-12', damageId: damage.id })
      await send(ctx.s, 'POST', `/api/documents?property=${property}`, { kind: 'notiz', date: '2024-02-01', text: 'Foto', damageId: damage.id })
      // Termin zum Schaden (#1224): Löschen des Schadens leert den Verweis, der Termin bleibt.
      await send(ctx.s, 'POST', `/api/custom-reminders?property=${property}`, { title: `Handwerker ${damageTurn}`, dueOn: '2024-02-12', unitId: u.id, damageId: damage.id })
      await send(ctx.s, 'PUT', `/api/damages/${damage.id}`, { status: 'done', doneOn: '2024-02-12', insurance: 'claimed' })
      if (damageTurn % 2 === 0) await send(ctx.s, 'DELETE', `/api/damages/${damage.id}`)
    },
  },
  // Meldungen (#893): eine Meldung, erledigt über die Arbeit (`damageDone`, eine Gruppe über Arbeit und Meldung), eine
  // zweite abgelehnt. Hin- und Rückweg der Spalte `kind` und des Stands `declined`.
  {
    name: 'Meldung erfassen, über die Arbeit erledigen, ablehnen',
    routes: ['POST /api/damages', 'PUT /api/damages/:id', 'POST /api/works'],
    fixedOnly: true,
    run: async (ctx) => {
      const u = ctx.units[0]
      if (!u) return
      const property = String(u.propertyId)
      const tenancy = ctx.tenancies.find((t) => t.unitId === u.id)
      const request = await json<Row>(await send(ctx.s, 'POST', `/api/damages?property=${property}`, {
        kind: 'request', unitId: u.id, tenancyId: tenancy?.id ?? null, title: 'Abfluss verstopft', noticedOn: '2024-03-01', reportedBy: 'Mieter',
      }))
      if (!request) return
      await send(ctx.s, 'POST', `/api/works?property=${property}`, { unitId: u.id, kind: 'repair', doneOn: '2024-03-04', damageId: request.id, damageDone: true })
      const wish = await json<Row>(await send(ctx.s, 'POST', `/api/damages?property=${property}`, { kind: 'request', unitId: u.id, title: 'Nachschlüssel', noticedOn: '2024-03-02' }))
      if (wish) await send(ctx.s, 'PUT', `/api/damages/${wish.id}`, { status: 'declined' })
    },
  },
  {
    name: 'Mietzahlung als Kaution umbuchen', routes: ['POST /api/deposit-entries/from-payment/:paymentId'],
    run: async (ctx) => {
      const t = pick(ctx.rng, ctx.tenancies)
      if (!t) return
      const created = await json<Row>(await send(ctx.s, 'POST', '/api/payments', { tenancyId: t.id, date: day(ctx.rng), amountCents: int(ctx.rng, 500, 2400) * 100 }))
      if (created) await send(ctx.s, 'POST', `/api/deposit-entries/from-payment/${created.id}`)
    },
  },
  // ---------- Mieterhöhung (#191, PR 3) ----------
  // Ein laufendes Mietverhältnis bekommt Miete nach Vertrag und eine Staffel ab Mietbeginn; dann Entwurf mit der Marke des
  // Plans. Offene Verlangen von vorher räumt der Schritt zuerst weg (Entwurf löschen, versandtes zurücknehmen), sonst
  // lehnte das Anlegen ab.
  {
    name: 'Mieterhöhung: Entwurf anlegen und löschen', routes: ['POST /api/tenancies/:id/rent-increases', 'DELETE /api/rent-increases/:id'],
    run: async (ctx) => {
      const draft = await rentIncreaseDraft(ctx)
      if (draft) await send(ctx.s, 'DELETE', `/api/rent-increases/${draft.id}`, { token: draft.token })
    },
  },
  // #1044: Mieterhöhung für mehrere Wohnungen, alle Entwürfe in einem Schritt. Zwei laufende Mietverhältnisse in Wohnungen
  // (keine Zimmer), vorbereitet wie oben; angehakt, was die Rechnung zulässt. Danach wieder gelöscht, damit die übrigen
  // Schritte der Mieterhöhung frei anlegen können.
  {
    name: 'Mieterhöhung für mehrere Wohnungen: Entwürfe in einem Schritt', routes: ['POST /api/rent-increase-group', 'DELETE /api/rent-increases/:id', 'POST /api/rent-increase-rounds', 'PUT /api/rent-increase-rounds/:id', 'POST /api/rent-increase-rounds/:id/letters', 'DELETE /api/rent-increase-rounds/:id'],
    run: async (ctx) => {
      const flats = new Set(ctx.units.filter((u) => !u.parentUnitId).map((u) => u.id))
      const picked = ctx.tenancies.filter((x) => x.end == null && typeof x.start === 'string' && flats.has(String(x.unitId))).slice(0, 2)
      if (picked.length < 2) return
      for (const t of picked) await rentIncreaseReady(ctx, { ...t, start: String(t.start) })
      const shared = { receivedOn: null, allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCaps: { [P]: 'yes' }, comparisonCentsPerM2: 2000 }
      const members = picked.map((t) => ({ tenancyId: t.id, features: [], include: true, recipientName: String(t.tenantName) }))
      const letter = { comparables: [1, 2, 3].map((i) => ({ address: `Vergleichsweg ${i}`, location: 'EG', areaM2: 60, centsPerM2: 2000 })), allTenantsNamed: true, extraParagraph: '' }
      const plan = await json<{ members: { tenancyId: string; plan: { state: string; token: string } }[] }>(await send(ctx.s, 'POST', '/api/rent-increase-group/plan', { shared, members, letter }))
      if (!plan) return
      const chosen = members.map((m) => {
        const p = plan.members.find((x) => x.tenancyId === m.tenancyId)?.plan
        return { ...m, include: p?.state === 'possible' || p?.state === 'notYet', token: p?.token ?? null }
      })
      if (!chosen.some((m) => m.include)) return
      const letterByProperty = { [P]: { qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true } }
      const created = await send(ctx.s, 'POST', '/api/rent-increase-group', { shared, members: chosen, letter, letterByProperty })
      if (!created.ok) throw new Error(`Mieterhöhung für mehrere Wohnungen: nicht angelegt (HTTP ${created.status}): ${await created.text()}`)
      const out = await json<{ created: (Row & { token: string })[]; round: { id: string } }>(created)
      // #1154: die Runde der Gruppe umbenennen, ein Schreiben in eine zweite, zurück, auflösen
      const [one] = out?.created ?? []
      if (out && one) {
        const url = `/api/rent-increase-rounds/${out.round.id}`
        await send(ctx.s, 'PUT', url, { name: 'Runde im Test' })
        await send(ctx.s, 'POST', '/api/rent-increase-rounds', { name: 'Zweite Runde', increaseIds: [one.id] })
        if (out.created.length > 1) await send(ctx.s, 'POST', `${url}/letters`, { add: [one.id] })
        await send(ctx.s, 'DELETE', url)
      }
      for (const d of out?.created ?? []) await send(ctx.s, 'DELETE', `/api/rent-increases/${d.id}`, { token: d.token })
    },
  },
  {
    name: 'Mieterhöhung: Entwurf, Versand und Antwort', routes: ['POST /api/tenancies/:id/rent-increases', 'POST /api/rent-increases/:id/send', 'POST /api/rent-increases/:id/status', 'POST /api/rent-increases/:id/undo'],
    run: async (ctx) => {
      const draft = await rentIncreaseDraft(ctx)
      if (!draft) return
      const sent = await json<Row & { token: string }>(await send(ctx.s, 'POST', `/api/rent-increases/${draft.id}/send`, { receivedOn: draft.createdOn, token: draft.token }))
      if (!sent) return
      // Ohne `ctx.rng`, damit die Zufallsfolge der übrigen Schritte bleibt, wie sie war: die Antworten der Reihe nach.
      const status = RENT_ANSWERS[rentAnswerTurn++ % RENT_ANSWERS.length] ?? 'agreed'
      const answered = await json<Row & { token: string }>(await send(ctx.s, 'POST', `/api/rent-increases/${sent.id}/status`, { status, decidedOn: draft.createdOn, token: sent.token, agreedCents: status === 'partial' ? 52000 : null }))
      // Jede zweite Antwort wird gleich zurückgenommen (#764, ohne `ctx.rng`): einen Schritt zurück, mit der Stufe der Staffel.
      if (answered && status !== 'withdrawn' && rentAnswerTurn % 2 === 0) await send(ctx.s, 'POST', `/api/rent-increases/${answered.id}/undo`, { token: answered.token })
    },
  },
  // ---------- Kontoauszug (#188) ----------
  {
    name: 'Kontoauszug einlesen, Konto ändern, Import zurücknehmen, gemerkten Zahler entfernen',
    routes: ['POST /api/bank/import', 'PUT /api/bank/accounts/:id', 'PUT /api/bank/accounts/:id/foreign-days/:day', 'DELETE /api/bank/accounts/:id', 'DELETE /api/bank/imports/:id', 'DELETE /api/bank/refused-statements/:id', 'DELETE /api/bank/payers/:id'],
    run: async (ctx) => {
      const file = fs.readFileSync(path.join(import.meta.dirname, '..', 'test', 'fixtures', 'camt', 'kontoauszug-juni.xml'))
      const form = (fields: Record<string, string>): FormData => {
        const fd = new FormData()
        fd.append('statement', new Blob([file]), 'juni.xml')
        for (const [k, v] of Object.entries(fields)) fd.append(k, v)
        return fd
      }
      const plan = async (decisions: unknown[]) =>
        json<{ questions: { type: string, key?: string, iban?: string | null }[], token: string }>(
          await fetch(`${ctx.s.base}/api/bank/import/plan`, { method: 'POST', body: form({ decisions: JSON.stringify(decisions) }) }))
      // Jede Rückfrage beantworten: das Konto annehmen, Eingänge unbekannter Herkunft der Miete eines Mietverhältnisses
      // zuordnen oder privat nennen.
      let decisions: unknown[] = []
      for (let round = 0; round < 3; round++) {
        const preview = await plan(decisions)
        if (!preview) return
        if (preview.questions.length === 0) {
          await fetch(`${ctx.s.base}/api/bank/import`, { method: 'POST', body: form({ decisions: JSON.stringify(decisions), token: preview.token }) })
          break
        }
        decisions = [...decisions, ...preview.questions.map((q) => {
          if (q.type === 'account') return { type: 'account', iban: q.iban, accept: true }
          const t = pick(ctx.rng, ctx.tenancies)
          return t && ctx.rng() < 0.7 ? { type: 'entry', key: q.key, as: 'rent', tenancyId: t.id, rememberPayer: ctx.rng() < 0.5 } : { type: 'entry', key: q.key, as: 'private' }
        })]
      }
      const accounts = await json<{ id: string, imports: { id: string }[] }[]>(await send(ctx.s, 'GET', '/api/bank/accounts'))
      const account = accounts?.[0]
      if (!account) return
      await send(ctx.s, 'PUT', `/api/bank/accounts/${account.id}`, ctx.rng() < 0.3 ? { kind: 'rental', confirm: true } : { label: `Konto ${word(ctx.rng)}` })
      // Eine Buchung in fremder Währung (#1387, ohne `ctx.rng`): Hinweis erledigen und wieder öffnen.
      // Danach geht dieser Import wieder, sonst hielte er das Konto fest und es würde unten nie entfernt
      const abroad = (await (await fetch(`${ctx.s.base}/api/bank/accounts`)).json() as { iban: string }[])[0]
      const dollars = `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt><Id>USD</Id><CreDtTm>2025-09-01T08:00:00+02:00</CreDtTm><Acct><Id><IBAN>${abroad?.iban ?? ''}</IBAN></Id><Ccy>EUR</Ccy></Acct><Ntry><Amt Ccy="USD">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2025-08-20</Dt></BookgDt></Ntry></Rpt></BkToCstmrAcctRpt></Document>`
      const usd = (token?: string): FormData => {
        const fd = new FormData()
        fd.append('statement', new Blob([dollars]), 'dollar.xml')
        if (token) fd.append('token', token)
        return fd
      }
      const planned = await json<{ token: string }>(await fetch(`${ctx.s.base}/api/bank/import/plan`, { method: 'POST', body: usd() }))
      if (planned) await fetch(`${ctx.s.base}/api/bank/import`, { method: 'POST', body: usd(planned.token) })
      for (const done of [true, false]) await send(ctx.s, 'PUT', `/api/bank/accounts/${account.id}/foreign-days/2025-08-20`, { done })
      const now = await json<typeof accounts>(await send(ctx.s, 'GET', '/api/bank/accounts'))
      const extra = now?.find((x) => x.id === account.id)?.imports.find((i) => !account.imports.some((x) => x.id === i.id))
      if (extra) await send(ctx.s, 'DELETE', `/api/bank/imports/${extra.id}`)
      // Ein Auszug, dessen Salden nicht aufgehen (#1409, ohne `ctx.rng`): Das Konto nennt ihn, der Hinweis lässt sich erledigen
      const wrong = (token?: string): FormData => {
        const fd = new FormData()
        fd.append('statement', new Blob([file.toString('utf8').replace('2650.01', '9999.99').replaceAll('2025-06', '2025-10').replaceAll('2025-07', '2025-11')]), 'oktober.xml')
        if (token) fd.append('token', token)
        return fd
      }
      const rejected = await json<{ token: string }>(await fetch(`${ctx.s.base}/api/bank/import/plan`, { method: 'POST', body: wrong() }))
      if (rejected) await fetch(`${ctx.s.base}/api/bank/import`, { method: 'POST', body: wrong(rejected.token) })
      const noted = await json<{ id: string, refused?: { id: string }[] }[]>(await send(ctx.s, 'GET', '/api/bank/accounts'))
      const refusal = noted?.find((x) => x.id === account.id)?.refused?.[0]
      if (refusal) await send(ctx.s, 'DELETE', `/api/bank/refused-statements/${refusal.id}`)
      const last = account.imports[account.imports.length - 1]
      if (last && ctx.rng() < 0.5) {
        const removed = await send(ctx.s, 'DELETE', `/api/bank/imports/${last.id}`)
        // Hing nichts mehr am Konto, wird es entfernt (#764, ohne `ctx.rng`).
        if (removed?.ok && account.imports.length === 1) await send(ctx.s, 'DELETE', `/api/bank/accounts/${account.id}`)
      }
      const payer = pick(ctx.rng, await json<{ id: string }[]>(await send(ctx.s, 'GET', '/api/bank/payers')) ?? [])
      if (payer) await send(ctx.s, 'DELETE', `/api/bank/payers/${payer.id}`)
    },
  },
  {
    name: 'Kontoumsätze buchen, beiseitelegen, zurückholen, lösen',
    routes: ['POST /api/bank/links', 'PUT /api/bank/transactions/:id', 'DELETE /api/bank/links/:id'],
    run: async (ctx) => {
      type Tx = { id: string, openCents: number, suggestion: { tenancyId: string, target: unknown } | null, links: { id: string, created: boolean }[] }
      const open = await json<Tx[]>(await send(ctx.s, 'GET', '/api/bank/transactions?state=open')) ?? []
      const t = pick(ctx.rng, ctx.tenancies)
      const book = async (decisions: unknown[]) => {
        const preview = await json<{ token: string, problems: unknown[] }>(await send(ctx.s, 'POST', '/api/bank/links/plan', { decisions }))
        if (preview && preview.problems.length === 0) await send(ctx.s, 'POST', '/api/bank/links', { decisions, token: preview.token })
      }
      const first = open[0]
      if (first) {
        if (ctx.rng() < 0.3) {
          await book([{ transactionId: first.id, setAside: 'other' }])
          await send(ctx.s, 'PUT', `/api/bank/transactions/${first.id}`, { setAside: null })
        } else {
          const target = first.suggestion ?? (t ? { tenancyId: t.id, target: { type: 'newPayment', kind: 'rent' } } : null)
          if (target) await book([{ transactionId: first.id, parts: [{ tenancyId: target.tenancyId, amountCents: first.openCents, target: target.target }] }])
        }
      }
      const done = await json<Tx[]>(await send(ctx.s, 'GET', '/api/bank/transactions?state=done')) ?? []
      const link = pick(ctx.rng, done.flatMap((d) => d.links))
      if (link && ctx.rng() < 0.5) await send(ctx.s, 'DELETE', `/api/bank/links/${link.id}${link.created && ctx.rng() < 0.5 ? '?payment=delete' : ''}`)
    },
  },
  // ---------- Einlesen aus einer Tabelle (#695) ----------
  // Ohne `ctx.rng`: Zähler bzw. Wohnung mit eigener Kennung legt der Schritt selbst an, damit die Zeile eindeutig trifft
  // und weder Wahl noch Rückfrage entsteht. 2026 liegt in keinem Zeitraum, den die Schritte abschließen.
  {
    name: 'Zählerstände aus einer Tabelle einlesen', routes: ['POST /api/meters', 'POST /api/import/readings'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const meter = await json<Row>(await send(s, 'POST', '/api/meters', { propertyId: P, name: `Tabelle ${n}`, meterNumber: `TAB-${n}`, unitId: null, type: 'kaltwasser', unit: 'm³' }))
      if (meter) await importTable(s, 'readings', `Zählernummer;Datum;Stand\r\nTAB-${n};15.01.2026;${n}\r\n`)
    },
  },
  {
    name: 'Wohnungen aus einer Tabelle einlesen', routes: ['POST /api/import/units'],
    run: async ({ s }) => {
      const n = ++tableTurn
      await importTable(s, 'units', `Wohnung;Etage;Fläche;Art;Nutzung\r\nTabelle ${n};${n}. OG;4${n % 10},5;Wohnung;vermietet\r\nPlatz ${n};;0;Stellplatz;vermietet\r\n`)
    },
  },
  {
    name: 'Zahlungen aus einer Tabelle einlesen', routes: ['POST /api/import/payments'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: `Zahlung ${n}`, areaM2: 40, participates: true, selfUsed: false }))
      if (unit) await send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: `Zahler ${n}`, persons: 1, start: '2024-01-01', prepayments: [] })
      // Keine Miete: Nach Umzug, Übergang oder „in einem anderen Programm“ fragte die Vorschau zu Recht nach
      if (unit) await importTable(s, 'payments', `Datum;Mieter;Wohnung;Betrag;Zahlungsart\r\n05.01.2024;Zahler ${n};Zahlung ${n};900;Kaution\r\n10.02.2025;Zahler ${n};Zahlung ${n};${n},50;Abrechnung\r\n`)
    },
  },
  {
    name: 'Kosten aus einer Tabelle einlesen', routes: ['POST /api/import/costs'],
    run: async ({ s }) => {
      const n = ++tableTurn
// Mit Tagen und Rechnungsdatum, damit auch nach „Abrechnungszeitraum ändern“ keine Rückfrage entsteht
      await importTable(s, 'costs', `Zeitraum;Rechnungsdatum;Kostenart;Beschreibung;Betrag\r\n01.07.2026 - 30.06.2027;10.07.2026;Sonstige Betriebskosten;Tabelle ${n} Wartung;${n},50\r\n02.2026;10.02.2026;Sonstige Betriebskosten;Rauchmelder ${n};12\r\n`)
    },
  },
  // Stände zu einem Stichtag (#1004): ein eigener Zähler je Lauf, damit kein anderer Schritt den Tag schon belegt.
  {
    name: 'Zählerstände zu einem Stichtag erfassen', routes: ['POST /api/meters', 'POST /api/readings/on-date'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const meter = await json<Row>(await send(s, 'POST', '/api/meters', { propertyId: P, name: `Stichtag ${n}`, meterNumber: `STT-${n}`, unitId: null, type: 'kaltwasser', unit: 'm³' }))
      if (meter) await send(s, 'POST', `/api/readings/on-date${Q}`, { date: '2026-01-31', readings: [{ meterId: meter.id, value: n }] })
    },
  },
  {
    name: 'Mietverhältnisse aus einer Tabelle einlesen', routes: ['POST /api/units', 'POST /api/import/tenancies'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: `Tabelle ${n}`, areaM2: 40, participates: true, selfUsed: false }))
      if (unit) await importTable(s, 'tenancies', `Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\r\nTabelle ${n};Mieter Tabelle ${n};01.01.2026;;1;500;100;\r\n`)
    },
  },
  // Von einem anderen Programm (#1247): ein eigener Zähler je Lauf, wie beim Stichtag
  {
    name: 'Zählerstand über die Schnittstelle', routes: ['POST /api/meters', 'POST /api/v1/readings'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const meter = await json<Row>(await send(s, 'POST', '/api/meters', { propertyId: P, name: `Programm ${n}`, meterNumber: `PRG-${n}`, unitId: null, type: 'kaltwasser', unit: 'm³' }))
      if (!meter) return
      await sent(await fetch(`${s.base}/api/v1/readings`, { method: 'POST', headers: { ...bearer(await writingKey(s)), 'content-type': 'application/json' }, body: JSON.stringify({ meterId: meter.id, date: '2026-01-31', value: n, sendingId: `lauf-${n}` }) }))
    },
  },
  // ---------- Belege ----------
  {
    name: 'Beleg über die Schnittstelle', routes: ['POST /api/v1/receipts'],
    run: async ({ s }) => {
      const n = ++tableTurn
      const fd = new FormData()
      fd.append('sendingId', `lauf-${n}`)
      fd.append('file', new Blob([`%PDF-1.4 Programm ${n}`], { type: 'application/pdf' }), `programm-${n}.pdf`)
      await sent(await fetch(`${s.base}/api/v1/receipts`, { method: 'POST', headers: bearer(await writingKey(s)), body: fd }))
    },
  },
  {
    name: 'Beleg hochladen', routes: ['POST /api/upload'],
    run: async ({ s, rng }) => {
      const fd = new FormData()
      fd.append('file', new Blob([Buffer.from(`%PDF-1.4 ${word(rng)} ${rng()}`)], { type: 'application/pdf' }), `beleg-${word(rng)}.pdf`)
      fd.append('propertyId', P)
      fd.append('year', '2025')
      await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })
    },
  },
  { name: 'Beleg im Posteingang ändern', routes: ['PUT /api/uploads/:file'], run: async (ctx) => { const f = pick(ctx.rng, ctx.uploads); if (f) await send(ctx.s, 'PUT', `/api/uploads/${f}`, { year: ctx.rng() < 0.5 ? 2024 : 2025 }) } },
  { name: 'Beleg löschen', routes: ['DELETE /api/uploads/:file'], run: async (ctx) => { const f = pick(ctx.rng, ctx.uploads); if (f) await send(ctx.s, 'DELETE', `/api/uploads/${f}`) } },
  {
    // #974: mehrere Belege in einem Schritt; ein Rücksprung muss alle zusammen zurückholen.
    name: 'Mehrere Belege löschen', routes: ['POST /api/uploads/delete'],
    run: async (ctx) => {
      // Ohne Zufall: Ein weiterer Zug am Zufallsgenerator verschöbe alle folgenden Schritte der festen Startwerte.
      const files = ctx.uploads.slice(-2)
      if (files.length > 0) await send(ctx.s, 'POST', '/api/uploads/delete', { files })
    },
  },
  {
    // #1294: Der Beleg fehlt im Ordner, sein Eintrag wird ausgetragen; der Rücksprung bringt die Zeile zurück.
    name: 'Eintrag ohne Datei entfernen', routes: ['DELETE /api/missing-files/:store/:file'],
    run: async (ctx) => {
      const f = ctx.uploads.at(-1)
      if (!f) return
      // In den Papierkorb statt gelöscht: Der Vergleich danach nimmt die Dateien im Ordner mit.
      const from = path.join(ctx.s.dataDir, 'uploads', f)
      const trash = path.join(ctx.s.dataDir, 'papierkorb', 'uploads')
      fs.mkdirSync(trash, { recursive: true })
      if (fs.existsSync(from)) fs.renameSync(from, path.join(trash, f))
      await send(ctx.s, 'DELETE', `/api/missing-files/uploads/${encodeURIComponent(f)}?lost=1`)
    },
  },
]

// Die Abrechnungen sprechen den Zeitraum mit seinem Schlüssel an (`2025-01`), nicht mit der Jahreszahl: Hat der Schritt
// „Abrechnungszeitraum ändern“ den Rhythmus gewechselt, gibt es „2025“ nicht mehr (404), wohl aber den Zeitraum ab Januar
// 2025 (Kalenderjahr oder Rumpf bis April). Sonst hinge die Abdeckung daran, ob der Wechsel im Lauf früh gelingt.
// Abschluss und Wiederöffnen: Diese Schritte erzeugen Gruppen, über die kein Rücksprung führt. Der Test kennt sie an
// ihrem Namen.
export const CLOSING_STEPS: readonly Step[] = [
  { name: 'Abrechnung abschließen', routes: ['POST /api/settlement/:period/close'], run: ({ s }) => send(s, 'POST', `/api/settlement/2025-01/close${Q}`, {}) },
  // Das Versanddatum liegt nie in der Zukunft (shared/sentAt.ts): Januar bis September 2026 ist an jedem Tag gültig, an dem
  // dieser Test läuft. Mit `day(rng, 2026)` hing es vom gezogenen Monat und vom heutigen Datum ab, ob die Route einen
  // Eintrag ergab (gefunden bei #228, als ein neuer Schritt die Zufallsfolge verschob).
  { name: 'Versanddatum speichern', routes: ['PUT /api/settlement/:period/close'], run: ({ s, rng }) => send(s, 'PUT', `/api/settlement/2025-01/close${Q}`, { sentAt: `2026-0${int(rng, 1, 9)}-${String(int(rng, 1, 28)).padStart(2, '0')}` }) },
  // Die Übernahme in die Staffel braucht eine abgeschlossene Abrechnung mit angekündigter Anpassung; der Zufallsbestand hat
  // nicht immer eine. Deshalb legt der Schritt sie für 2024 selbst an (Wohnung, Mieter mit 40 € Vorauszahlung, 600 €
  // Grundsteuer), schließt ab und übernimmt. Die Übernahme ändert Mietverhältnisse, nicht den Abschluss.
  {
    name: 'Abrechnung 2024 abschließen und angekündigte Vorauszahlung übernehmen', routes: ['POST /api/settlement/:period/prepayment-steps'],
    run: async ({ s, rng }) => {
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: `Anbau ${word(rng)}`, areaM2: 60, participates: true, selfUsed: false }))
      if (!unit) return
      await send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: `Mieter ${word(rng)}`, persons: 1, start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 4000 }] })
      await send(s, 'POST', '/api/costItems', { propertyId: P, period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer 2024', amountCents: 60000, key: 'area' })
      let closed = await send(s, 'POST', `/api/settlement/2024-01/close${Q}`, {})
      if (closed.status === 409) {
        const question = await json<{ errorToken?: string }>(closed)
        if (question?.errorToken) closed = await send(s, 'POST', `/api/settlement/2024-01/close${Q}`, { despiteErrors: question.errorToken })
      }
      const plan = await json<{ token: string, items: { tenancyId: string, state: string }[] }>(await send(s, 'POST', `/api/settlement/2024-01/prepayment-steps/plan${Q}`, {}))
      const ids = plan?.items.filter((i) => i.state === 'pending').map((i) => i.tenancyId) ?? []
      if (plan && ids.length > 0) await send(s, 'POST', `/api/settlement/2024-01/prepayment-steps${Q}`, { tenancyIds: ids, token: plan.token })
    },
  },
  // #1013, Durchsicht D-S4: eine Aufrechnung, die sicher bucht (gebundene Buchungen in letter_offset_payments und eine
  // Miete mit `designated_component`). Eigener Bestand in 2021/2022, den kein anderer Schritt berührt: 700 € Kaltmiete,
  // 150 € Vorauszahlung, 2021 alles gezahlt, 1.200 € Grundsteuer ergeben 600 € Guthaben; im Januar 2022 nur die
  // Vorauszahlung. Abgeschlossen mit Versanddatum 24.02.2022. Ohne Zug aus `ctx.rng` und nur im festen Teil.
  {
    name: 'Abrechnung 2021 mit Aufrechnung abschließen', routes: ['PUT /api/settlement/:period/letters/:tenancyId'], fixedOnly: true,
    run: async ({ s }) => {
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: 'Altbau 2021', areaM2: 80, participates: true, selfUsed: false }))
      if (!unit) return
      const t = await json<Row>(await send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter Altbau', persons: 1, start: '2021-01-01', end: '2022-06-30', prepayments: [{ from: '2021-01', monthlyCents: 15000 }], baseRents: [{ from: '2021-01', monthlyCents: 70000 }] }))
      if (!t) return
      for (let m = 1; m <= 12; m++) await send(s, 'POST', '/api/payments', { tenancyId: t.id, date: `2021-${String(m).padStart(2, '0')}-02`, amountCents: 85000 })
      await send(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2022-01-02', amountCents: 15000 })
      await send(s, 'POST', '/api/costItems', { propertyId: P, period: '2021-01', category: 'Grundsteuer', description: 'Grundsteuer 2021', amountCents: 120000, key: 'direct', directUnitId: unit.id })
      await send(s, 'PUT', `/api/settlement/2021-01/letters/${t.id}${Q}`, { texts: {}, offset: true, offsetBenefitsConfirmed: true })
      let closed = await send(s, 'POST', `/api/settlement/2021-01/close${Q}`, { sentAt: '2022-02-24' })
      if (closed.status === 409) {
        const question = await json<{ errorToken?: string }>(closed)
        if (question?.errorToken) closed = await send(s, 'POST', `/api/settlement/2021-01/close${Q}`, { sentAt: '2022-02-24', despiteErrors: question.errorToken })
      }
    },
  },
  // #699: ein eigenes Versanddatum an der Abrechnung 2021 mit Aufrechnung; die Buchungen des Mieters wandern auf den neuen Tag.
  // Der Abschluss selbst bleibt, deshalb führt über den Eintrag ein Rücksprung. Ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Versand eines Mieters eintragen', routes: ['PUT /api/settlement/:period/dispatch/:tenancyId'], fixedOnly: true,
    run: async ({ s }) => {
      const [t] = (await get<{ statements?: { tenancyId: string, tenantName: string }[] }>(s, `/api/settlement/2021-01${Q}`, {})).statements?.filter((x) => x.tenantName === 'Mieter Altbau') ?? []
      if (t) await send(s, 'PUT', `/api/settlement/2021-01/dispatch/${t.tenancyId}${Q}`, { ownDate: true, sentAt: '2022-03-01', delivery: 'Post' })
    },
  },
  // #1016: zwei Einwendungen gegen die Abrechnung 2021, eine geändert, eine gelöscht. Ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Einwendungen eintragen, ändern und löschen', fixedOnly: true,
    routes: ['POST /api/settlement/:period/objections', 'PUT /api/settlement/:period/objections/:id', 'DELETE /api/settlement/:period/objections/:id'],
    run: async ({ s }) => {
      const url = '/api/settlement/2021-01/objections'
      const [t] = (await get<{ tenants: { tenancyId: string }[] }>(s, `${url}${Q}`, { tenants: [] })).tenants
      if (!t) return
      for (const receivedOn of ['2022-04-01', '2022-05-01']) await send(s, 'POST', `${url}${Q}`, { tenancyId: t.tenancyId, receivedOn, status: 'open' })
      const [first, second] = (await get<{ objections: { id: string }[] }>(s, `${url}${Q}`, { objections: [] })).objections
      if (first) await send(s, 'PUT', `${url}/${first.id}${Q}`, { receivedOn: '2022-04-02', status: 'done', note: 'geklärt' })
      if (second) await send(s, 'DELETE', `${url}/${second.id}${Q}`)
    },
  },
  // #1021: Abrechnung 2020 mit Vorbehalt, danach teurere Grundsteuer und die Nachberechnung dazu; einmal versandt, wieder
  // gelöscht und neu angelegt. Eigener Bestand, ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Abrechnung 2020 mit Vorbehalt und Nachberechnung', fixedOnly: true,
    routes: ['POST /api/settlement/:period/supplements', 'PUT /api/settlement/:period/supplements/:id', 'DELETE /api/settlement/:period/supplements/:id'],
    run: async ({ s }) => {
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: 'Altbau 2020', areaM2: 80, participates: true, selfUsed: false }))
      if (!unit) return
      await send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: 'Mieter Vorbehalt', persons: 1, start: '2020-01-01', end: '2020-12-31', prepayments: [{ from: '2020-01', monthlyCents: 5000 }] })
      const tax = { propertyId: P, period: '2020-01', category: 'Grundsteuer', description: 'Grundsteuer 2020', amountCents: 50000, key: 'direct', directUnitId: unit.id }
      const item = await json<Row>(await send(s, 'POST', '/api/costItems', tax))
      if (!item) return
      const close = { reservations: ['Grundsteuer'] }
      const closed = await send(s, 'POST', `/api/settlement/2020-01/close${Q}`, close)
      const question = closed.status === 409 ? await json<{ errorToken?: string }>(closed) : null
      if (question?.errorToken) await send(s, 'POST', `/api/settlement/2020-01/close${Q}`, { ...close, despiteErrors: question.errorToken })
      await send(s, 'PUT', `/api/costItems/${item.id}`, { ...tax, amountCents: 60000 })
      const url = '/api/settlement/2020-01/supplements'
      const create = async () => {
        const wish = { categories: ['Grundsteuer'], claimLate: true }
        const preview = await json<{ token: string }>(await send(s, 'POST', `${url}/preview${Q}`, wish))
        const answer = preview && await json<{ supplements: { id: string }[] }>(await send(s, 'POST', `${url}${Q}`, { ...wish, token: preview.token }))
        return answer?.supplements.at(-1)?.id
      }
      const id = await create()
      for (const sentAt of ['2021-03-01', null]) await send(s, 'PUT', `${url}/${id}${Q}`, { sentAt })
      await send(s, 'DELETE', `${url}/${id}${Q}`)
      await create()
    },
  },
  // #901: Dienstleister, mit dem neuen Namen an einer Arbeit. Ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Dienstleister anlegen, umbenennen und löschen', fixedOnly: true,
    routes: ['POST /api/contractors', 'POST /api/contractors/batch', 'POST /api/import/contractors', 'PUT /api/contractors/:id', 'DELETE /api/contractors/:id'],
    run: async ({ s }) => {
      const a = await json<Row>(await send(s, 'POST', '/api/contractors', { name: 'Glaserei Klar', phone: '01234 5678' }))
      const b = await json<Row>(await send(s, 'POST', '/api/contractors', { name: 'Dach Meier' }))
      await send(s, 'POST', `/api/works${Q}`, { kind: 'repair', doneOn: '2025-05-02', contractor: 'Glaserei Klar' })
      if (a) await send(s, 'PUT', `/api/contractors/${a.id}`, { name: 'Glaserei Klar GmbH' })
      if (b) await send(s, 'POST', '/api/contractors/batch', { create: [{ name: 'Maler Bunt', address: 'Weg 1' }, { name: 'Stadtwerke' }], fill: [{ id: b.id, values: { address: 'Gasse 2' } }] })
      await importTable(s, 'contractors', 'Firma;Telefon;PLZ;Ort\r\nKamin Rauch;0351 1;01067;Dresden\r\nGarten Grün;0351 2;;\r\n')
      if (b) await send(s, 'DELETE', `/api/contractors/${b.id}`)
    },
  },
  // #1226: freie Briefe. Ohne Zug aus `ctx.rng`, nur im festen Teil.
  {
    name: 'Briefvorlage anlegen, ändern, löschen und einen Brief ablegen', fixedOnly: true,
    routes: ['POST /api/letter-templates', 'PUT /api/letter-templates/:id', 'DELETE /api/letter-templates/:id', 'POST /api/letters'],
    run: async ({ s }) => {
      const texts = { audience: 'tenant', subject: 'Termin', salutation: '{Anrede}', body: 'er kommt in {Wohnung}.', greeting: 'Viele Grüße' }
      const made: Row[] = []
      for (const name of ['Termin A', 'Termin B']) { const row = await json<Row>(await send(s, 'POST', '/api/letter-templates', { ...texts, name })); if (row) made.push(row) }
      const [a, b] = made
      if (a) await send(s, 'PUT', `/api/letter-templates/${a.id}`, { ...texts, name: 'Termin C', body: 'neu' })
      if (b) await send(s, 'DELETE', `/api/letter-templates/${b.id}`)
      const [t] = await get<Row[]>(s, `/api/tenancies${Q}`, [])
      if (t) await send(s, 'POST', '/api/letters', { letters: [{ tenancyId: t.id, date: '2025-05-02', content: { head: { sender: 'Max', senderAddress: '', returnLine: '', recipient: ['Mieter'], info: [] }, subject: 'Termin', salutation: 'Guten Tag,', body: 'er kommt.', greeting: 'Gruß', signature: 'Max' } }] })
    },
  },
  // Einträge „von Mietfuchs“ (#802, PR 3): Der Abschluss legt je Mieter einen Eintrag ohne Datei an; „PDF dazulegen“
  // hängt die gedruckte Abrechnung an den ersten. Ohne Zug aus `rng`.
  {
    name: 'PDF an einen Eintrag von Mietfuchs legen', routes: ['POST /api/documents/:id/attach-pdf'],
    run: async ({ s }) => {
      const docs = await get<{ id: string, generatedRef: string | null, file: string | null }[]>(s, `/api/documents${Q}`, [])
      const target = docs.find((d) => d.generatedRef !== null && d.file === null)
      if (!target) return
      const fd = new FormData()
      fd.append('file', new Blob(['%PDF-1.4\n%Abrechnung\n'], { type: 'application/pdf' }), 'abrechnung.pdf')
      return fetch(`${s.base}/api/documents/${target.id}/attach-pdf${Q}`, { method: 'POST', body: fd })
    },
  },
  // #316 (D4): „Rechnung ausstellen“ nach dem Abschluss. Ein Laden mit Option im Jahr 2023 (berührt 2024 und 2025 nicht),
  // abgeschlossen ohne Steuernummer (die Rechnung wartet), dann Steuernummer nachgetragen und ausgestellt. Über diese
  // Gruppe führt kein Rücksprung (revert.ts). Ohne Zug aus `ctx.rng` und nur im festen Teil (`fixedOnly`).
  {
    name: 'Abrechnung 2023 mit Umsatzsteuer abschließen und Rechnung ausstellen', routes: ['POST /api/settlement/:period/invoices'], fixedOnly: true,
    run: async ({ s }) => {
      await send(s, 'PUT', '/api/settings', { vatStatus: [{ from: '2023-01-01', status: 'regular' }], landlordName: 'Erna Eigen', landlordAddress: 'Lindenweg 2, 12345 Musterstadt', taxNumber: null })
      const property = (await json<Property[]>(await fetch(`${s.base}/api/properties`)))?.find((p) => p.id === P)
      if (!property) return
      if (!property.address) await send(s, 'PUT', `/api/properties/${P}`, { ...property, address: 'Hauptstr. 5, 12345 Musterstadt' })
      const unit = await json<Row>(await send(s, 'POST', '/api/units', { propertyId: P, name: 'Laden 2023', areaM2: 80, participates: true, kind: 'gewerbe' }))
      if (!unit) return
      const shop = await json<Row>(await send(s, 'POST', '/api/tenancies', {
        unitId: unit.id, tenantName: 'Bäckerei Korn GmbH', persons: 1, start: '2023-01-01', end: '2023-12-31', prepayments: [{ from: '2023-01', monthlyCents: 20000 }],
        vat: [{ from: '2023-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
        prepaymentInvoiced: [{ from: '2023-01', answer: 'yes' }],
      }))
      if (!shop) return
      await send(s, 'PUT', `/api/tenancies/${shop.id}/vat-convert${Q}`, { from: '2023-01' })
      await send(s, 'POST', '/api/costItems', { propertyId: P, period: '2023-01', category: 'Hauswart', description: 'Hauswart 2023', amountCents: 476000, key: 'area', inputVatCents: 76000 })
      let closed = await send(s, 'POST', `/api/settlement/2023-01/close${Q}`, {})
      if (closed.status === 409) {
        const question = await json<{ errorToken?: string }>(closed)
        if (question?.errorToken) closed = await send(s, 'POST', `/api/settlement/2023-01/close${Q}`, { despiteErrors: question.errorToken })
      }
      await send(s, 'PUT', '/api/settings', { taxNumber: '12/345/67890' })
      await send(s, 'POST', `/api/settlement/2023-01/invoices${Q}`)
    },
  },
  { name: 'Abrechnung wieder öffnen', routes: ['DELETE /api/settlement/:period/close'], run: ({ s }) => send(s, 'DELETE', `/api/settlement/2025-01/close${Q}`) },
]

// Routen mit Satz, die der Generator nicht nimmt, je mit Grund. Nur kürzer werden lassen.
export const UNCOVERED_ROUTES: Readonly<Record<string, string>> = {
  'POST /api/costItems/split': 'Braucht einen Zeitraum über zwei Kalenderjahre; der Generator rechnet im Kalenderjahr. Legt neben den Teilen eine Zeile in cost_sources an (#455); den Rücksprung darüber prüft api-ruecksprung.test.ts.',
  'PUT /api/costItems/:id/split': 'Wie POST /api/costItems/split.',
  'POST /api/heating-plants/:id/operating-power': 'Braucht eine Allgemeinstrom-Position mit Heizanteil; Zeilen wie jede Kostenposition.',
  'PUT /api/heating-plants/:id/periods/:period/service-values': 'Werte des Ablesedienstes, nur bei Erfassung durch den Messdienst; Zeilen wie die Schätzung.',
  'PUT /api/heating-plants/:id/periods/:period/distribution': 'Anteil nach Verbrauch, eine Zeile in heating_periods wie Warmwasser.',
  'PUT /api/heating-plants/:id/periods/:period/info': 'Angaben nach § 6a, eine Zeile in heating_periods wie Warmwasser.',
  'PUT /api/heating-plants/:id/periods/:period/rules': 'Ausnahmen und Vereinbarungen, eine Zeile in heating_periods wie Warmwasser.',
  'PUT /api/heating-plants/:id/periods/:period/dhw-temperature': 'Eine Zeile in heating_periods wie Warmwasser.',
  'PUT /api/heating-plants/:id/monthly-info/:month': 'Monatliche Information, eine Zeile in heating_monthly_info.',
  'POST /api/fuel-deliveries/:id/reassign-credit': 'Braucht eine Gutschrift neben zwei Lieferungen; Zeilen in fuel_delivery_parts.',
  'PUT /api/properties/:id/degree-days': 'Gradtagzahlen, Zeilen in degree_day_values.',
  'PUT /api/heating-plants/:id/separate': 'Braucht Antworten je Mieter aus der Vorschau; die Sperre der Heizkostenabrechnung prüft api-ruecksprung über FROZEN_TABLES.',
  'POST /api/heating-settlement/:plant/:period/close': 'Braucht die getrennte Heizkostenabrechnung (siehe /separate); dieselbe Sperre wie bei der Abrechnung (FROZEN_TABLES).',
  'PUT /api/heating-settlement/:plant/:period/close': 'Wie POST …/close der Heizkostenabrechnung.',
  'DELETE /api/heating-settlement/:plant/:period/close': 'Wie POST …/close der Heizkostenabrechnung.',
  'PUT /api/heating-settlement/:plant/:period/letters/:tenancyId': 'Braucht die getrennte Heizkostenabrechnung; Zeilen wie das Anschreiben der Abrechnung.',
  'PUT /api/heating-settlement/:plant/:period/dispatch/:tenancyId': 'Braucht die getrennte Heizkostenabrechnung; Zeilen wie der Versand an der Abrechnung, den der Generator nimmt.',
  'POST /api/heating-settlement/:plant/:period/objections': 'Braucht die getrennte Heizkostenabrechnung; Zeilen wie die Einwendungen gegen die Abrechnung, die der Generator nimmt.',
  'PUT /api/heating-settlement/:plant/:period/objections/:id': 'Wie POST …/objections der Heizkostenabrechnung.',
  'DELETE /api/heating-settlement/:plant/:period/objections/:id': 'Wie POST …/objections der Heizkostenabrechnung.',
  'PUT /api/letter-design': 'Formular mit Dateien; die Dateien und den Papierkorb prüft api-ruecksprung.',
  'PUT /api/properties/:id/letter-design': 'Wie PUT /api/letter-design.',
  'POST /api/heating-settlement/:plant/:period/prepayment-steps': 'Braucht eine abgeschlossene getrennte Heizkostenabrechnung (siehe /separate); Zeilen wie die Übernahme der Abrechnung, die der Generator nimmt.',
  'POST /api/ai/cancel/:id': 'Braucht eine laufende KI-Auswertung (nachgebauter Dienst); die Verknüpfung der Gruppen prüft journal.test.ts.',
  'POST /api/extract': 'Braucht einen nachgebauten KI-Dienst; Zeilen wie Beleg hochladen und Auswertung.',
  'POST /api/intake': 'Wie /api/extract.',
  'POST /api/heating-plants/:id/service-statement': 'Wie /api/extract.',
  'POST /api/heating-plants/:id/fuel-invoice': 'Wie /api/extract.',
  'PUT /api/assessments/:id': 'Braucht eine Auswertung der KI.',
  'POST /api/assessments/:id/book': 'Braucht eine Auswertung der KI; Zeilen wie Kostenpositionen.',
  // #316 (S1-7.1): Legt eine gesperrte Zeile an (Dokument mit `locked_until`), die ein Rücksprung zurückholt (retention.ts);
  // der Stand vor dem Eintrag ist also bewusst nicht zeilengleich herzustellen. Geprüft in api-rechnung.test.ts.
  'POST /api/invoices/:number/pdf': 'Legt die gesperrte lesbare Fassung an, die ein Rücksprung zurückholt; braucht eine ausgestellte Rechnung (api-rechnung.test.ts).',
  'POST /api/heating-settlement/:plant/:period/invoices': 'Wie POST /api/settlement/:period/invoices (im Generator), Rechnung H; braucht die getrennte Heizkostenabrechnung (api-rechnung-heizung.test.ts).',
}
// 26 vor #316; S1-7.1 brachte drei Routen der Rechnung (29), „Rechnung ausstellen“ nimmt seit D4 der Generator (28).
// Der Versand je Mieter der getrennten Heizkostenabrechnung (#699) und ihre Einwendungen (#1016, drei Routen): 32.
export const UNCOVERED_MAX = 32
