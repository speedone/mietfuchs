// Wächter für eingefrorene Schreiben einer Mieterhöhung (#1041): Ein angelegter Entwurf hält seine Grundlage fest, und ein
// Nachdruck muss Wort für Wort das Schreiben von damals ergeben. Die Ansichten in testing/rentIncreaseFrozen.json sind mit
// dem Stand vor #1041 erzeugt (Vergleichswohnungen ohne Ausstattung, ohne Aufschlüsselung; der Fall `equipment` mit #1052); jede neue Angabe ist
// freiwillig, und ohne sie bleibt jedes dieser Schreiben gleich. Neu erzeugen nur, wenn sich ein Schreiben bewusst ändern
// soll: die Ausgabe von `views()` mit `JSON.stringify(…, null, 1)` in die Datei schreiben und die Änderung begründen.
import { expect, test } from 'vitest'
import frozenRaw from './testing/rentIncreaseFrozen.json?raw'
import type { RentIncreaseBasis, RentIncreasePlan } from './types'
import { rentIncreaseLetterView } from './rentIncreaseLetter'

const PLAN: RentIncreasePlan = {
  kind: 'comparison', state: 'possible', reasons: [], refusals: [], warnings: [], needs: [], currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: '2024-02-01', earliestReceivedOn: '2026-11-20', effectiveFrom: '2027-02', earliestEffectiveFrom: '2027-02',
  consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' },
  cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 20, reduced: false, modernizationCents: 0, limitCents: 60000 },
  comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: null, limitCents: 60000 },
  index: null, maxCents: 60000, newCents: 58000, steps: [], staggered: null, legalValues: [],
}
const SURVEY = { name: 'Qualifizierter Mietspiegel Musterstadt 2025', asOf: '2025-04', field: 'Baujahr 1950 bis 1964, mittlere Lage', rangeLowCentsPerM2: 850, rangeHighCentsPerM2: 1100, availableAt: 'www.musterstadt.de/mietspiegel' }
const BASIS: RentIncreaseBasis = {
  version: 1, letterDate: '2026-11-20', request: { kind: 'comparison' }, plan: PLAN,
  letter: {
    justification: 'comparables', survey: null, expert: null, database: null,
    comparables: [
      { address: 'Ahornweg 3, 12345 Musterstadt', location: '1. OG links', areaM2: 58, centsPerM2: 1020 },
      { address: 'Ahornweg 5, 12345 Musterstadt', location: 'EG rechts', areaM2: 62, centsPerM2: 1010 },
      { address: 'Birkenstraße 8, 12345 Musterstadt', location: '2. OG Mitte', areaM2: 60, centsPerM2: 1050 },
    ],
    qualifiedSurvey: 'yes', qualified: SURVEY, recipientName: 'Anna und Ben Becker', severalLandlords: false, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: 'Für Rückfragen bin ich gern erreichbar.',
  },
  rentCap: { answer: 'no', answeredOn: '2026-11-20' },
  sender: { name: 'Max Vermieter', address: 'Ahornstraße 3, 12345 Musterstadt', contact: 'Tel. 0123 456', returnLine: 'Max Vermieter · Ahornstraße 3, 12345 Musterstadt', footer: '' },
  recipient: ['Anna und Ben Becker', 'Lindenweg 12', '12345 Musterstadt'], salutation: 'Guten Tag Anna und Ben Becker,',
  premises: { propertyName: 'Haus', address: 'Lindenweg 12, 12345 Musterstadt', unitName: 'EG', areaM2: 60 }, inclusive: false,
  prepayments: { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0 }, sentPlan: null,
}
const INDEX_PLAN: RentIncreasePlan = { ...PLAN, kind: 'index', consent: null, cap: null, comparison: null, effectiveFrom: '2027-01', index: { from: { month: '2024-12', value: 106.1, base: 2020 }, to: { month: '2026-10', value: 110, base: 2020 } } }

// Je Fall eine Grundlage, wie sie vor #1041 angelegt werden konnte.
const CASES: Record<string, RentIncreaseBasis> = {
  comparables: BASIS,
  survey: { ...BASIS, letter: { ...BASIS.letter, severalLandlords: true, justification: 'survey', comparables: [], qualifiedSurvey: 'yes', qualified: null, survey: SURVEY } },
  expertFeatures: {
    ...BASIS,
    plan: { ...PLAN, comparison: { centsPerM2: 1020, areaM2: 60, rentCents: 61200, operatingCostsCents: null, limitCents: 61200, baseCentsPerM2: 1000, features: [
      { label: 'Balkon', kind: 'percent', amount: 200, byTenant: false, centsPerM2: 20 },
      { label: 'Einbauküche', kind: 'perM2', amount: 30, byTenant: true, centsPerM2: null },
    ] } },
    letter: { ...BASIS.letter, justification: 'expert', comparables: [], expert: { name: 'Dr. Muster', date: '2026-10-01' }, qualifiedSurvey: 'no', qualified: null },
  },
  inclusive: {
    ...BASIS, inclusive: true, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 0 },
    plan: { ...PLAN, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: 9000, limitCents: 69000 }, newCents: 66000, currentCents: 59000 },
  },
  parking: { ...BASIS, prepayments: { ...BASIS.prepayments, parkingCents: 5000, parkingLabel: 'Garage 3' } },
  flatRate: { ...BASIS, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 12000 } },
  announced: { ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 6000, announced: { cents: 27300, from: '2027-02', heatingCents: 7300 } } },
  ownTexts: { ...BASIS, texts: { subject: 'Mieterhöhung {Wohnung}', salutation: 'Liebe {Mieter},', intro: 'Einleitung', closing: 'Schluss {Datum}', greeting: 'Viele Grüße' } },
  index: { ...BASIS, plan: INDEX_PLAN, request: { kind: 'index' }, rentCap: null, letter: { ...BASIS.letter, justification: null, comparables: [], qualifiedSurvey: null, qualified: null, extraParagraph: '' } },
  // Durchsicht #1041 K3: ein gezähltes Merkmal in € je m², gemischtes Modell in beiden Richtungen, eine angekündigte
  // Vorauszahlung, die erst nach dem Wirksamwerden beginnt.
  perM2Feature: {
    ...BASIS,
    plan: { ...PLAN, comparison: { centsPerM2: 1030, areaM2: 60, rentCents: 61800, operatingCostsCents: null, limitCents: 61800, baseCentsPerM2: 1000, features: [
      { label: 'Aufzug', kind: 'perM2', amount: 30, byTenant: false, centsPerM2: 30 },
    ] } },
  },
  mixedFlatCold: { ...BASIS, prepayments: { operatingCents: 0, heatingCents: 6000, flatRateCents: 12000 } },
  mixedFlatHeating: { ...BASIS, prepayments: { operatingCents: 15000, heatingCents: 0, flatRateCents: 7000 } },
  announcedLater: { ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 6000, announced: { cents: 27300, from: '2027-05', heatingCents: 7300 } } },
  // Durchsicht 2 zu #1041, M1: Ankündigung ohne Teile bei getrennter Heizvorauszahlung, vor `coversHeating` angelegt.
  announcedWhole: { ...BASIS, prepayments: { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 23000, from: '2027-01' } } },
  // #1052: gewählte Ausstattung der Wohnung mit Energieausweis, vom Mieter Eingebautem und Geräten.
  equipment: {
    ...BASIS,
    plan: { ...PLAN, comparison: { centsPerM2: 1020, areaM2: 60, rentCents: 61200, operatingCostsCents: null, limitCents: 61200, baseCentsPerM2: 1000, features: [
      { label: 'Einbauküche', kind: 'percent', amount: 200, byTenant: false, centsPerM2: 20 },
      { label: 'Markise', kind: 'percent', amount: 0, byTenant: true, centsPerM2: null },
    ] } },
    letter: { ...BASIS.letter, equipment: [
      { group: 'fittings', label: 'Einbauküche', text: 'Einbauküche' },
      { group: 'fittings', label: 'Energieausweis', text: 'Energieausweis (Verbrauchsausweis): Endenergieverbrauch 120 kWh/(m²·a), Energieeffizienzklasse D, Energieträger Gas', atHouse: true },
      { group: 'fittings', label: 'Markise', text: 'Markise', byTenant: true },
      { group: 'fittings', label: 'Duschwand', text: 'Duschwand', byTenant: true },
      { group: 'devices', label: 'Rauchwarnmelder', text: 'Rauchwarnmelder (3)' },
    ] },
  },
  indexParking: { ...BASIS, plan: INDEX_PLAN, request: { kind: 'index' }, rentCap: null, prepayments: { ...BASIS.prepayments, parkingCents: 4000 }, letter: { ...BASIS.letter, justification: null, comparables: [], qualifiedSurvey: null, qualified: null } },
}

const views = (): Record<string, unknown> => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(CASES).map(([k, b]) => [k, rentIncreaseLetterView(b)]))))

test('#1041 eingefrorene Schreiben: jede Grundlage von vorher ergibt dieselbe Ansicht, Wort für Wort', () => {
  const frozen: unknown = JSON.parse(frozenRaw)
  expect(views()).toEqual(frozen)
})
