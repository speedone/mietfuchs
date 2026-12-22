// Der Mieteinzug in einem anderen Programm am Objekt (#1119): Aus dem Häkchen `rentElsewhere` im Rumpf wird der Monat
// (rentElsewhere.ts), in derselben Schreibtransaktion wie das Speichern. Ändert er etwas, fragt der Server einmal nach (409,
// `question: 'rentElsewhere'`) und speichert erst mit `confirmRentElsewhere: true`.
import type { Database } from './client.ts'
import { readStock } from './read.ts'
import { earliestElsewhere, elsewhereQuestion } from '../rentElsewhere.ts'

export class RentElsewhereQuestion extends Error {
  status = 409
}
export class RentElsewhereError extends Error {
  status = 400
}

// `undefined`: Das Häkchen fehlt im Rumpf oder steht schon so; ein gesetzter Monat bleibt dann, wie er ist.
export async function rentElsewhereChange(db: Database, propertyId: string, body: object, today: string): Promise<string | null | undefined> {
  if (!Object.hasOwn(body, 'rentElsewhere')) return undefined
  const wanted: unknown = Reflect.get(body, 'rentElsewhere')
  if (typeof wanted !== 'boolean') throw new RentElsewhereError('„Die Mieten ziehe ich in einem anderen Programm ein“ ist ja oder nein.')
  const stock = await readStock(db)
  const property = stock.properties.find((p) => p.id === propertyId)
  if (!property || (property.rentElsewhereFrom !== undefined) === wanted) return undefined
  const earliest = wanted ? earliestElsewhere(stock, propertyId, today) : null
  if (Reflect.get(body, 'confirmRentElsewhere') !== true) {
    const question = elsewhereQuestion(stock, propertyId, today, earliest)
    if (question !== null) throw new RentElsewhereQuestion(question)
  }
  return earliest?.month ?? null
}
