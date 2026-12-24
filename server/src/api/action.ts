// Was jede Aktion der Schnittstelle benutzt (#1244): Quelle, Aufrufer, Fehler, Objektgrenze, neutrale Bezeichnungen. Die
// Regeln dazu stehen im Kopf von handlers.ts, der Weg zu einer neuen Aktion in actions.ts.
import type * as z from 'zod'
import type { KeyPermission } from '../../../shared/accessKeys.ts'
import type { BillingPeriod, CostItem, HeatingPlant, Meter, Payment, Property, Reading, Tenancy, Unit } from '../../../shared/types.ts'
import type { Stock } from '../db/read.ts'
import type { CostSource } from './costs.ts'
import type { ActionSpec } from './define.ts'
import type { LabelKind } from './keys.ts'
import type { LedgerSource } from './ledger.ts'
import type { MeterSource } from './meters.ts'
import type { ReportSource } from './reports.ts'

// Der ganze Bestand (`Stock`), die Sammlungen mit den Typen aus shared/ statt denen des Schnappschusses
type Collections = {
  properties: Property[], units: Unit[], tenancies: Tenancy[], costItems: CostItem[], heatingPlants: HeatingPlant[]
  meters: Meter[], readings: Reading[], payments: Payment[], claimPayments: Payment[]
}
export type ApiStock = Omit<Stock, keyof Collections> & Collections
export type Source = {
  stock: () => Promise<ApiStock>
  // Die Antwort der internen Route GET /api/settlement/:period
  settlement: (propertyId: string, period: BillingPeriod) => Promise<Record<string, unknown>>
  today: () => string
  // Was ein Thema außer dem Bestand braucht; beschrieben in seiner Datei, gefüllt in index.ts
  meters: MeterSource
  costs: CostSource
  ledger: LedgerSource
  reports: ReportSource
}
export type Caller = {
  // Die Kennung des Zugangs, für das Gedächtnis seiner Sendungen (sendings.ts)
  keyId: string
  granted: ReadonlySet<KeyPermission>
  properties: 'all' | readonly string[]
  // Neutrale Bezeichnungen, stabil je Zugang (keys.ts)
  labels: (kind: LabelKind, ids: readonly string[]) => ReadonlyMap<string, string>
}

// Ein Satz, der so an das fremde Programm geht: ohne Namen und ohne das, was es geschickt hat
export class ApiProblem extends Error {
  status: number
  // Der Grund als festes Wort (`REFUSALS` in writes.ts), damit ein Programm nicht den Satz auswerten muss
  reason?: string
  constructor(status: number, message: string, reason?: string) {
    super(message)
    this.status = status
    if (reason !== undefined) this.reason = reason
  }
}
// Ein Bestand von vor der Prüfung beim Speichern; ohne Mieter und Wohnung zu nennen
export const NO_START = 'Bei einem Mietverhältnis fehlt der Einzug, oder er ist kein Datum. Bis er in den Stammdaten von Mietfuchs steht, lässt sich das nicht ausgeben.'
export const BAD_READING = 'Eine Ablesung dieses Objekts trägt keinen lesbaren Tag oder Stand. Bis sie in Mietfuchs berichtigt ist, lässt sich das nicht ausgeben.'
const NO_PROPERTY = 'Dieses Objekt gibt es nicht, oder der Zugang umfasst es nicht.'

type Handler<I extends z.ZodObject, O extends z.ZodObject> = (input: z.output<I>, caller: Caller, source: Source) => Promise<z.input<O>>
export type Action = { spec: ActionSpec, run: (input: unknown, caller: Caller, source: Source) => Promise<unknown> }
// Beschreibung und Rumpf gehören zusammen; `run` bekommt nur, was `spec.input` schon geprüft hat (routes.ts)
export const action = <I extends z.ZodObject, O extends z.ZodObject>(spec: ActionSpec<I, O>, run: Handler<I, O>): Action => ({ spec, run: (input, caller, source) => run(input as z.output<I>, caller, source) })

export const allowed = (caller: Caller, p: Property): boolean => caller.properties === 'all' || caller.properties.includes(p.id)
export function propertyFor(stock: ApiStock, caller: Caller, id: string): Property {
  const property = stock.properties.find((p) => p.id === id)
  if (!property || !allowed(caller, property)) throw new ApiProblem(404, NO_PROPERTY)
  return property
}

export type Naming = (id: string, name: string) => string
// Mit dem Recht der Name, ohne die Bezeichnung. `ids` ist die ganze Gruppe in fester Reihenfolge, damit die Buchstaben
// nicht davon abhängen, welche Aktion zuerst kam.
export function naming(caller: Caller, kind: LabelKind, ids: readonly string[]): Naming {
  if (caller.granted.has('names')) return (_id, name) => name
  const labels = caller.labels(kind, ids)
  return (id) => labels.get(id) ?? ''
}
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
export const unitsOf = (stock: ApiStock, propertyId: string): Unit[] => stock.units.filter((u) => u.propertyId === propertyId)
export function tenanciesOf(stock: ApiStock, propertyId: string): Tenancy[] {
  const units = new Set(unitsOf(stock, propertyId).map((u) => u.id))
  return stock.tenancies.filter((t) => units.has(t.unitId)).sort((a, b) => byText(a.start, b.start) || byText(a.id, b.id))
}
export const months = (list: readonly { from: string, monthlyCents: number }[] | undefined) => (list ?? []).map(({ from, monthlyCents }) => ({ from, monthlyCents }))
