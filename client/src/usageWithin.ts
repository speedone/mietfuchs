// Ob eine Einheit in einem Zeitraum vermietet oder selbst genutzt ist, gefragt aus der Oberfläche: Der Zeitraum kann
// aus einem Feld kommen, das noch niemand geprüft hat. Ein unlesbarer Tag heißt hier „nein“ (`readableOr`); die
// gemeinsamen Funktionen in shared/unitUsage.ts werfen dann, damit der Server nie still mit einer falschen Antwort rechnet.
import { readableOr } from '../../shared/time/day.ts'
import { rentedWithin as rented, selfUsedWithin as selfUsed, type UsageUnit } from '../../shared/unitUsage.ts'

export const rentedWithin = (u: UsageUnit, from: string, to: string): boolean => readableOr(() => rented(u, from, to), false)
export const selfUsedWithin = (u: UsageUnit, from: string, to: string): boolean => readableOr(() => selfUsed(u, from, to), false)
