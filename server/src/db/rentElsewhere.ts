// Der Mieteinzug in einem anderen Programm am Objekt (#1119): Aus dem Häkchen `rentElsewhere` im Rumpf wird der Monat
// (rentElsewhere.ts), in derselben Schreibtransaktion wie das Speichern. Ändert er etwas, fragt der Server einmal nach (409,
// `question: 'rentElsewhere'`) und speichert erst mit `confirmRentElsewhere: true`.
import type { Database, Executor } from './client.ts'
import { readStock, type Stock } from './read.ts'
import type { Unit } from '../../../shared/types.ts'
import { retentionToday } from '../retention.ts'
import { earliestElsewhere, elsewhereQuestion, heldArrearsText, movedUnitQuestion } from '../rentElsewhere.ts'
import { tenantClaimsView } from '../tenantClaims.ts'

export class RentElsewhereQuestion extends Error {
  status = 409
}
export class RentElsewhereError extends Error {
  status: 400 | 409 = 400
}
// Nicht zu bestätigen: Erst sind Buchungen zu löschen (Teil 2, M3).
export class RentElsewhereHeld extends RentElsewhereError {
  override status = 409 as const
}

// Das Häkchen im Rumpf, `undefined` ohne; vor dem Anlegen eines Objekts gelesen, damit ein unlesbares keines hinterlässt.
export function wantsRentElsewhere(body: object): boolean | undefined {
  if (!Object.hasOwn(body, 'rentElsewhere')) return undefined
  const wanted: unknown = Reflect.get(body, 'rentElsewhere')
  if (typeof wanted !== 'boolean') throw new RentElsewhereError('„Die Mieten ziehe ich in einem anderen Programm ein“ ist ja oder nein.')
  return wanted
}

// `undefined`: Das Häkchen fehlt im Rumpf oder steht schon so; ein gesetzter Monat bleibt dann, wie er ist.
export async function rentElsewhereChange(db: Database, propertyId: string, body: object, today: string): Promise<string | null | undefined> {
  const wanted = wantsRentElsewhere(body)
  if (wanted === undefined) return undefined
  const stock = await readStock(db)
  const property = stock.properties.find((p) => p.id === propertyId)
  if (!property || (property.rentElsewhereFrom !== undefined) === wanted) return undefined
  if (!wanted) {
    const own = new Set(tenancyClaimsScope(stock, propertyId))
    const held = heldArrearsText(stock, (c) => own.has(c.tenancyId), 'Ohne die Angabe nehmen Mietrückstände aus einem anderen Programm keine Zahlungen an.')
    if (held !== null) throw new RentElsewhereHeld(held)
  }
  const earliest = wanted ? earliestElsewhere(stock, propertyId, today) : null
  if (Reflect.get(body, 'confirmRentElsewhere') !== true) {
    const question = elsewhereQuestion(stock, propertyId, today, earliest)
    if (question !== null) throw new RentElsewhereQuestion(question)
  }
  return earliest?.month ?? null
}

const tenancyClaimsScope = (stock: Stock, propertyId: string): string[] => {
  const units = new Set((stock.units as Unit[]).filter((u) => u.propertyId === propertyId).map((u) => u.id))
  return stock.tenancies.filter((t) => units.has(t.unitId)).map((t) => t.id)
}

// Eine Wohnung hat in dieser Transaktion das Objekt gewechselt (`before` und `after`): Steht am neuen eine andere Angabe,
// fragt der Server einmal nach. Nach allen Prüfungen des Wechsels, der Wurf rollt ihn zurück.
export async function askMovedUnit(db: Executor, before: Pick<Unit, 'id' | 'propertyId'>, body: unknown): Promise<void> {
  const stock = await readStock(db)
  if (!stock.properties.some((p) => p.rentElsewhereFrom !== undefined)) return
  const units: Unit[] = stock.units
  const now = units.find((u) => u.id === before.id)?.propertyId
  if (now !== undefined && (stock.tenantClaims ?? []).some((c) => c.kind === 'arrears')) {
    const moved = new Set(stock.tenancies.filter((t) => t.unitId === before.id).map((t) => t.id))
    const payable = new Set(tenantClaimsView(stock, now).claims.flatMap((c) => (c.payable && c.claimId !== undefined ? [c.claimId] : [])))
    const held = heldArrearsText(stock, (c) => moved.has(c.tenancyId) && !payable.has(c.id), 'Im neuen Objekt nimmt ein Mietrückstand aus einem anderen Programm keine Zahlungen an.')
    if (held !== null) throw new RentElsewhereHeld(held)
  }
  if (typeof body === 'object' && body !== null && Reflect.get(body, 'confirmRentElsewhere') === true) return
  const was = { ...stock, units: units.map((u) => (u.id === before.id ? { ...u, propertyId: before.propertyId } : u)) }
  const question = movedUnitQuestion(was, stock, before.id, retentionToday())
  if (question !== null) throw new RentElsewhereQuestion(question)
}
