// Vergleichswohnungen aus dem eigenen Bestand (#793, Nachtrag zu #191): welche Wohnungen das Fenster „Mieterhöhung“
// anbietet, mit welcher Anschrift, Lage, Fläche und Kaltmiete je m², und welche es mit Grund weglässt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, Property, RentIncrease, Tenancy, Unit } from '../../shared/types.ts'
import { rentComparablesOf, type RentComparablesInput } from '../src/rentComparables.ts'

const TODAY = '2026-12-04'
const property = (id: string, over: Partial<Property> = {}): RentComparablesInput['properties'][number] => ({ id, name: `Haus ${id}`, kind: 'mfh', address: `Gartenweg ${id}\n12345 Musterstadt`, ...over })
const unit = (id: string, propertyId: string, areaM2: number, over: Partial<Unit> = {}): RentComparablesInput['units'][number] => ({ id, propertyId, name: `Wohnung ${id}`, areaM2, ...over })
const tenancy = (id: string, unitId: string, over: Partial<Tenancy> = {}): RentComparablesInput['tenancies'][number] => ({
  id, unitId, start: '2021-01-01', end: null, persons: 1, baseRents: [{ from: '2021-01', monthlyCents: 60000 }], ...over,
})

function offer(over: Partial<RentComparablesInput> = {}) {
  const out = rentComparablesOf({
    today: TODAY,
    tenancyId: 'own',
    properties: [property('a'), property('b', { address: 'Am Markt 3, 54321 Nachbarort' })],
    units: [unit('u0', 'a', 60), unit('u1', 'a', 64, { floor: '1. OG links' }), unit('u2', 'b', 61.5), unit('u3', 'a', 90)],
    tenancies: [
      tenancy('own', 'u0'),
      tenancy('t1', 'u1', { baseRents: [{ from: '2021-01', monthlyCents: 60000 }, { from: '2024-05', monthlyCents: 70400 }] }),
      tenancy('t2', 'u2', { baseRents: [{ from: '2022-03', monthlyCents: 73800 }] }),
      tenancy('t3', 'u3'),
    ],
    ...over,
  })
  if (out === null) return assert.fail('kein Angebot zum Mietverhältnis')
  return out
}

test('Vergleichswohnungen aus dem Bestand: andere vermietete Wohnungen mit Anschrift, Lage, Fläche und heutiger Kaltmiete je m²', () => {
  const { candidates } = offer()
  // Die eigene Wohnung des Mieters steht nie darin; zuerst das eigene Haus, darin nach dem Abstand der Fläche.
  assert.deepEqual(candidates.map((c) => c.unitId), ['u1', 'u3', 'u2'])
  const [first] = candidates
  if (!first) return assert.fail('keine Wohnung angeboten')
  assert.deepEqual(first, {
    unitId: 'u1', propertyName: 'Haus a', sameProperty: true, unitName: 'Wohnung u1',
    // Mit Geschoss nur das Geschoss: Der freie Name der Wohnung kann den Namen eines Mieters tragen (Durchsicht S3).
    address: 'Gartenweg a, 12345 Musterstadt', location: '1. OG links',
    areaM2: 64, centsPerM2: 1100, rentSince: '2024-05', equipment: '', increaseOpen: false,
  })
  const other = candidates.find((c) => c.unitId === 'u2')
  if (!other) return assert.fail('Wohnung im anderen Haus fehlt')
  // 738,00 € auf 61,5 m² sind genau 12,00 € je m²; gerechnet ohne Gleitkommafehler.
  assert.equal(other.centsPerM2, 1200)
  assert.equal(other.sameProperty, false)
  assert.equal(other.address, 'Am Markt 3, 54321 Nachbarort')
  assert.equal(other.location, 'Wohnung u2')
})

test('Vergleichswohnungen aus dem Bestand: je m² auf den Cent abgerundet', () => {
  const { candidates } = offer({ tenancies: [tenancy('own', 'u0'), tenancy('t1', 'u1', { baseRents: [{ from: '2021-01', monthlyCents: 70499 }] })] })
  // 704,99 € / 64 m² = 11,0154… € je m²
  assert.equal(candidates.find((c) => c.unitId === 'u1')?.centsPerM2, 1101)
})

test('Vergleichswohnungen aus dem Bestand: ohne laufendes Mietverhältnis nicht angeboten, mit Inklusivmiete, ohne Fläche oder ohne Kaltmiete mit Grund weggelassen', () => {
  const out = offer({
    units: [unit('u0', 'a', 60), unit('leer', 'a', 60), unit('aus', 'a', 60), unit('inkl', 'a', 60), unit('flaeche', 'a', 0), unit('ohne', 'a', 60), unit('spaet', 'a', 60), unit('ok', 'a', 60)],
    tenancies: [
      tenancy('own', 'u0'),
      tenancy('t-aus', 'aus', { end: '2026-06-30' }),
      tenancy('t-inkl', 'inkl', { heatingModel: 'inclusive' }),
      tenancy('t-flaeche', 'flaeche'),
      tenancy('t-ohne', 'ohne', { baseRents: [] }),
      tenancy('t-spaet', 'spaet', { baseRents: [{ from: '2027-01', monthlyCents: 50000 }] }),
      tenancy('t-ok', 'ok'),
    ],
  })
  assert.deepEqual(out.candidates.map((c) => c.unitId), ['ok'])
  assert.deepEqual(out.skipped.map((s) => s.unitId), ['inkl', 'flaeche', 'ohne', 'spaet'])
  assert.match(out.skipped[0]?.reason ?? '', /Inklusivmiete/)
  assert.match(out.skipped[1]?.reason ?? '', /Wohnfläche/)
  assert.match(out.skipped[2]?.reason ?? '', /Kaltmiete/)
})

test('Vergleichswohnungen aus dem Bestand: ein Zimmer vergleicht mit Zimmern, eine Wohnung mit Wohnungen', () => {
  const units = [unit('flat', 'a', 90), unit('z1', 'a', 15, { parentUnitId: 'flat' }), unit('z2', 'a', 18, { parentUnitId: 'flat' }), unit('w', 'a', 60), unit('u0', 'a', 60)]
  const tenancies = [tenancy('own', 'u0'), tenancy('tz1', 'z1'), tenancy('tz2', 'z2'), tenancy('tw', 'w')]
  assert.deepEqual(offer({ units, tenancies }).candidates.map((c) => c.unitId), ['w'])
  assert.deepEqual(offer({ units, tenancies, tenancyId: 'tz1' }).candidates.map((c) => c.unitId), ['z2'])
})

test('Vergleichswohnungen aus dem Bestand: ein unbekanntes Mietverhältnis ergibt nichts', () => {
  assert.equal(rentComparablesOf({ today: TODAY, tenancyId: 'fehlt', properties: [], units: [], tenancies: [] }), null)
})

test('Vergleichswohnungen aus dem Bestand: Inklusivmiete schon allein über die Betriebskosten, eine Pauschale bleibt angeboten', () => {
  const out = offer({
    units: [unit('u0', 'a', 60), unit('inkl', 'a', 60), unit('pausch', 'a', 60)],
    tenancies: [tenancy('own', 'u0'), tenancy('t-inkl', 'inkl', { costModel: 'inclusive' }), tenancy('t-pausch', 'pausch', { costModel: 'flatRate', heatingModel: 'flatRate' })],
  })
  assert.deepEqual(out.candidates.map((c) => c.unitId), ['pausch'])
  assert.deepEqual(out.skipped.map((s) => s.unitId), ['inkl'])
})

test('Vergleichswohnungen aus dem Bestand: Wechsel am selben Tag nimmt das neue Mietverhältnis, ein Auszug heute läuft noch', () => {
  const wechsel = offer({
    units: [unit('u0', 'a', 60), unit('w', 'a', 50)],
    tenancies: [
      tenancy('own', 'u0'),
      tenancy('alt', 'w', { end: TODAY, baseRents: [{ from: '2021-01', monthlyCents: 40000 }] }),
      tenancy('neu', 'w', { start: TODAY, baseRents: [{ from: '2026-12', monthlyCents: 55000 }] }),
    ],
  })
  assert.deepEqual(wechsel.candidates.map((c) => [c.unitId, c.centsPerM2]), [['w', 1100]])
  const auszug = offer({ units: [unit('u0', 'a', 60), unit('w', 'a', 50)], tenancies: [tenancy('own', 'u0'), tenancy('alt', 'w', { end: TODAY })] })
  assert.deepEqual(auszug.candidates.map((c) => c.unitId), ['w'])
})

test('Vergleichswohnungen aus dem Bestand: ein Objekt ohne Anschrift ergibt eine leere Anschrift, ohne Geschoss steht der Name als Lage', () => {
  const out = offer({ properties: [property('a', { address: '' })], units: [unit('u0', 'a', 60), unit('w', 'a', 50, { floor: '  ' })], tenancies: [tenancy('own', 'u0'), tenancy('tw', 'w')] })
  assert.equal(out.candidates[0]?.address, '')
  assert.equal(out.candidates[0]?.location, 'Wohnung w')
})

test('Vergleichswohnungen aus dem Bestand: Garage, Stellplatz und Objekte der Art „Sonstiges“ sind keine Wohnungen, weder angeboten noch genannt (Durchsicht S4)', () => {
  const out = offer({
    properties: [property('a'), property('hof', { kind: 'sonstiges' })],
    units: [unit('u0', 'a', 60), unit('garage', 'a', 0), unit('box', 'hof', 18), unit('w', 'a', 50)],
    tenancies: [tenancy('own', 'u0'), tenancy('tg', 'garage', { persons: 0 }), tenancy('tb', 'box'), tenancy('tw', 'w')],
  })
  assert.deepEqual(out.candidates.map((c) => c.unitId), ['w'])
  assert.deepEqual(out.skipped, [])
})

test('#829 Vergleichswohnungen: Kaltmiete mit Stellplatz wird mit Grund weggelassen, ein eigener Posten stört nicht', () => {
  const { candidates, skipped } = offer({
    tenancies: [
      tenancy('own', 'u0'),
      tenancy('t1', 'u1', { parking: 'included' }),
      tenancy('t2', 'u2', { parking: 'separate', parkingRents: [{ from: '2022-03', monthlyCents: 5000 }] }),
      tenancy('t3', 'u3'),
    ],
  })
  assert.deepEqual(candidates.map((c) => c.unitId), ['u3', 'u2'])
  assert.equal(candidates.find((c) => c.unitId === 'u2')?.centsPerM2, 975, 'ohne den eigenen Posten')
  assert.match(skipped.find((s) => s.unitId === 'u1')?.reason ?? '', /Stellplatz/)
})

// #1041: Die Ausstattung aus „Ausstattung & Wartung“ als Vorschlag für das freie Feld der Vergleichswohnung: was heute in der
// Wohnung eingebaut ist, mit Stückzahl; ohne Ausgebautes, ohne vom Mieter auf eigene Kosten Eingebautes (es gehört nicht
// zur Ausstattung, die der Vermieter stellt, VIII ZR 52/18) und ohne Rauchwarnmelder (gesetzliche Pflicht, kein
// Wohnwertmerkmal). Ein offenes Verlangen der Wohnung selbst steht an ihr.
test('#1041 Vergleichswohnungen: Ausstattung als Vorschlag, offenes Verlangen der Wohnung selbst', () => {
  const eq = (id: string, unitId: string, label: string, over: Partial<Equipment> = {}): Equipment =>
    ({ id, propertyId: 'a', unitId, kind: 'other', label, quantity: 1, ...over }) as Equipment
  const { candidates } = offer({
    equipment: [
      eq('e1', 'u1', 'Einbauküche'),
      eq('e2', 'u1', 'Balkon', { quantity: 2 }),
      eq('e3', 'u1', 'Alte Therme', { removedOn: '2025-03' }),
      eq('e4', 'u1', 'Markise', { ownership: 'tenant' }),
      eq('e5', 'u1', 'Dusche', { ownership: 'tenant', tenantReimbursed: true }),
      eq('e6', 'u1', 'Rauchwarnmelder', { kind: 'smokeAlarm', quantity: 3 }),
      eq('e7', 'u1', 'Wärmepumpe', { installedOn: '2027' }),
      eq('e8', null as unknown as string, 'Aufzug'),
    ],
    openIncreaseTenancyIds: new Set(['t2']),
  })
  const byUnit = new Map(candidates.map((c) => [c.unitId, c]))
  assert.equal(byUnit.get('u1')?.equipment, 'Einbauküche, Balkon (2), Dusche')
  assert.equal(byUnit.get('u3')?.equipment, '')
  assert.equal(byUnit.get('u2')?.increaseOpen, true)
  assert.equal(byUnit.get('u1')?.increaseOpen, false)
})

// #1041: Dient die Wohnung in einem offenen Verlangen eines anderen Mietverhältnisses als Vergleichswohnung (übernommen
// „Aus Ihrem Bestand“), nennt das Fenster es, wenn sie selbst erhöht werden soll. Offen heißt: Entwurf oder versandt ohne
// Antwort; ein beantwortetes, zurückgezogenes oder eigenes Verlangen zählt nicht, eine unlesbare Grundlage auch nicht.
test('#1041 Vergleichswohnung in einem offenen Verlangen: wo die Wohnung als Vergleich dient', async () => {
  const { comparableUses } = await import('../src/rentComparables.ts')
  const increase = (id: string, tenancyId: string, status: RentIncrease['status'], unitIds: (string | undefined)[]): RentIncrease => ({
    id, tenancyId, kind: 'comparison', createdOn: '2026-12-01', receivedOn: null, effectiveFrom: '2027-03', fromCents: 60000, toCents: 64000,
    status, agreedCents: null, decidedOn: null,
    basis: { letter: { comparables: unitIds.map((unitId) => ({ address: 'A', location: 'EG', areaM2: 60, centsPerM2: 1000, ...(unitId ? { unitId } : {}) })) } } as unknown as RentIncrease['basis'],
  })
  const uses = comparableUses({
    tenancyId: 'own',
    units: [unit('u0', 'a', 60), unit('u1', 'a', 64), unit('u2', 'b', 61.5)],
    properties: [property('a'), property('b')],
    tenancies: [{ ...tenancy('own', 'u0'), tenantName: 'Eva Eigen' }, { ...tenancy('t1', 'u1'), tenantName: 'Tom Eins' }, { ...tenancy('t2', 'u2'), tenantName: 'Uta Zwei' }],
    increases: [
      increase('r1', 't1', 'draft', ['u0', undefined, 'u2']),
      increase('r2', 't2', 'sent', [undefined, 'u0']),
      increase('r3', 't2', 'agreed', ['u0']),
      increase('r4', 'own', 'draft', ['u0']),
      { ...increase('r5', 't1', 'draft', []), basis: { version: 2 } as unknown as RentIncrease['basis'] },
    ],
  })
  assert.deepEqual(uses, [
    { increaseId: 'r1', tenancyId: 't1', tenantName: 'Tom Eins', label: 'Haus a, Wohnung u1', status: 'draft', effectiveFrom: '2027-03' },
    { increaseId: 'r2', tenancyId: 't2', tenantName: 'Uta Zwei', label: 'Haus b, Wohnung u2', status: 'sent', effectiveFrom: '2027-03' },
  ])
})

// Durchsicht #1041 S3: Vorgeschlagen werden nur Arten, die den Wohnwert bilden (Positivliste); Technik mit Prüfpflicht
// (Elektroanlage, Gasleitung, Feuerlöscher, Trinkwasser …) gehört nicht in die Ausstattung einer Vergleichswohnung.
test('#1041 Ausstattungsvorschlag nur aus wohnwertbildenden Arten', async () => {
  const { COMPARABLE_EQUIPMENT_KINDS } = await import('../src/rentComparables.ts')
  assert.deepEqual([...COMPARABLE_EQUIPMENT_KINDS].sort(), ['bathroom', 'doors', 'flooring', 'gasHeater', 'heatPump', 'heating', 'hotWater', 'kitchen', 'other', 'stove', 'windows'])
  const eq = (id: string, kind: Equipment['kind'], label: string): Equipment => ({ id, propertyId: 'a', unitId: 'u1', kind, label, quantity: 1 }) as Equipment
  const { candidates } = offer({
    equipment: [eq('e1', 'kitchen', 'Einbauküche'), eq('e2', 'electrical', 'Elektroanlage'), eq('e3', 'gasPipe', 'Gasleitung'), eq('e4', 'extinguisher', 'Feuerlöscher'), eq('e5', 'bathroom', 'Bad mit Fenster'), eq('e6', 'drinkingWater', 'Trinkwasser')],
  })
  assert.equal(candidates.find((c) => c.unitId === 'u1')?.equipment, 'Einbauküche, Bad mit Fenster')
})

// #1052: Der Vorschlag nennt den Energieausweis des Hauses der Vergleichswohnung (Markus3089 vergleicht Häuser mit
// ähnlichen Werten, #1041): den heute gültigen, mit Art, Kennwert und Klasse; ein ersetzter oder fremder nicht.
test('#1052 Ausstattungsvorschlag mit dem Energieausweis des Hauses', () => {
  const eq = (id: string, propertyId: string, unitId: string | null, kind: Equipment['kind'], label: string, over: Partial<Equipment> = {}): Equipment => ({ id, propertyId, unitId, kind, label, quantity: 1, ...over })
  const { candidates } = offer({
    equipment: [
      eq('e1', 'a', 'u1', 'kitchen', 'Einbauküche'),
      eq('e2', 'a', null, 'energyCertificate', 'Energieausweis', { installedOn: '2012', removedOn: '2021-12' , answers: { energyKwh: 210 } }),
      eq('e3', 'a', null, 'energyCertificate', 'Energieausweis', { installedOn: '2022-01', answers: { energyBasis: 'demand', energyKwh: 95, energyClass: 'C' } }),
      eq('e4', 'b', null, 'energyCertificate', 'Energieausweis', { answers: { energyClass: 'F' } }),
    ],
  })
  const byUnit = new Map(candidates.map((c) => [c.unitId, c.equipment]))
  // Durchsicht S9: mit Ausweis getrennt mit „; “, denn sein Text trägt Kommas
  assert.equal(byUnit.get('u1'), 'Einbauküche; Energieausweis (Bedarfsausweis): Endenergiebedarf 95 kWh/(m²·a), Energieeffizienzklasse C')
  assert.equal(byUnit.get('u3'), 'Energieausweis (Bedarfsausweis): Endenergiebedarf 95 kWh/(m²·a), Energieeffizienzklasse C')
  assert.equal(byUnit.get('u2'), 'Energieausweis: Energieeffizienzklasse F')
})

test('#1074 Ausstattungsvorschlag: jede Vergleichswohnung mit dem Ausweis ihres Gebäudes', () => {
  const eq = (id: string, energyKwh: number, over: Partial<Equipment> = {}): Equipment => ({ id, propertyId: 'a', unitId: null, kind: 'energyCertificate', label: 'Energieausweis', quantity: 1, answers: { energyKwh }, ...over })
  const { candidates } = offer({ equipment: [eq('vorn', 95, { forUnitIds: ['u1'] }), eq('hinten', 210, { forUnitIds: ['u3'] })] })
  const byUnit = new Map(candidates.map((c) => [c.unitId, c.equipment]))
  assert.equal(byUnit.get('u1'), 'Energieausweis: Endenergie 95 kWh/(m²·a)')
  assert.equal(byUnit.get('u3'), 'Energieausweis: Endenergie 210 kWh/(m²·a)')
})
