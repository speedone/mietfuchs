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
// Der Text kann eine Beschreibung sein, die Kategorie der KI oder ein Dateiname; er nennt oft auch Firma, Bank oder Anlass.
// Grundsatz: Eine eindeutige Leistung („Gartenpflege“, „Wartung“, „Heizöl“) gewinnt gegen beiläufige Wörter wie „Sanierung“,
// „Makler“ oder „Darlehen“; offen bleibt nur, wo Finanzierung oder Sanierung der Gegenstand ist. Zinsen, Tilgung und Raten
// eines Darlehens werden dagegen nie umlagefähig, gleich was daneben steht. Bindestrich und Leerzeichen gelten gleich, denn
// die Aufrufer mit Dateinamen ersetzen den Bindestrich. Ohne Lookbehind, den ältere Safari-Fassungen nicht lesen.

export const LOAN_REPAYMENT_TEXT = 'Nur die Zinsen sind Werbungskosten, die Tilgung nicht. Erfassen Sie nur den Zinsanteil laut Bank, als „Nicht umlagefähig“, und nennen Sie die Position „Zinsanteil …“.'
export const DISCOUNT_TEXT = 'Auf Wohnraummieter lässt sich ein Disagio nicht umlegen. Für die Steuer zählt es im Jahr der Zahlung, soweit es marktüblich ist (§ 11 Abs. 2 EStG); ein höheres kann auf die Laufzeit zu verteilen sein. Klären Sie das, bevor Sie es als „Nicht umlagefähig“ erfassen.'
export const PREPAYMENT_PENALTY_TEXT = 'Auf Wohnraummieter lässt sich eine Vorfälligkeitsentschädigung nicht umlegen. Lösen Sie das Darlehen ab, um das Haus zu verkaufen, zählt sie grundsätzlich nicht zu den Werbungskosten der Vermietung (BFH IX R 42/13). Vermieten Sie weiter, kann das anders sein. Klären Sie das, bevor Sie sie als „Nicht umlagefähig“ erfassen.'
export const LOAN_INSURANCE_TEXT = 'Auf Wohnraummieter lässt sich die Absicherung eines Darlehens nicht umlegen. Beiträge zu einer Risikolebensversicherung sind auch dann keine Werbungskosten, wenn die Bank sie verlangt (BFH IX R 35/14); für eine Restschuldversicherung kann das ebenso gelten. Klären Sie das, bevor Sie sie als „Nicht umlagefähig“ erfassen.'
export const LOAN_COSTS_TEXT = 'Auf Wohnraummieter lassen sich Kosten der Finanzierung nicht umlegen. Zinsen und Gebühren des Darlehens können Werbungskosten sein, die Tilgung nicht. Erfassen Sie als „Nicht umlagefähig“ nur, was keine Tilgung enthält.'
export const OCCASION_TEXT = 'Auf Wohnraummieter lässt sich das nicht umlegen. Für die Steuer kommt es auf den Anlass an: Es können Werbungskosten sein, aber auch Anschaffungs- oder Herstellungskosten, die nur über die Abschreibung zählen. Klären Sie das, bevor Sie es als „Nicht umlagefähig“ erfassen.'
export const RESERVE_INTEREST_TEXT = 'Zinsen auf die Rücklage sind Einnahmen und keine Zuführung. Erfassen Sie sie nicht als Kosten.'
export const CREDIT_INTEREST_TEXT = 'Zinsen auf ein Guthaben sind keine Kosten, und die Zinsen einer Mietkaution stehen in der Regel dem Mieter zu (§ 551 Abs. 3 BGB). Erfassen Sie sie nicht als Kosten.'
export const GRANT_TEXT = 'Ein Zuschuss ist keine Ausgabe. Erfassen Sie ihn nicht als Kosten: Er mindert in der Regel die Kosten der geförderten Maßnahme. Kommt er in einem anderen Jahr als deren Abzug, zählt er im Jahr der Zahlung zu den Einnahmen (R 21.5 Abs. 1 EStR).'

const REPAYMENT = /\b(sonder|darlehe?ns?|kredit|hypotheken)?tilgung/
// Eine Rate enthält Zinsen und Tilgung.
const INSTALMENT = /(kredit|darlehe?ns?|hypotheken|finanzierungs|kfw)[-\s]*rate|\brate\b.*(kredit\b|darlehe?n(?!s?[-\s]*(kasse|bank|nr|nummer|konto)))|annuit(ä|ae)t(?!en)/
// Zinsen für Geliehenes: keine Betriebskosten (§ 1 Abs. 1, § 2 BetrKV), aber Werbungskosten (§ 9 Abs. 1 Satz 3 Nr. 1 EStG).
// Erbbauzinsen gelten als Fremdkapitalkosten (§ 21 Abs. 1 II. BV).
const LOAN_INTEREST = /(schuld|kredit|kontokorrent|hypotheken|soll|finanzierungs|bereitstellungs|darlehe?ns|erbbau|erbpacht|bau|immobilien)[-\s]*zins|zinsaufw|zinsanteil|zinsbescheinigung/
const INTEREST = /^zinsen\b/
// „Zinsen und Kreditrate“, „Zinsen und Rückzahlung“: Der Betrag enthält mehr als die Zinsen. „Zinsen aus Kreditrate“ nicht.
const INTEREST_AND_MORE = /zins.*(\b(und|plus|sowie|nebst|mit|inkl)\b|[+&]|\/(?!\d)).*(rate\b|annuit(ä|ae)t(?!en)|r(ü|ue)ckzahlung)/
// „Zins Darlehen“, „Darlehen Zinsen“; „zinslos“ und „zinsgünstig“ nennen keine Zinsen.
const ANY_INTEREST = /zins(?!los|frei|g(ü|ue)nstig|bindung)/
const CREDIT_INTEREST = /(kautions|guthaben|\bhaben|sparbuch|tagesgeld|festgeld)[-\s]*zins|zins.*(kaution|tagesgeld|festgeld|guthaben|sparbuch)|kaution.*\bzins/
const LOAN = /darlehe?n(?!s?[-\s]*(kasse|bank|nr|nummer|konto|ausz))|kredite?\b(?![-\s]*(karte|institut|(und[-\s]+\w*)?bank))|kreditvertrag|kredit(r(ü|ue)ck)|finanzierung\b/
const LOAN_FEE = /(bearbeitungs|bereitstellungs|abschluss)(geb(ü|ue)hr|provision).*(kredit|darlehe)|(kredit|darlehe?ns?)[-\s]*bearbeitung/
const GRANT = /(tilgungs|kfw|bafa|f(ö|oe)rder)[-\s]*zusch(u|ü|ue)ss/
const DISCOUNT = /disagio|damnum/
const PREPAYMENT_PENALTY = /vorf(ä|ae)lligkeitsentsch/
const LOAN_INSURANCE = /restschuldversicherung|(kredit|darlehens)(ausfall)?versicherung|risikolebensversicherung/
const LOAN_COSTS = /(kredit|darlehens|finanzierungs)kosten/
// Anwalt, Notar und Makler mit eigener Rechnung; das bloße Wort kann der Beruf eines Mieters sein.
const FEES = /anwalts?(kosten|geb(ü|ue)hr|honorar)|notar(kosten|geb(ü|ue)hr)|makler(provision|courtage|kosten|honorar)/
const FEES_ALONE = /rechtsanw(a|ä)lt|maklergeb(ü|ue)hr/
const RENOVATION = /sanierung(?!sgebiet|sfahrplan)/
const ACCOUNT_COSTS = /kontof(ü|ue|u)hrung|bankgeb(ü|ue)hr|bankspesen/
// Eine Leistung, die für sich Betriebskosten ist. Bloße Teile des Hauses („Heizung“, „Wasser“, „Aufzug“) stehen nicht
// darin: „Sanierung Heizung“ und „Ratenkredit Heizung“ sind keine Betriebskosten.
const SERVICE = /wartung|pflege|reinigung|winterdienst|r(ä|ae)umdienst|hausmeister|hauswart|versicherung|haftpflicht|grundsteuer|(abfall|m(ü|ue)ll|wasser|kanal)\w*geb(ü|ue)hr|abfuhr|restm(ü|ue)ll|heiz(ö|oe)l|pellets|allgemeinstrom|heizkosten|schornsteinfeger|kaminkehrer|pr(ü|ue)fung/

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

// Nennt der Text Zinsen eines Darlehens und keine Tilgung? Steht eine Rate vor den Zinsen („Rate Darlehen inkl. Zinsanteil“),
// enthält der Betrag beides; „Zinsen aus Kreditrate“ sind nur Zinsen.
function onlyInterest(s: string): boolean {
  const interest = s.search(ANY_INTEREST)
  if (interest < 0 || !(LOAN_INTEREST.test(s) || INTEREST.test(s) || LOAN.test(s) || /annuit|\bkfw\b/.test(s))) return false
  if (INTEREST_AND_MORE.test(s)) return false
  const instalment = s.search(INSTALMENT)
  return instalment < 0 || interest <= instalment
}
// Nennt der Text eine eindeutige umlagefähige Leistung?
const namesService = (s: string): boolean => SERVICE.test(s) && operatingCategory(s) !== null
// Sanierung als Gegenstand der Rechnung: nicht im Firmennamen und nicht nur als Anlass einer Leistung.
const renovates = (s: string): boolean => RENOVATION.test(s) && !namesService(s)
// Das Darlehen als Gegenstand: Es steht vor der Leistung („Kredit für Heizöl“) oder ohne eine; dahinter ist es beiläufig
// („Gebäudeversicherung Darlehen Sicherungsschein“).
const borrows = (s: string): boolean => LOAN.test(s) && (!namesService(s) || s.search(LOAN) < s.search(SERVICE) || /(darlehen|kredit|finanzierung)\s+(für|fuer|zur|zum)\b/.test(s))

// Der Satz, warum Mietfuchs zu dieser Beschreibung keine Kostenart vorschlägt, sonst null: Umlagefähig ist es nicht, aber
// „Nicht umlagefähig“ zählte es ganz zu den Werbungskosten, und das stimmt für Tilgung nie und für den Rest nicht immer.
// Bestände und Belege können ohne Beschreibung kommen.
export function unclearCostText(text: string | null | undefined): string | null {
  const s = (text ?? '').trim().toLowerCase().replace(/(ohne|außer)\s+tilgung|tilgungsfrei\w*/g, '')
  if (RESERVE.test(s)) return besideReserve(s) && !ACCOUNT_COSTS.test(s) && !LOAN_INTEREST.test(s) ? RESERVE_INTEREST_TEXT : null
  if (GRANT.test(s)) return GRANT_TEXT
  if (REPAYMENT.test(s)) return LOAN_REPAYMENT_TEXT
  if (CREDIT_INTEREST.test(s)) return CREDIT_INTEREST_TEXT
  if (onlyInterest(s)) return null
  if (INSTALMENT.test(s) || (INTEREST.test(s) && INTEREST_AND_MORE.test(s))) return LOAN_REPAYMENT_TEXT
  if (DISCOUNT.test(s)) return DISCOUNT_TEXT
  if (PREPAYMENT_PENALTY.test(s)) return PREPAYMENT_PENALTY_TEXT
  if (LOAN_INSURANCE.test(s)) return LOAN_INSURANCE_TEXT
  if (LOAN_FEE.test(s) || ACCOUNT_COSTS.test(s)) return null
  if (LOAN_COSTS.test(s)) return LOAN_COSTS_TEXT
  if (borrows(s)) return LOAN_REPAYMENT_TEXT
  if ((FEES.test(s) && !/versicherung/.test(s)) || renovates(s)) return OCCASION_TEXT
  return FEES_ALONE.test(s) && operatingCategory(s) === null ? OCCASION_TEXT : null
}
// Nur Tilgung und Raten, für den Hinweis der Steuerübersicht zu schon erfassten Positionen.
export const looksLikeRepayment = (text: string | null | undefined): boolean => unclearCostText(text) === LOAN_REPAYMENT_TEXT
// Finanzierung schlägt jede Kostenart, die die KI nennt; bei Sanierung, Anwalt und Makler bleibt deren Angabe stehen.
export const isFinancingText = (text: string | null): boolean => text !== null && text !== OCCASION_TEXT

// ---------- Vermutlich Finanzierung (#1148) ----------
//
// Eigene, weitere Muster nur für den Geldfluss: Die Muster oben speisen auch den Vorschlag der Kostenart und die Hinweise dazu, und
// dort wäre „Bankrate“ oder „Hypothek“ eine Änderung an anderer Stelle. Raten, Tilgung und Zinsen eines Darlehens sind es immer; ist
// nur das Darlehen genannt, zählt, ob davor eine Arbeit am Haus steht („Neue Heizung, Kredit Bank“ ist die Heizung).
const FINANCING_INSTALMENT = /bank[-\s]*rate|kapitaldienst|schuldendienst|bauspar|umschuldung|annuit(ä|ae)ten\b|\b(monats)?rate\b.*(\w*bank\b|sparkasse|\bkfw\b)|\bkfw[-\s]*rate|restschuld|abl(ö|oe)sung.*(kredit|darlehe)/
const FINANCING_INTEREST = /bank[-\s]*zins|zinszahlung|zinsbelastung|jahreszins|\bzins(en)?\b/
const FINANCING_LOAN = /hypothek(?!en?[-\s]*bank)|\w*(darlehen|kredit)s?\b(?![-\s]*(karte|institut))|darlehenskonto|baufinanzierung|finanzierung\b|grundschuld|^kfw\b/
// Zinsen auf Abgaben, verspätete Zahlungen und Kautionen gehören zu keinem Darlehen
const OTHER_INTEREST = /grundsteuer|steuer(schuld|nachzahlung|bescheid)|finanzamt|gemeinde|\bstadt\b|beitrag|abgabe|stundung|verzug|s(ä|ae)umnis|mahn|nachzahlung|kaution|mietsicherheit|guthaben|handwerker/
// Arbeiten am Haus und Leistungen drumherum
const WORKS = new RegExp('heizung|therme|kessel|w(ä|ae)rmepumpe|solar|photovoltaik|wallbox|fenster|t(ü|ue)re?n?\\b|dach|fassade|d(ä|ae)mmung|\\bbad\\b|badezimmer|k(ü|ue)che|boden|treppe|aufzug|balkon|keller|garage|carport|leitung|elektr|sanit(ä|ae)r|maler|fliesen' +
  '|umbau|ausbau|anbau|sanierung|modernisierung|renovierung|reparatur|instand|einbau|austausch|erneuer|montage|sonderumlage|berat(er|ung)|gutachten|planung|architekt|energieausweis|anwalt|l(ö|oe)schung')

// Steht vor dem Wort, das das Darlehen nennt, eine Arbeit oder Leistung? „Modernisierungskredit“ ist ein Wort und bleibt ein Darlehen.
function worksBeforeLoan(s: string): boolean {
  const at = s.search(FINANCING_LOAN) >= 0 ? s.search(FINANCING_LOAN) : s.search(LOAN)
  const before = s.slice(0, Math.max(0, s.slice(0, at).search(/\S*$/)))
  return WORKS.test(before) || namesService(before)
}

// Sind die Kosten vermutlich die eines Darlehens (#1148)? Zinsen, Raten, Tilgung und Nebenkosten der Finanzierung, nicht aber
// Guthabenzinsen, Zuschüsse, Kontoführung und der Erbbauzins: Der läuft wie eine Pacht weiter und gehört zu keinem Darlehen.
export function looksLikeFinancing(text: string | null | undefined): boolean {
  const s = (text ?? '').trim().toLowerCase()
  if (s === '' || RESERVE.test(s) || GRANT.test(s) || /erbbau|erbpacht/.test(s)) return false
  if (REPAYMENT.test(s) || INSTALMENT.test(s) || FINANCING_INSTALMENT.test(s)) return true
  if (CREDIT_INTEREST.test(s)) return false
  const loan = LOAN.test(s) || FINANCING_LOAN.test(s)
  if (!loan && OTHER_INTEREST.test(s) && /zins/.test(s)) return LOAN_INTEREST.test(s)
  if (onlyInterest(s) || LOAN_INTEREST.test(s) || (FINANCING_INTEREST.test(s) && operatingCategory(s) === null)) return true
  if (DISCOUNT.test(s) || PREPAYMENT_PENALTY.test(s) || LOAN_INSURANCE.test(s) || LOAN_FEE.test(s) || LOAN_COSTS.test(s)) return true
  return loan && !ACCOUNT_COSTS.test(s) && !worksBeforeLoan(s)
}

// Kosten eines Darlehens, die nicht im Jahreswert der Zinsen stehen (#1148): Vorfälligkeitsentschädigung, Gebühren, Versicherung
export function looksLikeLoanFee(text: string | null | undefined): boolean {
  const s = (text ?? '').trim().toLowerCase()
  return PREPAYMENT_PENALTY.test(s) || LOAN_INSURANCE.test(s) || LOAN_FEE.test(s)
}

// Ein Wort, das neben einer Leistung nur den Empfänger, die Firma oder den Anlass nennt; für Dateinamen, die Wort für Wort
// gelesen werden (`categoryFromName`).
export const isIncidentalWord = (word: string): boolean => /verwalter(?!verg|geb|kost|hono)|rechtsanw|makler|sanierung/.test(word.toLowerCase())

// Auch neben dem Namen einer umlagefähigen Kostenart nicht umlagefähig: „Instandsetzung Müllplatz“ (§ 1 Abs. 2 BetrKV für
// Verwaltung und Instandsetzung).
const NEVER_OPERATING = /kontof(ü|ue)hrung|instandsetz|steuerberat|verwalter(verg(ü|ue)t|geb(ü|ue)hr|kosten|honorar)/
// Zählt nur, wenn keine andere Kostenart im Text steht: Es kann ein Nebenbetrag sein („Abwasser inkl. Zinsen“) oder der
// Empfänger der Rechnung („Heizkostenabrechnung Hausverwalter Meier“).
const NOT_OPERATING_ALONE = /\bzinsen\b|bankgeb(ü|ue)hr|bankspesen|verwalter/
// Behörden als Absender sind keine Verwaltungskosten: „Stadtverwaltung Grundsteuer“.
const AUTHORITY = /(stadt|gemeinde|kreis|bezirks|kommunal|landes|amts|finanz)verwaltung|verwaltungs(gemeinschaft|verband)/g
// „Müller“ ist ein Name, „Müllerfassung“ nicht.
const WASTE = /müll(?!er(s|in)?\b|erstr)|abfall|restabfall|biotonne|wertstoff/

// Die umlagefähige Kostenart, die der Text nennt, sonst null.
function operatingCategory(s: string): string | null {
  if (WASTE.test(s)) return 'Müllabfuhr'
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
  return null
}

// Ordnet eine frei formulierte Kategorie (z. B. aus der KI-Auswertung) der
// nächstliegenden Betriebskostenart zu, statt hart auf „Sonstige“ zu fallen. Leer heißt: Mietfuchs schlägt bewusst keine
// Kostenart vor (`unclearCostText` sagt, warum); wer das Ergebnis anzeigt, lässt wählen.
export function matchCategory(raw: string): string {
  if (CATEGORIES.includes(raw)) return raw
  if (unclearCostText(raw) !== null) return ''
  const s = raw.trim().toLowerCase().replace(AUTHORITY, '')
  // Vor allen umlagefähigen Kostenarten: „Darlehenszinsen Heizung“, „Instandsetzung Müllplatz“ (#1207).
  const neverOperating = NEVER_OPERATING.test(s) || LOAN_FEE.test(s) || LOAN_INTEREST.test(s) || (!RESERVE.test(s) && (INTEREST.test(s) || onlyInterest(s)))
  if (!neverOperating && WASTE.test(s)) return 'Müllabfuhr'
  // Vor „Instandhaltung“: Die Instandhaltungsrücklage ist die Zuführung zur Erhaltungsrücklage (#143). Eine Entnahme oder
  // Zahlung daraus ist eine bezahlte Erhaltungsmaßnahme mit eigener Kostenart (#96).
  if (looksLikeReserveContribution(s)) return RESERVE_CONTRIBUTION_CATEGORY
  if (looksLikeReserveWithdrawal(s)) return RESERVE_WITHDRAWAL_CATEGORY
  // Reparaturen, Instandhaltung und Dämmung zuerst: „Heizungsreparatur“ ist nicht umlagefähig und
  // darf nicht über „heiz“ zur Heizkostenart werden.
  if (neverOperating || /instandhalt|reparatur|dämmung|verwaltung|nicht umlage/.test(s)) return 'Nicht umlagefähig'
  const operating = operatingCategory(s)
  if (operating !== null) return operating
  if (NOT_OPERATING_ALONE.test(s)) return 'Nicht umlagefähig'
  if (/darlehe?ns?[-\s]*(nr|nummer|konto|ausz)/.test(s)) return ''
  return 'Sonstige Betriebskosten'
}

// Sinnvolle Vorbelegung des Umlageschlüssels je Kostenart
export function defaultKeyFor(category: string): CostKey {
  if (category === 'Wasser/Abwasser' || category === 'Müllabfuhr') return 'persons'
  return 'area'
}
