// Die Kostenarten stehen an drei Stellen: in der Oberfläche (CATEGORIES, client/src/types.ts), im
// Schema der KI-Auswertung (extract.ts) und in der Zuordnung zur Anlage V (calc.ts). Liefen sie
// auseinander, schlüge die KI eine Kostenart vor, die die Oberfläche nicht kennt, oder eine
// Kostenart landete in der Steuerübersicht unter „Sonstige Werbungskosten“, ohne dass es jemand
// bemerkt. Dieser Test hält sie zusammen; aufgefallen ist die Lücke beim Hinzufügen von
import { GEWERBE_ONLY_CATEGORY, GEWERBE_ONLY_HINT } from '../../shared/categories.ts'
// „Heizung und Warmwasser“ (#93).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORIES, NOT_ALLOCABLE as CLIENT_NOT_ALLOCABLE, matchCategory } from '../../client/src/types.ts'
import { ANLAGE_V_GROUP, ANLAGE_V_GROUP_ORDER, HEATING_CATEGORY, NOT_ALLOCABLE_CATEGORIES, RESERVE_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY, isNotAllocable, looksLikeReserveContribution } from '../src/calc.ts'
import { EXTRACT_CATEGORIES } from '../src/extract.ts'
import { GENERAL_POWER_CATEGORY } from '../../shared/operatingPower.ts'

const sorted = (list: Iterable<string>) => [...list].sort()

test('die Kostenarten sind in Oberfläche, KI-Schema und Anlage V dieselben', () => {
  // #316: „nur Gewerbe laut Vertrag“ wählt nur der Vermieter; ein Beleg sagt nicht, was der Vertrag umlegt, und die KI soll
  // eine Verwaltungsrechnung weiter als nicht umlagefähig lesen.
  assert.deepEqual(sorted(EXTRACT_CATEGORIES), sorted(CATEGORIES.filter((c) => c !== GEWERBE_ONLY_CATEGORY)), 'KI-Schema')
  assert.deepEqual(sorted(Object.keys(ANLAGE_V_GROUP)), sorted(CATEGORIES), 'Anlage V')
})

test('die Heizkostenart gibt es überall (#93)', () => {
  assert.ok(CATEGORIES.includes(HEATING_CATEGORY))
})

test('die Erhaltungsrücklage ist eine eigene Kostenart und nicht umlagefähig, überall (#143)', () => {
  assert.ok(CATEGORIES.includes(RESERVE_CATEGORY))
  // Dieselbe Menge der nicht umlagefähigen Kostenarten in Oberfläche und Berechnung: Sonst
  // zeigte die Oberfläche „Vermieter“, während die Berechnung umlegt, oder umgekehrt.
  assert.deepEqual(sorted(CLIENT_NOT_ALLOCABLE), sorted(NOT_ALLOCABLE_CATEGORIES))
  assert.ok(isNotAllocable(RESERVE_CATEGORY) && isNotAllocable('Nicht umlagefähig'))
  assert.equal(isNotAllocable('Grundsteuer'), false)
  // Keine Gruppe der Werbungskosten (BFH IX R 19/24): erst bei Verwendung abziehbar.
  assert.equal(ANLAGE_V_GROUP[RESERVE_CATEGORY], null)
  // Die KI ordnet die Rücklage der eigenen Kostenart zu und nicht über „Instandhaltung“ der
  // allgemeinen nicht umlagefähigen.
  assert.equal(matchCategory('Instandhaltungsrücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Zuführung Erhaltungsrücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Instandhaltung Treppenhaus'), 'Nicht umlagefähig')
  // Durchsicht: Eine Entnahme ist keine Zuführung.
  assert.notEqual(matchCategory('Entnahme aus der Instandhaltungsrücklage'), RESERVE_CATEGORY)
  assert.notEqual(matchCategory('Dachreparatur aus der Rücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Zuführung zur Rücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Zuführung zur Rücklage aus dem Hausgeld'), RESERVE_CATEGORY)
  // Zweite Browserabnahme, seit #96 mit eigener Kostenart: Eine Entnahme aus der Rücklage ist eine bezahlte
  // Erhaltungsmaßnahme, also nicht umlagefähig (und Werbungskosten), nicht „Sonstige Betriebskosten“.
  assert.equal(matchCategory('Entnahme aus der Erhaltungsrücklage'), RESERVE_WITHDRAWAL_CATEGORY)
  assert.equal(matchCategory('Dachreparatur aus der Rücklage'), RESERVE_WITHDRAWAL_CATEGORY)
  for (const text of ['Entnahme aus der Instandhaltungsrücklage', 'Dachreparatur aus der Rücklage', 'Zuführung zur Rücklage', 'Instandhaltungsrücklage', 'Zuführung zur Rücklage aus dem Hausgeld']) {
    assert.equal(matchCategory(text) === RESERVE_CATEGORY, looksLikeReserveContribution(text), text)
  }
})

// #96 PR 1 (A1, A2): Die Entnahme aus der Erhaltungsrücklage ist eine eigene Kostenart, nicht umlagefähig und steuerlich
// Erhaltungsaufwand (Anlage V 2025, Zeilen 55/56 „einschließlich Entnahmen aus der Erhaltungsrücklage“).
test('die Entnahme aus der Erhaltungsrücklage ist eine eigene Kostenart, in allen drei Listen (#96)', () => {
  assert.equal(RESERVE_WITHDRAWAL_CATEGORY, 'Entnahme Erhaltungsrücklage')
  assert.ok(CATEGORIES.includes(RESERVE_WITHDRAWAL_CATEGORY), 'Oberfläche')
  assert.ok(EXTRACT_CATEGORIES.includes(RESERVE_WITHDRAWAL_CATEGORY), 'KI-Schema')
  assert.equal(ANLAGE_V_GROUP[RESERVE_WITHDRAWAL_CATEGORY], 'Erhaltungsaufwand', 'Anlage V')
  assert.ok(isNotAllocable(RESERVE_WITHDRAWAL_CATEGORY))
  assert.ok(CLIENT_NOT_ALLOCABLE.includes(RESERVE_WITHDRAWAL_CATEGORY))
  // Eine neue Gruppe vor „Verwaltung & Instandhaltung“; diese bleibt, wie sie ist (ihr Name steht in den Prüfsummen).
  assert.deepEqual(ANLAGE_V_GROUP_ORDER, ['Grundsteuer & öffentliche Abgaben', 'Laufende Betriebskosten', 'Versicherungen', 'Erhaltungsaufwand', 'Verwaltung & Instandhaltung', 'Sonstige Werbungskosten'])
  assert.equal(ANLAGE_V_GROUP['Nicht umlagefähig'], 'Verwaltung & Instandhaltung')
  assert.equal(matchCategory('Entnahme aus Erhaltungsrücklage Dachreparatur'), RESERVE_WITHDRAWAL_CATEGORY)
  assert.equal(matchCategory('Fassadenanstrich, aus der Rücklage bezahlt'), RESERVE_WITHDRAWAL_CATEGORY)
  assert.equal(matchCategory('Entnahme Erhaltungsrücklage'), RESERVE_WITHDRAWAL_CATEGORY)
  // Die Regel der Zuführung bleibt wortgleich.
  assert.equal(matchCategory('Instandhaltungsrücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Zuführung zur Rücklage aus dem Hausgeld'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Reparatur Dachrinne'), 'Nicht umlagefähig')
})

test('Betriebsstrom: die Kostenart des Abzugs steht in der Liste der Kostenarten (Heizung PR 15)', () => {
  assert.ok(CATEGORIES.some((c) => c === GENERAL_POWER_CATEGORY))
})

test('#316 Kostenart „Sonstige, nur Gewerbe laut Vertrag“: in der Liste, umlagefähig, Hilfe nennt Vertrag und Verwaltung', () => {
  assert.ok(CATEGORIES.includes(GEWERBE_ONLY_CATEGORY))
  assert.equal(isNotAllocable(GEWERBE_ONLY_CATEGORY), false)
  assert.match(GEWERBE_ONLY_HINT, /nach Ihrem Vertrag/)
  assert.match(GEWERBE_ONLY_HINT, /Verwaltung/)
  assert.match(GEWERBE_ONLY_HINT, /§ 578 BGB/)
  assert.match(GEWERBE_ONLY_HINT, /BGH XII ZR 22\/07 Rn\. 16/)
})

// Finanzierungskosten sind keine Betriebskosten (§ 1 Abs. 1, § 2 BetrKV), Verwaltung und Instandsetzung nimmt § 1 Abs. 2 aus.
test('Finanzierungskosten sind nicht umlagefähig, auch neben dem Namen einer umlagefähigen Kostenart', () => {
  for (const text of [
    'Schuldzinsen', 'Darlehenszinsen', 'Darlehnszinsen 2025', 'Zinsen Darlehen', 'Zinsen', 'Zinsen 2025', 'Zinsen Sparkasse', 'Bereitstellungszinsen', 'Sollzinsen',
    'Hypothekenzinsen', 'Kreditrate', 'Kredit-Rate', 'Rate Immobilienkredit', 'Kreditzinsen', 'Darlehen', 'Darlehensrate', 'Baufinanzierung', 'Finanzierungskosten',
    'Tilgung', 'Sondertilgung', 'Zins und Tilgung', 'Annuität', 'Annuitaet', 'Annuitätendarlehen', 'Vorfälligkeitsentschädigung',
    'Kontoführung', 'Kontoführungsgebühren', 'Kontofuehrung', 'Bankgebühren', 'Bankgebuehren',
    'Darlehenszinsen Heizung', 'Zinsen für die neue Heizung', 'Kredit Aufzug', 'Restschuldversicherung', 'Darlehen Müller', 'Kontokorrentzinsen',
  ]) assert.equal(matchCategory(text), 'Nicht umlagefähig', text)
})

test('keine falschen Treffer der Finanzierung: die Kostenart des Belegs bleibt', () => {
  for (const [text, expected] of [
    ['Abwassergebühren inkl. Verzugszinsen', 'Wasser/Abwasser'],
    ['Verzugszinsen Wasserversorger', 'Wasser/Abwasser'],
    ['Abfallgebühren und Zinsen', 'Müllabfuhr'],
    ['Heizöl, Zinsen für Zahlungsziel', 'Heizung und Warmwasser'],
    ['Gebäudeversicherung Ratenzahlung', 'Sach- und Haftpflichtversicherung'],
    ['Ratenzahlungszuschlag Haftpflicht', 'Sach- und Haftpflichtversicherung'],
    ['Grundsteuer 1. Rate', 'Grundsteuer'],
    ['Heizöl, bezahlt mit Kreditkarte', 'Heizung und Warmwasser'],
    ['Wasser Kreditor 4711', 'Wasser/Abwasser'],
    ['Gartenpflege Kreditinstitut Musterstadt', 'Gartenpflege'],
    ['Hausmeister, Konto Spar- und Darlehnskasse', 'Hauswart'],
    ['Hausmeister, Konto Kredit- und Hausbank', 'Hauswart'],
    ['Schädlingsvertilgung', 'Sonstige Betriebskosten'],
    ['Ungeziefervertilgung Garten', 'Gartenpflege'],
    ['Verzugszinsen', 'Sonstige Betriebskosten'],
    ['Kautionszinsen', 'Sonstige Betriebskosten'],
  ] as const) assert.equal(matchCategory(text), expected, text)
})

test('Verwalter, Instandsetzung und Steuerberater sind nicht umlagefähig wie Verwaltung und Instandhaltung', () => {
  for (const text of ['Verwaltervergütung', 'WEG-Verwaltergebühr', 'Hausverwalter', 'Instandsetzung Heizung', 'Steuerberater', 'Steuerberatungskosten']) {
    assert.equal(matchCategory(text), 'Nicht umlagefähig', text)
  }
  assert.equal(matchCategory('Grundsteuerbescheid'), 'Grundsteuer')
  // Die Rücklage behält ihre eigenen Kostenarten
  assert.equal(matchCategory('Instandsetzungsrücklage'), RESERVE_CATEGORY)
  assert.equal(matchCategory('Darlehenstilgung aus der Rücklage'), RESERVE_WITHDRAWAL_CATEGORY)
  assert.equal(matchCategory('Instandsetzung Dach aus der Rücklage'), RESERVE_WITHDRAWAL_CATEGORY)
})

// Durchsicht: Beide Wege über den Dateinamen ersetzen Bindestriche vorher durch Leerzeichen.
test('Finanzierung und Verwalter: Befunde der Durchsicht (#1207)', () => {
  for (const [text, expected] of [
    ['Hausmeister Kredit und Hausbank', 'Hauswart'],
    ['Hausmeister Kredit Bank', 'Hauswart'],
    ['Heizöl Kredit Karte', 'Heizung und Warmwasser'],
    ['Wasser Spar und Darlehens Kasse', 'Wasser/Abwasser'],
    ['Wasser Restschuld 2024', 'Wasser/Abwasser'],
    ['Gebäudeversicherung, Darlehen Nr. 123 Sicherungsschein', 'Sach- und Haftpflichtversicherung'],
    ['Wasser inkl. Bankgebühren Rücklastschrift', 'Wasser/Abwasser'],
    ['Unkrauttilgung Garten', 'Gartenpflege'],
    ['Grundsteuer Bescheid an Hausverwalter', 'Grundsteuer'],
    ['Heizkostenabrechnung Hausverwalter Meier', 'Heizung und Warmwasser'],
    ['Müllabfuhr Stadtverwaltung', 'Müllabfuhr'],
    ['Müllerfassung', 'Müllabfuhr'],
    ['Kredit Volksbank', 'Nicht umlagefähig'],
    ['Darlehen Nr. 123', 'Nicht umlagefähig'],
    ['Hypothekenrate Heizung', 'Nicht umlagefähig'],
    ['Finanzierung Heizung', 'Nicht umlagefähig'],
    ['Zinsaufwendungen Heizung', 'Nicht umlagefähig'],
    ['KfW-Rate Heizung', 'Nicht umlagefähig'],
    ['Vorfaelligkeitsentschaedigung Heizung', 'Nicht umlagefähig'],
    ['Kreditausfallversicherung', 'Nicht umlagefähig'],
    ['Hausverwalter Müller', 'Nicht umlagefähig'],
    ['Verwaltervergütung Müller GmbH', 'Nicht umlagefähig'],
    ['Steuerberater Müller', 'Nicht umlagefähig'],
    ['Instandsetzung Müllplatz', 'Nicht umlagefähig'],
  ] as const) assert.equal(matchCategory(text), expected, text)
})
