// §§ 5a, 5b, 5d CO2KostAufG in der Abrechnung (Heizung PR 18, #215): CO₂-Kosten nach Anfall, Netzentgelte und
// Biobrennstoff als Abzugszeilen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAI, codesOf, delivery, item, partsOf, plant, reliefOf, settle, sumOf, textOf, textsOf, tenant, three } from '../testing/halfSplitSnapshot.ts'
import { makeDice, makeRng } from '../../shared/testing/random.ts'
import { periodKey } from '../../shared/period.ts'
import type { ComputedSettlement } from '../src/calc.ts'
import type { Co2Statement } from '../../shared/types.ts'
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
  // Netzentgelte nach § 5a: 400 €, die Hälfte trägt der Vermieter; mit und ohne CO₂-Angaben. 100 € Gas können sie nicht enthalten, 400 € schon (#1624).
  for (const co2 of [{ co2CostCents: 0 }, { co2CostCents: null, emissionsKg: null }]) {
    const half = (gas: number, open: number | null) => relief(run(gas, open, { gridFeeCents: 40000, bioCostCents: 0, ...co2 }, '2029'), 'gmodgRelief')
    assert.deepEqual([half(-5000, null), half(-5000, 1000), half(-5000, 600000), half(10000, null), half(40000, null)], [0, 0, -20000, 0, -20000])
  }
})

const sumRelief = (r: ComputedSettlement, kind: 'co2Relief' | 'gmodgRelief') => reliefs(r, kind).reduce((a, x) => a + x, 0)
const tenantSum = (r: ComputedSettlement) => r.statements.reduce((a, x) => a + x.rows.reduce((b, row) => b + row.shareCents, 0), 0)

test('#1623: Ist alles Betrieb oder Messung, wird nichts abgezogen, und der Fehler nennt Grund und Weg', () => {
  // Strom 400 € und Zählermiete 260 € = 660 €; CO₂-Kosten 598,59 €, höchste Stufe: 95 % = 568,66 €. Vorher zahlten die Mieter 660 − 568,66 = 91,34 €.
  const run = (open: number | null) => settle('2025-05', {
    heatingPlants: [plant({ gmodg43InstalledOn: null })],
    costItems: ([['strom', 40000, 'operating'], ['miete', 26000, 'metering'], ...(open === null ? [] : [['offen', open, undefined]])] as [string, number, 'operating' | 'metering' | undefined][])
      .map(([id, amountCents, heatingPart]) => item({ id, amountCents, heatingPart, period: periodKey('2025-05'), fuelDeliveryId: null, description: id })),
    fuelDeliveries: [delivery({ invoiceFrom: '2025-05-01', invoiceTo: '2026-04-30', emissionsKg: 60000, co2CostCents: 59859 })],
  })
  const none = run(null)
  assert.deepEqual([tenantSum(none), sumRelief(none, 'co2Relief'), sumOf(none)], [66000, 0, 66000])
  assert.ok(!codesOf(none).includes('co2.share-approximated'))
  assert.match(textOf(none, 'co2.exceeds-heating'), /\(598,59\s€\).+\(0,00\s€\).+Alle Positionen der Heizanlage sind als Betrieb oder Messung gekennzeichnet.+um 3 % kürzen.+„Teil der Heizkosten“ als „Brennstoff\/Energie“/)
  // Eine Position ohne Angabe, die die CO₂-Kosten nicht tragen kann: ebenso, und der Fehler nennt sie. 660 € + 10 € und + 598,58 €.
  for (const [open, cents] of [[1000, 67000], [59858, 125858], [-1000, 65000]] as const) {
    const r = run(open)
    assert.equal(tenantSum(r), cents, String(open))
    assert.equal(/„offen“ fehlt die Angabe/.test(textOf(r, 'co2.exceeds-heating')), open > 0, String(open))
    assert.doesNotMatch(textOf(r, 'co2.exceeds-heating'), /Alle Positionen/, String(open))
  }
  // Kann sie es, bleibt der Abzug nach allen Heizkosten.
  for (const open of [59859, 600000]) {
    const r = run(open)
    assert.equal(sumRelief(r, 'co2Relief'), -56866, String(open))
    assert.ok(codesOf(r).includes('co2.share-approximated') && !codesOf(r).includes('co2.exceeds-heating'), String(open))
  }
})

test('#1623: Etagenheizung: Wartung und Messung einer Wohnung tragen keine CO₂-Kosten; die übrigen Wohnungen behalten ihren Abzug', () => {
  // Je Wohnung 200 € CO₂-Kosten, die Hälfte trägt der Vermieter. Wohnung b hat nur eine Wartung über 2.000 €, sonst dazu 150 € oder 200 € ohne Angabe.
  const run = (open: number | null) => settle('2029-05', {
    heatingPlants: [plant({ supply: 'perUnit' })],
    costItems: [...flats.map(([unit]) => item({ id: `g${unit}`, ...later, amountCents: 200000, key: 'direct', directUnitId: unit, fuelDeliveryId: unit === 'b' ? null : `d${unit}`, heatingPart: unit === 'b' ? 'operating' : 'fuel' })),
      ...(open === null ? [] : [item({ id: 'offen', ...later, ...loose, amountCents: open, key: 'direct', directUnitId: 'b' })])],
    fuelDeliveries: flats.map(([unit]) => delivery({ id: `d${unit}`, unitId: unit, invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 0, bioCostCents: 0, emissionsKg: 8000, co2CostCents: 20000 })),
  })
  for (const [open, relief] of [[null, 0], [15000, 0], [20000, -10000]] as const) {
    const r = run(open)
    assert.deepEqual(reliefs(r, 'co2Relief'), [-10000, relief, -10000], String(open))
    assert.equal(codesOf(r).filter((c) => c === 'co2.exceeds-heating').length, relief === 0 ? 1 : 0, String(open))
  }
  assert.match(textOf(run(15000), 'co2.exceeds-heating'), /Wohnung B \(200,00\s€\).+Brennstoffkosten, die ihr zugeordnet sind \(150,00\s€; Betrieb und Messung zählen dafür nicht\)/)
})

test('#1623: Heizöl mit Bestandsrechnung: Öl aus dem Vorrat, das niemand bezahlt hat, gibt keinen Abzug; ein schon umgelegter Anfangsbestand keinen Fehler', () => {
  // 1.000 l im Vorrat mit 140 € CO₂-Kosten, 500 l verbraucht: 70 €. An der Anlage steht nur eine Wartung über 200 €; den Vorrat trägt der Vermieter, denn er hat keinen Schlüssel.
  const run = (settled: boolean, heatingPart: 'operating' | undefined) => settle('2025-05', {
    heatingPlants: [plant({ energy: 'oil', gmodg43InstalledOn: null })], fuelDeliveries: [],
    heatingPeriodRows: [{ plantId: 'hp', period: periodKey('2025-05'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 26760, openingCo2Cents: 14000,
      openingInvoicedBefore2023: false, openingAlreadySettled: settled, closingQuantity: 500, closingMeasuredOn: '2026-04-30' }],
    costItems: [item({ id: 'wartung', period: periodKey('2025-05'), amountCents: 20000, fuelDeliveryId: null, heatingPart })],
  })
  const unpaid = run(false, 'operating')
  assert.deepEqual([tenantSum(unpaid), codesOf(unpaid).includes('co2.exceeds-heating')], [20000, true])
  // Schon umgelegt zählt der Bestand ohne CO₂-Kosten: Es gibt nichts abzuziehen und nichts zu melden.
  const settled = run(true, 'operating')
  assert.deepEqual([tenantSum(settled), codesOf(settled).includes('co2.exceeds-heating')], [20000, false])
  // Fehlt die Angabe, kann die Position das Öl sein: 13.380 kg auf 600 m² sind 22,3 kg je m², 30 % von 70 € = 21 €.
  const open = run(false, undefined)
  assert.deepEqual([tenantSum(open), sumRelief(open, 'co2Relief'), codesOf(open).includes('co2.exceeds-heating')], [17900, -2100, false])
})

const central = (bills: readonly (readonly [string, number, 'fuel' | 'operating' | undefined])[], over: Partial<ReturnType<typeof delivery>> = {}, plantOver: Parameters<typeof plant>[0] = {}) => settle('2029-05', {
  heatingPlants: [plant(plantOver)],
  costItems: bills.map(([id, amountCents, heatingPart]) => item({ id, ...later, amountCents, heatingPart, fuelDeliveryId: null, description: id })),
  fuelDeliveries: [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 120000, bioCostCents: 0, co2CostCents: null, emissionsKg: null, ...over })],
})
const serviceStatement: Co2Statement = {
  heatingPeriodId: 'h', plantId: 'hp', period: later.period, method: 'selfAfterService', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null, serviceLandlordPermille: null,
  serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null, serviceUsersTotalApprox: false, serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null,
  serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [],
}
const splitOf = (r: ComputedSettlement) => r.heating?.[0]?.co2?.halfSplit ?? assert.fail('kein § 5a im Ausweis')

test('#1624: Netzentgelte und Biobrennstoff über den Brennstoffkosten werden nicht abgezogen, und ein Fehler sagt es', () => {
  // Netzentgelte 1.200 €, die Hälfte sind 600 €. Gutschrift −50 €, 100 € ohne Angabe, Betrieb 660 €: zusammen 710 €, vorher zahlten die Mieter 110 €.
  const credit = central([['gut', -5000, 'fuel'], ['offen', 10000, undefined], ['strom', 66000, 'operating']])
  assert.deepEqual([tenantSum(credit), sumRelief(credit, 'gmodgRelief'), sumOf(credit)], [71000, 0, 71000])
  assert.match(textOf(credit, 'co2.half-split-exceeds'), /Netzentgelte 1\.200,00\s€.+höher als die Brennstoffkosten, die verteilt werden \(-?−?50,00\s€; an „offen“ fehlt die Angabe.+\(600,00\s€\) nicht ab.+um 3 % kürzen \(§ 7 Abs\. 5 Satz 3, Abs\. 4 CO2KostAufG\), hier: Mieter A \(A\) 10,65\s€/)
  assert.deepEqual([splitOf(credit).landlordGridFeeCents, splitOf(credit).landlordBioCents], [null, 0])
  // Gekennzeichnete und offene Positionen ergeben genau 0 €, CO₂-Kosten 0 €.
  const zero = central([['gut', -10000, 'fuel'], ['offen', 10000, undefined], ['strom', 66000, 'operating']], { co2CostCents: 0, emissionsKg: 0 })
  assert.deepEqual([tenantSum(zero), codesOf(zero).includes('co2.half-split-exceeds'), codesOf(zero).includes('co2.exceeds-heating')], [66000, true, false])
  // Nur Betrieb: Der Fehler nennt den Weg.
  assert.match(textOf(central([['strom', 66000, 'operating']]), 'co2.half-split-exceeds'), /Alle Positionen der Heizanlage sind als Betrieb oder Messung gekennzeichnet.+„Brennstoff\/Energie“/)
  // Die Grenze: ganze Netzentgelte, nicht nur die Hälfte; ebenso für Biobrennstoff und beide zusammen (900 € + 300 €).
  for (const over of [{}, { gridFeeCents: 0, bioCostCents: 120000 }, { gridFeeCents: 90000, bioCostCents: 30000 }]) {
    for (const [gas, relief] of [[10000, 0], [119999, 0], [120000, -60000]] as const) {
      const r = central([['gas', gas, 'fuel'], ['strom', 66000, 'operating']], over)
      assert.deepEqual([sumRelief(r, 'gmodgRelief'), codesOf(r).includes('co2.half-split-exceeds')], [relief, relief === 0], `${JSON.stringify(over)} ${gas}`)
    }
  }
  // Ohne Heizung nach § 43 GModG gibt es nichts zu teilen und nichts zu melden.
  assert.ok(!codesOf(central([['gas', 10000, 'fuel']], {}, { gmodg43InstalledOn: null })).some((c) => c.startsWith('co2.half-split')))
})

test('#1624: Zusammen mit den CO₂-Kosten: Reicht es nur für diese, bleibt ihr Abzug; der für Netzentgelte und Biobrennstoff entfällt', () => {
  // 1.200 € + 600 € CO₂-Kosten = 1.800 €; abgezogen werden 600 € und 300 €.
  for (const [gas, grid, co2] of [[180000, -60000, -30000], [179999, 0, -30000], [60000, 0, -30000], [59999, 0, 0]] as const) {
    const r = central([['gas', gas, 'fuel'], ['strom', 66000, 'operating']], { co2CostCents: 60000, emissionsKg: 24000 })
    assert.deepEqual([sumRelief(r, 'gmodgRelief'), sumRelief(r, 'co2Relief')], [grid, co2], String(gas))
    assert.deepEqual([codesOf(r).includes('co2.half-split-exceeds'), codesOf(r).includes('co2.exceeds-heating')], [grid === 0, co2 === 0], String(gas))
  }
  // Heizperiode 2027/2028: Geteilt wird erst ab 2028, in der Rechnung stecken aber die ganzen Netzentgelte. 9.000 € − 773,79 € = 8.226,21 €.
  const early = (gridFeeCents: number) => settle('2027-05', { fuelDeliveries: [delivery({ gridFeeCents })] })
  // 53 % von 8.226,21 € fallen auf 2028, davon die Hälfte: 2.179,95 €.
  assert.deepEqual([sumRelief(early(822621), 'gmodgRelief'), sumRelief(early(822622), 'gmodgRelief')], [-217995, 0])
  // Gekennzeichnet sind 700 €, die Rechnung über 6.000 € trägt keine Angabe: Dann gilt für § 5a der ganze Topf, und ein Hinweis sagt es.
  const partly = central([['gas', 600000, undefined], ['klein', 70000, 'fuel']], { co2CostCents: 60000, emissionsKg: 24000 })
  assert.deepEqual([sumRelief(partly, 'gmodgRelief'), sumRelief(partly, 'co2Relief')], [-60000, -30000])
  assert.match(textOf(partly, 'co2.half-split-approximated'), /nur 700,00\s€.+1\.200,00\s€.+600,00\s€.+„gas“ fehlt die Angabe/)
  assert.ok(!codesOf(partly).includes('co2.half-split-exceeds'))
})

test('#1624: Etagenheizung und Messdienst: dieselbe Prüfung je Wohnung und an den Beträgen des Messdienstes', () => {
  // Je Wohnung 400 € Netzentgelte und 200 € CO₂-Kosten; Wohnung b hat statt 2.000 € nur 500 €, 600 € oder eine Gutschrift gebucht.
  const run = (cents: number, open = 0) => settle('2029-05', {
    heatingPlants: [plant({ supply: 'perUnit' })],
    costItems: [...flats.map(([unit]) => item({ id: `g${unit}`, ...later, amountCents: unit === 'b' ? cents : 200000, key: 'direct', directUnitId: unit, fuelDeliveryId: unit === 'b' && cents < 0 ? null : `d${unit}` })),
      ...(open === 0 ? [] : [item({ id: 'wartung', ...later, amountCents: open, key: 'direct', directUnitId: 'b', fuelDeliveryId: null, heatingPart: 'operating' })])],
    fuelDeliveries: flats.map(([unit]) => delivery({ id: `d${unit}`, unitId: unit, invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 40000, bioCostCents: 0, emissionsKg: 8000, co2CostCents: 20000 })),
  })
  for (const [cents, open, grid, co2] of [[60000, 0, -20000, -10000], [50000, 0, 0, -10000], [50000, 100000, 0, -10000], [-5000, 0, 0, 0]] as const) {
    const r = run(cents, open)
    assert.deepEqual([reliefs(r, 'gmodgRelief'), reliefs(r, 'co2Relief')], [[-20000, grid, -20000], [-10000, co2, -10000]], `${cents} ${open}`)
    assert.deepEqual(textsOf(r, 'co2.half-split-exceeds').map((t) => /die Wohnung B \(Netzentgelte 400,00\s€ und CO₂-Kosten 200,00\s€\)/.test(t)), grid === 0 ? [true] : [], `${cents} ${open}`)
    assert.equal(splitOf(r).landlordGridFeeCents, grid === 0 ? 40000 : 60000)
  }
  const service = (cents: number) => settle('2029-05', {
    heatingPlants: [plant({ method: 'service' })],
    costItems: [item({ id: 'mess', ...later, amountCents: cents, key: 'amounts', tenancyAmounts: { ta: cents / 2, tb: cents / 4, tc: cents / 4 }, fuelDeliveryId: null, heatingPart: undefined })],
    fuelDeliveries: [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 120000, bioCostCents: 0, co2CostCents: 60000 })],
    co2Statements: [serviceStatement],
  })
  assert.deepEqual([180000, 179996].map((cents) => [sumRelief(service(cents), 'gmodgRelief'), codesOf(service(cents)).includes('co2.half-split-exceeds')]), [[-60000, false], [0, true]])
})

// Etagenheizung wie oben, je Wohnung 200 € CO₂-Kosten, 400 € Netzentgelte und 100 € Biobrennstoff; `cents`: das Gas je Wohnung, `empty`: leere Wohnungen.
const floors = (cents: Partial<Record<string, number>>, empty: readonly string[] = []) => settle('2029-05', {
  tenancies: three().tenancies.filter((t) => !empty.includes(t.unitId)),
  heatingPlants: [plant({ supply: 'perUnit' })],
  costItems: flats.map(([unit]) => item({ id: `g${unit}`, ...later, amountCents: cents[unit] ?? 200000, key: 'direct', directUnitId: unit, fuelDeliveryId: `d${unit}` })),
  fuelDeliveries: flats.map(([unit]) => delivery({ id: `d${unit}`, unitId: unit, invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 40000, bioCostCents: 10000, emissionsKg: 8000, co2CostCents: 20000 })),
})

test('#1624: Etagenheizung: Kürzen darf nur der Mieter der betroffenen Wohnung; steht sie leer, verlangt niemand etwas', () => {
  // B zahlt 699,99 € Gas, 700 € müssten es sein. Nach dem CO₂-Abzug von 100 € bleiben 599,99 €, davon 3 % = 18,00 €.
  const one = textsOf(floors({ b: 69999 }), 'co2.half-split-exceeds')
  assert.equal(one.length, 1)
  assert.match(one[0] ?? '', /darf ihr Mieter seinen Anteil an den Heizkosten um 3 % kürzen \(§ 7 Abs\. 5 Satz 3, Abs\. 4 CO2KostAufG\), hier: Mieter B \(B\) 18,00\s€\. /)
  assert.doesNotMatch(one[0] ?? '', /Mieter [AC] \(|jeder Mieter/)
  // Zwei Wohnungen: je eine Meldung mit ihrem Mieter. C: 600 € − 100 € = 500 €, davon 3 % = 15,00 €.
  const two = textsOf(floors({ b: 69999, c: 60000 }), 'co2.half-split-exceeds')
  assert.deepEqual(two.map((t) => /hier: (.*?€)/.exec(t)?.[1]?.replace(/\s/g, ' ')), ['Mieter B (B) 18,00 €', 'Mieter C (C) 15,00 €'])
  // B steht leer: Niemand kann kürzen, und es fehlt kein Abzug.
  const vacant = floors({ b: 69999 }, ['b'])
  assert.deepEqual([reliefs(vacant, 'gmodgRelief'), textsOf(vacant, 'co2.half-split-exceeds').length], [[-25000, 0, -25000], 1])
  assert.match(textOf(vacant, 'co2.half-split-exceeds'), /die Wohnung B.+Heizkosten der Wohnung trägt in dieser Heizperiode kein Mieter/)
  assert.doesNotMatch(textOf(vacant, 'co2.half-split-exceeds'), /kürzen|nicht ab\b|Mieter [ABC] \(/)
  // Ebenso, wenn schon die CO₂-Kosten nicht passen: Gas 150 €, CO₂-Kosten 200 €.
  assert.match(textOf(floors({ b: 15000 }), 'co2.exceeds-heating'), /zieht Mietfuchs deshalb nichts ab; ohne Aufteilung darf ihr Mieter seinen Anteil an den Heizkosten um 3 % kürzen/)
  const vacantCo2 = textOf(floors({ b: 15000 }, ['b']), 'co2.exceeds-heating')
  assert.match(vacantCo2, /Heizkosten der Wohnung trägt in dieser Heizperiode kein Mieter/)
  assert.doesNotMatch(vacantCo2, /kürzen|zieht Mietfuchs/)
})

test('#1624: Etagenheizung: Der gedruckte Rechenweg nennt nur, was abgezogen ist, wie der Ausweis', () => {
  // A und C je 200 € Netzentgelte und 50 € Biobrennstoff: 400 € + 100 € = 500 €; mit B wären es 600 € + 150 €.
  const r = floors({ b: 69999 })
  const step = r.statements[0]?.rows.find((row) => row.kind === 'gmodgRelief')?.steps?.find((x) => x.label.startsWith('Anteil des Vermieters'))
  assert.match(step?.value ?? '', /^Netzentgelte 400,00\s€ \+ Biobrennstoff 100,00\s€ = 500,00\s€$/)
  assert.deepEqual([splitOf(r).landlordGridFeeCents, splitOf(r).landlordBioCents, splitOf(r).refused], [40000, 10000, 'some'])
  assert.equal(splitOf(floors({ a: 60000, b: 60000, c: 60000 })).refused, 'all')
  assert.equal(splitOf(floors({})).refused, undefined)
  // Steht die abgelehnte Wohnung leer, nennt der Ausweis das; neben einer bewohnten nur für einen Teil.
  assert.deepEqual([splitOf(floors({ b: 69999 }, ['b'])), splitOf(floors({ b: 69999, c: 60000 }, ['b'])), splitOf(r)].map((x) => [x.refused, x.refusedVacant]), [['some', 'all'], ['some', 'some'], ['some', undefined]])
})

test('#1624: Messdienst: Grund und Weg der Fehler passen zu ihm, gleich wie seine Position gekennzeichnet ist', () => {
  // Netzentgelte 400 €, CO₂-Kosten 200 €; der Messdienst verteilt 160 € (beides zu hoch) oder 400 € (zusammen zu hoch).
  for (const heatingPart of [undefined, 'operating', 'metering'] as const) for (const [cents, codes] of [[16000, ['co2.exceeds-heating', 'co2.half-split-exceeds']], [40000, ['co2.half-split-exceeds']]] as const) {
    const r = settle('2029-05', {
      heatingPlants: [plant({ method: 'service' })], co2Statements: [serviceStatement],
      costItems: [item({ id: 'mess', ...later, description: 'Messdienst', amountCents: cents, key: 'amounts', tenancyAmounts: { ta: cents / 2, tb: cents / 4, tc: cents / 4 }, fuelDeliveryId: null, heatingPart })],
      fuelDeliveries: [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 40000, bioCostCents: 0, emissionsKg: 8000, co2CostCents: 20000 })],
    })
    assert.deepEqual(codesOf(r).filter((c) => /exceeds/.test(c)), codes, `${heatingPart} ${cents}`)
    for (const code of codes) {
      assert.match(textOf(r, code), /höher als die Beträge des Messdienstes, die verteilt werden.+„vom Messdienst angesetzt“.+Prüfen Sie.+Betrag des Messdienstes/, `${heatingPart} ${cents} ${code}`)
      assert.doesNotMatch(textOf(r, code), /Betrieb oder Messung|Kennzeichnen Sie|kennzeichnen Sie/, `${heatingPart} ${cents} ${code}`)
    }
  }
})

test('#1624: Fehlen die CO₂-Angaben und trägt das Gas keine Angabe, sagt ein Hinweis, dass der Abzug nach § 5a eine Näherung ist', () => {
  // Hälfte der Netzentgelte 600 €, nach dem Gas (Fläche, A 50 %) 300 €. Der Strom ist als Betrieb gekennzeichnet und zählt nicht mit (#1626).
  const costItems = [item({ id: 'gas', ...later, description: 'gas', amountCents: 125000, heatingPart: undefined, fuelDeliveryId: null }), item({ id: 'strom', ...later, amountCents: 66000, key: 'units', heatingPart: 'operating', fuelDeliveryId: null })]
  const bill = (over = {}) => [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 120000, bioCostCents: 0, emissionsKg: null, co2CostCents: null, ...over })]
  const r = settle('2029-05', { costItems, fuelDeliveries: bill() })
  assert.deepEqual([reliefOf(r, 'ta', 'gmodgRelief'), sumRelief(r, 'gmodgRelief'), codesOf(r).includes('co2.incomplete')], [-30000, -60000, true])
  assert.match(textOf(r, 'co2.half-split-approximated'), /Keine Position der Heizanlage ist als Brennstoff gekennzeichnet.+nach dem Anteil an den Positionen, die Brennstoff sein können.+Näherung/)
  // Mit CO₂-Angaben sagt es schon der Hinweis zu den CO₂-Kosten; mit gekennzeichnetem Gas ist es keine Näherung.
  assert.deepEqual(codesOf(settle('2029-05', { costItems, fuelDeliveries: bill({ emissionsKg: 1000, co2CostCents: 5000 }) })).filter((c) => /approximated/.test(c)), ['co2.share-approximated'])
  assert.deepEqual(codesOf(settle('2029-05', { costItems: costItems.map((c) => (c.id === 'gas' ? { ...c, heatingPart: 'fuel' as const } : c)), fuelDeliveries: bill() })).filter((c) => /approximated/.test(c)), [])
  // Auch neben einer Gutschrift, der einzigen gekennzeichneten Position.
  const credit = settle('2029-05', { costItems: [...costItems, item({ id: 'gut', ...later, amountCents: -5000, fuelDeliveryId: null })], fuelDeliveries: bill() })
  assert.match(textOf(credit, 'co2.half-split-approximated'), /ergeben zusammen keine Kosten; an „gas“ fehlt die Angabe/)
  // Beim Messdienst folgt der Abzug seinen Beträgen. Heizperiode 2027/2028: Für den Teil vor 2028 gelten die Stufen, und der Ausstoß in kg fehlt.
  const service = settle('2027-05', { heatingPlants: [plant({ method: 'service' })], co2Statements: [{ ...serviceStatement, period: periodKey('2027-05') }],
    fuelDeliveries: [delivery({ gridFeeCents: 120000, bioCostCents: 0, emissionsKg: null, co2CostCents: 5000 })],
    costItems: [item({ id: 'mess', amountCents: 200000, key: 'amounts', tenancyAmounts: { ta: 100000, tb: 50000, tc: 50000 }, fuelDeliveryId: null, heatingPart: undefined })] })
  // 53 % der Netzentgelte fallen auf 2028, die Hälfte davon: 318,00 €.
  assert.deepEqual([codesOf(service).filter((c) => /incomplete|approximated/.test(c)).sort(), sumRelief(service, 'gmodgRelief')], [['co2.half-split-approximated', 'co2.incomplete'], -31800])
  assert.match(textOf(service, 'co2.half-split-approximated'), /Messdienst weist den Brennstoffanteil je Nutzer nicht aus/)
})

test('#1623, #1624: Stehen Abschläge ohne Angabe neben der gekennzeichneten Schlussrechnung, nennt der Fehler sie und den Weg', () => {
  // Schlussrechnung 100 €, Abschlag 300 €; Netzentgelte 1.200 €, CO₂-Kosten 600 €: Auch zusammen reicht es für beides nicht.
  const r = central([['schluss', 10000, 'fuel'], ['abschlag', 30000, undefined]], { co2CostCents: 60000, emissionsKg: 24000 })
  // Mit der Lieferung verknüpfte Schlussrechnung 100 €: Der Abschlag über 3.000 € trüge beides, zählt aber erst mit Kennzeichen.
  const linked = settle('2029-05', { costItems: [item({ id: 'schluss', ...later, amountCents: 10000 }), item({ id: 'abschlag', ...later, description: 'abschlag', amountCents: 300000, heatingPart: undefined, fuelDeliveryId: null })],
    fuelDeliveries: [delivery({ invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 120000, bioCostCents: 0, co2CostCents: 60000, emissionsKg: 24000 })] })
  for (const x of [r, linked]) for (const code of ['co2.exceeds-heating', 'co2.half-split-exceeds']) {
    assert.match(textOf(x, code), /„abschlag“ fehlt die Angabe.+Abschläge.+kennzeichnen Sie auch die Abschläge als „Brennstoff\/Energie“/, code)
  }
  // Der genannte Weg hilft: 3.100 € tragen 1.800 €.
  const marked = central([['schluss', 10000, 'fuel'], ['abschlag', 300000, 'fuel']], { co2CostCents: 60000, emissionsKg: 24000 })
  assert.deepEqual([codesOf(marked).filter((c) => /exceeds/.test(c)), sumRelief(marked, 'gmodgRelief')], [[], -60000])
})

test('Invariante #1623, #1624: Die Abzüge sind nie höher als die Brennstoffkosten, die die Mieter getragen haben; entfällt einer, sagt es ein Fehler', () => {
  const die = makeDice(1624)
  const int = (lo: number, hi: number): number => lo + die(hi - lo + 1)
  const chance = (p: number): boolean => die(1000) < p * 1000
  const pick = <T>(list: readonly T[]): T => list[die(list.length)] as T
  const seen = { both: 0, co2: 0, half: 0, none: 0 }
  for (let i = 0; i < 400; i++) {
    const perUnit = chance(0.4)
    const year = pick([2025, 2027, 2028, 2029])
    const own = { period: periodKey(`${year}-05`) }
    const bills = Array.from({ length: int(1, 5) }, (_, k) => {
      const unit = pick(['a', 'b', 'c'])
      // Eine Lieferung, zu der nur eine Gutschrift gehört, zählt Mietfuchs gar nicht (`fuel.credit-only`); das ist eine andere Lage.
      const linked = chance(0.25)
      return item({ id: `p${k}`, ...own, amountCents: !linked && chance(0.2) ? -int(1, 60000) : int(1, 150000), heatingPart: pick(['fuel', 'operating', 'metering', undefined]), fuelDeliveryId: linked ? (perUnit ? `d${unit}` : 'd') : null,
        ...(perUnit ? { key: 'direct' as const, directUnitId: unit } : {}) })
    })
    const bill = (id: string, unitId: string | null) => delivery({ id, unitId, invoiceFrom: `${year}-05-01`, invoiceTo: `${year + 1}-04-30`, emissionsKg: int(15000, 40000), co2CostCents: int(100, 60000), gridFeeCents: int(100, 90000), bioCostCents: chance(0.5) ? 0 : int(0, 30000) })
    const base = three()
    const r = settle(`${year}-05`, {
      heatingPlants: [plant(perUnit ? { supply: 'perUnit' } : {})], costItems: bills,
      // Alle Positionen haben denselben Schlüssel. Nach dem ganzen Topf mit verschiedenen Schlüsseln und Leerstand gilt die Schranke nicht.
      // Manchmal steht eine Wohnung leer: Ihren Teil trägt der Vermieter, und dafür gibt es keinen Abzug.
      tenancies: chance(0.3) ? base.tenancies.filter((t) => t.id !== 'tc') : base.tenancies,
      fuelDeliveries: perUnit ? flats.map(([unit]) => bill(`d${unit}`, unit)) : [bill('d', null)],
    })
    const canBeFuel = new Set(bills.filter((b) => b.fuelDeliveryId !== null || b.heatingPart === 'fuel' || b.heatingPart === undefined).map((b) => b.id))
    const label = `${i} ${perUnit} ${year} ${JSON.stringify(bills.map((b) => [b.amountCents, b.heatingPart, b.fuelDeliveryId, b.directUnitId]))}`
    // Je Wohnung bei der Etagenheizung, sonst über alle Mieter; je Abzug ein halber Cent Rundung.
    const groups = perUnit ? r.statements.map((st) => [st]) : [r.statements]
    for (const group of groups) {
      const rows = group.flatMap((st) => st.rows)
      const relief = -rows.filter((row) => row.kind === 'co2Relief' || row.kind === 'gmodgRelief').reduce((a, row) => a + row.shareCents, 0)
      const fuel = rows.filter((row) => canBeFuel.has(row.costItemId)).reduce((a, row) => a + row.shareCents, 0)
      assert.ok(relief <= Math.max(0, fuel) + 2, `${label}: ${relief} > ${fuel}`)
    }
    const [co2, half] = [sumRelief(r, 'co2Relief') < 0, sumRelief(r, 'gmodgRelief') < 0]
    const split = r.heating?.[0]?.co2?.halfSplit
    seen[co2 && half ? 'both' : co2 ? 'co2' : half ? 'half' : 'none']++
    if (!perUnit && !half && year >= 2028) assert.ok(codesOf(r).includes('co2.half-split-exceeds'), label)
    if (!perUnit && !co2) assert.ok(codesOf(r).includes('co2.exceeds-heating'), label)
    if (!perUnit && half) assert.ok(!codesOf(r).includes('co2.half-split-exceeds') && (split?.landlordGridFeeCents ?? 0) + (split?.landlordBioCents ?? 0) > 0, label)
    assert.equal(sumOf(r), bills.reduce((a, b) => a + b.amountCents, 0), label)
  }
  assert.ok(seen.both > 40 && seen.co2 > 40 && seen.none > 40, JSON.stringify(seen))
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

// Eine zentrale Heizung ab Mai 2025: 40.000 kg auf 600 m² sind die höchste Stufe, 95 % der CO₂-Kosten trägt der Vermieter. A 300 m², B 180 m², C 120 m².
type Bill = readonly [id: string, cents: number, over: Partial<Parameters<typeof item>[0]>]
const unmarked = { heatingPart: undefined, fuelDeliveryId: null }
const y25 = { period: periodKey('2025-05'), fuelDeliveryId: null }
const pots = (bills: readonly Bill[], co2CostCents: number, tenants: readonly string[] = ['ta', 'tb', 'tc'], over: Partial<ReturnType<typeof delivery>> = {}, more: Parameters<typeof settle>[1] = {}, year = '2025') => settle(`${year}-05`, {
  heatingPlants: [plant(year === '2025' ? { gmodg43InstalledOn: null } : {})], tenancies: three().tenancies.filter((t) => tenants.includes(t.id)),
  costItems: bills.map(([id, amountCents, x]) => item({ ...y25, period: periodKey(`${year}-05`), id, description: id, amountCents, ...x })),
  fuelDeliveries: [delivery({ invoiceFrom: `${year}-05-01`, invoiceTo: `${Number(year) + 1}-04-30`, emissionsKg: 40000, co2CostCents, ...over })], ...more,
})
const onlyC: Partial<Parameters<typeof item>[0]> = { key: 'direct', directUnitId: 'c', heatingPart: 'operating' }

test('#1626: Leerstand und verschiedene Schlüssel: Abgezogen wird nach den Positionen, die Brennstoff sein können, wie mit der Angabe', () => {
  // C trägt 20 % von 3.000 € Gas und 3.000 € Strom. 95 % von 2.000 € sind 1.900 €, davon 20 % = 380 €; vorher 1.900 × 3.600 ÷ 6.000 = 1.140 €.
  const run = (gas: Partial<Parameters<typeof item>[0]>, more = {}) => pots([['Gas', 300000, gas], ['Strom', 300000, onlyC]], 200000, ['tc'], {}, more)
  const open = run(unmarked)
  assert.deepEqual([tenantSum(open), sumRelief(open, 'co2Relief')], [322000, -38000])
  assert.equal(tenantSum(run({})), tenantSum(open))
  assert.match(textOf(open, 'co2.share-approximated'), /Keine Position der Heizanlage ist als Brennstoff gekennzeichnet.+nach dem Anteil an den Positionen, die Brennstoff sein können \(ohne Betrieb und Messung\)/)
  assert.doesNotMatch(textOf(open, 'co2.share-approximated'), /allen Heizkosten/)
  assert.ok(!codesOf(open).includes('co2.fuel-unclear'))
  assert.match(open.statements[0]?.rows.find((r) => r.kind === 'co2Relief')?.steps?.[1]?.value ?? '', /× 600,00\s€ ÷ 3\.000,00\s€ = 380,00\s€/)
  // Neben einer gekennzeichneten Gutschrift über 100 €: Brennstoff sind 2.900 €, C trägt davon 580 €, wieder 20 %.
  const credit = pots([['Gas', 300000, unmarked], ['gut', -10000, {}], ['Strom', 300000, onlyC]], 200000, ['tc'])
  assert.equal(sumRelief(credit, 'co2Relief'), -38000)
})

test('#1626: Gas ohne Messwerte bleibt beim Vermieter: Vom Betrieb der Mieter wird nichts abgezogen', () => {
  // Gas 6.000 € nach Verbrauch ohne Ablesung, Betrieb 660 €, CO₂-Kosten 600 €. Vorher zahlten die Mieter zu wenig.
  const run = (gas: Partial<Parameters<typeof item>[0]>) => pots([['Gas', 600000, { key: 'meter', meterType: 'waerme', ...gas }], ['Betrieb', 66000, { heatingPart: 'operating' }]], 60000)
  for (const r of [run(unmarked), run({})]) assert.deepEqual([tenantSum(r), sumRelief(r, 'co2Relief')], [66000, 0])
  assert.match(textOf(run(unmarked), 'co2.share-approximated'), /Kein Mieter hat davon etwas bezahlt; Mietfuchs zieht deshalb nichts ab/)
})

test('#1626: Fehlt die Angabe an verschieden verteilten Positionen, nennt eine Warnung je Mieter, was möglich ist', () => {
  // Gas nach Fläche und Strom nur für C, beide 3.000 € ohne Angabe: nur Gas 380 €, nur Strom 1.900 €, beides 1.140 €.
  const r = pots([['Gas', 300000, unmarked], ['Strom', 300000, { ...onlyC, ...unmarked }]], 200000, ['tc'])
  assert.equal(sumRelief(r, 'co2Relief'), -114000)
  assert.match(textOf(r, 'co2.fuel-unclear'), /An „Gas“ und „Strom“ fehlt die Angabe, ob es Brennstoff ist.+abgezogen 1\.140,00\s€, möglich 380,00\s€ bis 1\.900,00\s€.+Kennzeichnen Sie jede Brennstoffposition.+„Brennstoff\/Energie“/)
  assert.equal(r.notices.find((n) => n.code === 'co2.fuel-unclear')?.level, 'warning')
  assert.ok(!codesOf(r).includes('co2.share-approximated'))
  // Der genannte Weg hilft: das Gas gekennzeichnet, der Strom noch nicht.
  const marked = pots([['Gas', 300000, {}], ['Strom', 300000, onlyC]], 200000, ['tc'])
  assert.deepEqual([sumRelief(marked, 'co2Relief'), codesOf(marked).includes('co2.fuel-unclear')], [-38000, false])
  // Trägt der Strom (1.000 €) die CO₂-Kosten allein nicht, bleiben Gas allein und beides: 1.900 × (600 + 1.000) ÷ 4.000 = 760 €.
  assert.match(textOf(pots([['Gas', 300000, unmarked], ['Strom', 100000, { ...onlyC, ...unmarked }]], 200000, ['tc']), 'co2.fuel-unclear'), /abgezogen 760,00\s€, möglich 380,00\s€ bis 760,00\s€/)
  // Gleich verteilt: kein Unterschied, keine Warnung, und nach allen Heizkosten wie bisher.
  const same = pots([['Gas', 300000, unmarked], ['Wartung', 30000, unmarked], ['Betrieb', 20000, { heatingPart: 'operating' }]], 60000)
  assert.deepEqual([reliefs(same, 'co2Relief'), codesOf(same).includes('co2.fuel-unclear')], [[-28500, -17100, -11400], false])
  assert.match(textOf(same, 'co2.share-approximated'), /nach dem Anteil an allen Heizkosten/)
})

const byService = { heatingPlants: [plant({ gmodg43InstalledOn: null, method: 'service' })], co2Statements: [{ ...serviceStatement, period: periodKey('2025-05') }] }

test('#1626: Messdienst ohne Einzelbeträge: Seine Rechnung zählt mit, auch als Betrieb oder Messung gekennzeichnet, und die Warnung nennt die Spanne', () => {
  // 6.000 € nach Fläche und 3.000 € nur für C (20 % der Fläche), Vermieteranteil 1.900 €. Nur die Rechnung des Messdienstes: 380 €, nur die andere Position: 1.900 €,
  // alles: 1.900 × (1.200 + 3.000) ÷ 9.000 = 886,67 €.
  for (const heatingPart of ['metering', 'operating'] as const) {
    const run = (part: 'fuel' | typeof heatingPart) => pots([['Messdienst', 600000, { ...unmarked, heatingPart: part }], ['Anderes', 300000, { ...onlyC, ...unmarked }]], 200000, ['tc'], {}, byService)
    const r = run(heatingPart)
    assert.equal(sumRelief(r, 'co2Relief'), -88667)
    assert.match(textOf(r, 'co2.fuel-unclear'), /in welcher Position: „Messdienst“ und „Anderes“.+abgezogen 886,67\s€, möglich 380,00\s€ bis 1\.900,00\s€.+auch die Rechnung des Messdienstes/)
    // Der genannte Weg: seine Rechnung als Brennstoff.
    assert.deepEqual([sumRelief(run('fuel'), 'co2Relief'), codesOf(run('fuel')).filter((c) => /unclear|approximated/.test(c))], [-38000, []])
  }
})

test('#1626: Invariante beim Messdienst ohne Einzelbeträge: Jede Position, auch Betrieb und Messung, kann seine Rechnung sein; der Abzug liegt in der Spanne', () => {
  const rnd = makeRng(16262)
  const cent = (text = ''): number => Number(text.replace(/[^\d]/g, ''))
  let [warned, quiet] = [0, 0]
  for (let round = 0; round < 60; round++) {
    const keys = [{ key: 'area' }, { key: 'units' }, { key: 'direct', directUnitId: 'c' }, { key: 'meter', meterType: 'waerme' }] as const
    const one = rnd() < 0.3 ? keys[Math.floor(rnd() * 2)] : undefined
    const bills = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i): Bill => [`p${i}`, 1000 + Math.floor(rnd() * 400000), {
      ...(one ?? keys[Math.floor(rnd() * keys.length)]), heatingPart: rnd() < 0.4 ? undefined : rnd() < 0.5 ? 'operating' : 'metering' }])
    const cost = 1000 + Math.floor(rnd() * 100000)
    const run = (list: readonly Bill[]) => pots(list, cost, ['ta', 'tc'], {}, byService)
    const r = run(bills)
    const warning = textsOf(r, 'co2.fuel-unclear').join(' ')
    for (let pick = 1; pick < 2 ** bills.length; pick++) {
      const chosen = bills.filter((_, i) => (pick >> i) % 2 === 1)
      if (chosen.reduce((a, [, cents]) => a + cents, 0) < cost) continue
      const marked = run(bills.map((b) => (chosen.includes(b) ? [b[0], b[1], { ...b[2], heatingPart: 'fuel' }] : [b[0], b[1], { ...b[2], heatingPart: 'operating' }])))
      for (const t of ['ta', 'tc']) {
        const line = new RegExp(`Mieter ${t.slice(1).toUpperCase()} \\([A-C]\\): abgezogen ([\\d.,]+)\\s€, möglich ([\\d.,]+)\\s€ bis ([\\d.,]+)\\s€`).exec(warning)
        const [now, then] = [-reliefOf(r, t, 'co2Relief'), -reliefOf(marked, t, 'co2Relief')]
        const label = JSON.stringify({ round, bills, cost, pick, t, now, then })
        if (line) assert.ok(now === cent(line[1]) && then >= cent(line[2]) - 3 && then <= cent(line[3]) + 3, label)
        else assert.ok(Math.abs(now - then) <= 4, label)
      }
    }
    if (warning) warned++
    else quiet++
  }
  assert.ok(warned > 10 && quiet > 5, `${warned} ${quiet}`)
})

test('#1626: Messdienst mit gekennzeichnetem Gas: Trägt es die CO₂-Kosten, zählt nur das Gas, wie ohne Messdienst', () => {
  for (const more of [byService, {}]) for (const strom of [onlyC, { ...onlyC, ...unmarked }]) {
    const r = pots([['Gas', 400000, {}], ['Strom', 300000, strom]], 200000, ['tc'], {}, more)
    // 1.900 € × 800 ÷ 4.000 = 380 €.
    assert.deepEqual([sumRelief(r, 'co2Relief'), codesOf(r).filter((c) => /unclear|approximated/.test(c))], [-38000, []])
    assert.equal(r.statements[0]?.rows.find((x) => x.kind === 'co2Relief')?.basisText, 'nach Ihrem Anteil an den Brennstoffkosten')
  }
  // Gekennzeichnet sind nur 1.000 €, weniger als die CO₂-Kosten: wieder alles, mit Warnung.
  const small = pots([['Gas', 100000, {}], ['Strom', 300000, { ...onlyC, ...unmarked }]], 200000, ['tc'], {}, byService)
  // 1.900 × (200 + 3.000) ÷ 4.000 = 1.520 €; der Strom allein 1.900 €, doch das Gas ist sicher dabei.
  assert.equal(sumRelief(small, 'co2Relief'), -152000)
})

test('#1626: Der Ausweis nennt den Maßstab, wenn Betrieb und Messung nicht zählen', () => {
  const basis = (gas: Partial<Parameters<typeof item>[0]>, strom: Partial<Parameters<typeof item>[0]>) => pots([['Gas', 300000, gas], ['Strom', 300000, { ...onlyC, ...strom }]], 100000, ['tc']).heating?.[0]?.co2
  assert.equal(basis(unmarked, {})?.shareBasis, 'possibleFuel')
  for (const c of [basis({}, {}), basis(unmarked, unmarked)]) assert.ok(c && !('shareBasis' in c))
})

test('#1626: Spanne bei vielen gleich verteilten Abschlägen: Auch ein Teil von ihnen kann der Brennstoff sein', () => {
  // Zwölf Abschläge zu 250 € nach Fläche und 1.000 € Strom für C, CO₂-Kosten 2.000 €. Alles: 1.900 × (600 + 1.000) ÷ 4.000 = 760 €. Nur Abschläge: 380 €.
  // Strom und vier Abschläge, zusammen gerade 2.000 €: 1.900 × (200 + 1.000) ÷ 2.000 = 1.140 €. Mit elf Abschlägen rechnet Mietfuchs jede Auswahl einzeln.
  const run = (n: number, cents = 25000, co2 = 200000) => textOf(pots([...Array.from({ length: n }, (_, i): Bill => [`Abschlag ${i + 1}`, cents + (cents === 25000 ? 0 : i * i * i), unmarked]), ['Strom', 100000, { ...onlyC, ...unmarked }]], co2, ['tc']), 'co2.fuel-unclear')
  assert.match(run(12), /abgezogen 760,00\s€, möglich etwa 380,00\s€ bis 1\.140,00\s€/)
  assert.match(run(11), /möglich 380,00\s€ bis 1\.140,00\s€/)
  // Abschläge zu 300 €: Neben dem Strom braucht es wieder vier, 1.900 × (240 + 1.000) ÷ 2.200 = 1.070,91 €.
  assert.match(run(12, 30000).replace(/\s/g, ' '), /bis 1\.070,\d\d €/)
  // Zwanzig verschieden hohe Beträge haben zu viele Summen; dann gilt die Grenze selbst, wie bei 250 €.
  assert.match(run(20, 25001), /bis 1\.140,00\s€/)
})

test('#1626: Ohne CO₂-Kosten nennt kein Hinweis eine Näherung ihres Abzugs, und eine Näherung nach § 5a steht immer da', () => {
  const run = (over: object, more = {}) => pots([['Gas', 300000, unmarked], ['Strom', 300000, { ...onlyC, ...unmarked }]], 0, ['tc'], { bioCostCents: 0, ...over }, more, '2029')
  const zero = run({ emissionsKg: 0, co2CostCents: 0, gridFeeCents: 120000 })
  assert.deepEqual(codesOf(zero).filter((c) => /unclear|approximated/.test(c)), ['co2.fuel-unclear'])
  // CO₂-Kosten 2.000 € und Netzentgelte 3.000 €: Beide Positionen zusammen tragen sie, eine allein nicht. Für § 5a gibt es keine Spanne, aber eine Näherung ist es.
  const both = run({ co2CostCents: 200000, gridFeeCents: 300000 })
  assert.match(textOf(both, 'co2.half-split-approximated'), /Netzentgelten und Biobrennstoff.+Näherung/)
  assert.match(textOf(both, 'co2.fuel-unclear'), /Anteils an den CO₂-Kosten/)
  // Steht die Näherung schon bei den CO₂-Kosten, bleibt es bei einem Hinweis.
  const once = pots([['Gas', 300000, unmarked], ['Strom', 300000, onlyC]], 0, ['tc'], { bioCostCents: 0, co2CostCents: 20000, gridFeeCents: 30000 }, {}, '2029')
  assert.deepEqual(codesOf(once).filter((c) => /approximated/.test(c)), ['co2.share-approximated'])
})

test('#1626: CO₂-Kosten über der Hälfte des gekennzeichneten Brennstoffs: Eine Warnung fragt nach den Abschlägen', () => {
  // Schlussrechnung 700 € nur für C, gekennzeichnet; 3.000 € Abschläge nach Fläche ohne Angabe; CO₂-Kosten 600 €, Vermieter 570 €.
  // Nur die Schlussrechnung: 570 €. Beides: 570 × (700 + 600) ÷ 3.700 = 200,27 €.
  const run = (co2: number, part: 'fuel' | 'operating' | undefined, link: string | null = null) => pots([['Schlussrechnung', 70000, { ...onlyC, heatingPart: 'fuel', fuelDeliveryId: link }], ['Abschläge', 300000, { fuelDeliveryId: null, heatingPart: part }]], co2, ['tc'])
  for (const link of [null, 'd1']) {
    const r = run(60000, undefined, link)
    assert.equal(sumRelief(r, 'co2Relief'), -57000)
    assert.match(textOf(r, 'co2.fuel-unclear'), /mehr als die Hälfte.+„Abschläge“.+abgezogen 570,00\s€, möglich 200,27\s€ bis 570,00\s€.+auch Abschläge an den Versorger/)
  }
  // Genau die Hälfte, und mit vollständigen Angaben: still.
  for (const r of [run(35000, undefined), run(60000, 'operating'), run(60000, 'fuel')]) assert.ok(!codesOf(r).includes('co2.fuel-unclear'))
  assert.equal(sumRelief(run(60000, 'fuel'), 'co2Relief'), -20027)
  // Gleich verteilt: kein anderer Betrag, keine Warnung.
  assert.ok(!codesOf(pots([['Schlussrechnung', 70000, {}], ['Abschläge', 300000, unmarked]], 60000, ['tc'])).includes('co2.fuel-unclear'))
})

test('#1626: Messdienst: Machen die CO₂-Kosten mehr als die Hälfte der gekennzeichneten Nachzahlung aus, zählt seine Rechnung für die Spanne auch als Betrieb oder Messung', () => {
  // Nachzahlung 700 € nur für C als Brennstoff, Rechnung des Messdienstes 5.000 € nach Fläche (C 20 %), CO₂-Kosten 600 €, Vermieter 570 €.
  // Nur die Nachzahlung: 570 €. Beides: 570 × (700 + 1.000) ÷ 5.700 = 170 €.
  const run = (part: 'fuel' | 'operating' | 'metering' | undefined) => pots([['Nachzahlung', 70000, { ...onlyC, heatingPart: 'fuel' }], ['Messdienst', 500000, { ...unmarked, heatingPart: part }], ['Null', 0, unmarked]], 60000, ['tc'], {}, byService)
  for (const part of ['operating', 'metering', undefined] as const) {
    const r = run(part)
    assert.equal(sumRelief(r, 'co2Relief'), -57000)
    const text = textOf(r, 'co2.fuel-unclear')
    assert.match(text, /mehr als die Hälfte.+nicht als Brennstoff gekennzeichnet ist daneben „Messdienst“.+abgezogen 570,00\s€, möglich 170,00\s€ bis 570,00\s€.+auch die Rechnung des Messdienstes.+die übrigen als Betrieb oder Messung.+ist nichts weiter zu tun; diese Warnung bleibt dann stehen/)
    assert.doesNotMatch(text, /fehlt an|„Null“/)
  }
  // Der genannte Weg: 170 €, ohne Warnung.
  assert.deepEqual([sumRelief(run('fuel'), 'co2Relief'), codesOf(run('fuel')).includes('co2.fuel-unclear')], [-17000, false])
})

test('#1626: Die Warnung nennt nur Positionen mit einem Betrag und bei Mietern ohne Abzug 0,00 €', () => {
  // Schlussrechnung 3.000 € nur für C, Abschläge 3.000 € nach Fläche ohne Angabe, CO₂-Kosten 2.000 €: A bekommt nichts, möglich sind 1.900 × 1.500 ÷ 6.000 = 475 €.
  for (const part of ['fuel', undefined] as const) for (const more of [byService, {}]) {
    const r = pots([['Schlussrechnung', 300000, { ...onlyC, heatingPart: part }], ['Abschläge', 300000, unmarked], ['Null', 0, unmarked]], 200000, ['ta', 'tb', 'tc'], {}, more)
    const text = textOf(r, 'co2.fuel-unclear')
    assert.doesNotMatch(text, /-0,00|„Null“/)
    if (part === 'fuel') assert.match(text, /Mieter A \(A\): abgezogen 0,00\s€, möglich 0,00\s€ bis 475,00\s€/)
  }
})

test('#1626: Dieselbe Regel für Netzentgelte und Biobrennstoff', () => {
  // 1.200 € Netzentgelte, die Hälfte sind 600 €, davon trägt C 20 % des Gases: 120 €. Mit CO₂-Angaben und ohne.
  for (const co2 of [{ co2CostCents: 20000, emissionsKg: 40000 }, { co2CostCents: null, emissionsKg: null }]) {
    const run = (gas: Partial<Parameters<typeof item>[0]>, strom: Partial<Parameters<typeof item>[0]> = {}) => pots([['Gas', 300000, gas], ['Strom', 300000, { ...onlyC, ...strom }]], 0, ['tc'], { gridFeeCents: 120000, bioCostCents: 0, ...co2 }, {}, '2029')
    assert.deepEqual([run(unmarked), run({})].map((r) => sumRelief(r, 'gmodgRelief')), [-12000, -12000])
    // Beides ohne Angabe: 600 × 3.600 ÷ 6.000 = 360 €, möglich 120 € bis 600 €.
    const r = run(unmarked, unmarked)
    assert.equal(sumRelief(r, 'gmodgRelief'), -36000)
    assert.ok(textsOf(r, 'co2.fuel-unclear').some((t) => /Netzentgelten und Biobrennstoff.+abgezogen 360,00\s€, möglich 120,00\s€ bis 600,00\s€/.test(t)))
  }
})

test('#1626: Invariante: Ohne Warnung ergibt jede mögliche Kennzeichnung denselben Abzug; mit Warnung liegt er in der genannten Spanne', () => {
  const rnd = makeRng(1626)
  const cent = (text: string): number => Number(text.replace(/[^\d]/g, ''))
  let [warned, quiet, unpaid] = [0, 0, 0]
  for (let round = 0; round < 120; round++) {
    const keys = [{ key: 'area' }, { key: 'units' }, { key: 'direct', directUnitId: 'c' }, { key: 'direct', directUnitId: 'a' }, { key: 'meter', meterType: 'waerme' }] as const
    const oneKey = rnd() < 0.3 ? keys[Math.floor(rnd() * keys.length)] : undefined
    const bills = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i): Bill => [`p${i}`, 1000 + Math.floor(rnd() * 400000), {
      ...(oneKey ?? keys[Math.floor(rnd() * keys.length)]), heatingPart: rnd() < 0.6 ? undefined : rnd() < 0.6 ? 'operating' : 'metering' }])
    const tenants = ['ta', 'tb', 'tc'].filter(() => rnd() < 0.7)
    if (tenants.length === 0) tenants.push('tb')
    const half = rnd() < 0.5
    const cost = 1000 + Math.floor(rnd() * 200000)
    const run = (list: readonly Bill[]) => (half ? pots(list, 0, tenants, { gridFeeCents: cost, bioCostCents: 0 }, {}, '2029') : pots(list, cost, tenants))
    const kind = half ? 'gmodgRelief' : 'co2Relief'
    const r = run(bills)
    const label = JSON.stringify({ round, bills, tenants, cost, half })
    const total = -sumRelief(r, kind)
    const possible = bills.filter(([, , over]) => over.heatingPart === undefined)
    // Nie mehr als der Anteil des Vermieters am CO₂-Betrag der Positionen, die Brennstoff sein können und die Mieter tragen.
    const paid = r.statements.reduce((a, x) => a + x.rows.filter((row) => possible.some(([id]) => id === row.costItemId)).reduce((b, row) => b + row.shareCents, 0), 0)
    const sum = possible.reduce((a, [, cents]) => a + cents, 0)
    assert.ok(total <= (sum > 0 ? (cost * (half ? 0.5 : 0.95) * paid) / sum : 0) + 3, label)
    const warning = textsOf(r, 'co2.fuel-unclear')
    const readings = possible.length === 0 || sum < cost ? [] : Array.from({ length: 2 ** possible.length - 1 }, (_, i) => possible.filter((__, j) => ((i + 1) >> j) % 2 === 1).map(([id]) => id))
      .filter((ids) => possible.filter(([id]) => ids.includes(id)).reduce((a, [, cents]) => a + cents, 0) >= cost)
    for (const ids of readings) {
      const marked = run(bills.map(([id, cents, over]) => [id, cents, { ...over, heatingPart: ids.includes(id) ? 'fuel' : over.heatingPart ?? 'operating' }]))
      for (const t of tenants) {
        const [now, then] = [-reliefOf(r, t, kind), -reliefOf(marked, t, kind)]
        const line = warning.map((x) => new RegExp(`Mieter ${t.slice(1).toUpperCase()} \\([A-C]\\): abgezogen ([\\d.,]+)\\s€, möglich ([\\d.,]+)\\s€ bis ([\\d.,]+)\\s€`).exec(x)).find((x) => x)
        if (line) assert.ok(then >= cent(line[2] ?? '') - 3 && then <= cent(line[3] ?? '') + 3 && now === cent(line[1] ?? ''), `${label} ${ids} ${t}: ${then}`)
        else assert.ok(Math.abs(now - then) <= 4, `${label} ${ids} ${t}: ${now} statt ${then}`)
      }
    }
    if (warning.length > 0) warned++
    else if (readings.length > 0 && total > 0) quiet++
    else if (readings.length > 0) unpaid++
  }
  assert.ok(warned > 10 && quiet > 10 && unpaid > 2, `${warned} ${quiet} ${unpaid}`)
})

test('#1626: Viele Abschläge ohne Angabe: Gleich verteilte zählen für die Spanne zusammen; ab dreizehn Verteilungen bleibt die Warnung ohne Spanne', () => {
  // Zwölf Abschläge zu 250 € nach Fläche und 3.000 € Strom nur für C: dieselben Beträge wie mit einer Gasrechnung.
  const advances = Array.from({ length: 12 }, (_, i): Bill => [`Abschlag ${i + 1}`, 25000, unmarked])
  const r = pots([...advances, ['Strom', 300000, { ...onlyC, ...unmarked }]], 200000, ['tc'])
  assert.match(textOf(r, 'co2.fuel-unclear'), /abgezogen 1\.140,00\s€, möglich etwa 380,00\s€ bis 1\.900,00\s€/)
  // Dreizehn Positionen, deren Teil für A und C je anders ist.
  const own = Array.from({ length: 13 }, (_, i): Bill => [`Rechnung ${i + 1}`, 100000, { ...unmarked, key: 'amounts', tenancyAmounts: { ta: 1000 * (i + 1), tb: 0, tc: 100000 - 1000 * (i + 1) } }])
  assert.match(textOf(pots(own, 60000), 'co2.fuel-unclear'), /wäre der Abzug höher oder niedriger\. /)
})

test('#1624: Etagenheizung: Wechselte der Mieter, dürfen beide kürzen, und der Satz steht in der Mehrzahl', () => {
  const r = settle('2029-05', {
    tenancies: [...three().tenancies.filter((t) => t.id !== 'tb'), { ...tenant('tb', 'b'), end: '2029-10-31' }, { ...tenant('tn', 'b'), start: '2029-11-01' }],
    heatingPlants: [plant({ supply: 'perUnit' })],
    costItems: flats.map(([unit]) => item({ id: `g${unit}`, ...later, amountCents: unit === 'b' ? 15000 : 200000, key: 'direct', directUnitId: unit, fuelDeliveryId: `d${unit}` })),
    fuelDeliveries: flats.map(([unit]) => delivery({ id: `d${unit}`, unitId: unit, invoiceFrom: '2029-05-01', invoiceTo: '2030-04-30', gridFeeCents: 40000, bioCostCents: 10000, emissionsKg: 8000, co2CostCents: 20000 })),
  })
  for (const code of ['co2.half-split-exceeds', 'co2.exceeds-heating']) assert.match(textOf(r, code), /dürfen ihre Mieter ihren Anteil an den Heizkosten um 3 % kürzen/, code)
})
