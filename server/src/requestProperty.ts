// Zu welchem Objekt und Zeitraum gehört eine Anfrage, und gehört der Datensatz dazu? (#92, #208, #692) Eigenes Modul
// (#1243), damit jede Tür zu den Daten dieselbe Prüfung nutzt; der Import startet nichts und öffnet nichts.
import type { Request } from 'express'
import { sql } from 'drizzle-orm'
import { resolvePeriodParam, rulesOf } from '../../shared/period.ts'
import type { BillingPeriod } from '../../shared/types.ts'
import type { Database } from './db/client.ts'
import { listProperties, type CollectionName } from './db/repository.ts'
import { bodyObject, RouteProblem } from './requestContext.ts'

export const COLLECTIONS: CollectionName[] = ['units', 'tenancies', 'costItems', 'meters', 'readings', 'payments']

// ---------- Welches Objekt? (#92) ----------

// Das Objekt einer Anfrage: aus `?property=`, beim Anlegen einer Wurzel auch aus `propertyId`
// im Rumpf.
//
// **Fehlt die Angabe und gibt es genau ein Objekt, gilt dieses.** Ein Tab von vor dem Update,
// der Smoke-Test und jedes Skript arbeiten so unverändert weiter, und wer ein Haus hat, merkt
// nichts. **Bei mehreren Objekten wird abgelehnt**, statt still alle zu liefern: Eine Liste über
// zwei Häuser sähe auf der Seite Kosten plausibel aus und wäre falsch.
export async function propertyOf(db: Database, req: Request, fromBody = false): Promise<string> {
  const query: unknown = req.query.property
  const body: unknown = fromBody ? bodyObject(req).propertyId : undefined
  const wanted = typeof query === 'string' && query !== '' ? query : typeof body === 'string' && body !== '' ? body : null
  const alle = await listProperties(db)
  if (wanted !== null) {
    if (!alle.some((p) => p.id === wanted)) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    return wanted
  }
  const [einziges, ...weitere] = alle
  if (einziges && weitere.length === 0) return einziges.id
  throw new RouteProblem(400, 'Welches Objekt ist gemeint? Seit es mehrere Objekte gibt, braucht diese Anfrage die Angabe property.')
}

// Der Zeitraum einer Anfrage (#208): der Monat des Beginns als `JJJJ-MM`, bei einem reinen
// Kalenderobjekt auch die nackte Jahreszahl (G-C6). Gibt es ihn für das Objekt nicht, nennt die
// Antwort, was gemeint sein könnte; ein Tab von vor einem Wechsel bekommt so nie still den Rumpf.
export async function periodOf(db: Database, req: Request, propertyId: string): Promise<BillingPeriod> {
  const property = (await listProperties(db)).find((p) => p.id === propertyId)
  const resolved = resolvePeriodParam(rulesOf(property), String(req.params.period ?? ''))
  if ('error' in resolved) throw new RouteProblem(resolved.status, resolved.error)
  return resolved.period
}

// Ändern und Löschen eines Datensatzes (#692): **Nennt die Anfrage ein Objekt und gehört der Datensatz zu einem anderen,
// wird abgelehnt.** Der Server verlässt sich damit nicht darauf, dass die Oberfläche nur Datensätze des gewählten
// Objekts zeigt. **Ohne `?property=` gilt die Kennung allein, wie bisher**, auch bei mehreren Objekten: Die
// Kennung ist eindeutig, Skripte und Tabs von vor dem Update arbeiten weiter, und Seiten über alle Objekte (Ordner der
// Belege) nennen keines. Das Objekt eines Datensatzes folgt derselben Regel wie `narrowToProperty`: Die Wurzeln tragen
// es, Mietverhältnisse erben es von ihrer Wohnung, Zahlungen vom Mietverhältnis, Ablesungen vom Zähler. Einen
// Datensatz, den es nicht gibt, meldet die Route selbst (404); einer, dessen Objekt sich nicht ermitteln lässt, geht durch.
const ELSEWHERE: Record<CollectionName, string> = {
  units: 'Diese Wohnung',
  tenancies: 'Dieses Mietverhältnis',
  costItems: 'Diese Kostenposition',
  meters: 'Dieser Zähler',
  readings: 'Diese Ablesung',
  payments: 'Diese Zahlung',
}
// Das Objekt eines Datensatzes, gezielt nach Kennung gelesen (eine Abfrage, keine ganze Sammlung je Anfrage, vgl. #651):
// Wurzeln tragen es, Mietverhältnisse über ihre Wohnung, Zahlungen, Kautionsbuchungen, CO₂-Erstattungen und
// Mieterhöhungen über ihr Mietverhältnis, Ablesungen über ihren Zähler, Lieferungen über ihre Heizanlage. `null`, wenn es
// den Datensatz nicht gibt.
export async function propertyOfRecord(db: Database, kind: CollectionName | OwnedKind, id: string): Promise<string | null> {
  const viaTenancy = (table: string) => sql`SELECT u.property_id FROM ${sql.raw(table)} x JOIN tenancies t ON t.id = x.tenancy_id JOIN units u ON u.id = t.unit_id WHERE x.id = ${id}`
  const query = {
    units: sql`SELECT property_id FROM units WHERE id = ${id}`,
    meters: sql`SELECT property_id FROM meters WHERE id = ${id}`,
    costItems: sql`SELECT property_id FROM cost_items WHERE id = ${id}`,
    heatingPlants: sql`SELECT property_id FROM heating_plants WHERE id = ${id}`,
    tenancies: sql`SELECT u.property_id FROM tenancies t JOIN units u ON u.id = t.unit_id WHERE t.id = ${id}`,
    readings: sql`SELECT m.property_id FROM readings r JOIN meters m ON m.id = r.meter_id WHERE r.id = ${id}`,
    fuelDeliveries: sql`SELECT p.property_id FROM fuel_deliveries d JOIN heating_plants p ON p.id = d.plant_id WHERE d.id = ${id}`,
    payments: viaTenancy('payments'),
    depositEntries: viaTenancy('deposit_entries'),
    co2Refunds: viaTenancy('co2_refunds'),
    rentIncreases: viaTenancy('rent_increases'),
    documents: sql`SELECT property_id FROM documents WHERE id = ${id}`,
    equipment: sql`SELECT property_id FROM equipment WHERE id = ${id}`,
    // Ein Termin für alle Objekte hat keins (NULL) und gehört so zu jedem.
    customReminders: sql`SELECT property_id FROM custom_reminders WHERE id = ${id}`,
    works: sql`SELECT property_id FROM works WHERE id = ${id}`,
    damages: sql`SELECT property_id FROM damages WHERE id = ${id}`,
  }[kind]
  const row = await db.get<[string | null]>(query)
  return row?.[0] ?? null
}
// Gehört der Datensatz nicht zum Objekt aus `?property=`, eine 409 mit beiden Objekten und dem Ausweg. Namen wie im
// Umschalter (client/src/property.tsx), ein Objekt ohne Bezeichnung heißt „Ohne Namen“.
export async function requireInProperty(db: Database, req: Request, coll: CollectionName | OwnedKind, id: string): Promise<void> {
  const query: unknown = req.query.property
  if (typeof query !== 'string' || query === '') return
  const wanted = await propertyOf(db, req)
  const actual = await propertyOfRecord(db, coll, id)
  if (actual === null || actual === wanted) return
  const properties = await listProperties(db)
  const nameOf = (propertyId: string) => properties.find((p) => p.id === propertyId)?.name || 'Ohne Namen'
  // Eine Meldung (#893) ist ein Schaden mit Art „request“ und heißt so.
  const request = coll === 'damages' && (await db.get<[string | null]>(sql`SELECT kind FROM damages WHERE id = ${id}`))?.[0] === 'request'
  const subject = request ? 'Diese Meldung' : isCollection(coll) ? ELSEWHERE[coll] : OWNED_ELSEWHERE[coll]
  throw new RouteProblem(409, `${subject} gehört zu „${nameOf(actual)}“, gewählt ist „${nameOf(wanted)}“. Geändert wurde nichts. ` +
    `Wechseln Sie zu „${nameOf(actual)}“ oder laden Sie die Seite neu.`)
}
// Beim Anlegen mit einem Verweis (Wohnung eines Mietverhältnisses, Mietverhältnis einer Zahlung, Kautionsbuchung oder
// CO₂-Erstattung, Zähler einer Ablesung): Nennt die Anfrage ein Objekt, muss der Verweis dazu gehören. Ein Verweis, den
// es nicht gibt, meldet die Route selbst.
export async function requireReferenceInProperty(db: Database, req: Request, coll: CollectionName, ref: unknown): Promise<void> {
  if (typeof ref === 'string' && ref !== '') await requireInProperty(db, req, coll, ref)
}
// Die Verweise der Sammlungen, die ihr Objekt erben, beim Anlegen und Ändern. Wurzeln (Wohnung, Zähler, Kostenposition)
// tragen ihr Objekt selbst; ihre Verweise prüfen `guardUnit` und die Wächter in db/repository.ts.
export async function requireReferencesInProperty(db: Database, req: Request, coll: CollectionName, body: Record<string, unknown>): Promise<void> {
  if (coll === 'tenancies') {
    await requireReferenceInProperty(db, req, 'units', body.unitId)
    await requireReferenceInProperty(db, req, 'units', body.parkingUnitId)
  }
  if (coll === 'payments') await requireReferenceInProperty(db, req, 'tenancies', body.tenancyId)
  if (coll === 'readings') await requireReferenceInProperty(db, req, 'meters', body.meterId)
}
const isCollection = (x: CollectionName | OwnedKind): x is CollectionName => (COLLECTIONS as string[]).includes(x)

export type OwnedKind = 'heatingPlants' | 'fuelDeliveries' | 'co2Refunds' | 'depositEntries' | 'rentIncreases' | 'documents' | 'equipment' | 'customReminders' | 'works' | 'damages'
const OWNED_ELSEWHERE: Record<OwnedKind, string> = {
  heatingPlants: 'Diese Heizanlage',
  fuelDeliveries: 'Diese Lieferung',
  co2Refunds: 'Diese Erstattung',
  depositEntries: 'Diese Kautionsbuchung',
  rentIncreases: 'Diese Mieterhöhung',
  documents: 'Dieses Dokument',
  equipment: 'Diese Ausstattung',
  customReminders: 'Dieser Termin',
  works: 'Diese Arbeit',
  damages: 'Dieser Schaden',
}
