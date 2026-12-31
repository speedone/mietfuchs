// Begriffslexikon (#113): Jeder Fachbegriff hat eine Erklärung, ein Beispiel mit Zahlen und die
// Antwort auf „Brauche ich das?“. Jeder Hinweis der Berechnung verweist auf mindestens einen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explainedText, GLOSSARY, type Term } from '../../shared/glossary.ts'
import { OPERATING_POWER_HANDLING_LABELS, OPERATING_POWER_HANDLING_QUESTION } from '../../shared/operatingPower.ts'
import { NOTICE_KINDS } from '../src/kernel/notices.ts'
import { co2HalfSplit, halfSplitFirstDay } from '../../shared/law/co2kostaufg.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { hkvCutNotByConsumption } from '../../shared/law/heizkostenv.ts'
import { estgAcquisitionRelated, estgShortPeriodDays } from '../../shared/law/estg.ts'
import { ustgEInvoiceTolerance, ustgEInvoiceTransition, ustgInvoiceDueMonths, ustgSmallBusiness, ustgStandardRate } from '../../shared/law/ustg.ts'
import { spreadRates } from '../../shared/spread.ts'
import { explained, exampled, visible } from '../testing/glossaryText.ts'

test('Lexikon: jeder Eintrag ist vollständig, und jedes Beispiel rechnet mit Zahlen', () => {
  const entries = Object.entries(GLOSSARY)
  assert.ok(entries.length >= 20, `nur ${entries.length} Begriffe`)
  for (const [id, t] of entries) {
    assert.ok(t.title.trim() && explained(t).trim() && t.example.trim() && t.needed.trim(), id)
    assert.match(exampled(t), /\d/, `${id}: Beispiel ohne Zahl`)
    if ('norm' in t) assert.ok(String(t.norm).trim(), `${id}: leere Rechtsgrundlage`)
  }
  const titles = entries.map(([, t]) => t.title)
  assert.equal(new Set(titles).size, titles.length, 'doppelter Titel')
})

test('Hinweise: jeder Code verweist auf mindestens einen Begriff des Lexikons', () => {
  for (const [code, kind] of Object.entries(NOTICE_KINDS)) {
    const terms = kind?.terms ?? []
    assert.ok(terms.length > 0, `${code} ohne Begriff`)
    for (const t of terms) assert.ok(Object.hasOwn(GLOSSARY, t), `${code}: unbekannter Begriff ${t}`)
  }
})

test('Erhaltungsrücklage: eigener Begriff, und die Hilfetexte führen nicht mehr in die Werbungskosten (#143)', () => {
  const t = GLOSSARY.reserveFund
  assert.match(t.norm, /IX R 19\/24/)
  assert.match(explained(t), /erst/)
  // Beispiel nachgerechnet: 3.600 € Hausgeld − 900 € Rücklage = 2.700 € sofort abziehbar.
  assert.match(exampled(t), /3\.600 €.*900 €.*2\.700 €/s)
  assert.equal(3600 - 900, 2700)
  // Die Hausgeldabrechnung nannte die Rücklage ohne steuerlichen Zusatz neben den abziehbaren
  // Posten; das Beispiel muss sie jetzt ausdrücklich als erst bei Verwendung abziehbar nennen.
  assert.match(exampled(GLOSSARY.homeownersStatement), /Rücklage[^.]*erst/)
  assert.equal(1900 + 360 + 900 + 440, 3600, 'Summe des Hausgeld-Beispiels')
  assert.match(GLOSSARY.notAllocable.needed, /Zuführung Erhaltungsrücklage/)
})

// #96 PR 1 (A2): Die Entnahme hat eine eigene Kostenart; der Begriff erklärt Jahr, Zeile, Grenze zu den
// Herstellungskosten, miterworbene Rücklage und Sonderumlage, und die Nachbarbegriffe verweisen darauf.
test('Erhaltungsrücklage: die Entnahme mit Jahr der Ausgabe, Zeilen 55/56, Herstellungskosten, miterworbener Rücklage und Sonderumlage (#96)', () => {
  const t = GLOSSARY.reserveFund
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(t.needed, /„Entnahme Erhaltungsrücklage“/)
  assert.match(all, /Jahr, in dem die Gemeinschaft/)
  assert.match(all, /Zeile 55/)
  // Durchsicht K1: Zeile 56 allgemein für verhältnismäßig aufgeteilten Aufwand, nicht als Regel der Eigennutzung.
  assert.match(all, /verhältnismäßig aufgeteilten Aufwand Zeile 56/)
  assert.match(all, /Abschreibung/)
  assert.match(all, /miterworben/)
  assert.match(all, /Sonderumlage/)
  assert.match(GLOSSARY.notAllocable.needed, /„Entnahme Erhaltungsrücklage“/)
  assert.match(GLOSSARY.homeownersStatement.needed, /„Entnahme Erhaltungsrücklage“/)
})

test('Gemeinschaftsabrechnung mit mehreren eigenen Wohnungen: das Lexikon empfiehlt für Heizkosten Einzelbeträge (#140, Durchsicht)', () => {
  // Laut Gemeinschaftsabrechnung verteilt Mietfuchs innerhalb der eigenen Wohnungen nach MEA oder
  // Fläche, nicht nach deren Verbrauch.
  assert.match(GLOSSARY.mea.needed, /mehrere Wohnungen/)
  assert.match(GLOSSARY.mea.needed, /Einzelbeträge/)
})

test('Hausgeld (Vorschuss): eigener Begriff, abgegrenzt von Abrechnung und Rücklage, Abfluss für die Steuer (#142)', () => {
  const t = GLOSSARY.homeownersFee
  assert.equal(t.title, 'Hausgeld (Vorschuss)')
  assert.match(t.norm, /§ 28 WEG/)
  assert.match(t.norm, /§ 11 Abs\. 2 EStG/)
  // Abgrenzung: nicht die Hausgeldabrechnung und nicht die Erhaltungsrücklage.
  assert.match(explained(t) + t.needed, /Hausgeldabrechnung/)
  assert.match(explained(t) + exampled(t) + t.needed, /Erhaltungsrücklage/)
  // Steuerlich zählt der Abfluss.
  assert.match(t.needed, /abfließt|Abfluss/)
  // Beispiel nachgerechnet: 300 € im Monat sind 3.600 € im Jahr; davon 900 € Rücklage, 2.700 € sofort.
  assert.match(exampled(t), /300 €.*3\.600 €.*900 €.*2\.700 €/s)
  assert.equal(300 * 12, 3600)
  assert.equal(3600 - 900, 2700)
})

test('Einheit ohne Anschluss: eigener Begriff mit nachgerechnetem Beispiel (#142)', () => {
  const t = GLOSSARY.noConnection
  assert.equal(t.title, 'Einheit ohne Anschluss')
  assert.match(explained(t), /Garage/)
  // 600 € Wasser nach Verbrauch, zwei Wohnungen mit 40 und 20 m³, die Garage ohne Wasser: 400 € und 200 €.
  assert.match(exampled(t), /600 €.*40.*20 m³.*400 €.*200 €/s)
  assert.equal(600 * 40 / 60, 400)
  assert.equal(600 * 20 / 60, 200)
})

test('Einliegerwohnung: Anlage in Mietfuchs, Folgen und ein nachgerechnetes Beispiel (#142)', () => {
  const t = GLOSSARY.granny
  assert.equal(t.title, 'Einliegerwohnung')
  assert.match(t.norm, /§ 2 HeizkostenV/)
  assert.match(t.needed, /selbstgenutzt/)
  assert.match(t.needed, /Hauptzähler/)
  assert.match(t.needed, /Eigenanteil/)
  // 120 m² eigen + 45 m² vermietet = 165 m², Grundsteuer 600 €: 45/165 = 163,64 €, der Rest 436,36 €.
  assert.match(exampled(t), /120 m².*45 m².*165 m².*600 €.*163,64 €.*436,36 €/s)
  assert.equal(120 + 45, 165)
  assert.equal(Math.round((60000 * 45) / 165), 16364)
  assert.equal(60000 - 16364, 43636)
})

test('Teilweise selbstgenutztes Gebäude: Rechtsgrundlage, gesonderte Aufstellung und ein nachgerechnetes Beispiel (#163)', () => {
  const t = GLOSSARY.mixedUse
  assert.equal(t.title, 'Teilweise selbstgenutztes Gebäude')
  assert.match(t.norm, /§ 12 Nr\. 1 EStG/)
  assert.match(t.norm, /IX R 26\/06/)
  assert.match(t.needed, /gesonderte[nr]? Aufstellung/)
  assert.match(t.needed, /Betrifft \(für die Steuer\)/)
  // 120 + 60 = 180 m²; Dachreparatur 1.800 € × 60/180 = 600 € abziehbar, 1.200 € privat.
  assert.match(exampled(t), /120 m².*60 m².*180 m².*1\.800 €.*600 €.*1\.200 €/s)
  assert.equal(120 + 60, 180)
  assert.equal(1800 * 60 / 180, 600)
  assert.equal(1800 - 600, 1200)
})

test('Zeiträume (#208): Abrechnungszeitraum, Rumpf, Leistungsprinzip und Gradtage mit nachgerechneten Beispielen', () => {
  assert.match(exampled(GLOSSARY.billingPeriod), /01\.05\.2025 bis 30\.04\.2026.*30\.04\.2027/s)
  assert.match(exampled(GLOSSARY.shortPeriod), /120 Tagen.*30\.04\.2026/s)
  // 480 € · 120/365 = 157,81 €, 480 € · 245/365 = 322,19 €
  assert.equal((48000 * 120 / 365 / 100).toFixed(2), '157.81')
  assert.equal((48000 * 245 / 365 / 100).toFixed(2), '322.19')
  assert.match(exampled(GLOSSARY.accrualPrinciple), /157,81 €.*322,19 €/s)
  // Januar bis April 530 Promille; 700 € / 0,53 = 1.320,75 € im Jahr, 110,06 € im Monat
  assert.match(exampled(GLOSSARY.degreeDays), /530 Promille.*1\.320,75 €.*110,06 €/s)
  assert.equal((70000 / 0.53 / 100).toFixed(2), '1320.75')
  assert.equal((70000 / 0.53 / 12 / 100).toFixed(2), '110.06')
  assert.match(GLOSSARY.degreeDays.norm, /§ 9b Abs\. 2 HeizkostenV/)
})

test('#314: Lexikon Gradtage nennt den Leerstand als Auslegung und die abweichende Vereinbarung nach § 9b Abs. 4', () => {
  const needed = GLOSSARY.degreeDays.needed
  assert.match(needed, /leer steht.*Nutzerwechsel nach § 9b Abs\. 1 HeizkostenV.*Auslegung von Mietfuchs/s)
  assert.match(needed, /abweichende Vereinbarung im Mietvertrag geht vor \(§ 9b Abs\. 4 HeizkostenV\)/)
  assert.doesNotMatch(needed, /VIII ZR 9\/14/, 'nur über eine Sekundärquelle gelesen, kein Beleg für Gradtage')
  assert.match(GLOSSARY.degreeDays.norm, /§ 9b Abs\. 1 und 4 HeizkostenV/)
})

test('CO₂ und Warmwasser (Heizung PR 6): Beispiele nachgerechnet, Rechtszahlen aus dem Register', () => {
  // 24.105,6 kg bei 600 m²: 40,176 kg, auf eine Nachkommastelle 40,2 (§ 5 Abs. 1 Satz 3) → 37 bis
  // unter 42 kg, Vermieter 60 % (Anlage). 600 € CO₂-Kosten: 360 € Vermieter, 240 € Mieter.
  assert.equal(Math.round((24105.6 / 600) * 10) / 10, 40.2)
  const split = GLOSSARY.co2Split
  assert.match(exampled(split), /24\.105,6 kg CO₂ bei 600 m² Wohnfläche: 40,2 kg je m², Stufe 37 bis unter 42 kg/)
  assert.match(exampled(split), /trägt 60 % der CO₂-Kosten, also 360 €, die Mieter tragen 240 €/)
  assert.match(explained(split), /um 3 % kürzen/)
  assert.match(split.needed, /am oder nach dem 01\.01\.2023 beginnt/)
  assert.equal(split.norm, '§§ 5, 7 CO2KostAufG')
  assert.match(explained(GLOSSARY.co2Stage), /einer von 10 Stufen/)
  assert.match(explained(GLOSSARY.co2Stage), /0 % unter 12 kg bis 95 % ab 52 kg/)
  assert.match(exampled(GLOSSARY.co2Stage), /40,176 kg je m², gerundet 40,2: Stufe 37 bis unter 42 kg, der Vermieter trägt 60 %/)
  // 5.421 kg bei 200,6 m²: 27,0239 kg, gerundet 27,0.
  assert.equal(Math.round((5421 / 200.6) * 100) / 100, 27.02)
  assert.match(exampled(GLOSSARY.co2Area), /5\.421 kg CO₂ bei 200,6 m² laut Messdienst ergeben 27,02 kg je m², gerundet 27,0/)
  // Techem-Muster (Entwurf 7.2, 7.4): 3.540,00 − 87,50 = 3.452,50; 3.845,51 + 87,50 = 3.933,01.
  assert.equal(354000 - 8750, 345250)
  assert.equal(384551 + 8750, 393301)
  assert.match(exampled(GLOSSARY.co2Deducted), /3\.540,00 €.*87,50 €.*3\.452,50 €.*3\.845,51 €.*3\.933,01 €/s)
  // 15 % von 1.000 € (BGH VIII ZR 151/20, Entwurf R-A6).
  assert.match(exampled(GLOSSARY.hotWaterShare), /1\.000 €.*um 15 % kürzen, also um 150 €/s)
  assert.equal(GLOSSARY.hotWaterShare.norm, '§ 9 Abs. 2 und 3, § 9b Abs. 2, § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 12.01.2022, VIII ZR 151/20')
})

test('Nutzeinheit (Heizung PR 6, Durchsicht M3): Beispiel mit dem Spielraum der Probe', () => {
  const t = GLOSSARY.serviceUnits
  assert.equal(4 * 2, 8)
  assert.match(exampled(t), /vier Nutzeinheiten.*8 ct/s)
})

test('Durchsicht M1, M4: Flächenformel mit ihrer Voraussetzung; S umfasst neben dem Brennstoff die übrigen Heizkosten', () => {
  assert.match(explained(GLOSSARY.hotWaterShare), /weder die Wärmemenge noch das Volumen des verbrauchten Warmwassers gemessen werden kann/)
  assert.match(exampled(GLOSSARY.co2Deducted), /Zusammen mit Strom, Wartung und Messdienstkosten/i)
})

test('Gradtagszahlen (Heizung PR 7): auch für die Abgrenzung einer Versorgerrechnung', () => {
  assert.match(GLOSSARY.degreeDays.needed, /Gas-, Fernwärme- oder Stromrechnung über das Ende der Heizperiode/)
  assert.match(GLOSSARY.degreeDays.needed, /Zählerstand zum Stichtag/)
  assert.match(GLOSSARY.degreeDays.needed, /DIN 94680/)
})

test('Brennstoffvorrat (Heizung PR 8): Beispiel nachgerechnet', () => {
  // Anfangsbestand 2.000 l / 1.900 €, Lieferungen 3.000 l / 3.150 € und 2.500 l / 2.500 €,
  // Endbestand 1.800 l aus der jüngsten Lieferung: 1.800 / 2.500 × 2.500 € = 1.800 €.
  assert.equal(2000 + 3000 + 2500 - 1800, 5700)
  assert.equal((1800 / 2500) * 250000, 180000)
  assert.equal(190000 + 315000 + 250000 - 180000, 575000)
  assert.equal(315000 + 250000, 565000)
  const t = GLOSSARY.fuelStock
  assert.match(exampled(t), /Endbestand 1\.800 l.*1\.800 €.*5\.700 l.*5\.750 €.*5\.650 €.*100 €/s)
  assert.equal(t.norm, '§ 7 Abs. 2 HeizkostenV; BGH VIII ZR 156/11')
  assert.match(explained(t), /jüngsten Lieferungen/)
  assert.match(t.needed, /Heizöl, Flüssiggas, Pellets, Holz oder Kohle/)
})

test('Fläche der CO₂-Einstufung bei Etagenheizungen (Heizung PR 9, § 5 Abs. 1 Satz 2 CO2KostAufG)', () => {
  assert.match(explained(GLOSSARY.co2Area), /Etagenheizung.*Gesamtwohnfläche der vermieteten Wohnungen mit eigener Heizung \(§ 5 Abs\. 1 Satz 2 CO2KostAufG\)/s)
})

test('Eigene Heizkostenabrechnung: vier Begriffe mit nachgerechneten Beispielen (Heizung PR 10, Entwurf 10.3)', () => {
  // Beispiel A aus 8.6: Topf Heizung 5.628 €, davon 30 % Grundkosten, Wohnung mit 60 von 200 m².
  assert.match(exampled(GLOSSARY.baseCosts), /5\.628,00 €.*1\.688,40 €.*506,52 €/s)
  assert.equal(Math.round(562800 * 0.3), 168840)
  assert.equal(Math.round((168840 * 60) / 200), 50652)
  // 70 % = 3.939,60 €, davon 12.000 von 40.000 kWh = 1.181,88 €.
  assert.match(exampled(GLOSSARY.consumptionCosts), /3\.939,60 €.*12\.000 von 40\.000 kWh.*1\.181,88 €/s)
  assert.equal(Math.round(562800 * 0.7), 393960)
  assert.equal(Math.round((393960 * 12000) / 40000), 118188)
  // Wechsel zum 30.09.: 640 ‰ und 360 ‰ Gradtage, zeitanteilig 273 und 92 Tage.
  assert.match(exampled(GLOSSARY.interimReading), /324,17 €.*182,35 €.*378,85 €.*127,67 €/s)
  assert.equal(Math.round(50652 * 0.64), 32417)
  assert.equal(Math.round(50652 * 0.36), 18235)
  assert.equal(Math.round((50652 * 273) / 365), 37885)
  assert.equal(Math.round((50652 * 92) / 365), 12767)
  assert.match(GLOSSARY.interimReading.norm, /§ 9b HeizkostenV/)
  assert.match(GLOSSARY.interimReading.needed, /VIII ZR 19\/07/)
  assert.match(exampled(GLOSSARY.heatMeter), /13\.000 kWh.*12\.000 kWh/s)
  // Beide Lesarten beim gemessenen Warmwasseranteil (15.1 Nr. 9), mit beiden Werten.
  assert.match(exampled(GLOSSARY.hotWaterShare), /15,00 %.*16,65 %/s)
  assert.match(exampled(GLOSSARY.hotWaterShare), /Norm offen: VDI 2077/)
})

test('Warmwasseranteil (Heizung PR 11): Beispiel aus dem Entwurf 8.3 nachgerechnet, beide Lesarten zu Q gleichwertig', () => {
  const e = exampled(GLOSSARY.hotWaterShare)
  assert.match(e, /Q = 2,5 · 120 · \(60 − 10\) = 15\.000 kWh/)
  assert.match(e, /mal 1,11 = 16\.650 kWh, Anteil 27,75 %/)
  assert.match(e, /32 · 200 = 6\.400 kWh, mal 1,11 = 7\.104 kWh, Anteil 11,84 %/)
  assert.match(e, /9\.000 \/ 60\.000 = 15,00 %/)
  assert.match(e, /9\.000 · 1,11 \/ 60\.000 = 16,65 %/)
  assert.match(e, /um 15 % kürzen, also um 150 €/)
  assert.match(explained(GLOSSARY.hotWaterShare), /Heizwert laut Rechnung/)
  assert.match(GLOSSARY.hotWaterShare.needed, /§ 9b Abs\. 2 HeizkostenV/)
})

test('Durchsicht #240, Recht-I3: Brennwert und Heizwert mit Faktor aus dem Register und Rat zur Rechnung', () => {
  const t = GLOSSARY.gasCalorificBasis
  assert.match(exampled(t), /15\.000 · 1,11 = 16\.650 kWh/)
  assert.equal(t.norm, '§ 9 Abs. 2 Satz 6 Nr. 1 HeizkostenV')
  assert.match(t.needed, /steht dort „Brennwert“, wählen Sie „nach Brennwert“/)
})

test('Heizkostenverteiler (Heizung PR 12): Skalen, Faktoren 1,25 und 0,8 nachgerechnet, Stichtag, Verdunster', () => {
  const g = GLOSSARY.heatCostAllocator
  // Dass die Abrechnung den Faktor nennt, ist Praxis der Messdienste, keine Norm (Durchsicht von #241, Recht-I3).
  assert.match(explained(g), /Einheitsskala.*mit dem Bewertungsfaktor des Heizkörpers malgenommen.*nennt den Faktor.*Messdienste/s)
  assert.doesNotMatch(explained(g), /muss in der Abrechnung stehen|erst mal/)
  assert.match(explained(g), /Produktskala.*schon eingerechnet/s)
  assert.match(explained(g), /Stichtag/)
  assert.match(exampled(g), /Einheitsskala 500, sein Bewertungsfaktor ist 1,25: das sind 625 Einheiten/)
  assert.match(exampled(g), /200 bei Faktor 0,8: 160 Einheiten/)
  assert.match(exampled(g), /785 von 7\.850 Einheiten/)
  assert.match(exampled(g), /ein Zehntel der Kosten nach Verbrauch, bei 2\.100 € also 210 €/)
  assert.match(g.needed, /in der Regel nur, wenn seit der Hauptablesung 400 bis 800 ‰ der Gradtagszahlen/)
  assert.match(g.needed, /§ 5 Abs\. 1 Satz 2/)
  assert.match(g.needed, /bis zum 31\.12\.2026/)
  assert.match(exampled(GLOSSARY.evaporator), /bis zum 31\.12\.2026.*um 3 % kürzen/)
  assert.match(explained(GLOSSARY.serviceReading), /bewertete Einheiten/)
  assert.match(g.needed, /Skala und Bewertungsfaktor/)
  assert.doesNotMatch(g.needed, /noch nicht selbst aus/)
})

test('Schätzung nach § 9a (Heizung PR 13): Beispiel mit Durchschnitt je m² und der Grenze, nachgerechnet', () => {
  const g = GLOSSARY.heatingEstimate
  // Übrige Wohnungen 28.000 kWh auf 140 m² = 200 kWh je m²; 60 m² × 200 = 12.000 kWh.
  assert.equal(28000 / 140, 200)
  assert.equal(60 * 200, 12000)
  assert.match(exampled(g), /28\.000 kWh auf 140 m².*200 kWh je m².*12\.000 kWh/s)
  // 60 von 200 m² = 30 %, mehr als die Grenze: nur nach Fläche.
  assert.match(exampled(g), /60 von 200 m², also 30 %.*mehr als 25 %.*nur nach der Fläche/s)
  assert.match(g.needed, /vier gleich großen Wohnungen.*genau 25 %.*keine Überschreitung/s)
  assert.match(g.needed, /verschieden groß.*Fläche/s)
  assert.match(g.norm, /§ 9a HeizkostenV/)
})

test('Angaben zur Abrechnung und Klimafaktor (Heizung PR 14): Beispiele nachgerechnet, kein Hausdurchschnitt', () => {
  // 3 % von 1.200 € = 36 €.
  assert.equal((1200 * 3) / 100, 36)
  assert.match(exampled(GLOSSARY.billingInfo), /1\.200 €.*um 36 €/s)
  assert.match(GLOSSARY.billingInfo.norm, /§ 6a HeizkostenV/)
  assert.match(GLOSSARY.billingInfo.needed, /Durchschnitt Ihres eigenen Hauses ist kein solcher Vergleich/)
  // 12.000 kWh × 1,08 = 12.960 kWh; 11.500 kWh × 1,15 = 13.225 kWh.
  assert.equal(Math.round(12000 * 1.08), 12960)
  assert.equal(Math.round(11500 * 1.15), 13225)
  assert.match(exampled(GLOSSARY.climateFactor), /12\.000 kWh.*1,08.*12\.960 kWh.*11\.500 kWh.*1,15.*13\.225 kWh/s)
  // Durchsicht von #243, R-K3: VDI 3807 wie in der Begründung, keine offene Norm mehr.
  assert.match(GLOSSARY.climateFactor.needed, /„insbesondere die technische Regel VDI 3807“.*BR-Drs\. 643\/21, S\. 21/s)
  assert.doesNotMatch(GLOSSARY.climateFactor.needed, /DIN 94680/)
  assert.match(GLOSSARY.climateFactor.needed, /mit ihrer Quelle/)
})

test('Lexikon: Rechtsstand erklärt eingetragene Werte (Heizung PR 17)', () => {
  assert.match(GLOSSARY.legalBasis.needed, /selbst eintragen/)
  assert.match(GLOSSARY.legalBasis.needed, /amtlichen Wert/)
})

test('N2 (Runde 2): Lexikon „EBeV 2030“ mit den Werten aus dem Register; der Hinweis zur Prüfung verweist darauf', () => {
  assert.match(GLOSSARY.ebev.title, /Emissionsberichterstattungsverordnung/)
  assert.match(exampled(GLOSSARY.ebev), /0,0558/)
  assert.ok(NOTICE_KINDS['co2.cost-implausible']?.terms.includes('ebev'))
})

// Heizung PR 15 (#212): Betriebsstrom, mit der Schätzung des BGH als Beispiel und den Spannen der
// Literatur nur als Literaturwerte ohne Festlegung des BGH (Entwurf 4.3 letzter Absatz).
test('Lexikon: Betriebsstrom nennt § 7 Abs. 2 HeizkostenV, das Urteil und rechnet das Beispiel richtig', () => {
  const t = GLOSSARY.operatingPower
  assert.match(t.norm ?? '', /§ 7 Abs\. 2, § 8 Abs\. 2 HeizkostenV/)
  // P-K3: Der Warmwasseranteil steht in § 8 Abs. 2 HeizkostenV und § 2 Nr. 5 Buchst. a BetrKV.
  assert.match(t.norm ?? '', /§ 2 Nr\. 4 Buchst\. a, Nr\. 5 Buchst\. a und Nr\. 11 BetrKV/)
  assert.match(t.norm ?? '', /V ZR 166\/15/)
  // P-K4: die Entscheidung des VIII. Senats für das Mietrecht, nur mit Leitsatz c (amtlich a, b, c; Rechtsprüfung zu #266, K-1), ohne Randnummer.
  assert.match(t.norm ?? '', /BGH, Versäumnisurteil vom 20\.02\.2008, VIII ZR 27\/07 \(Leitsatz c\)/)
  assert.doesNotMatch(`${t.norm} ${t.needed} ${exampled(t)} ${explained(t)}`, /VIII ZR 27\/07, Rn\./)
  // 120 W × 6 h + 45 W × 24 h + 5 W × 24 h an 220 Tagen = 422,4 kWh; 422,4 / 3.000 von 1.050,00 €.
  assert.equal(((120 * 6 + 45 * 24 + 5 * 24) * 220) / 1000, 422.4)
  assert.equal(Math.round((105000 * 422.4) / 3000), 14784)
  assert.match(exampled(t), /422,4 kWh/)
  assert.match(exampled(t), /147,84 €/)
  // V ZR 166/15 Rn. 14: Der Bruchteil der Brennstoffkosten ist eine zulässige Schätzgrundlage; die
  // Prozentwerte gibt der BGH nur aus der Literatur wieder, ohne selbst einen festzulegen.
  // R-K2 (Durchsicht von #252): Das ist für Wohnungseigentümer entschieden, nicht für Vermieter.
  assert.match(exampled(t), /Für Wohnungseigentümer lässt der Bundesgerichtshof auch einen Bruchteil der Brennstoffkosten als Schätzgrundlage zu/)
  assert.match(exampled(t), /legt aber selbst keinen Wert fest/)
  assert.doesNotMatch(exampled(t), /nicht gebilligt/)
  assert.match(exampled(t), /einschließlich Grundpreis/)
  // P-K7: die vier Spannen mit ihren Autoren. „oder höchstens 5 %“ trifft kein Muster des Wächters
  // (law-literals.test.ts); wer daraus „… und höchstens 5 %“ macht, bekommt dort einen Treffer ohne
  // erlaubte Stelle. Der Wortlaut ist deshalb hier festgehalten.
  assert.match(exampled(t), /3–6 % Jennißen, 4–10 % Schmidt-Futterer\/Lammel, 8–10 % Wall oder höchstens 5 % Gies/)
  assert.match(t.needed, /offenkundig ungeeignet/)
  // R-K2: Ermessen und Verfahren stammen aus dem WEG-Urteil; für Vermieter ist die Übertragung Auslegung.
  assert.match(t.needed, /Für Wohnungseigentümer hat der Bundesgerichtshof entschieden, dass die Wahl des Verfahrens in ihrem Ermessen liegt, solange es nicht offenkundig ungeeignet ist\. Er nennt eine Berechnung aus dem Stromverbrauchswert der angeschlossenen Geräte und den Heiztagen sowie einen Bruchteil der Brennstoffkosten \(BGH, Urteil vom 03\.06\.2016, V ZR 166\/15, Rn\. 14\)\./)
  assert.match(t.needed, /Dass Sie als Vermieter dieselbe Wahl haben, ist eine Auslegung von Mietfuchs; entschieden ist für Mietverhältnisse, dass Sie schätzen dürfen und die Grundlagen offenlegen müssen/)
  assert.doesNotMatch(t.needed, /Welches Verfahren Sie wählen, liegt in Ihrem Ermessen/)
  // R-K5: Fernwärme über Abs. 4.
  assert.match(t.needed, /Bei Fernwärme gilt dasselbe für Pumpen und Regelung der Hausanlage \(§ 7 Abs\. 4, § 8 Abs\. 4 HeizkostenV\)/)
  // P-K5: Der Vermieter darf ihn auch selbst tragen; unzulässig ist nur der Allgemeinstrom.
  assert.doesNotMatch(t.needed, /bei jeder Zentralheizung/)
  assert.match(t.needed, /oder Sie tragen ihn selbst; im Allgemeinstrom darf er nicht stehen/)
  // P-W1: aufbewahren, denn bei Bestreiten sind die Grundlagen darzulegen.
  assert.match(t.needed, /müssen Sie die Grundlagen Ihrer Schätzung darlegen \(BGH, Versäumnisurteil vom 20\.02\.2008, VIII ZR 27\/07, Leitsatz c\)/)
  // P-W5, R2-W1, R-W2: Der Strom zur Wärmeerzeugung gehört zu den Heizkosten, aber nicht als Betriebsstrom
  // und nicht als Brennstoff (§ 7 Abs. 2 HeizkostenV nennt ihn neben den Brennstoffen); das Herausrechnen aus
  // dem Allgemeinstrom ist als Auslegung gekennzeichnet. Umwälzpumpen und Regelung bleiben Betriebsstrom.
  assert.match(t.needed, /Bei einer Wärmepumpe oder Stromheizung gehört der Strom, den Wärmepumpe oder Elektrokessel zur Wärmeerzeugung verbrauchen, zu den Heizkosten, aber nicht als Betriebsstrom \(§ 7 Abs\. 2 HeizkostenV: „Kosten des zur Wärmeerzeugung verbrauchten Stroms“\)/)
  assert.match(t.needed, /Auslegung von Mietfuchs/)
  assert.doesNotMatch(`${t.needed} ${explained(t)} ${exampled(t)}`, /Brennstoff und kein Betriebsstrom|ist der Strom Brennstoff|Kosten der verbrauchten Brennstoffe/)
  assert.match(t.needed, /Umwälzpumpen oder Regelung/)
  assert.match(t.needed, /beim Allgemeinstrom abzuziehen \(§ 7 Abs\. 2, § 8 Abs\. 2 HeizkostenV\)/)
})

// #266: Die Angabe an der Anlage, mit den Beschriftungen wortgleich zur Oberfläche, und der Zwischenzähler (M-1).
test('Lexikon: Betriebsstrom nennt die Angabe an der Heizanlage und was der Hinweis damit tut (#266)', () => {
  const t = GLOSSARY.operatingPower
  const L = OPERATING_POWER_HANDLING_LABELS
  assert.ok(t.needed.includes(`Wie der Betriebsstrom erfasst ist, geben Sie auf der Seite Heizkosten an („${OPERATING_POWER_HANDLING_QUESTION}“).`), t.needed)
  assert.ok(t.needed.includes('Ohne diese Angabe schweigt der Hinweis, sobald für die Anlage irgendeine Heizposition mit dem Teil „Betrieb“ erfasst ist, auch wenn es nur die Wartung ist.'))
  assert.ok(t.needed.includes(`Mit „${L.deducted}“ kommt er, wenn der Abzug fehlt, auch wenn die Wartung erfasst ist; mit „${L.ownMeter}“ kommt er, wenn keine Heizposition „Betrieb“ erfasst ist; mit „${L.landlordPays}“ schweigt er.`))
  assert.ok(t.needed.includes('Ein Zwischenzähler hinter dem Stromzähler des Hauses ist kein eigener Stromvertrag: Sein Strom steckt in der Stromrechnung des Hauses und ist beim Allgemeinstrom abzuziehen; der Zwischenzähler erspart nur das Schätzen.'))
  assert.doesNotMatch(t.needed, /Der Hinweis schweigt, sobald/)
})

// #268, Durchsicht S4: Bei Eigennutzung ist der private Teil keine Werbungskosten (§ 12 Nr. 1 EStG); der Satz sagt deshalb „soweit“.
test('Lexikon Betriebsstrom: die Stromrechnung zählt zu den Werbungskosten, soweit Sie das Haus vermieten', () => {
  const text = GLOSSARY.operatingPower.needed
  assert.ok(text.includes('und sie gehört zu Ihren Werbungskosten, soweit Sie das Haus vermieten (§ 9 Abs. 1 Satz 1 EStG).'), text)
  assert.doesNotMatch(text, /ganz zu Ihren Werbungskosten/)
})

// Heizung PR 16 (#213): Wärmelieferung. Die Ankündigung ist eine eigene Pflicht und keine Voraussetzung der
// Kostentragung (§ 556c Abs. 1 und 2 BGB, § 11 Abs. 3 WärmeLV; Prüfung R-M1).
test('Lexikon: Wärmelieferung nennt § 556c, WärmeLV, § 7 Abs. 3 und die Zahlen aus dem Register (Heizung PR 16)', () => {
  const t = GLOSSARY.heatDelivery
  for (const n of [/§ 556c BGB/, /WärmeLV/, /§ 7 Abs\. 3 und 4/, /§ 9 Abs\. 2 Satz 6 Nr\. 2/, /§ 3 Abs\. 4 CO2KostAufG/, /§ 2 Nr\. 4 Buchst\. c BetrKV/]) assert.match(t.norm, n)
  assert.match(explained(t), /nicht der Pflichtanteil von 70 % für ältere, nicht nach der Wärmeschutzverordnung 1994 gedämmte Gebäude mit Öl- oder Gasheizung und überwiegend gedämmten Leitungen/)
  assert.match(explained(t), /§ 7 Abs\. 3 HeizkostenV verweist nicht auf Abs\. 1 Satz 2/)
  assert.match(exampled(t), /÷ 1,15/)
  assert.match(exampled(t), /heizt er mit Gas, Öl oder Kohle, muss der Lieferant die CO₂-Angaben ausweisen/)
  assert.match(t.needed, /bessere Effizienz und keine höheren Kosten als vorher\. Außerdem ist die Umstellung spätestens 3 Monate vorher in Textform anzukündigen; fehlt die Ankündigung, beginnt die Frist für Einwendungen gegen die Abrechnung erst später \(§ 11 Abs\. 3 WärmeLV\)/)
  assert.doesNotMatch(t.needed, /und eine Ankündigung/)
  assert.match(t.needed, /im entschiedenen Fall jedenfalls/)
})

// Prüfung C-M3: Bei Contracting schweigt der Hinweis zum Betriebsstrom wie bei Fernwärme; Pumpen und Regelung
// der Hausanlage über den Stromzähler des Hauses gehören zu den Kosten der Hausanlage.
test('Lexikon Betriebsstrom: schweigt bei Fernwärme und bei Wärmelieferung durch einen Contractor (Heizung PR 16)', () => {
  const t = GLOSSARY.operatingPower
  assert.match(t.needed, /bei Fernwärme und bei Wärmelieferung durch einen Contractor/)
  assert.match(t.needed, /Laufen Pumpen oder Regelung der Hausanlage über den Stromzähler des Hauses, gehört ihr Strom zu den Kosten der Hausanlage \(§ 7 Abs\. 4, § 8 Abs\. 4 HeizkostenV\) und ist beim Allgemeinstrom abzuziehen\./)
})

// Durchsicht von #272, S1 (Entscheidung nach der Gegenprüfung): Pauschale einbezogen über den Wortlaut von § 556 Abs. 2 BGB,
// als Auslegung gekennzeichnet; kein BGH-Beleg dafür.
test('Lexikon Wärmelieferung: Betriebskostenpauschale unter § 556c als Auslegung, Inklusivmiete nicht', () => {
  const t = GLOSSARY.heatDelivery.needed
  assert.match(t, /Auch wer eine Betriebskostenpauschale zahlt, trägt die Heizkosten als Betriebskosten, denn § 556 Abs\. 2 BGB lässt sie „als Pauschale oder als Vorauszahlung“ ausweisen \(Auslegung von Mietfuchs\); bei einer Inklusivmiete fehlt die Umlagevereinbarung, und § 556c gilt nicht\./)
})

test('Lexikon monthlyConsumptionInfo (Heizung PR 22): Mitteilen jeden Monat, kWh, Vergleichswert nicht aus dem Haus, Auslegungen benannt', () => {
  const t = GLOSSARY.monthlyConsumptionInfo
  assert.match(explained(t), /fernablesbar/)
  assert.match(t.norm ?? '', /§ 6a Abs\. 1 und 2.*§ 12 Abs\. 1 Satz 3 HeizkostenV/)
  // Beispiel nachgerechnet: 2,5 m³ bei 55 °C, Q = 2,5 · V · (t − 10) = 281,25 kWh; getrennt von der gemessenen Wärme.
  assert.match(exampled(t), /700 kWh für die Heizung \(gemessen\) und 2,5 m³ Warmwasser/)
  assert.match(exampled(t), /umgerechnet etwa 281 kWh, angelehnt an § 9 Abs\. 2 Satz 2 HeizkostenV einschließlich der Verluste der Erzeugung/)
  assert.match(exampled(t), /10 kWh je m² × 60 m² = 600 kWh/)
  assert.match(t.needed, /Ja, wenn Zähler oder Heizkostenverteiler fernablesbar sind/)
  assert.match(t.needed, /im Einzelfall zu prüfen, ob die monatliche Information möglich und zumutbar ist \(BR-Drs\. 643\/21, S\. 18\)/)
  assert.match(t.needed, /jeden Monat eine Nachricht/)
  assert.match(t.needed, /nicht von den Nutzern desselben Hauses/)
  assert.match(t.needed, /um 3 % kürzen/)
  // Kann-Befund K5: unter einer Ausnahme nur der Wärme nur am Warmwasser.
  assert.match(t.needed, /an den Heizkosten \(ist nach § 11 HeizkostenV nur die Wärme ausgenommen, am Warmwasser\) um 3 % kürzen/)
  assert.match(t.needed, /nicht höchstrichterlich geklärt; Mietfuchs rechnet vorsorglich mit den vollen 3 % \(Auslegung\)/)
  assert.match(t.needed, /jeden Monat, auch außerhalb der Heizperiode.*Auslegung/s)
  assert.match(t.needed, /ab dem ersten Tag des Folgemonats als fällig.*Festlegung von Mietfuchs/s)
})

test('Lexikon meterCalibration: Frist und Beispiel aus dem Register, Beginn und Ende, HKV ohne Eichung, Beweislast mit dem Leitsatz', () => {
  const t = GLOSSARY.meterCalibration
  assert.match(explained(t), /beträgt 6 Jahre/)
  assert.match(explained(t), /Jahr der Kennzeichnung/)
  assert.match(explained(t), /mit dem Ende des Jahres/)
  assert.match(explained(t), /Heizkostenverteiler sind nicht eichpflichtig/)
  assert.match(exampled(t), /„M22“.*bis Ende 2028.*31\.12\.2028.*01\.01\.2029/s)
  assert.match(t.norm ?? '', /§ 33, § 37 Abs\. 1 MessEG; § 34, § 35 und Anlage 7 MessEV/)
  assert.match(t.needed, /im Prozess die Richtigkeit der abgelesenen Werte zur Überzeugung des Tatrichters nachweisen/)
  assert.match(t.needed, /§ 35 MessEV/)
})

test('Lexikon: hälftige Teilung nach § 5a nennt §§ 5a, 5b, 5d, § 7 Abs. 5 und rechnet das Beispiel nach (Heizung PR 18)', () => {
  const t = GLOSSARY.co2HalfSplit
  for (const n of [/§§ 5a, 5b, 5d/, /§ 7 Abs\. 5/, /§ 43 Abs\. 1/]) assert.match(t.norm ?? '', n)
  assert.match(exampled(t), /271,80 €/)
  assert.equal(Math.round(0.47 * 60000 * 0.4 + 0.53 * 60000 * 0.5), 27180)
  assert.match(exampled(t), /150,00 €/)
  assert.equal(30000 * 0.5, 15000)
  assert.match(t.needed, /§ 556d BGB/)
  assert.match(t.needed, /§ 558 Abs\. 3 BGB/)
  assert.match(t.needed, /§ 577a Abs\. 2 BGB/)
  // Prüfung M9 (Wortlaut der Gegenprüfung): die gemeinsame Wärmeversorgung; S9: das Gebiet, nicht die Gemeinde;
  // S12: die Mitteilung als Voraussetzung ist Auslegung; K4: Kündigungssperrfrist; K8: die Höhe der Kürzung.
  assert.match(t.needed, /die beide über eine gemeinsame Heizung versorgt werden \(§ 5d Abs\. 3 CO2KostAufG\)/)
  assert.match(t.needed, /in keinem Gebiet liegt/)
  assert.match(t.needed, /Teile einer Gemeinde/)
  // Durchsicht K3: die Mitteilung mit der Abrechnung als Regelfall der Begründung.
  assert.match(t.needed, /genügt nach der Begründung in der Regel die Mitteilung mit der Abrechnung/)
  assert.match(t.needed, /Auslegung/)
  assert.match(t.needed, /Kündigungssperrfrist/)
  assert.match(explained(t), /um 3 % kürzen \(§ 7 Abs\. 5 Satz 3, Abs\. 4 CO2KostAufG\)/)
  assert.match(explained(t), /höchstens für 30 % des Brennstoffs/)
  // Grenze dieses Stands mit Verweis (Entscheidung des Koordinators): Vorrat und 30 % ab 2040 in #227.
  assert.match(t.needed, /Vorrat .* Grenze von 30 % ab 2040 rechnet Mietfuchs noch nicht \(#227\)/)
})

test('Lexikon: CO₂-Erstattung an Mieter, die selbst heizen, Beispiel nachgerechnet (Heizung PR 19)', () => {
  const t = GLOSSARY.co2Refund
  for (const n of [/§ 6 Abs\. 2/, /§ 6 Abs\. 3/, /§ 8 Abs\. 2/, /§ 5 Abs\. 3/]) assert.match(t.norm ?? '', n)
  // 2.400 kg auf 80 m² = 30,0 kg/m² → Stufe 27 bis < 32, Vermieter 40 %; 600 € × 40 % = 240,00 €; mit eigenem Gasherd − 5 % = 228,00 €.
  assert.equal(2400 / 80, 30)
  assert.equal(Math.round(60000 * 0.4), 24000)
  assert.equal(Math.round(24000 * 0.95), 22800)
  assert.match(exampled(t), /240,00 €.*228,00 €/s)
  // Gekürzt wird nur bei einem Gerät im Eigentum des Mieters (BT-Drs. 20/3172, S. 35).
  assert.match(exampled(t), /eigenen Gasherd, den er selbst angeschafft hat/)
  assert.match(exampled(t), /mitvermieteter Herd kürzt nichts/)
  // Prüfung S2: „vereinbart“ statt „zahlt“; Gegenprüfung M1: auch die zentrale Heizung.
  assert.match(t.needed, /Ist mit ihm eine Vorauszahlung auf Betriebskosten vereinbart, können Sie den Betrag in der nächsten Abrechnung nach der Anzeige verrechnen; sonst zahlen Sie spätestens 12 Monate nach der Anzeige aus/)
  assert.match(explained(t), /zentrale Heizung, deren Brennstoff er selbst bezieht/)
  // Prüfung K3: § 2 Abs. 7 CO2KostAufG.
  assert.match(t.needed, /§ 2 Abs\. 7/)
})

test('Rohrwärme (#219, Gesamtentwurf 14.1): eigener Begriff mit Wortlaut der Voraussetzungen, dem BGH zu „freiliegend“ und ohne erfundenes Verfahren', () => {
  const t = GLOSSARY.pipeHeat
  assert.equal(t.title, 'Rohrwärme')
  assert.match(t.norm, /§ 7 Abs\. 1 Satz 3 und 4 HeizkostenV/)
  assert.match(t.norm, /VIII ZR 5\/16/)
  assert.match(explained(t), /freiliegenden Leitungen der Wärmeverteilung überwiegend ungedämmt/)
  assert.match(explained(t), /nach anerkannten Regeln der Technik bestimmt werden/)
  assert.match(t.needed, /VDI 2077 Blatt 3\.5/)
  assert.match(t.needed, /unter Putz oder im Estrich/)
  assert.match(t.needed, /rechnet Mietfuchs nicht/)
  // Beispiel nachgerechnet: 10.000 kWh abgegeben, 3.000 kWh über die Rohre, erfasst 7.000 kWh.
  assert.match(exampled(t), /10\.000 kWh.*3\.000 kWh.*7\.000 kWh/s)
  assert.equal(10000 - 3000, 7000)
})

test('Vorerfassung (#218): Pflicht nach Satz 1, Möglichkeit nach Satz 2, nachgerechnetes Beispiel', () => {
  const t = GLOSSARY.preCapture
  assert.equal(t.norm, '§ 5 Abs. 7 HeizkostenV')
  assert.match(explained(t), /nicht mit gleichen Ausstattungen erfasst/)
  assert.match(explained(t), /unterschiedlichen Nutzungs- oder Gebäudearten oder aus anderen sachgerechten Gründen/)
  assert.match(t.needed, /rechnet Mietfuchs nicht/)
  assert.match(exampled(t), /6\.000 kWh von 20\.000 kWh.*30 %.*70 %/s)
  assert.equal(6000 / 20000, 0.3)
})

test('Nutzerwechselgebühr (#223): BGH VIII ZR 19/07 mit Datum, Verwaltungskosten, Beispiel nachgerechnet', () => {
  const t = GLOSSARY.changeFee
  assert.equal(t.norm, 'BGH, Urteil vom 14.11.2007, VIII ZR 19/07')
  assert.match(explained(t), /keine Betriebskosten, sondern Verwaltungskosten/)
  assert.match(t.needed, /„Nicht umlagefähig“/)
  assert.match(exampled(t), /30,00 €.*drei Wohnungen.*10,00 €/s)
  assert.equal(3000 / 3, 1000)
})

test('Wärmelieferung (#225): unmittelbare Abrechnung des Lieferanten mit § 1 Abs. 3 und § 11 Abs. 1 Nr. 4 und der Antwort der Einrichtung', () => {
  const t = GLOSSARY.heatDelivery
  assert.match(t.norm, /§ 1 Abs\. 1 Nr\. 2 und Abs\. 3/)
  assert.match(t.norm, /§ 11 Abs\. 1 Nr\. 4/)
  assert.match(t.needed, /Rechnet der Lieferant unmittelbar mit den Mietern ab und legt dabei die Anteile der Mieter am Gesamtverbrauch zugrunde, gelten die Pflichten des Gebäudeeigentümers aus der Heizkostenverordnung für ihn \(§ 1 Abs\. 3 HeizkostenV\); misst er den Verbrauch jeder Wohnung selbst, gilt die Verordnung für diese Verteilung nicht\./)
  assert.match(t.needed, /„Der Wärmelieferant rechnet unmittelbar mit den Mietern ab“/)
})

// UI-Durchsicht M2: „Angespannter Wohnungsmarkt“ öffnete die Erklärung „Hälftige Teilung ab 2028“, rund
// zwanzig Zeilen lang. Jetzt ein eigener, kurzer Begriff mit den Verordnungen und der Bedeutung in Mietfuchs.
test('Lexikon: angespannter Wohnungsmarkt mit den drei Verordnungen und nachgerechnetem Beispiel', () => {
  const t = GLOSSARY.tightMarket
  for (const n of [/§ 556d/, /§ 558 Abs\. 3/, /§ 577a Abs\. 2/, /§ 5d Abs\. 3 CO2KostAufG/, /§ 43 GModG/]) assert.match(t.norm ?? '', n)
  assert.match(explained(t), /Teile einer Gemeinde/)
  // Durchsicht K4 (#341): die Zahlen aus dem Text nachrechnen, den hälftigen Anteil aus dem Register.
  const lines = [...t.example.matchAll(/(\d+) € × (\d+) % = ([\d.]+),(\d{2}) €/g)]
  assert.equal(lines.length, 2, 'zwei Rechnungen im Beispiel')
  for (const [, cost, pct, euro, cent] of lines) {
    assert.equal(Number(cost) * Number(pct), Number(euro.replace('.', '')) * 100 + Number(cent), `${cost} € × ${pct} %`)
  }
  assert.equal(Number(lines[0]?.[2]), 40)
  const half = valueAt(co2HalfSplit, halfSplitFirstDay()).co2Permille ?? assert.fail('kein hälftiger Anteil im Register')
  assert.equal(Number(lines[1]?.[2]) * 10, half)
  // Durchsicht K3: die gemeinsame Heizung und die Mitteilung in Textform.
  assert.match(t.needed, /gemeinsame Heizung/)
  assert.match(exampled(t), /in Textform mitgeteilt/)
  assert.match(t.needed, /höchstens 2 Wohnungen/)
  assert.ok(t.short.length + t.needed.length < 700, 'kurz halten')
})

test('#323: Garage und Umsatzsteuer, Grenzen der Kleinunternehmerregelung aus dem Register, Nebenleistung nach Abschnitt 4.12.2 UStAE', () => {
  const t = GLOSSARY.garageVat
  assert.match(t.norm, /§ 4 Nr\. 12 Satz 2/)
  assert.match(t.norm, /§ 19 Abs\. 1 und 2 UStG/)
  assert.match(t.norm, /Abschnitt 4\.12\.2 Abs\. 3 UStAE/)
  // 60 € im Monat sind 720 € im Jahr; die Grenzen kommen aus dem Register, Fassung ab 2025.
  assert.equal(60 * 12, 720)
  assert.deepEqual(valueAt(ustgSmallBusiness, LAW_AS_OF), { previousYearEuro: 25000, currentYearEuro: 100000 })
  assert.match(exampled(t), /60 € im Monat.*720 € im Jahr.*25\.000 €.*100\.000 €/s)
  // Nebenleistung: als Auffassung der Verwaltung benannt, mit dem Beispiel des Angehörigen (Abschnitt 4.12.2 Abs. 3, Beispiel 3).
  assert.match(exampled(t), /nach Auffassung der Finanzverwaltung/)
  assert.match(t.needed, /Angehöriger im selben Haushalt/)
  assert.match(t.needed, /Steuerberater/)
  // Zeilen nur für den geprüften Vordruck 2025.
  assert.match(t.needed, /Anlage V für 2025.*Zeile 26.*Zeile 27/s)
  // #890: Mietfuchs rechnet die Umsatzsteuer eines Stellplatzes jetzt; der Satz „nur für Gewerbe mit Option“ ist falsch.
  assert.doesNotMatch(t.needed, /nur für Gewerbe mit Option/)
  assert.match(t.needed, /„Stellplatz oder Garage“/)
  assert.match(t.needed, /Vermieten Sie den Stellplatz mit Umsatzsteuer\?/)
  assert.match(t.needed, /Kleinunternehmer/)
})

test('#336: vom Mieter übernommene Kosten als Einnahme, mit dem am Volltext gelesenen Urteil und ohne ungelesenes Aktenzeichen', () => {
  const t = GLOSSARY.tenantPaidCosts
  assert.match(t.norm, /FG Berlin-Brandenburg, Urteil vom 11\.03\.2026, 11 K 11216\/24/)
  assert.match(t.norm, /§ 8 Abs\. 1, § 11 Abs\. 1 EStG/)
  assert.doesNotMatch(t.norm + explained(t) + exampled(t) + t.needed, /IX R 9\/03/, 'BFH-Urteil nicht im Volltext gelesen')
  // 2 × 1.500 € = 3.000 € Einnahmen und, als Erhaltungsaufwand, 3.000 € Werbungskosten: Überschuss unverändert.
  assert.equal(2 * 1500, 3000)
  assert.match(exampled(t), /3\.000 €.*1\.500 €.*3\.000 € Einnahmen.*3\.000 € Werbungskosten/s)
  // Vorsichtig: „können“ Werbungskosten sein, sofort abziehbar nur als Erhaltungsaufwand.
  assert.match(explained(t), /können zugleich Ihre Werbungskosten sein/)
  assert.match(t.needed, /Abschreibung/)
})

// #96 PR 2 (Entwurf A4.4, Durchsicht X6): ein Begriff für den gemeinsamen Hinweis `acquisitionRelated`, auf den die
// Erhaltungsrücklage verweist (#262 ergänzt den Verweis aus `spread82b`).
test('Anschaffungsnahe Herstellungskosten: Wortlaut von § 6 Abs. 1 Nr. 1a EStG, Frist, 15-%-Grenze ohne Umsatzsteuer, nachgerechnetes Beispiel (#96)', () => {
  const t = GLOSSARY.acquisitionRelatedCosts
  assert.equal(t.title, 'Anschaffungsnahe Herstellungskosten')
  assert.match(t.norm, /§ 6 Abs\. 1 Nr\. 1a EStG/)
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(all, /drei Jahren nach der Anschaffung/)
  assert.match(all, /ohne (die )?Umsatzsteuer/)
  assert.match(all, /Besitz, Nutzen und Lasten/)
  assert.match(all, /Anschaffungskosten.*nicht/s, 'Mietfuchs kennt die Anschaffungskosten nicht')
  assert.match(all, /Entnahme/, 'Entnahmen aus der Rücklage zählen mit (IX R 19\/24, Rz. 24)')
  assert.match(all, /jährlich üblicherweise/)
  // Durchsicht K5: Bezugsgröße sind die Anschaffungskosten des Gebäudes samt anteiliger Nebenkosten (Grunderwerbsteuer,
  // Notar, Grundbuch), nicht der Kaufpreis. Kaufpreis 250.000 €, davon Gebäude 200.000 € (80 %); Nebenkosten 20.000 €,
  // davon 80 % = 16.000 € auf das Gebäude; Anschaffungskosten 216.000 €, Grenze 15 % = 32.400 €. 34.000 € liegen
  // darüber (1.600 € mehr), 32.000 € lägen darunter, obwohl sie über 15 % des Kaufpreises des Gebäudes (30.000 €) liegen.
  assert.match(exampled(t), /250\.000 €.*200\.000 €.*20\.000 €.*16\.000 €.*216\.000 €.*32\.400 €.*34\.000 €.*1\.600 €.*32\.000 €.*30\.000 €/s)
  assert.match(exampled(t), /Grunderwerbsteuer.*Notar/s)
  assert.match(exampled(t), /Anschaffungskosten des Gebäudes/)
  const pct = valueAt(estgAcquisitionRelated, LAW_AS_OF).percent
  assert.equal(200000 + 20000 * 200000 / 250000, 216000)
  assert.equal(216000 * pct / 100, 32400)
  assert.equal(34000 - 32400, 1600)
  assert.equal(200000 * pct / 100, 30000)
  assert.match(explained(t), /samt (der )?anteiligen Nebenkosten|einschließlich der anteiligen Nebenkosten/)
  // Durchsicht K6: die Verwaltungsauffassung, Rn. 54, 62, 63; S1: später Bezahltes zählt mit. #801, PR 7: dazu Rn. 60
  // (laufende Wartung), 61 (Schaden), 64 bis 67 (Erstattungen) und 68 (Änderung des Bescheids), also 60 bis 68.
  assert.match(t.norm, /BMF-Schreiben vom 26\.01\.2026, IV C 1 - S 2253\/00082\/001\/064, Rn\. 54 und 60 bis 68/)
  // #801, PR 7: Mit den Anschaffungskosten am Objekt rechnet die Steuerübersicht die Summe; ohne nicht.
  assert.match(t.needed, /Anschaffungskosten des Gebäudes ein, rechnet die Steuerübersicht die Summe/)
  assert.match(t.needed, /taggenau/)
  assert.match(t.needed, /weder abgeschlossen noch bezahlt/)
  assert.match(GLOSSARY.reserveFund.needed, /Anschaffungsnahe Herstellungskosten/)
})

// #312 PR 3: Zehn-Tage-Regel (Entwurf E8), Tilgungsreihenfolge und Mieten für frühere Jahre, je mit nachgerechnetem
// Beispiel und Thema; die Zahl der Tage aus dem Rechtsregister (Nachdurchsicht K3).
test('Zehn-Tage-Regel: Zahl aus dem Register, Fälligkeit und Zahlung, angewandt nur nach § 556b, bei Altverträgen und Kosten nur genannt (#312)', () => {
  const t = GLOSSARY.tenDayRule
  assert.equal(t.topic, 'tax')
  assert.equal(t.title, 'Zehn-Tage-Regel')
  const days = valueAt(estgShortPeriodDays, LAW_AS_OF)
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(all, new RegExp(`bis zu ${days} Tage`))
  assert.match(all, /fällig/)
  assert.match(t.norm, /§ 11 Abs\. 1 Satz 2 EStG/)
  assert.match(t.norm, /X R 2\/21/)
  assert.match(t.norm, /§ 556b Abs\. 1 BGB/)
  assert.match(all, /01\.09\.2001/)
  assert.match(t.needed, /Kostenposition/)
  // K7: die bekannte Grenze, Beginn nach dem 01.01.
  assert.match(t.needed, /Beginnt ein Mietverhältnis erst im Januar.*nach dem Datum der Zahlung/s)
  // Beispiel: Dauerauftrag 800 € am 28.12.2025 für Januar 2026 zählt 2026; die Dezembermiete 2025 am 05.01.2026 bleibt 2026.
  assert.match(exampled(t), /800 €.*28\.12\.2025.*2026/s)
  assert.match(exampled(t), /05\.01\.2026.*bleibt/s)
  // Der 28.12. liegt in den letzten zehn Tagen (ab dem 22.12.), der 05.01. in den ersten zehn.
  assert.ok(Date.UTC(2026, 0, 1) - Date.UTC(2025, 11, 28) <= days * 86400000)
  // Keine feste Zahl der Tage im Text, nur die des Registers.
  assert.doesNotMatch(all.replaceAll(`${days} Tage`, ''), /zehn Tage/)
})

test('Tilgungsreihenfolge (#281): 300 € auf 600 € Kalt und 200 € Vorauszahlung sind 200 € und 100 €; seit #312 auch für die Steuer', () => {
  const t = GLOSSARY.paymentOrder
  assert.equal(t.title, 'Tilgungsreihenfolge')
  assert.match(t.norm, /§ 366 BGB/)
  assert.match(t.norm, /VIII ZR 84\/17, Rn\. 53 bis 57/)
  assert.match(exampled(t), /600 € Kaltmiete und 200 € Vorauszahlung.*300 €.*200 € tilgen die Vorauszahlung, 100 € die Kaltmiete.*500 € Kaltmiete/s)
  // Erst die Vorauszahlung ganz (200), der Rest auf die Kaltmiete (100); offen bleiben 600 − 100.
  assert.equal(Math.min(300, 200), 200)
  assert.equal(300 - 200, 100)
  assert.equal(600 - 100, 500)
  assert.match(t.needed, /Für Monat/)
  assert.match(t.needed, /Steuerübersicht.*Zeilen der Anlage V/s)
})

test('Mieten für frühere Jahre: Zeile 25, brutto, Beispiel nachgerechnet (#312)', () => {
  const t = GLOSSARY.formerYearsRent
  assert.equal(t.topic, 'tax')
  assert.equal(t.title, 'Mieten für frühere Jahre')
  assert.match(t.norm, /§ 11 Abs\. 1 Satz 1 EStG/)
  assert.match(`${explained(t)} ${t.needed}`, /Zeile 25/)
  assert.match(`${explained(t)} ${t.needed}`, /Auslegung/)
  // Dezembermiete 2025 über 800 € (600 Kalt, 200 Vorauszahlung), gezahlt am 15.01.2026: 800 € in Zeile 25 für 2026.
  assert.match(exampled(t), /800 €.*15\.01\.2026.*2026.*800 €.*200 € Umlagen/s)
  // Durchsicht S3: Nur wenn der Januar schon bezahlt ist, geht die ganze Zahlung auf den Dezember; sonst tilgte sie zuerst
  // auch die offene Vorauszahlung des Januars.
  assert.match(exampled(t), /Januarmiete 2026 ist schon bezahlt/)
})

test('Zahlungsdatum: die Zehn-Tage-Regel verweist auf den Begriff und nennt keine feste Zahl (#312, K3)', () => {
  const t = GLOSSARY.paymentDate
  assert.match(t.needed, /Zehn-Tage-Regel/)
  assert.doesNotMatch(`${explained(t)} ${exampled(t)} ${t.needed}`, /zehn Tage/)
})

// #262 PR 3 (E-13 und Aufgaben aus der Durchsicht von PR 2): Verteilung nach § 82b EStDV mit nachgerechnetem Beispiel. Der
// private Teil steht im Jahr der Zahlung fest (E-3), die Quote der verbilligten Vermietung gilt je Jahr des Anteils (V1);
// eine Wahl je Rechnung (U-2) mit ihrer Grenze; §§ 11a, 11b EStG nur als Grenze (U-3); anschaffungsnahe Herstellungskosten
// als gemeinsamer Begriff (X6).
test('Verteilung nach § 82b EStDV: Voraussetzungen, Wahl und Bindung, Beispiel nachgerechnet, Grenzen (#262)', () => {
  const t = GLOSSARY.spread82b
  assert.equal(t.topic, 'tax')
  assert.match(t.norm, /§ 82b EStDV/)
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(all, /zwei bis fünf Jahre/)
  assert.match(all, /überwiegend Wohnzwecken/)
  assert.match(all, /Betriebsvermögen/)
  assert.match(all, /mehr als die Hälfte der (gesamten )?Nutzfläche/)
  assert.match(all, /Erklärung des (ersten )?Jahres/)
  assert.match(all, /eine Wahl je Rechnung|für die ganze Rechnung/i)
  assert.match(all, /§§ 11a(,| und) 11b EStG/)
  assert.match(all, /Verwaltung.*Zinsen|Zinsen.*Verwaltung/s, '„Nicht umlagefähig“ umfasst auch, was kein Erhaltungsaufwand ist')
  assert.match(all, /anschaffungsnahe\w* Herstellungskosten/i)
  assert.match(all, /Jahr der Zahlung fest/, 'privater Teil im Jahr des Abflusses fest (E-3)')
  assert.match(all, /Quote (dieses|des jeweiligen) Jahres/, 'verbilligte Vermietung je Jahr des Anteils (V1)')
  // 10.000 € auf 3 Jahre: 3.333,34 + 3.333,33 + 3.333,33; mit 40 % privat 4.000 €, verteilt 6.000 € zu je 2.000 €.
  assert.deepEqual(spreadRates(1_000_000, 3), [333_334, 333_333, 333_333])
  assert.deepEqual(spreadRates(1_000_000 - 400_000, 3), [200_000, 200_000, 200_000])
  assert.match(exampled(t), /10\.000 €.*3\.333,34 €.*3\.333,33 €.*4\.000 €.*6\.000 €.*2\.000 €/s)
})

// Durchsicht von #262 PR 3, K8 und K9: Garagen nach dem Wortlaut von § 82b Abs. 1 Satz 3 EStDV, Ferienwohnung mit Urteil,
// die Ausnahme nach BFH IX R 152/89 (im Jahr der Zahlung weder abgezogen noch verteilt) als nicht gerechnet genannt.
test('Verteilung nach § 82b EStDV: Garagen nach dem Wortlaut, Ferienwohnung mit Urteil, Ausnahme IX R 152/89 (#262, K8, K9)', () => {
  const t = GLOSSARY.spread82b
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(all, /ohne Rücksicht auf ihre tatsächliche Nutzung/)
  assert.match(all, /nicht mehr als ein Personenkraftwagen für jede Wohnung untergestellt werden kann/)
  assert.match(all, /Ferienwohnung.*BFH, Urteil vom 04\.09\.2000, IX R 75\/99/s)
  assert.match(all, /weder abgezogen noch verteilt.*ohne den Anteil des ersten Jahres.*IX R 152\/89.*rechnet Mietfuchs nicht/s)
})

// #573: Das Beispiel „Zimmer einer Wohnung (WG)“ rechnet die wirksamen Flächen und die Aufteilung des Zählers der Wohnung
// mit derselben Funktion wie die Berechnung nach; Heizung und Wechsel zur WG stehen, wie der Entwurf es festlegt.
test('Zimmer einer Wohnung: Beispiel nachgerechnet, Heizung, § 12 und Wechsel zur WG', async () => {
  const { effectiveRoomAreas } = await import('../../shared/rooms.ts')
  const areas = effectiveRoomAreas({ areaM2: 90 }, [{ id: 'a', areaM2: 20 }, { id: 'b', areaM2: 15 }, { id: 'c', areaM2: 25 }])
  assert.deepEqual([...areas.values()], [30, 22.5, 37.5])
  const t = GLOSSARY.roomOfFlat
  assert.match(exampled(t), /90 m² × 20\/60 = 30 m²/)
  assert.match(exampled(t), /22,5 m²/)
  assert.match(exampled(t), /37,5 m²/)
  assert.deepEqual([30 * 20 / 60, 30 * 15 / 60, 30 * 25 / 60], [10, 7.5, 12.5])
  assert.match(exampled(t), /10 m³, 7,5 m³ und 12,5 m³/)
  assert.match(t.needed, /§ 1 HeizkostenV/)
  assert.match(t.needed, new RegExp(`${valueAt(hkvCutNotByConsumption, LAW_AS_OF)} %`))
  assert.equal(valueAt(hkvCutNotByConsumption, LAW_AS_OF), 15)
  assert.match(t.needed, /§ 12 Abs\. 1 HeizkostenV/)
  assert.match(t.needed, /nach dieser Auslegung/)
  assert.doesNotMatch(t.needed, /Mietfuchs nennt den Betrag/)
  assert.match(t.needed, /Wechsel zur WG/)
  assert.match(t.needed, /Nutzungswechsel/)
  assert.match(t.needed, /§ 556 Abs\. 4 BGB/)
  assert.match(t.norm ?? '', /VIII ZR 69\/09/)
  for (const code of ['unit.rooms-area', 'rooms.outside-basis', 'rooms.household-cost', 'rooms.zero-area', 'rooms.zero-area-outside'] as const) {
    assert.ok(NOTICE_KINDS[code]?.terms?.includes('roomOfFlat'), code)
  }
})

// Länge der Erklärung im Popover (#765): Das Popover zeigt `short` und `example`, nicht `more`. Jede neue Regel gehört nach
// `more` (nur die Seite „Hilfe & Begriffe“), sonst wächst das Popover wieder zur Wand. Ausnahmen stehen mit Grund in einer
// Liste, die nur schrumpfen darf: Hält ein Eintrag die Grenze ein, muss er aus ihr heraus.
const SHORT_MAX_WORDS = 60
const SHORT_MAX_SENTENCES = 3
const EXAMPLE_MAX_WORDS = 45
type LengthException = { maxWords: number; why: string }
const SHORT_EXCEPTIONS = new Map<string, LengthException>([
  ['garageVat', { maxWords: 76, why: 'drei Pflichtangaben am Feld: was für die Kleinunternehmerregelung zählt, die Grenzen und die Garage als Nebenleistung der Wohnung' }],
])
// Beispiele, deren Kern auch nach dem Teilen an einer Satzgrenze (der Rest steht in `exampleMore`) über der Grenze liegt. `maxWords` ist die
// Obergrenze von heute: Die Liste darf nur schrumpfen, ein Beispiel in ihr auch nur kürzer werden.
const EXAMPLE_EXCEPTIONS = new Map<string, LengthException>([
  ['keyChange', { maxWords: 46, why: 'ein Wort über der Grenze; der dritte Satz ist die Aussage des Beispiels („bleibt es bei den Personen“) und gehört ans Feld' }],
  ['roomOfFlat', { maxWords: 61, why: 'der Kern sind die drei Anteile der Zimmer an den 90 m²; ohne sie zeigt das Beispiel nichts, die Wasserverteilung steht schon in `exampleMore`' }],
  ['hotWaterShare', { maxWords: 49, why: 'die Rechnung aus dem Volumen braucht Ausgangszahlen, Formel und Ergebnis; der Vergleich mit der Fläche und der Messung steht in `exampleMore`' }],
  ['rentalAccount', { maxWords: 50, why: 'der Kern ist die Folge der Bestätigung mit den Beträgen der beiden Abbuchungen; das Zurückstellen steht in `exampleMore`' }],
])


const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length
// Ein Satz endet an einem Punkt, Ausrufe- oder Fragezeichen vor einem Großbuchstaben oder einem Anführungszeichen unten,
// außer hinter einer Abkürzung („Abs.“, „Nr.“, „z. B.“); Zahlen vor dem Punkt („600 €.“) beenden ihn.
const ABBREVIATIONS = new Set(['Abs', 'Nr', 'Nrn', 'Art', 'ca', 'bzw', 'ggf', 'vgl', 'Rn', 'Tz', 'Ziff', 'Buchst', 'B', 'z', 'd', 'h', 'u', 'a', 'S', 'ff', 'f', 'Anl', 'usw', 'etc'])
const sentenceCount = (text: string): number => {
  let count = 1
  for (const m of text.trim().matchAll(/([\p{L}\d]*)[.!?]\s+(?=[A-ZÄÖÜ„])/gu)) if (!ABBREVIATIONS.has(m[1] ?? '')) count++
  return count
}

// Mit Punkten (`points`) zählen Satz und Punkte zusammen, bis 70 Wörter; ohne sind es 60.
const POINTS_MAX = 4
const POINT_MAX_WORDS = 16
const HEADING_MAX_WORDS = 6
const shortWords = (id: keyof typeof GLOSSARY): number => {
  const t: { short: string; points?: readonly string[] } = GLOSSARY[id]
  return wordCount([t.short, ...(t.points ?? [])].join(' '))
}
const shortLimit = (id: keyof typeof GLOSSARY): number => ('points' in GLOSSARY[id] ? 70 : SHORT_MAX_WORDS)

test('Lexikon: `short` hat höchstens 60 Wörter (mit Punkten 70) und drei Sätze, Ausnahmen nur aus der Liste', () => {
  const ids = Object.keys(GLOSSARY) as (keyof typeof GLOSSARY)[]
  const tooLong = (id: keyof typeof GLOSSARY) => shortWords(id) > shortLimit(id) || sentenceCount(GLOSSARY[id].short) > SHORT_MAX_SENTENCES
  const over = ids.filter((id) => tooLong(id) && !SHORT_EXCEPTIONS.has(id))
  assert.deepEqual(over.map((id) => `${id}: ${shortWords(id)} Wörter, ${sentenceCount(GLOSSARY[id].short)} Sätze`), [], `${over.length} Einträge zu lang; Neues gehört nach \`more\``)
  for (const [id, exception] of SHORT_EXCEPTIONS) {
    assert.ok(Object.hasOwn(GLOSSARY, id), `${id} gibt es nicht mehr; aus der Liste streichen`)
    assert.ok(tooLong(id as keyof typeof GLOSSARY), `${id} hält die Grenze ein; aus der Liste streichen`)
    assert.ok(shortWords(id as keyof typeof GLOSSARY) <= exception.maxWords, `${id} ist länger als die Ausnahme erlaubt`)
  }
})

test('Lexikon: Punkte höchstens vier und je 16 Wörter, Überschriften höchstens sechs Wörter ohne Doppelpunkt', () => {
  for (const [id, t] of Object.entries(GLOSSARY)) {
    const entry: Partial<Term> = t
    if (entry.points) {
      assert.ok(entry.points.length > 0 && entry.points.length <= POINTS_MAX, `${id}: ${entry.points.length} Punkte`)
      for (const point of entry.points) assert.ok(point.trim() === point && wordCount(point) <= POINT_MAX_WORDS, `${id}: Punkt zu lang oder leer: ${point}`)
    }
    for (const item of entry.more ?? []) {
      if (typeof item === 'string') continue
      assert.ok(item.heading.trim() && wordCount(item.heading) <= HEADING_MAX_WORDS, `${id}: Überschrift „${item.heading}“`)
      assert.ok(!/[:.]$/.test(item.heading), `${id}: Überschrift „${item.heading}“ endet mit Zeichen`)
      assert.ok(item.text.trim(), `${id}: leerer Abschnitt „${item.heading}“`)
    }
  }
})

test('Lexikon: `example` hat höchstens 45 Wörter, Ausnahmen nur aus der Liste', () => {
  const ids = Object.keys(GLOSSARY) as (keyof typeof GLOSSARY)[]
  const over = ids.filter((id) => wordCount(GLOSSARY[id].example) > EXAMPLE_MAX_WORDS && !EXAMPLE_EXCEPTIONS.has(id))
  assert.deepEqual(over.map((id) => `${id}: ${wordCount(GLOSSARY[id].example)} Wörter`), [], `${over.length} Beispiele zu lang`)
  for (const [id, exception] of EXAMPLE_EXCEPTIONS) {
    assert.ok(Object.hasOwn(GLOSSARY, id), `${id} gibt es nicht mehr; aus der Liste streichen`)
    const words = wordCount(GLOSSARY[id as keyof typeof GLOSSARY].example)
    assert.ok(words > EXAMPLE_MAX_WORDS, `${id} hält die Grenze ein; aus der Liste streichen`)
    assert.ok(words <= exception.maxWords, `${id} hat ${words} Wörter, die Ausnahme erlaubt ${exception.maxWords}`)
    assert.ok(exception.why.trim(), `${id}: Grund fehlt`)
  }
})

test('Lexikon: `more` ist eine Liste nichtleerer, verschiedener Absätze und Abschnitte', () => {
  for (const [id, t] of Object.entries(GLOSSARY)) {
    if (!('more' in t)) continue
    assert.ok(Array.isArray(t.more) && t.more.length > 0, `${id}: leeres \`more\``)
    const texts = explainedText({ short: '', more: t.more }).slice(1)
    for (const paragraph of texts) assert.ok(paragraph.trim() === paragraph && paragraph.length > 0, `${id}: leerer Absatz oder Leerzeichen am Rand`)
    assert.equal(new Set(texts).size, texts.length, `${id}: doppelter Absatz`)
  }
})

// Was der Nutzer am Feld (im Popover) sehen muss, steht nicht erst in „Hilfe & Begriffe“ (#765): Kürzungsrechte mit ihrer Zahl,
// die Ausschlüsse des Backups, die Kleinunternehmerregelung, die Rechte des Mieters bei der Kaution. Die übrigen Wächter dieser
// Datei prüfen die Vollständigkeit des ganzen Eintrags (`explained`, `exampled`).
test('Lexikon: das Sichtbare am Feld nennt Kürzungsrechte mit Zahl, Ausschlüsse und die Rechte des Mieters', () => {
  assert.match(visible(GLOSSARY.co2Split), /Aufteilung.*darf jeder Mieter.*um 3 % kürzen/)
  assert.match(visible(GLOSSARY.heatingCostOrdinance), /nicht nach Verbrauch.*um 15 % kürzen/)
  assert.match(visible(GLOSSARY.heatingCostOrdinance), /[Nn]icht fernablesbar.*um 3 %/)
  assert.match(visible(GLOSSARY.heatCostAllocator), /[Nn]icht fernablesbar.*um 3 % kürzen/)
  for (const part of ['API-Schlüssel', 'Passwort der Anmeldung', 'Zertifikat', 'automatischen Sicherungen']) assert.ok(visible(GLOSSARY.backup).includes(part), `Backup: ${part} fehlt am Feld`)
  assert.match(visible(GLOSSARY.garageVat), /Kleinunternehmerregelung.*25\.000 €.*100\.000 €/)
  assert.match(visible(GLOSSARY.garageVat), /Nebenleistung der Wohnung/)
  assert.match(visible(GLOSSARY.deposit), /darf der Mieter in drei gleichen Monatsraten zahlen/)
  assert.match(visible(GLOSSARY.rentCap), /Modernisierung.*Betriebskosten.*§§ 559 bis 560 BGB/)
  assert.match(visible(GLOSSARY.bankSuggestion), /Grün: Zahlung oder Kautionsbuchung schon erfasst/)
  assert.match(visible(GLOSSARY.rentIncreaseRequest), /Schweigt der Mieter, hat er nicht zugestimmt/)
  assert.match(visible(GLOSSARY.keyChange), /bleibt es bei den Personen/)
})

test('Lexikon: `exampleMore` ist eine Liste nichtleerer Absätze, und das Beispiel steht nie nur in der Fortsetzung', () => {
  for (const [id, t] of Object.entries(GLOSSARY)) {
    const entry: Partial<Term> = t
    if (!('exampleMore' in t)) continue
    assert.ok(Array.isArray(entry.exampleMore) && entry.exampleMore.length > 0, `${id}: leeres \`exampleMore\``)
    for (const paragraph of entry.exampleMore ?? []) assert.ok(paragraph.trim() === paragraph && paragraph.length > 0, `${id}: leerer Absatz`)
    assert.ok(t.example.trim(), `${id}: Fortsetzung ohne Beispiel`)
  }
})

// Das Beispiel im Popover ist für sich ein kleines Beispiel mit Ergebnis (#765): Wo `exampleMore` es fortsetzt, nennt `example`
// selbst die Folgerung. Das kann kein Wächter allgemein erkennen; er prüft hier je Eintrag den Satzteil, der das Ergebnis nennt,
// und verlangt für jeden neuen Eintrag mit `exampleMore` einen Satzteil. Er fängt nicht, ob der Satzteil inhaltlich passt, nur
// dass jemand ihn für diesen Eintrag ausgesucht hat. Dazu mindestens eine Zahl im Beispiel (bankPayer nennt nur einen Betrag).
const EXAMPLE_RESULT = new Map<string, RegExp>([
  ['noConnection', /tragen 400 € und 200 €/],
  ['cheapRent', /22,22 %/], ['creditOffset', /200,00 € erstatte ich Ihnen/], ['garageVat', /steuerpflichtiger Umsatz/], ['tenantPaidCosts', /3\.000 € Einnahmen/], ['vacancy', /133,33 €/],
  ['roomOfFlat', /37,5 m²/], ['notAgreedCosts', /500 € trägt der Vermieter/], ['caretakerTenant', /500 € tragen Sie/], ['consentPeriod', /Klage bis/],
  ['rentJustification', /bei keiner der drei darunter/], ['qualifiedRentSurvey', /nennt Gutachten und Mietspiegel samt Feld und Spanne/],
  ['bankImport', /nur den Eingang einzeln/], ['bankPayer', /grün vor/], ['rentalAccount', /als „Sonstiges“ beiseite/],
  ['bankSuggestion', /gelb mit dem Grund/], ['bankSetAside', /und buchen/], ['rentDue', /spätestens am Montag/],
  ['paymentOrder', /offen bleiben 500 €/], ['heatingCostOrdinance', /um 15 % kürzen/], ['operatingPower', /147,84 €/],
  ['heatCostAllocator', /also 210 €/], ['serviceUnits', /8 ct/], ['co2Deducted', /3\.933,01 €/], ['co2HalfSplit', /271,80 €/],
  ['tightMarket', /300,00 €/], ['co2Refund', /erstatten 240,00 €/], ['hotWaterShare', /27,75 %/], ['preCapture', /70 % an die Gruppe Wohnungen/],
  ['pipeHeat', /zahlen ihren Anteil mit/], ['heatingEstimate', /nur nach der Fläche verteilt/], ['billingInfo', /um 36 €/],
  ['monthlyConsumptionInfo', /281 kWh/], ['meterRest', /100 m³/], ['combinedLine', /verloren/], ['homeownersStatement', /Werbungskosten an/],
  ['homeownersFee', /2\.700 € als Werbungskosten abziehbar/], ['acquisitionRelatedCosts', /32\.400 €/], ['spread82b', /3\.333,33 €/],
  ['heatingPeriod', /01\.05\.2025–30\.04\.2026/], ['separateHeatingSettlement', /Nachzahlung 24,00 €/], ['fuelStock', /5\.650 €/],
  ['perUnitHeating', /beim OG 48 €/], ['boilerSwap', /525 € bleiben bei Ihnen/], ['heatDelivery', /Heizkosten sind 7\.350 €/],
  ['eInvoice', /59,50 €/], ['creditMovedOut', /überwiesen/], ['directDebit', /14\.04\.2026/], ['letterDates', /25\.03\.2026/],
  ['prepaymentInvoice', /100 € netto und 19 € Steuer als Guthaben/], ['vatOnBackPayment', /Voranmeldung für April/],
])

test('Lexikon: ein Beispiel mit `exampleMore` nennt sein Ergebnis selbst', () => {
  for (const [id, t] of Object.entries(GLOSSARY)) {
    const entry: Partial<Term> = t
    if (!entry.exampleMore) {
      assert.ok(!EXAMPLE_RESULT.has(id), `${id} hat kein \`exampleMore\` mehr; aus der Liste streichen`)
      continue
    }
    const result = EXAMPLE_RESULT.get(id) ?? assert.fail(`${id}: Beispiel mit Fortsetzung, aber ohne Satzteil für das Ergebnis in EXAMPLE_RESULT`)
    assert.match(t.example, result, `${id}: das Ergebnis steht nicht im Beispiel am Feld`)
    assert.ok((t.example.match(/\d[\d.,]*/g) ?? []).length >= 1, `${id}: keine Zahl im Beispiel`)
  }
})

// Die neu gefassten Beispiele am Feld (#765) rechnen für sich: dieselben Zahlen wie die ausführliche Fassung.
test('Lexikon: die kurzen Beispiele am Feld rechnen nach', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.005, `${a} != ${b}`)
  near(1050 * 422.4 / 3000, 147.84)
  near(158.4 + 237.6 + 26.4, 422.4)
  near(3845.51 + 87.5, 3933.01)
  near(216000 * 0.15, 32400)
  near(500 * 1.25, 625); near(200 * 0.8, 160); near(2100 * 785 / 7850, 210)
  near(1900 + 3150 + 2500 - 1800, 5750)
  near(200 * 0.4, 80); near(120 * 0.4, 48); near(3000 / 100, 30)
  near(10000 - 3000, 7000); near(60 * 200, 12000); near(60 / 200, 0.3)
  near(50 * 0.19, 9.5); near(50 + 9.5, 59.5); near(1823.4 - 1500, 323.4); near(6000 / 20000, 0.3)
  assert.match(GLOSSARY.operatingPower.example, /422,4 kWh.*147,84 €/)
  assert.match(GLOSSARY.heatCostAllocator.example, /625 Einheiten.*160.*785 von 7\.850.*210 €/)
  assert.match(GLOSSARY.acquisitionRelatedCosts.example, /216\.000 €.*32\.400 €/)
  assert.match(GLOSSARY.fuelStock.example, /5\.700 l für 5\.750 €.*5\.650 €/)
  assert.match(GLOSSARY.perUnitHeating.example, /30,0 kg je m².*80 €.*48 €/)
  assert.match(GLOSSARY.tightMarket.example, /240,00 €.*300,00 €/)
})

test('Schaden (#801, PR 7): kein Betrag am Schaden, Kaution und Versicherung über bestehende Wege, Rn. 61 nur bei Nachweis', () => {
  const t = GLOSSARY.damage
  assert.equal(t.title, 'Schaden')
  const all = `${explained(t)} ${exampled(t)} ${t.needed}`
  assert.match(all, /Kosten stehen nicht am Schaden/)
  // Von den Randnummern 60 bis 68 betrifft nur Rn. 67 Erstattungen (Durchsicht K3); Rn. 68 die Änderung der Bescheide.
  assert.match(all, /Gutschrift/)
  assert.match(all, /Zur Kaution/)
  assert.match(all, /nachweis/)
  // Rn. 61 vollständig (Durchsicht S2).
  assert.match(all, /beim Kauf weder vorhanden noch angelegt/)
  assert.match(all, /schuldhafte Handeln eines Dritten oder zufällig/)
  assert.match(all, /vertragsgemäßen Gebrauch des Mieters ist kein schuldhaftes Handeln/)
  assert.match(all, /zieht ihn aber nicht ab/)
  assert.match(all, /Auslegung/)
})

test('#316, Stufe 0: E-Rechnung 2026 und Option beenden rechnen ihre Beispiele nach, Termine aus dem Register', () => {
  const e = GLOSSARY.eInvoice2026
  // 2.400 € netto mit dem Regelsatz im Dezember 2026
  assert.equal(2400 * valueAt(ustgStandardRate, '2026-12-31') / 100, 456)
  assert.match(e.example, /2\.400 € netto und 456 € Umsatzsteuer/)
  // Termine: Nr. 1 bis 31.12.2026, Frist sechs Monate ab der Miete Dezember, Duldung bis 30.06.2027
  assert.equal(valueAt(ustgEInvoiceTransition, LAW_AS_OF).otherInvoiceUntil, '2026-12-31')
  assert.equal(valueAt(ustgInvoiceDueMonths, LAW_AS_OF), 6)
  assert.equal(valueAt(ustgEInvoiceTolerance, LAW_AS_OF), '2027-06-30')
  assert.match(visible(e), /Ab 01\.01\.2027 ausgestellt, muss sie eine E-Rechnung sein/)
  assert.match(visible(e), /spätestens am 30\.06\.2027/)
  // Am Feld: was Mietfuchs tut (S1-7; vorher: stellt keine aus)
  assert.match(visible(e), /Mietfuchs stellt sie beim Abschluss der Abrechnung aus/)
  for (const t of [e, GLOSSARY.optionEnd]) assert.doesNotMatch(JSON.stringify(t), /stellt keine Rechnung mit Umsatzsteuer|berichtigt keine/)
  // nichts, was die Spezifikation „nicht belegt“ nennt
  for (const unread of ['Anlage V 2026', 'VIII ZR 78/05', 'VIII ZR 251/05', 'C-332/14']) assert.ok(!JSON.stringify([e, GLOSSARY.optionEnd]).includes(unread), unread)
  const o = GLOSSARY.optionEnd
  assert.equal(6 * 190, 1140)
  assert.match(o.example, /6 × 190 € = 1\.140 €/)
  assert.match(explained(o), /§ 14c Abs\. 1 Satz 2 UStG.*§ 14c Abs\. 1 Satz 3 UStG/s)
})

// Durchsicht Steuer T2 (#802): Der Mietvertrag liegt im Steuer-ZIP unter „00 Dauerunterlagen“ (PERMANENT_FOLDER), nicht
// mehr unter „Verträge“; das Beispiel des Lexikons nennt den Ordner, den das ZIP wirklich hat.
test('Lexikon: das Beispiel der Dokumentenablage nennt den Ordner der Dauerunterlagen', () => {
  const example = GLOSSARY.documentArchive.example
  assert.match(example, /im Ordner „00 Dauerunterlagen“/)
  assert.doesNotMatch(example, /im Ordner „Verträge“/)
})

test('#316 E19: Abrechnungsfrist bei Gewerbe mit Urteil und § 578 BGB, ohne Ausschlussfrist', () => {
  const t = GLOSSARY.commercialSettlementDeadline
  assert.match(t.norm ?? '', /BGH XII ZR 22\/07|XII ZR 22\/07/)
  assert.match(t.norm ?? '', /§ 578 BGB/)
  assert.doesNotMatch(explainedText(t).join(' '), /Ausschlussfrist/)
})

// #932: Den Weg über den Eingang nennt der Begriff neben dem Kostenformular.
test('Teilweise selbstgenutztes Gebäude: „Betrifft (für die Steuer)“ gibt es auch beim Buchen im Eingang (#932)', () => {
  assert.match(GLOSSARY.mixedUse.needed, /Eingang/)
})

// Durchsicht S3 zu #897: Lexikon, Anleitung und Changelog nennen auch den Fall ohne Kautionsbuchungen (der Kautionsstatus
// „erhalten“ oder „teilweise erhalten“) und den Weg, den Satz zur Kaution loszuwerden. Den Changelog liest dieser Test nicht,
// sonst gehörte die Datei zu den DOC_TESTS der CI.
test('#897, Durchsicht S3: Satz zur Kaution auch ohne Buchungen erklärt, mit dem Weg, ihn loszuwerden', async () => {
  const { GUIDES } = await import('../../shared/guides.ts')
  const term = GLOSSARY.creditMovedOut
  const entry = [term.short, term.example, ...(term.exampleMore ?? []), term.needed].join(' ')
  const guide = GUIDES.deposit.result.join(' ')
  for (const [where, text] of [['Lexikon', entry], ['Anleitung', guide]] as const) {
    assert.match(text, /Kautionsstatus/, where)
    assert.match(text, /„erhalten“ oder „teilweise erhalten“/, where)
    assert.match(text, /„zurückgezahlt“/, where)
    assert.match(text, /Rückzahlung/, where)
  }
})

// #945, Durchsicht: Der Tag des Einzugs rechnet ab dem Datum des Briefs (`debitDateOf`), nicht ab dem Zugang; wer später
// verschickt, trägt das Versanddatum ein.
test('#945: Lexikon „Nachzahlung bei Lastschrift“ nennt den Bezugspunkt des Einzugstags', () => {
  assert.match(GLOSSARY.directDebit.needed ?? '', /Der Tag des Einzugs rechnet ab dem Datum des Briefs\. Verschicken Sie den Brief an diesem Tag, oder tragen Sie das Versanddatum ein\./)
})
