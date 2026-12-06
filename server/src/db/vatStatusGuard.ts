// Der Status des Vermieters beim Speichern (#316, Plan S1-4.2, E6): Eine Option setzt ihn, und ein Wechsel, der
// Mietverhältnisse mit Umsatzsteuer berührt, fragt nach (Spezifikation Abschnitt 4, „Beim Vermieter“). Gerechnet wird
// mit dem Status nur über shared/vat.ts.
import { eq } from 'drizzle-orm'
import type { LandlordVatStep, Property, Tenancy } from '../../../shared/types.ts'
import { landlordStatusAt, statusChangeTouches } from '../../../shared/vat.ts'
import type { Executor } from './client.ts'
import { properties, units } from './schema.ts'
import { readLandlordVatStatus, readProperties, readTenancies, readUnits } from './read.ts'
import { VatDataError, writeLandlordVatStatus, writePropertyVatStatus } from './vatData.ts'

// Zeile 5 der Tabelle in Abschnitt 4: Wer Umsatzsteuer vereinbart, ist kein Kleinunternehmer.
export const SMALL_BUSINESS_OPTION_TEXT = 'Mit einer Option sind Sie kein Kleinunternehmer (§ 19 Abs. 1 Satz 2 UStG). Haben Sie auf die Kleinunternehmerregelung verzichtet? Sonst fragen Sie bitte Ihren Steuerberater.'

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Wo der Status eines Objekts steht: am Objekt mit eigenen Angaben, sonst in den Einstellungen.
async function statusHome(db: Executor, propertyId: string): Promise<{ own: boolean, steps: LandlordVatStep[] }> {
  const [row] = await db.select({ own: properties.ownVatEntity }).from(properties).where(eq(properties.id, propertyId))
  if (row?.own === true) {
    const property = (await readProperties(db)).find((p) => p.id === propertyId)
    return { own: true, steps: property?.vatStatus ?? [] }
  }
  return { own: false, steps: await readLandlordVatStatus(db) }
}

// E6: Eine neue Stufe mit Option ab Monat M, an deren Erstem kein Status gilt, schreibt im selben Vorgang
// `{ from: M-01, status: 'regular' }`, am Objekt mit eigenen Angaben dort. Gilt dort Kleinunternehmer, fragt der Server
// nach (409 mit `smallBusiness`); `waiveSmallBusiness: true` im Rumpf heißt „verzichtet“ und setzt regelbesteuert.
// Nur neue Stufen: Ein Mietverhältnis aus einem Backup mit Option und Kleinunternehmer bleibt bearbeitbar, die Abrechnung
// meldet den Rückfall (`vat.option-small-business`).
export async function applyOptionStatus(db: Executor, before: Tenancy | null, after: Tenancy, body: unknown): Promise<void> {
  const fresh = (after.vat ?? []).filter((s) => s.treatment === 'opted' && !(before?.vat ?? []).some((b) => b.from === s.from && b.treatment === 'opted'))
  if (fresh.length === 0) return
  const [unit] = await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, after.unitId))
  if (!unit) return
  const home = await statusHome(db, unit.propertyId)
  const waived = typeof body === 'object' && body !== null && Reflect.get(body, 'waiveSmallBusiness') === true
  let steps = home.steps
  for (const step of fresh) {
    const day = `${step.from}-01`
    const status = landlordStatusAt(steps, day)
    if (status === 'regular') continue
    if (status === 'smallBusiness' && !waived) {
      const where = home.own ? 'am Objekt' : 'in den Einstellungen'
      throw new VatDataError(409, `Am ${germanDay(day)} sind Sie ${where} Kleinunternehmer. ${SMALL_BUSINESS_OPTION_TEXT} Gespeichert wurde nichts.`, { smallBusiness: true })
    }
    steps = [...steps.filter((s) => s.from !== day), { from: day, status: 'regular' as const }].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  }
  if (steps === home.steps) return
  if (home.own) await writePropertyVatStatus(db, unit.propertyId, steps)
  else await writeLandlordVatStatus(db, steps)
}

export type VatStatusTouch = { tenancyId: string, tenantName: string }

// Die Mietverhältnisse, die ein Wechsel des Status berührt; `propertyOf` grenzt auf die Objekte ein, deren Status sich
// ändert (in den Einstellungen: alle ohne eigene Angaben).
async function touchedBy(db: Executor, changed: (propertyId: string) => { before: readonly LandlordVatStep[], after: readonly LandlordVatStep[] } | null): Promise<VatStatusTouch[]> {
  const unitProperty = new Map((await readUnits(db)).map((u) => [u.id, u.propertyId]))
  const out: VatStatusTouch[] = []
  for (const t of await readTenancies(db)) {
    if ((t.vat?.length ?? 0) === 0) continue
    const propertyId = unitProperty.get(t.unitId)
    const change = propertyId === undefined ? null : changed(propertyId)
    if (change !== null && statusChangeTouches(t, change.before, change.after)) out.push({ tenancyId: t.id, tenantName: t.tenantName })
  }
  return out
}

function refuseTouch(touches: readonly VatStatusTouch[]): never {
  const names = touches.map((t) => `„${t.tenantName}“`).join(', ')
  throw new VatDataError(409,
    `Der geänderte Status zur Umsatzsteuer gilt auch für Monate, in denen ${touches.length === 1 ? 'das Mietverhältnis' : 'die Mietverhältnisse'} ${names} mit Umsatzsteuer vermietet ${touches.length === 1 ? 'ist' : 'sind'}. Damit ändert sich, ob Mietfuchs dort Umsatzsteuer berechnet. Bitte bestätigen Sie die Änderung.`,
    { vatStatusTouches: touches })
}

// Der Status der Einstellungen ändert sich (`PUT /api/settings`): ohne `confirmVatStatus: true` Rückfrage mit Liste.
export async function requireSettingsStatusConfirmed(db: Executor, before: readonly LandlordVatStep[], after: readonly LandlordVatStep[], confirmed: boolean): Promise<void> {
  if (confirmed) return
  const own = new Set((await readProperties(db)).filter((p) => p.ownVatEntity === true).map((p) => p.id))
  const touches = await touchedBy(db, (propertyId) => (own.has(propertyId) ? null : { before, after }))
  if (touches.length > 0) refuseTouch(touches)
}

// Der Status eines Objekts ändert sich (eigene Angaben an oder aus, eigene Stufen): ebenso.
export async function requirePropertyStatusConfirmed(db: Executor, before: Property, after: Property, confirmed: boolean): Promise<void> {
  if (confirmed) return
  const landlord = await readLandlordVatStatus(db)
  const effective = (p: Property): readonly LandlordVatStep[] => (p.ownVatEntity === true ? p.vatStatus ?? [] : landlord)
  const touches = await touchedBy(db, (propertyId) => (propertyId === before.id ? { before: effective(before), after: effective(after) } : null))
  if (touches.length > 0) refuseTouch(touches)
}
