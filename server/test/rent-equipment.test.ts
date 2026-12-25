// Ausstattung der eigenen Wohnung im Schreiben einer Mieterhöhung (#1052, Entwurf
// docs/superpowers/specs/2026-12-20-mieterhoehung-ausstattung-design.md): was zur Wahl steht, in welcher Gruppe, mit
// welchem Text, und wann ein Zu- oder Abschlag abgelehnt wird.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, EquipmentKind, RentFeature } from '../../shared/types.ts'
import { answersOf } from '../../shared/equipment.ts'
import { kindSpec } from '../../shared/maintenance/catalog.ts'
import {
  RENT_EQUIPMENT_MAX, rentEquipmentChoices, rentEquipmentFeatureProblem, rentEquipmentGroup, rentEquipmentIdsOf,
  rentEquipmentText, rentLetterEquipmentOf,
} from '../../shared/rentEquipment.ts'

const DAY = '2027-02-01'
const eq = (id: string, kind: EquipmentKind, label: string, over: Partial<Equipment> = {}): Equipment =>
  ({ id, propertyId: 'p', unitId: 'u1', kind, label, quantity: 1, ...over })

const STOCK: Equipment[] = [
  eq('kueche', 'kitchen', 'Einbauküche'),
  eq('melder', 'smokeAlarm', 'Rauchwarnmelder', { quantity: 3 }),
  eq('parkett', 'flooring', 'Parkett', { installedOn: '2018' }),
  eq('markise', 'other', 'Markise', { ownership: 'tenant' }),
  eq('ausweis', 'energyCertificate', 'Energieausweis', { unitId: null, installedOn: '2021-05-10', answers: { energyBasis: 'consumption', energyKwh: 120, energyClass: 'D', fuel: 'gas' } }),
  eq('aufzug', 'elevator', 'Aufzug', { unitId: null }),
  eq('alt', 'windows', 'Holzfenster', { removedOn: '2026-12' }),
  eq('neu', 'windows', 'Kunststofffenster', { installedOn: '2027-03' }),
  eq('nachbar', 'bathroom', 'Bad', { unitId: 'u2' }),
  eq('fremd', 'roof', 'Dach', { unitId: null, propertyId: 'q' }),
  eq('erstattet', 'kitchen', 'Spüle', { ownership: 'tenant', tenantReimbursed: true }),
  eq('vormieter', 'other', 'Einbauschrank', { ownership: 'tenant', tenantTenancyId: 't0' }),
  eq('strom', 'electrical', 'Elektroinstallation erneuert'),
]

test('#1052 Gruppen: Wohnwert (§ 558 Abs. 2 BGB) als Ausstattung, Technik mit Prüfpflicht als Geräte', () => {
  for (const k of ['kitchen', 'bathroom', 'flooring', 'windows', 'doors', 'heating', 'gasHeater', 'heatPump', 'stove', 'hotWater', 'elevator', 'roof', 'facade', 'energyCertificate', 'electrical', 'other'] as const) assert.equal(rentEquipmentGroup(k), 'fittings', k)
  for (const k of ['smokeAlarm', 'drinkingWater', 'oilTank', 'gasPipe', 'backflow', 'liftingStation', 'extinguisher', 'playground', 'lightning', 'garageVentilation', 'gutter', 'tree'] as const) assert.equal(rentEquipmentGroup(k), 'devices', k)
})

test('#1052 Zur Wahl: Wohnung und Haus des Objekts am Tag des Wirksamwerdens, Ausstattung vor Geräten', () => {
  const choices = rentEquipmentChoices(STOCK, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY })
  assert.deepEqual(choices.map((c) => [c.id, c.group, c.byTenant]), [
    ['kueche', 'fittings', false], ['parkett', 'fittings', false], ['markise', 'fittings', true], ['erstattet', 'fittings', false],
    ['vormieter', 'fittings', false], ['strom', 'fittings', false], ['ausweis', 'fittings', false], ['aufzug', 'fittings', false], ['melder', 'devices', false],
  ])
  assert.equal(choices.find((c) => c.id === 'melder')?.text, 'Rauchwarnmelder (3)')
})

test('#1052 Energieausweis: Art, Endenergie, Klasse und Energieträger wie in § 87 Abs. 1 GModG', () => {
  const ausweis = STOCK.find((e) => e.id === 'ausweis') ?? assert.fail('kein Ausweis')
  assert.equal(rentEquipmentText(ausweis), 'Energieausweis (Verbrauchsausweis): Endenergieverbrauch 120 kWh/(m²·a), Energieeffizienzklasse D, Energieträger Gas')
  assert.equal(rentEquipmentText({ ...ausweis, answers: { energyBasis: 'demand', energyKwh: 85 } }), 'Energieausweis (Bedarfsausweis): Endenergiebedarf 85 kWh/(m²·a)')
  assert.equal(rentEquipmentText({ ...ausweis, answers: { energyClass: 'A+' } }), 'Energieausweis: Energieeffizienzklasse A+')
  assert.equal(rentEquipmentText({ ...ausweis, answers: {} }), 'Energieausweis')
})

test('#1052 Energieausweis als Art: nur am Haus, ohne Prüfpflicht, die Angaben des Ausweises geprüft', () => {
  const spec = kindSpec('energyCertificate')
  assert.equal(spec.kind, 'energyCertificate')
  assert.equal(spec.place, 'property')
  assert.deepEqual(spec.duties, [])
  assert.deepEqual(answersOf('energyCertificate', { energyBasis: 'demand', energyKwh: 85, energyClass: 'B', fuel: 'district' }), { answers: { energyBasis: 'demand', energyKwh: 85, energyClass: 'B', fuel: 'district' } })
  assert.ok('problem' in answersOf('energyCertificate', { energyClass: 'Z' }))
  assert.ok('problem' in answersOf('energyCertificate', { energyBasis: 'schätzung' }))
  assert.ok('problem' in answersOf('energyCertificate', { energyKwh: 0 }))
  assert.ok('problem' in answersOf('kitchen', { energyKwh: 100 }))
})

test('#1052 Gewählte Punkte eingefroren mit Gruppe, Bezeichnung und gedrucktem Text, in der Reihenfolge der Wahlliste', () => {
  const out = rentLetterEquipmentOf(['melder', 'ausweis', 'markise'], STOCK, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY })
  assert.deepEqual(out, { items: [
    { group: 'fittings', label: 'Markise', text: 'Markise', byTenant: true },
    { group: 'fittings', label: 'Energieausweis', text: 'Energieausweis (Verbrauchsausweis): Endenergieverbrauch 120 kWh/(m²·a), Energieeffizienzklasse D, Energieträger Gas', atHouse: true },
    { group: 'devices', label: 'Rauchwarnmelder', text: 'Rauchwarnmelder (3)' },
  ] })
  assert.deepEqual(rentLetterEquipmentOf([], STOCK, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY }), { items: [] })
})

test('#1052 Nicht wählbar: andere Wohnung, anderes Objekt, ausgebaut oder erst später eingebaut, unbekannt', () => {
  for (const id of ['nachbar', 'fremd', 'alt', 'neu', 'weg']) {
    const out = rentLetterEquipmentOf([id], STOCK, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY })
    assert.ok('problem' in out, id)
  }
})

test('#1052 Rumpf: Liste von Kennungen, doppelte fallen weg, höchstens RENT_EQUIPMENT_MAX', () => {
  assert.deepEqual(rentEquipmentIdsOf(undefined), [])
  assert.deepEqual(rentEquipmentIdsOf(['a', 'b', 'a']), ['a', 'b'])
  assert.ok('problem' in (rentEquipmentIdsOf('a') as object))
  assert.ok('problem' in (rentEquipmentIdsOf([1]) as object))
  assert.ok('problem' in (rentEquipmentIdsOf(Array.from({ length: RENT_EQUIPMENT_MAX + 1 }, (_, i) => `e${i}`)) as object))
})

test('#1052 Nie ein Zuschlag für vom Mieter Eingebautes, nie ein Zu- oder Abschlag für gewählte Geräte', () => {
  const ctx = { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY }
  const f = (label: string, byTenant = false, amount = 200): RentFeature => ({ label, kind: 'percent', amount, byTenant })
  assert.equal(rentEquipmentFeatureProblem([f('Einbauküche'), f('Markise', true, 0)], STOCK, ctx, []), null)
  assert.match(rentEquipmentFeatureProblem([f(' markise ')], STOCK, ctx, []) ?? '', /„Markise“.*eigene Kosten.*keinen Zuschlag/)
  // Durchsicht M2: Ein Abschlag bleibt möglich, etwa wenn der Ausgangswert eine Küche voraussetzt, die der Mieter selbst
  // gestellt hat (VIII ZR 52/18 schließt nur aus, sie dem Vermieter zuzurechnen).
  assert.equal(rentEquipmentFeatureProblem([f('Markise', false, -300)], STOCK, ctx, []), null)
  // Erstattet zählt (VIII ZR 52/18): Zuschlag erlaubt.
  assert.equal(rentEquipmentFeatureProblem([f('Spüle')], STOCK, ctx, []), null)
  // Einbau eines Vormieters: wie in tenantFixtureFeatures nicht als Einbau dieses Mieters.
  assert.equal(rentEquipmentFeatureProblem([f('Einbauschrank')], STOCK, ctx, []), null)
  // Ein Gerät ohne Auswahl ist nur ein Merkmal mit demselben Namen.
  assert.equal(rentEquipmentFeatureProblem([f('Rauchwarnmelder')], STOCK, ctx, []), null)
  assert.match(rentEquipmentFeatureProblem([f('Rauchwarnmelder', false, -100)], STOCK, ctx, ['melder']) ?? '', /„Rauchwarnmelder“.*Geräte/)
})

test('#1052 Ein Energieausweis ist nie vom Mieter eingebaut', () => {
  const odd = [eq('ea', 'energyCertificate', 'Energieausweis', { unitId: null, ownership: 'tenant' })]
  assert.deepEqual(rentEquipmentChoices(odd, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY }).map((c) => c.byTenant), [false])
})

// Durchsicht S8: Ein Energieausweis gilt zehn Jahre (§ 79 Abs. 3 Satz 1 GModG); ein älterer steht mit Vermerk zur Wahl.
test('#1052 Energieausweis älter als zehn Jahre: zur Wahl mit Vermerk', () => {
  const at = { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY }
  const [old, fresh, unknown] = rentEquipmentChoices([
    eq('alt', 'energyCertificate', 'Alt', { unitId: null, installedOn: '2017-01-31' }),
    eq('neu', 'energyCertificate', 'Neu', { unitId: null, installedOn: '2017-02-01' }),
    eq('ohne', 'energyCertificate', 'Ohne', { unitId: null }),
  ], at)
  assert.equal(old?.expired, true)
  assert.equal(fresh?.expired, false)
  assert.equal(unknown?.expired, false)
})

test('#1052 Ein Energieausweis, der am Tag nicht vorliegt: Satz ohne „eingebaut“', () => {
  const out = rentLetterEquipmentOf(['spaet'], [eq('spaet', 'energyCertificate', 'Energieausweis', { unitId: null, installedOn: '2027-06' })], { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY })
  assert.ok('problem' in out)
  assert.match(out.problem, /„Energieausweis“ .*liegt am 01\.02\.2027 nicht vor/)
})

// ---------- Ausweis für einzelne Wohnungen (#1074) ----------

const CERTIFICATES: Equipment[] = [
  eq('vorn', 'energyCertificate', 'Ausweis Vorderhaus', { unitId: null, installedOn: '2021', forUnitIds: ['u1', 'u2'] }),
  eq('hinten', 'energyCertificate', 'Ausweis Hinterhaus', { unitId: null, installedOn: '2020', forUnitIds: ['u3'] }),
]
const certificateIds = (all: Equipment[], unitId: string, parentUnitId: string | null = null, day = DAY) =>
  rentEquipmentChoices(all, { propertyId: 'p', unitId, parentUnitId, tenancyId: 't1', day }).map((c) => c.id)

test('#1074: die Wohnung nimmt den Ausweis ihres Gebäudes, das Zimmer den seiner Wohnung', () => {
  assert.deepEqual(certificateIds(CERTIFICATES, 'u1'), ['vorn'])
  assert.deepEqual(certificateIds(CERTIFICATES, 'u3'), ['hinten'])
  assert.deepEqual(certificateIds(CERTIFICATES, 'zimmer', 'u3'), ['hinten'])
  assert.deepEqual(certificateIds(CERTIFICATES, 'u9'), [], 'in keinem Ausweis')
})

test('#1074: ein Ausweis ohne Einschränkung gilt für alle, außer einer nennt die Wohnung', () => {
  const all = [...CERTIFICATES, eq('alle', 'energyCertificate', 'Ausweis', { unitId: null })]
  assert.deepEqual(certificateIds(all, 'u1'), ['vorn'])
  assert.deepEqual(certificateIds(all, 'u9'), ['alle'])
  assert.deepEqual(certificateIds([eq('leer', 'energyCertificate', 'Ausweis', { unitId: null, forUnitIds: [] })], 'u1'), [], 'Liste ohne Wohnung gilt für keine')
  const replaced = [eq('alt', 'energyCertificate', 'Alt', { unitId: null, removedOn: '2026-12-31', forUnitIds: ['u1'] }), eq('alle', 'energyCertificate', 'Ausweis', { unitId: null })]
  assert.deepEqual(certificateIds(replaced, 'u1'), ['alle'], 'ein ersetzter verdrängt keinen gültigen')
})

test('#1074: der Ausweis des Nachbarhauses lässt sich nicht in das Schreiben nehmen', () => {
  const out = rentLetterEquipmentOf(['hinten'], CERTIFICATES, { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: DAY })
  assert.match('problem' in out ? out.problem : '', /„Ausweis Hinterhaus“ gehört nicht zum Haus der Wohnung/)
})
