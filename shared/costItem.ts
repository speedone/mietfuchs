// Prüfung und Rumpf einer Kostenposition (Belegbuchung, #170). Bis hierher standen beide im
// Formular (client/src/costForm.ts, `amountProblem` und `buildCostItemBody`) und galten nur im
// Browser. Seit der Server KI-Zeilen selbst als Positionen anlegt, braucht er dieselbe Prüfung,
// sonst behandelte er eine Gutschrift oder einen §35a-Lohnanteil anders als das Formular.
//
// Die Funktionen nehmen **Cent und Codes** und keine Eingabetexte: Was „54,00“ heißt, liest die
// Oberfläche (parseEuro), und was sie nicht lesen konnte, kommt als `null` herein. Die Meldungen
// sind dieselben Sätze wie bisher im Formular; client/src/costForm.test.ts hält sie fest.
import type { CostKey, EquipmentKind, ExternalBasis, ExternalMeasure, HeatingPart, HeatingTarget, Labor35aKind, MeterType, PeriodKey, Unit } from './types.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { PARTICIPANT_KEYS } from './allocation.ts'
import { isNotAllocable, RESERVE_WITHDRAWAL_CATEGORY } from './categories.ts'
import { allowsPaidOn, isPaidOnDate } from './paidOn.ts'

// Eine Belegzeile ohne Kostenart (#1207); die Auswertung erkennt den Satz wieder, sobald eine gewählt ist.
export const CATEGORY_MISSING = 'Bitte wählen Sie die Kostenart.'

// Ein Betrag wie in der Oberfläche (client/src/api.ts, fmtEuro): „612,40 €“.
export const euro = (cents: number): string => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
// Ändert etwas den Betrag einer Position in einem Zeitraum mit abgeschlossener Abrechnung (Verknüpfen
// in der Belegbuchung, „Betrag prüfen“ im Belegordner), sagen beide es mit diesem Satz. Bewusst
// mit Bedingung: Die Abweichung (`deviation`, settlementDiff.ts) vergleicht nur die Salden der
// Mieter, eine Änderung, die beim Vermieter bleibt, erscheint dort nicht (Durchsicht).
// `what`: „Heizkostenabrechnung“ für die getrennte Abrechnung einer Heizperiode (#1315).
export const closedPeriodNotice = (label: string, what = 'Abrechnung'): string =>
  `Die ${what} ${label} ist abgeschlossen und bleibt, wie sie verschickt wurde; ändert sich dadurch der Saldo eines Mieters, zeigt die Abrechnungsseite das als Abweichung.`
// Eine neue Heizposition für eine abgeschlossene getrennte Heizkostenabrechnung (#1315): Sie käme nicht mehr hinein, sondern stünde
// ohne Anlage in der offenen Abrechnung `target` und würde dort auf Mieter verteilt, die für diese Heizperiode schon abgerechnet sind.
// `way`: der Satz, wie ein Beleg ohne Leistungszeitraum in die laufende Heizperiode kommt (`runningSeasonWay`); er steht vor dem Öffnen.
export const closedHeatingRefusal = (label: string, target: string, way: string | null = null): string =>
  `Die Heizkostenabrechnung ${label} ist abgeschlossen. Eine neue Position käme dort nicht mehr hinein, sondern würde in der Abrechnung ${target} auf die Mieter verteilt, die für diese Heizperiode schon eine Abrechnung haben. ${way === null ? 'Öffnen' : `${way}. Sonst öffnen`} Sie sie auf der Seite Abrechnung wieder und buchen Sie den Beleg danach`
// Die Notiz an der Kostenposition (#703): so lang wie die Notiz an einer Arbeit oder einem Gerät (shared/works.ts,
// shared/equipment.ts). Der Server lehnt Längeres mit Satz ab (`readCostNote` in server/src/db/repository.ts), das
// Formular lässt nicht mehr eintippen.
export const COST_NOTE_MAX = 2000
export const pct = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 2 })

// Gehört die Wohnung zur Abrechnungseinheit? Vermietet oder selbstgenutzt; dieselbe Regel wie
// `basisUnitsOf` in client/src/costForm.ts (`usageOf(u) !== 'ausgenommen'`).
export const inBasis = (u: Pick<Unit, 'participates' | 'selfUsed'>): boolean => u.participates || u.selfUsed === true

// Ein negativer Einzelbetrag ist ein Saldo (Guthaben), keine Kostenangabe: Druckt der Messdienst Kosten, Vorauszahlung und
// Saldo, gehören die Kosten ins Feld. Die Vorauszahlung steht in der Staffel des Mietverhältnisses; mit dem Saldo würde
// sie doppelt angerechnet.
export const NEGATIVE_AMOUNT = 'Ein Einzelbetrag ist negativ. Einzutragen sind die Kosten, nie ein Guthaben oder eine Nachzahlung; die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an.'
export const CREDIT_WITH_AMOUNTS = 'Bei einer Gutschrift sind Einzelbeträge nicht möglich; verteilen Sie sie bitte nach einem anderen Schlüssel.'

// Betrag und §35a-Lohnanteil einer Kostenposition (#139). `null` bei einem Betrag heißt unlesbar.
// Eine Gutschrift hat einen negativen Betrag; Berechnung und Datenbank kennen sie. Nur 0 ist
// keine Kostenposition. Die Meldung nennt den Grund, statt „gültig“ offen zu lassen.
export function amountProblem(amount: number | null, labor35a: number | null, category?: string): string | null {
  if (amount === null) return 'Bitte den Betrag als Euro-Betrag angeben, z. B. 54,00 (eine Gutschrift mit Minus: -54,00).'
  if (amount === 0) return 'Ein Betrag von 0 € ist keine Kostenposition. Bitte den Rechnungsbetrag eintragen.'
  // § 35a EStG bescheinigt gezahlte Lohnkosten. Bei einer Gutschrift bescheinigte die Berechnung
  // ohnehin nichts (calc.ts meldet den Lohnanteil als ungültig), die Steuerübersicht zählte ihn
  // aber mit.
  if (amount < 0 && labor35a !== 0) return 'Bei einer Gutschrift gibt es keinen §35a-Lohnanteil. Bitte das Feld leer lassen.'
  // Die Zuführung zur Erhaltungsrücklage ist keine bezahlte Arbeit, sondern angespartes Geld
  // (#143); einen Lohnanteil gibt es erst an der Rechnung, die die Gemeinschaft daraus bezahlt.
  if (category === 'Zuführung Erhaltungsrücklage' && labor35a !== 0) {
    return 'An der Zuführung zur Erhaltungsrücklage gibt es keinen §35a-Lohnanteil. Bitte das Feld leer lassen.'
  }
  if (labor35a === null || labor35a < 0 || (amount > 0 && labor35a > amount)) {
    return 'Der §35a-Lohnanteil muss eine gültige Zahl zwischen 0 und dem Gesamtbetrag sein.'
  }
  return null
}

// Was eine Kostenposition werden soll, in Zahlen. `null` heißt jeweils „nicht lesbar“: Die
// Oberfläche reicht, was sie nicht lesen konnte, so herein, und die Prüfung sagt es in Worten.
export type CostItemDraft = {
  category: string
  description: string
  vendor: string
  invoiceFile: string | null
  amountCents: number | null
  // 0 heißt kein Lohnanteil, `null` unlesbar
  labor35aCents: number | null
  // Art der Arbeitskosten (#698): `null` heißt „nicht angegeben“ und leert, fehlend lässt die gespeicherte Angabe stehen.
  labor35aKind?: Labor35aKind | null
  key: CostKey
  directUnitId: string | null
  meterType: MeterType | null
  // Prozent je Wohnung, nur eingetragene; `null` unlesbar. Ein negativer Wert bleibt negativ und
  // wird abgelehnt.
  customShares: Record<string, number | null>
  // `null` heißt alle Wohnungen, auch künftig angelegte
  participants: string[] | null
  external: { measure: ExternalMeasure; total: number | null; totalCents: number | null }
  // Nur die Beträge, deren Feld die Oberfläche zeigt; `null` unlesbar
  tenancyAmounts: Record<string, number | null>
  // Umsatzsteuer je Einzelbetrag laut Messdienst (#316, S1-6d); fehlt bei Formularen ohne das Feld
  tenancyAmountsVat?: Record<string, number | null>
  selfAmounts: Record<string, number | null>
  // Leistungszeitraum, Jahr der Zahlung, Brennstoffmerkmal (#208). `null` heißt keine Angabe.
  serviceFrom: string | null
  serviceTo: string | null
  taxYear: number | null
  heatingPart: HeatingPart | null
  // Ziel bei Heizkosten (Heizung PR 10): Heizung und Warmwasser, nur Heizung oder nur Warmwasser.
  heatingTarget: HeatingTarget | null
  // Bezahlt am (für die Steuer, #255 PR 3), 'JJJJ-MM-TT'; `null` heißt keine Angabe. Fehlt das Feld (ältere
  // Aufrufer), gilt keine Angabe.
  paidOn?: string | null
  // Art der Geräte beim Schlüssel nach Geräten (#801); bei jedem anderen Schlüssel ohne Bedeutung.
  deviceKind?: EquipmentKind | null
}

// Der Rumpf, der an die Datenbank geht. Felder, die zum Schlüssel nicht gehören, stehen
// ausdrücklich auf `null`: Die generische PUT-Route übernimmt nur vorhandene Felder, sonst blieben
// alte Zuordnungen stehen.
export type CostItemBody = {
  period: PeriodKey
  category: string
  description: string
  // #931: ein leeres Feld als `null`, nie `undefined`: `JSON.stringify` ließe den Schlüssel weg, und die PUT-Route
  // behielte den gespeicherten Wert.
  vendor: string | null
  amountCents: number
  labor35aCents: number | null
  // #698: nur wenn der Aufrufer sie kennt, auch ohne Lohnanteil (mehrere Belegzeilen als eine Position: Der Lohn kommt erst mit der nächsten); fehlt sie, lässt der Server die Angabe stehen, `null` leert.
  labor35aKind?: Labor35aKind | null
  key: CostKey
  directUnitId: string | null
  meterType: MeterType | null
  customShares: Record<string, number> | null
  participantUnitIds: string[] | null
  externalBasis: ExternalBasis | null
  tenancyAmounts: Record<string, number> | null
  // Nur bei Einzelbeträgen (#316, S1-6d); sonst fehlt das Feld, der Rumpf bleibt wie bisher.
  tenancyAmountsVat?: Record<string, number> | null
  selfAmounts: Record<string, number> | null
  invoiceFile: string | null
  // #208, siehe CostItemDraft
  serviceFrom: string | null
  serviceTo: string | null
  taxYear: number | null
  heatingPart: HeatingPart | null
  heatingTarget: HeatingTarget | null
  // Das Zahlungsdatum (#255 PR 3). Immer im Rumpf, damit `null` ein altes Datum leert; bei „laut
  // Gemeinschaftsabrechnung“ nie eines (R-6, shared/paidOn.ts).
  paidOn: string | null
  // Betriebsstrom der Heizung (Heizung PR 15): nur das Kostenformular setzt sie (client/src/costForm.ts,
  // `withOperatingPower`); fehlen sie, lässt der Server die Angabe stehen.
  operatingPower?: 'included' | 'deduction' | null
  operatingPowerItemId?: string | null
  operatingPowerBasis?: string | null
  operatingPowerGeneralId?: string | null
  // #270: am Abzug ohne Verweis, ob er dem Messdienst gemeldet ist.
  operatingPowerReported?: boolean | null
  // #704: Die Einzelbeträge enthalten auch Kaltwasser und Abwasser. Nur das Kostenformular setzt es; fehlt es, lässt der
  // Server die Angabe stehen.
  includesWater?: boolean
  // Schlüssel nach Geräten (#801): die Art nur bei diesem Schlüssel im Rumpf, sonst fehlt das Feld (der Server leert sie
  // beim Wechsel des Schlüssels selbst). Die Vereinbarung je Mietverhältnis setzt nur das Kostenformular.
  deviceKind?: EquipmentKind
  keyAgreedTenancyIds?: string[]
}

// **Nicht umlagefähig, aber einer Einheit zuzuordnen** (#163): Für die Abrechnung bleibt es dabei,
// die Position trägt der Vermieter. Für die Steuer zählt, wen sie betrifft: Eine Badrenovierung in
// der vermieteten Wohnung ist ganz abziehbar, eine in der eigenen gar nicht, und eine Reparatur am
// Dach wird nach Fläche aufgeteilt. Gespeichert wird das als Direktzuordnung, die Berechnung der
// Abrechnung liest den Schlüssel weiterhin nicht. „Nicht umlagefähig“ und seit #96 die Entnahme aus der
// Erhaltungsrücklage (eine Maßnahme am Gemeinschaftseigentum, die eine eigene Wohnung ebenso betreffen kann); nicht die
// Zuführung: Sie ist keine Werbungskosten des Jahres (#143), dort gibt es nichts zuzuordnen.
// Die Regel steht hier und nicht im Formular, weil auch „Aus dem Vorjahr übernehmen“ und die
// Belegbuchung auf dem Server Positionen durch `costItemBody` anlegen.
export const showsTaxUnitField = (category: string): boolean => category === 'Nicht umlagefähig' || category === RESERVE_WITHDRAWAL_CATEGORY
export const taxUnitOf = (item: { category: string; key: CostKey; directUnitId?: string | null }): string | null =>
  showsTaxUnitField(item.category) && item.key === 'direct' && item.directUnitId ? item.directUnitId : null
// Oder mehrere bestimmte Einheiten (etwa das Dach des Hinterhauses; Durchsicht), gespeichert als
// Teilnehmer bei der Vorgabe „Wohnfläche“. Anders als bei umlagefähigen Kosten bleibt die Liste
// auch dann stehen, wenn sie alle Einheiten nennt: Gewählt ist dann ausdrücklich „bestimmte“.
export const taxPartsOf = (item: { category: string; key: CostKey; participants: string[] | null }): string[] | null =>
  showsTaxUnitField(item.category) && item.key === 'area' && item.participants !== null ? item.participants : null

export type BuildResult = { error: string } | { body: CostItemBody }

// Liest eine Liste von Beträgen; `null`, wenn einer unlesbar oder negativ ist.
function amountsOf(m: Record<string, number | null>): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const [id, cents] of Object.entries(m)) {
    if (cents === null || cents < 0) return null
    out[id] = cents
  }
  return out
}

export function costItemBody(d: CostItemDraft, units: readonly Unit[], period: PeriodKey): BuildResult {
  if (!d.description.trim()) return { error: 'Bitte eine Beschreibung angeben.' }
  // Eine Belegzeile, zu der Mietfuchs bewusst keine Kostenart vorschlägt (#1207)
  if (d.category === '') return { error: CATEGORY_MISSING }
  const amount = d.amountCents
  const labor = d.labor35aCents
  const problem = amountProblem(amount, labor, d.category)
  if (problem !== null || amount === null) return { error: problem ?? 'Bitte einen Betrag angeben.' }
  // Leistungszeitraum (#208): dieselben Sätze wie die Schreibprüfung in server/src/db/repository.ts.
  if ((d.serviceFrom === null) !== (d.serviceTo === null)) {
    return { error: `Für „${d.description.trim()}“ fehlt ein Ende des Leistungszeitraums. Bitte tragen Sie Beginn und Ende ein oder lassen Sie beide leer.` }
  }
  if (d.serviceFrom !== null && d.serviceTo !== null && d.serviceFrom > d.serviceTo) {
    return { error: `Der Leistungszeitraum von „${d.description.trim()}“ endet vor seinem Beginn.` }
  }
  if (d.paidOn != null && !isPaidOnDate(d.paidOn)) {
    return { error: `Das Zahlungsdatum von „${d.description.trim()}“ ist kein gültiges Datum.` }
  }
  // Nach Heizkostenverordnung (Heizung PR 10): Teil und Ziel sind Pflicht (dieselbe Regel wie `targetProblem` im Server).
  if (d.key === 'heatingSystem' && d.category === HEATING_CATEGORY && (d.heatingPart === null || d.heatingTarget === null)) {
    return { error: `Für „${d.description.trim()}“ fehlt ${d.heatingPart === null ? 'der Teil der Heizkosten (Brennstoff/Energie, Betrieb oder Messdienst)' : 'das Ziel (Heizung und Warmwasser, nur Heizung oder nur Warmwasser)'}.` }
  }
  const common = {
    period,
    category: d.category,
    description: d.description.trim(),
    vendor: d.vendor.trim() || null,
    amountCents: amount,
    labor35aCents: labor || null,
    ...(d.labor35aKind !== undefined ? { labor35aKind: d.labor35aKind } : {}),
    invoiceFile: d.invoiceFile,
    serviceFrom: d.serviceFrom,
    serviceTo: d.serviceTo,
    taxYear: d.taxYear,
    paidOn: allowsPaidOn({ key: d.key, category: d.category }) ? (d.paidOn ?? null) : null,
    // Das Merkmal gibt es nur bei Heizkosten (A1); bei anderer Kostenart fällt es weg, wie eine
    // Zuordnung, die zum Schlüssel nicht gehört.
    heatingPart: d.category === HEATING_CATEGORY ? d.heatingPart : null,
    heatingTarget: d.category === HEATING_CATEGORY ? d.heatingTarget : null,
  }
  // Nicht umlagefähig (#142): Gespeichert wird die neutrale Vorgabe ohne jede Zuordnung. Die
  // Spalte verlangt einen Schlüssel, die Berechnung liest ihn hier aber nicht. Eine Zuordnung, die
  // aus einer früheren Kostenart stehengeblieben ist, bliebe sonst als tote Angabe in der Datenbank.
  if (isNotAllocable(d.category)) {
    // Die eine Ausnahme ist die Einheit für die Steuer (#163, `taxUnitOf`).
    const taxUnit = taxUnitOf(d)
    const taxParts = taxPartsOf(d)
    if (taxParts !== null && taxParts.length === 0) return { error: 'Bitte mindestens eine Einheit wählen, die diese Position betrifft.' }
    return {
      body: {
        ...common, key: taxUnit ? 'direct' : 'area', directUnitId: taxUnit, meterType: null, customShares: null, participantUnitIds: taxParts,
        externalBasis: null, tenancyAmounts: null, selfAmounts: null,
      },
    }
  }
  if (amount < 0 && d.key === 'amounts') return { error: CREDIT_WITH_AMOUNTS }
  if (d.key === 'direct' && !d.directUnitId) return { error: 'Bei Direktzuordnung bitte eine Wohnung wählen.' }
  if (d.key === 'meter' && !d.meterType) return { error: 'Bei Verbrauchsumlage bitte einen Zählertyp wählen.' }
  if (d.key === 'devices' && !d.deviceKind) return { error: 'Bei Verteilung nach Geräten bitte die Art der Geräte wählen.' }

  const basis = units.filter(inBasis)
  let customShares: Record<string, number> | null = null
  if (d.key === 'custom') {
    customShares = {}
    for (const u of basis) {
      if (!Object.hasOwn(d.customShares, u.id)) continue
      const percent = d.customShares[u.id] ?? null
      if (percent === null || percent < 0) return { error: `Anteil für „${u.name}“ bitte als Prozentzahl angeben (z. B. 33,33).` }
      if (percent > 0) customShares[u.id] = percent
    }
    const sum = Object.values(customShares).reduce((a, p) => a + p, 0)
    if (sum <= 0) return { error: 'Bitte mindestens einen Anteil größer 0 % angeben.' }
    if (sum > 100.0001) return { error: `Die Anteile ergeben ${pct(sum)} % - mehr als 100 % sind nicht möglich.` }
  }

  // Teilnehmer: alle angehakt heißt null, damit auch künftig angelegte Wohnungen dazugehören.
  let participantUnitIds: string[] | null = null
  if (PARTICIPANT_KEYS.includes(d.key) && d.participants !== null) {
    if (d.participants.length === 0) return { error: 'Bitte mindestens eine teilnehmende Wohnung wählen.' }
    const alle = basis.map((u) => u.id)
    participantUnitIds = alle.every((id) => d.participants?.includes(id)) ? null : d.participants
  }

  let externalBasis: ExternalBasis | null = null
  if (d.key === 'external') {
    const { measure, total, totalCents } = d.external
    if (total === null || !(total > 0) || totalCents === null) {
      return { error: 'Bitte aus der Gemeinschaftsabrechnung die Summe der Anteile in der Anlage und die Kosten der Gemeinschaft eintragen.' }
    }
    externalBasis = { measure, total, totalCents }
  }

  let tenancyAmounts: Record<string, number> | null = null
  let tenancyAmountsVat: Record<string, number> | null = null
  let selfAmounts: Record<string, number> | null = null
  if (d.key === 'amounts') {
    if ([...Object.values(d.tenancyAmounts), ...Object.values(d.selfAmounts)].some((cents) => cents !== null && cents < 0)) return { error: NEGATIVE_AMOUNT }
    tenancyAmounts = amountsOf(d.tenancyAmounts)
    selfAmounts = amountsOf(d.selfAmounts)
    if (!tenancyAmounts || !selfAmounts) return { error: 'Einzelbeträge bitte als Euro-Beträge angeben (z. B. 312,40).' }
    const sum = [...Object.values(tenancyAmounts), ...Object.values(selfAmounts)].reduce((a, c) => a + c, 0)
    if (sum > amount) return { error: 'Die Einzelbeträge ergeben zusammen mehr als der Rechnungsbetrag.' }
    const vat = amountsOf(d.tenancyAmountsVat ?? {})
    if (!vat) return { error: 'Die Umsatzsteuer je Mieter bitte als Euro-Betrag angeben (z. B. 77,90).' }
    for (const [id, cents] of Object.entries(vat)) {
      const own = tenancyAmounts[id]
      if (own === undefined) return { error: 'Umsatzsteuer je Mieter nur zu einem eingetragenen Einzelbetrag.' }
      if (cents > own) return { error: 'Die Umsatzsteuer eines Mieters liegt nicht über seinem Einzelbetrag.' }
    }
    tenancyAmountsVat = Object.keys(vat).length > 0 ? vat : null
  }

  return {
    body: {
      ...common,
      key: d.key,
      directUnitId: d.key === 'direct' ? d.directUnitId : null,
      meterType: d.key === 'meter' ? d.meterType : null,
      customShares,
      participantUnitIds,
      externalBasis,
      tenancyAmounts,
      ...(d.key === 'amounts' ? { tenancyAmountsVat } : {}),
      selfAmounts,
      ...(d.key === 'devices' && d.deviceKind ? { deviceKind: d.deviceKind } : {}),
    },
  }
}
