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

const NOTICE_CALL = /^\{? ?(warn|makeNotice|hint)\(|^\{? ?(notices|parts|blocked|reasons|problems|facts|steps|lines)\.push\(/
const NOTICE_FN = /Notices?$|Notice$|Text$|Steps?$|Label|label|describe|Problem|problem|Sentence|Words?$|fmt|Phrase|Hint/
// Woran man sieht, dass in der Lücke gerechnet oder entschieden wird: eine Zuweisung mit Rechenzeichen, ein Aufsummieren,
// ein Ergebnis, das einen Zweig sperrt (`none(…)`, `fail(…)`).
const COMPUTES = /(const|let) \w+ = [^`'"]*[*/]|[+\-*/]= |\breduce\(|Math\.|\b(none|fail|failed)\(/
export function artOf(gap: Gap): GapArt {
  const t = gap.text
  // Eine Funktion, die nur Text baut, ist Hinweis, was immer darin steht.
  if (NOTICE_FN.test(gap.fn)) return 'Hinweis'
  // Rückfälle: der rechte Teil von `??` und `||` mit einem festen Wert, ein leerer Wert im anderen Zweig, ein Abbruch.
  if (/^(\?\?|\|\|) ?[^(]*$/.test(t) || /^: (null|undefined|0|''|\[\]|\{\}|false|true|new Map|new Set)\b[^(]*$/.test(t) || /^(null|undefined|0|''|\[\]|false|true)\b ?[,;)\]}]?$/.test(t)) return 'Abwehr'
  if (/^throw\b|^\{? ?throw new /.test(t)) return 'Abwehr'
  // Ein Block, der einen Hinweis bildet und dabei nichts rechnet (`{ const many = …; warn(…) }`).
  if (/\bwarn\(/.test(t) && !/[+\-*/]= /.test(t) && !/\b(forced|notDistributedByError)\b/.test(t)) return 'Hinweis'
  // Ein Zweig, der nur abbricht oder nichts liefert, weil es nichts zu rechnen gibt: `continue`, `return null`, ein
  // leeres Ergebnis, ein Zugriff über `?.`, eine Funktion, die nur einen festen Wert oder ein Feld liefert.
  if (/^(continue|break|return|return (null|undefined|\[\]|0|false|true|\{\}))$/.test(t) || /^[?:] (\[\]|null|undefined|\{\}|0|1)$/.test(t)
    || /^\?\.\w+$/.test(t) || /^\(\w*\) => (true|false|0|1|undefined|\w+\.\w+)$/.test(t) || /^\(_\w+ ?, _\w+ ?\) => 0$/.test(t) || /^\?\? \(\(\) => \d\)$/.test(t)) return 'Abwehr'
  if (COMPUTES.test(t)) return 'Rechnung'
  // Hinweise: der Aufruf, der einen Hinweis bildet, oder ein Textstück in einem Satz.
  if (NOTICE_CALL.test(t) || /^[`'"]/.test(t) || /^[?:] ?[`'"]/.test(t) || /^return [`'"]/.test(t) || /^\$\{/.test(t)) return 'Hinweis'
  return 'Rechnung'
}

// Der Grund einer Gruppe von Lücken der Art `Rechnung`, nach Modul und Funktion; die erste passende Regel gilt.
// Die Gründe sind am Quelltext gelesen (was die Stelle verlangt und warum kein Bestand es trägt), nicht je Stelle
// nachgestellt. „Unerreichbar“ heißt: Die Stelle lässt sich mit keinem Bestand erreichen; sie gehört auf die Liste des
// toten Codes für das Zerlegen (Schritt 18 des Umbaus).
export const DEAD = 'Unerreichbar: '
// calc.ts und die Bausteine, die der Umbau daraus herauslöst (server/src/kernel/): Die Regeln nennen Funktion und Text,
// und beide ziehen unverändert mit um.
const CALC = /^(calc|kernel\/\w+)\.ts$/
const GROUPS: { file?: RegExp, fn?: RegExp, text?: RegExp, grund: string }[] = [
  { file: /^kernel\/occupancy\.ts$/, fn: /^(holdersOf|heldDays|besideOf)$/, grund: 'Sicht auf die Belegung (Halter je Tag, gehaltene Tage, Tage daneben), die in der Abrechnung noch niemand liest: Der Nachweis je Position (Schritte 9 bis 12 des Umbaus) baut darauf. Bis dahin gelesen und geprüft von kernel-occupancy.test.ts und invariant-belegung.test.ts.' },
  // ---------- calc.ts, nach Stelle ----------
  { file: CALC, fn: /^withinShares$/, grund: `${DEAD}zweiter Durchgang der Verteilung des Lohns innerhalb der Kostenanteile, soweit er noch etwas vergibt (er läuft, findet aber nie Platz, weil der erste schon alles vergeben hat). Der Kommentar am Code nennt die Messung (46 Millionen Fälle erschöpfend, 2 Millionen zufällig): Der erste Durchgang ergab immer genau den Lohn.` },
  { file: CALC, text: /periodLabel\((u\.owner|carry\.other)\)/, grund: 'Bezeichnung einer abgeschlossenen Heizperiode im Hinweis, wenn zu ihr kein Abschluss mit eigener Bezeichnung vorliegt: nur der Wortlaut, kein Betrag. Die Hinweise selbst sind erreicht, jeweils mit Abschluss.' },
  { file: CALC, text: /^: x\.qty \* f$/, grund: 'Verbrauch eines ausgenommenen Zimmers mit eigenem Zähler, wenn der Rest des Hauptzählers nicht auf die Zimmer geht: Zimmerzähler, Ausnahme und Rest ohne Zimmer treffen in keinem Bestand und keiner Abwandlung zusammen.' },
  { file: CALC, fn: /^landlordRecipients$/, grund: 'Rest des Vermieters, der nur durch Rechenrauschen unter 0 liegt: hängt an der Reihenfolge der Gleitkommasummen, in keinem Bestand aufgetreten.' },
  { file: CALC, text: /co2Restriction|co2NonResidential|factsRestriction|blendedPermille/, grund: 'CO₂-Aufteilung mit öffentlich-rechtlicher Beschränkung (§ 9 CO2KostAufG) oder im Nichtwohngebäude (§ 8): Kein Bestand und kein mitgeschriebener Aufruf trägt die Merkmale an der Anlage in dieser Verbindung.' },
  { file: CALC, fn: /^(adjust|restriction|expectedOf|pieces)$/, grund: 'CO₂-Aufteilung mit öffentlich-rechtlicher Beschränkung (§ 9 CO2KostAufG) oder im Nichtwohngebäude (§ 8), dazu die hälftige Teilung über den Wechsel der Rechtslage in einer Heizperiode.' },
  { file: CALC, fn: /^halfSplitOf$/, grund: 'Hälftige Teilung nach § 5a CO2KostAufG in Sonderlagen: Notfalleinbau, Neubau, Ende des angespannten Wohnungsmarkts, Stilllegung nach dem Einbau. Die Bestände kennen nur den Einbau nach § 43 GModG.' },
  { file: CALC, text: /halfSplitTwoFamily|HALF_SPLIT_TOLERANCE|re\.percentOk/, grund: 'Hälftige Teilung im selbst bewohnten Zweifamilienhaus und ihre Prüfung an der Abrechnung eines Messdienstes: Kein Bestand hat beides.' },
  { file: CALC, text: /carry\.frozenVatCents|layerVat|stockWithoutTemplate|carry\.landlord|stockAt\(|closedOf\(/, grund: 'Brennstoff mit eingefrorener Nachbarperiode oder Vorrat samt Umsatzsteuer: Übertrag, dessen eingefrorener Teil Vorsteuer trägt, und Vorrat ohne Brennstoffposition. Die Bestände mit Vorrat haben keine Umsatzsteuer.' },
  { file: CALC, fn: /^(plantFuelIn|deliveries|booksFuel|plantMeterKwh|creditYears)$/, grund: 'Lieferungen in Sonderlagen: Rechnung ohne Messdienst (`usedByService: false`), Gutschrift über den Jahreswechsel, Zähler der Anlage in fremder Einheit, monatliche Vergleichswerte.' },
  { file: CALC, text: /mainRestRaw|roomsWithRest|toRoomOutside|plan\.subs|refShort|isStandard|ownMeter\(|measuredUnit|outsideRaw \+= raw|meter\.units-mixed|meter\.no-consumption|groupUse|roomsBeside|m\.type === 'warmwasser'/, grund: 'Verbrauchsschlüssel in Sonderlagen: Zimmer hinter einem Bezugszähler, Zwischenzähler mit Ziel, Zähler in verschiedenen Einheiten, Warmwasserzähler im Zimmer neben dem Kaltwasserzähler der Wohnung, Position ohne jeden Verbrauch.' },
  { file: CALC, fn: /^(coveredDaysOf|unitCoveredDays|ownMeter|outsideOfSplit|daysAllSelf|tariffsMixedInKey|tariffConsumption|consumptionOverview|recipientSpans|meterUnitIds)$/, grund: 'Zähler in Sonderlagen: Ablesesegment ohne gemerkten Tagesanteil, Kette zweier Zähler an einem Platz, zwei Tarife mit Übergang im Zeitraum, Rest des Hauptzählers neben mehreren Abschnitten der Eigennutzung.' },
  { file: CALC, fn: /^(beside|inBasis|outside|outsideRanges|deviceRaws|raws|weight|kindSegs|gewerbeOnly|splitFlat|keyRaws)$/, grund: 'Verteilung in einer Verbindung, die kein Bestand trägt: Geräteschlüssel mit Zimmern oder mit Vorwegabzug für Gewerbe, Wohnung mit Zimmern ohne Personen, „nur Gewerbe laut Vertrag“ mit Teilnehmern, Einheit mit drei Stufen der Art im Zeitraum.' },
  { file: CALC, text: /devicesNone\(\)|overlapExtra\(|noBasis\(r\.noBasis\)|targets\.length = 0|: daysOf\(row\)/, grund: 'Verteilung in einer Verbindung, die kein Bestand trägt: Vorwegabzug für Gewerbe mit überschneidenden Mietverhältnissen, mit Geräteschlüssel ohne Geräte oder mit einer Gruppe ohne Verteilbasis.' },
  { file: CALC, fn: /^(book|vatNotYetOf|components)$/, grund: 'Umsatzsteuer in Sonderlagen: Inklusivmiete und Pauschale mit Option, zwei Mieter mit offener Vorsteuer, Heizvorauszahlung in der getrennten Heizkostenabrechnung. Die Bestände mit Umsatzsteuer rechnen kalt und mit Vorauszahlung ab.' },
  { file: CALC, text: /onInvoiceCharge|vatParts\./, grund: 'Umsatzsteuer mit Rechnung im Archiv (`invoiceReceiptsUntil` mit `onInvoiceCharge`): Den Rückruf setzt nur die Route der Rechnung.' },
  { file: CALC, fn: /^(assumedFromOf|baseRentArrears|rentGapFor|januaryDueInWindow|verdictOf|firstDayIn|yearOf|byArea|operatingPowerBalanceItem|areaOfUnit|usageOfPart|of|nameOf)$/, grund: 'Mietkonto und Steuer in Sonderlagen: Übergang an den Erwerber neben einem anderen Programm, Kaltmiete ohne Staffel bis zum Ende des Zeitraums, Januarmiete eines im Dezember beendeten Mietverhältnisses, Ausgleich des Betriebsstroms mit Eigennutzung, Mietverhältnis ohne Wohnung.' },
  { file: CALC, fn: /^(selfBlocksOf|jointAreaOf|coversWater|waterBaseOf|waterCutsOn|laterSeparate|reliefFactor|heatingOnCombinedLine|steps|cutList)$/, grund: 'Eigene Heizkostenabrechnung in Sonderlagen: gemeinsame Fläche zweier Anlagen, zweite Vorauszahlung deckt Wasser bei einem Kesseltausch, Kürzungsrecht bei Warmwasser ohne Zähler, Abzug in einer später getrennt abgerechneten Heizperiode.' },
  { file: CALC, text: /heating\.target-invalid|cutOf\.rows|laterSeparate\(|heatOnlyItems|remoteUnknown|kind: 'heatingCosts'|pot\.foreign|SERVICE_FUEL_TOLERANCE|CO₂-Ausstoß laut Rechnung|\(a, s\) => a \+ s\.value|\(\) => \(\{ min: 0, max: 100 \}\)|: \{ none: true \}|\? \[excluded\]|selfRaw = 0|sum < 0/, grund: 'Heizung in Sonderlagen: Position der eigenen Heizkostenabrechnung ohne gültiges Ziel, Kürzung nach § 12 HeizkostenV je Nutzer, Messdienst mit fremden Positionen im Topf, Fernablesbarkeit unbekannt, Vorschlag der Vorauszahlung über eine später getrennte Heizperiode.' },
  { file: CALC, fn: /^(inhabited|presumedGarageLike)$/, grund: 'Vermutung „Garage“ und „bewohnt“ bei einer Einheit mit Nutzungswechsel, die im Zeitraum selbstgenutzt mit Personen und ohne Fläche ist: Die Bestände haben Eigennutzung nur mit Fläche.' },
  { file: CALC, text: /o\.key === 'external' && o\.sourceId|computePrepaymentCents\(t, period\)|!c\.heatingPlantId|baseUsage\(u\)|\? y\.(from|to)|n\.subject = |: itemSubject\(item\)|: label|: DELETED_UNIT|VALUE_CHANGE_LABEL|KEY_PHRASES|recipients\.flatMap|candidates\.filter|\(a, x\) => a \+ x\.raw/, grund: 'Beschriftung, Bezug oder Summe für einen Hinweis (Teile einer Hausgeldrechnung, gelöschte Einheit, Rechtswert geändert, Name eines Grundes beim Vermieter) und Rückfall auf die Angabe an der Einheit: kein Betrag der Abrechnung hängt daran.' },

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
  return GROUPS.find((g) => (!g.file || g.file.test(gap.file)) && (!g.fn || g.fn.test(gap.fn)) && (!g.text || g.text.test(gap.text)))?.grund ?? OPEN_REASON
}
export const keyOf = (g: { file: string, fn: string, text: string }): string => `${g.file}|${g.fn}|${g.text}`
