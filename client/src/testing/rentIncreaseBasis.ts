// Grundlage eines Schreibens zur Mieterhöhung für Tests (#191, #1041), gemeinsam für die Tests des Schreibens.
import type { RentIncreaseBasis, RentIncreasePlan } from '../types'

export const PLAN: RentIncreasePlan = {
  kind: 'comparison', state: 'possible', reasons: [], refusals: [], warnings: [], needs: [], currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: '2024-02-01', earliestReceivedOn: '2026-11-20', effectiveFrom: '2027-02', earliestEffectiveFrom: '2027-02',
  consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' },
  cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 20, reduced: false, modernizationCents: 0, limitCents: 60000 },
  comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: null, limitCents: 60000 },
  index: null, maxCents: 60000, newCents: 58000, steps: [], staggered: null, legalValues: [],
}
export const QUALIFIED = { name: 'Qualifizierter Mietspiegel Musterstadt 2025', asOf: '2025-04', field: 'Baujahr 1950 bis 1964, mittlere Lage', rangeLowCentsPerM2: 850, rangeHighCentsPerM2: 1100, availableAt: 'www.musterstadt.de/mietspiegel' }
export const BASIS: RentIncreaseBasis = {
  version: 1, letterDate: '2026-11-20', request: { kind: 'comparison' }, plan: PLAN,
  letter: {
    justification: 'comparables', survey: null, expert: null, database: null,
    comparables: [
      { address: 'Ahornweg 3, 12345 Musterstadt', location: '1. OG links', areaM2: 58, centsPerM2: 1020 },
      { address: 'Ahornweg 5, 12345 Musterstadt', location: 'EG rechts', areaM2: 62, centsPerM2: 1010 },
      { address: 'Birkenstraße 8, 12345 Musterstadt', location: '2. OG Mitte', areaM2: 60, centsPerM2: 1050 },
    ],
    qualifiedSurvey: 'yes', qualified: QUALIFIED, recipientName: 'Anna und Ben Becker', severalLandlords: false, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: 'Für Rückfragen bin ich gern erreichbar.',
  },
  rentCap: { answer: 'no', answeredOn: '2026-11-20' },
  sender: { name: 'Max Vermieter', address: 'Ahornstraße 3, 12345 Musterstadt', contact: 'Tel. 0123 456', returnLine: 'Max Vermieter · Ahornstraße 3, 12345 Musterstadt', footer: '' },
  recipient: ['Anna und Ben Becker', 'Lindenweg 12', '12345 Musterstadt'], salutation: 'Guten Tag Anna und Ben Becker,',
  premises: { propertyName: 'Haus', address: 'Lindenweg 12, 12345 Musterstadt', unitName: 'EG', areaM2: 60 }, inclusive: false,
  prepayments: { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0 }, sentPlan: null,
}
