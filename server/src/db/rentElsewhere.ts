// Der Mieteinzug in einem anderen Programm am Objekt (#1119): Aus dem Häkchen `rentElsewhere` im Rumpf wird der Monat
// (rentElsewhere.ts), in derselben Schreibtransaktion wie das Speichern. Ändert er etwas, fragt der Server einmal nach (409,
// `question: 'rentElsewhere'`) und speichert erst mit `confirmRentElsewhere: true`.
import type { Database, Executor } from './client.ts'
import { readProperties, readStock, type Stock } from './read.ts'
import type { Unit } from '../../../shared/types.ts'
import { euro } from '../../../shared/operatingPower.ts'
import { retentionToday } from '../retention.ts'
import { earliestElsewhere, elsewhereQuestion, germanDay, heldArrearsText, inLines, movedUnitQuestion } from '../rentElsewhere.ts'
import { tenantClaimsView } from '../tenantClaims.ts'
import { eq } from 'drizzle-orm'
import { tenantClaims } from './schema.ts'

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
  // Ein unlesbarer Monat zählt als keine Angabe (#1374); wer so speichert, nimmt ihn zurück
  if (property && !wanted && property.rentElsewhereFrom === undefined && (await readProperties(db)).some((p) => p.id === propertyId && p.rentElsewhereFrom !== undefined)) return null
  if (!property || (property.rentElsewhereFrom !== undefined) === wanted) return undefined
  if (!wanted) {
    const own = new Set(tenancyClaimsScope(stock, propertyId))
    const held = heldArrearsText(stock, (c) => own.has(c.tenancyId), 'Ohne die Angabe nehmen Mietrückstände aus einem anderen Programm keine Zahlungen an.',
      'Nehmen Sie die Angabe danach zurück und erfassen Sie gelöschte Zahlungen und Verrechnungen neu als Miete, sonst fehlen sie in der Steuer.')
    if (held !== null) throw new RentElsewhereHeld(held)
  }
  const earliest = wanted ? earliestElsewhere(stock, propertyId, today) : null
  if (Reflect.get(body, 'confirmRentElsewhere') !== true) {
    const question = elsewhereQuestion(stock, propertyId, today, earliest)
    if (question !== null) throw new RentElsewhereQuestion(question + (earliest === null ? '' : reopenedText(stock, propertyId, earliest.month)))
  }
  return earliest?.month ?? null
}

// Ohne die Angabe löst jedes Mietkonto einen Mietrückstand aus einem anderen Programm ab, mit ihr nur für die Monate, die es
// führt. Ein älterer steht danach wieder offen; wer ihn mangels Forderung als Miete erfasst hat, verlangte ihn sonst zweimal.
function reopenedText(stock: Stock, propertyId: string, from: string): string {
  const openIn = (s: Stock) => tenantClaimsView(s, propertyId).claims.filter((c) => c.kind === 'arrears' && !c.superseded && c.openCents > 0)
  const before = new Set(openIn(stock).map((c) => c.designation))
  const again = openIn({ ...stock, properties: stock.properties.map((p) => (p.id === propertyId ? { ...p, rentElsewhereFrom: from } : p)) }).filter((c) => !before.has(c.designation))
  if (again.length === 0) return ''
  return ` Wieder offen ist dann als Forderung:${inLines(again.map((c) => `${c.tenantName}: ${euro(c.openCents)} (Stand ${germanDay(c.date)})`))}` +
    'Haben Sie Zahlungen darauf als Miete erfasst, ändern Sie an ihnen danach die Art auf „Forderung“, sonst verlangen Sie den Betrag zweimal.'
}

const tenancyClaimsScope = (stock: Stock, propertyId: string): string[] => {
  const units = new Set((stock.units as Unit[]).filter((u) => u.propertyId === propertyId).map((u) => u.id))
  return stock.tenancies.filter((t) => units.has(t.unitId)).map((t) => t.id)
}

// Mietrückstände aus einem anderen Programm, die Buchungen annehmen, je Kennung mit der Antwort, ob das Konto sie ablöst.
async function arrearsStandings(db: Executor): Promise<{ stock: Stock; payable: Set<string>; superseded: Set<string> } | null> {
  const [any] = await db.select({ id: tenantClaims.id }).from(tenantClaims).where(eq(tenantClaims.kind, 'arrears')).limit(1)
  if (!any) return null
  const stock = await readStock(db)
  const claims = stock.properties.flatMap((p) => tenantClaimsView(stock, p.id).claims.filter((c) => c.kind === 'arrears' && c.claimId !== undefined))
  const idsOf = (list: typeof claims) => new Set(list.flatMap((c) => (c.claimId === undefined ? [] : [c.claimId])))
  return { stock, payable: idsOf(claims.filter((c) => c.payable)), superseded: idsOf(claims.filter((c) => c.superseded)) }
}

// Durchsicht M1: Schreibt `write` eine Miete, einen Umzug oder ein Mietende, kann das Mietkonto danach einen Mietrückstand
// aus einem anderen Programm ablösen, auf den schon gezahlt, verrechnet oder eine Rate vereinbart ist. Der Rest stünde
// nirgends mehr, die Zahlung in keinem Konto, und löschen ließe er sich nicht. Dann 409, der Wurf rollt alles zurück.
// Gemeint ist nur, was erst dieses Schreiben ablöst: Ein Bestand, der schon so ist (eingespieltes Backup), sperrt nichts.
// Um das ganze Schreiben einer Transaktion gelegt, nicht um einzelne Zeilen: Die Zahlung einer Verrechnung steht vor ihrer
// Kautionsbuchung da und sähe so lange wie eine Miete aus. Das Einspielen eines Backups und der Rücksprung prüfen es nicht.
export async function keepingArrears<T>(db: Executor, write: () => Promise<T>): Promise<T> {
  const before = await arrearsStandings(db)
  const result = await write()
  if (before === null || before.payable.size === 0) return result
  const after = await arrearsStandings(db)
  if (after === null) return result
  const lost = (c: { id: string }): boolean => before.payable.has(c.id) && !after.payable.has(c.id)
  const replaced = heldArrearsText(after.stock, (c) => lost(c) && after.superseded.has(c.id),
    'Mietfuchs führte danach auch die Monate dieses Mietrückstands im Mietkonto, und er stünde dort ein zweites Mal.',
    'Speichern Sie danach hier noch einmal und erfassen Sie gelöschte Zahlungen und Verrechnungen neu als Miete, sonst fehlen sie in der Steuer. Erfassen Sie gerade eine Zahlung auf den Mietrückstand selbst, wählen Sie stattdessen die Art „Forderung“.')
  const refused = replaced ?? heldArrearsText(after.stock, lost, 'Im neuen Objekt nimmt ein Mietrückstand aus einem anderen Programm keine Zahlungen an.')
  if (refused !== null) throw new RentElsewhereHeld(refused)
  return result
}

// Eine Wohnung hat in dieser Transaktion das Objekt gewechselt (`before` und `after`): Steht am neuen eine andere Angabe
// oder führt es Monate einer Ratenvereinbarung nicht (#1188), fragt der Server einmal nach. Nach allen Prüfungen des Wechsels, der Wurf rollt ihn zurück.
export async function askMovedUnit(db: Executor, before: Pick<Unit, 'id' | 'propertyId'>, body: unknown): Promise<void> {
  const stock = await readStock(db)
  // Ohne die Angabe fragt nur, wer eine Ratenvereinbarung hat (#1188)
  if (!stock.properties.some((p) => p.rentElsewhereFrom !== undefined) && !(stock.installmentPlans ?? []).some((p) => p.subject === 'arrears')) return
  const units: Unit[] = stock.units
  if (typeof body === 'object' && body !== null && Reflect.get(body, 'confirmRentElsewhere') === true) return
  const was = { ...stock, units: units.map((u) => (u.id === before.id ? { ...u, propertyId: before.propertyId } : u)) }
  const question = movedUnitQuestion(was, stock, before.id, retentionToday())
  if (question !== null) throw new RentElsewhereQuestion(question)
}
