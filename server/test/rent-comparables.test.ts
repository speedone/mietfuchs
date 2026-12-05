// Vergleichswohnungen aus dem eigenen Bestand (#793, Nachtrag zu #191): welche Wohnungen das Fenster „Mieterhöhung“
// anbietet, mit welcher Anschrift, Lage, Fläche und Kaltmiete je m², und welche es mit Grund weglässt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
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
    areaM2: 64, centsPerM2: 1100, rentSince: '2024-05',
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
