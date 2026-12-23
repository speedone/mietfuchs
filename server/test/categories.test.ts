// Die Kostenarten stehen an drei Stellen: in der Oberfläche (CATEGORIES, client/src/types.ts), im
// Schema der KI-Auswertung (extract.ts) und in der Zuordnung zur Anlage V (calc.ts). Liefen sie
// auseinander, schlüge die KI eine Kostenart vor, die die Oberfläche nicht kennt, oder eine
// Kostenart landete in der Steuerübersicht unter „Sonstige Werbungskosten“, ohne dass es jemand
// bemerkt. Dieser Test hält sie zusammen; aufgefallen ist die Lücke beim Hinzufügen von
import { GEWERBE_ONLY_CATEGORY, GEWERBE_ONLY_HINT, looksLikeRepayment, unclearCostText } from '../../shared/categories.ts'
// „Heizung und Warmwasser“ (#93).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORIES, NOT_ALLOCABLE as CLIENT_NOT_ALLOCABLE, matchCategory } from '../../client/src/types.ts'
import { COMPARED } from './categories-compared.ts'
import { ANLAGE_V_GROUP, ANLAGE_V_GROUP_ORDER, HEATING_CATEGORY, NOT_ALLOCABLE_CATEGORIES, RESERVE_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY, isNotAllocable, looksLikeReserveContribution, looksLikeReserveWithdrawal } from '../src/calc.ts'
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

// #1207: Zinsen sind keine Betriebskosten (§ 1 Abs. 1, § 2 BetrKV), Verwaltung und Instandsetzung nimmt § 1 Abs. 2 aus.
// Erbbauzinsen gelten als Fremdkapitalkosten (§ 21 Abs. 1 II. BV).
const NOT = 'Nicht umlagefähig'
const OPEN = ''
const all = (expected: string, texts: readonly string[]) => { for (const t of texts) assert.equal(matchCategory(t), expected, t) }

test('Zinsen, Kontokosten, Verwalter, Instandsetzung und Steuerberater sind nicht umlagefähig (#1207)', () => {
  all(NOT, [
    'Schuldzinsen', 'Darlehenszinsen', 'Darlehnszinsen 2025', 'Zinsen Darlehen', 'Darlehen Zinsen 2025', 'Zinsen', 'Zinsen 2025', 'Zinsen Sparkasse', 'Bereitstellungszinsen',
    'Sollzinsen', 'Hypothekenzinsen', 'Kreditzinsen', 'Kontokorrentzinsen', 'Darlehenszinsen Heizung', 'Zinsen für die neue Heizung', 'Zinsaufwendungen Heizung',
    'Zinsanteil Kreditrate 2025', 'Darlehenszinsen ohne Tilgung', 'Darlehenszinsen Müller', 'Erbbauzins', 'Erbbauzinsen 2025',
    'Kontoführung', 'Kontoführungsgebühren', 'Kontofuehrung', 'Bankgebühren', 'Bankgebuehren', 'Bankspesen',
    'Verwaltervergütung', 'WEG-Verwaltergebühr', 'Hausverwalter', 'Hausverwalter Müller', 'Verwaltervergütung Müller GmbH', 'Hausverwaltung', 'Verwaltungskosten',
    'Instandsetzung Heizung', 'Instandsetzung Müllplatz', 'Steuerberater', 'Steuerberater Müller', 'Steuerberatungskosten',
  ])
})

test('Tilgung und Kreditrate bleiben offen, nie umlagefähig und nie still Werbungskosten (#1207)', () => {
  all(OPEN, [
    'Tilgung', 'Sondertilgung', 'Zins und Tilgung', 'Zinsen und Tilgung', 'Darlehenstilgung Heizung', 'Kreditrate', 'Kredit-Rate', 'Kreditrate Heizung', 'Rate Immobilienkredit',
    'Darlehensrate', 'Hypothekenrate Heizung', 'KfW-Rate Heizung', 'Annuität', 'Annuitaet', 'Annuitätendarlehen', 'Darlehen', 'Darlehen Müller', 'Darlehen Nr. 123',
    'Kredit Aufzug', 'Kredit Volksbank', 'Baufinanzierung', 'Finanzierung Heizung',
  ])
  for (const t of ['Tilgung', 'Kreditrate Heizung', 'Zinsen und Tilgung']) assert.match(unclearCostText(t) ?? '', /Nur die Zinsen sind Werbungskosten, die Tilgung nicht\. .*Zinsanteil laut Bank/, t)
  for (const t of ['Darlehenszinsen', 'Zinsanteil Kreditrate 2025', 'Darlehenszinsen ohne Tilgung', 'Grundsteuer', 'Reparatur Dach', 'Schädlingsvertilgung', '']) assert.equal(unclearCostText(t), null, t)
})

test('Was je nach Anlass Anschaffungskosten oder zu verteilen ist, bleibt offen (#1207)', () => {
  const texts = ['Rechtsanwalt', 'Rechtsanwaltskosten', 'Anwaltskosten', 'Notarkosten', 'Maklerprovision', 'Sanierung', 'Dachsanierung', 'Sanierung Heizung', 'Kanalsanierung']
  all(OPEN, texts)
  for (const t of texts) assert.match(unclearCostText(t) ?? '', /Anschaffungs- oder Herstellungskosten/, t)
})

test('Kosten der Finanzierung bleiben offen, je mit eigenem Satz (#1207)', () => {
  for (const [text, reason] of [
    ['Disagio', /§ 11 Abs\. 2 EStG/], ['Damnum', /marktüblich/],
    ['Vorfälligkeitsentschädigung', /BFH IX R 42\/13/], ['Vorfaelligkeitsentschaedigung Heizung', /verkaufen/],
    ['Restschuldversicherung', /BFH IX R 35\/14/], ['Kreditausfallversicherung', /Risikolebensversicherung/],
    ['Finanzierungskosten', /Kosten der Finanzierung/], ['Kreditkosten', /keine Tilgung enthält/],
    ['KfW Tilgungszuschuss', /Zuschuss ist keine Ausgabe/], ['KfW Zuschuss Heizung', /Zuschuss ist keine Ausgabe/],
  ] as const) {
    assert.equal(matchCategory(text), OPEN, text)
    assert.match(unclearCostText(text) ?? '', reason, text)
    assert.equal(looksLikeRepayment(text), false, text)
  }
  assert.match(unclearCostText('KfW Tilgungszuschuss') ?? '', /im Jahr der Zahlung zu den Einnahmen \(R 21\.5 Abs\. 1 EStR\)/)
  all(NOT, ['Bearbeitungsgebühr Kredit', 'Kreditbearbeitungsgebühr'])
})

test('Zinsen und Rate: nur Zinsen warnen nicht, eine Rate mit Zinsanteil schon (#1207)', () => {
  for (const t of ['Zinsbescheinigung Darlehen 2025', 'Zinsen Annuitätendarlehen', 'Annuitätendarlehen Zinsen 2025', 'Darlehenszinsen Annuitätendarlehen', 'Zinsen aus Kreditrate Januar', 'Darlehen Zins 2025', 'Zinskosten Darlehen', 'Zinsanteil Kreditrate Januar', 'Tilgungsfreies Darlehen Zinsen', 'Darlehen Bauvorhaben Zinsen', 'Zinsen und Gebühren Annuitätendarlehen', 'Zinsen aus Kreditrate 01/2025']) {
    assert.equal(looksLikeRepayment(t), false, t)
    assert.equal(matchCategory(t), NOT, t)
  }
  for (const t of ['Zinsanteil und Tilgungsanteil Januar', 'Kreditrate (Zinsanteil 300, Tilgung 600)', 'Rate Darlehen inkl. Zinsanteil', 'Kreditrate inkl. Zinsen', 'Zinsloses Darlehen',
    'Zinsen und Kreditrate Januar', 'Zins und Annuität 2025', 'Zinsen Darlehen und Rückzahlung Kapital', 'Zinsen + Darlehensrate', 'Zins/Rate Darlehen', 'Zinsen und Rückzahlung Kapital']) {
    assert.equal(looksLikeRepayment(t), true, t)
    assert.equal(matchCategory(t), OPEN, t)
  }
})

test('Zinsen auf Guthaben und Kaution sind keine Kosten, in jeder Schreibweise (#1207)', () => {
  for (const t of ['Kautionszinsen', 'Zinsen Kaution', 'Zinsen Mietkaution', 'Zinsen Tagesgeld', 'Guthabenzinsen', 'Habenzinsen Mietkonto']) {
    assert.equal(matchCategory(t), OPEN, t)
    assert.match(unclearCostText(t) ?? '', /§ 551 Abs\. 3 BGB/, t)
  }
})

test('eine Position ohne Beschreibung hat keinen Hinweis und keinen Absturz (#1207)', () => {
  assert.equal(unclearCostText(undefined), null)
  assert.equal(looksLikeRepayment(undefined), false)
})

test('Vergleichstexte: was gegenüber dem bloßen Stichwort gewinnt (#1207)', () => {
  for (const [text, expected] of COMPARED) assert.equal(matchCategory(text), expected, text)
})

test('keine falschen Treffer: Banknamen, Nebenbeträge, Empfänger und Behörden ändern die Kostenart nicht (#1207)', () => {
  for (const [text, expected] of [
    ['Abwassergebühren inkl. Verzugszinsen', 'Wasser/Abwasser'],
    ['Verzugszinsen Wasserversorger', 'Wasser/Abwasser'],
    ['Abfallgebühren und Zinsen', 'Müllabfuhr'],
    ['Heizöl, Zinsen für Zahlungsziel', 'Heizung und Warmwasser'],
    ['Gebäudeversicherung Ratenzahlung', 'Sach- und Haftpflichtversicherung'],
    ['Gebäudeversicherung über Versicherungsmakler', 'Sach- und Haftpflichtversicherung'],
    ['Gebäudeversicherung, Darlehen Nr. 123 Sicherungsschein', 'Sach- und Haftpflichtversicherung'],
    ['Grundsteuer 1. Rate', 'Grundsteuer'],
    ['Heizöl, bezahlt mit Kreditkarte', 'Heizung und Warmwasser'],
    ['Heizöl Kredit Karte', 'Heizung und Warmwasser'],
    ['Wasser Kreditor 4711', 'Wasser/Abwasser'],
    ['Wasser Restschuld 2024', 'Wasser/Abwasser'],
    ['Wasser inkl. Bankgebühren Rücklastschrift', 'Wasser/Abwasser'],
    ['Wasser Spar und Darlehens Kasse', 'Wasser/Abwasser'],
    ['Gartenpflege Kreditinstitut Musterstadt', 'Gartenpflege'],
    ['Hausmeister, Konto Spar- und Darlehnskasse', 'Hauswart'],
    ['Hausmeister, Konto Kredit- und Hausbank', 'Hauswart'],
    // Beide Wege über den Dateinamen ersetzen Bindestriche vorher durch Leerzeichen
    ['Hausmeister Kredit und Hausbank', 'Hauswart'],
    ['Hausmeister Kredit Bank', 'Hauswart'],
    ['Schädlingsvertilgung', 'Sonstige Betriebskosten'],
    ['Unkrauttilgung Garten', 'Gartenpflege'],
    ['Verzugszinsen', 'Sonstige Betriebskosten'],
    ['Grundsteuer Bescheid an Hausverwalter', 'Grundsteuer'],
    ['Heizkostenabrechnung Hausverwalter Meier', 'Heizung und Warmwasser'],
    ['Stadtverwaltung Grundsteuer', 'Grundsteuer'],
    ['Stadtverwaltung Musterstadt Abwasser', 'Wasser/Abwasser'],
    ['Gemeindeverwaltung Straßenreinigung', 'Straßenreinigung'],
    ['Verwaltungsgemeinschaft Musterland Wasser', 'Wasser/Abwasser'],
    ['Müllabfuhr Kreisverwaltung', 'Müllabfuhr'],
    ['Stadtverwaltung', 'Sonstige Betriebskosten'],
    ['Müllerfassung', 'Müllabfuhr'],
  ] as const) assert.equal(matchCategory(text), expected, text)
})

test('Rücklage: Zinsen und Kontoführung sind keine Zuführung, in Zuordnung und Steuerhinweis gleich (#1207)', () => {
  all(OPEN, ['Zinsen Rücklage', 'Rücklagenzinsen 2025', 'Zinsen aus der Rücklage'])
  assert.match(unclearCostText('Zinsen Rücklage') ?? '', /Einnahmen/)
  all(NOT, ['Kontoführung Rücklagenkonto', 'Bankgebühren Rücklagenkonto', 'Darlehenszinsen Rücklage'])
  all(RESERVE_CATEGORY, ['Instandsetzungsrücklage', 'Zuführung Rücklage inkl. Zinsen', 'Rücklage'])
  all(RESERVE_WITHDRAWAL_CATEGORY, ['Instandsetzung Dach aus der Rücklage', 'Dachsanierung aus der Rücklage', 'Darlehenstilgung aus der Rücklage'])
  for (const t of ['Zinsen Rücklage', 'Zinsen aus der Rücklage', 'Kontoführung Rücklagenkonto']) {
    assert.equal(looksLikeReserveContribution(t), false, t)
    assert.equal(looksLikeReserveWithdrawal(t), false, t)
  }
  assert.equal(looksLikeReserveWithdrawal('Dachsanierung aus der Rücklage'), true)
})
