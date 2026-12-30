// §§ 5a, 5b, 5d CO2KostAufG in der Abrechnung (Heizung PR 18, #215): CO₂-Kosten nach Anfall, Netzentgelte und
// Biobrennstoff als Abzugszeilen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAI, codesOf, delivery, item, partsOf, plant, reliefOf, settle, sumOf, textOf, textsOf } from '../testing/halfSplitSnapshot.ts'
import { periodKey } from '../../shared/period.ts'
import type { ComputedSettlement } from '../src/calc.ts'
import { valueAt } from '../../shared/law/register.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { degreeDayPermille } from '../../shared/degreeDays.ts'

test('Heizperiode 01.05.2027–30.04.2028: 530 ‰ ab 2028 hälftig, Stufe 60 % davor → 547 ‰ (Entwurf 3.9, 4.7)', () => {
  const r = settle('2027-05')
  // L = 773,79 € · 54,7 % = 423,26 €; Abzug nach Anteil am Brennstoff 50/30/20 %, Restcent an B.
  assert.deepEqual([reliefOf(r, 'ta', 'co2Relief'), reliefOf(r, 'tb', 'co2Relief'), reliefOf(r, 'tc', 'co2Relief')], [-21163, -12698, -8465])
  assert.deepEqual(partsOf(r, 'co2:hp:2027-05'), [{ reason: 'co2Share', cents: 42326 }])
  assert.equal(sumOf(r), 900000)
  const co2 = r.heating?.[0]?.co2 ?? assert.fail('keine Bewertung')
  assert.ok(Math.abs((co2.landlordPermille ?? 0) - 547) < 1e-9)
  assert.deepEqual(co2.adjustments, ['halfSplit'])
  assert.deepEqual(co2.halfSplit && { ...co2.halfSplit, co2SharePermille: Math.round(co2.halfSplit.co2SharePermille) }, { co2SharePermille: 530, landlordGridFeeCents: null, landlordBioCents: 0, basis: 'existing', twoFamily: null })
  const text = textOf(r, 'co2.half-split')
  assert.match(text, /am 01\.03\.2027 nach § 43 Abs\. 1 GModG eingebaut/)
  assert.match(text, /53 % der CO₂-Kosten/)
  // Prüfung K2: die Grenze beim Biobrennstoff; S11: die Lesart nach Anfall mit der Gegenstimme der Begründung.
  assert.match(text, /höchstens für 30 % des verbrauchten Brennstoffs/)
  assert.match(text, /nennt für die CO₂-Kosten nur den Stichtag/)
  assert.match(text, /BT-Drs\. 21\/6278, S\. 124/)
  assert.match(text, /Wohnraum/)
  assert.match(text, /Härtefall nach § 5d Abs\. 1/)
  // Prüfung M10: die Hybridheizung als Auslegung, nicht als Tatsache.
  assert.match(text, /Bei einer Hybridheizung .* Das ist eine Auslegung; ausdrücklich regeln Gesetz und Begründung diesen Fall nicht\./)
  assert.ok(r.legalBasis.values?.some((v) => v.id === 'co2.half-split' && v.validFrom === '2028-01-01'))
  assert.ok(r.legalBasis.values?.some((v) => v.id === 'gmodg.heating-43'))
  assert.ok(r.legalBasis.rules.some((x) => x.code === 'co2-half-split'))
})

test('Vor 2028 und ohne Merkmal: keine Frage an das Register, keine Zahl anders (Wer nichts einstellt …)', () => {
  const vorher = settle('2026-05', { costItems: [item({ id: 'gas', period: periodKey('2026-05') })], fuelDeliveries: [delivery({ invoiceFrom: '2026-05-01', invoiceTo: '2027-04-30', label: 'Gas 2026/2027' })] })
  assert.ok(!(vorher.legalBasis.values ?? []).some((v) => v.id.startsWith('co2.half-split') || v.id === 'gmodg.heating-43'))
  assert.ok(!codesOf(vorher).some((c) => c.startsWith('co2.half-split')))
  const ohne = settle('2027-05', { heatingPlants: [plant({ gmodg43InstalledOn: null })] })
  assert.deepEqual([reliefOf(ohne, 'ta', 'co2Relief'), reliefOf(ohne, 'tb', 'co2Relief'), reliefOf(ohne, 'tc', 'co2Relief')], [-23214, -13928, -9285])
  assert.ok(!(ohne.legalBasis.values ?? []).some((v) => v.id.startsWith('co2.half-split') || v.id === 'gmodg.heating-43'))
  assert.ok(!codesOf(ohne).some((c) => c.startsWith('co2.half-split')))
  assert.equal(ohne.heating?.[0]?.co2?.halfSplit, undefined)
})

test('§ 9 kürzt nur den Teil nach Stufen; der Hinweis sagt das im Wortlaut der Gegenprüfung (Abweichung 5, M6)', () => {
  const r = settle('2027-05', { heatingPlants: [plant({ restriction: 'building' })] })
  const co2 = r.heating?.[0]?.co2 ?? assert.fail('keine Bewertung')
  assert.ok(Math.abs((co2.landlordPermille ?? 0) - (300 * 0.47 + 500 * 0.53)) < 1e-9)
  const text = textOf(r, 'co2.restriction')
  assert.match(text, /nicht die Hälfte nach § 5a, weil § 9 Abs\. 1 CO2KostAufG den Anteil ‚nach § 5, 6, 7 oder 8‘ nennt und § 5a nicht/)
  assert.match(text, /‚in Abweichung von § 5 Absatz 2‘ \(§ 5a Abs\. 3 Nr\. 2\)/)
  assert.match(text, /§ 6 Abs\. 1 Satz 2 und Abs\. 2 Satz 1/)
  assert.doesNotMatch(text, /§ 7 Abs\. 1/)
  assert.doesNotMatch(text, /§§ 5 bis 8/)
  // Ohne Heizung nach § 43 bleibt der Text wie bisher.
  assert.doesNotMatch(textOf(settle('2027-05', { heatingPlants: [plant({ restriction: 'building', gmodg43InstalledOn: null })] }), 'co2.restriction'), /§ 5a/)
})

test('Notfalleinbau am 15.06.2027 (Review Focus 1): in dieser Heizperiode keine Teilung, der Hinweis nennt § 5a Abs. 4', () => {
  const r = settle('2027-05', { heatingPlants: [plant({ gmodg43InstalledOn: '2027-06-15', emergencyInstall: true })] })
  assert.ok(Math.abs((r.heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
  assert.match(textOf(r, 'co2.half-split'), /bis 15\.06\.2028 \(§ 5a Abs\. 4 Satz 1 CO2KostAufG\)/)
  // In der nächsten Heizperiode ab dem 16.06.2028.
  const danach = settle('2028-05', {
    heatingPlants: [plant({ gmodg43InstalledOn: '2027-06-15', emergencyInstall: true })],
    costItems: [item({ id: 'gas', period: periodKey('2028-05') })],
    fuelDeliveries: [delivery({ invoiceFrom: '2028-05-01', invoiceTo: '2029-04-30', label: 'Gas 2028/2029', gridFeeCents: 30000, bioCostCents: 0 })],
  })
  const p = danach.heating?.[0]?.co2?.landlordPermille ?? 0
  assert.ok(p > 500 && p < 600, `teilweise geteilt: ${p}`)
})

test('Notfalleinbau genau zwölf Monate vor dem 01.01.2028: Teilung ab 2028, als Auslegung genannt (Prüfung S14)', () => {
  const r = settle('2027-05', { heatingPlants: [plant({ gmodg43InstalledOn: '2027-01-01', emergencyInstall: true })] })
  assert.ok(Math.abs((r.heating?.[0]?.co2?.landlordPermille ?? 0) - 547) < 1e-9)
  assert.match(textOf(r, 'co2.half-split'), /genau zwölf Monate vor dem 01\.01\.2028 eingebaut.*„Havarie im Verlauf des Jahres 2027“.*das ist eine Auslegung/)
})

test('§ 5b: Neubau mit Bauantrag vor dem 13.05.2026 → Stufen (Entwurf 12.2)', () => {
  const r = settle('2027-05', { heatingPlants: [plant({ newBuildingFirstUse: '2027-04-01', buildingApplicationBefore20260513: true })] })
  assert.ok(Math.abs((r.heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
  assert.match(textOf(r, 'co2.half-split'), /§ 5b Satz 2 CO2KostAufG/)
  // Unbekannter Bauantrag: hälftig, mit Rückfrage.
  const unklar = settle('2027-05', { heatingPlants: [plant({ newBuildingFirstUse: '2027-04-01' })] })
  assert.ok(Math.abs((unklar.heating?.[0]?.co2?.landlordPermille ?? 0) - 547) < 1e-9)
  assert.match(textOf(unklar, 'co2.half-split'), /Ob der Bauantrag vor dem 13\.05\.2026 gestellt wurde, ist nicht angegeben/)
  assert.equal(unklar.heating?.[0]?.co2?.halfSplit?.basis, 'newBuilding')
  // Durchsicht K4: im Neubau zählt die Inbetriebnahme, § 43 Abs. 1 GModG gilt dort nicht unmittelbar.
  const text = textOf(unklar, 'co2.half-split')
  assert.match(text, /Die Gas-, Öl- oder Flüssiggasheizung ging am 01\.03\.2027 in Betrieb; im Neubau gilt § 5a entsprechend \(§ 5b CO2KostAufG\)\./)
  assert.doesNotMatch(text, /nach § 43 Abs\. 1 GModG eingebaut/)
})

// Heizperiode 01.05.2027–30.04.2028, Heizung nach § 43 seit 01.03.2027, Abrechnungsfrist 30.04.2029.
const zfh = (tightMarket: boolean | null, notice: string | null, contractDate?: string, tightMarketTo?: string, gridFeeCents: number | null = null) => settle('2027-05', {
  properties: [{ id: 'objekt-1', kind: 'zfh', cableBuiltBeforeDec2021: null, tightMarket, ...(tightMarketTo ? { tightMarketFrom: '2020-01-01', tightMarketTo } : {}), periodRules: { startMonth: 5, changes: [] } }],
  units: [
    { id: 'a', name: 'Oben', areaM2: 300, participates: true, propertyId: 'objekt-1' },
    { id: 'b', name: 'Unten', areaM2: 300, participates: false, selfUsed: true, selfPersons: 1, propertyId: 'objekt-1' },
  ],
  tenancies: [{
    id: 'ta', unitId: 'a', tenantName: 'Mieter A', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
    ...(notice ? { halfSplitNoticeOn: notice } : {}), ...(contractDate ? { contractDate } : {}),
  }],
  heatingPlants: [plant()],
  fuelDeliveries: [delivery({ gridFeeCents })],
})

test('§ 5d Abs. 3: Zweifamilienhaus mit Eigennutzung → Stufen; angespannter Markt → hälftig (Entwurf 12.2)', () => {
  const ausnahme = zfh(false, '2027-04-01')
  assert.ok(Math.abs((ausnahme.heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
  assert.deepEqual(ausnahme.heating?.[0]?.co2?.adjustments, ['twoFamily'])
  assert.equal(ausnahme.heating?.[0]?.co2?.halfSplit?.twoFamily, 'excepted')
  const text = textOf(ausnahme, 'co2.half-split-two-family')
  assert.match(text, /nur die CO₂-Kosten nach dem Stufenmodell/)
  // Prüfung S9: das Gebiet, nicht die Gemeinde; S12: die Mitteilung als Voraussetzung ist Auslegung.
  assert.match(text, /Das Gebäude liegt nach Ihrer Angabe in dieser Heizperiode in keinem Gebiet/)
  assert.match(text, /dass die Mitteilung auch für Abs\. 3 nötig ist, ist eine Auslegung/)
  const angespannt = zfh(true, '2027-04-01')
  assert.ok(Math.abs((angespannt.heating?.[0]?.co2?.landlordPermille ?? 0) - 547) < 1e-9)
  assert.match(textOf(angespannt, 'co2.half-split-two-family'), /angespanntem Wohnungsmarkt/)
  assert.match(textOf(zfh(null, '2027-04-01'), 'co2.half-split-two-family'), /§ 556d BGB.*§ 558 Abs\. 3 BGB.*§ 577a Abs\. 2 BGB/)
  assert.match(textOf(zfh(false, null), 'co2.half-split-two-family'), /in Textform/)
  // Vertrag seit 2020, Einbau 2027: Mitteilung mit der Abrechnung genügt (§ 5d Abs. 4 Satz 2, Abweichung 3).
  const mitAbrechnung = zfh(false, '2028-06-15')
  assert.ok(Math.abs((mitAbrechnung.heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
  // Vertrag erst nach dem Einbau (Satz 1): Eine Mitteilung nach Beginn der Heizperiode zählt nicht (Satz 4).
  const spaet = zfh(false, '2027-06-01', '2027-04-01')
  assert.ok(Math.abs((spaet.heating?.[0]?.co2?.landlordPermille ?? 0) - 547) < 1e-9)
  assert.match(textOf(spaet, 'co2.half-split-two-family'), /§ 5d Abs\. 4 Satz 4/)
  // Durchsicht K3: Die Mitteilung mit der Abrechnung nennt die Begründung als Regelfall; Satz 4 ist eine Lesart.
  assert.match(textOf(mitAbrechnung, 'co2.half-split-two-family'), /reicht die Mitteilung bei der ersten Geltendmachung \(§ 5d Abs\. 4 Satz 2 CO2KostAufG\); dafür genügt nach der Begründung in der Regel die Mitteilung mit dieser Abrechnung/)
  assert.match(textOf(zfh(false, null), 'co2.half-split-two-family'), /genügt nach der Begründung in der Regel die Mitteilung mit dieser Abrechnung/)
  assert.match(textOf(spaet, 'co2.half-split-two-family'), /vor Beginn der Heizperiode zugehen muss; das ist eine Auslegung/)
  // Verordnung bis 31.03.2027 (vor der Heizperiode): nicht mehr angespannt (Abweichung 4).
  assert.ok(Math.abs((zfh(true, '2027-04-01', undefined, '2027-03-31').heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
})

test('§ 5d Abs. 3: Eine dritte Einheit ohne Fläche ist eine Wohnung, wenn dort in der Zeit außerhalb jemand wohnte (#1428)', () => {
  // Zwei Wohnungen, eine selbst bewohnt, dazu g ohne Fläche, bis 31.10.2027 außerhalb der Abrechnung und danach leer. Bewohnt mit
  // einer Person sind es drei Wohnungen, die Ausnahme gilt nicht; mit 0 Personen (Garage) bleibt es bei zwei.
  const third = (persons: number) => settle('2027-05', {
    properties: [{ id: 'objekt-1', kind: 'zfh', cableBuiltBeforeDec2021: null, tightMarket: false, periodRules: { startMonth: 5, changes: [] } }],
    units: [
      { id: 'a', name: 'Oben', areaM2: 300, participates: true, propertyId: 'objekt-1' },
      { id: 'b', name: 'Unten', areaM2: 300, participates: false, selfUsed: true, selfPersons: 1, propertyId: 'objekt-1' },
      { id: 'g', name: 'Hof', areaM2: 0, participates: false, usageChanges: [{ from: '2027-11-01', usage: 'vermietet' }], propertyId: 'objekt-1' },
    ],
    tenancies: [
      { id: 'ta', unitId: 'a', tenantName: 'Mieter A', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], halfSplitNoticeOn: '2027-04-01' },
      { id: 'tg', unitId: 'g', tenantName: 'Mieter G', persons, personHistory: [], start: '2020-01-01', end: '2027-10-31', prepayments: [], prepaymentOverrides: {}, baseRents: [] },
    ],
    heatingPlants: [plant()],
  })
  assert.equal(codesOf(third(0)).includes('co2.half-split-two-family'), true)
  assert.equal(codesOf(third(1)).includes('co2.half-split-two-family'), false)
})

test('§ 5d Abs. 3: zwei Heizungen im Zweifamilienhaus sind keine gemeinsame Wärmeversorgung (Prüfung M9)', () => {
  const r = settle('2027-05', {
    properties: [{ id: 'objekt-1', kind: 'zfh', cableBuiltBeforeDec2021: null, tightMarket: false, periodRules: { startMonth: 5, changes: [] } }],
    units: [
      { id: 'a', name: 'Oben', areaM2: 300, participates: true, propertyId: 'objekt-1' },
      { id: 'b', name: 'Unten', areaM2: 300, participates: false, selfUsed: true, selfPersons: 1, propertyId: 'objekt-1' },
    ],
    tenancies: [{ id: 'ta', unitId: 'a', tenantName: 'Mieter A', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], halfSplitNoticeOn: '2027-04-01' }],
    heatingPlants: [plant({ units: [{ unitId: 'a', heatedAreaM2: null }] })],
  })
  assert.ok(!codesOf(r).includes('co2.half-split-two-family'))
  // Nur Oben (300 m²) an der Anlage: 80,4 kg je m², Stufe 95 %, gemischt 950 · 0,47 + 500 · 0,53 = 711,5 ‰.
  assert.ok(Math.abs((r.heating?.[0]?.co2?.landlordPermille ?? 0) - 711.5) < 1e-9)
})

test('Messdienst: der Hinweis verlangt den Abzug durch den Vermieter, geprüft in der Abrechnung des Messdienstes (Prüfung S10)', () => {
  const r = settle('2027-05', {
    heatingPlants: [plant({ method: 'service' })],
    costItems: [item({ id: 'hz', description: 'Heizung laut Messdienst', key: 'amounts', tenancyAmounts: { ta: 450000, tb: 270000, tc: 180000 }, fuelDeliveryId: null, heatingPart: undefined })],
    fuelDeliveries: [],
  })
  const text = textOf(r, 'co2.half-split')
  assert.match(text, /müssen Sie von den Heizkosten abziehen, bevor verteilt wird \(§ 7 Abs\. 5 CO2KostAufG\); rechnet ein Messdienst für Sie ab, prüfen Sie das in seiner Abrechnung/)
  assert.doesNotMatch(text, /Der Messdienst muss/)
})

// ---------- Netzentgelte und Biobrennstoff (§ 5a Abs. 1, 3, § 7 Abs. 5) ----------

test('Netzentgelte 300 €: 530 ‰ fallen ab 2028 an, der Vermieter trägt 79,50 €, verteilt nach dem Brennstoff', () => {
  const r = settle('2027-05', { fuelDeliveries: [delivery({ gridFeeCents: 30000 })] })
  assert.deepEqual([reliefOf(r, 'ta', 'gmodgRelief'), reliefOf(r, 'tb', 'gmodgRelief'), reliefOf(r, 'tc', 'gmodgRelief')], [-3975, -2385, -1590])
  assert.deepEqual(partsOf(r, 'gmodg:hp:2027-05'), [{ reason: 'gmodgShare', cents: 7950 }])
  assert.equal(sumOf(r), 900000)
  // Die CO₂-Aufteilung bleibt, wie sie war.
  assert.deepEqual([reliefOf(r, 'ta', 'co2Relief'), reliefOf(r, 'tb', 'co2Relief'), reliefOf(r, 'tc', 'co2Relief')], [-21163, -12698, -8465])
  const h = r.heating?.[0]?.co2?.halfSplit ?? assert.fail('keine Angaben zu § 5a')
  assert.deepEqual([h.landlordGridFeeCents, h.landlordBioCents], [7950, 0])
  const zeile = r.statements[0]?.rows.find((row) => row.kind === 'gmodgRelief') ?? assert.fail('keine Zeile')
  assert.equal(zeile.description, 'Netzentgelte und Biobrennstoff: Anteil des Vermieters (§ 5a CO2KostAufG)')
  assert.match(zeile.steps?.[0]?.value ?? '', /^Netzentgelte 79,50 €/)
  assert.ok(!codesOf(r).includes('co2.half-split-missing'))
})

test('Review Focus 3: Die Zwischenrechnung bis 31.12.2027 bleibt beim Mieter, die Schlussrechnung wird für ihren Teil geteilt', () => {
  const r = settle('2027-05', {
    costItems: [
      item({ id: 'gasA', amountCents: 200000, fuelDeliveryId: 'A' }),
      item({ id: 'gasB', amountCents: 700000, fuelDeliveryId: 'B', period: periodKey('2028-05') }),
    ],
    fuelDeliveries: [
      delivery({ id: 'A', label: 'Gas bis 31.12.2027', invoiceFrom: '2027-10-15', invoiceTo: '2027-12-31', emissionsKg: 3000, co2CostCents: 10000, gridFeeCents: 5000 }),
      delivery({ id: 'B', label: 'Gas 2028', invoiceFrom: '2028-01-01', invoiceTo: '2028-10-14', emissionsKg: 12000, co2CostCents: 40000, gridFeeCents: 20000 }),
    ],
  })
  const table = valueAt(hkvDegreeDays, '2027-05-01')
  const anteilB = degreeDayPermille([{ from: '2028-01-01', to: '2028-04-30' }], table) / degreeDayPermille([{ from: '2028-01-01', to: '2028-10-14' }], table)
  assert.deepEqual(partsOf(r, 'gmodg:hp:2027-05'), [{ reason: 'gmodgShare', cents: Math.round(20000 * anteilB * 0.5) }])
})

test('Ohne Netzentgelte an der Gasrechnung: Warnung mit 3 % je Mieter, keine Zeile (Abweichung 9)', () => {
  const r = settle('2027-05')
  const n = r.notices.find((x) => x.code === 'co2.half-split-missing') ?? assert.fail('keine Warnung')
  assert.equal(n.level, 'warning')
  assert.match(n.text, /fehlen die Netzentgelte/)
  assert.match(n.text, /§ 7 Abs\. 5 Satz 3, Abs\. 4 CO2KostAufG/)
  // Die Beträge der Kürzung je Mieter (Entwurf 6.5): 3 % seiner Heizkosten nach Abzug.
  assert.match(n.text, /hier: Mieter A \(A\) 128,65 €/)
  assert.equal(reliefOf(r, 'ta', 'gmodgRelief'), 0)
})

test('Biobrennstoff fehlt an einer Gasrechnung ab 2029: Warnung im Wortlaut der Gegenprüfung (Prüfung M7, R18-3)', () => {
  const r = settle('2028-05', {
    costItems: [item({ id: 'gas', period: periodKey('2028-05') })],
    fuelDeliveries: [delivery({ invoiceFrom: '2028-05-01', invoiceTo: '2029-04-30', label: 'Gas 2028/2029', gridFeeCents: 30000 })],
  })
  const texte = textsOf(r, 'co2.half-split-missing')
  assert.equal(texte.length, 1)
  const t = texte[0] ?? ''
  assert.match(t, /fehlen die Kosten des Pflichtanteils an Biobrennstoff/)
  assert.match(t, /höchstens für 30 % des verbrauchten Brennstoffs/)
  assert.match(t, /etwa weil die Pflicht ganz anders erfüllt ist \(§ 43 Abs\. 3 bis 5, § 45 Abs\. 2 GModG\) oder noch nicht gilt \(§ 43 Abs\. 1 und 7 GModG\), tragen Sie 0 ein/)
  assert.match(t, /fordern Sie ihn beim Lieferanten an; er muss ihn ausweisen \(§ 3 Abs\. 1 Nr\. 6 CO2KostAufG\)/)
  // Mit der 0 entfällt die Warnung, und gezählt werden nur die Netzentgelte.
  const null0 = settle('2028-05', {
    costItems: [item({ id: 'gas', period: periodKey('2028-05') })],
    fuelDeliveries: [delivery({ invoiceFrom: '2028-05-01', invoiceTo: '2029-04-30', label: 'Gas 2028/2029', gridFeeCents: 30000, bioCostCents: 0 })],
  })
  assert.ok(!codesOf(null0).includes('co2.half-split-missing'))
  assert.deepEqual(partsOf(null0, 'gmodg:hp:2028-05'), [{ reason: 'gmodgShare', cents: 15000 }])
  // Ein Betrag ab 2029: hälftig für den Teil ab dem 01.01.2029.
  const mitBio = settle('2028-05', {
    costItems: [item({ id: 'gas', period: periodKey('2028-05') })],
    fuelDeliveries: [delivery({ invoiceFrom: '2028-05-01', invoiceTo: '2029-04-30', label: 'Gas 2028/2029', gridFeeCents: 0, bioCostCents: 10000 })],
  })
  const table = valueAt(hkvDegreeDays, '2028-05-01')
  const ab2029 = degreeDayPermille([{ from: '2029-01-01', to: '2029-04-30' }], table) / degreeDayPermille([{ from: '2028-05-01', to: '2029-04-30' }], table)
  assert.deepEqual(partsOf(mitBio, 'gmodg:hp:2028-05'), [{ reason: 'gmodgShare', cents: Math.round(10000 * ab2029 * 0.5) }])
})

test('Review Focus 4: Ölheizung nach § 43 ab 2029, Biobrennstoff aus dem Vorrat → Warnung statt stiller Null', () => {
  const r = settle('2028-05', {
    heatingPlants: [plant({ energy: 'oil' })],
    costItems: [item({ id: 'oel', period: periodKey('2028-05'), description: 'Heizöl', fuelDeliveryId: null })],
    fuelDeliveries: [],
  })
  const t = textOf(r, 'co2.half-split-missing')
  assert.match(t, /Vorrat/)
  assert.match(t, /ganz anders erfüllt/)
  // Ist an jeder Lieferung 0 eingetragen, gibt es keinen Pflichtanteil im Tank und keine Warnung (Abweichung 9, 10).
  const ohneBio = settle('2028-05', {
    heatingPlants: [plant({ energy: 'oil' })],
    costItems: [item({ id: 'oel', period: periodKey('2028-05'), description: 'Heizöl', fuelDeliveryId: null })],
    fuelDeliveries: [delivery({ id: 'oel1', label: 'Heizöl', invoiceFrom: null, invoiceTo: null, deliveredAt: '2028-09-01', quantity: 3000, quantityUnit: 'l', bioCostCents: 0 })],
  })
  assert.ok(!codesOf(ohneBio).includes('co2.half-split-missing'))
  // Vor 2029 gibt es beim Vorrat noch nichts zu teilen.
  const vorher = settle('2027-05', {
    heatingPlants: [plant({ energy: 'oil' })],
    costItems: [item({ id: 'oel', description: 'Heizöl', fuelDeliveryId: null })],
    fuelDeliveries: [],
  })
  assert.ok(!codesOf(vorher).includes('co2.half-split-missing'))
})

// Durchsicht S3: Brennstoff, der vor 2029 geliefert wurde, enthält keinen Pflichtanteil an Biobrennstoff. Eine
// solche Lieferung liegt oft in einer abgeschlossenen Heizperiode und ist gesperrt; fehlt dort die Angabe, gäbe es
// sonst eine dauerhafte Warnung samt Kürzung ohne Ausweg.
test('Vorrat ab 2029: nur Lieferungen ab dem 01.01.2029 brauchen die Angabe zum Biobrennstoff', () => {
  const oel = (deliveries: ReturnType<typeof delivery>[]) => settle('2029-05', {
    heatingPlants: [plant({ energy: 'oil' })],
    costItems: [item({ id: 'oel', period: periodKey('2029-05'), description: 'Heizöl', fuelDeliveryId: null })],
    fuelDeliveries: deliveries,
  })
  const alt = delivery({ id: 'alt', label: 'Heizöl 2028', invoiceFrom: null, invoiceTo: null, deliveredAt: '2028-09-01', quantity: 3000, quantityUnit: 'l', bioCostCents: null })
  const neu = (bioCostCents: number | null) => delivery({ id: 'neu', label: 'Heizöl 2029', invoiceFrom: null, invoiceTo: null, deliveredAt: '2029-09-01', quantity: 3000, quantityUnit: 'l', bioCostCents })
  assert.ok(!codesOf(oel([alt, neu(0)])).includes('co2.half-split-missing'))
  assert.ok(!codesOf(oel([alt])).includes('co2.half-split-missing'))
  assert.match(textOf(oel([alt, neu(null)]), 'co2.half-split-missing'), /an jeder Lieferung ab dem 01\.01\.2029 beim Biobrennstoff/)
})

test('Contracting mit Gas (Abweichung 11): Netzentgelte nach dem Brennstoff des Lieferanten', () => {
  // snapshotFor macht daraus über asBilledPlant (PR 16) energy 'districtHeating' mit fuelEnergy 'gas'.
  const r = settle('2027-05', { heatingPlants: [plant({ contracting: true })], fuelDeliveries: [delivery({ gridFeeCents: 30000 })] })
  assert.deepEqual(partsOf(r, 'gmodg:hp:2027-05'), [{ reason: 'gmodgShare', cents: 7950 }])
  assert.match(textOf(r, 'co2.half-split'), /Contractor/)
  // Contracting mit Heizöl: keine Netzentgelte zu teilen, auch wenn eine Zahl dasteht.
  const oel = settle('2027-05', { heatingPlants: [plant({ contracting: true, energy: 'oil' })], fuelDeliveries: [delivery({ gridFeeCents: 30000 })] })
  assert.deepEqual(partsOf(oel, 'gmodg:hp:2027-05'), [])
  // Durchsicht S2: Den Biobrennstoff muss der Contractor ausweisen, die Netzentgelte nennt das Gesetz dort nicht.
  const text = textOf(r, 'co2.half-split')
  assert.match(text, /Den Preisbestandteil für Biobrennstoff muss der Contractor ausweisen \(§ 3 Abs\. 1 Nr\. 6, Abs\. 4 CO2KostAufG\)\. Die Netzentgelte seiner Gaslieferung fordern Sie bei ihm an; eine Pflicht, sie Ihnen auszuweisen, nennt das Gesetz nicht\./)
  assert.doesNotMatch(text, /müssen auf seiner Rechnung stehen/)
  // Durchsicht K2: Netzentgelte nur bei Gas.
  const oelText = textOf(oel, 'co2.half-split')
  assert.doesNotMatch(oelText, /Gasnetzentgelte und|Netzentgelte seiner|Hälfte der Netzentgelte/)
  assert.match(oelText, /Den Preisbestandteil für Biobrennstoff muss der Contractor ausweisen/)
  assert.match(oelText, /tragen Sie die Hälfte der CO₂-Kosten/)
})

test('Zweifamilienhaus mit Ausnahme: keine Netzentgelte beim Vermieter (§ 5d Abs. 3: „nur die Kohlendioxidkosten“)', () => {
  const r = zfh(false, '2027-04-01', undefined, undefined, 30000)
  assert.equal(reliefOf(r, 'ta', 'gmodgRelief'), 0)
  assert.deepEqual(partsOf(r, 'gmodg:hp:2027-05'), [])
  assert.ok(!codesOf(r).includes('co2.half-split-missing'))
  // Ohne Ausnahme (angespannter Markt) werden sie geteilt.
  assert.ok(reliefOf(zfh(true, '2027-04-01', undefined, undefined, 30000), 'ta', 'gmodgRelief') < 0)
})

test('Netzentgelte auch ohne CO₂-Aufteilung: fehlen die CO₂-Angaben, wird trotzdem geteilt', () => {
  const r = settle('2027-05', { fuelDeliveries: [delivery({ gridFeeCents: 30000, emissionsKg: null, co2CostCents: null })] })
  assert.ok(codesOf(r).includes('co2.incomplete'))
  assert.deepEqual(partsOf(r, 'gmodg:hp:2027-05'), [{ reason: 'gmodgShare', cents: 7950 }])
})

// ---------- Gegenmutationen (Heizung PR 18): Fälle, die eine Mutation überlebt hätten ----------

test('Vorrat: Steht nur an einer von zwei Lieferungen eine 0, bleibt die Warnung (Abweichung 9, 10)', () => {
  const r = settle('2028-05', {
    heatingPlants: [plant({ energy: 'oil' })],
    costItems: [item({ id: 'oel', period: periodKey('2028-05'), description: 'Heizöl', fuelDeliveryId: null })],
    fuelDeliveries: [
      delivery({ id: 'oel1', label: 'Heizöl Sept.', invoiceFrom: null, invoiceTo: null, deliveredAt: '2028-09-01', quantity: 3000, quantityUnit: 'l', bioCostCents: 0 }),
      delivery({ id: 'oel2', label: 'Heizöl Jan.', invoiceFrom: null, invoiceTo: null, deliveredAt: '2029-01-15', quantity: 2000, quantityUnit: 'l', bioCostCents: null }),
    ],
  })
  assert.match(textOf(r, 'co2.half-split-missing'), /Vorrat/)
})

test('CO₂ nach den Lieferungen, nicht nach Gradtagen: Die Zwischenrechnung 2027 zählt mit ihren CO₂-Kosten (Abweichung 2)', () => {
  const r = settle('2027-05', {
    costItems: [
      item({ id: 'gasA', amountCents: 200000, fuelDeliveryId: 'A' }),
      item({ id: 'gasB', amountCents: 700000, fuelDeliveryId: 'B', period: periodKey('2028-05') }),
    ],
    fuelDeliveries: [
      delivery({ id: 'A', label: 'Gas bis 31.12.2027', invoiceFrom: '2027-10-15', invoiceTo: '2027-12-31', emissionsKg: 3000, co2CostCents: 10000, gridFeeCents: 5000 }),
      delivery({ id: 'B', label: 'Gas 2028', invoiceFrom: '2028-01-01', invoiceTo: '2028-10-14', emissionsKg: 12000, co2CostCents: 40000, gridFeeCents: 20000 }),
    ],
  })
  const table = valueAt(hkvDegreeDays, '2027-05-01')
  const anteilB = degreeDayPermille([{ from: '2028-01-01', to: '2028-04-30' }], table) / degreeDayPermille([{ from: '2028-01-01', to: '2028-10-14' }], table)
  const w = (40000 * anteilB) / (10000 + 40000 * anteilB)
  const co2 = r.heating?.[0]?.co2 ?? assert.fail('keine Bewertung')
  const stufe = (co2.stage?.landlordPercent ?? 0) * 10
  assert.ok(Math.abs((co2.landlordPermille ?? 0) - (stufe * (1 - w) + 500 * w)) < 1e-9, `${co2.landlordPermille}`)
  assert.ok(Math.abs((co2.halfSplit?.co2SharePermille ?? 0) - w * 1000) < 1e-9)
})

const messdienst = (permille: number) => settle('2027-05', {
  heatingPlants: [plant({ method: 'service' })],
  costItems: [item({ id: 'hz', description: 'Heizung laut Messdienst', key: 'amounts', tenancyAmounts: { ta: 450000, tb: 270000, tc: 180000 }, fuelDeliveryId: null, heatingPart: undefined })],
  fuelDeliveries: [],
  co2Statements: [{
    heatingPeriodId: 'h', plantId: 'hp', period: periodKey('2027-05'), method: 'serviceShown', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: 40.2,
    serviceLandlordPermille: permille, serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null, serviceUsersTotalApprox: false,
    serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [],
  }],
})

test('Review Focus 5 in der Abrechnung: 50 % für die ganze Heizperiode passt nicht, 54,7 % gedruckt als 54,7 oder 54,8 passt', () => {
  const falsch = messdienst(500)
  const t = textOf(falsch, 'co2.stage-mismatch')
  assert.match(t, /für 53 % der Heizperiode nach Gradtagen; erwartet ist deshalb ein Anteil des Vermieters von 54,7 %/)
  assert.ok(!codesOf(messdienst(547)).includes('co2.stage-mismatch'))
  assert.ok(!codesOf(messdienst(548)).includes('co2.stage-mismatch'), 'gerundet gedruckt, innerhalb von 1 ‰')
  assert.ok(codesOf(messdienst(600)).includes('co2.stage-mismatch'), 'die Stufe allein passt nicht mehr')
})

test('Ausnahme nach § 11 ohne vereinbarte Abrechnung (§ 2 Abs. 7 CO2KostAufG): auch keine Teilung nach § 5a', () => {
  const r = settle('2027-05', { heatingPeriodRows: [{ plantId: 'hp', period: periodKey('2027-05'), dhwMethod: null, dhwUnmeasurable: null, exemption: 'lowDemand', exemptionScope: 'both' }] })
  assert.ok(!codesOf(r).some((c) => c.startsWith('co2.half-split')), codesOf(r).join(', '))
  assert.ok(!(r.legalBasis.values ?? []).some((v) => v.id.startsWith('co2.half-split')))
})

test('§ 5d Abs. 4: Endete die Verordnung vor der Heizperiode, traten die Voraussetzungen erst danach ein (Abweichung 3)', () => {
  // Einbau 01.03.2027, Verordnung bis 31.03.2027, Vertrag am 15.03.2027: Bei Vertragsschluss lagen die
  // Voraussetzungen noch nicht vor (Satz 2), die Mitteilung mit der Abrechnung genügt.
  const r = zfh(true, '2028-06-15', '2027-03-15', '2027-03-31')
  assert.ok(Math.abs((r.heating?.[0]?.co2?.landlordPermille ?? 0) - 600) < 1e-9)
  assert.match(textOf(r, 'co2.half-split-two-family'), /Satz 2/)
})

// Durchsicht M3: Gilt die Ausnahme nach § 5d Abs. 3, nennt der Hinweis zu § 5a weder den Teilungssatz noch den
// Abzug samt Kürzung, sondern nur, dass § 5a hier nicht gilt; beim Messdienst wie bei der eigenen Aufteilung.
test('§ 5d Abs. 3 mit Ausnahme: der Hinweis zu § 5a nennt keine Teilung und keine Kürzung (manual und service)', () => {
  const manual = zfh(false, '2027-04-01')
  const service = settle('2027-05', {
    properties: [{ id: 'objekt-1', kind: 'zfh', cableBuiltBeforeDec2021: null, tightMarket: false, periodRules: { startMonth: 5, changes: [] } }],
    units: [
      { id: 'a', name: 'Oben', areaM2: 300, participates: true, propertyId: 'objekt-1' },
      { id: 'b', name: 'Unten', areaM2: 300, participates: false, selfUsed: true, selfPersons: 1, propertyId: 'objekt-1' },
    ],
    tenancies: [{ id: 'ta', unitId: 'a', tenantName: 'Mieter A', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], halfSplitNoticeOn: '2027-04-01' }],
    costItems: [item({ id: 'gas', key: 'amounts', tenancyAmounts: { ta: 450000 } })],
    heatingPlants: [plant({ method: 'service' })],
    fuelDeliveries: [delivery()],
  })
  for (const [name, r] of [['manual', manual], ['service', service]] as const) {
    const text = textOf(r, 'co2.half-split')
    assert.match(text, /Die hälftige Teilung nach § 5a gilt hier wegen § 5d Abs\. 3/, name)
    assert.doesNotMatch(text, /tragen Sie die Hälfte/, name)
    assert.doesNotMatch(text, /der CO₂-Kosten in die Teilung/, name)
    assert.doesNotMatch(text, /kürzen/, name)
    assert.equal(textsOf(r, 'co2.half-split-missing').length, 0, name)
    assert.match(textOf(r, 'co2.half-split-two-family'), /nur die CO₂-Kosten nach dem Stufenmodell/, name)
  }
})

test('§ 5d Abs. 3: Eine dritte Einheit ohne Fläche, die erst außerhalb und bewohnt war und dann leer steht, beendet die Ausnahme (#1428)', () => {
  // Bis 31.10.2027 „ausgenommen“ und bewohnt, danach zu vermieten und leer: drei Wohnungen, wie ganz ohne Nutzungswechsel.
  // Hälftig: CO₂ 773,79 € × 54,7 % = 423,26 €, Netzentgelt 300 € × 53 % × 1/2 = 79,50 €; davon trägt A wegen der halben Fläche je die
  // Hälfte: 4.500 - 211,63 - 39,75 = 4.248,62 €. Bisher die Ausnahme: 4.500 - 773,79 × 60 % / 2 = 4.267,86 €.
  const of = (g: { usageChanges?: { from: string, usage: 'vermietet' }[] } | null, gridFeeCents: number | null) => {
    const base = { tenantName: 'Mieter', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], halfSplitNoticeOn: '2027-04-01' }
    const r = settle('2027-05', {
      properties: [{ id: 'objekt-1', kind: 'zfh', cableBuiltBeforeDec2021: null, tightMarket: false, periodRules: { startMonth: 5, changes: [] } }],
      units: [
        { id: 'a', name: 'Oben', areaM2: 300, participates: true, propertyId: 'objekt-1' },
        { id: 'b', name: 'Unten', areaM2: 300, participates: false, selfUsed: true, selfPersons: 1, propertyId: 'objekt-1' },
        ...(g ? [{ id: 'g', name: 'Einlieger', areaM2: 0, participates: false, propertyId: 'objekt-1', ...g }] : []),
      ],
      tenancies: [{ ...base, id: 'ta', unitId: 'a' }, ...(g ? [{ ...base, id: 'tg', unitId: 'g', end: '2027-10-31' }] : [])],
      heatingPlants: [plant()],
      fuelDeliveries: [delivery({ gridFeeCents })],
    })
    return [r.statements.find((s) => s.tenancyId === 'ta')?.totalShareCents, r.heating?.[0]?.co2?.halfSplit?.twoFamily]
  }
  const change = { usageChanges: [{ from: '2027-11-01', usage: 'vermietet' as const }] }
  assert.deepEqual(of(null, 30000), [426786, 'excepted'])
  assert.deepEqual([of({}, 30000), of(change, 30000)], [[424862, null], [424862, null]])
  assert.deepEqual([of({}, null), of(change, null)], [[428837, null], [428837, null]])
})

// ---------- Teils gekennzeichnete Positionen (#1505) ----------

const flats = [['a', 'ta'], ['b', 'tb'], ['c', 'tc']] as const
type Part = Partial<ReturnType<typeof item>>
const loose: Part = { fuelDeliveryId: null, heatingPart: undefined }
// 2029/2030: § 5a gilt die ganze Heizperiode. Je Wohnung Gas 2.000 € mit 400 € Netzentgelten: 200 € Abzug.
const later = { period: periodKey('2029-05') }
const flatRun = (part: Part, extra: ReturnType<typeof item>[] = [], over: Partial<ReturnType<typeof delivery>> = {}) => settle('2029-05', {
  heatingPlants: [plant({ supply: 'perUnit' })],
  costItems: [...flats.map(([unit]) => item({ id: `g${unit}`, ...later, amountCents: 200000, key: 'direct', directUnitId: unit, fuelDeliveryId: `d${unit}`, ...part })), ...extra],
  fuelDeliveries: flats.map(([unit]) => delivery({ id: `d${unit}`, unitId: unit, invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 40000, bioCostCents: 0, emissionsKg: 8000, co2CostCents: 20000, ...over })),
})
const centralRun = (part: Part, extra: ReturnType<typeof item>[] = [], over: Partial<ReturnType<typeof delivery>> = {}) => settle('2029-05', {
  costItems: [item({ id: 'gas', ...later, amountCents: 600000, ...part }), ...extra],
  fuelDeliveries: [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 120000, bioCostCents: 0, co2CostCents: 60000, ...over })],
})
const reliefs = (r: ComputedSettlement, kind: 'co2Relief' | 'gmodgRelief') => flats.map(([, id]) => reliefOf(r, id, kind))

test('#1505: Etagenheizung: Eine gekennzeichnete Gutschrift nimmt den Abzug nach § 5a nicht weg, auch ohne CO₂-Angaben', () => {
  const credit = (part: Part) => item({ id: 'gut', ...later, amountCents: -5000, key: 'direct', directUnitId: 'b', fuelDeliveryId: null, ...part })
  for (const [name, r] of [
    ['alles gekennzeichnet', flatRun({}, [credit({})])], ['nichts gekennzeichnet', flatRun(loose, [credit(loose)])], ['nur die Gutschrift', flatRun(loose, [credit({})])],
  ] as const) {
    assert.deepEqual(reliefs(r, 'gmodgRelief'), [-20000, -20000, -20000], name)
    assert.deepEqual(reliefs(r, 'co2Relief'), [-10000, -10000, -10000], name)
  }
  // Ohne CO₂-Angaben bleiben die Netzentgelte zu teilen, wie bei der zentralen Heizung.
  const bare = flatRun({}, [], { emissionsKg: null, co2CostCents: null })
  assert.ok(codesOf(bare).includes('co2.incomplete'))
  assert.deepEqual(reliefs(bare, 'gmodgRelief'), [-20000, -20000, -20000])
})

test('#1505: Zentrale Heizung: Ist nur eine Gutschrift gekennzeichnet, zählt der Anteil an allen Heizkosten, und der Hinweis sagt es', () => {
  const credit = item({ id: 'gut', ...later, amountCents: -5000, fuelDeliveryId: null })
  const r = centralRun(loose, [credit])
  // Hälfte von 1.200 € und von 600 €, je nach 300, 180 und 120 m².
  assert.deepEqual([reliefs(r, 'gmodgRelief'), reliefs(r, 'co2Relief')], [[-30000, -18000, -12000], [-15000, -9000, -6000]])
  assert.ok(!codesOf(r).includes('co2.exceeds-heating'))
  assert.match(textOf(r, 'co2.share-approximated'), /ergeben zusammen keine Kosten.+„gas“/i)
  assert.match(textOf(centralRun(loose), 'co2.share-approximated'), /Keine Position der Heizanlage ist als Brennstoff gekennzeichnet/)
  assert.ok(!codesOf(centralRun({}, [credit])).includes('co2.share-approximated'))
})

test('#1505: Heben sich Rechnung und Gutschrift auf, zählt der ganze Topf; je Wohnung auch, wenn der ganze Topf keine Kosten ergibt', () => {
  const part = item({ id: 'teil', ...later, amountCents: 100000, fuelDeliveryId: null })
  for (const cents of [-100000, -150000]) {
    const r = centralRun(loose, [part, item({ id: 'gut', ...later, amountCents: cents, fuelDeliveryId: null })])
    assert.deepEqual([reliefs(r, 'gmodgRelief'), reliefs(r, 'co2Relief')], [[-30000, -18000, -12000], [-15000, -9000, -6000]], String(cents))
  }
  // Auch bei genau 0 € und ohne CO₂-Kosten bleiben die Netzentgelte zu teilen.
  const free = centralRun(loose, [part, item({ id: 'gut', ...later, amountCents: -100000, fuelDeliveryId: null })], { co2CostCents: 0 })
  assert.deepEqual(reliefs(free, 'gmodgRelief'), [-30000, -18000, -12000])
  // Steht sonst nichts im Topf, gibt es nichts zu verteilen und nichts anzunähern.
  const nothing = centralRun({}, [item({ id: 'gut', ...later, amountCents: -600000, fuelDeliveryId: null })], { co2CostCents: 0, gridFeeCents: 0 })
  assert.ok(!codesOf(nothing).includes('co2.share-approximated'))
  // Wohnung b bekam mehr zurück, als alle drei zahlten: a und c behalten ihren Abzug.
  const flat = flatRun({}, [item({ id: 'gut', ...later, amountCents: -700000, key: 'direct', directUnitId: 'b', fuelDeliveryId: null })])
  assert.deepEqual(reliefs(flat, 'gmodgRelief'), [-20000, 0, -20000])
})

test('#1540: Ist nur eine kleine Rechnung gekennzeichnet, entfällt der CO₂-Abzug nicht; der Hinweis nennt die Rechnung ohne Angabe', () => {
  const small = (bill: number) => [item({ id: 'klein', ...later, amountCents: bill, fuelDeliveryId: null }), item({ id: 'gut', ...later, amountCents: -5000, fuelDeliveryId: null })]
  // Hälfte von 600 € CO₂-Kosten nach 300, 180 und 120 m², gleich ob 50 € oder 650 € gekennzeichnet sind.
  for (const bill of [10000, 64999, 65000, 70000]) {
    const r = centralRun(loose, small(bill))
    assert.deepEqual([reliefs(r, 'co2Relief'), reliefs(r, 'gmodgRelief')], [[-15000, -9000, -6000], [-30000, -18000, -12000]], String(bill))
    assert.ok(!codesOf(r).includes('co2.exceeds-heating'))
    assert.equal(codesOf(r).includes('co2.share-approximated'), bill < 65000, String(bill))
  }
  assert.match(textOf(centralRun(loose, small(10000)), 'co2.share-approximated'), /50,00 €.+600,00 €.+„gas“ fehlt die Angabe/i)
  // CO₂-Kosten über allen Heizkosten bleiben ein Fehler, ebenso wenn neben dem Brennstoff nur eine Wartung steht.
  const over = centralRun({ ...loose, amountCents: 40000 }, small(10000))
  assert.equal(over.statements.some((x) => x.rows.some((row) => row.kind === 'co2Relief')), false)
  // Der Hinweis nennt die gekennzeichneten 50 €, nicht den ganzen Topf.
  assert.match(textOf(over, 'co2.exceeds-heating'), /verteilt werden \(50,00 €\).+„gas“ fehlt die Angabe/i)
  // Ist die Rechnung mit der Lieferung verknüpft, fehlt keine: Eine Position ohne Angabe ändert daran nichts.
  for (const heatingPart of ['operating', undefined] as const) {
    const upkeep = centralRun({ amountCents: 40000 }, [item({ id: 'wartung', ...later, amountCents: 90000, fuelDeliveryId: null, heatingPart })])
    assert.ok(codesOf(upkeep).includes('co2.exceeds-heating'))
    assert.equal(/„gas“ fehlt die Angabe/i.test(textOf(upkeep, 'co2.exceeds-heating')), heatingPart === undefined)
  }
})

test('#1505, #1540: Dasselbe ohne Heizung nach § 43 GModG: 2025, 2028, 2029 und im Rumpf', () => {
  const bill = (id: string, amountCents: number, part: Part = {}) => ({ id, amountCents, part })
  const run = (key: string, kg: number, co2: number, bills: readonly ReturnType<typeof bill>[], to = `${Number(key.slice(0, 4)) + 1}-04-30`, rules = MAI) => settle(key, {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }],
    heatingPlants: [plant({ gmodg43InstalledOn: null })],
    costItems: bills.map(({ id, amountCents, part }) => item({ id, period: periodKey(key), amountCents, fuelDeliveryId: null, ...part })),
    fuelDeliveries: [delivery({ invoiceFrom: `${key}-01`, invoiceTo: to, gridFeeCents: null, bioCostCents: null, emissionsKg: kg, co2CostCents: co2 })],
  }, rules)
  const credit = bill('gut', -5000)
  for (const year of ['2025', '2028', '2029']) {
    // 30.000 kg auf 600 m² sind 50 kg je m²: 80 % von 600 € trägt der Vermieter, 480 € nach 300, 180 und 120 m².
    for (const [name, bills] of [
      ['#1540', [bill('gas', 600000, loose), bill('klein', 10000), credit]], ['#1505', [bill('gas', 600000, loose), credit]],
      ['sich aufhebend', [bill('gas', 600000, loose), bill('klein', 5000), credit]], ['alles gekennzeichnet', [bill('gas', 600000), credit]],
    ] as const) {
      const r = run(`${year}-05`, 30000, 60000, bills)
      assert.deepEqual(reliefs(r, 'co2Relief'), [-24000, -14400, -9600], `${year} ${name}`)
      assert.equal(codesOf(r).includes('co2.share-approximated'), name !== 'alles gekennzeichnet', `${year} ${name}`)
    }
    assert.ok(codesOf(run(`${year}-05`, 30000, 60000, [bill('gas', 40000, loose), bill('klein', 10000)])).includes('co2.exceeds-heating'), year)
  }
  // Januar bis Juni 2025, 60.000 kg: höchste Stufe, 95 % von 785,40 € sind 746,13 €.
  const short = (part: Part) => reliefs(run('2025-01', 60000, 78540, [bill('gas', 330000, part), bill('klein', 10000)], '2025-06-30', { startMonth: 1, changes: ['2025-07'] }), 'co2Relief')
  assert.deepEqual(short({}), [-37306, -22384, -14923])
  assert.deepEqual(short(loose), short({}))
  // Heizöl ohne Bestandsrechnung, 30.300 kg und 610 € CO₂-Kosten in zwei Lieferungen: 80 % sind 488 €, auch wenn nur die kleine verknüpft ist.
  const oil = (part: Part) => {
    const d = (id: string, emissionsKg: number, co2CostCents: number) => delivery({ id, invoiceFrom: null, invoiceTo: null, deliveredAt: '2025-06-01', emissionsKg, co2CostCents })
    return reliefs(settle('2025-05', {
      heatingPlants: [plant({ energy: 'oil', gmodg43InstalledOn: null })], fuelDeliveries: [d('d', 30000, 60000), d('d2', 300, 1000)],
      costItems: [item({ id: 'oel', period: periodKey('2025-05'), amountCents: 600000, ...part }), item({ id: 'klein', period: periodKey('2025-05'), amountCents: 10000, fuelDeliveryId: 'd2' })],
    }), 'co2Relief')
  }
  assert.deepEqual(oil({}), [-24400, -14640, -9760])
  assert.deepEqual(oil(loose), oil({}))
})

test('#1550: Mit Bestandsrechnung entfällt der CO₂-Abzug bei Heizöl auch dann nicht, wenn nur die kleine Rechnung verknüpft ist', () => {
  const d = (id: string, emissionsKg: number, co2CostCents: number, quantity: number, amountCents: number) =>
    delivery({ id, invoiceFrom: null, invoiceTo: null, deliveredAt: '2025-06-01', emissionsKg, co2CostCents, quantity, quantityUnit: 'l', amountCents })
  const oil = (part: Partial<Parameters<typeof item>[0]>, stock: Record<string, number>) => settle('2025-05', {
    heatingPlants: [plant({ energy: 'oil', gmodg43InstalledOn: null })], fuelDeliveries: [d('d', 30000, 60000, 11210, 600000), d('d2', 300, 1000, 112, 10000)],
    heatingPeriodRows: [{ plantId: 'hp', period: periodKey('2025-05'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 0, openingCostCents: 0, openingEmissionsKg: 0, openingCo2Cents: 0,
      openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 0, closingMeasuredOn: '2026-04-30', ...stock }],
    costItems: [item({ id: 'oel', period: periodKey('2025-05'), amountCents: 600000, ...part }), item({ id: 'klein', period: periodKey('2025-05'), amountCents: 10000, fuelDeliveryId: 'd2' })],
  })
  const loose = { heatingPart: undefined, fuelDeliveryId: null }
  // 80 % der CO₂-Kosten des Verbrauchs: ohne Vorrat 488 €, mit 3.000 l am Anfang und 5.000 l Rest 293,03 €, nur mit Rest 135,35 €.
  for (const [stock, reliefCents] of [
    [{}, [-24400, -14640, -9760]],
    [{ openingQuantity: 3000, openingCostCents: 285000, openingEmissionsKg: 8028, openingCo2Cents: 15000, closingQuantity: 5000 }, [-14651, -8791, -5861]],
    [{ closingQuantity: 5000 }, [-6768, -4060, -2707]],
  ] as const) {
    const [linked, open] = [oil({}, stock), oil(loose, stock)]
    assert.deepEqual(reliefs(linked, 'co2Relief'), reliefCents)
    assert.deepEqual(reliefs(open, 'co2Relief'), reliefCents)
    assert.ok(codesOf(open).includes('co2.share-approximated') && !codesOf(open).includes('co2.exceeds-heating'))
    assert.ok(!codesOf(linked).includes('co2.share-approximated'))
  }
})

test('#1622: Der ganze Topf zählt nur, wenn die Positionen ohne Angabe die CO₂-Kosten tragen können; sonst bleibt der Fehler', () => {
  // Gutschrift −50 €, Strom und Wartung 660 €, CO₂-Kosten 598,59 €, 95 % für den Vermieter.
  const run = (gas: number, open: number | null, over: Partial<ReturnType<typeof delivery>> = {}, year = '2025') => {
    const own = { period: periodKey(`${year}-05`), fuelDeliveryId: null }
    return settle(`${year}-05`, {
      heatingPlants: [plant(year === '2025' ? { gmodg43InstalledOn: null } : {})],
      costItems: [item({ ...own, id: 'gas', amountCents: gas }), item({ ...own, id: 'strom', amountCents: 40000, heatingPart: 'operating' }), item({ ...own, id: 'miete', amountCents: 26000, heatingPart: 'metering' }),
        ...(open === null ? [] : [item({ ...own, id: 'offen', amountCents: open, heatingPart: undefined })])],
      fuelDeliveries: [delivery({ invoiceFrom: `${year}-05-01`, invoiceTo: `${Number(year) + 1}-04-30`, emissionsKg: 60000, co2CostCents: 59859, ...over })],
    })
  }
  const paid = (r: ComputedSettlement) => r.statements.reduce((a, x) => a + x.rows.reduce((b, row) => b + row.shareCents, 0), 0)
  const relief = (r: ComputedSettlement, kind: 'co2Relief' | 'gmodgRelief') => reliefs(r, kind).reduce((a, x) => a + x, 0)
  // Ohne offene Position, mit einer kleinen und mit 1 Cent zu wenig: kein Abzug, die Mieter zahlen alle Positionen.
  for (const [gas, open, cents] of [[-5000, null, 61000], [0, null, 66000], [100, null, 66100], [-5000, 1000, 62000], [100, 1000, 67100], [-5000, 64858, 125858]] as const) {
    const r = run(gas, open)
    assert.ok(codesOf(r).includes('co2.exceeds-heating') && !codesOf(r).includes('co2.share-approximated'), `${gas} ${open}`)
    assert.equal(paid(r), cents, `${gas} ${open}`)
  }
  // Genau die CO₂-Kosten und mehr: Es gilt der ganze Topf (#1505, #1540). 95 % von 598,59 € sind 568,66 €.
  for (const [gas, open] of [[-5000, 64859], [-5000, 600000], [100, 600000]] as const) {
    const r = run(gas, open)
    assert.ok(codesOf(r).includes('co2.share-approximated') && !codesOf(r).includes('co2.exceeds-heating'), `${gas} ${open}`)
    assert.ok(Math.abs(relief(r, 'co2Relief') + 56866) <= 1, `${gas} ${open}`)
  }
  // Netzentgelte nach § 5a: 400 €, die Hälfte trägt der Vermieter; mit und ohne CO₂-Angaben.
  for (const co2 of [{ co2CostCents: 0 }, { co2CostCents: null, emissionsKg: null }]) {
    const half = (gas: number, open: number | null) => relief(run(gas, open, { gridFeeCents: 40000, bioCostCents: 0, ...co2 }, '2029'), 'gmodgRelief')
    assert.deepEqual([half(-5000, null), half(-5000, 1000), half(-5000, 600000), half(10000, null)], [0, 0, -20000, -20000])
  }
})

test('Invariante #1505: Ob eine Gutschrift gekennzeichnet ist, ändert die Abzüge nie um mehr als einen Rest-Cent', () => {
  let seed = 1505
  const next = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n }
  let seen = 0
  for (let i = 0; i < 150; i++) {
    const perUnit = next(2) === 0
    const run = perUnit ? flatRun : centralRun
    const over = { gridFeeCents: next(60000), bioCostCents: next(3) === 0 ? 0 : next(20000), ...(next(5) === 0 ? { emissionsKg: null, co2CostCents: null } : { co2CostCents: next(30000) }) }
    const cents = -1 - next(40000)
    const credit = (part: Part) => item({ id: 'gut', ...later, amountCents: cents, fuelDeliveryId: null, ...(perUnit ? { key: 'direct' as const, directUnitId: 'b' } : {}), ...part })
    const first = run(loose, [credit(loose)], over)
    for (const r of [run(loose, [credit({})], over), run({}, [credit({})], over), run({}, [credit(loose)], over)]) {
      for (const kind of ['co2Relief', 'gmodgRelief'] as const) {
        const [x, y] = [reliefs(r, kind), reliefs(first, kind)]
        x.forEach((v, k) => assert.ok(Math.abs(v - (y[k] ?? 0)) <= 1, `${i} ${kind} ${JSON.stringify({ perUnit, over, cents, x, y })}`))
      }
      if (reliefs(r, 'gmodgRelief').some((v) => v < 0)) seen++
    }
  }
  assert.ok(seen > 400, String(seen))
})
