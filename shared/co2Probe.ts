// Die Probe der CO₂-Angaben beim Messdienst (Heizung PR 6, Entwurf 7.3, G-B3, W9). Server
// (Berechnung) und Oberfläche (Probe in der Karte „CO₂-Kosten“) rechnen mit derselben Funktion.
//
// S ist die gedruckte Kostensumme der Nutzer, also sind der Betrag der Positionen und S + L beide
// Kostensummen, ohne Rundung der Nutzerzeilen dazwischen. Spielraum gibt es deshalb nur für die
// Rundung von L (1 ct) und, bei den eingetragenen Einzel- und Eigenbeträgen, für die Rundung der
// Nutzerzeilen: vier je Nutzeinheit, weil Messdienste Grund- und Verbrauchsanteil je Heizung und
// Warmwasser getrennt ausweisen, je höchstens ein halber Cent (NE · 2 ct). Ist S geschätzt („Ich
// finde diese Zeile nicht“, R6), gilt dieser Spielraum auch für den Betrag.
//
// Geprüft werden nur die Messdienstpositionen des Topfs, also die mit Einzelbeträgen; eine
// Gutschrift des Versorgers oder eine Wartung daneben gehört nicht zur Abrechnung des Messdienstes.
import { NO_MARKS, type TextMarks } from './noticeText.ts'

export type ProbeItem = { amountCents: number; tenancyAmounts?: Readonly<Record<string, number>> | null; selfAmounts?: Readonly<Record<string, number>> | null }
export type ProbeInput = { deducted: boolean; items: readonly ProbeItem[]; usersTotalCents: number; landlordCents: number; unitsCount: number; approx: boolean }
export type ProbeResult = { ok: boolean; itemsCents: number; expectedCents: number; itemsOk: boolean; enteredCents: number; enteredOk: boolean; toleranceCents: number }

const L_ROUNDING_CENTS = 1
const ROUNDINGS_PER_UNIT = 4
const HALF_CENT = 0.5

// Die Beschriftung der Abzugszeile je Mieter beim reinen Ausweis (Entwurf 7.5); die Berechnung
// schreibt sie, Anleitung und Oberfläche nennen sie.
export const CO2_RELIEF_LABEL = 'CO₂-Kosten: Anteil des Vermieters'

// „Liegt bei“ (#704, `serviceEnclosed`): Nur nach der Antwort „Ja, es gibt eine Abzugszeile“ wählt der Vermieter, ob er
// die Angaben der Abrechnung einträgt (`serviceDeducted`, Mietfuchs prüft und druckt) oder nicht einträgt, weil die
// Heizkostenabrechnung des Messdienstes jeder Abrechnung beiliegt (`serviceEnclosed`: keine Probe, keine Buchung). Bei
// „nur ausgewiesen“ gibt es die Wahl nicht (Durchsicht M1): Dort enthalten die Beträge je Mieter den Anteil des
// Vermieters, und ohne Buchung trügen die Mieter ihn mit. Karte, `co2.sum-check`, Lexikon und Anleitung nennen die
// Beschriftungen wörtlich. Bei einer Eigentumswohnung rechnet die Gemeinschaft ab.
export const CO2_DEDUCTED_LABEL = 'Ja, es gibt eine Abzugszeile'
export const CO2_SHOWN_LABEL = 'Nein, die CO₂-Kosten sind nur ausgewiesen'
export const CO2_ENTER_LABEL = 'Angaben aus der Abrechnung hier eintragen (Mietfuchs prüft und druckt die CO₂-Aufteilung)'
// Kurz genug, dass die gewählte Angabe am Handy (390 px) ganz im Auswahlfeld steht (Sichtprüfung vor 0.19); was „liegt
// bei“ voraussetzt und bewirkt, sagt der Satz darunter.
export const CO2_ENCLOSED_LABEL = 'Nein, Messdienstabrechnung liegt bei'
export const CO2_ENCLOSED_LABEL_HOMEOWNERS = 'Nein, Einzelabrechnung liegt bei'
// Die Voraussetzung von „liegt bei“, wortgleich in Karte und Hinweis `co2.service-enclosed`. Die Karte zeigt den ersten
// Satz offen und die Folge unter „Mehr dazu“, der Hinweis beide zusammen.
export const enclosedPremise = (homeowners = false): string =>
  `Das setzt voraus, dass ${homeowners ? 'die Gemeinschaft' : 'der Messdienst'} den CO₂-Anteil des Vermieters vor der Verteilung abgezogen hat und die Beträge je Mieter ihn nicht enthalten.`
export const ENCLOSED_SHOWN_ONLY = 'Weist die Abrechnung den Anteil nur aus, muss Mietfuchs ihn abziehen, sonst tragen die Mieter ihn mit.'
export const enclosedCondition = (homeowners = false): string => `${enclosedPremise(homeowners)} ${ENCLOSED_SHOWN_ONLY}`
// Der Weg zu „liegt bei“ in einem Satzteil, für die Texte, die dorthin führen.
export const enclosedWay = (homeowners = false): string =>
  `nach „${CO2_DEDUCTED_LABEL}“ die Angabe „${homeowners ? CO2_ENCLOSED_LABEL_HOMEOWNERS : CO2_ENCLOSED_LABEL}“`
// Warum die Probe mit einem Sammelbetrag nicht aufgehen kann, für Karte und Meldung. `names`: die Positionen mit dem
// Haken, schon in Anführungszeichen und verbunden. Bei „nur ausgewiesen“ passt der Sammelbetrag gar nicht: Dann muss
// Mietfuchs den Anteil des Vermieters abziehen, und das geht nur an einer Position ohne Wasser.
// `m`: die Marken der Gliederung (#1014), nur im Hinweis der Berechnung.
export const includesWaterProbeText = (names: string, several: boolean, homeowners = false, m: TextMarks = NO_MARKS): string =>
  `${m.finding}${names} ${several ? 'enthalten' : 'enthält'} nach Ihrer Angabe auch Kaltwasser und Abwasser; die Probe vergleicht den Betrag aber mit den Kosten für Heizung und Warmwasser allein und kann so nicht aufgehen. ` +
  `${m.todo}Hat ${homeowners ? 'die Gemeinschaft' : 'der Messdienst'} den CO₂-Anteil des Vermieters vor der Verteilung abgezogen, wählen Sie auf der Seite Heizkosten in der Karte „CO₂-Kosten“ ${enclosedWay(homeowners)}. ` +
  'Weist die Abrechnung den Anteil nur aus, passt der Sammelbetrag nicht: Erfassen Sie dann Heizung und Warmwasser und das Wasser als getrennte Positionen, damit Mietfuchs den Anteil des Vermieters abziehen kann.'
// Der Zusatz zum Steuerrat bei „liegt bei“ (Durchsicht M2), wortgleich in Hinweis, Karte, Lexikon und Anleitung.
export const ENCLOSED_SELF_USED = 'Setzen Sie den CO₂-Anteil des Vermieters als Werbungskosten an, tragen Sie den Eigenbetrag Ihrer selbst bewohnten Wohnung um den Teil erhöht ein, der auf sie entfällt; er ist privat.'
// Das Feld der Karte „CO₂-Kosten“ für den Ausstoß; `co2.classification-incomplete` nennt es wörtlich.
export const CO2_EMISSIONS_FIELD = 'CO₂-Ausstoß insgesamt laut Abrechnung (kg)'

const positive = (amounts: Readonly<Record<string, number>> | null | undefined): number =>
  Object.values(amounts ?? {}).reduce((a, c) => a + Math.max(0, c), 0)

export const itemsCentsOf = (items: readonly ProbeItem[]): number => items.reduce((a, c) => a + c.amountCents, 0)
export const enteredCentsOf = (items: readonly ProbeItem[]): number =>
  items.reduce((a, c) => a + positive(c.tenancyAmounts) + positive(c.selfAmounts), 0)

export function serviceProbe(p: ProbeInput): ProbeResult {
  const toleranceCents = p.unitsCount * ROUNDINGS_PER_UNIT * HALF_CENT
  const expectedCents = p.deducted ? p.usersTotalCents + p.landlordCents : p.usersTotalCents
  const itemsCents = itemsCentsOf(p.items)
  const itemsTolerance = (p.deducted ? L_ROUNDING_CENTS : 0) + (p.approx ? toleranceCents : 0)
  const itemsOk = Math.abs(itemsCents - expectedCents) <= itemsTolerance
  const enteredCents = enteredCentsOf(p.items)
  const enteredOk = enteredCents <= p.usersTotalCents + toleranceCents
  return { ok: itemsOk && enteredOk, itemsCents, expectedCents, itemsOk, enteredCents, enteredOk, toleranceCents }
}

// Was dem Ausweis der CO₂-Aufteilung nach § 7 Abs. 3 CO2KostAufG fehlt (Anteil der Mieter, Einstufung, Berechnungsgrundlagen),
// beim Messdienst mit Abzugszeile oder nur ausgewiesen. Eine Stelle für den Hinweis `co2.incomplete` der Berechnung und das
// Formular der Karte „CO₂-Kosten“ (#761: das Formular nannte als Mindestangaben nur Ausstoß und Fläche, die Abrechnung
// verlangte danach Anteil und CO₂-Kosten). `areaM2`: die Fläche der Anlage, wenn keine laut Abrechnung eingetragen ist.
export type Co2StatementFacts = {
  serviceKgPerM2: number | null
  serviceEmissionsKg: number | null
  serviceAreaM2: number | null
  areaM2: number | null
  serviceLandlordPermille: number | null
  serviceTotalCents: number | null
}
export function co2StatementGaps(st: Co2StatementFacts): string[] {
  const gaps: string[] = []
  const area = st.serviceAreaM2 ?? st.areaM2
  if (st.serviceKgPerM2 === null && (st.serviceEmissionsKg === null || area === null)) gaps.push('der CO₂-Ausstoß je Quadratmeter (oder Ausstoß und Fläche)')
  else if (st.serviceEmissionsKg === null || area === null) {
    gaps.push(st.serviceEmissionsKg === null && area === null
      ? 'der CO₂-Ausstoß insgesamt (kg) und die Wohnfläche, aus denen der Wert je Quadratmeter berechnet ist'
      : st.serviceEmissionsKg === null ? 'der CO₂-Ausstoß insgesamt (kg), aus dem der Wert je Quadratmeter berechnet ist' : 'die Wohnfläche, auf die der Wert je Quadratmeter bezogen ist')
  }
  if (st.serviceLandlordPermille === null) gaps.push('der Anteil des Vermieters in Prozent')
  if (st.serviceTotalCents === null) gaps.push('die CO₂-Kosten insgesamt')
  return gaps
}
