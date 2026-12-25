// Zähler mit zwei Tarifen (#1023) in der Oberfläche: Eingegeben werden die beiden Stände, die das Gerät zeigt (HT und NT),
// gespeichert ihre Summe und der Teil NT (shared/tariffs.ts). Ohne React, damit die Regeln ohne DOM prüfbar sind.
import { needsBothTariffs, singleStandHint, standKind, tariffSum, tariffValue } from '../../shared/tariffs.ts'
import { parseQuantity } from './costForm'
import type { Meter, Reading } from './types'

export const TARIFF_HELP = 'Zeigt der Zähler zwei Stände (HT und NT), wählen Sie zwei Tarife. Mietfuchs fragt dann bei jeder Ablesung beide ab und verteilt ihre Summe.'

// Netzbetreiber ordnen 1.8.1 und 1.8.2 verschieden zu (gelesen am 25.12.2026: Bonn-Netz 1.8.1 = NT, MVV Netze 1.8.1 = HT), deshalb
// nennt der Hinweis keine Zuordnung, sondern wo sie steht.
export const TARIFF_CODES = 'Zeigt der Zähler Kennzahlen statt HT und NT: 1.8.1 und 1.8.2 sind die beiden Tarife. Welcher davon HT ist, ist je nach Netzbetreiber verschieden; vergleichen Sie mit den Ständen auf Ihrer Stromrechnung. 1.8.0 ist die Summe und gehört in keines der Felder. Verteilt wird die Summe; wichtig ist, die Tarife immer gleich zuzuordnen.'

/** HT und NT stehen nebeneinander, auch mit langer Beschriftung und am Handy (field-grid bräche um). */
export const TARIFF_PAIR = 'tariff-pair'

/** In Eingaben je Zähler steht der Stand NT unter diesem Schlüssel neben dem Stand HT. */
export const lowKey = (meterId: string): string => `${meterId}#nt`

export type Stand = { value: number; lowValue?: number }
export type StandProblem = { tariff: 'high' | 'low'; short: string; text: string }

// Zwei Felder, ein Stand. Beide leer heißt nicht abgelesen; eines leer ist nie 0.
export function parseTariffs(high: string, low: string): Stand | StandProblem | null {
  if (high.trim() === '' && low.trim() === '') return null
  const parsed = { high: parseQuantity(high), low: parseQuantity(low) }
  for (const [tariff, text, label] of [['high', high, 'HT'], ['low', low, 'NT']] as const) {
    if (text.trim() === '') return { tariff, short: `Stand ${label} fehlt`, text: `Bitte tragen Sie auch den Stand ${label} ein; der Zähler hat zwei Tarife.` }
    const n = parsed[tariff]
    if (n === null || n < 0) return { tariff, short: 'Keine Zahl', text: `Den Stand ${label} bitte als Zahl angeben, z. B. 1.234,5.` }
  }
  return parsed.high === null || parsed.low === null ? null : { value: tariffSum(parsed.high, parsed.low), lowValue: parsed.low }
}
export const isStandProblem = (s: Stand | StandProblem | null): s is StandProblem => s !== null && 'text' in s

export const tariffDay = (date: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '9999-12-31')
/** Zähler mit zwei Tarifen, die an diesem Tag nur einen Wert haben (vor der Umstellung oder dem Wechsel): was gemeint ist. */
export function singleHintsOn(meters: readonly Pick<Meter, 'id' | 'twoTariffs'>[], readings: readonly Reading[], date: string): Map<string, string> {
  return new Map(meters.flatMap((m): [string, string][] => {
    const hint = singleStandHint(standKind(m, tariffDay(date), readings.filter((r) => r.meterId === m.id)))
    return hint === null ? [] : [[m.id, hint]]
  }))
}

/** Welche der Zähler an diesem Tag beide Stände brauchen; ohne lesbares Datum gilt die jüngste Regel. */
export function bothTariffsOn(meters: readonly Pick<Meter, 'id' | 'twoTariffs'>[], readings: readonly Reading[], date: string): Set<string> {
  const day = tariffDay(date)
  return new Set(meters.filter((m) => m.twoTariffs && needsBothTariffs(m, day, readings.filter((r) => r.meterId === m.id))).map((m) => m.id))
}

const number = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 3 })
/** „HT 1.000, NT 500“ neben der Summe; null, wenn nur die Summe bekannt ist. */
export function tariffNote(r: { value: number; lowValue?: number | null }): string | null {
  const [high, low] = [tariffValue(r, 'high'), tariffValue(r, 'low')]
  return high === null || low === null ? null : `HT ${number(high)}, NT ${number(low)}`
}
/** Der Stand mit Einheit, bei zwei Tarifen mit beiden Ständen in Klammern. */
export function standText(r: { value: number; lowValue?: number | null }, unit: string): string {
  const note = tariffNote(r)
  return `${r.value.toLocaleString('de-DE')}${unit ? ` ${unit}` : ''}${note === null ? '' : ` (${note})`}`
}
