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
  { file: /^kernel\/occupancy\.ts$/, fn: /^holdersOf$/, grund: 'Die Halter einer Einheit mit ihren Tagen, die in der Abrechnung noch niemand liest: Die Messfunktion (Schritt 9 des Umbaus, `holdings`) baut darauf. Bis dahin gelesen und geprüft von belegung-kern.test.ts und invariant-belegung.test.ts.' },
  // Verteilung (#1422 bis #1496): gemessen, welcher Test die Stelle ausführt.
  { file: CALC, fn: /^poolNote$/, grund: 'Heizposition nach Geräten bei Aufteilung nach Gradtagen (#1591): Dort entfällt der Zusatz „für … von … Tagen“ im Rechenweg. Kein Betrag.' },
  { file: CALC, fn: /^rawOf$/, text: /^\?\? daysOf\(x\)$/, grund: `${DEAD}Den Teil einer Zeit braucht nur der Vorwegabzug mit Umbau, und dort gibt es die Tage der Seite immer (#1591).` },
  { file: CALC, fn: /^(deviceRaws|dayKeyRaws)$/, text: /return \{ targets: \[\], selfRaw: 0, outsideRooms: \[\], .*away: \{ spans:/, grund: 'Vorwegabzug mit Umbau, und eine Seite liegt an jedem ihrer Tage außerhalb der Abrechnung (#1591): calc-vorwegabzug.test.ts rechnet beide Richtungen für alle vier Schlüssel nach.' },
  { file: CALC, fn: /^deviceSide$/, grund: 'Vorwegabzug nach Geräten, wenn eine Einheit umgebaut wird oder die Abrechnung verlässt (#1447, #1468): Die mitgeschriebenen Aufrufe und die wenigen Startwerte dieser Messung treffen die Lage nicht; calc-geraete.test.ts rechnet von Hand, vorwegabzug-umbau-tage.test.ts tageweise an Zufallsbeständen.' },
  { file: CALC, fn: /^moveOwnRooms$/, grund: 'Zeit einer Wohnung außerhalb der Abrechnung neben einem eigenen Zimmer ohne Personenzahl (#1450): Die mitgeschriebenen Aufrufe und die wenigen Startwerte dieser Messung treffen die Lage nicht; calc-zimmer.test.ts und calc-hauptzaehler.test.ts prüfen sie.' },
  { file: CALC, text: /^\? restPerMeasured$/, grund: 'Dieselbe Umbuchung zwischen zwei Zeilen des Vermieters (#1450), wenn der Rest nach den Zählern geht: kein Mieterbetrag. calc-hauptzaehler.test.ts und calc-zimmer.test.ts prüfen sie; ein Aufruf damit ist gegen 0.29.0 nicht vergleichbar.' },
  { file: CALC, text: /^\? partial\.filter\(\(p\) => p\.landlordDays > 0\)$|^: ESTIMATE_WAY$/, grund: 'Wortlaut des Hinweises, dass Mieter die Lücke der eigenen Wohnung mittragen (#1510): kein Betrag. calc-hauptzaehler.test.ts prüft ihn.' },
  { file: CALC, text: /drained\.reduce|gapSentence\(ownRest|^\(p\) => p\.landlordDays > 0$|^\(id \) => flatIdOfRoom\.get\(id\)$/, grund: 'Rest des Hauptzählers, wenn einer Wohnung Messwerte fehlen oder der Hauptzähler wenige Tage zu kurz misst (#1448, #1483): Die mitgeschriebenen Aufrufe und die wenigen Startwerte dieser Messung treffen die Lage nicht; calc-hauptzaehler.test.ts rechnet von Hand, hauptzaehler-luecken-tage.test.ts tageweise an Zufallsbeständen.' },
  { file: CALC, text: /r\.own\.raw !== 0|from: 'mainMeterRest', \.\.\.r\.own|^: sp\.landlord$/, grund: 'Rest des Hauptzählers an eine Wohnung mit Zimmern, in der niemand eine Personenzahl hat (#1450, #1475): Kein Bestand dieser Messung trägt beides; kostenschluessel-nutzung-kern.test.ts prüft die Stelle.' },
  { file: /^kernel\/context\.ts$/, fn: /^gapOf$/, text: /^\?\? union\(\[\]\)$/, grund: `${DEAD}eine Einheit mit wechselnder Nutzung, die in der Belegung fehlt. Die Belegung führt jede Einheit des Schnappschusses.` },
  { file: /^kernel\/context\.ts$/, text: /^\? \{ main: measuredRest\.main/, grund: 'Hauptzähler, der wenige Tage zu kurz misst und an diesen Tagen weniger zeigt als die Wohnungszähler (#1483): Die Mengen stehen nur im Hinweis. hauptzaehler-luecken-tage.test.ts erreicht die Stelle.' },
  { file: /^kernel\/readings\.ts$/, fn: /^use$/, grund: 'Verbrauch außerhalb der Tage, an denen der Zähler allein misst (Warmwasser hinter dem Kaltwasserzähler, #1473): hauptzaehler-luecken-tage.test.ts und personen-hinweis-steuer.test.ts erreichen die Stelle.' },
  { file: /^kernel\/readings\.ts$/, fn: /^restOverGaps$/, grund: 'Hochrechnung, die den Rest nicht erhöht (nichts fehlt an den Tagen ohne Hauptzähler, oder der Rest ist negativ; #1483): calc-hauptzaehler.test.ts und hauptzaehler-luecken-tage.test.ts rechnen sie.' },
  { file: /^kernel\/readings\.ts$/, text: /^\(ids , next \) => \(ids\.some|^\(c , next \) => \(lacks\(|^\(a, b\) => rank\(/, grund: 'Drei Hauptzähler, von denen zwei der abgelöste sein können (#1545, #1580): Kein Bestand dieser Messung trägt drei. calc-hauptzaehler.test.ts rechnet den Fall in jeder Reihenfolge der Datensätze.' },
  { file: CALC, fn: /^ownRoomExtra$/, grund: 'Anlage V im Jahr des Kaufs oder Verkaufs: der Zähler einer Wohnung mit Zimmern nach Personen, in der niemand eine Personenzahl hat (#1450). Kein Bestand und kein Test trägt es; die Stelle entscheidet nur, was davon in der Besitzzeit privat ist, kein Mieterbetrag hängt daran.' },
  { file: CALC, fn: /^deductsForCommercial$/, grund: 'Betriebsstrom als Vorwegabzug aus dem Allgemeinstrom, der selbst einen Vorwegabzug für Gewerbe hat (#1422): invariant-betriebsstrom-steuer.test.ts erreicht die Stelle. Sie entscheidet, ob ein Hinweis nach einer fehlenden Personenzahl fragt.' },
  { file: CALC, text: /mains\[0\]\?\.id === mr\.referenceMeterId|!named\.has\(u\.(id|parentUnitId)/, grund: 'Anlage V: gewählter Bezugszähler neben einer Einheit außerhalb, einmal genannt, einmal nicht (#1509). Kein Bestand dieser Messung trägt es; steuer-verteilung-kern.test.ts rechnet beide Stellen von Hand und wird rot, wenn eine fehlt.' },
  { file: CALC, fn: /^(reachedByRest|warnRoomsNoArea)$/, grund: 'Zimmer ohne Fläche (#1615): Die Stelle entscheidet nur, welche Zimmer der Satz zur Schätzung im Rechenweg der Anlage V nennt und ob der Hinweis den Satz zu den übrigen Schlüsseln trägt. Kein Betrag hängt daran.' },
  // ---------- calc.ts, nach Stelle ----------
  // Heizung und Vorschlag nach § 560 (#1425, #1464 bis #1492), am Quelltext gelesen.
  { file: CALC, text: /^else outsideRaw \+= raw$/, grund: `${DEAD}ein Mietverhältnis im Heizplan, das in der Abrechnung fehlt. Seit #1425 lesen beide dieselbe Belegung; der Betrag ginge an den Vermieter.` },
  { file: CALC, fn: /^waterBaseOf$/, text: /^return \{ cents: 0, unknown: false \}$/, grund: `${DEAD}ein Mieter der eigenen Heizkostenabrechnung ohne Abrechnung. Seit #1425 lesen beide dieselbe Belegung.` },
  { file: CALC, fn: /^overlapExtra$/, grund: 'Überschneidung, bei der einer der beiden keinen vermieteten Tag hat (die Wohnung ist seine ganze Mietzeit selbst genutzt): Kein Bestand trägt sie. Es geht um den Mehrbetrag im Hinweis, und der ist dort 0; kein Anteil hängt daran.' },
  { file: CALC, fn: /^countsTo$/, grund: 'Wortlaut der Rückfrage zu einer fernen Ablesung neben einer Überschneidung (Zeit davor oder danach): kein Betrag.' },
  { file: CALC, fn: /^selfBlocksOf$/, text: /^: cents$/, grund: 'Aufteilung eines Betrags für Heizung und Warmwasser bei einem Nutzer ohne jedes Gewicht: Schutz vor der Teilung durch 0, er trägt dort höchstens einen Restcent.' },
  { file: /^heating\.ts$/, fn: /^yearScaleOf$/, grund: 'Maß aufs Jahr für einen Nutzer ohne Gewicht im Topf: Schutz vor der Teilung durch 0. Sein Anteil ist 0 und bleibt es, mit welchem Maß auch immer.' },
  { file: CALC, text: /^: c\.serviceFrom !== undefined && c\.serviceTo !== undefined \? cutSpan/, grund: 'Vorschlag nach § 560: übertragener Brennstoff neben einer Brennstoffposition mit Leistungszeitraum, aber ohne Lieferung. Kein Bestand trägt beides; betroffen wäre nur der Vorschlag.' },
  { file: CALC, fn: /^partlyActive$/, text: /plantIds|heatingPart/, grund: 'Vorschlag nach § 560: Kesseltausch zusammen mit übertragenem Brennstoff oder mit einer Heizposition ohne Angabe, wofür sie ist. Kein Bestand trägt beides; betroffen wäre nur der Vorschlag.' },
  { file: CALC, fn: /^wholeYear$/, text: /dropped\.add/, grund: 'Vorschlag nach § 560 im Rumpf: unvollständiges Vorjahr nach einem Kesseltausch (#1571). calc-vorschlag-heizmass.test.ts rechnet die Lage von Hand, kernel-compare.test.ts vergleicht sie an `halfLastYearStock`; an einem mitgeschriebenen Aufruf kann die Liste sie gegen 0.29.0 nicht nachrechnen.' },
  { file: CALC, fn: /^root$/, text: /^: id$/, grund: `${DEAD}der Teil einer Heizperiode, dessen Anlage im Schnappschuss fehlt. Jeder Teil entsteht aus einer Anlage der Liste.` },
  { file: CALC, text: /refusedVacant/, grund: 'Leere Wohnung mit abgelehntem Abzug nach § 5a als Grund im Ausweis (#1626): kein Betrag. calc-halfsplit.test.ts prüft beide Werte.' },
  { file: CALC, fn: /^alike$/, grund: 'Vergleich zweier Mengen von Heizpositionen (#1626): Rückfall für einen Mieter, der in einer von beiden fehlt; beide lesen dieselben Abrechnungen.' },
  { file: CALC, fn: /^(?:fuelRows|reliefYear)$/, grund: 'Vorschlag nach § 560: Abzug einer Etagenheizung im Rumpfzeitraum (#1499). Kein Bestand dieser Messung trägt beides; calc-vorschlag-heizmass.test.ts rechnet die Lage von Hand, mit und ohne Wartung.' },
  { file: CALC, text: /ownPart|ownPlant|fixable/, grund: 'Vorschlag nach § 560: getrennte Heizkostenabrechnung einer Anlage, die nur einen Teil der Heizperiode heizt (#1500). Die wenigen Startwerte dieser Messung treffen die Lage nicht; die Vergleichsläufe tun es (`vorschlag-tausch-getrennt`), und calc-vorschlag-heizmass.test.ts rechnet sie von Hand.' },
  { file: CALC, fn: /^heatVerdict$/, text: /b\.factors\.has\(c\.id\)|^\? c\.amountCents$|entfallen \$\{parts\(fuel\)\}/, grund: 'Vorschlag nach § 560 im Rumpf ohne Kennzeichen am Brennstoff (#1504): calc-vorschlag-heizmass.test.ts rechnet die Lage von Hand. Der mitgeschriebene Aufruf dazu trifft diesen Zweig nicht.' },
  { file: CALC, fn: /^(partlyActive|heatVerdict)$/, grund: 'Vorschlag nach § 560 nach einem Kesseltausch: calc-vorschlag-heizmass.test.ts rechnet die Lage von Hand. Der Aufruf fehlt im Bestand, weil die Liste gegen 0.29.0 ihn nicht nachrechnen kann.' },
  { file: /^kernel\/strands\.ts$/, fn: /^strandsOf$/, text: /rateOf\(a\) - m\.rate/, grund: 'Zuordnung nach dem ähnlichsten Verbrauch, wenn am Tausch nicht gleich viele Zähler enden und beginnen: calc-vorschlag-heizmass.test.ts prüft sie unmittelbar an strandsOf; kein mitgeschriebener Aufruf einer Abrechnung hat diese Lage.' },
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
  { file: CALC, fn: /^(coveredDaysOf|unitCoveredDays|ownMeter|outsideOfSplit|tariffsMixedInKey|tariffConsumption|consumptionOverview|recipientSpans|meterUnitIds)$/, grund: 'Zähler in Sonderlagen: Ablesesegment ohne gemerkten Tagesanteil, Kette zweier Zähler an einem Platz, zwei Tarife mit Übergang im Zeitraum, Rest des Hauptzählers neben mehreren Abschnitten der Eigennutzung.' },
  { file: CALC, fn: /^(beside|inBasis|outside|outsideRanges|deviceRaws|raws|weight|kindSegs|gewerbeOnly|splitFlat|keyRaws)$/, grund: 'Verteilung in einer Verbindung, die kein Bestand trägt: Geräteschlüssel mit Zimmern oder mit Vorwegabzug für Gewerbe, Wohnung mit Zimmern ohne Personen, „nur Gewerbe laut Vertrag“ mit Teilnehmern, Einheit mit drei Stufen der Art im Zeitraum.' },
  { file: CALC, text: /devicesNone\(\)|overlapExtra\(|noBasis\(r\.noBasis\)|targets\.length = 0|: daysOf\(row\)/, grund: 'Verteilung in einer Verbindung, die kein Bestand trägt: Vorwegabzug für Gewerbe mit überschneidenden Mietverhältnissen, mit Geräteschlüssel ohne Geräte oder mit einer Gruppe ohne Verteilbasis.' },
  { file: CALC, fn: /^(book|vatNotYetOf|components)$/, grund: 'Umsatzsteuer in Sonderlagen: Inklusivmiete und Pauschale mit Option, zwei Mieter mit offener Vorsteuer, Heizvorauszahlung in der getrennten Heizkostenabrechnung. Die Bestände mit Umsatzsteuer rechnen kalt und mit Vorauszahlung ab.' },
  { file: CALC, text: /onInvoiceCharge|vatParts\./, grund: 'Umsatzsteuer mit Rechnung im Archiv (`invoiceReceiptsUntil` mit `onInvoiceCharge`): Den Rückruf setzt nur die Route der Rechnung.' },
  { file: CALC, fn: /^(assumedFromOf|baseRentArrears|rentGapFor|januaryDueInWindow|verdictOf|firstDayIn|yearOf|byArea|operatingPowerBalanceItem|areaOfUnit|usageOfPart|of|nameOf)$/, grund: 'Mietkonto und Steuer in Sonderlagen: Übergang an den Erwerber neben einem anderen Programm, Kaltmiete ohne Staffel bis zum Ende des Zeitraums, Januarmiete eines im Dezember beendeten Mietverhältnisses, Ausgleich des Betriebsstroms mit Eigennutzung, Mietverhältnis ohne Wohnung.' },
  { file: CALC, fn: /^(selfBlocksOf|jointAreaOf|coversWater|waterBaseOf|waterCutsOn|laterSeparate|reliefFactor|heatingOnCombinedLine|steps|cutList)$/, grund: 'Eigene Heizkostenabrechnung in Sonderlagen: gemeinsame Fläche zweier Anlagen, zweite Vorauszahlung deckt Wasser bei einem Kesseltausch, Kürzungsrecht bei Warmwasser ohne Zähler, Abzug in einer später getrennt abgerechneten Heizperiode.' },
  { file: CALC, text: /heating\.target-invalid|cutOf\.rows|laterSeparate\(|heatOnlyItems|remoteUnknown|kind: 'heatingCosts'|pot\.foreign|SERVICE_FUEL_TOLERANCE|CO₂-Ausstoß laut Rechnung|\(a, s\) => a \+ s\.value|\(\) => \(\{ min: 0, max: 100 \}\)|: \{ none: true \}|\? \[excluded\]|selfRaw = 0|sum < 0/, grund: 'Heizung in Sonderlagen: Position der eigenen Heizkostenabrechnung ohne gültiges Ziel, Kürzung nach § 12 HeizkostenV je Nutzer, Messdienst mit fremden Positionen im Topf, Fernablesbarkeit unbekannt, Vorschlag der Vorauszahlung über eine später getrennte Heizperiode.' },
  { file: CALC, text: /o\.key === 'external' && o\.sourceId|computePrepaymentCents\(t, period\)|!c\.heatingPlantId|baseUsage\(u\)|\? y\.(from|to)|n\.subject = |: itemSubject\(item\)|: label|: DELETED_UNIT|VALUE_CHANGE_LABEL|KEY_PHRASES|recipients\.flatMap|candidates\.filter|\(a, x\) => a \+ x\.raw/, grund: 'Beschriftung, Bezug oder Summe für einen Hinweis (Teile einer Hausgeldrechnung, gelöschte Einheit, Rechtswert geändert, Name eines Grundes beim Vermieter) und Rückfall auf die Angabe an der Einheit: kein Betrag der Abrechnung hängt daran.' },

  { file: /^fuel\.ts$/, grund: 'Brennstoff über mehrere Heizperioden (Schätzung, Storno, abgeschlossene Nachbarperiode, Hochtarif): Die Tests dazu rufen fuel.ts unmittelbar und stehen nicht in den mitgeschriebenen Aufrufen; kein Zufallsbestand hat Lieferungen über die Grenze einer abgeschlossenen Heizperiode.' },
  { file: /^dhw\.ts$/, grund: 'Warmwasseranteil in Sonderlagen (Menge statt Kilowattstunden, gemischte Wärmeerzeugung, Vorrat, Contracting): Die Tests dazu rufen dhw.ts unmittelbar; die Bestände tragen Gas in kWh und eine Wärmepumpe ohne Warmwasser.' },
  { file: /^co2Refund\.ts$/, grund: 'CO₂-Erstattung an Mieter, die selbst heizen: Den Vorschlag ruft die Route, nicht die Abrechnung; kein Bestand trägt eine Erstattung.' },
  { file: /^halfSplit\.ts$/, grund: 'Hälftige Teilung in Sonderlagen (Notfalleinbau, Neubau, Zweifamilienhaus, angespannter Markt): Der Bestand kennt nur den Einbau nach § 43 GModG.' },
  { file: /^co2\.ts$/, grund: 'CO₂-Aufteilung mit Beschränkung des Vermieters oder Nichtwohngebäude (§ 8, § 9 CO2KostAufG): Kein Bestand trägt die Merkmale.' },
  { file: /^heating\.ts$/, text: /ownFar\(|without|readElsewhere|useReading|noInterim\(|offFinding/, grund: 'Ferne Ablesung, während am selben Wechsel der Stand des anderen Topfs fehlt (#1479): heizplan-nutzer-kern.test.ts und invariant-ablesungsfrage.test.ts rechnen sie. Die Aufrufe daraus fehlen im Bestand, weil die Liste gegen 0.29.0 sie nicht nachrechnen kann.' },
  { file: /^heating\.ts$/, grund: 'Eigene Heizkostenabrechnung mit fehlenden oder geschätzten Geräten (§ 9a HeizkostenV) und Heizkostenverteilern: Die Bestände haben vollständige Wärmezähler.' },
  // Anlage V (#1418 bis #1529): gemessen an den Tests zu Steuer, Hauptzähler, Geräten, Zimmern und Vorwegabzug, welcher die Stelle ausführt.
  { file: CALC, fn: /^caretakerParts$/, text: /^\? rentedRanges/, grund: 'Vergütung des Hauswarts neben Einzelbeträgen: calc-hauswart.test.ts erreicht die Stelle, die Bestände haben beides nicht zusammen.' },
  { file: CALC, fn: /^idle$/, text: /^\? b$/, grund: 'Verteilter Rest des Hauptzählers, dessen Schlüssel in einem Abschnitt für niemanden etwas misst: invariant-steuer-vergabe.test.ts erreicht die Stelle.' },
  { file: CALC, fn: /^placed$/, text: /^return known$/, grund: 'Merkwert: derselbe Betrag beim zweiten Fragen. Kein Bestand und keiner der gemessenen Tests fragt zweimal; gerechnet wird hier nichts.' },
  { file: CALC, fn: /^meterRestUsage$/, text: /^&& standardByMeters/, grund: 'Rest des Hauptzählers „wie bisher“ in der Besitzzeit, ob er nach den Zählern geht: kostenschluessel-nutzung-kern.test.ts erreicht die Stelle.' },
  { file: CALC, fn: /^settledInputOf$/, text: /x\.plantId === item\.heatingPlantId/, grund: 'Einzelbeträge neben „Messdienstabrechnung liegt bei“ in der Anlage V (#1603): Kein Bestand trägt beides, steuer-heizperiode-gleich.test.ts erreicht die Stelle.' },
  { file: CALC, fn: /^(restIn|sidePools|commercialUsage|outsideShare|total|within|unsplit|idle|part|settledInputOf)$/, grund: 'Verteilung in der Besitzzeit in einer Verbindung, die kein Bestand und keiner der gemessenen Tests trägt: Teilnehmerliste neben Vorwegabzug oder unverteilter Position, ausgebautes Gerät neben Umbau, Rest „wie bisher“ nach den Zählern. Am Quelltext gelesen, nicht nachgestellt.' },
  { file: CALC, fn: /^placed$/, text: /ownPersonsOf/, grund: 'Nach Personen, die Personenzahl der eigenen Wohnung fehlt und alle Mieter haben 0, daneben eine Einheit außerhalb (#1585): steuer-verteilung-kern.test.ts rechnet die Lage von Hand. Die Aufrufe daraus fehlen im Bestand, weil die Liste gegen 0.29.0 sie nicht nachrechnen kann.' },
  { file: /^ownedWindow\.ts$/, fn: /^ownPersonsOf$/, grund: 'Fehlende Personenzahl der eigenen Wohnung (#1585) an einer Position mit Teilnehmerliste: Kein Bestand trägt beides, steuer-verteilung-kern.test.ts rechnet die Lage von Hand.' },
  { file: /^ownedWindow\.ts$/, fn: /^distribute$/, text: /^\? 1 \/ list\.length$/, grund: 'Vorwegabzug von 0 oder 100 %, und in der Besitzzeit gibt es nur die Seite ohne Betrag (#1528): Schutz vor der Teilung durch 0, sie trägt dann die ganze Position. Kein Bestand hat die Lage, steuer-verteilung-kern.test.ts rechnet sie von Hand.' },
  { file: /^ownedWindow\.ts$/, fn: /^settleSide$/, grund: 'Eine Seite des Vorwegabzugs, für die der Schlüssel in ihrer Zeit nichts misst (#1528): invariant-steuer-vergabe.test.ts erreicht die Stelle.' },
  { file: /^ownedWindow\.ts$/, fn: /^settle$/, text: /resting|x\.idle \? \(room|!x\.rest \? x\.owned/, grund: 'Tage, an denen niemand eine Person hat, neben einem gekürzten Mietverhältnis ohne Personenzahl (#1617): Kein Bestand trägt beides, steuer-verteilung-kern.test.ts rechnet die Lage von Hand.' },
  { file: /^cheapRent\.ts$/, fn: /^cutOf$/, grund: 'Ein gekürztes Mietverhältnis ohne Teil an der Position, neben einem ohne Personenzahl (#1617): Kein Bestand trägt beides, die Kürzung ändert es nicht.' },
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
