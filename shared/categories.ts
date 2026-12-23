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

// Was auch neben dem Namen einer umlagefähigen Kostenart nicht umlagefähig ist (#1207): Finanzierung und Konto (keine
// Betriebskosten nach § 1 Abs. 1, § 2 BetrKV), dazu Verwaltervergütung, Steuerberater und Instandsetzung (§ 1 Abs. 2 BetrKV).
// Bewusst eng, denn der Text kann auch ein Dateiname sein oder die Bank nennen: „Verzugszinsen“, „Ratenzahlung“,
// „Kreditkarte“, „Kreditor“, „Kredit- und Hausbank“, „Darlehnskasse“, eine Darlehensnummer und „Schädlingsvertilgung“
// zählen nicht. Bindestrich und Leerzeichen gelten gleich, denn die Aufrufer mit Dateinamen ersetzen den Bindestrich.
const NEVER_OPERATING = new RegExp([
  '^zinsen\\b', '(schuld|kredit|kontokorrent|hypotheken|soll|finanzierungs|bereitstellungs)zins', 'zinsaufw',
  'darlehe?n(?!s?[-\\s]*(kasse|bank|nr|nummer|konto))', 'kredite?\\b(?![-\\s]*(karte|institut|(und[-\\s]+\\w*)?bank))',
  'kredit(rate|tilgung|kosten|vertrag|(ausfall)?versicherung)', 'restschuldversicherung', 'hypothekenrate', 'kfw[-\\s]*rate',
  'finanzierung\\b', 'finanzierungs(kosten|rate)', '\\b(sonder)?tilgung', 'annuit(ä|ae)t', 'vorf(ä|ae)lligkeitsentsch',
  'kontof(ü|ue)hrung', 'instandsetz', 'steuerberat', 'verwalter(verg(ü|ue)t|geb(ü|ue)hr|kosten|honorar)',
].join('|'))
// Zählt nur, wenn keine andere Kostenart im Text steht: Es kann ein Nebenbetrag sein („Abwasser inkl. Zinsen“) oder der
// Empfänger der Rechnung („Heizkostenabrechnung Hausverwalter Meier“).
const NOT_OPERATING_ALONE = /\bzinsen\b|bankgeb(ü|ue)hr|verwalter|darlehe?ns?[-\s]*(nr|nummer|konto)/

// Ordnet eine frei formulierte Kategorie (z. B. aus der KI-Auswertung) der
// nächstliegenden Betriebskostenart zu, statt hart auf „Sonstige“ zu fallen.
export function matchCategory(raw: string): string {
  if (CATEGORIES.includes(raw)) return raw
  const s = raw.trim().toLowerCase()
  // Vor allen umlagefähigen Kostenarten: „Darlehenszinsen Heizung“, „Instandsetzung Müllplatz“ (#1207).
  const neverOperating = NEVER_OPERATING.test(s)
  // „Müller“ ist ein Name, „Müllerfassung“ nicht.
  if (!neverOperating && /müll(?!er\b)|abfall|restabfall|biotonne|wertstoff/.test(s)) return 'Müllabfuhr'
  // Vor „Instandhaltung“: Die Instandhaltungsrücklage ist die Zuführung zur Erhaltungsrücklage (#143).
  // Eine Entnahme oder eine Zahlung „aus der Rücklage“ ist keine Zuführung; dieselbe Regel wie
  // `looksLikeReserveContribution` in server/src/calc.ts.
  if (/r(ü|ue|u)cklage/.test(s) && (/zuf(ü|ue|u)hrung/.test(s) || !/entnahme|\baus\s+(der|dem)\b/.test(s))) return 'Zuführung Erhaltungsrücklage'
  // Eine Entnahme oder Zahlung aus der Rücklage ist eine bezahlte Erhaltungsmaßnahme: nicht
  // umlagefähig, aber Werbungskosten (zweite Browserabnahme), seit #96 mit eigener Kostenart.
  if (/r(ü|ue|u)cklage/.test(s)) return RESERVE_WITHDRAWAL_CATEGORY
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
  return 'Sonstige Betriebskosten'
}

// Sinnvolle Vorbelegung des Umlageschlüssels je Kostenart
export function defaultKeyFor(category: string): CostKey {
  if (category === 'Wasser/Abwasser' || category === 'Müllabfuhr') return 'persons'
  return 'area'
}
