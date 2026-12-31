// Bestände, an denen der lange Vergleichslauf gegen 0.29.0 (#1339, Startwerte 301 bis 12633) eine unerklärte Abweichung
// zeigte, und was dort gilt. Die CI rechnet die Startwerte 1 bis 300; diese Lagen kommen darin nicht vor und stehen
// deshalb hier: jede als Startwert und, wo eine Bedingung der Liste (server/testing/kernelDifferences.ts) erweitert ist,
// mit einem kleinen Bestand, dessen Beträge von Hand gerechnet sind, und mit falschen Werten, die sie nicht decken darf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareStock, COMPARE_TODAY, currentOutputs, differencesOf, judge, outputsOf, type CompareOptions, type DifferenceContext, type Outputs } from '../testing/kernelCompare.ts'
import { branchCase, compareCases, crookedCase, distributionCase, heatingPeriodStock, looseStock, orderedOf, reliefOfNothingStock, sameDaySwapCase, shortCarryStock, straightOf, swapCarryStock, swapUnmarkedStock, vatCompareStock, type CompareCase, type CompareStock } from '../testing/kernelStocks.ts'
import { statementFaults, statementHoldsAt } from '../testing/kernelDifferences.ts'
import { statementFault } from '../testing/statementHolds.ts'
import { KERNELS } from '../testing/kernelRun.ts'
import { lateHouse, lateRaised, lateRaisedTwo, movedInBeforeSale, ownAfterHeatingPeriod, paidAfterSale } from '../testing/heatingWays.ts'
import { periodKey, periodsBetween } from '../../shared/period.ts'

type Loose = Record<string, unknown>
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const list = (o: unknown, key: string): Loose[] => (isRecord(o) ? records(o[key]) : [])
const numberOf = (o: Loose | undefined, key: string): number => (typeof o?.[key] === 'number' ? o[key] : assert.fail(`${key} ist keine Zahl`))

const straightCase = (seed: number): CompareCase => {
  const { label, stock, options } = crookedCase(seed)
  return { label, stock: straightOf(stock) ?? assert.fail('ohne richtig geschriebenen Bestand'), options: { asOf: options.asOf } }
}
const PURCHASE = 'Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis'
const OWN_HEATING = 'eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung'
const SPREAD_REST = 'Kauf und Verkauf mit verteiltem Rest des Hauptzählers'
const MISSING = 'Fehlende Messwerte hinter dem Hauptzähler'
const NO_PERSONS = 'Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl'
const SHOPS_SOLD = 'Kauf und Verkauf mit Vorwegabzug Gewerbe'
const ROOMS_SOLD = 'Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis'
const HALF_SPLIT = 'hälftige Teilung nach § 5a CO2KostAufG'
const REBUILT = 'Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb'
const RANDOM = 'Zufallsbestand'
const CARETAKER = 'Arbeit selbst erledigt und Wohnung zeitweise außerhalb der Abrechnung'
const namedCase = (label: string, seed: number): CompareCase => compareCases(seed).find((x) => x.label === label) ?? assert.fail(`${label} fehlt`)
const FOUND: { entry: string; why: string; cases: () => CompareCase[] }[] = [
  { entry: 'anlage-v-besitzzeit', why: 'die Quote aus ungerundeten Beträgen liegt knapp unter, die aus den Cent des Blatts knapp über einer zweiten Stelle (#1330)', cases: () => [branchCase(PURCHASE, 7038)] },
  { entry: 'kuerzung-je-abrechnung', why: 'dieselbe Kante der Quote, daneben nach dem Verkauf bezahlte Kosten (#1330, #1604)', cases: () => [branchCase(PURCHASE, 7649)] },
  { entry: 'zimmer-nicht-ausserhalb', why: 'dieselbe Kante der Quote, und ein Zimmer zählt nicht mehr als außerhalb', cases: () => [10202, 11560].map((seed) => branchCase(PURCHASE, seed)) },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'die Quote lag auf der Kante, bis sich die Umlagen der Abrechnung änderten', cases: () => [552, 8446, 12328].map((seed) => branchCase(PURCHASE, seed)) },
  { entry: 'personentage-vor-einzug', why: 'der Hinweis auf die Kürzung nach § 12 HeizkostenV entfällt, weil der einzige Genannte 0 Cent trägt (#1362)', cases: () => [distributionCase(1034)] },
  { entry: 'rest-nach-den-zaehlern', why: 'zwei Mietverhältnisse überschneiden sich, und eine Wohnung liegt zeitweise außerhalb (#1367)', cases: () => [distributionCase(12170)] },
  { entry: 'zaehlerwechsel-selber-tag', why: 'an einem der Zähler steht das Gerät vor dem Tag bei 0, und die gespeicherte Reihenfolge bleibt (#1361)', cases: () => [3825, 6122, 8590, 11413].map(sameDaySwapCase) },
  // Die Ausgangsbestände der krummen Tage, richtig geschrieben: Bis dahin verglich sie nichts mit 0.29.0.
  { entry: 'personentage-vor-einzug', why: 'Anlage V mit Positionen aus einer früheren Abrechnung, aufgehende Heizperiode, Rumpf, Hinweise am Mietverhältnis (#1362)', cases: () => [25, 28, 30, 37, 71, 83, 86, 92].map(straightCase) },
  // Zweigbestände außerhalb der Startwerte der CI
  { entry: 'privater-teil-tage-ausserhalb', why: 'daneben ändert sich die Heizung eines Mietverhältnisses, das in die Eigennutzung läuft (#1467, #1425)', cases: () => [16, 23].map((seed) => branchCase(OWN_HEATING, seed)) },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'der Rest des Hauptzählers geht nach den Zählern, auch an eine Einheit außerhalb (#1367)', cases: () => [branchCase(SPREAD_REST, 21)] },
  { entry: 'eigene-zaehlerluecke-nicht-an-mieter', why: 'der eigenen Wohnung fehlen Messwert und Fläche (#1471)', cases: () => [branchCase(MISSING, 49)] },
  { entry: 'zaehlerluecke-nach-lage', why: '„erfassen wenig vom Hauptzähler“ entfällt neben der genannten Lücke (#1470)', cases: () => [6, 40].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'vorwegabzug-umbau-und-laden', why: 'ein Mieter steht im Jahr auf beiden Seiten des Vorwegabzugs und trägt zwei Rundungen (#1422)', cases: () => [branchCase('Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb', 36)] },
  { entry: 'vorwegabzug-seite-ganz-ausserhalb', why: 'neue Zeilen beim Mieter, auch vor einer unveränderten, die nach hinten rückt (#1591)', cases: () => [30, 40, 156, 215].map((seed) => branchCase('Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb', seed)) },
  { entry: 'personen-tage-ohne-einheit', why: 'daneben teilt die Abrechnung statt der Gebäudefläche, ein Cent Rundung (#1421, #1424)', cases: () => [branchCase(NO_PERSONS, 67)] },
  { entry: 'anlage-v-besitzzeit', why: 'leerer Laden, Vorwegabzug und Leerstand nach Personen in der Besitzzeit (#1418, #1330)', cases: () => [branchCase(SHOPS_SOLD, 71)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'Nutzungswechsel vor dem Kauf stehen nicht mehr in der Liste, ein Zimmer steht mit seiner Wohnung da (#1434)', cases: () => [branchCase(ROOMS_SOLD, 72)] },
  { entry: 'ueberschneidung-einmal-gekuerzt', why: 'zwei Mietverhältnisse das ganze Jahr in einer Wohnung, Grundsteuer nach Fläche (#1514)', cases: () => [branchCase(OWN_HEATING, 90)] },
  { entry: 'heizung-ueberschneidung', why: 'im Export fehlen die CO₂-Zeilen, und daneben ändert sich eine andere Zeile (#1424)', cases: () => [branchCase(OWN_HEATING, 77)] },
  { entry: 'einheit-nimmt-nicht-teil', why: 'neben einer Lücke in den Ablesungen folgt der Teil des Zimmers seiner Nutzung (#1488)', cases: () => [114, 131, 138].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'eigene-zaehlerluecke-hauptzaehler-kurz-oder-teilnehmer', why: 'vermietete Wohnung ohne Messwert hinter einem kurzen Hauptzähler, und der Hinweis „über dem Hauptzähler“ (#1483)', cases: () => [176, 206, 273, 291].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler', why: 'ebenso ohne Teilnehmerliste, wenn dem Hauptzähler wenige Tage fehlen (#1483)', cases: () => [branchCase(MISSING, 178)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'nach dem Verkauf zählt die selbst genutzte Fläche im letzten Jahr des Besitzes (#1434)', cases: () => [113, 213].map((seed) => branchCase(PURCHASE, seed)) },
  { entry: 'restcent-genau-halber-cent', why: 'das Kennzeichen kommt dazu, wo der halbe Cent abgerundet ist (#1432)', cases: () => [branchCase('abgeschlossene Abrechnung mit Brennstoffvorrat', 265)] },
  { entry: 'einheit-nimmt-nicht-teil', why: 'eine Wohnung oder ein Zimmer (#1488)', cases: () => (['Einheit nimmt nicht teil', 'Zimmer nimmt nicht teil'] as const).map((kind) => ({ label: kind, stock: looseStock(kind), options: { asOf: COMPARE_TODAY } })) },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'eine vermietete Wohnung kommt im Jahr außerhalb, und der Rest des Hauptzählers ist verteilt (#1467)', cases: () => [branchCase(SPREAD_REST, 340)] },
  { entry: 'eigene-zaehlerluecke-hauptzaehler-kurz-oder-teilnehmer', why: 'Teilnehmerliste mit einer vermieteten Wohnung ohne Zähler: Der Rest bleibt beim Vermieter (#1483)', cases: () => [branchCase(MISSING, 306)] },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'eine Einheit außerhalb neben dem Ausgleich für den Betriebsstrom, dessen Abzüge zum Teil keinen Allgemeinstrom nennen', cases: () => [branchCase('Kauf und Verkauf', 350)] },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'dazu eine leere Wohnung, ein Zwischenzähler nach Personen und ein Rest für ausgewählte Wohnungen (#1467)', cases: () => [branchCase(SPREAD_REST, 456)] },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'vier Tage im Besitz, die Umlagen zählen dort nach Monaten statt nach Tagen', cases: () => [branchCase(SPREAD_REST, 183)] },
  { entry: 'eigennutzung-neben-einheit-ausserhalb', why: 'Rumpfzeitraum: Das Blatt nennt die Summe der Positionen, nicht den Eigenanteil der Abrechnung (#1529)', cases: () => [namedCase(RANDOM, 1034)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'Verkauf in einem Rumpfzeitraum, und ein Nutzungswechsel in der Heizperiode vor dem Kauf (#1434)', cases: () => [namedCase(RANDOM, 578), branchCase(PURCHASE, 1242)] },
  { entry: 'rest-nach-flaeche-an-alle', why: 'nur der Hauptzähler misst, und leere Wohnungen zählen nicht (#1509)', cases: () => [branchCase(MISSING, 1469)] },
  { entry: 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler', why: 'ebenso, die Wohnung zog erst im Lauf des Jahres um (#1509)', cases: () => [branchCase(MISSING, 1668)] },
  { entry: 'einheit-nimmt-nicht-teil', why: 'das eigene Zimmer hängt am Zähler der Wohnung, nur das Zimmer daneben nimmt teil (#1488)', cases: () => [branchCase(MISSING, 978)] },
  { entry: 'zaehlertausch-in-der-uebersicht', why: 'der neue Zähler beginnt 30 Tage nach dem letzten Stand des alten, und so lange steht die Wohnung leer (#1496)', cases: () => [branchCase(MISSING, 1334)] },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'Zwischenzähler nach Personen, während eine andere seiner Wohnungen außerhalb liegt (#1367, #1467)', cases: () => [branchCase(SPREAD_REST, 1368)] },
  { entry: 'co2-abzug-halber-cent', why: 'hälftige Teilung der Netzentgelte und des Biobrennstoffs (#1432)', cases: () => [branchCase(HALF_SPLIT, 1519)] },
  { entry: 'nicht-vereinbart-ohne-restcent', why: 'die ganze Position ist Lohn, und der Vermieter sammelt den Rest-Cent (#1547, #1367)', cases: () => [distributionCase(1127)] },
  { entry: 'rest-nach-flaeche-und-tagen', why: 'einer Wohnung fehlt ein Messwert, eine andere nimmt nicht teil oder ist zeitweise außerhalb (#1469, #1509)', cases: () => [2102, 2287].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'einheit-nimmt-nicht-teil', why: 'das eigene Zimmer hinter dem Zähler der Wohnung, dazu überschneidende Mietverhältnisse (#1488)', cases: () => [branchCase(MISSING, 1931)] },
  { entry: 'hinweise-zu-zaehlerstaenden', why: 'der Mieter wohnt in einer Wohnung außerhalb der Abrechnung (#1510)', cases: () => [branchCase(MISSING, 2649)] },
  { entry: 'rest-nach-flaeche-und-tagen', why: 'einer eigenen Wohnung fehlen Messwert und Fläche (#1613)', cases: () => [branchCase(MISSING, 1867)] },
  { entry: 'eigene-zaehlerluecke-hauptzaehler-kurz-oder-teilnehmer', why: 'einer eigenen Wohnung fehlen Messwert und Fläche, an einer Position mit ausgewählten Teilnehmern (#1613)', cases: () => [branchCase(MISSING, 3581)] },
  { entry: 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler', why: 'der Vermieter verbraucht alles, 0.29.0 nannte die Position „nicht aufteilbar“ (#1483)', cases: () => [branchCase(MISSING, 4000)] },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'Zwischenzähler nach Personen, die Nutzung wechselt neben einer Einheit außerhalb (#1442)', cases: () => [branchCase(SPREAD_REST, 2506)] },
  { entry: 'boiler-nicht-doppelt', why: 'der Vermieter bewohnt jede Wohnung, nur der Hinweis wechselt (#1473)', cases: () => [branchCase(MISSING, 3268)] },
  { entry: 'einheit-nimmt-nicht-teil', why: 'neben dem eigenen Zimmer misst nur der Zähler der Wohnung, das andere Zimmer steht leer (#1488)', cases: () => [branchCase(MISSING, 3183)] },
  { entry: 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler', why: 'ohne Teilnehmerliste ändert sich im Blatt nur die Zuordnung (#1483)', cases: () => [branchCase(MISSING, 2486)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'Ausgleich für den Betriebsstrom mit Verweis auf ein anderes Jahr (#1434)', cases: () => [branchCase(PURCHASE, 2024)] },
  { entry: 'quote-ohne-umlagen-ausserhalb', why: 'die Umlagen der Zeit außerhalb können die Grenze erreichen, und eine Position ist nicht verteilt (#1423)', cases: () => [branchCase(CARETAKER, 2526)] },
  { entry: 'ablesungsfrage-nur-flaeche', why: 'dazu liegt der Anteil des Vermieters am CO₂ genau auf einem halben Cent (#1484, #1432)', cases: () => [namedCase('nur nach Fläche verteilt, ferne Ablesung', 2417)] },
  { entry: 'vorschlag-eigene-heizperiode', why: 'der Vorschlag liegt genau auf einem halben Euro (#1456)', cases: () => [namedCase('Vorschlag im Rumpf mit einer Rechnung über die Heizperiode hinaus', 2415)] },
  { entry: 'anlage-v-besitzzeit', why: 'eine Wohnung hat keine Kürzung mehr, ihre Zeile im Rechenweg entfällt (#1330)', cases: () => [straightCase(105)] },
  { entry: 'eigene-einheit-ohne-flaeche', why: 'keine Verteilung in der Abrechnung, und einer eigenen Einheit fehlt die Fläche (#1556)', cases: () => [branchCase(MISSING, 2471)] },
  { entry: 'wohnung-ohne-flaeche-am-zaehler', why: 'keine Verteilung in der Abrechnung, eine eigene Wohnung ohne Fläche (#1609)', cases: () => [2688, 3455].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'privater-teil-der-besitzzeit', why: 'Vorwegabzug, Umbau und Kauf, niemand hat Personen, und der eigenen Wohnung fehlt die Zahl (#1590)', cases: () => [45, 69].map((seed) => branchCase(REBUILT, seed)) },
  { entry: 'zimmer-ohne-flaeche-am-zaehler-der-wohnung', why: 'das eigene Zimmer ohne Fläche, neben Lücken am Zähler (#1615)', cases: () => [branchCase(MISSING, 3258)] },
  { entry: 'eigene-einheit-ohne-flaeche', why: 'nur der Rechenweg nennt die fehlende Fläche (#1605)', cases: () => [1264, 2547, 4522].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'einheit-nimmt-nicht-teil', why: 'das eigene Zimmer neben Warmwasserzählern, neben einer Einheit außerhalb, neben einem Rest des Hauptzählers und neben zwei Mietverhältnissen zugleich (#1488)', cases: () => [1979, 2051, 2919, 5679, 10130, 10336].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'boiler-nicht-doppelt', why: 'der Kaltwasserzähler vor dem Boiler ist nicht abgelesen, dem Mieter fehlen Tage (#1473, #1539)', cases: () => [1586, 4175].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'eigene-zaehlerluecke-hauptzaehler-kurz-oder-teilnehmer', why: 'der Zähler der Wohnung ist nicht abgelesen, und nur ein Teil ihrer Zimmer nimmt teil (#1483)', cases: () => [930, 2840].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'zaehlerluecke-nach-lage', why: '„Differenz auf die Wohnungen verteilt“ entfällt neben der genannten Lücke (#1470)', cases: () => [2288, 3150].map((seed) => branchCase(MISSING, seed)) },
  { entry: 'nicht-vereinbart-ohne-restcent', why: 'zwei Mietverhältnisse überschneiden sich, der Leerstand ist negativ (#1547)', cases: () => [distributionCase(5415)] },
  { entry: 'eigennutzung-neben-einheit-ausserhalb', why: 'der Betriebsstrom folgt den Heizkosten seines Zeitraums, nicht denen des Vorjahrs, die erst jetzt bezahlt sind (#1529)', cases: () => [namedCase('Zählerwechsel am selben Tag, richtig eingetragen', 5093)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'eigene Heizkostenabrechnung, und die Kürzung reicht nur bis zum abziehbaren Teil (#1434, #1604)', cases: () => [4995, 9811].map((seed) => namedCase(RANDOM, seed)) },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'niemand hat Personen, die Abrechnung verteilt nichts (#1441)', cases: () => [namedCase(RANDOM, 6320)] },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'der Betriebsstrom folgt den Heizkosten eines früheren Jahres nach Einheiten (#1441)', cases: () => [namedCase(RANDOM, 7078)] },
  { entry: 'privater-teil-der-besitzzeit', why: 'derselbe Ausgleich nach dem Verkauf (#1434)', cases: () => [namedCase('Kauf und Verkauf', 7078)] },
  { entry: 'vermieterzeile-ueber-null', why: 'daneben steht eine Position, die bei einem Mieter nicht vereinbart ist (#1436, #1547)', cases: () => [namedCase('Verteilung', 7749)] },
  { entry: 'nicht-vereinbart-ohne-restcent', why: 'der Hinweis nannte einem Mieter nur den verschobenen Cent (#1547)', cases: () => [namedCase('Verteilung', 6728)] },
  { entry: 'nicht-vereinbart-trotzdem-gekuerzt', why: 'dem gekürzten Mietverhältnis fehlt die Personenzahl, sein Teil geht nach Fläche und Tagen (#1458, #1617)', cases: () => [5216, 6133, 6721, 6978, 10665].map((seed) => namedCase(RANDOM, seed)) },
  { entry: 'kuerzung-nach-flaeche-und-tagen', why: 'dem gekürzten Mietverhältnis fehlt die Personenzahl, für den Nachbarn bleibt nichts (#1617)', cases: () => [namedCase(RANDOM, 2120)] },
  { entry: 'anlage-v-besitzzeit', why: 'neben Gewerbe, mit Vorwegabzug oder Umbau fehlt dem gekürzten Mietverhältnis die Personenzahl (#1617)', cases: () => [422, 1318, 5563].map((seed) => namedCase(SHOPS_SOLD, seed)) },
  { entry: 'anlage-v-besitzzeit', why: 'der nicht umgelegte Rest des Hauptzählers steht neben dem Anteil laut Abrechnung, einen Cent anders gerundet (#1509)', cases: () => [branchCase(SPREAD_REST, 11715)] },
  { entry: 'ablesungsfrage-nur-flaeche', why: 'ein Anteil liegt genau auf einem halben Cent, der Rechenweg nennt den Rest-Cent (#1484)', cases: () => [4337, 4501].map((seed) => namedCase('nur nach Fläche verteilt, ferne Ablesung', seed)) },
]
for (const { entry, why, cases } of FOUND) {
  test(`Langer Lauf gegen 0.29.0: erklärt durch „${entry}“, ${why}`, () => {
    for (const [i, { stock, options }] of cases().entries()) {
      const nowOutputs = currentOutputs(stock, options)
      const c = compareStock(KERNELS.kern029, 'kern029', stock, { ...options, nowOutputs })
      assert.deepEqual(c.unexplained.slice(0, 3), [], `Bestand ${i + 1}`)
      assert.ok((c.used.get(entry) ?? 0) > 0, `Bestand ${i + 1}: der Eintrag deckt nichts mehr`)
    }
  })
}

// Ein falscher Wert in den Ausgaben von heute darf nicht gedeckt sein; ohne ihn ist alles erklärt.
function mustNotCover(stock: CompareStock, options: CompareOptions, what: string, change: (now: Outputs) => void): void {
  const asOf = options.asOf ?? COMPARE_TODAY
  const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
  const ordered = orderedOf(stock)
  const reference = ordered === undefined ? undefined : currentOutputs(ordered, options)
  assert.deepEqual(judge('kern029', stock, old, now, asOf, null, reference).unexplained.slice(0, 3), [], `${what}: ohne den Fehler erklärt`)
  const broken = structuredClone(now)
  change(broken)
  assert.notDeepEqual(broken, now, `${what}: nichts geändert`)
  assert.ok(judge('kern029', stock, old, broken, asOf, null, reference).unexplained.length > 0, `gedeckt, obwohl falsch: ${what}`)
}

// ---------- Quote aus ungerundeten Beträgen ----------

test('Quote im Jahr des Kaufs oder Verkaufs: sieben Bestände von Hand, die zweite Stelle folgt den ungerundeten Beträgen', () => {
  // Kaltmiete und ortsübliche Miete je Monat, Umlagen des Mieters im Jahr laut Abrechnung (bei 11560 die Vorauszahlung,
  // 291,21 € × 12), Monate im Besitz und Monate des Mietverhältnisses im Jahr. Quote = (Miete × Monate + Umlagen ×
  // Monate / Monate im Jahr) / (ortsüblich × Monate).
  const byHand: [seed: number, year: number, unit: number, rent: number, local: number, charges: number, owned: number, all: number, quote: number, edge?: false][] = [
    [552, 2025, 0, 43905, 189499, 199019, 1 + 22 / 30, 12, 31.92, false], // Kauf 09.11.
    [7038, 2024, 1, 52753, 130961, 95369, 6, 12, 46.34], // Kauf 01.07.: kein angebrochener Monat, nur die Umlagen gerundet
    [7649, 2027, 1, 85662, 177339, 168450, 1, 12, 56.21], // Verkauf 01.02.
    [8446, 2026, 2, 58840, 172048, 516006, 5 + 8 / 31, 10, 64.19, false], // Kauf 24.07., Einzug 01.03.
    [10202, 2026, 2, 71091, 238046, 266387, 19 / 31, 12, 39.18], // Kauf 13.12.
    [11560, 2026, 2, 63873, 234419, 29121 * 12, 6 + 26 / 30, 12, 39.66], // Kauf 05.06.
    [12328, 2026, 2, 47143, 151475, 342608, 1 + 6 / 30, 11, 51.68, false], // Kauf 25.11., Einzug 01.02.
  ]
  for (const [seed, year, unit, rent, local, charges, owned, all, quote, edge] of byHand) {
    const percent = ((rent * owned + charges * (owned / all)) / (local * owned)) * 100
    assert.equal(Math.floor(percent * 100) / 100, quote, `${seed}: Handrechnung ${percent}`)
    const { stock } = branchCase(PURCHASE, seed)
    const report = KERNELS.kernBasis.calc.taxReportFor(structuredClone(stock), 'objekt-1', year)
    const now = currentOutputs(stock, { asOf: COMPARE_TODAY, year })[`steuer/objekt-1/${year}`]
    const row = list(list(isRecord(now) ? now.cheapRent : undefined, 'units')[unit], 'tenancies')[0]
    assert.equal(row?.quotePercent, quote, `${seed}`)
    assert.equal(report.cheapRent?.units[unit]?.tenancies[0]?.quotePercent, quote, `${seed}, kernBasis`)
    // Aus den Cent des Blatts gerechnet stünde die nächste Stelle da: Genau diese Lage deckte die Liste nicht. Bei drei Beständen liegt die
    // Quote seit der geänderten Kürzung nach Fläche und Tagen neben der Kante.
    if (edge !== false) assert.ok((numberOf(row, 'entgeltCents') / numberOf(row, 'comparisonCents')) * 100 >= quote + 0.01, `${seed}: liegt nicht mehr auf der Kante`)
  }
})

test('Quote im Jahr des Kaufs: ein Hundertstel daneben, eine falsche Einordnung und ein Cent an der ortsüblichen Miete sind nicht gedeckt', () => {
  const { stock, options } = branchCase(PURCHASE, 11560)
  const year = 'steuer/objekt-1/2026'
  const row = (now: Outputs): Loose => list(list((now[year] as Loose).cheapRent, 'units')[2], 'tenancies')[0] ?? assert.fail('keine Quote')
  // Die Cent des Blatts lassen 39,66 % und 39,67 % zu, je nach dem, was die Rundung verdeckt; jede andere Stelle nicht.
  for (const wrong of [39.65, 39.68]) mustNotCover(stock, options, `Quote ${wrong} % statt 39,66 %`, (now) => { row(now).quotePercent = wrong })
  mustNotCover(stock, options, 'unter der Grenze als voll entgeltlich eingeordnet', (now) => { row(now).verdict = 'paid' })
  mustNotCover(stock, options, 'ortsübliche Miete um einen Cent anders', (now) => { row(now).comparisonCents = numberOf(row(now), 'comparisonCents') + 1 })
})

// ---------- Hinweis auf die Kürzung nach § 12 HeizkostenV ----------

const unit = (id: string, more: Loose = {}): Loose => ({ id, propertyId: 'h', name: `Wohnung ${id}`, areaM2: 50, participates: true, localRents: [], ...more })
const tenancy = (id: string, unitId: string, start: string, end: string | null, more: Loose = {}): Loose =>
  ({ id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], ...more })
const house = (o: { units: Loose[]; tenancies: Loose[]; costItems: Loose[]; meters?: Loose[]; readings?: Loose[] }): CompareStock => ({
  properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null }], meters: [], readings: [], payments: [], closedSettlements: [], ...o,
  costItems: o.costItems.map((c) => ({ propertyId: 'h', period: '2026-01', description: c.id, ...c })),
}) as unknown as CompareStock
const IN_2026: CompareOptions = { asOf: '2028-06-30', year: 2026 }
// Nur die Verteilung, wie an den Beständen der Gegenprobe (`distributionCase`): Den Probelauf vergleicht dieser Ausschnitt nicht.
const DISTRIBUTION_2026: CompareOptions = { asOf: '2028-06-30', period: periodsBetween({ startMonth: 1, changes: [] }, '2026-01-01', '2026-12-31')[0], distributionOnly: true }
const SETTLEMENT = 'abrechnung/h/2026-01'
const RAW = 'rohwerte/h/2026-01'
const sharesOf = (outputs: Outputs, costItemId: string): Record<string, number> =>
  Object.fromEntries(list(outputs[SETTLEMENT], 'statements').map((st) => [String(st.tenancyId), numberOf(list(st, 'rows').find((r) => r.costItemId === costItemId), 'shareCents')]))
const cutNotices = (outputs: Outputs): string[] => list(outputs[SETTLEMENT], 'notices').filter((n) => n.code === 'heating.not-by-consumption').map((n) => String((n.subject as Loose).id))

test('Hinweis auf die Kürzung (#1362): Er entfällt, wenn der einzige Genannte 0 Cent trägt; trägt er noch etwas, ist sein Fehlen nicht gedeckt', () => {
  // Heizung 1,50 € nach Personen. a: eine Person, 365 Tage. b zieht am 30.12. ein, eine Person, 2 Tage; davor steht b 363 Tage
  // leer und zählt mit einer Person. 1,50 € × 2 / 730 = 0,41 Cent, also 0 Cent. Vor dem Einzug stehen zwei Stufen (3 Personen
  // ab 01.06., eine ab 01.10.): 0.29.0 zählte b schon ab der zweiten, 92 Tage statt 2, also 1,50 € × 92 / 820 = 17 Cent, und
  // nannte dafür eine Kürzung von 0,03 €. a kürzt nicht, seine Heizung steht als Einzelbetrag daneben. Der Hinweis an der
  // Heizung nach Fläche bleibt: 500 € × 50 / 100 × 2 / 365 = 1,37 € für b.
  const make = (cents: number): CompareStock => house({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('a', 'a', '2024-01-01', null), tenancy('b', 'b', '2026-12-30', null, { personHistory: [{ from: '2026-06-01', persons: 3 }, { from: '2026-10-01', persons: 1 }] })],
    costItems: [{ id: 'heizung', category: 'Heizung und Warmwasser', amountCents: cents, key: 'persons', heatingTarget: 'heating' }, { id: 'messdienst', category: 'Heizung und Warmwasser', amountCents: 40000, key: 'amounts', tenancyAmounts: { a: 40000 }, selfAmounts: {} },
      { id: 'flaeche', category: 'Heizung und Warmwasser', amountCents: 50000, key: 'area', heatingTarget: 'heating' }],
  })
  const stock = make(150)
  const [old, now] = [outputsOf(KERNELS.kern029, stock, '2028-06-30', DISTRIBUTION_2026), currentOutputs(stock, DISTRIBUTION_2026)]
  assert.deepEqual([sharesOf(old, 'heizung').b, sharesOf(now, 'heizung').b], [17, 0])
  assert.deepEqual([cutNotices(old), cutNotices(now)], [['heizung', 'flaeche'], ['flaeche']])
  assert.equal(sharesOf(now, 'flaeche').b, 137)
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock, DISTRIBUTION_2026).unexplained, [])
  // Mit 15 € trägt b 4 Cent, der Hinweis bleibt. Fiele er dort weg, wäre es ein Fehler.
  const more = make(1500)
  assert.equal(sharesOf(currentOutputs(more, DISTRIBUTION_2026), 'heizung').b, 4)
  const drop = (id: string) => (outputs: Outputs): void => {
    const settlement = outputs[SETTLEMENT] as Loose
    settlement.notices = list(settlement, 'notices').filter((n) => !(n.code === 'heating.not-by-consumption' && (n.subject as Loose).id === id))
  }
  mustNotCover(more, DISTRIBUTION_2026, 'der Hinweis fehlt, obwohl b 4 Cent trägt', drop('heizung'))
  mustNotCover(stock, DISTRIBUTION_2026, 'der Hinweis fehlt an der Position nach Fläche, deren Verteilung sich nicht geändert hat', drop('flaeche'))
  // Dasselbe am Bestand des langen Laufs.
  const long = distributionCase(1034)
  mustNotCover(long.stock, long.options, 'der Hinweis fehlt an der Position nach Einheiten', (outputs) => {
    const key = Object.keys(outputs).find((k) => /^abrechnung\/[^/]+\/2017-04$/.test(k)) ?? assert.fail('keine Abrechnung')
    const settlement = outputs[key] as Loose
    settlement.notices = list(settlement, 'notices').filter((n) => !(n.code === 'heating.not-by-consumption' && (n.subject as Loose).id === 'grad-einheiten'))
  })
})

// ---------- Rest des Hauptzählers bei Überschneidung ----------

// Der Bestand der Handrechnung im nächsten Test.
const waterStock = (): CompareStock => house({
  units: [unit('a'), unit('b'), unit('c', { participates: false, usageChanges: [{ from: '2026-07-01', usage: 'vermietet' }] })],
  tenancies: [tenancy('ta', 'a', '2024-01-01', null), tenancy('t1', 'b', '2024-01-01', '2026-01-01'), tenancy('t2', 'b', '2025-12-25', null), tenancy('tc', 'c', '2026-07-01', null)],
  costItems: [{ id: 'wasser', category: 'Wasser/Abwasser', amountCents: 200000, key: 'meter', meterType: 'kaltwasser', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } }],
  meters: [['haupt', null], ['za', 'a'], ['zb', 'b'], ['zc', 'c']].map(([id, unitId]) => ({ id, propertyId: 'h', unitId, type: 'kaltwasser', name: id, unit: 'm³' })),
  readings: ([['haupt', '2025-12-31', 0], ['haupt', '2026-12-31', 200], ['za', '2025-12-31', 0], ['za', '2026-12-31', 60], ['zb', '2025-12-31', 0], ['zb', '2026-01-01', 16], ['zb', '2026-12-31', 40],
    ['zc', '2025-12-31', 0], ['zc', '2026-06-30', 20], ['zc', '2026-12-31', 40]] as const).map(([meterId, date, value]) => ({ id: `${meterId}@${date}`, meterId, date, value })),
})

test('Rest nach den Zählern (#1367) mit Überschneidung: von Hand gerechnet, und 1 € beim Mieter oder beim Vermieter daneben ist nicht gedeckt', () => {
  // Wasser 2.000 €, Hauptzähler 200 m³, also 10 € je m³. a 60 m³; b 16 m³ am 01.01. und 24 m³ danach; c 20 m³ bis 30.06.
  // außerhalb der Abrechnung und 20 m³ danach vermietet. Gemessen 140 m³, Rest 60 m³. In der Abrechnung liegen 120 m³, je m³
  // kommt also ein halber dazu: a 60 × 15 € = 900 €, c 20 × 15 € = 300 €. In b überschneiden sich t1 (bis 01.01.) und t2 (ab
  // 25.12.) am 01.01., beide zahlen diesen Tag: t1 16 × 15 € = 240 €, t2 40 × 15 € = 600 €. Außerhalb: 20 × 10 € = 200 €.
  // Beim Vermieter bleiben 2.000 € - 2.040 € = -40 €: Der doppelt gezahlte Tag (240 €) ist größer als „außerhalb“, und die
  // Abrechnung nennt nur noch diese eine Zeile. 0.29.0 verteilte den Rest auf alle 140 m³, 14,2857 € je m³ (a 857,14 €), und
  // dem Vermieter blieben 57,14 € „außerhalb“. An dem Wort hing die Bedingung der Liste.
  const stock = waterStock()
  const [old, now] = [outputsOf(KERNELS.kern029, stock, '2028-06-30', DISTRIBUTION_2026), currentOutputs(stock, DISTRIBUTION_2026)]
  assert.deepEqual(sharesOf(now, 'wasser'), { ta: 90000, t1: 24000, t2: 60000, tc: 30000 })
  assert.deepEqual(sharesOf(old, 'wasser'), { ta: 85714, t1: 22857, t2: 57143, tc: 28572 })
  const landlord = (outputs: Outputs): Loose => list((outputs[SETTLEMENT] as Loose).landlord, 'rows').find((r) => r.costItemId === 'wasser') ?? assert.fail('keine Zeile des Vermieters')
  const partsOf = (outputs: Outputs): unknown[] => list(landlord(outputs), 'landlordParts').map((part) => [part.reason, part.cents])
  assert.deepEqual([partsOf(old), partsOf(now)], [[['outsideUnit', 5714]], [['vacancy', -4000]]])
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock, DISTRIBUTION_2026).unexplained, [])
  const line = (outputs: Outputs, recipient: string): Loose => list(records(outputs[RAW]).find((t) => t.costItemId === 'wasser'), 'lines').find((l) => l.recipient === recipient) ?? assert.fail(`keine Zeile ${recipient}`)
  const shift = (outputs: Outputs, id: string, cents: number): void => {
    const statement = list(outputs[SETTLEMENT], 'statements').find((st) => st.tenancyId === id) ?? assert.fail(id)
    const row = list(statement, 'rows').find((r) => r.costItemId === 'wasser') ?? assert.fail(id)
    for (const [o, key] of [[line(outputs, id), 'cents'], [line(outputs, id), 'exact'], [row, 'shareCents'], [statement, 'totalShareCents']] as const) o[key] = numberOf(o, key) + cents
    statement.balanceCents = numberOf(statement, 'balanceCents') - cents
  }
  // Überall gleich und in der Summe aufgehend, aber nicht, was der unabhängige Rechner ergibt.
  mustNotCover(stock, DISTRIBUTION_2026, '1 € von a zu t2, der sich mit t1 überschneidet', (outputs) => { shift(outputs, 'ta', -100); shift(outputs, 't2', 100) })
  mustNotCover(stock, DISTRIBUTION_2026, 'der Anteil des Vermieters 1 € höher', (outputs) => { const r = landlord(outputs); r.shareCents = numberOf(r, 'shareCents') + 100; const p = list(r, 'landlordParts')[0]; if (p) p.cents = numberOf(p, 'cents') + 100 })
})

// ---------- Die Abrechnung geht in sich auf ----------

const contextOf = (now: Outputs, old: Outputs, at = SETTLEMENT, inner = ''): DifferenceContext => ({ at, inner, old: old[at], now: now[at], all: { old, now }, asOf: '2028-06-30' })
const statementIn = (outputs: Outputs, id: string): Loose => list(outputs[SETTLEMENT], 'statements').find((st) => st.tenancyId === id) ?? assert.fail(id)

test('Vorschlag, Saldo und Summen nach einer anderen Verteilung: 1.000 € daneben ist nicht gedeckt, obwohl die Verteilung stimmt', () => {
  // Die Beträge der Handrechnung oben. Vorschlag nach § 560 BGB, ein Zwölftel aufs Jahr, auf volle Euro: ta 900 € / 12 = 75 €. t2
  // 600 € / 12 = 50 €. tc 300 € in 184 Tagen, 300 € × 365 / 184 / 12 = 49,59 €, also 50 €. t1 ist am 01.01. ausgezogen: 0 €.
  const stock = waterStock()
  const now = currentOutputs(stock, IN_2026)
  assert.deepEqual(['ta', 't1', 't2', 'tc'].map((id) => statementIn(now, id).suggestedMonthlyCents), [7500, 0, 5000, 5000])
  const add = (o: Loose, key: string): void => { o[key] = numberOf(o, key) + 100000 }
  // Genau auf der Hälfte: 21,60 € aus 18 Tagen sind 21,60 € × 365 / 18 / 12 = 36,50 €, kaufmännisch 37 €, auch über vier Zeilen
  // (Startwert 263: Je Zeile geteilt kam 36,4999… heraus, und die Prüfung hielt den richtigen Vorschlag für falsch).
  const half = { days: 18, periodStart: '2021-09-13', periodEnd: '2021-09-30', totalShareCents: 2160, balanceCents: -2160, rows: [1649, 739, 132, -360].map((shareCents) => ({ shareCents })) }
  const place = { period: { from: '2020-10-01', to: '2021-09-30', short: false }, tenancy: { start: '2021-09-13', end: null }, unit: undefined, noSuggestion: false, keyOf: () => 'area' }
  assert.equal(statementFault({ ...half, suggestedMonthlyCents: 3700 }, place), null)
  assert.match(String(statementFault({ ...half, suggestedMonthlyCents: 3600 }, place)), /Vorschlag/)
  for (const key of ['balanceCents', 'suggestedMonthlyCents', 'total35aCents', 'totalShareCents']) {
    mustNotCover(stock, IN_2026, `${key} in der Abrechnung`, (outputs) => add(statementIn(outputs, 'ta'), key))
    mustNotCover(stock, IN_2026, `${key} im Export`, (outputs) => add(list((outputs['export/h/2026-01'] as Loose).json, 'statements')[0] ?? assert.fail('kein Export'), key))
  }
  mustNotCover(stock, IN_2026, 'Summe des Vermieters', (outputs) => add(settlementOf(outputs).landlord as Loose, 'totalCents'))
  mustNotCover(stock, IN_2026, 'Eigenanteil', (outputs) => add(settlementOf(outputs), 'selfUsedShareCents'))
})

test('Eine Abrechnung, die es in 0.29.0 nicht gab: Sie steht als eigene Abweichung da, und nur eine, die in sich aufgeht, kann gedeckt sein', () => {
  const stock = waterStock()
  const now = currentOutputs(stock, IN_2026)
  // In 0.29.0 fehlt die Abrechnung von tc.
  const old = structuredClone(now)
  settlementOf(old).statements = list(settlementOf(old), 'statements').filter((st) => st.tenancyId !== 'tc')
  const place = differencesOf(old[SETTLEMENT], now[SETTLEMENT], { numbersOnly: true }).map((d) => d.path)
  assert.deepEqual(place, ['.statements.length', '.statements[3]'])
  const inner = '.statements[3]'
  assert.equal(statementHoldsAt(stock, contextOf(now, old, SETTLEMENT, inner)), true)
  const broken: [what: string, change: (st: Loose) => void, fault: RegExp][] = [
    ['Saldo', (st) => { st.balanceCents = numberOf(st, 'balanceCents') + 100000 }, /Saldo/],
    ['Vorschlag', (st) => { st.suggestedMonthlyCents = numberOf(st, 'suggestedMonthlyCents') + 100 }, /Vorschlag/],
    ['Anteil und Saldo passend zueinander, aber nicht zu den Zeilen', (st) => { st.totalShareCents = numberOf(st, 'totalShareCents') + 1; st.balanceCents = numberOf(st, 'balanceCents') - 1 }, /Summe der Zeilen/],
    ['Lohnanteil', (st) => { st.total35aCents = 1 }, /Lohnanteil/],
    ['Tage', (st) => { st.days = numberOf(st, 'days') - 1 }, /Tage/],
  ]
  for (const [what, change, fault] of broken) {
    const wrong = structuredClone(now)
    change(statementIn(wrong, 'tc'))
    const c = contextOf(wrong, old, SETTLEMENT, inner)
    assert.equal(statementHoldsAt(stock, c), false, what)
    assert.match(String(statementFaults(stock, c).get('tc')), fault, what)
  }
})

// ---------- Was daraus folgt: Probelauf, Rechtswerte, Rechnung, Anlage V, wie im Vergleich am Bestand eines Vermieters ----------

const DRY = 'probelauf/h/2026-01'
const settlementOf = (outputs: Outputs): Loose => (isRecord(outputs[SETTLEMENT]) ? outputs[SETTLEMENT] : assert.fail('keine Abrechnung'))
const dryOf = (outputs: Outputs): [Loose, Record<string, number>] => {
  const dry = isRecord(outputs[DRY]) ? outputs[DRY] : assert.fail('kein Probelauf')
  return [dry, Object.fromEntries(list(dry, 'tenants').map((t) => [String(t.tenancyId), numberOf(t, 'balanceCents')]))]
}

test('Rest nach den Zählern (#1367): Der Probelauf nennt die Salden der Abrechnung, ein Cent daneben ist nicht gedeckt', () => {
  // Ohne Vorauszahlungen ist der Saldo der Anteil am Wasser (Handrechnung oben), und die Forderungen sind die Summe: heute 2.040 €,
  // in 0.29.0 1.942,86 €.
  const stock = waterStock()
  const [old, now] = [outputsOf(KERNELS.kern029, stock, '2028-06-30', IN_2026), currentOutputs(stock, IN_2026)]
  assert.deepEqual(dryOf(now)[1], { ta: -90000, t1: -24000, t2: -60000, tc: -30000 })
  assert.deepEqual([dryOf(old)[0].claimsCents, dryOf(now)[0].claimsCents], [194286, 204000])
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock, IN_2026).unexplained, [])
  const tenant = (outputs: Outputs, i: number): Loose => list(dryOf(outputs)[0], 'tenants')[i] ?? assert.fail('kein Mieter')
  mustNotCover(stock, IN_2026, 'ein Saldo im Probelauf einen Cent höher', (outputs) => { tenant(outputs, 0).balanceCents = numberOf(tenant(outputs, 0), 'balanceCents') + 1 })
  mustNotCover(stock, IN_2026, 'ein Cent im Probelauf von einem Mieter zum anderen', (outputs) => { for (const [i, cents] of [[0, 1], [1, -1]] as const) tenant(outputs, i).balanceCents = numberOf(tenant(outputs, i), 'balanceCents') + cents })
  mustNotCover(stock, IN_2026, 'die Forderungen im Probelauf einen Cent höher', (outputs) => { const dry = dryOf(outputs)[0]; dry.claimsCents = numberOf(dry, 'claimsCents') + 1 })
})

test('Personentage (#1362): Mit dem letzten Hinweis auf die Kürzung gehen seine Rechtswerte, und ein Mieter ohne Kosten hat nichts hochzurechnen', () => {
  // Wie oben, aber ohne die Heizung nach Fläche: b trug in 0.29.0 17 Cent aus 2 Tagen („auf ein Jahr hochgerechnet“), heute nichts.
  const make = (cents: number, more: Loose[] = []): CompareStock => house({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('a', 'a', '2024-01-01', null), tenancy('b', 'b', '2026-12-30', null, { personHistory: [{ from: '2026-06-01', persons: 3 }, { from: '2026-10-01', persons: 1 }] })],
    costItems: [{ id: 'heizung', category: 'Heizung und Warmwasser', amountCents: cents, key: 'persons', heatingTarget: 'heating' }, { id: 'messdienst', category: 'Heizung und Warmwasser', amountCents: 40000, key: 'amounts', tenancyAmounts: { a: 40000 }, selfAmountCents: 0 }, ...more],
  })
  const LAW = ['hkv.consumption-share', 'hkv.cut.not-by-consumption']
  const law = (outputs: Outputs): unknown[] => list(settlementOf(outputs).legalBasis, 'values').map((v) => v.id).filter((id) => LAW.includes(String(id))).sort()
  const second = (outputs: Outputs): Loose => list(settlementOf(outputs), 'statements').find((st) => st.tenancyId === 'b') ?? assert.fail('b fehlt')
  const stock = make(150)
  const [old, now] = [outputsOf(KERNELS.kern029, stock, '2028-06-30', IN_2026), currentOutputs(stock, IN_2026)]
  assert.deepEqual([sharesOf(old, 'heizung').b, sharesOf(now, 'heizung').b], [17, 0])
  assert.deepEqual([law(old), law(now)], [LAW, []])
  assert.deepEqual([second(old).suggestionScaling, second(now).suggestionScaling], ['days', 'none'])
  assert.deepEqual([dryOf(old)[1].b, dryOf(now)[1].b], [-17, 0])
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock, IN_2026).unexplained, [])
  mustNotCover(stock, IN_2026, 'der Vorschlag „gemischt“ hochgerechnet', (outputs) => { second(outputs).suggestionScaling = 'mixed' })
  mustNotCover(stock, IN_2026, 'b im Probelauf mit einem Cent', (outputs) => { const t = list(dryOf(outputs)[0], 'tenants').find((x) => x.tenancyId === 'b'); if (t) t.balanceCents = -1 })
  // Mit 15 € trägt b noch 4 Cent: Der Hinweis bleibt, also auch seine Rechtswerte. Aus zwei Dezembertagen (10,3 von 1.000 Gradtagen, davon
  // hier keine 100) folgt aber kein Vorschlag mehr (#1464); in 0.29.0 stand dort „auf ein Jahr hochgerechnet“.
  const more = make(1500)
  assert.deepEqual([sharesOf(currentOutputs(more, IN_2026), 'heizung').b, law(currentOutputs(more, IN_2026)), second(currentOutputs(more, IN_2026)).suggestionScaling], [4, LAW, undefined])
  const without = (id: string) => (outputs: Outputs): void => { const basis = settlementOf(outputs).legalBasis as Loose; basis.values = list(basis, 'values').filter((v) => v.id !== id) }
  for (const id of LAW) mustNotCover(more, IN_2026, `${id} fehlt, obwohl der Hinweis bleibt`, without(id))
  mustNotCover(more, IN_2026, 'nichts hochgerechnet, obwohl b 4 Cent trägt', (outputs) => { second(outputs).suggestionScaling = 'none' })
  // Entfällt nur einer von zwei Hinweisen, bleiben die Rechtswerte.
  const both = make(150, [{ id: 'flaeche', category: 'Heizung und Warmwasser', amountCents: 50000, key: 'area', heatingTarget: 'heating' }])
  assert.deepEqual(law(currentOutputs(both, IN_2026)), LAW)
  for (const id of LAW) mustNotCover(both, IN_2026, `${id} fehlt, obwohl der zweite Hinweis bleibt`, without(id))
})

test('Personentage (#1362): Die Rechnung mit Umsatzsteuer folgt der Abrechnung, eine andere Zahl darin ist nicht gedeckt', () => {
  // Müll 600 € nach Personen: Laden 2, w1 4 ab dem Einzug am 01.07. (davor stand die Stufe „1 Person“, 4 seit 01.03.), w2 2.
  // Der Anteil des Ladens steht mit demselben Betrag in Abrechnung und Rechnung.
  const base = vatCompareStock(2025)
  const stock = { ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-w1' ? { ...t, start: '2025-07-01', personHistory: [{ from: '2024-01-01', persons: 1 }, { from: '2025-03-01', persons: 4 }] } : { ...t, persons: 2, personHistory: [] })),
    costItems: base.costItems.map((c) => (c.id === 'muell' ? { ...c, key: 'persons' } : c)) } as CompareStock
  const options: CompareOptions = { asOf: COMPARE_TODAY, year: 2025 }
  const nowOutputs = currentOutputs(stock, options)
  const [key] = Object.keys(nowOutputs).filter((k) => /^rechnung\/[^/]+\/2025-01\/t-laden$/.test(k))
  const invoice = (outputs: Outputs): Loose => { const v = outputs[key ?? '']; return isRecord(v) ? v : assert.fail('keine Rechnung') }
  const muell = (outputs: Outputs): Loose => list(invoice(outputs), 'lines').find((l) => l.costItemId === 'muell') ?? assert.fail('keine Zeile')
  // Personentage: Laden 2 × 365 = 730, w2 ebenso 730. w1 zählt vor dem Einzug leer mit einer Person (181 Tage), danach 4 × 184 = 736.
  // 600 € × 730 / 2.377 = 184,27 €. 0.29.0 zählte w1 schon ab März mit vier.
  assert.equal(numberOf(muell(nowOutputs), 'grossCents'), Math.round((60000 * 730) / (730 + 730 + 181 + 736)))
  assert.notEqual(numberOf(muell(outputsOf(KERNELS.kern029, stock, COMPARE_TODAY, options)), 'grossCents'), numberOf(muell(nowOutputs), 'grossCents'))
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock, { ...options, nowOutputs }).unexplained, [])
  mustNotCover(stock, options, 'die Zeile der Rechnung einen Cent höher', (outputs) => { muell(outputs).grossCents = numberOf(muell(outputs), 'grossCents') + 1; muell(outputs).netCents = numberOf(muell(outputs), 'netCents') + 1 })
  mustNotCover(stock, options, 'der Saldo der Rechnung einen Cent anders als in der Abrechnung', (outputs) => { const balance = (invoice(outputs).charge as Loose).balance as Loose; balance.grossCents = numberOf(balance, 'grossCents') + 1; balance.netCents = numberOf(balance, 'netCents') + 1 })
})

test('Anlage V nach einer anderen Verteilung: mit und ohne Abschluss erklärt, ein Cent zwischen abziehbar und privat ist nicht gedeckt', () => {
  const { stock } = distributionCase(12)
  const options: CompareOptions = { asOf: COMPARE_TODAY }
  const tax = 'steuer/objekt-1/2017'
  const expenses = (outputs: Outputs): Loose => (isRecord(outputs[tax]) && isRecord(outputs[tax].expenses) ? outputs[tax].expenses : assert.fail('keine Kosten'))
  assert.notEqual(numberOf(expenses(outputsOf(KERNELS.kern029, stock, COMPARE_TODAY, options)), 'privateCents'), numberOf(expenses(currentOutputs(stock, options)), 'privateCents'), 'der Bestand zeigt die Lage nicht mehr')
  mustNotCover(stock, options, 'ein Cent überall von privat zu abziehbar', (outputs) => {
    const e = expenses(outputs)
    const item = list(e, 'items').find((x) => numberOf(x, 'privateCents') !== 0) ?? assert.fail('kein privater Teil')
    const levels = [e, item, ...list(e, 'groups').filter((g) => g.key === item.group).flatMap((g) => [g, ...list(g, 'categories').filter((x) => x.category === item.category)])]
    for (const level of levels) { level.privateCents = numberOf(level, 'privateCents') - 1; level.deductibleCents = numberOf(level, 'deductibleCents') + 1 }
  })
  // Mit 0.29.0 abgeschlossen: Es gilt der Eigenanteil des Papiers, und die Anlage V sagt, dass heute ein anderer herauskäme.
  const kernel = KERNELS.kern029
  const closed = Object.entries(outputsOf(kernel, stock, COMPARE_TODAY, { distributionOnly: true })).flatMap(([key, v]) => {
    const [, propertyId, period] = /^abrechnung\/([^/]+)\/([^/]+)$/.exec(key) ?? []
    if (period === undefined || !isRecord(v) || !Array.isArray(v.statements)) return []
    const settlement: unknown = JSON.parse(JSON.stringify(kernel.frozenStand.stampFrozen({ ...v, letters: {} } as never, '0.29.0')))
    return [{ id: `ab-${period}`, propertyId, period, closedAt: '2028-01-01T10:00:00.000Z', sentAt: '2028-01-02', ...kernel.snapshot.frozenSettlementOf(settlement), settlement }]
  })
  const done = { ...stock, closedSettlements: closed } as unknown as CompareStock
  const differs = (outputs: Outputs): unknown => (outputs[tax] as Loose).closedSelfUseDiffers
  assert.deepEqual([differs(outputsOf(kernel, done, COMPARE_TODAY, options)), differs(currentOutputs(done, options))], [false, true])
  mustNotCover(done, options, 'der Eigenanteil laut Abrechnung einen Cent anders, obwohl das Papier gilt', (outputs) => { const report = outputs[tax] as Loose; report.selfUsedShareCents = numberOf(report, 'selfUsedShareCents') + 1 })
})

test('Folgen von #1362 am Mietverhältnis: Kennzeichen, Summen der Angehörigen und Hinweise stimmen nach ihrer Definition, sonst sind sie nicht gedeckt', () => {
  // u1 ist an Angehörige vermietet und zog am 15.09.2025 ein; ab 01.09.2025 stehen 0 Personen da, also wohnt 2025 nach den Angaben
  // niemand dort. 0.29.0 zählte die Person der Stufe ab 01.09.2024 mit, obwohl sie vor dem Einzug endet.
  const relatives = straightCase(37)
  const tax = 'steuer/objekt-1/2025'
  const received = (outputs: Outputs): Loose => ((outputs[tax] as Loose).income as Loose).received as Loose
  const [old, now] = [outputsOf(KERNELS.kern029, relatives.stock, COMPARE_TODAY, relatives.options), currentOutputs(relatives.stock, relatives.options)]
  assert.deepEqual([old, now].map((side) => list(received(side), 'byTenancy').map((x) => x.relative)), [[false, true, false], [false, false, false]])
  assert.deepEqual([old, now].map((side) => (received(side).relatives as Loose).rentCents), [205088, 0])
  mustNotCover(relatives.stock, relatives.options, 'Miete von Angehörigen, obwohl niemand gekennzeichnet ist', (outputs) => { (received(outputs).relatives as Loose).rentCents = 100000 })
  mustNotCover(relatives.stock, relatives.options, 'ein anderes Mietverhältnis als Angehörige gekennzeichnet', (outputs) => { const row = list(received(outputs), 'byTenancy')[0]; if (row) row.relative = true })
  const without = (code: string, id: string) => (outputs: Outputs): void => {
    for (const key of Object.keys(outputs).filter((k) => k.startsWith('abrechnung/'))) { const settlement = outputs[key] as Loose; if (Array.isArray(settlement.notices)) settlement.notices = list(settlement, 'notices').filter((n) => !(n.code === code && (n.subject as Loose).id === id)) }
  }
  // u0 zog am 02.03.2026 aus: Der Hinweis zur Stufe ab Juli 2026 entfällt, der zur Stufe ab Juli 2025 nicht.
  const steps = straightCase(86)
  mustNotCover(steps.stock, steps.options, 'der Hinweis zur Heizvorauszahlung fehlt auch in der Mietzeit', without('prepayment.heating-share-unchanged', 't-u0'))
})

// ---------- Zählerwechsel am selben Tag ----------

test('Zählerwechsel am selben Tag (#1361): Ein Zähler, der vor dem Tag bei 0 steht, bleibt wie gespeichert, daneben rechnet der umgestellte richtig', () => {
  // Wasser 1.000 €. Zähler a: 100 am 31.12.2025, am 15.03. von 130 auf 0 und von 0 auf 50, 160 am 31.12.2026: 30 + 110 = 140 m³.
  // Eingetragen ist der zweite Wechsel zuerst; 0.29.0 rechnete daraus 60 m³. Zähler b steht am 31.12.2025 bei 0; gespeichert ist
  // „von 0 auf 0“ vor „von 40 auf 0“, 80 am 31.12.2026. Nichts springt zurück: Es bleibt bei 80 m³ wie in 0.29.0, und die 40 des
  // Tages nennt der Hinweis „Mehrere Ablesungen am selben Tag“. a trägt 1.000 € × 140 / 220 = 636,36 €, b 363,64 €.
  const swap = (id: string, meterId: string, value: number, oldEndValue: number): Loose => ({ id, meterId, date: '2026-03-15', value, replacement: true, oldEndValue })
  const stock = house({
    units: [unit('a'), unit('b')], tenancies: [tenancy('ta', 'a', '2024-01-01', null), tenancy('tb', 'b', '2024-01-01', null)],
    costItems: [{ id: 'wasser', category: 'Wasser/Abwasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }],
    meters: ['a', 'b'].map((u) => ({ id: `z${u}`, propertyId: 'h', unitId: u, type: 'kaltwasser', name: u, unit: 'm³' })),
    readings: [{ id: '1', meterId: 'za', date: '2025-12-31', value: 100 }, swap('2', 'za', 50, 0), swap('3', 'za', 0, 130), { id: '4', meterId: 'za', date: '2026-12-31', value: 160 },
      { id: '5', meterId: 'zb', date: '2025-12-31', value: 0 }, swap('6', 'zb', 0, 0), swap('7', 'zb', 0, 40), { id: '8', meterId: 'zb', date: '2026-12-31', value: 80 }],
  })
  assert.deepEqual(sharesOf(currentOutputs(stock, IN_2026), 'wasser'), { ta: 63636, tb: 36364 })
  assert.deepEqual(sharesOf(outputsOf(KERNELS.kern029, stock, '2028-06-30', IN_2026), 'wasser'), { ta: 42857, tb: 57143 })
  // Der Erzeuger führt so einen Zähler in seinem Maßstab wie gespeichert, jeden anderen in der wirklichen Reihenfolge.
  const made = sameDaySwapCase(3825)
  const swapsOf = (s: CompareStock | undefined, meterId: string): unknown[] => records(s?.readings).filter((r) => r.meterId === meterId && r.date === '2026-03-15').map((r) => [r.oldEndValue, r.value])
  assert.deepEqual([swapsOf(made.stock, 'wz-u1'), swapsOf(orderedOf(made.stock), 'wz-u1')], [[[0, 0], [98.8, 0]], [[0, 0], [98.8, 0]]])
  assert.deepEqual([swapsOf(made.stock, 'wz-u0'), swapsOf(orderedOf(made.stock), 'wz-u0')], [[[0, 96.3], [234.5, 0]], [[234.5, 0], [0, 96.3]]])
  // Ein anderer Verbrauch an diesem Zähler bleibt unerklärt.
  mustNotCover(made.stock, made.options, 'Verbrauch von wz-u1 um eins anders', (now) => {
    const row = Object.keys(now).filter((k) => k.startsWith('verbrauch/')).sort().flatMap((k) => records(now[k])).find((r) => r.meterId === 'wz-u1' && typeof r.consumption === 'number') ?? assert.fail('kein Verbrauch')
    row.consumption = numberOf(row, 'consumption') + 1
  })
})

// ---------- Vorschlag nach § 560, den Verteilung und Heizung zugleich ändern ----------

const caseOf = (seed: number, label: string): CompareCase => compareCases(seed).find((c) => c.label.startsWith(label)) ?? assert.fail(`${label} fehlt bei Startwert ${seed}`)
const statementOf = (now: Outputs, key: string, i: number): Loose => list(now[key], 'statements')[i] ?? assert.fail(`${key} ohne Abrechnung ${i}`)

test('Vorschlag bei geänderter Verteilung: Der Eintrag zur Verteilung deckt keinen Betrag, den die Nachrechnung nicht ergibt', () => {
  const places: [number, string, string, number][] = [
    [65, 'Verteilung', 'abrechnung/objekt-1/2024-09', 4],
    [65, 'Verteilung', 'abrechnung/objekt-1/anlage:anlage/2024-09', 1],
    [71, 'Personenschlüssel', 'abrechnung/objekt-1/2025-01', 0],
    [71, 'nur nach Fläche verteilt', 'abrechnung/objekt-1/2025-01', 3],
  ]
  for (const [seed, label, key, i] of places) {
    const { stock, options } = caseOf(seed, label)
    const asOf = options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
    assert.deepEqual(judge('kern029', stock, old, now, asOf, null, undefined, key).unexplained, [], `${label} ${seed}: ohne den Fehler erklärt`)
    // Der Vorschlag weicht hier von 0.29.0 ab, und die Zeilen des Mieters auch.
    assert.notEqual(statementOf(old, key, i).suggestedMonthlyCents, statementOf(now, key, i).suggestedMonthlyCents)
    assert.notEqual(statementOf(old, key, i).totalShareCents, statementOf(now, key, i).totalShareCents)
    for (const cents of [100, 600, -600]) {
      const broken = { ...now, [key]: structuredClone(now[key]) }
      const st = statementOf(broken, key, i)
      st.suggestedMonthlyCents = numberOf(st, 'suggestedMonthlyCents') + cents
      // Der Betrag von 0.29.0 selbst wäre hier keine Abweichung, die Liste sähe ihn nicht.
      assert.notEqual(st.suggestedMonthlyCents, statementOf(old, key, i).suggestedMonthlyCents)
      const { unexplained } = judge('kern029', stock, old, broken, asOf, null, undefined, key)
      assert.ok(unexplained.some((d) => d.path === `${key}.statements[${i}].suggestedMonthlyCents`), `gedeckt, obwohl ${cents} Cent daneben: ${label} ${seed}, ${key}`)
    }
  }
  // Auch wie gerechnet wurde, gehört dazu.
  const { stock, options } = caseOf(65, 'Verteilung')
  mustNotCover(stock, options, 'Angabe zur Hochrechnung', (now) => { statementOf(now, 'abrechnung/objekt-1/2024-09', 4).suggestionScaling = 'none' })
})

// ---------- Die Abrechnung eines Mieters, die 0.29.0 nicht hatte ----------

test('Eigene Heizkostenabrechnung, die 0.29.0 nicht verteilte: In der neuen Abrechnung eines Mieters bleibt kein falscher Betrag', () => {
  const places: [number, string, string][] = [
    [3, 'eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung', 'abrechnung/objekt-1/anlage:hp/2024-01'],
    [7, 'nur nach Fläche verteilt', 'abrechnung/objekt-1/anlage:hp/2025-01'],
  ]
  for (const [seed, label, key] of places) {
    const { stock, options } = caseOf(seed, label)
    const before = outputsOf(KERNELS.kern029, stock, options.asOf ?? COMPARE_TODAY, options)
    const had = new Set(list(before[key], 'statements').map((st) => st.tenancyId))
    const i = list(currentOutputs(stock, options)[key], 'statements').findIndex((st) => !had.has(st.tenancyId))
    assert.ok(i >= 0, `${label}: keine neue Abrechnung`)
    const wrong: [string, (st: Loose) => void][] = [
      ['Vorauszahlungen und Saldo', (st) => { st.prepaymentCents = numberOf(st, 'prepaymentCents') + 1000; st.balanceCents = numberOf(st, 'balanceCents') + 1000 }],
      ['Zeile, Anteil und Saldo', (st) => {
        const row = list(st, 'rows')[0] ?? assert.fail('ohne Zeile')
        row.shareCents = numberOf(row, 'shareCents') + 1000
        st.totalShareCents = numberOf(st, 'totalShareCents') + 1000
        st.balanceCents = numberOf(st, 'balanceCents') - 1000
      }],
      ['Saldo', (st) => { st.balanceCents = numberOf(st, 'balanceCents') + 1 }],
      ['Vorschlag', (st) => { st.suggestedMonthlyCents = numberOf(st, 'suggestedMonthlyCents') + 1000 }],
      ['Tage', (st) => { st.days = numberOf(st, 'days') - 1 }],
    ]
    for (const [what, change] of wrong) mustNotCover(stock, options, `${label}, ${what}`, (now) => change(statementOf(now, key, i)))
  }
})

// ---------- Vorschlag nach § 560 in Lagen, die sonst kein Bestand trägt (#1478, #1481) ----------

test('Vorschlag mit einer Rechnung über den Zeitraum hinaus, nach einem Kesseltausch und neben einer Gutschrift: von Hand gerechnet, 1 € daneben ist nicht gedeckt', () => {
  // Gradtage: Mai 40, Juni bis August zusammen 40 (62 von 92 Tagen: 26,96), September bis Dezember 30 + 80 + 120 + 160 = 390, September bis
  // April 920. Grundsteuer 365 € im Jahr. Ein Dauermieter in der einzigen Wohnung, außer in der letzten Lage.
  const lagen: [what: string, stock: CompareStock, rows: Record<string, number>, suggested: number][] = [
    // 80 € Sommer und 390 von 920 Teilen von 1.840 € = 780 €. 860 / 0,47 + 365 = 2.194,79 € → 183 €.
    ['Rumpf mit einer Rechnung bis April', shortCarryStock(), { 'heizung-rest': 8000, 'fuel:d-winter:2025-05:2026-01:winter': 78000 }, 18300],
    // Neue Anlage ab Juli: 27 + 780 = 807 € für 26,96 + 390 = 416,96 Teile. 807 / 0,41696 + 365 = 2.300,46 € → 192 €.
    ['Kesseltausch, nur die neue Anlage', swapCarryStock(false), { 'heizung-neu': 2700, 'fuel:d-winter:2025-01:2026-01:winter': 78000 }, 19200],
    // Die volle Heizperiode der alten Anlage geht vor: 1.460 + 365 = 1.825 € → 152 €.
    ['Kesseltausch, beide Anlagen', swapCarryStock(true), { heizung: 146000, 'heizung-neu': 2700, 'fuel:d-winter:2025-01:2026-01:winter': 78000 }, 15200],
    // 610 / 0,41696 + 365 = 1.827,98 € → 152 €.
    ['Kesseltausch, Position ohne Angabe wofür', swapUnmarkedStock(false), { 'heizung-neu': 61000 }, 15200],
    // Gas 1.460 € und die Gutschrift heben sich auf. CO₂-Kosten 195 €, 3.000 kg auf 60 m² sind 50 kg/m²: 80 % trägt der Vermieter, 156 €.
    // Grundsteuer zur Hälfte 182,50 €. 26,50 € im Jahr → 2 €. Mit Einzug am 01.07. dasselbe Jahr aus 184 Tagen.
    ['Abzug neben einer Gutschrift, die das Gas aufhebt', reliefOfNothingStock(), { 'gas-a': 146000, gutschrift: -146000, 'co2:hp:2025-01': -15600 }, 200],
    ['dasselbe mit Einzug im Juli', reliefOfNothingStock('2025-07-01'), { 'gas-a': 73600, gutschrift: -73600, 'co2:hp:2025-01': -7864 }, 200],
  ]
  const key = 'abrechnung/objekt-1/2025-01'
  for (const [what, stock, rows, suggested] of lagen) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock, {})]
    const st = statementOf(now, key, 0)
    const heating = list(st, 'rows').filter((r) => r.category === 'Heizung und Warmwasser').map((r) => [r.costItemId, r.shareCents] as const)
    assert.deepEqual(Object.fromEntries(heating), rows, what)
    assert.equal(st.suggestedMonthlyCents, suggested, what)
    assert.deepEqual(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained, [], what)
    if (statementOf(old, key, 0).suggestedMonthlyCents === suggested) continue
    for (const cents of [100, -100]) {
      const broken = { ...now, [key]: structuredClone(now[key]) }
      statementOf(broken, key, 0).suggestedMonthlyCents = suggested + cents
      assert.ok(judge('kern029', stock, old, broken, COMPARE_TODAY, null, undefined, key).unexplained.some((d) => d.path.endsWith('.suggestedMonthlyCents')), `gedeckt, obwohl ${cents} Cent daneben: ${what}`)
    }
  }
})

test('Auszug vor dem Einzug (#1426): Auch der Export nennt den Fehler; ein anderer oder zweiter Fehler daneben ist nicht gedeckt', () => {
  const stock = straightOf(crookedCase(40).stock) ?? assert.fail('Startwert 40 fehlt')
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock, {})]
  const key = Object.keys(now).find((k) => k.startsWith('export/') && !k.includes('anlage:') && JSON.stringify(now[k]).includes('tenancy.end-before-start')) ?? assert.fail('Kein Export mit dem Fehler')
  const left = (side: typeof now): string[] => judge('kern029', stock, old, side, COMPARE_TODAY, null, undefined, key).unexplained.map((d) => d.path)
  assert.deepEqual(left(now), [])
  const errorsOf = (side: typeof now): Record<string, unknown>[] => (side[key] as { json: { errors: Record<string, unknown>[] } }).json.errors
  for (const spoil of [(e: Record<string, unknown>[]) => { e.push({ code: 'meter.missing', title: 'Stand fehlt' }) }, (e: Record<string, unknown>[]) => { e[0] = { code: 'meter.missing', title: 'Stand fehlt' } }]) {
    const broken = { ...now, [key]: structuredClone(now[key]) }
    spoil(errorsOf(broken))
    assert.notDeepEqual(left(broken), [])
  }
})

test('Getrennte Heizkostenabrechnung: fehlender Betrag des Messdienstes (#1480) und ein Tausch, von dem nur die alte Anlage getrennt abrechnet (#1481)', () => {
  // Heizperiode Mai bis April; die alte Anlage endet am 31.12.2025 mit 860 €, die neue trägt ab 01.01.2026 600 € in der Abrechnung des Hauses.
  const base = heatingPeriodStock('2020-01-01', []) as unknown as Loose & { heatingPlants: Loose[]; costItems: Loose[] }
  const heat = { ...base.costItems.find((c) => c.id === 'heizung'), period: periodKey('2025-05'), serviceFrom: undefined, serviceTo: undefined }
  const separate = { periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] }
  const rest = base.costItems.filter((c) => c.id !== 'heizung')
  const unpaid = { ...base, heatingPlants: base.heatingPlants.map((p) => ({ ...p, ...separate })), costItems: [...rest, { ...heat, amountCents: 146000 }, { ...heat, id: 'mess', description: 'Messdienst', amountCents: 5000, key: 'amounts', tenancyAmounts: {} }] } as unknown as CompareStock
  const swap = { ...base, heatingPlants: base.heatingPlants.flatMap((p) => [{ ...p, ...separate, endsOn: '2025-12-31' }, { ...p, periodStartMonth: 5, id: 'hp2', replacesPlantId: p.id }]),
    costItems: [...rest, { ...heat, amountCents: 86000 }, { ...heat, id: 'heizung-neu', description: 'heizung-neu', amountCents: 60000, heatingPlantId: 'hp2' }] } as unknown as CompareStock
  // 600 € für Januar bis April, 530 von 1.000 Teilen: 1.132 € im Jahr, 94 € im Monat.
  for (const [what, stock, key, suggested] of [['Betrag fehlt', unpaid, 'abrechnung/objekt-1/anlage:hp/2025-05', 0], ['nur die alte getrennt', swap, 'abrechnung/objekt-1/2026-01', 9400]] as const) {
    assert.equal(list(currentOutputs(stock, {})[key], 'statements')[0]?.suggestedMonthlyCents, suggested, what)
    for (const cents of [-1000, 1000]) mustNotCover(stock, {}, `${what}, ${cents} Cent`, (now) => { const st = list(now[key], 'statements')[0] ?? assert.fail(what); st.suggestedMonthlyCents = suggested + cents })
  }
})

// ---------- Falsche Beträge in der Anlage V, im Probelauf und im Überschuss ----------

// `cents` von privat zu abziehbar an einer Position, auf jeder Ebene des Blatts und im Überschuss: Die Summen gehen weiter auf.
function shiftPrivate(outputs: Outputs, sheet: string, itemId: string, cents: number): void {
  const report = outputs[sheet] as Loose
  const e = isRecord(report.expenses) ? report.expenses : assert.fail('keine Kosten')
  const item = list(e, 'items').find((x) => x.costItemId === itemId) ?? assert.fail(`${itemId} fehlt`)
  for (const level of [e, item, ...list(e, 'groups').filter((g) => g.key === item.group).flatMap((g) => [g, ...list(g, 'categories').filter((x) => x.category === item.category)])]) {
    level.privateCents = numberOf(level, 'privateCents') - cents
    level.deductibleCents = numberOf(level, 'deductibleCents') + cents
  }
  for (const key of ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents']) if (typeof report[key] === 'number') report[key] = report[key] - cents
}

test('Anlage V: Ein privater Teil, den die Nachrechnung nicht ergibt, ist nicht gedeckt, auch wenn alle Summen aufgehen', () => {
  const loose = (kind: Parameters<typeof looseStock>[0]): CompareCase => ({ label: kind, stock: looseStock(kind), options: { asOf: COMPARE_TODAY } })
  const cases: CompareCase[] = [branchCase(OWN_HEATING, 16), branchCase(MISSING, 49), branchCase(MISSING, 114), branchCase(MISSING, 131), branchCase(MISSING, 138), branchCase(SPREAD_REST, 340), branchCase(NO_PERSONS, 67), loose('Einheit nimmt nicht teil'), loose('Zimmer nimmt nicht teil'), loose('Zwischenzähler beim Vermieter'), { ...distributionCase(12), options: { asOf: COMPARE_TODAY } }]
  for (const { label, stock, options } of cases) {
    const asOf = options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
    // Jede Position, deren privater Teil heute ein anderer ist als in 0.29.0
    const places = Object.keys(now).filter((key) => key.startsWith('steuer/')).flatMap((key) => {
      const items = (side: Outputs): Loose[] => { const x = side[key]; return list(isRecord(x) ? x.expenses : undefined, 'items') }
      return items(now).filter((x, i) => x.privateCents !== items(old)[i]?.privateCents).map((x) => ({ key, id: String(x.costItemId) }))
    }).slice(0, 6)
    assert.ok(places.length > 0, `${label}: kein privater Teil geändert`)
    for (const { key, id } of places) for (const cents of [500, -500]) {
      const broken = { ...now, [key]: structuredClone(now[key]) }
      shiftPrivate(broken, key, id, cents)
      assert.ok(judge('kern029', stock, old, broken, asOf, null, undefined, key).unexplained.length > 0, `${label}: ${cents} Cent an ${id} in ${key} gedeckt`)
    }
  }
})

test('Probelauf, Überschuss und Eigenanteil des Blatts: Ein falscher Betrag und der alte von 0.29.0 sind nicht gedeckt', () => {
  let tried = 0
  for (const { label, stock, options } of [branchCase(MISSING, 49), branchCase(MISSING, 3), branchCase(OWN_HEATING, 23), branchCase(SPREAD_REST, 21)]) {
    const asOf = options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
    assert.deepEqual(judge('kern029', stock, old, now, asOf).unexplained.slice(0, 3), [], label)
    const changed: { key: string; field: string; at: (side: Outputs) => Loose | undefined }[] = Object.keys(now).flatMap((key) => {
      const sideOf = (side: Outputs): Loose | undefined => { const x = side[key]; return isRecord(x) ? x : undefined }
      if (key.startsWith('steuer/')) return ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents', 'selfUsedShareCents'].map((field) => ({ key, field, at: sideOf }))
      if (!key.startsWith('probelauf/')) return []
      return [{ key, field: 'claimsCents', at: sideOf }, ...list(now[key], 'tenants').map((_, i) => ({ key, field: 'balanceCents', at: (side: Outputs) => list(side[key], 'tenants')[i] }))]
    }).filter(({ field, at }) => typeof at(now)?.[field] === 'number' && typeof at(old)?.[field] === 'number' && at(now)?.[field] !== at(old)?.[field])
    for (const { key, field, at } of changed) for (const wrong of [numberOf(at(now), field) + 100, numberOf(at(now), field) - 100, numberOf(at(old), field)]) {
      const broken = { ...now, [key]: structuredClone(now[key]) }
      const place = at(broken) ?? assert.fail(key)
      place[field] = wrong
      // Steht der alte Betrag da, fehlt die Abweichung selbst; dann widerspricht er dem Rest des Blatts, und dessen Abweichungen bleiben unerklärt.
      assert.ok(judge('kern029', stock, old, broken, asOf, null, undefined, key).unexplained.length > 0 || (wrong === at(old)?.[field] && onlyDifference(old, now, key)), `${label}: ${field} ${wrong} in ${key} gedeckt`)
      tried++
    }
  }
  assert.ok(tried > 20, `nur ${tried} Proben`)
})
// Weicht in dieser Ausgabe nur ein einziger Betrag ab, zeigt der alte Wert keine Abweichung mehr; das sieht nur der Vergleich mit kernBasis.
function onlyDifference(old: Outputs, now: Outputs, key: string): boolean {
  return differencesOf({ [key]: old[key] }, { [key]: now[key] }).length <= 1
}

test('Kauf und Verkauf: Eine falsche Kürzung neben einem leeren Laden (#1418), falsche Umlagen (#1330) und eine falsche Liste der Nutzungswechsel (#1434) sind nicht gedeckt', () => {
  const probe = (made: CompareCase, key: string, what: string, change: (report: Loose) => void): void => {
    const asOf = made.options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, made.stock, asOf, made.options), currentOutputs(made.stock, made.options)]
    const report = structuredClone(now[key])
    change(isRecord(report) ? report : assert.fail(key))
    assert.ok(judge('kern029', made.stock, old, { ...now, [key]: report }, asOf, null, undefined, key).unexplained.length > 0, `${what} gedeckt`)
  }
  const [shops, rooms, sheet] = [branchCase(SHOPS_SOLD, 71), branchCase(ROOMS_SOLD, 72), 'steuer/objekt-1/2025']
  const now = currentOutputs(shops.stock, shops.options)[sheet] as Loose
  // Von Hand Tag für Tag, Besitzzeit 20.03. bis 30.11.2025 (256 Tage): 1.614,40 € ohne 48,02 € Vorwegabzug sind 1.566,38 €. Personentage t0 4 × 256,
  // t1 2 × 62, danach leer 1 × 194, zusammen 1.342. t0 1.195,21 € × 60,54 % und t1 144,73 € × 58,23 % sind 807,87 € unentgeltlich.
  assert.equal(list(now.expenses as Loose, 'items').find((x) => x.costItemId === 'muell')?.gratuitousCents, 80787)
  for (const cents of [500, -500, 976]) probe(shops, sheet, `${cents} Cent Kürzung`, (report) => {
    const e = isRecord(report.expenses) ? report.expenses : assert.fail('keine Kosten')
    const item = list(e, 'items').find((x) => x.costItemId === 'muell') ?? assert.fail('muell fehlt')
    const groups = list(e, 'groups').filter((g) => g.key === item.group || g.group === item.group)
    for (const level of [e, item, ...groups, ...groups.flatMap((g) => list(g, 'categories').filter((x) => x.category === item.category))]) {
      // Ohne Kürzung fehlt das Feld
      level.gratuitousCents = Number(level.gratuitousCents ?? 0) + cents
      level.deductibleCents = numberOf(level, 'deductibleCents') - cents
    }
    const unit = list(report.cheapRent, 'units').find((u) => typeof u.gratuitousCents === 'number') ?? assert.fail('keine Wohnung')
    unit.gratuitousCents = numberOf(unit, 'gratuitousCents') + cents
    for (const key of ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents']) if (typeof report[key] === 'number') report[key] = report[key] + cents
  })
  for (const cents of [1000, -1000]) probe(shops, sheet, `${cents} Cent Umlagen`, (report) => {
    const t = list(report.cheapRent, 'units').flatMap((u) => list(u, 'tenancies')).find((x) => typeof x.chargesCents === 'number') ?? assert.fail('kein Mieter')
    t.chargesCents = numberOf(t, 'chargesCents') + cents
  })
  for (const field of ['usageChangedUnits', 'usageLeftRentalUnits']) {
    probe(rooms, sheet, `${field} ohne das erste Zimmer`, (report) => { report[field] = (report[field] as unknown[]).slice(1) })
    probe(rooms, sheet, `${field} mit einer Wohnung zu viel`, (report) => { report[field] = [...(report[field] as unknown[]), 'Kammer ohne Fläche'] })
  }
})

// `cents` mehr Kürzung an einer Position, auf jeder Ebene des Blatts und im Überschuss.
function shiftCut(outputs: Outputs, sheet: string, itemId: string, cents: number): void {
  const report = outputs[sheet] as Loose
  const e = isRecord(report.expenses) ? report.expenses : assert.fail('keine Kosten')
  const item = list(e, 'items').find((x) => x.costItemId === itemId) ?? assert.fail(`${itemId} fehlt`)
  for (const level of [e, item, ...list(e, 'groups').filter((g) => g.key === item.group).flatMap((g) => [g, ...list(g, 'categories').filter((x) => x.category === item.category)])]) {
    // Ohne Kürzung fehlt das Feld
    level.gratuitousCents = Number(level.gratuitousCents ?? 0) + cents
    level.deductibleCents = numberOf(level, 'deductibleCents') - cents
  }
  const unit = list(report.cheapRent, 'units').find((u) => numberOf(u, 'gratuitousCents') !== 0) ?? list(report.cheapRent, 'units')[0] ?? assert.fail('keine Wohnung')
  unit.gratuitousCents = numberOf(unit, 'gratuitousCents') + cents
  for (const key of ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents']) if (typeof report[key] === 'number') report[key] = report[key] + cents
}

test('Überschneidung (#1514), Zeilen im Export (#1424), selbst genutzte Fläche (#1434) und kurzer Hauptzähler (#1483): falsche Werte sind nicht gedeckt', () => {
  // Von Hand: Grundsteuer 544,63 €, zwei Mietverhältnisse in einer Wohnung, nur das frühere zählt: 194,04 × 98,41 % + 49,11 + 105,08 = 345,14 €.
  const twice = branchCase(OWN_HEATING, 90)
  const taxed = list((currentOutputs(twice.stock, twice.options)['steuer/objekt-1/2024'] as Loose).expenses, 'items').find((x) => x.gratuitousCents === 34514) ?? assert.fail('345,14 € fehlen')
  for (const cents of [500, -500, 544]) mustNotCover(twice.stock, twice.options, `${cents} Cent Kürzung`, (now) => shiftCut(now, 'steuer/objekt-1/2024', String(taxed.costItemId), cents))
  const exported = branchCase(OWN_HEATING, 77)
  mustNotCover(exported.stock, exported.options, 'eine Zeile im Export fehlt', (now) => { const x = ((now['export/objekt-1/2026-01'] as Loose).json as Loose).landlord as Loose; x.rows = list(x, 'rows').slice(0, -1) })
  const sold = branchCase(PURCHASE, 113)
  for (const area of [11.5, 19.9, 20.1]) mustNotCover(sold.stock, sold.options, `${area} m² selbst genutzt`, (now) => { (now['steuer/objekt-1/2028'] as Loose).selfUsedAreaM2 = area })
  // Von Hand: Hauptzähler 244 in 362 Tagen, der Mieter 67 × 211/243 = 58,18. 365,00 € × 58,18/244,3 = 86,92 € statt 142,51 € in 0.29.0.
  const short = branchCase(MISSING, 176)
  const water = (now: Outputs): Loose => list(list(now['abrechnung/objekt-1/2025-01'], 'statements').find((st) => st.tenancyId === 't1-0'), 'rows').find((x) => x.costItemId === 'wasser') ?? assert.fail('wasser fehlt')
  assert.equal(water(currentOutputs(short.stock, short.options)).shareCents, 8692)
  for (const cents of [100, -100]) mustNotCover(short.stock, short.options, `${cents} Cent beim Mieter`, (now) => { const row = water(now); row.shareCents = numberOf(row, 'shareCents') + cents })
  // Von Hand: Der Wohnungszähler misst 43 in 382 Tagen, also 41,09 von 164 des Hauptzählers. 500,00 € × 41,09/164 × 81/155 m² × 151/365 Tage = 27,08 €; in
  // 0.29.0 trug der Mieter 108,10 €, denn die Wohnung ohne Zähler fiel aus der Verteilung.
  const chosen = branchCase(MISSING, 306)
  const sewage = (now: Outputs): Loose => list(list(now['abrechnung/objekt-1/2025-01'], 'statements').find((st) => st.tenancyId === 't1-0'), 'rows').find((x) => x.costItemId === 'auswahl') ?? assert.fail('auswahl fehlt')
  assert.equal(sewage(currentOutputs(chosen.stock, chosen.options)).shareCents, 2708)
  for (const cents of [100, -100]) mustNotCover(chosen.stock, chosen.options, `${cents} Cent beim Mieter`, (now) => { const row = sewage(now); row.shareCents = numberOf(row, 'shareCents') + cents })
  for (const seed of [273, 291]) {
    const made = branchCase(MISSING, seed)
    mustNotCover(made.stock, made.options, 'eine andere Summe der Wohnungszähler im Hinweis', (now) => {
      const old = outputsOf(KERNELS.kern029, made.stock, made.options.asOf ?? COMPARE_TODAY, made.options)
      const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && list(now[k], 'notices').length > 0 && list(now[k], 'notices').some((n) => n.code === 'meter.sub-exceeds-main' && !list(old[k], 'notices').some((o) => JSON.stringify(o.subject) === JSON.stringify(n.subject) && o.code === n.code))) ?? assert.fail('kein Hinweis')
      for (const n of list(now[key], 'notices')) if (n.code === 'meter.sub-exceeds-main') n.text = String(n.text).replace(/ zusammen [\d.,]+/, ' zusammen 999')
    })
  }
})

test('Verteilter Rest des Hauptzählers neben einer Wohnung, die im Juni nach außerhalb wechselt (#1467): Sollwerte von Hand, ein anderer Betrag ist nicht gedeckt', () => {
  // Rest nach Personen, 2.437,70 € für 288 (8,4642 € je Einheit). W1 trägt ab Juni (214 von 366 Tagen) ihren Teil nach Fläche: vom Zwischenzähler (34) 73/167, vom Rest (31)
  // 73/253. Was bleibt, 25,31 und 25,77, teilen alle Personentage des Jahres (#1592): W0 3 × 366 = 1.098, W1 4 × 152 = 608, W2 2 × 366 = 732.
  // W0 31 + 16,29 + 11,61 = 58,90, also 498,51 €; W1 111 + 17,71 + 11,66 = 140,37, also 1.188,10 €; W2 mit Eigenverbrauch 88,74, also 751,09 €.
  const made = branchCase(SPREAD_REST, 340)
  const sheet = 'steuer/objekt-1/2024'
  const item = list((currentOutputs(made.stock, made.options)[sheet] as Loose).expenses, 'items').find((x) => x.costItemId === 'rest-persons') ?? assert.fail('rest-persons fehlt')
  // 498,51 × 88,34 % + 1.188,10 × 86,66 % + 281,59 × 96,27 %; privat 751,09 − 281,59.
  assert.deepEqual([item.gratuitousCents, item.privateCents], [174111, 46951])
  for (const id of ['rest-meter', 'rest-area', 'rest-persons', 'rest-units', 'rest-landlord']) for (const cents of [500, -500]) mustNotCover(made.stock, made.options, `${cents} Cent Kürzung an ${id}`, (now) => shiftCut(now, sheet, id, cents))
})

test('Zwischenzähler nach Personen für zwei Wohnungen, die nie außerhalb liegen (#1467): Personentage wie in der Abrechnung, ein anderer Betrag ist nicht gedeckt', () => {
  // 97 m³ für W0 und W3. Personentage: W0 4 × 365 = 1.460; W3 4 × 224 (t3), 1 × 10 (leer), 2 × 131 (t4) = 1.168. Auf t3 entfallen 97 × 896/2.628 = 33,07 m³, auf t4 9,67.
  // Dazu der Zähler von W3 und dessen Teil am Rest: t3 412,74 € × 93,76 %, t4 49,88 € × 97,31 %; mit den übrigen Wohnungen 2.771,43 €.
  const made = branchCase(SPREAD_REST, 456)
  const sheet = 'steuer/objekt-1/2025'
  const items = list((currentOutputs(made.stock, made.options)[sheet] as Loose).expenses, 'items')
  assert.deepEqual(items.map((x) => [x.costItemId, x.privateCents, x.gratuitousCents]), [['rest-meter', 0, 277143], ['rest-area', 25033, 138273], ['rest-persons', 0, 72114], ['rest-units', 0, 164587], ['rest-landlord', 0, 215030]])
  for (const { costItemId } of items) for (const cents of [100, -100]) mustNotCover(made.stock, made.options, `${cents} Cent Kürzung an ${costItemId}`, (now) => shiftCut(now, sheet, String(costItemId), cents))
})

// Neben einer getrennten Heizkostenabrechnung (#1604): Versicherung 1.200 € nach Einheiten, zwei verbilligte Wohnungen mit 73 und 44 m² neben zwei außerhalb.
// Nach dem Anteil laut Abrechnung je 1.091,69 € × 117/262 / 2: mit den Quoten 145,30 + 177,33 = 322,63 €. 0.29.0 teilte nach Fläche.
test('Verbilligte Vermietung neben getrennter Heizkostenabrechnung (#1604): Sollwert von Hand, 1 € daneben und der Betrag von 0.29.0 sind nicht gedeckt', () => {
  const made = branchCase('Kauf und Verkauf', 151)
  const sheet = 'steuer/objekt-1/2027'
  const cut = (side: Outputs): unknown => list((side[sheet] as Loose).expenses, 'items').find((x) => x.costItemId === 'vs2027-01')?.gratuitousCents
  assert.equal(cut(currentOutputs(made.stock, made.options)), 32263)
  assert.equal(cut(outputsOf(KERNELS.kern029, made.stock, made.options.asOf ?? COMPARE_TODAY, made.options)), 31469)
  for (const cents of [100, -100, 31469 - 32263]) mustNotCover(made.stock, made.options, `${cents} Cent Kürzung`, (now) => shiftCut(now, sheet, 'vs2027-01', cents))
})

// Eine Heizung mit eigener Heizperiode, die in der Abrechnung des Hauses steht (#1608): 0.29.0 kürzte mit dem Zeitraum des Hauses. Zwei Wohnungen mit je 50 m² und einer Person, in M wechselt der Mieter zum 01.01.2027, beide zahlen dort fast nichts. Gas 1.200 € für
// Oktober 2026 bis September 2027: Auf M entfallen 600 €, davon auf den früheren Mieter 92 von 365 Tagen, 151,23 €. Gekürzt sind 600 € wie bei
// getrennter Abrechnung; in 0.29.0 fehlte der Teil des früheren Mieters.
test('Verbilligte Vermietung, Heizung mit eigener Heizperiode in der Abrechnung des Hauses (#1608): Sollwert von Hand, 1 € daneben und der Betrag von 0.29.0 sind nicht gedeckt', () => {
  const almostFree = { baseRents: [{ from: '2020-01', monthlyCents: 1 }] }
  const make = (separate: boolean): CompareStock => ({
    ...house({
      units: [unit('M', { localRents: [{ from: '2020-01', monthlyCents: 1_000_000_000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }), unit('N')],
      tenancies: [tenancy('m1', 'M', '2020-01-01', '2026-12-31', almostFree), tenancy('m2', 'M', '2027-01-01', null, almostFree), tenancy('n', 'N', '2020-01-01', null)],
      costItems: [{ id: 'gas', category: 'Heizung und Warmwasser', heatingPlantId: 'k', heatingPart: 'fuel', period: '2026-10', taxYear: 2027, amountCents: 120000, key: 'persons' }],
    }),
    heatingPlants: [{ id: 'k', propertyId: 'h', name: 'Kessel', method: 'manual', source: 'building', supply: 'central', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
      periodStartMonth: 10, periodChanges: [], separateSettlement: separate, separateSpans: separate ? [{ from: '2015-10', until: null }] : [], endsOn: null, replacesPlantId: null }],
  }) as unknown as CompareStock
  const options: CompareOptions = { asOf: '2028-06-30', year: 2027 }
  const sheet = 'steuer/h/2027'
  const cut = (side: Outputs): unknown => list((side[sheet] as Loose).expenses, 'items').find((x) => x.costItemId === 'gas')?.gratuitousCents
  assert.equal(cut(currentOutputs(make(true), options)), 60000)
  assert.deepEqual([cut(currentOutputs(make(false), options)), cut(outputsOf(KERNELS.kern029, make(false), '2028-06-30', options))], [60000, 44877])
  for (const separate of [true, false]) for (const cents of [100, -100, 44877 - 60000]) mustNotCover(make(separate), options, `${cents} Cent Kürzung`, (now) => shiftCut(now, sheet, 'gas', cents))
})

// Eine Abrechnung ab Mai und eine Heizperiode ab Oktober im Haus; je Position gilt die Tagesrechnung
test('Kürzung nach der Abrechnung, die die Position verteilt (#1604, #1608): 1 € daneben ist nicht gedeckt', () => {
  for (const [seed, year, id] of [[8, 2024, 'vs2023-05'], [6133, 2024, 'gas2023-10']] as const) {
    const made = namedCase(RANDOM, seed)
    const options: CompareOptions = { asOf: made.options.asOf ?? COMPARE_TODAY, year }
    const sheet = `steuer/objekt-1/${year}`
    const [old, now] = [outputsOf(KERNELS.kern029, made.stock, options.asOf ?? COMPARE_TODAY, options), currentOutputs(made.stock, options)]
    const open = (side: Outputs): number => judge('kern029', made.stock, old, side, options.asOf ?? COMPARE_TODAY, null, undefined, sheet).unexplained.length
    assert.equal(open(now), 0, `${seed}: ohne den Fehler erklärt`)
    for (const cents of [100, -100]) {
      const broken = structuredClone(now)
      shiftCut(broken, sheet, id, cents)
      assert.ok(open(broken) > 0, `gedeckt, obwohl falsch: ${seed}, ${cents} Cent an ${id}`)
    }
  }
})

// Kosten eines anderen Kalenderjahrs, erst im Folgejahr oder nach dem Verkauf bezahlt; die Beträge sind in steuer-kuerzung-spaet.test.ts von Hand gerechnet. 0.29.0 kürzte
// nach Fläche mit den Mietverhältnissen des Jahres der Zahlung: 0 € und, mit der Umlage der Quote nach Tagen (151/365), 600 × 56,28 % + 600 × 78,76 % = 810,21 €.
test('Spät oder nach dem Verkauf bezahlte Hausposition bei verbilligter Miete (#1604): Sollwert von Hand, 1 € daneben und der Betrag von 0.29.0 sind nicht gedeckt', () => {
  for (const [what, stock, year, cut, before] of [['Folgejahr', lateHouse(2027), 2027, 45000, 0], ['Vormieter, nach dem Verkauf', lateHouse(2028, true), 2028, 45000, 0], ['nach dem Verkauf', paidAfterSale(), 2028, 74250, 81021]] as const) {
    const options: CompareOptions = { asOf: '2029-06-30', year }
    const sheet = `steuer/objekt-1/${year}`
    const cutOf = (side: Outputs): number => Number(list((side[sheet] as Loose).expenses, 'items')[0]?.gratuitousCents ?? 0)
    const now = currentOutputs(stock, options)
    assert.deepEqual([cutOf(now), cutOf(outputsOf(KERNELS.kern029, stock, '2029-06-30', options))], [cut, before], what)
    for (const cents of [100, -100, before - cut]) mustNotCover(stock, options, `${what}, ${cents} Cent Kürzung`, (side) => shiftCut(side, sheet, 'vs', cents))
    // Ein falscher Betrag, ein falsches Jahr und eine falsche Quote an der Karte des früheren Mieters
    if (before === 0) for (const [field, value] of [['gratuitousCents', cut + 100], ['year', 2025], ['quotePercent', 26]] as const) mustNotCover(stock, options, `${what}, ${field}`, (side) => {
      const row = list(list((side[sheet] as Loose).cheapRent, 'units').find((u) => u.earlier !== undefined), 'earlier')[0] ?? assert.fail('früherer Mieter fehlt')
      row[field] = value
    })
  }
})

// Der Mieter bleibt, seine Miete steigt: Gebucht ist die Quote des Steuerjahrs, der Hinweis nennt 450 € mit der Quote aus 2026.
test('Andere Quote im Jahr der Kosten (#1604): Der Hinweis ist nachgerechnet, falsche Beträge oder Quoten darin und ein fehlender Hinweis sind nicht gedeckt', () => {
  const sheet = 'steuer/objekt-1/2027'
  const options: CompareOptions = { asOf: '2029-06-30', year: 2027 }
  for (const [stock, booked] of [[lateRaised(), 0], [lateRaised(80000), 36000]] as const) {
    const reword = (side: Outputs, change: (text: string) => string): void => {
      const report = side[sheet] as Loose
      for (const u of list(report.cheapRent, 'units')) if (Array.isArray(u.notes)) u.notes = u.notes.map((x) => change(String(x)))
      for (const x of list(list(report.expenses, 'items')[0], 'steps')) x.value = change(String(x.value))
    }
    for (const [from, to] of [['wären 450,00', 'wären 500,00'], ['2026 25 %', '2026 30 %'], ['im Jahr 2027', 'im Jahr 2028'], ['Sie ziehen womöglich zu viel ab', 'alles in Ordnung']] as const) mustNotCover(stock, options, `${from} → ${to}`, (side) => reword(side, (x) => x.replace(from, to)))
    mustNotCover(stock, options, 'anderer Betrag auf der Karte', (side) => reword(side, (x) => x.replace('Wohnung 450,00', 'Wohnung 500,00')))
    // Ohne Hinweis im Rechenweg; ohne Kürzung bliebe daneben nichts Geändertes übrig, an dem es auffiele.
    if (booked > 0) mustNotCover(stock, options, 'Hinweis nur an der Karte', (side) => {
      const item = list((side[sheet] as Loose).expenses, 'items')[0] ?? assert.fail('Position fehlt')
      item.steps = list(item, 'steps').filter((x) => !String(x.value).includes('dort galt eine andere Quote'))
    })
  }
})

test('Andere Quote im Jahr der Kosten, zwei Wohnungen (#1604): Jede Karte nennt ihre Summen; die der anderen, die falsche Richtung und ein fehlender Satz sind nicht gedeckt', () => {
  const sheet = 'steuer/objekt-1/2027'
  const options: CompareOptions = { asOf: '2029-06-30', year: 2027 }
  for (const stock of [lateRaisedTwo(), lateRaisedTwo(-1)]) {
    const cards = (side: Outputs): Loose[] => list((side[sheet] as Loose).cheapRent, 'units')
    const notesOf = (u: Loose | undefined): string[] => (Array.isArray(u?.notes) ? u.notes.map(String) : [])
    assert.deepEqual(cards(currentOutputs(stock, options)).map((u) => notesOf(u).filter((x) => x.includes('dort galt eine andere Quote')).length), [1, 1])
    for (const i of [0, 1]) {
      const change = (what: string, to: (text: string) => string): void => mustNotCover(stock, options, `${what}, Karte ${i}`, (side) => { const u = cards(side)[i] ?? assert.fail('Karte fehlt'); u.notes = notesOf(u).map(to) })
      change('Betrag', (x) => x.replace(/(Wohnung -?)(\d)/, (_, a: string, b: string) => `${a}${Number(b) + 1}`))
      change('gebucht', (x) => x.replace(/statt (-?\S+) € unent/, 'statt 99,99 € unent'))
      change('Richtung', (x) => (x.includes('womöglich') ? x.replace(' Sie ziehen womöglich zu viel ab.', '') : x.replace(' Bitte', ' Sie ziehen womöglich zu viel ab. Bitte')))
      change('Position', (x) => x.replace('„Grundsteuer“', '„Müll“'))
      mustNotCover(stock, options, `kein Satz, Karte ${i}`, (side) => { delete (cards(side)[i] ?? {}).notes })
      mustNotCover(stock, options, `Satz der anderen Karte ${i}`, (side) => { const all = cards(side); const u = all[i] ?? assert.fail('Karte fehlt'); u.notes = notesOf(all[1 - i]) })
    }
  }
})

test('Vergleich nach Wohnfläche bei eigener Heizperiode (#1603): auch ohne anderen privaten Teil gedeckt, 1 € daneben und die ganze Heizperiode nicht', () => {
  const options: CompareOptions = { year: 2027 }
  // E ab Oktober 2027 selbst genutzt, nach dem Ende der Heizperiode: nach Fläche 0 €. Ab April sind es 183 von 365 Tagen: 600 × 183/365 = 300,82 €.
  for (const [stock, cents] of [[ownAfterHeatingPeriod(), 0], [ownAfterHeatingPeriod('2027-04-01'), 30082]] as const) {
    const item = (side: Outputs): Loose => list((side['steuer/objekt-1/2027'] as Loose).expenses, 'items')[0] ?? assert.fail('Position fehlt')
    assert.equal(item(currentOutputs(stock, options)).areaPrivateCents, cents)
    mustNotCover(stock, options, '1 € daneben', (side) => { item(side).areaPrivateCents = cents + 100 })
    mustNotCover(stock, options, 'die ganze Heizperiode', (side) => { item(side).areaPrivateCents = 60000 })
  }
})

test('Nach dem Verkauf bezahlt, die Wohnung zuletzt selbst genutzt (#1604): Die neue Karte und die Kürzung sind gedeckt, falsche Werte nicht', () => {
  const sheet = 'steuer/objekt-1/2028'
  const options: CompareOptions = { asOf: '2029-06-30', year: 2028 }
  for (const [stock, cut] of [[movedInBeforeSale(), 17601], [movedInBeforeSale({ category: 'Nicht umlagefähig' }), 18169], [movedInBeforeSale({ period: '2026-01' }), 46500]] as const) {
    const report = currentOutputs(stock, options)[sheet] as Loose
    assert.equal(list(report.expenses, 'items')[0]?.gratuitousCents, cut)
    const card = (side: Outputs): Loose => list((side[sheet] as Loose).cheapRent, 'units')[0] ?? assert.fail('Karte fehlt')
    mustNotCover(stock, options, 'Quote', (side) => { const t = list(card(side), 'tenancies')[0] ?? assert.fail('Mieter fehlt'); t.quotePercent = Number(t.quotePercent) + 1 })
    mustNotCover(stock, options, 'Umlagen', (side) => { const t = list(card(side), 'tenancies')[0] ?? assert.fail('Mieter fehlt'); t.baseRentCents = Number(t.baseRentCents) + 5000 })
    mustNotCover(stock, options, 'Betrag der Karte', (side) => { card(side).gratuitousCents = cut + 100 })
    mustNotCover(stock, options, 'gar keine Karte', (side) => { ((side[sheet] as Loose).cheapRent as Loose).units = [] })
  }
})

test('Ausgleich für den Betriebsstrom und Umlagen weniger Tage: Sollwerte von Hand, ein anderer Betrag ist nicht gedeckt', () => {
  const power = branchCase('Kauf und Verkauf', 350)
  const sheet = 'steuer/objekt-1/2026'
  const balance = list((currentOutputs(power.stock, power.options)[sheet] as Loose).expenses, 'items').find((x) => String(x.costItemId).startsWith('operating-power-balance:')) ?? assert.fail('kein Ausgleich')
  assert.deepEqual([balance.amountCents, balance.privateCents], [-2386, 2193])
  for (const cents of [100, -100, 500, -500]) mustNotCover(power.stock, power.options, `${cents} Cent am Ausgleich`, (now) => shiftPrivate(now, sheet, String(balance.costItemId), cents))
  // Kauf am 09.02.2027, t1 zieht am 12.02. aus: vier Tage in der Besitzzeit. Umlagen im Jahr 151,72 €, davon (4/28) / (1 + 12/28) = 15,17 €; nach Tagen (4/43) waren es 14,11 €.
  const few = branchCase(SPREAD_REST, 183)
  const row = (now: Outputs): Loose => list(list((now['steuer/objekt-1/2027'] as Loose).cheapRent, 'units')[1], 'tenancies')[0] ?? assert.fail('t1 fehlt')
  assert.equal(row(currentOutputs(few.stock, few.options)).chargesCents, 1517)
  // Umlagen, Summe und Quote zugleich, damit nur die Umlagen selbst falsch sind.
  for (const cents of [20, -20, 100, -100]) mustNotCover(few.stock, few.options, `${cents} Cent Umlagen`, (now) => {
    const t = row(now)
    t.chargesCents = numberOf(t, 'chargesCents') + cents
    t.entgeltCents = numberOf(t, 'entgeltCents') + cents
    t.quotePercent = Math.floor((numberOf(t, 'entgeltCents') / numberOf(t, 'comparisonCents')) * 10000) / 100
  })
})

test('Anlage V nach dem langen Lauf: private Teile und Kürzungen von Hand, 1 € daneben ist nicht gedeckt', () => {
  const items = (made: CompareCase, year: number): Loose[] => list((currentOutputs(made.stock, made.options)[`steuer/objekt-1/${year}`] as Loose).expenses, 'items')
  const privateOf = (made: CompareCase, year: number, id: string): unknown => items(made, year).find((x) => x.costItemId === id)?.privateCents
  const off = (made: CompareCase, year: number, id: string): void => { for (const cents of [100, -100]) mustNotCover(made.stock, made.options, `${cents} Cent an ${id}`, (now) => shiftPrivate(now, `steuer/objekt-1/${year}`, id, cents)) }
  // Rumpf Januar bis April 2026. Besitz bis Ende März, 3 von 5 Personen selbst: 881,91 × 3/5 = 529,15 € (gerundet aus dem Eigenanteil 529,14 €).
  const sold = namedCase(RANDOM, 578)
  const soldItem = items(sold, 2026).find((x) => x.amountCents === 88191) ?? assert.fail('881,91 € fehlen')
  assert.equal(soldItem.privateCents, 52914)
  off(sold, 2026, String(soldItem.costItemId))
  // Rumpf, W2 mit 73 von 232 m² außerhalb: 761,63 × 159/232 × 3/5 = 313,19 €.
  const short = namedCase(RANDOM, 1034)
  const shortItem = items(short, 2026).find((x) => x.amountCents === 76163) ?? assert.fail('761,63 € fehlen')
  assert.equal(shortItem.privateCents, 31319)
  off(short, 2026, String(shortItem.costItemId))
  // Nur der Hauptzähler misst: Alles geht an die bewohnten Tage, und das sind hier nur selbst genutzte.
  for (const [seed, year, water, chosen] of [[1469, 2028, -20000, 50000], [1668, 2027, 36500, 50000]] as const) {
    const made = branchCase(MISSING, seed)
    assert.deepEqual([privateOf(made, year, 'wasser'), privateOf(made, year, 'auswahl')], [water, chosen])
    off(made, year, 'wasser')
    off(made, year, 'auswahl')
  }
  // Der Zähler der Wohnung zeigt 28 von 31 m³, das eigene Zimmer hat 77 von 158 m² und ist 213 Tage selbst genutzt: 500 × 28/31 × 77/158 × 213/365 = 128,44 €.
  const room = branchCase(MISSING, 978)
  assert.equal(privateOf(room, 2027, 'auswahl'), 12844)
  off(room, 2027, 'auswahl')
  off(room, 2027, 'wasser')
  // u0 (73 m²) ist 179 Tage vermietet und 155 selbst genutzt, u1 (66 m²) ganz: 35.405 von 48.472 Quadratmetertagen, 500 € × 73,04 % = 365,21 €.
  // Beim Wasser misst u2 dazu 27 von 142 m³, 64 von 365 Tagen selbst genutzt: 365 € × (115 × 73,04 % + 4,73) / 142 = 228,08 €.
  const chosen = branchCase(MISSING, 2287)
  assert.deepEqual([privateOf(chosen, 2026, 'wasser'), privateOf(chosen, 2026, 'auswahl')], [22808, 36521])
  // u0 (75 m²) ist 15 Tage außerhalb bewohnt und 301 selbst genutzt, u1 (39 m²) ganz: 36.810 von 37.935, 500 € × 97,03 % = 485,17 €.
  const outside = branchCase(MISSING, 2102)
  assert.deepEqual([privateOf(outside, 2026, 'wasser'), privateOf(outside, 2026, 'auswahl')], [-19407, 48517])
  // u0 ohne Fläche zählt mit den 67 m² von u1 (#1613): Sein Warmwasserzähler misst 73 von 185 m³, vom Rest gehören 365 + 114 von 610 bewohnten Tagen
  // dem Vermieter. (73 + 112 × 479/610) / 185 = 87,00 %, von 1.000 € also 869,99 €.
  const noArea = branchCase(MISSING, 1867)
  assert.deepEqual([privateOf(noArea, 2026, 'wasser'), privateOf(noArea, 2026, 'auswahl')], [86999, 43499])
  for (const id of ['wasser', 'auswahl']) off(noArea, 2026, id)
  // Nur der Zähler der Wohnung misst, das eigene Zimmer hat 90 von 126 m²: 500 € × 90/126 = 357,14 €.
  const alone = branchCase(MISSING, 1931)
  assert.equal(privateOf(alone, 2025, 'auswahl'), 35714)
  for (const [made, year] of [[chosen, 2026], [outside, 2026], [alone, 2025]] as const) for (const id of ['wasser', 'auswahl']) off(made, year, id)
  // Abzug 132,32 € × 120/289 (Heizkosten 2024 nach Fläche) − 149,86 € × 844,57/2.496,90 (Heizkosten 2026) = 4,25 €.
  const power = branchCase(PURCHASE, 2024)
  assert.equal(privateOf(power, 2026, 'operating-power-balance:2026'), 425)
  off(power, 2026, 'operating-power-balance:2026')
  // W2 (72 von 274 m²) trägt vom nicht umgelegten Rest (71 % von 1.796,51 €) 335,17 €, davon 51,2 % unentgeltlich: 171,62 €.
  const caretaker = branchCase(CARETAKER, 2526)
  assert.equal(items(caretaker, 2026).find((x) => x.costItemId === 'vereinbart')?.gratuitousCents, 17162)
  for (const { costItemId } of items(caretaker, 2026)) for (const cents of [100, -100]) mustNotCover(caretaker.stock, caretaker.options, `${cents} Cent Kürzung an ${costItemId}`, (now) => shiftCut(now, 'steuer/objekt-1/2026', String(costItemId), cents))
  const spread = branchCase(SPREAD_REST, 1368)
  for (const { costItemId } of items(spread, 2027)) for (const cents of [100, -100]) mustNotCover(spread.stock, spread.options, `${cents} Cent Kürzung an ${costItemId}`, (now) => shiftCut(now, 'steuer/objekt-1/2027', String(costItemId), cents))
})

test('Hälftige Teilung nach § 5a, Lohnanteile, Übersicht und Nutzungswechsel aus dem langen Lauf: ein anderer Wert ist nicht gedeckt', () => {
  // Netzentgelte 111,97 € und Biobrennstoff 38,425 € ergeben 150,395 €, also 150,40 €; der Cent geht an einen Mieter.
  const half = branchCase(HALF_SPLIT, 1519)
  const settlement = (now: Outputs): Loose => now['abrechnung/objekt-1/2028-05'] as Loose
  const relief = (now: Outputs, i: number): Loose => list(list(settlement(now), 'statements')[i], 'rows').find((r) => r.kind === 'gmodgRelief') ?? assert.fail('kein Abzug')
  assert.deepEqual([0, 1, 2].map((i) => relief(currentOutputs(half.stock, half.options), i).shareCents), [-6641, -5091, -3308])
  for (const cents of [1, -1, 100, -100]) for (const i of [0, 1, 2]) mustNotCover(half.stock, half.options, `${cents} Cent am Abzug des Mieters ${i + 1}`, (now) => { const row = relief(now, i); row.shareCents = numberOf(row, 'shareCents') + cents })
  // Zwei Zeilen tauschen Lohnanteile: Die Summe stimmt weiter, die Zeilen nicht.
  const labor = distributionCase(1127)
  const linesOf = (now: Outputs, id: string): Loose[] => list(records(now['rohwerte/objekt-1/2019-01']).find((x) => x.costItemId === id), 'lines')
  for (const id of ['nv-verbrauch', 'nv-anteile']) for (const field of ['laborCents', 'cents']) for (const cents of [1, 100]) mustNotCover(labor.stock, labor.options, `${cents} Cent ${field} an ${id}`, (now) => {
    const [a, b] = [linesOf(now, id).find((l) => l.recipient === 't0-u0'), linesOf(now, id).find((l) => l.recipient === 'vacancy')]
    if (!a || !b) assert.fail('Zeile fehlt')
    a[field] = numberOf(a, field) + cents
    b[field] = numberOf(b, field) - cents
  })
  mustNotCover(labor.stock, labor.options, '1 € am genauen Wert', (now) => { const l = linesOf(now, 'verbrauch-rest')[0] ?? assert.fail('Zeile fehlt'); l.exact = numberOf(l, 'exact') + 100 })
  // Zwischen beiden Zählern steht die Wohnung leer, es fehlt nichts. Wohnt dort jemand, darf die Lücke vom 01.01. bis 30.01. nicht verschwinden.
  const swapped = branchCase(MISSING, 1334)
  const lived = structuredClone(swapped.stock)
  for (const t of records(lived.tenancies)) if (t.id === 't1-0') t.start = '2020-01-01'
  mustNotCover(lived, swapped.options, 'Lücke verschwiegen', (now) => { const row = records(now['verbrauch/objekt-1/2028-01']).find((r) => r.meterId === 'z1-alt') ?? assert.fail('z1-alt fehlt'); assert.deepEqual(row.periodGap, { from: '2028-01-01', to: '2028-01-30' }); row.periodGap = null; row.periodCovered = true })
  const bought = branchCase(PURCHASE, 1242)
  mustNotCover(bought.stock, bought.options, 'leere Liste der Nutzungswechsel', (now) => { const sheet = now['steuer/objekt-1/2026'] as Loose; assert.deepEqual(sheet.usageChangedUnits, ['Kammer ohne Fläche']); sheet.usageChangedUnits = [] })
  const far = namedCase('nur nach Fläche verteilt, ferne Ablesung', 2417)
  for (const cents of [1, -1, 100, -100]) mustNotCover(far.stock, far.options, `${cents} Cent am CO₂-Abzug von D`, (now) => { const row = list(list(now['abrechnung/objekt-1/2026-01'], 'statements')[4], 'rows').find((r) => r.costItemId === 'co2:hp:2026-01') ?? assert.fail('kein Abzug'); row.shareCents = numberOf(row, 'shareCents') + cents })
  const euro = namedCase('Vorschlag im Rumpf mit einer Rechnung über die Heizperiode hinaus', 2415)
  for (const cents of [200, -100]) mustNotCover(euro.stock, euro.options, `${cents} Cent am Vorschlag`, (now) => { const st = list(now['abrechnung/objekt-1/anlage:hp/2025-05'], 'statements')[0] ?? assert.fail('keine Abrechnung'); st.suggestedMonthlyCents = numberOf(st, 'suggestedMonthlyCents') + cents })
  // Das eigene Zimmer hat 63 von 134 m² und ist 278 Tage selbst genutzt: 500 € × 63/134 × 278/365 = 179,04 €.
  const room = branchCase(MISSING, 3183)
  assert.equal(list((currentOutputs(room.stock, room.options)['steuer/objekt-1/2027'] as Loose).expenses, 'items').find((x) => x.costItemId === 'auswahl')?.privateCents, 17904)
  for (const cents of [100, -100]) mustNotCover(room.stock, room.options, `${cents} Cent am Zimmer`, (now) => shiftPrivate(now, 'steuer/objekt-1/2027', 'auswahl', cents))
  const boiler = branchCase(MISSING, 3268)
  mustNotCover(boiler.stock, boiler.options, 'andere Zahl im Hinweis', (now) => { const n = list(now['abrechnung/objekt-1/2027-01'], 'notices').find((x) => x.code === 'meter.main-gap') ?? assert.fail('kein Hinweis'); n.text = String(n.text).replace('143', '144') })
})

test('Vorwegabzug, Umbau und Kauf, die Personenzahl der eigenen Wohnung fehlt (#1590): Sollwert von Hand, 1 € daneben und der Betrag vor der Änderung sind nicht gedeckt', () => {
  // 1.648 € nach Personen, 50 % Vorwegabzug. Besitz ab 01.06.2024, 214 Tage, davon 122 mit Laden. Laden 824 € × 122/214 = 469,76 €, Wohnseite 824 €, beide auf 1.648 € gebracht:
  // 1.648 € × 824/1.293,76 = 1.049,62 € privat. Die verbilligte Wohnung liegt auf der Wohnseite, also ist nichts zu kürzen.
  const made = branchCase(REBUILT, 45)
  const sheet = 'steuer/objekt-1/2024'
  const item = list((currentOutputs(made.stock, made.options)[sheet] as Loose).expenses, 'items').find((x) => x.costItemId === 'personen') ?? assert.fail('personen fehlt')
  assert.deepEqual([item.privateCents, item.gratuitousCents], [104962, undefined])
  for (const cents of [100, -100, 104962 - 82400]) mustNotCover(made.stock, made.options, `${cents} Cent weniger privat`, (now) => shiftPrivate(now, sheet, 'personen', cents))
})

test('Fehlende Fläche, Zimmer neben anderen Zählern und Boiler aus dem langen Lauf: ein anderer Betrag ist nicht gedeckt', () => {
  const privateOf = (c: CompareCase, year: number, id: string): unknown => list((currentOutputs(c.stock, c.options)[`steuer/objekt-1/${year}`] as Loose).expenses, 'items').find((x) => x.costItemId === id)?.privateCents
  for (const [seed, year, id, cents] of [
    // Alles gehört dem Vermieter, eine der beiden Einheiten hat keine Fläche: 1.000 € × 90/90.
    [2471, 2025, 'wasser', 100000],
    // U0 ohne Fläche zählt mit 41 m² (#1609), U1 mit 30 m² ist an 5 Tagen vermietet: 365 € × (41 + 52 + 30 × 360/365)/123.
    [2688, 2027, 'wasser', 36378],
    // Eigenanteil der Abrechnung 43,36 € und das Zimmer daneben: 236,20 € × 313/365 Tage = 202,55 €.
    [2051, 2025, 'auswahl', 24591],
    // Halb so teuer wie „wasser“ mit 196,95 € privat, nach demselben Zähler.
    [5679, 2028, 'auswahl', 9847],
    [10336, 2025, 'auswahl', 41732],
    // Beide Zimmer sind eigene, eines ohne Fläche: der ganze Verbrauch der Wohnung, 32,89 von 200 € wie bei „wasser“ in 0.29.0.
    [10130, 2024, 'auswahl', 8224],
    [1264, 2028, 'wasser', null],
  ] as const) {
    const found = branchCase(MISSING, seed)
    if (cents !== null) assert.equal(privateOf(found, year, id), cents, `Startwert ${seed}`)
    for (const shift of [100, -100]) {
      if (cents === 100000 && shift === 100) continue
      mustNotCover(found.stock, found.options, `${shift} Cent an ${id}, Startwert ${seed}`, (now) => shiftPrivate(now, `steuer/objekt-1/${year}`, id, shift))
    }
  }
  const boiler = branchCase(MISSING, 4175)
  // Der Mieter zahlt, was seine Zähler messen: 78 von 169,56 m³ für das Jahr, davon ab dem Nutzungswechsel sein Teil.
  const rows = (now: Outputs): Loose[] => list(list(now['abrechnung/objekt-1/2024-01'], 'statements')[0], 'rows')
  assert.deepEqual(rows(currentOutputs(boiler.stock, boiler.options)).map((r) => r.shareCents), [-3666, 9165])
  for (const shift of [100, -100]) mustNotCover(boiler.stock, boiler.options, `${shift} Cent beim Mieter`, (now) => { const row = rows(now)[1] ?? assert.fail('Zeile fehlt'); row.shareCents = numberOf(row, 'shareCents') + shift })
  const cent = namedCase('nur nach Fläche verteilt, ferne Ablesung', 4501)
  for (const shift of [1, -1, 100]) mustNotCover(cent.stock, cent.options, `${shift} Cent bei Mieter B`, (now) => { const row = list(list(now['abrechnung/objekt-1/2024-01'], 'statements')[3], 'rows')[2] ?? assert.fail('Zeile fehlt'); row.shareCents = numberOf(row, 'shareCents') + shift })
  const power = namedCase('Zählerwechsel am selben Tag, richtig eingetragen', 5093)
  for (const shift of [100, -100]) mustNotCover(power.stock, power.options, `${shift} Cent am Ausgleich`, (now) => shiftPrivate(now, 'steuer/objekt-1/2027', 'operating-power-balance:2027', shift))
  for (const name of [RANDOM, 'Kauf und Verkauf']) {
    const linked = namedCase(name, 7078)
    for (const shift of [100, -100]) mustNotCover(linked.stock, linked.options, `${name}: ${shift} Cent am Ausgleich`, (now) => shiftPrivate(now, 'steuer/objekt-1/2028', 'operating-power-balance:2028', shift))
  }
  // Mieter 6 trägt 348,28 € nicht: Dieser Hinweis darf nicht fehlen.
  const agreed = namedCase('Verteilung', 6728)
  mustNotCover(agreed.stock, agreed.options, 'Hinweis mit Betrag fehlt', (now) => { const s = now['abrechnung/objekt-1/2026-09'] as Loose; const all = list(s, 'notices'); s.notices = all.filter((x) => !(x.code === 'allocation.not-agreed' && isRecord(x.subject) && x.subject.id === 't6-u5')); assert.equal(list(s, 'notices').length, all.length - 1) })
  // Dieselbe Verschiebung an der Zeile und an der Summe des Vermieters, damit sie aufgeht: Der Rechner gibt ihm 390,00 € und nicht 391,00 €.
  const zero = namedCase('Verteilung', 7749)
  for (const shift of [100, -100]) mustNotCover(zero.stock, zero.options, `${shift} Cent beim Vermieter`, (now) => {
    const s = now['abrechnung/objekt-1/2022-10'] as Loose
    const landlord = isRecord(s.landlord) ? s.landlord : assert.fail('keine Seite des Vermieters')
    const row = list(landlord, 'rows').find((x) => x.costItemId === 'nv-flaeche') ?? assert.fail('nv-flaeche fehlt')
    const part = list(row, 'landlordParts')[0] ?? assert.fail('keine Gründe')
    for (const [x, key] of [[row, 'shareCents'], [part, 'cents'], [landlord, 'totalCents']] as const) x[key] = Number(x[key]) + shift
  })
  const apart = namedCase(RANDOM, 9811)
  for (const shift of [100, -100]) mustNotCover(apart.stock, apart.options, `${shift} Cent Kürzung neben getrennter Heizung`, (now) => shiftCut(now, 'steuer/objekt-1/2027', 'ww2027-01', shift))
  // Dem gekürzten Mieter fehlt die Personenzahl (#1617): 6133: 524,53 € × 96/256 m² × 32,88 % = 64,67 €. 6721: 28,01 € neben dem Eigenanteil, nach Fläche und Tagen
  // an W0 (90 m², 243 Tage) und W1 (51 m²): 14,93 € + 12,72 €. In 0.29.0 waren es 28,01 €.
  // 5216: Neben 525,95 € Eigenanteil bleiben 175,32 € von 701,27 €, weniger als 74/254 m², also × 99,63 % = 174,67 €, mit der ungerundeten Quote 174,68 €.
  // 5563: 1.965,63 € × 169/411 m² × 71,83 % = 580,58 €; von den übrigen 1.157,39 € je Person ein Sechstel: 192,89 € × 78,53 % + 771,59 € × 58,29 %.
  for (const [seed, sheet, id, cents, label] of [[216, 'steuer/objekt-1/2024', 'hs2024-01', 52509, RANDOM], [6133, 'steuer/objekt-1/2024', 'ww2024-01', 6467, RANDOM], [6721, 'steuer/objekt-1/2025', 'ww2025-01', 2765, RANDOM],
    [5216, 'steuer/objekt-1/2024', 'ww2024-01', 17468, RANDOM], [5563, 'steuer/objekt-1/2027', 'muell', 118182, SHOPS_SOLD]] as const) {
    const unasked = namedCase(label, seed)
    assert.equal(list((currentOutputs(unasked.stock, unasked.options)[sheet] as Loose).expenses, 'items').find((x) => x.costItemId === id)?.gratuitousCents, cents)
    for (const shift of [100, -100]) mustNotCover(unasked.stock, unasked.options, `${seed}: ${shift} Cent Kürzung ohne Personenzahl`, (now) => shiftCut(now, sheet, id, shift))
  }
  // Mit Vorwegabzug: G1 trägt bis zum Umbau zur Gewerbeeinheit nach Fläche der Wohnseite.
  const rebuilt = namedCase(SHOPS_SOLD, 1318)
  for (const id of ['muell', 'wasser']) for (const shift of [100, -100]) mustNotCover(rebuilt.stock, rebuilt.options, `${shift} Cent Kürzung an ${id} mit Umbau`, (now) => shiftCut(now, 'steuer/objekt-1/2027', id, shift))
  const rest = branchCase(SPREAD_REST, 11715)
  for (const shift of [100, -100]) mustNotCover(rest.stock, rest.options, `${shift} Cent Kürzung neben dem Rest`, (now) => shiftCut(now, 'steuer/objekt-1/2024', 'rest-units', shift))
  // Niemand hat Personen: 884,15 € × 45/203 m² × (1 − 0,3469) = 128,00 € unentgeltlich.
  const nobody = namedCase(RANDOM, 6320)
  assert.equal(list((currentOutputs(nobody.stock, nobody.options)['steuer/objekt-1/2026'] as Loose).expenses, 'items').find((x) => x.costItemId === 'ww2026-01')?.gratuitousCents, 12800)
  for (const shift of [100, -100]) mustNotCover(nobody.stock, nobody.options, `${shift} Cent Kürzung am Wasser`, (now) => shiftCut(now, 'steuer/objekt-1/2026', 'ww2026-01', shift))
  const sold = namedCase(RANDOM, 4995)
  for (const id of ['ww2027-01', 'gas2027-10']) for (const shift of [100, -100]) mustNotCover(sold.stock, sold.options, `${shift} Cent an ${id}`, (now) => shiftPrivate(now, 'steuer/objekt-1/2027', id, shift))
})
