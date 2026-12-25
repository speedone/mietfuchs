// Die Lücken des Rechenkerns, die kein Bestand erreicht (#1340, kern-abdeckung.test.ts): wie eine Lücke eingeordnet wird
// und welcher Grund für ihre Gruppe gilt. Die Liste selbst steht in server/test/fixtures/kern/luecken.json; geschrieben
// wird sie mit `node scripts/kern-abdeckung.mjs --liste`, ein von Hand eingetragener Grund bleibt dabei stehen.
//
// `art` sagt, was dort steht: `Hinweis` ist Text für den Vermieter ohne Wirkung auf einen Betrag, `Abwehr` ein Rückfall
// für Angaben, die fehlen oder krumm sind (`?? 0`, `throw`), `Rechnung` rechnet oder entscheidet. Eine Lücke der Art
// `Rechnung` ist eine Schuld: Ihr Grund sagt, warum kein Bestand sie erreicht, oder „offen“.
import type { Gap } from './kernelCoverage.ts'

export type GapArt = 'Hinweis' | 'Abwehr' | 'Rechnung'
export type ListedGap = { file: string, fn: string, text: string, zeichen: number, art: GapArt, grund: string }
export const OPEN_REASON = 'offen: Kein Bestand und kein mitgeschriebener Aufruf erreicht die Stelle.'

const NOTICE_CALL = /\b(warn|makeNotice|hint|fail|failed|none)\(|\b(notices|parts|blocked|reasons|problems|facts|steps|lines)\.push\(/
const NOTICE_FN = /Notices?$|Notice$|Text$|Steps?$|Label|label|describe|Problem|problem|Sentence|Words?$|fmt|Phrase|Hint/
export function artOf(gap: Gap): GapArt {
  const t = gap.text
  // Rückfälle: der rechte Teil von `??` und `||`, ein leerer Wert im anderen Zweig, ein Abbruch.
  if (/^(\?\?|\|\|)/.test(t) || /^: (null|undefined|0|''|\[\]|\{\}|false|true|new Map|new Set)\b/.test(t) || /^(null|undefined|0|''|\[\]|false|true)\b ?[,;)\]}]?$/.test(t)) return 'Abwehr'
  if (/^throw\b|throw new /.test(t)) return 'Abwehr'
  // Hinweise: der Aufruf, der einen Hinweis bildet, ein Textstück in einem Satz, eine Funktion, die nur Text baut.
  if (NOTICE_CALL.test(t) || /^[`'"]/.test(t) || /^[?:] ?[`'"]/.test(t) || /^return [`'"]/.test(t) || /^\$\{/.test(t) || NOTICE_FN.test(gap.fn)) return 'Hinweis'
  return 'Rechnung'
}

// Der Grund einer Gruppe von Lücken der Art `Rechnung`, nach Modul und Funktion; die erste passende Regel gilt.
const GROUPS: { file?: RegExp, fn?: RegExp, grund: string }[] = [
  { file: /^fuel\.ts$/, grund: 'Brennstoff über mehrere Heizperioden (Schätzung, Storno, abgeschlossene Nachbarperiode, Hochtarif): Die Tests dazu rufen fuel.ts unmittelbar und stehen nicht in den mitgeschriebenen Aufrufen; kein Zufallsbestand hat Lieferungen über die Grenze einer abgeschlossenen Heizperiode.' },
  { file: /^dhw\.ts$/, grund: 'Warmwasseranteil in Sonderlagen (Menge statt Kilowattstunden, gemischte Wärmeerzeugung, Vorrat, Contracting): Die Tests dazu rufen dhw.ts unmittelbar; die Bestände tragen Gas in kWh und eine Wärmepumpe ohne Warmwasser.' },
  { file: /^co2Refund\.ts$/, grund: 'CO₂-Erstattung an Mieter, die selbst heizen: Den Vorschlag ruft die Route, nicht die Abrechnung; kein Bestand trägt eine Erstattung.' },
  { file: /^halfSplit\.ts$/, grund: 'Hälftige Teilung in Sonderlagen (Notfalleinbau, Neubau, Zweifamilienhaus, angespannter Markt): Der Bestand kennt nur den Einbau nach § 43 GModG.' },
  { file: /^co2\.ts$/, grund: 'CO₂-Aufteilung mit Beschränkung des Vermieters oder Nichtwohngebäude (§ 8, § 9 CO2KostAufG): Kein Bestand trägt die Merkmale.' },
  { file: /^heating\.ts$/, grund: 'Eigene Heizkostenabrechnung mit fehlenden oder geschätzten Geräten (§ 9a HeizkostenV) und Heizkostenverteilern: Die Bestände haben vollständige Wärmezähler.' },
  { file: /^ownedWindow\.ts$|^cheapRent\.ts$/, grund: 'Verbilligte Vermietung nach dem Jahr des Verkaufs und mit Pauschale in der Besitzzeit: Die Bestände enden mit dem Jahr des Verkaufs.' },
  { file: /^rentAllocation\.ts$/, grund: 'Tilgung in Sonderlagen (Mieten in einem anderen Programm, gebundene Aufrechnung, Rücknahme über mehrere Einträge): Kein Bestand trägt sie.' },
  { file: /^outflow\.ts$|^meterRest\.ts$|^caretaker\.ts$/, grund: 'Randfall des Moduls, den kein Bestand trägt (Verteilung nach § 82b EStDV, Zwischenzähler, Vergütung über der Miete).' },
  { fn: /^(taxReport|taxReportFor|receivedIncome|withVatLines|asStatedYear|carryShareCents)/, grund: 'Steuer in Sonderlagen (Angehörige mit Inklusivmiete, Rumpfjahr, Übertrag aus dem Vorrat): Die Bestände der Steuer sind die der Abrechnung, ohne diese Angaben.' },
  { fn: /^(statementCharge|atRatio|vatNotices|splitCharge)/, grund: 'Umsatzsteuer je Mieter mit Rechnung und Vereinnahmung: Die Bestände mit Umsatzsteuer haben keine Zahlungen auf die Abrechnung und keine archivierte Rechnung.' },
  { fn: /^(tenancyAccount|ledgerRows|rentLedger|rentStatement|rentOpenByMonth)/, grund: 'Mietkonto in Sonderlagen (übernommene Rückstände, Verjährung, Übergang an den Erwerber im laufenden Monat): Kein Bestand trägt sie.' },
  { fn: /^(keyUsageOf|flatPart|flatDevices|dayKeyRaws|commercialSplit|direct)$/, grund: 'Verteilung in einer Kombination, die kein Bestand trägt (Zimmer mit Geräteschlüssel oder Hauptzähler in der Besitzzeit, Vorwegabzug mit Nutzungswechsel, Direktzuordnung an mehrere Zimmer).' },
]
export function reasonOf(gap: Gap, art: GapArt): string {
  if (art === 'Hinweis') return 'Hinweistext ohne Wirkung auf einen Betrag.'
  if (art === 'Abwehr') return 'Rückfall für eine Angabe, die in jedem Bestand gesetzt ist, oder Abbruch bei krummem Bestand.'
  return GROUPS.find((g) => (!g.file || g.file.test(gap.file)) && (!g.fn || g.fn.test(gap.fn)))?.grund ?? OPEN_REASON
}
export const keyOf = (g: { file: string, fn: string, text: string }): string => `${g.file}|${g.fn}|${g.text}`
