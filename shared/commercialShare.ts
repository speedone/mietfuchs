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
  c: Pick<CostItem, 'category' | 'key' | 'amountCents' | 'description'> & { operatingPower?: CostItem['operatingPower'] | null; sourceId?: string; wholeCents?: number },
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
  // dort am Tagesanteil (`commercialDeductionCents`), nicht am Betrag des Teils. Die Grenze ist dann die ganze Rechnung,
  // die Summe aller Teile der Quelle (`wholeCents`, Integrationsdurchsicht vor 0.26.0); kennt der Aufrufer sie nicht,
  // wird nicht gemessen.
  if (c.sourceId === undefined && Math.abs(share.amountCents) > Math.abs(c.amountCents)) return `${what}Der Betrag für Gewerbe ist höher als der Rechnungsbetrag.`
  if (c.sourceId !== undefined && c.wholeCents !== undefined && Math.abs(share.amountCents) > Math.abs(c.wholeCents)) return `${what}Der Betrag für Gewerbe ist höher als der Betrag der ganzen Rechnung.`
  return null
}

// Ein Teil derselben Rechnung in einer abgeschlossenen Abrechnung (zweite Durchsicht, S1), wie ihn
// `GET /api/costItems/:id/commercial-closed` nennt: auch der bearbeitete selbst (`own`), mit seinem Vorwegabzug und ob er
// nach Schlüssel und Kostenart einen tragen kann.
export type CommercialClosedPart = { id: string; label: string; own: boolean; carries: boolean; share: CommercialShare | null }

// Die Teile, deren Vorwegabzug sich ändert, wenn am bearbeiteten Teil `next` gespeichert wird; die eine Regel für
// `syncSourceCommercialShare` (Server, schreibt sie bzw. lehnt bei einem abgeschlossenen mit 409 ab) und den Hinweis im
// Formular (dritte Durchsicht, S1). Gleicht `next` dem gespeicherten Wert des bearbeiteten Teils (`own.share`), ändert sich
// nichts; ebenso, wenn `next` fehlt und der Teil keinen tragen kann (die Angabe fiel still weg). Sonst bekommt der eigene
// Teil `next`, ein übriger `next` nur, wenn er ihn tragen kann, sonst keinen; wer das schon hat, ändert sich nicht.
export function commercialChangingParts<T extends Pick<CommercialClosedPart, 'own' | 'carries' | 'share'>>(
  own: { share: CommercialShare | null; carries: boolean }, parts: readonly T[], next: CommercialShare | null,
): T[] {
  if (sameShare(own.share, next) || (next === null && !own.carries)) return []
  return parts.filter((p) => !sameShare(p.own || p.carries ? next : null, p.share))
}

// Die Zeiträume der abgeschlossenen Teile, die sich ändern würden (`commercialChangingParts`), je einmal.
export function commercialClosedLabels(
  own: { share: CommercialShare | null; carries: boolean }, closedParts: readonly CommercialClosedPart[], next: CommercialShare | null,
): string[] {
  return [...new Set(commercialChangingParts(own, closedParts, next).map((p) => p.label))]
}

export function sameShare(a: CommercialShare | null | undefined, b: CommercialShare | null | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

// Ein anderer Teil der Rechnung liegt in einer abgeschlossenen Abrechnung (Durchsicht von fix/vorwegabzug-teile, S1):
// Der Vorwegabzug gilt für die ganze Rechnung, ändern ließe er sich nur mit diesem Teil. Derselbe Satz als 409 des Servers
// und als Hinweis im Formular.
export const commercialClosedPartText = (label: string): string =>
  `Die Abrechnung ${label} ist abgeschlossen und bleibt, wie sie verschickt wurde; der Vorwegabzug gilt für die ganze Rechnung, also auch für ihren Teil darin. Öffnen Sie die Abrechnung ${label} wieder oder ändern Sie den Vorwegabzug nicht.`

// Der Betrag, der vorweg auf Gewerbe entfällt, in Cent, mit dem Vorzeichen der Position und nie über ihrem Betrag.
// Ein fester Betrag beschreibt die ganze Rechnung (`whole` in SPLIT_FIELDS): Ein Teil einer aufgeteilten Rechnung (#455,
// `sourceId`) trägt davon den Tagesanteil seines Zeitraums, wie er seinen Betrag trägt.
//
// **Die Teile ergeben zusammen genau den festen Betrag** (Durchsicht K1): gerundet wird fortlaufend über den
// Leistungszeitraum, der Teil vom Tag a bis zum Tag b trägt round(B × b/N) − round(B × (a − 1)/N). Die Teile einer
// Rechnung liegen in verschiedenen Abrechnungen und sehen einander nicht; fortlaufend gerundet braucht jeder nur seine
// eigene Spanne, weicht wie das Restcent-Verfahren höchstens um einen Cent vom genauen Wert ab, und die Summe über alle
// Teile ist B. Einzeln gerundet ergaben zwei Hälften von 1,01 € zusammen 1,02 €.
//
// `uncappedCents` ist der Betrag vor der Begrenzung auf den Betrag der Position: Ein Teil, dem nach Tagen mehr zufiele,
// als er kostet, wird begrenzt, und die Abrechnung nennt es (`commercial-share.capped`).
export function commercialDeduction(
  c: Pick<CostItem, 'amountCents' | 'category' | 'serviceFrom' | 'serviceTo' | 'sourceId'>,
  share: CommercialShare,
  period: { from: string; to: string },
): { cents: number; uncappedCents: number } {
  const uncappedCents = share.mode === 'percent'
    ? roundHalfAway((c.amountCents * share.basisPoints) / BASIS_POINTS_FULL)
    : (() => {
        const part = c.sourceId !== undefined ? partShare(c, period) : null
        if (!part || c.serviceFrom === undefined) return share.amountCents
        const from = c.serviceFrom > period.from ? c.serviceFrom : period.from
        const before = Math.round((Date.parse(`${from}T00:00:00Z`) - Date.parse(`${c.serviceFrom}T00:00:00Z`)) / 86400000)
        return roundHalfAway((share.amountCents * (before + part.days)) / part.of) - roundHalfAway((share.amountCents * before) / part.of)
      })()
  return { cents: Math.abs(uncappedCents) > Math.abs(c.amountCents) ? c.amountCents : uncappedCents, uncappedCents }
}

export function commercialDeductionCents(
  c: Pick<CostItem, 'amountCents' | 'category' | 'serviceFrom' | 'serviceTo' | 'sourceId'>,
  share: CommercialShare,
  period: { from: string; to: string },
): number {
  return commercialDeduction(c, share, period).cents
}

// Ein Prozentsatz in Worten der Oberfläche: 2.500 → „25“, 1.250 → „12,5“.
export function basisPointsText(bp: number): string {
  return String(bp / 100).replace('.', ',')
}
