// Die Kostenarten und was an ihnen hängt (Belegbuchung, #170). Bis hierher standen sie in
// client/src/types.ts; seit der Server die KI-Zeilen selbst den Kostenarten zuordnet und ihren
// Schlüssel vorschlägt, braucht er dieselbe Liste und dieselbe Zuordnung. Die Oberfläche reicht
// sie weiter, ihre Importe bleiben unverändert. Dieselbe Menge wie NOT_ALLOCABLE_CATEGORIES in
// server/src/calc.ts; categories.test.ts hält beide zusammen.
import type { CostKey } from './types.ts'

export const CATEGORIES = [
  'Grundsteuer',
  'Wasser/Abwasser',
  'Niederschlagswasser',
  'Müllabfuhr',
  'Straßenreinigung',
  'Gebäudereinigung',
  'Gartenpflege',
  'Beleuchtung/Allgemeinstrom',
  'Schornsteinfeger',
  'Sach- und Haftpflichtversicherung',
  'Hauswart',
  'Aufzug',
  'Kabel/Antenne',
  'Heizung und Warmwasser',
  'Sonstige Betriebskosten',
  // #316 (E26): nur an Gewerbe, weil der Vertrag es so vereinbart (Spezifikation 5.4)
  'Sonstige, nur Gewerbe laut Vertrag',
  'Nicht umlagefähig',
  // #143: nicht umlagefähig und steuerlich erst bei Verwendung abziehbar
  'Zuführung Erhaltungsrücklage',
  // #96: die Verwendung selbst, nicht umlagefähig und steuerlich Erhaltungsaufwand im Jahr, in dem die Gemeinschaft das
  // Geld ausgibt (Anlage V 2025, Zeilen 55/56 „einschließlich Entnahmen aus der Erhaltungsrücklage“)
  'Entnahme Erhaltungsrücklage',
]

// Kosten, die ein Gewerbemietvertrag zusätzlich umlegt, etwa Verwaltung (für Wohnraum nach § 1 Abs. 2 Nr. 1 BetrKV keine
// Betriebskosten). Verteilt nur auf die Einheiten unter den Beteiligten, die am Ende des Zeitraums als Gewerbe gewählt
// sind; ist keine darunter, trägt der Vermieter sie (calc.ts, `gewerbe.only-no-unit`).
export const GEWERBE_ONLY_CATEGORY = 'Sonstige, nur Gewerbe laut Vertrag'
// Die Schlüssel, mit denen sich „nur Gewerbe laut Vertrag“ auf Gewerbeeinheiten beschränken lässt (Durchsicht M1): Zähler,
// Einzelbeträge, Gemeinschaftsabrechnung, Geräte und Heizkostenverordnung gehen an Mietverhältnisse vorbei.
export const GEWERBE_ONLY_KEYS: readonly CostKey[] = ['area', 'units', 'persons', 'direct', 'custom']
export const GEWERBE_ONLY_KEYS_TEXT = 'Kosten „nur Gewerbe laut Vertrag“ lassen sich nur nach Fläche, nach Einheiten, nach Personen, direkt oder nach vereinbarten Anteilen verteilen. Bitte wählen Sie einen dieser Schlüssel.'
export const GEWERBE_ONLY_HINT = 'Nur für Gewerbe: Welche Kosten Sie umlegen dürfen, etwa die Verwaltung, richtet sich nach Ihrem Vertrag; die Regeln für Wohnraum gelten dafür nicht (§ 578 BGB; BGH XII ZR 22/07 Rn. 16). Mietfuchs verteilt die Position nur auf Einheiten, die als Gewerbe gewählt sind; Wohnungen tragen nichts davon.'
export const RESERVE_CONTRIBUTION_CATEGORY = 'Zuführung Erhaltungsrücklage'
export const RESERVE_WITHDRAWAL_CATEGORY = 'Entnahme Erhaltungsrücklage'
// Die beiden Kostenarten der Erhaltungsrücklage (#143, #96): An keiner gibt es ein Zahlungsdatum (`allowsPaidOn` in
// shared/paidOn.ts), denn maßgeblich ist, wann die Gemeinschaft das Geld ausgibt, nicht die eigene Hausgeldzahlung.
export const isReserveCategory = (category: string): boolean => category === RESERVE_CONTRIBUTION_CATEGORY || category === RESERVE_WITHDRAWAL_CATEGORY

// Kostenarten, die nie auf Mieter verteilt werden.
export const NOT_ALLOCABLE: readonly string[] = ['Nicht umlagefähig', RESERVE_CONTRIBUTION_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY]
export const isNotAllocable = (category: string): boolean => NOT_ALLOCABLE.includes(category)

// ---------- Was keine Betriebskosten sind (#1207) ----------
//
// Bewusst eng, denn der Text kann auch ein Dateiname sein oder die Bank nennen: „Verzugszinsen“, „Ratenzahlung“,
// „Kreditkarte“, „Kreditor“, „Kredit- und Hausbank“, „Darlehnskasse“, eine Darlehensnummer und „Schädlingsvertilgung“
// zählen nicht. Bindestrich und Leerzeichen gelten gleich, denn die Aufrufer mit Dateinamen ersetzen den Bindestrich.
// Ohne Lookbehind, den ältere Safari-Fassungen nicht lesen.

// Zinsen für Geliehenes: keine Betriebskosten (§ 1 Abs. 1, § 2 BetrKV), aber Werbungskosten (§ 9 Abs. 1 Satz 3 Nr. 1 EStG).
// Erbbauzinsen gelten als Fremdkapitalkosten (§ 21 Abs. 1 II. BV).
const LOAN_INTEREST = /(schuld|kredit|kontokorrent|hypotheken|soll|finanzierungs|bereitstellungs|darlehe?ns|erbbau)[-\s]*zins|zinsaufw|zinsanteil/
const INTEREST = new RegExp(`^zinsen\\b|${LOAN_INTEREST.source}`)
// Eine Rate enthält Zinsen und Tilgung.
const REPAYMENT = /\b(sonder|darlehe?ns?|kredit|hypotheken)?tilgung|(kredit|darlehe?ns?|hypotheken|finanzierungs|kfw)[-\s]*rate|\brate\b.*(kredit\b|darlehe?n)|annuit(ä|ae)t/
const LOAN = /darlehe?n(?!s?[-\s]*(kasse|bank|nr|nummer|konto))|kredite?\b(?![-\s]*(karte|institut|(und[-\s]+\w*)?bank))|kreditvertrag|finanzierung\b/
const DEPENDS_ON_OCCASION = /disagio|damnum|vorf(ä|ae)lligkeitsentsch|restschuldversicherung|kredit(kosten|(ausfall)?versicherung)|finanzierungskosten|rechtsanw(a|ä)lt|anwalts?(kosten|geb(ü|ue)hr|honorar)|notar(kosten|geb(ü|ue)hr)|makler(provision|courtage|geb(ü|ue)hr|kosten|honorar)|sanierung(?!sgebiet)/
const ACCOUNT_COSTS = /kontof(ü|ue|u)hrung|bankgeb(ü|ue)hr|bankspesen/

export const LOAN_REPAYMENT_TEXT = 'Nur die Zinsen sind Werbungskosten, die Tilgung nicht. Erfassen Sie nur den Zinsanteil laut Bank, als „Nicht umlagefähig“.'
export const OCCASION_TEXT = 'Auf Wohnraummieter lässt sich das nicht umlegen. Für die Steuer kommt es auf den Anlass an: Es können Werbungskosten sein, aber auch Anschaffungs- oder Herstellungskosten, die nur über die Abschreibung zählen. Klären Sie das, bevor Sie es als „Nicht umlagefähig“ erfassen.'
export const RESERVE_INTEREST_TEXT = 'Zinsen auf die Rücklage sind Einnahmen und keine Zuführung. Erfassen Sie sie nicht als Kosten.'

const RESERVE = /r(ü|ue|u)cklage/
const RESERVE_CONTRIBUTION = /zuf(ü|ue|u)hrung/
// Eine Entnahme oder eine Zahlung „aus der Rücklage“ ist keine Zuführung: Sie ist in dem Jahr Werbungskosten, in dem die
// Gemeinschaft das Geld ausgibt.
const RESERVE_WITHDRAWAL = /entnahme|\baus\s+(der|dem)\b/
// Zinsen und Kontokosten der Rücklage bewegen sie nicht (#1207), außer der Text nennt eine Zuführung oder Entnahme.
const besideReserve = (s: string): boolean => (/zins/.test(s) || ACCOUNT_COSTS.test(s)) && !RESERVE_CONTRIBUTION.test(s) && !/entnahme/.test(s)
// Woran eine Beschreibung nach Zuführung oder Entnahme aussieht (#143, #96), für den Vorschlag und die Steuerübersicht.
// Wer „Zuführung“ schreibt, meint sie, auch „aus dem Hausgeld“.
export function looksLikeReserveContribution(text: string): boolean {
  const s = text.toLowerCase()
  return RESERVE.test(s) && !besideReserve(s) && (RESERVE_CONTRIBUTION.test(s) || !RESERVE_WITHDRAWAL.test(s))
}
export function looksLikeReserveWithdrawal(text: string): boolean {
  const s = text.toLowerCase()
  return RESERVE.test(s) && !besideReserve(s) && !looksLikeReserveContribution(s)
}

// Der Satz, warum Mietfuchs zu dieser Beschreibung keine Kostenart vorschlägt, sonst null: Umlagefähig ist es nicht, aber
// „Nicht umlagefähig“ zählte es ganz zu den Werbungskosten, und das stimmt für Tilgung nie und für den Rest nicht immer.
export function unclearCostText(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/(ohne|außer)\s+tilgung/g, '')
  if (RESERVE.test(s)) return besideReserve(s) && !ACCOUNT_COSTS.test(s) && !LOAN_INTEREST.test(s) ? RESERVE_INTEREST_TEXT : null
  if (/zinsanteil/.test(s)) return null
  if (REPAYMENT.test(s)) return LOAN_REPAYMENT_TEXT
  if (INTEREST.test(s)) return null
  if (DEPENDS_ON_OCCASION.test(s)) return OCCASION_TEXT
  return LOAN.test(s) && !/\bzinsen\b/.test(s) && !ACCOUNT_COSTS.test(s) ? LOAN_REPAYMENT_TEXT : null
}
// Nur Tilgung und Raten, für den Hinweis der Steuerübersicht zu schon erfassten Positionen.
export const looksLikeRepayment = (text: string): boolean => unclearCostText(text) === LOAN_REPAYMENT_TEXT

// Auch neben dem Namen einer umlagefähigen Kostenart nicht umlagefähig: „Darlehenszinsen Heizung“, „Instandsetzung Müllplatz“
// (§ 1 Abs. 2 BetrKV für Verwaltung und Instandsetzung).
const NEVER_OPERATING = new RegExp(`${INTEREST.source}|kontof(ü|ue)hrung|instandsetz|steuerberat|verwalter(verg(ü|ue)t|geb(ü|ue)hr|kosten|honorar)`)
// Zählt nur, wenn keine andere Kostenart im Text steht: Es kann ein Nebenbetrag sein („Abwasser inkl. Zinsen“) oder der
// Empfänger der Rechnung („Heizkostenabrechnung Hausverwalter Meier“).
const NOT_OPERATING_ALONE = /\bzinsen\b|bankgeb(ü|ue)hr|bankspesen|verwalter/
// Behörden als Absender sind keine Verwaltungskosten: „Stadtverwaltung Grundsteuer“.
const AUTHORITY = /(stadt|gemeinde|kreis|bezirks|kommunal|landes|amts|finanz)verwaltung|verwaltungs(gemeinschaft|verband)/g

// Ordnet eine frei formulierte Kategorie (z. B. aus der KI-Auswertung) der
// nächstliegenden Betriebskostenart zu, statt hart auf „Sonstige“ zu fallen. Leer heißt: Mietfuchs schlägt bewusst keine
// Kostenart vor (`unclearCostText` sagt, warum); wer das Ergebnis anzeigt, lässt wählen.
export function matchCategory(raw: string): string {
  if (CATEGORIES.includes(raw)) return raw
  if (unclearCostText(raw) !== null) return ''
  const s = raw.trim().toLowerCase().replace(AUTHORITY, '')
  // Vor allen umlagefähigen Kostenarten: „Darlehenszinsen Heizung“, „Instandsetzung Müllplatz“ (#1207).
  const neverOperating = NEVER_OPERATING.test(s)
  // „Müller“ ist ein Name, „Müllerfassung“ nicht.
  if (!neverOperating && /müll(?!er\b)|abfall|restabfall|biotonne|wertstoff/.test(s)) return 'Müllabfuhr'
  // Vor „Instandhaltung“: Die Instandhaltungsrücklage ist die Zuführung zur Erhaltungsrücklage (#143). Eine Entnahme oder
  // Zahlung daraus ist eine bezahlte Erhaltungsmaßnahme mit eigener Kostenart (#96).
  if (looksLikeReserveContribution(s)) return RESERVE_CONTRIBUTION_CATEGORY
  if (looksLikeReserveWithdrawal(s)) return RESERVE_WITHDRAWAL_CATEGORY
  // Reparaturen, Instandhaltung und Dämmung zuerst: „Heizungsreparatur“ ist nicht umlagefähig und
  // darf nicht über „heiz“ zur Heizkostenart werden.
  if (/instandhalt|reparatur|dämmung|verwaltung|nicht umlage/.test(s)) return 'Nicht umlagefähig'
  if (neverOperating) return 'Nicht umlagefähig'
  // Vor „Wasser“, sonst fiele „Warmwasser“ unter Wasser/Abwasser (#93). Die Messdienste mit
  // Wortgrenze, sonst träfe „ista“ auch „Distanz“.
  if (/heiz|warmwasser|wärme|pellet|\b(techem|ista|brunata|minol)\b/.test(s)) return 'Heizung und Warmwasser'
  if (/niederschlag|regenwasser|oberflächenwasser/.test(s)) return 'Niederschlagswasser'
  if (/wasser|abwasser|kanal/.test(s)) return 'Wasser/Abwasser'
  if (/grundsteuer|grundbesitz/.test(s)) return 'Grundsteuer'
  if (/versicherung|haftpflicht/.test(s)) return 'Sach- und Haftpflichtversicherung'
  if (/straßenreinigung|strassenreinigung|winterdienst/.test(s)) return 'Straßenreinigung'
  if (/schornstein|kamin|feuerstätte/.test(s)) return 'Schornsteinfeger'
  if (/garten|außenanlage|grünpflege/.test(s)) return 'Gartenpflege'
  if (/strom|beleuchtung/.test(s)) return 'Beleuchtung/Allgemeinstrom'
  if (/gebäudereinigung|hausreinigung|treppenhausreinigung/.test(s)) return 'Gebäudereinigung'
  if (/hauswart|hausmeister/.test(s)) return 'Hauswart'
  if (/aufzug|lift/.test(s)) return 'Aufzug'
  if (/kabel|antenne|breitband/.test(s)) return 'Kabel/Antenne'
  if (NOT_OPERATING_ALONE.test(s)) return 'Nicht umlagefähig'
  if (/darlehe?ns?[-\s]*(nr|nummer|konto)/.test(s)) return ''
  return 'Sonstige Betriebskosten'
}

// Sinnvolle Vorbelegung des Umlageschlüssels je Kostenart
export function defaultKeyFor(category: string): CostKey {
  if (category === 'Wasser/Abwasser' || category === 'Müllabfuhr') return 'persons'
  return 'area'
}
