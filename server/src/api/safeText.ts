// Texte der Abrechnung ohne das Recht auf Namen (#1244). Rechenweg, Bezugsgröße, Schlüssel und Kostenart mischen Sätze von
// Mietfuchs mit Freitext des Vermieters (Beschreibungen, Namen von Wohnungen und Zählern, Notizen).
//
// **Freigegeben wird nur, was ganz einer bekannten Form entspricht**, nie „alles außer Namen“: Freitext lässt sich nicht
// erkennen, auch eine Telefonnummer sieht aus wie eine Zahl. Was fehlt, sagt `stepsComplete`. Ändert calc.ts einen Text,
// fällt er hier weg und nie durch; api-schnittstelle-namen.test.ts hält beides.
import type { CalcStep, SettlementRow } from '../../../shared/types.ts'
import { CATEGORIES } from '../../../shared/categories.ts'
import { KEY_LABELS } from '../calc.ts'

const NUM = '-?\\d{1,3}(?:\\.\\d{3})*(?:,\\d{1,6})?'
const EUR = `${NUM} €`
const DAY = '\\d{2}\\.\\d{2}\\.(?:\\d{4})?'
const SPAN = `(?: ${DAY}(?:–${DAY})?)?`
const UNIT = '(?:m²|m³|MEA|Einheiten|Personentagen|kWh|MWh)'
const PART = `(?: · (?:\\d+/\\d+ Tage|${NUM} von ${NUM} ‰ Gradtage))?`
const SHARE = `${NUM} von ${NUM} ${UNIT}${SPAN}(?: \\(davon ${NUM} Leerstand\\)|, davon ${NUM} % für dieses Zimmer| \\((?:Hauptzähler|gemessen)\\))?${PART}`
const BASIS = `${SHARE}(?:; ${SHARE})*`
const BY = '(?:umbautem Raum|Fläche)'

const forms = (...patterns: string[]): RegExp => new RegExp(`^(?:${patterns.join('|')})$`)
const MEASURE = '(?:MEA|m²|Einheiten)'
const BASIS_FORM = forms(
  BASIS,
  `${NUM} % vereinbart${PART}`,
  'laut Einzelabrechnung',
  'laut Abrechnung des Messdienstes',
  'nach Ihrem Anteil an den (?:Brennstoffkosten|Heizkosten|Heizkosten Ihrer Wohnung)',
  `nach Heizkostenverordnung, (?:Heizung|Warmwasser|Heizung und Warmwasser) ${NUM} %`,
  `${NUM} von ${NUM} ${MEASURE} · Kosten der Gemeinschaft ${EUR}(?: · angesetzt laut Hausgeldabrechnung)?${PART}`,
)
const FUEL_METHOD = '(?:eingetragener Anteil|nach Zählerstand|ganz in der Heizperiode|nach Teilmengen laut Rechnung|nach den Gradtagzahlen des Orts|nach der Gradtagszahlentabelle)'
const LABELS: Record<string, RegExp> = {
  Rechnungsbetrag: forms(EUR),
  'Kosten der Gemeinschaft': forms(EUR),
  'Angesetzt laut Hausgeldabrechnung': forms(EUR),
  Rechnung: forms(`${EUR} × ${NUM} % = ${EUR}`),
  Einzelbetrag: forms(`${EUR} laut Einzelabrechnung`),
  'Anteil an der Verteilbasis': BASIS_FORM,
  'Ergebnis, auf Cent gerundet': forms(EUR, `${EUR} \\(Restcent-Verfahren: rechnerisch ${EUR}; damit die Anteile zusammen genau den Rechnungsbetrag ergeben, weicht dieser Anteil um einen Cent von der gewöhnlichen Rundung ab\\)`),
  'davon Lohnanteil nach § 35a EStG': forms(
    EUR,
    `${EUR} \\(rechnerisch ${EUR}; Restcent: damit die Lohnanteile zusammen genau den Lohnanteil der Rechnung ergeben, ist dieser einen Cent (?:höher|geringer) als gewöhnlich gerundet\\)`,
    `${EUR} \\(rechnerisch ${EUR}; ein Lohnanteil liegt nie über dem Kostenanteil, deshalb ist er auf diesen begrenzt\\)`,
  ),
  'Anteil an der Gemeinschaft': forms(`${NUM} von ${NUM} ${MEASURE} × ${EUR} = ${EUR}`),
  'Anteil der Rechnung': forms(`${EUR} × ${NUM} ‰ \\(${FUEL_METHOD}\\) = ${EUR}`),
  'Aus dem Vorrat': forms(`Anfangsbestand ${NUM} (?:l|kg|t|m³|rm|srm|kWh), ${EUR}(?:, eingefroren mit der Abrechnung der Vorperiode)?`),
  'Im Vorrat': forms(`Endbestand ${NUM} (?:l|kg|t|m³|rm|srm|kWh), ${EUR}, zu den Preisen der jüngsten Lieferungen bewertet(?:, wie ihn die abgeschlossene Folgeperiode übernommen hat)?`),
  'abzüglich Hauswarttätigkeit': forms(`\\d+ von \\d+ Tagen selbst erledigt: ${EUR} × \\d+/\\d+ = ${EUR} trägt der Vermieter`),
  'abzüglich Tage ohne Gewerbe': forms(`${EUR} trägt der Vermieter \\(die Einheit ist nicht im ganzen Zeitraum Gewerbe\\)`),
  Warmwasseranteil: forms(`${NUM} % \\((?:aus dem gemessenen Warmwasser berechnet|aus der Wohnfläche berechnet|gemessen)\\)`),
  'Ihr Anteil nach Heizkostenverordnung': forms(`${NUM} %`),
  'Zum Vergleich zeitanteilig': forms(`${NUM} %, ${EUR} \\(§ 9b Abs\\. 2 HeizkostenV\\)`),
  'Zum Vergleich nach Gradtagen': forms(`${NUM} %, ${EUR} \\(§ 9b Abs\\. 2 HeizkostenV\\)`),
  'CO₂-Anteil des Vermieters': forms(`${EUR} × ${NUM} % = ${EUR}`),
  'CO₂-Anteil des Vermieters laut Abrechnung': forms(EUR),
  'CO₂-Anteil des Vermieters für Ihre Wohnung': forms(`${EUR} × ${NUM} % = ${EUR}`),
  'Ihr Teil davon': forms(`${EUR} × ${EUR} ÷ ${EUR} = ${EUR}`, `${EUR} laut Abrechnung des Messdienstes`, `${EUR} nach den Rechnungen Ihrer Wohnung`),
  'Ihr Anteil netto': forms(EUR),
  'darin Umsatzsteuer': forms(`${EUR}(?: \\(von ${EUR} auf der Rechnung, im Verhältnis Ihres Anteils\\))?`),
}
for (const pot of ['Heizung', 'Warmwasser']) {
  LABELS[`Grundkosten ${pot}`] = forms(SHARE)
  LABELS[`Verbrauchskosten ${pot}`] = forms(
    `${NUM} von ${NUM} ${UNIT}(?: \\(geschätzt nach § 9a HeizkostenV\\))?`,
    `kein Verbrauch erfasst, nur nach ${BY} verteilt`,
    'keine: nach der Vereinbarung \\(§ 2 HeizkostenV\\) nur nach Wohnfläche verteilt',
  )
  LABELS[`Anteil nach Verbrauch ${pot}`] = forms(`${NUM} %`)
}

const FIXED_KEY_LABELS = new Set([
  ...Object.values(KEY_LABELS), 'Abgrenzung der Brennstoffkosten', 'Bestandsrechnung', 'CO₂-Kostenaufteilung', 'Kostenaufteilung nach § 5a', 'Erstattung',
])
export const safeKeyLabel = (row: Pick<SettlementRow, 'key' | 'keyLabel'>): string =>
  (FIXED_KEY_LABELS.has(row.keyLabel) ? row.keyLabel : (row.key && KEY_LABELS[row.key]) || 'Anderer Schlüssel')

// Die Kostenart ist in der Datenbank freier Text; über die Liste hinaus nennt sie womöglich eine Firma
export const safeCategory = (category: string): string => (CATEGORIES.includes(category) ? category : 'Andere Kostenart')

export const safeBasis = (text: string): string | null => (BASIS_FORM.test(text) ? text : null)

function safeStep({ label, value }: CalcStep): CalcStep | null {
  if (label === 'Umlageschlüssel') return FIXED_KEY_LABELS.has(value) ? { label, value } : null
  return Object.hasOwn(LABELS, label) && LABELS[label].test(value) ? { label, value } : null
}
export function safeSteps(steps: readonly CalcStep[]): { steps: CalcStep[], complete: boolean } {
  const kept = steps.map(safeStep).filter((s) => s !== null)
  return { steps: kept, complete: kept.length === steps.length }
}
