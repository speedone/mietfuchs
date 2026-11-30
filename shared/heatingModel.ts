// Werden die Heizkosten eines Mietverhältnisses über Vorauszahlungen abgerechnet (#704)? Nur dann gibt es eine
// Heizvorauszahlung: nicht bei Pauschale und Inklusivmiete, und nicht beim Mieter, der selbst heizt (er zahlt seinen
// Brennstoff selbst; was ihm an Wartung bleibt, läuft über die übrige Vorauszahlung). Eine Stelle für den Vorschlag beim
// Aufteilen (server/src/db/separateSettlement.ts), den Hinweis `prepayment.heating-share-missing` (calc.ts) und den Satz
// am Mietverhältnis (Stammdaten.tsx); vorher fragte jede anders. Ohne Angabe gilt `settlement`.
import type { CostItem, CostModel, HeatingModel, PrepaymentEntry } from './types.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { isNotAllocable } from './categories.ts'

export const settlesHeating = (model: HeatingModel | null | undefined): boolean => model === undefined || model === null || model === 'settlement'

// Wie die Heizkosten eines Mietverhältnisses abgerechnet werden (Heizung PR 19, Prüfung M2). Heizt der Mieter
// selbst (`selfSupply`), trägt er den Brennstoff über seinen eigenen Vertrag; was dem Vermieter dafür laufend
// entsteht, etwa Wartung oder Betriebsstrom, legt er um wie sonst (§ 556 Abs. 1 BGB, § 2 Nr. 4 a, d BetrKV).
// Das ist die Abrechnung und weder Pauschale noch Inklusivmiete; jede Stelle, die nach dem Heizmodell fragt,
// liest es deshalb über diese Funktion.
export const allocationModel = (m: HeatingModel | undefined | null): CostModel => (m === 'selfSupply' || m === undefined || m === null ? 'settlement' : m)

// Bekommt das Mietverhältnis überhaupt eine Abrechnung (#756)? Ja, sobald eine der beiden Arten abgerechnet wird, die
// kalten Kosten oder die Heizung nach `allocationModel` (also auch „Mieter heizt selbst“). Ohne Angabe gilt Abrechnung.
// Die eine Stelle für die Berechnung (calc.ts, Abschnitt „Ohne Abrechnung“), die Aufstellung zur Kaution und die Fristen.
// Ob die Abrechnung im Einzelfall leer bleibt, weil im Jahr nichts der Art anfiel, entscheidet die Berechnung mit den Zahlen.
export const getsSettlement = (t: { costModel?: CostModel | null; heatingModel?: HeatingModel | null }): boolean =>
  (t.costModel ?? 'settlement') === 'settlement' || allocationModel(t.heatingModel) === 'settlement'

// #712: Wofür die zweite Vorauszahlung (Heizstaffel) gilt. Voreinstellung ist die Kostenart „Heizung und Warmwasser“; an
// der Heizanlage lässt sich wählen, dass sie auch „Wasser/Abwasser“ deckt (`secondPrepaymentCoversWater`), was der
// Messdienst oft mit abrechnet. **Die eine Stelle für die Bezeichnung des zweiten Teils**: gedruckte Abrechnung, Satz
// `{Aufteilung}` im Anschreiben, Fenster „Anschreiben bearbeiten“, Übersicht und „In die Staffel übernehmen“ fragen sie.
// Ohne die Angabe bleibt jeder Wortlaut, wie er vor #712 war.
// - `costs`: die Kosten, denen der Teil gilt („… entfallen 45,00 € auf Heizung und Warmwasser“)
// - `prepayment`: die Vorauszahlung als Ding („davon Heizvorauszahlung“, Staffel der „Heizvorauszahlung“)
// - `short`: die Kurzform in Aufzählungen („davon Heizung 45,00 €“)
export const WATER_CATEGORY = 'Wasser/Abwasser'
export type SecondPrepaymentForm = 'costs' | 'prepayment' | 'short'
const WITH_WATER = 'Heizung, Warmwasser und Wasser/Abwasser'
export function secondPrepaymentLabel(coversWater: boolean | null | undefined, form: SecondPrepaymentForm = 'costs'): string {
  if (coversWater === true) return form === 'prepayment' ? `Vorauszahlung für ${WITH_WATER}` : WITH_WATER
  return form === 'prepayment' ? 'Heizvorauszahlung' : form === 'short' ? 'Heizung' : 'Heizung und Warmwasser'
}
// Die Ablehnung des Servers, wenn die Angabe an einer Anlage mit eigener Heizperiode gesetzt werden soll.
export const SECOND_PREPAYMENT_OWN_PERIOD = 'Die zweite Vorauszahlung kann nur in einer gemeinsamen Abrechnung auch Wasser und Abwasser decken. Diese Heizanlage rechnet in eigenen Heizperioden ab, und die Heizkostenabrechnung rechnet nur Heizung und Warmwasser ab.'

// Gibt es im Zeitraum einen Anlass für eine Heizposition (#756)? Eine umlagefähige Position der Kostenart Heizung, deren
// Abrechnungszeitraum der gesuchte ist oder deren Leistungszeitraum ihn berührt. **Bewusst weit**: Die Berechnung nimmt
// auch Heizpositionen mit, deren Heizperiode im Zeitraum endet; lieber eine Frist zu viel als eine verlorene.
export function hasHeatingCost(items: readonly Pick<CostItem, 'period' | 'category' | 'serviceFrom' | 'serviceTo'>[], period: { key: string; from: string; to: string }): boolean {
  return items.some((c) => c.category === HEATING_CATEGORY && !isNotAllocable(c.category)
    && (c.period === period.key || (c.serviceFrom !== undefined && c.serviceTo !== undefined && c.serviceFrom <= period.to && c.serviceTo >= period.from)))
}

// Kann eine Position diese Wohnung bzw. dieses Mietverhältnis treffen (#761)? Nach ihrem Schlüssel: direkt die Wohnung,
// Einzelbeträge mit einem Betrag für das Mietverhältnis, freie Anteile mit einem Anteil der Wohnung, sonst die Teilnehmer
// (ohne Liste alle). Ob die Berechnung am Ende einen Betrag ergibt (Zähler, Fläche 0), sagt sie selbst; hier bewusst weit
// wie `hasHeatingCost`, für die Aufstellung zur Kaution eines Selbstversorgers an einer Anlage des Vermieters.
export function itemReaches(
  item: Pick<CostItem, 'key' | 'directUnitId' | 'tenancyAmounts' | 'customShares' | 'participantUnitIds'>,
  unitId: string,
  tenancyId: string,
): boolean {
  if (item.key === 'direct') return item.directUnitId === unitId
  if (item.key === 'amounts') return (item.tenancyAmounts?.[tenancyId] ?? 0) !== 0
  if (item.key === 'custom') return (item.customShares?.[unitId] ?? 0) > 0
  return !item.participantUnitIds || item.participantUnitIds.includes(unitId)
}

// Gilt in mindestens einem Monat des Zeitraums eine Staffel mit mehr als 0 € (Vorauszahlung oder Heizvorauszahlung)?
function prepaidWithin(entries: readonly PrepaymentEntry[] | null | undefined, period: { from: string; to: string }): boolean {
  const first = period.from.slice(0, 7)
  const last = period.to.slice(0, 7)
  const sorted = (entries ?? []).slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const inEffect = sorted.filter((e) => e.from <= first).at(-1)
  return (inEffect !== undefined && inEffect.monthlyCents > 0) || sorted.some((e) => e.from > first && e.from <= last && e.monthlyCents > 0)
}

// Kann das Mietverhältnis in diesem Zeitraum eine Abrechnung bekommen (#756)? `getsSettlement` sagt es nach dem Modell. Für
// den Restfall, dass das Kalte nicht abgerechnet wird und die Heizung nur über „Mieter heizt selbst“ (`selfSupply`) zählt,
// lässt die Berechnung die leere Abrechnung entfallen (calc.ts, „Ohne Abrechnung“: keine Zeilen und keine Vorauszahlung).
// Dort braucht es einen Anlass im Zeitraum: eine Heizposition (`heatingCost`), eine Vorauszahlung bzw. Heizvorauszahlung über 0
// oder eine Jahreskorrektur der Vorauszahlung über 0 (`prepaymentOverrides`, sie geht der Staffel vor). Der Anlass ist nie
// enger als die Berechnung; alle anderen Lagen bleiben, wie `getsSettlement` sie sagt. Zwei bewusste Grenzen: Brennstoff, den die
// Berechnung selbst erzeugt (Übertrag aus dem Vorrat), zählt nicht als Anlass, er beträfe nur einen Selbstversorger an einer Anlage
// des Vermieters (`co2.self-supply-mixed`); und eine Heizposition des Objekts zählt, auch wenn nur andere Wohnungen sie tragen
// (bewusst weit). Die eine Stelle für die Fristen (upcomingDeadlines.ts) und die Aufstellung zur Kaution (db/deposits.ts).
export function mayGetSettlementIn(
  t: { costModel?: CostModel | null; heatingModel?: HeatingModel | null; prepayments?: readonly PrepaymentEntry[]; heatingPrepayments?: readonly PrepaymentEntry[] | null; prepaymentOverrides?: Readonly<Record<string, number>> },
  period: { key: string; from: string; to: string },
  heatingCost: boolean,
): boolean {
  if (!getsSettlement(t)) return false
  const restOnly = (t.costModel ?? 'settlement') !== 'settlement' && t.heatingModel === 'selfSupply'
  if (!restOnly) return true
  return heatingCost || (t.prepaymentOverrides?.[period.key] ?? 0) > 0 || prepaidWithin(t.prepayments, period) || prepaidWithin(t.heatingPrepayments, period)
}
