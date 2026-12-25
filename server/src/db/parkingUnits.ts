// Der Stellplatz am Mietverhältnis als angelegte Einheit (#1313): was beim Speichern, beim Verschieben und nach dem
// Wiederherstellen gelten muss. Die Zeit der Belegung kommt aus shared/parking.ts.
import { count, eq, ne } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { kindChangesOf } from '../../../shared/unitKind.ts'
import { isParkingUnit, linkedWithoutRent, parkingSpans, spansOverlap } from '../../../shared/parking.ts'
import type { Tenancy, Unit } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { CrossPropertyError, HeatingError } from './repository.ts'
import { readTenancies, readUnits } from './readable.ts'
import { tenancies, tenancyParkingUnits, units } from './schema.ts'

const day = (iso: string): string => iso.split('-').reverse().join('.')
const periodOf = (s: { start: string; end: string | null }): string => (s.end === null ? `seit ${day(s.start)}` : `${day(s.start)} bis ${day(s.end)}`)
const NOTHING = 'Gespeichert wurde nichts.'

// Was ein Mietverhältnis belegt: seine Einheit und den zugeordneten Stellplatz, je mit der Zeit
type Use = { unitId: string; start: string; end: string | null }
// Mehrere, wenn der Mieter ihn zurückgab und später wieder mietete
const linksOf = (t: Tenancy): Use[] => {
  const { parkingUnitId } = t
  return parkingUnitId === undefined ? [] : parkingSpans(t).map((span) => ({ unitId: parkingUnitId, ...span }))
}
// Der erste Tag der Zuordnung, an dem die Einheit kein Stellplatz ist; ein Umbau in dieser Zeit zählt mit
function firstOtherKind(u: Unit, link: { start: string; end: string | null }, all: readonly Unit[]): string | null {
  const source = u.parentUnitId ? all.find((p) => p.id === u.parentUnitId) ?? u : u
  const days = [link.start, ...kindChangesOf(source).map((c) => c.from).filter((d) => d > link.start && (link.end === null || d <= link.end))]
  return days.find((d) => !isParkingUnit(u, d, all)) ?? null
}
const same = (a: Use | null, b: Use | null): boolean => a?.unitId === b?.unitId && a?.start === b?.start && a?.end === b?.end

const sameAll = (a: readonly Use[], b: readonly Use[]): boolean => a.length === b.length && a.every((x, i) => same(x, b[i] ?? null))

// Geprüft nur, was sich ändert, wie die übrigen Angaben. Zwei eigene Mietverhältnisse zugleich bleiben wie bisher möglich; abgelehnt
// wird nur, was sich mit einer Zuordnung überschneidet, von beiden Seiten.
export async function guardParkingUnit(db: Executor, before: Tenancy | null, after: Tenancy): Promise<void> {
  // Vor der Frage, was sich ändert: Die Zeit der Zuordnung kann vor und nach dem Streichen der Miete leer sein
  if (linkedWithoutRent(after)) {
    throw new HeatingError(400, `Für den zugeordneten Stellplatz von „${after.tenantName}“ ist keine Miete über 0 € eingetragen, er gälte also nie als vermietet. Überlassen Sie ihn kostenlos, wählen Sie stattdessen „vermietet, in der Kaltmiete enthalten“. ${NOTHING}`)
  }
  const own: Use = { unitId: after.unitId, start: after.start, end: after.end }
  const links = linksOf(after)
  const ownMoved = before === null || !same(before, own)
  const linkMoved = before === null ? after.parkingUnitId !== undefined : after.parkingUnitId !== before.parkingUnitId || !sameAll(linksOf(before), links)
  if (!ownMoved && !linkMoved) return
  if (after.parkingUnitId === undefined && (await db.select({ id: tenancyParkingUnits.tenancyId }).from(tenancyParkingUnits).where(eq(tenancyParkingUnits.unitId, after.unitId)).limit(1)).length === 0) return
  const allUnits = await readUnits(db)
  if (after.parkingUnitId !== undefined) {
    const target = allUnits.find((u) => u.id === after.parkingUnitId)
    if (!target) throw new HeatingError(400, `Den zugeordneten Stellplatz gibt es nicht (mehr). Bitte laden Sie die Seite neu und wählen Sie ihn noch einmal. ${NOTHING}`)
    if (target.id === after.unitId) throw new HeatingError(400, `„${target.name}“ ist schon die Einheit dieses Mietverhältnisses. Bitte wählen Sie einen anderen Stellplatz. ${NOTHING}`)
    if (target.propertyId !== allUnits.find((u) => u.id === after.unitId)?.propertyId) {
      throw new CrossPropertyError(`Der Stellplatz „${target.name}“ gehört zu einem anderen Objekt als die Wohnung von „${after.tenantName}“. Zuordnen lässt sich nur ein Stellplatz desselben Objekts; tragen Sie sonst nur seine Bezeichnung ein. ${NOTHING}`)
    }
    const other = (links.length > 0 ? links : [own]).map((x) => firstOtherKind(target, x, allUnits)).find((d) => d !== null) ?? null
    if (linkMoved && other !== null) {
      throw new HeatingError(400, `„${target.name}“ hat am ${day(other)} nicht die Art „Stellplatz oder Garage“. Wählen Sie sie an der Einheit bei „Was ist diese Einheit?“. ${NOTHING}`)
    }
  }
  const nameOf = (id: string): string => allUnits.find((u) => u.id === id)?.name ?? ''
  for (const t of await readTenancies(db)) {
    if (t.id === after.id) continue
    const theirs = linksOf(t)
    for (const link of linkMoved ? links : []) {
      if (t.unitId === link.unitId && spansOverlap(link, t)) {
        throw new HeatingError(400, `Der Stellplatz „${nameOf(link.unitId)}“ ist in dieser Zeit schon vermietet: eigenes Mietverhältnis von „${t.tenantName}“ (${periodOf(t)}). ${NOTHING}`)
      }
      const taken = theirs.find((x) => x.unitId === link.unitId && spansOverlap(link, x))
      if (taken) {
        throw new HeatingError(400, `Der Stellplatz „${nameOf(link.unitId)}“ ist in dieser Zeit schon vergeben: Er ist dem Mietverhältnis von „${t.tenantName}“ zugeordnet (${periodOf(taken)}). ${NOTHING}`)
      }
    }
    const used = ownMoved ? theirs.find((x) => x.unitId === own.unitId && spansOverlap(own, x)) : undefined
    if (used) {
      throw new HeatingError(400, `„${nameOf(own.unitId)}“ ist in dieser Zeit schon vergeben: als Stellplatz am Mietverhältnis von „${t.tenantName}“ (${periodOf(used)}). Beenden oder lösen Sie dort zuerst die Zuordnung. ${NOTHING}`)
    }
  }
}

// Eine andere Art, solange ein Mietverhältnis die Einheit als Stellplatz nennt: Sie stünde sonst als Wohnung oder Lager „vermietet“ da
export async function guardParkingKind(db: Executor, before: Unit | null, after: Unit): Promise<void> {
  if (before === null || JSON.stringify([before.kind, before.kindChanges]) === JSON.stringify([after.kind, after.kindChanges])) return
  if ((await countParkingLinks(db, after.id)) === 0) return
  const all = await readUnits(db)
  const linked = (await readTenancies(db)).find((t) => linksOf(t).some((link) =>
    link.unitId === after.id && firstOtherKind(before, link, all) === null && firstOtherKind(after, link, all) !== null))
  if (linked) throw new HeatingError(400, `„${after.name}“ ist dem Mietverhältnis von „${linked.tenantName}“ als Stellplatz zugeordnet und behält für diese Zeit die Art „Stellplatz oder Garage“. Lösen Sie dort zuerst die Zuordnung. ${NOTHING}`)
}

// Wie viele Mietverhältnisse die Einheit als Stellplatz nennen
export async function countParkingLinks(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ n: count() }).from(tenancyParkingUnits).where(eq(tenancyParkingUnits.unitId, unitId)))[0]?.n ?? 0
}
// Wie vielen Mietverhältnissen der Einheit ein Stellplatz zugeordnet ist
export async function countParkingOfTenanciesIn(db: Executor, unitId: string): Promise<number> {
  return (await db.select({ n: count() }).from(tenancyParkingUnits).innerJoin(tenancies, eq(tenancyParkingUnits.tenancyId, tenancies.id)).where(eq(tenancies.unitId, unitId)))[0]?.n ?? 0
}

// Doppelt vergebene Stellplätze: zwei Zuordnungen oder eine Zuordnung und ein eigenes Mietverhältnis in derselben Zeit. Über die
// Oberfläche lehnt `guardParkingUnit` das ab, in einem fremd bearbeiteten Backup kann es stehen. Zwei eigene bleiben erlaubt.
export async function parkingOverlaps(db: Executor): Promise<string[]> {
  if ((await db.select({ id: tenancyParkingUnits.tenancyId }).from(tenancyParkingUnits).limit(1)).length === 0) return []
  const names = new Map((await db.select({ id: units.id, name: units.name }).from(units)).map((u) => [u.id, u.name]))
  const uses = (await readTenancies(db)).flatMap((t) => {
    return [{ id: t.id, tenant: t.tenantName, linked: false, unitId: t.unitId, start: t.start, end: t.end }, ...linksOf(t).map((link) => ({ id: t.id, tenant: t.tenantName, linked: true, ...link }))]
  })
  const textOf = (u: (typeof uses)[number]): string => `${u.linked ? 'zugeordnet dem Mietverhältnis' : 'eigenes Mietverhältnis'} von „${u.tenant}“ (${periodOf(u)})`
  return uses.filter((u) => u.linked).flatMap((a) => uses
    .filter((b) => b.unitId === a.unitId && (b.linked ? a.id < b.id : true) && spansOverlap(a, b))
    .map((b) => `Der Stellplatz „${names.get(a.unitId) ?? ''}“ ist in derselben Zeit doppelt vergeben: ${textOf(a)} und ${textOf(b)}.`))
}

// Als eigener Posten zugeordnet, aber ohne Miete (`linkedWithoutRent`), ebenfalls nur in einem fremd bearbeiteten Backup
export async function parkingWithoutRent(db: Executor): Promise<string[]> {
  const linked = await db.select({ id: tenancyParkingUnits.tenancyId, name: units.name }).from(tenancyParkingUnits).innerJoin(units, eq(tenancyParkingUnits.unitId, units.id))
  if (linked.length === 0) return []
  const names = new Map(linked.map((l) => [l.id, l.name]))
  return (await readTenancies(db)).filter(linkedWithoutRent).map((t) => `Dem Mietverhältnis „${t.tenantName}“ ist der Stellplatz „${names.get(t.id) ?? ''}“ als eigener Posten ohne Miete über 0 € zugeordnet.`)
}

// Verweise über Objektgrenzen, doppelt vergebene Stellplätze und solche ohne Miete (Teil von `crossPropertyViolations`)
export async function parkingViolations(db: Executor): Promise<string[]> {
  const home = alias(units, 'home_unit')
  const rows = await db.select({ tenant: tenancies.tenantName, name: units.name }).from(tenancyParkingUnits)
    .innerJoin(tenancies, eq(tenancyParkingUnits.tenancyId, tenancies.id))
    .innerJoin(home, eq(tenancies.unitId, home.id))
    .innerJoin(units, eq(tenancyParkingUnits.unitId, units.id))
    .where(ne(home.propertyId, units.propertyId))
  return rows.map((r) => `Dem Mietverhältnis „${r.tenant}“ ist der Stellplatz „${r.name}“ eines anderen Objekts zugeordnet.`).concat(await parkingOverlaps(db), await parkingWithoutRent(db))
}
