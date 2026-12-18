// Vorwegabzug für Gewerbeeinheiten (#1015, Entwurf docs/superpowers/specs/2026-12-18-vorwegabzug-design.md).
//
// Je Kostenposition entfällt ein fester Betrag oder ein Prozentsatz der Rechnung vorweg auf die Einheiten, die im
// Zeitraum als Gewerbe gewählt sind; der Rest wird mit dem Schlüssel der Position unter den übrigen Einheiten verteilt.
// Ohne Angabe gibt es keinen Vorwegabzug, und alles rechnet wie vorher. Regel, Prüfung und Betrag stehen hier einmal,
// weil Server (Speichern, Berechnung) und Kostenformular dasselbe meinen müssen.

import { GEWERBE_ONLY_CATEGORY, isNotAllocable, isReserveCategory } from './categories.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { partShare } from './splitPart.ts'
import type { CommercialShare, CostItem, CostKey } from './types.ts'
import { roundHalfAway } from './vat.ts'

// Ein Prozentsatz in Hundertstel Prozent (Basispunkte): 2.500 = 25 %. Ganze Zahl, damit nichts als Fließkomma gespeichert
// wird; zwei Nachkommastellen genügen jeder Schätzung.
export const BASIS_POINTS_FULL = 10000

// Schlüssel, bei denen der Vorwegabzug geht: Ihre Verteilbasis entsteht aus den beteiligten Einheiten, der Rest lässt
// sich also unter den übrigen Einheiten verteilen. Nicht bei Verbrauch (dafür gibt es den Bezugszähler mit verteiltem
// Rest, #98, BGH VIII ZR 69/09), Direktzuordnung, vereinbarten Anteilen, Einzelbeträgen, Gemeinschaft und der eigenen
// Heizkostenabrechnung: Dort ist der Anteil jeder Einheit schon festgelegt.
export const COMMERCIAL_SHARE_KEYS: readonly CostKey[] = ['area', 'units', 'persons', 'devices']

// Ob eine Position einen Vorwegabzug tragen kann. Heizkosten verteilt die Heizkostenverordnung (Vorerfassung nach § 5
// Abs. 7 HeizkostenV, docs/heizung.md); nicht Umlagefähiges und Rücklage verteilt niemand; „nur Gewerbe laut Vertrag“
// geht ohnehin nur an Gewerbe; Betriebsstrom ist ein Teil einer anderen Rechnung.
export function allowsCommercialShare(c: Pick<CostItem, 'category' | 'key'> & { operatingPower?: CostItem['operatingPower'] | null }): boolean {
  return COMMERCIAL_SHARE_KEYS.includes(c.key) &&
    c.category !== HEATING_CATEGORY && c.category !== GEWERBE_ONLY_CATEGORY &&
    !isNotAllocable(c.category) && !isReserveCategory(c.category) &&
    (c.operatingPower ?? null) === null
}

// Warum die Angabe nicht gespeichert werden kann, oder `null`. Derselbe Satz am Feld und als 400 des Servers.
export function commercialShareProblem(
  c: Pick<CostItem, 'category' | 'key' | 'amountCents' | 'description'> & { operatingPower?: CostItem['operatingPower'] | null; sourceId?: string },
  share: CommercialShare,
): string | null {
  const what = `„${c.description || 'Kostenposition'}“: `
  if (!allowsCommercialShare(c)) {
    return `${what}Einen Vorwegabzug für Gewerbe gibt es nur bei umlagefähigen Kosten, verteilt nach Fläche, Personen, Einheiten oder Anzahl der Geräte. Heizkosten verteilt die Heizkostenverordnung.`
  }
  if (share.mode === 'percent') {
    if (!Number.isInteger(share.basisPoints) || share.basisPoints <= 0 || share.basisPoints > BASIS_POINTS_FULL) {
      return `${what}Der Anteil für Gewerbe liegt über 0 und höchstens bei 100 %.`
    }
    return null
  }
  if (!Number.isInteger(share.amountCents) || share.amountCents === 0) return `${what}Tragen Sie den Betrag für Gewerbe ein; er ist nicht 0.`
  if (Math.sign(share.amountCents) !== Math.sign(c.amountCents)) {
    return `${what}Der Betrag für Gewerbe hat ein anderes Vorzeichen als der Rechnungsbetrag. Bei einer Gutschrift ist auch er negativ.`
  }
  // Ein Teil einer aufgeteilten Rechnung (#455) trägt den festen Betrag der ganzen Rechnung (`whole`); gemessen wird er
  // dort am Tagesanteil (`commercialDeductionCents`), nicht am Betrag des Teils.
  if (c.sourceId === undefined && Math.abs(share.amountCents) > Math.abs(c.amountCents)) return `${what}Der Betrag für Gewerbe ist höher als der Rechnungsbetrag.`
  return null
}

// Der Betrag, der vorweg auf Gewerbe entfällt, in Cent, mit dem Vorzeichen der Position und nie über ihrem Betrag.
// Ein fester Betrag beschreibt die ganze Rechnung (`whole` in SPLIT_FIELDS): Ein Teil einer aufgeteilten Rechnung (#455,
// `sourceId`) trägt davon den Tagesanteil seines Zeitraums, wie er seinen Betrag trägt.
export function commercialDeductionCents(
  c: Pick<CostItem, 'amountCents' | 'category' | 'serviceFrom' | 'serviceTo' | 'sourceId'>,
  share: CommercialShare,
  period: { from: string; to: string },
): number {
  const raw = share.mode === 'percent'
    ? (c.amountCents * share.basisPoints) / BASIS_POINTS_FULL
    : (() => {
        const part = c.sourceId !== undefined ? partShare(c, period) : null
        return part ? (share.amountCents * part.days) / part.of : share.amountCents
      })()
  const cents = roundHalfAway(raw)
  return Math.abs(cents) > Math.abs(c.amountCents) ? c.amountCents : cents
}

// Ein Prozentsatz in Worten der Oberfläche: 2.500 → „25“, 1.250 → „12,5“.
export function basisPointsText(bp: number): string {
  return String(bp / 100).replace('.', ',')
}
