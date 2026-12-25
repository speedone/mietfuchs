// Der Schlüssel „nach Anzahl der Geräte“ (#801, Entwurf docs/superpowers/specs/2026-12-04-wartung-design.md, 7), was
// Berechnung, Server und Oberfläche gleich sehen müssen: welche Arten dafür taugen, welches Gerät zählt und von wann bis
// wann, und wie die Art im Text heißt.
//
// **Welche Arten**: nur solche, die an einer Wohnung stehen können (Geräte am Haus zählen nie, Entwurf 7.1, E7), und
// nie „Sonstiges“, weil das Ungleiches zusammenwürfe.
import { isCalendarMonth } from './calendarDay.ts'
import { lastDay } from './time/month.ts'
import { EQUIPMENT_KINDS, kindSpec } from './maintenance/catalog.ts'
import type { Equipment, EquipmentKind } from './types.ts'

export const DEVICE_KEY_KINDS: readonly EquipmentKind[] = EQUIPMENT_KINDS.filter((k) => k.place !== 'property' && k.kind !== 'other').map((k) => k.kind)
export const isDeviceKeyKind = (k: unknown): k is EquipmentKind => typeof k === 'string' && DEVICE_KEY_KINDS.some((x) => x === k)

// Die Mehrzahl im Dativ für „3 von 12 Rauchwarnmeldern“: endet die Mehrzahl auf n oder s, bleibt sie, sonst ein n dazu
// (Fenster → Fenstern, Bäder → Bädern, Bodenbeläge → Bodenbelägen).
export function deviceDative(kind: EquipmentKind): string {
  const plural = kindSpec(kind).plural
  return /[ns]$/.test(plural) ? plural : `${plural}n`
}

// Die Mehrzahl im Nominativ, für Sätze wie „keine Rauchwarnmelder eingetragen“.
export const devicePlural = (kind: EquipmentKind): string => kindSpec(kind).plural

// Was im Schlüssel zählt (Entwurf 7.1): Geräte an einer Wohnung, nicht vom Mieter eingebaut (er wartet sie selbst, BGH
// VIII ZR 315/09 Rn. 12, Auslegung) und nicht in der Zuständigkeit des Mieters; Geräte am Haus nie (E7). Hat der Vermieter
// ein vom Mieter eingebautes Gerät erstattet (`tenantReimbursed`), zählt es wie seines (Durchsicht K2): Mit der Erstattung
// gilt es als vom Vermieter geschaffen, wie bei der Mieterhöhung (BGH VIII ZR 52/18, Entwurf E23, Auslegung). Liegt die
// Wartung trotzdem beim Mieter (`responsible: 'tenant'`), zählt es weiter nicht.
export function countsForDeviceKey(e: Pick<Equipment, 'unitId' | 'ownership' | 'responsible' | 'quantity' | 'tenantReimbursed'>): boolean {
  const byTenant = e.ownership === 'tenant' && e.tenantReimbursed !== true
  return e.unitId !== null && !byTenant && e.responsible !== 'tenant' && e.quantity > 0
}

// Erster und letzter Tag, an dem ein Gerät zählt (Entwurf 4.1): ein Einbau ab dem Ersten des Jahres bzw. Monats, ein
// Ausbau bis zu dessen Letztem. `null`: ohne Angabe (seit jeher bzw. noch eingebaut). Anders als `endOf` in
// shared/equipment.ts der wirkliche letzte Tag des Monats, denn hier wird mit Tagen gerechnet.
export function deviceSpan(e: Pick<Equipment, 'installedOn' | 'removedOn'>): { from: string | null; to: string | null } {
  const from = e.installedOn ? firstDayOf(e.installedOn) : null
  const to = e.removedOn ? lastDayOf(e.removedOn) : null
  return { from, to }
}

function firstDayOf(d: string): string {
  return d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d
}
function lastDayOf(d: string): string {
  if (d.length === 4) return `${d}-12-31`
  if (d.length === 7) {
    // Ein Monat, den es nicht gibt, bleibt Text; verglichen wird danach Zeichen für Zeichen.
    return isCalendarMonth(d) ? lastDay(d) : `${d}-31`
  }
  return d
}
