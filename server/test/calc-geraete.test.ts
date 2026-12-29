// Schlüssel „nach Anzahl der Geräte“ (#801, Entwurf docs/superpowers/specs/2026-12-04-wartung-design.md, 7 und 14.1):
// Gewicht eines Empfängers sind die Gerätetage der Art in seiner Wohnung, je Abschnitt gleicher Gerätezahl und Nutzung;
// Leerstand, Eigennutzung, Pauschale und „nicht vereinbart“ wie bei jedem Schlüssel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor, type SnapshotEquipment } from '../src/snapshot.ts'
import { CALENDAR_RULES, calendarYearPeriod, periodKey } from '../../shared/period.ts'
import type { CommercialShare, CostKey, PropertyKind, Unit } from '../../shared/types.ts'
import { assertLandlordParts } from '../testing/landlordParts.ts'

type Source = Parameters<typeof snapshotFor>[0]
type ItemOver = { id?: string, description?: string, category?: string, amountCents?: number, key?: CostKey, deviceKind?: 'smokeAlarm' | 'windows', keyAgreedTenancyIds?: string[] | null, notAgreedTenancyIds?: string[], participantUnitIds?: string[] | null, namedTenancyIds?: string[], commercialShare?: CommercialShare }
type TenancyOver = { id: string, unitId: string, start?: string, end?: string | null, costModel?: 'flatRate' | 'inclusive' }
type Device = Partial<SnapshotEquipment> & { unitId: string | null, quantity: number }

const T = (o: TenancyOver) => ({
  id: o.id, unitId: o.unitId, tenantName: o.id.toUpperCase(), persons: 1, personHistory: [{ from: o.start ?? '2024-01-01', persons: 1 }],
  start: o.start ?? '2024-01-01', end: o.end ?? null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
  ...(o.costModel ? { costModel: o.costModel, flatRates: [{ from: '2024-01', monthlyCents: 1000 }] } : {}),
})
const U = (id: string, over: Partial<Unit> = {}) => ({ id, propertyId: 'p', name: id.toUpperCase(), areaM2: 50, participates: true, ...over })

function haus(o: { units?: ReturnType<typeof U>[], tenancies?: TenancyOver[], devices?: Device[], items?: ItemOver[], kind?: PropertyKind }): Source {
  const units = o.units ?? [U('a'), U('b'), U('c')]
  return {
    properties: [{ id: 'p', kind: o.kind ?? 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
    units,
    tenancies: (o.tenancies ?? units.map((u) => ({ id: `t${u.id}`, unitId: u.id }))).map(T),
    costItems: (o.items ?? [{}]).map((it, i) => ({
      id: it.id ?? `c${i}`, propertyId: 'p', period: periodKey('2025-01'), category: it.category ?? 'Sonstige Betriebskosten',
      description: it.description ?? 'Wartung Rauchwarnmelder', amountCents: it.amountCents ?? 6000, key: it.key ?? 'devices',
      ...((it.key ?? 'devices') === 'devices' ? { deviceKind: it.deviceKind ?? 'smokeAlarm' } : {}),
      keyAgreedTenancyIds: it.keyAgreedTenancyIds === undefined ? units.map((u) => `t${u.id}`) : it.keyAgreedTenancyIds,
      namedTenancyIds: it.namedTenancyIds ?? units.map((u) => `t${u.id}`),
      ...(it.notAgreedTenancyIds ? { notAgreedTenancyIds: it.notAgreedTenancyIds } : {}),
      ...(it.participantUnitIds !== undefined ? { participantUnitIds: it.participantUnitIds } : {}),
      ...(it.commercialShare ? { commercialShare: it.commercialShare } : {}),
    })),
    meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [],
    equipment: (o.devices ?? [{ unitId: 'a', quantity: 3 }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }]).map((d, i) => ({
      id: `e${i}`, propertyId: 'p', kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', installedOn: '2018', removedOn: null, ownership: null, responsible: null, ...d,
    })),
  } as Source
}
const settle = (src: Source): ComputedSettlement => computeSettlement(snapshotFor(src, 'p', calendarYearPeriod(2025)))
const share = (s: ComputedSettlement, tenancyId: string, item = 'c0') => s.statements.find((st) => st.tenancyId === tenancyId)?.rows.find((r) => r.costItemId === item)?.shareCents ?? 0
const parts = (s: ComputedSettlement, item = 'c0') => s.landlord.rows.find((r) => r.costItemId === item)?.landlordParts ?? []
const codes = (s: ComputedSettlement) => (s.notices ?? []).map((n) => n.code)

test('Geräte (#800): 12 Melder, 60 € Wartung, 3 in Wohnung A tragen 15,00 €', () => {
  const s = settle(haus({}))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1500, 2000, 2500])
  const row = s.statements.find((st) => st.tenancyId === 'ta')?.rows[0] ?? assert.fail('keine Zeile')
  assert.equal(row.keyLabel, 'Anzahl der Geräte (Rauchwarnmelder)')
  assert.equal(row.basisText, '3 von 12 Rauchwarnmeldern (1.095 von 4.380 Gerätetagen)')
  assert.ok(row.steps?.some((x) => x.label === 'Umlageschlüssel' && x.value === 'Anzahl der Geräte (Rauchwarnmelder)'))
  assert.deepEqual(codes(s).filter((c) => c.startsWith('devices.')), [])
})

test('Geräte: Leerstand und Eigennutzung bleiben beim Vermieter, Pauschale und nicht vereinbart ebenso', () => {
  const vacant = settle(haus({ tenancies: [{ id: 'ta', unitId: 'a' }, { id: 'tc', unitId: 'c' }] }))
  assert.deepEqual([share(vacant, 'ta'), share(vacant, 'tc')], [1500, 2500])
  assert.deepEqual(parts(vacant), [{ reason: 'vacancy', cents: 2000 }])
  const self = settle(haus({ units: [U('a'), U('b'), U('c', { participates: false, selfUsed: true })], tenancies: [{ id: 'ta', unitId: 'a' }, { id: 'tb', unitId: 'b' }] }))
  assert.equal(self.selfUsedShareCents, 2500)
  assert.deepEqual(parts(self), [{ reason: 'selfUse', cents: 2500 }])
  const flat = settle(haus({ tenancies: [{ id: 'ta', unitId: 'a', costModel: 'flatRate' }, { id: 'tb', unitId: 'b' }, { id: 'tc', unitId: 'c' }] }))
  assert.deepEqual(parts(flat), [{ reason: 'flatRate', cents: 1500 }])
  const notAgreed = settle(haus({ items: [{ notAgreedTenancyIds: ['tb'] }] }))
  assert.deepEqual([share(notAgreed, 'ta'), share(notAgreed, 'tc')], [1500, 2500])
  assert.deepEqual(parts(notAgreed), [{ reason: 'notAgreed', cents: 2000 }])
})

test('Geräte: Mieterwechsel teilt nach Tagen, die Zeit dazwischen ist Leerstand', () => {
  // A: alter Mieter bis 30.04. (120 Tage), neuer ab 01.07. (184 Tage), dazwischen 61 Tage leer.
  const s = settle(haus({ tenancies: [{ id: 'ta', unitId: 'a', end: '2025-04-30' }, { id: 'tn', unitId: 'a', start: '2025-07-01' }, { id: 'tb', unitId: 'b' }, { id: 'tc', unitId: 'c' }] }))
  // 60 € × 3/12 × 120/365 = 4,93 €; × 184/365 = 7,56 €; Leerstand 61/365 = 2,51 €.
  assert.deepEqual([share(s, 'ta'), share(s, 'tn')], [493, 756])
  assert.deepEqual(parts(s), [{ reason: 'vacancy', cents: 251 }])
  const row = s.statements.find((st) => st.tenancyId === 'ta')?.rows[0]
  assert.equal(row?.basisText, '3 von 12 Rauchwarnmeldern (360 von 4.380 Gerätetagen)')
})

test('Geräte: wechselt die Zahl im Jahr, zählen die Gerätetage des ganzen Zeitraums, der Rechenweg nennt beide Abschnitte', () => {
  // Ab 01.07. ein vierter Melder in A: A 3 × 181 + 4 × 184 = 1.279 Gerätetage, B 4 × 365 = 1.460, C 5 × 365 = 1.825,
  // zusammen 4.564 (Entwurf 7.1). A 60 € × 1.279/4.564 = 16,8142 €, B 19,1937 €, C 23,9921 €; der fehlende Cent geht an A
  // mit dem größten Rest (#202).
  const s = settle(haus({ devices: [{ unitId: 'a', quantity: 3 }, { unitId: 'a', quantity: 1, installedOn: '2025-07-01' }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1682, 1919, 2399])
  const row = s.statements.find((st) => st.tenancyId === 'ta')?.rows[0]
  assert.equal(row?.basisText, '3 von 12 Rauchwarnmeldern 01.01.–30.06.2025 (543 von 4.564 Gerätetagen); 4 von 13 Rauchwarnmeldern 01.07.–31.12.2025 (736 von 4.564 Gerätetagen)')
  assert.deepEqual(codes(s).filter((c) => c.startsWith('devices.')), [])
})

test('Geräte (Durchsicht M1): eine Zeit ohne Geräte ist kein Leerstand, die Mieter tragen den ganzen Betrag', () => {
  const one = (o: Partial<Device>) => ['a', 'b', 'c'].map((u) => ({ unitId: u, quantity: 1, ...o }))
  // Alle Melder erst ab 01.07. eingebaut: je 184 Gerätetage, jeder Mieter ein Drittel.
  const later = settle(haus({ devices: one({ installedOn: '2025-07-01' }) }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(later, t)), [2000, 2000, 2000])
  assert.deepEqual(parts(later), [])
  // Alle Melder im Juni ausgebaut: je 181 Gerätetage.
  const removed = settle(haus({ devices: one({ removedOn: '2025-06' }) }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(removed, t)), [2000, 2000, 2000])
  assert.deepEqual(parts(removed), [])
})

test('Geräte (Durchsicht M1): drei Melder mehr in B ab Juli verschieben die Anteile nach Gerätetagen', () => {
  // A 3 × 365 = 1.095, B 4 × 365 + 3 × 184 = 2.012, C 5 × 365 = 1.825, zusammen 4.932.
  // A 60 € × 1.095/4.932 = 13,3212 €, B 24,4769 €, C 22,2019 €; der fehlende Cent geht an B.
  const s = settle(haus({ devices: [{ unitId: 'a', quantity: 3 }, { unitId: 'b', quantity: 4 }, { unitId: 'b', quantity: 3, installedOn: '2025-07' }, { unitId: 'c', quantity: 5 }] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1332, 2448, 2220])
  assert.deepEqual(parts(s), [])
})

test('Geräte (Lücke): ein Abschnitt der Basis ohne Geräte geht mit eigenem Grund an den Vermieter, mit Hinweis und Betrag', () => {
  // C gehört ab 01.07. nicht mehr zur Abrechnungseinheit: zwei Abschnitte der Basis. Melder gibt es erst ab Juli in A und B;
  // der erste Abschnitt (181 Tage) hat keine Gerätetage. Sein Teil, 60 € × 181/365 = 29,75 €, trägt kein Mieter.
  const s = settle(haus({
    units: [U('a'), U('b'), U('c', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    devices: [{ unitId: 'a', quantity: 3, installedOn: '2025-07' }, { unitId: 'b', quantity: 1, installedOn: '2025-07' }],
  }))
  assert.equal(share(s, 'ta') + share(s, 'tb'), 3025)
  assert.equal(share(s, 'tc'), 0)
  assert.deepEqual(parts(s), [{ reason: 'noDevices', cents: 2975 }])
  const n = (s.notices ?? []).find((x) => x.code === 'devices.gap') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'warning')
  assert.match(n.text, /01\.01\.–30\.06\.2025/)
  assert.match(n.text, /29,75 €/)
  assert.ok(!codes(s).includes('devices.none'))
  // Eine Gutschrift steht ohne Minusbetrag im Satz (#1472).
  const credit = settle(haus({
    units: [U('a'), U('b'), U('c', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    devices: [{ unitId: 'a', quantity: 3, installedOn: '2025-07' }, { unitId: 'b', quantity: 1, installedOn: '2025-07' }], items: [{ amountCents: -6000 }],
  }))
  assert.match((credit.notices ?? []).find((x) => x.code === 'devices.gap')?.text ?? '', /Von der Gutschrift bleiben 29,75 € für diese Zeit beim Vermieter\./)
  // Ohne Wechsel der Basis trägt eine Zeit ohne Geräte nichts (Durchsicht M1): kein Grund, kein Hinweis.
  const plain = settle(haus({ devices: [{ unitId: 'a', quantity: 3, installedOn: '2025-07' }, { unitId: 'b', quantity: 3, installedOn: '2025-07' }] }))
  assert.deepEqual(parts(plain), [])
  assert.ok(!codes(plain).includes('devices.gap'))
})

test('Geräte: ein Wechsel im Jahr mit nur der Jahreszahl rechnet ab dem 01.01. und fragt nach dem Tag', () => {
  const s = settle(haus({ devices: [{ unitId: 'a', quantity: 3, removedOn: '2024' }, { unitId: 'a', quantity: 4, installedOn: '2025' }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))
  assert.equal(share(s, 'ta'), 1846) // 60 € × 4/13
  const n = (s.notices ?? []).find((x) => x.code === 'devices.date-imprecise') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'hint')
  assert.match(n.text, /01\.01\.2025/)
  // Ein Jahr vor dem Zeitraum ändert im Zeitraum nichts: kein Hinweis.
  assert.ok(!codes(settle(haus({}))).includes('devices.date-imprecise'))
})

test('Geräte (Durchsicht K1): Ausbau und Einbau im selben Monat ohne Tag zählen beide den Monat, der Hinweis fragt nach dem Tag', () => {
  const swap = settle(haus({ devices: [{ unitId: 'a', quantity: 3, removedOn: '2025-07' }, { unitId: 'a', quantity: 3, installedOn: '2025-07' }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))
  const n = (swap.notices ?? []).find((x) => x.code === 'devices.date-imprecise') ?? assert.fail('kein Hinweis')
  assert.match(n.text, /Rauchwarnmelder in A: ausgebaut 07\.2025 und eingebaut 07\.2025, im Juli 2025 zählen beide/)
  assert.match(n.text, /Tragen Sie unter Ausstattung & Wartung den Tag ein\./)
  assert.doesNotMatch(n.text, /nur das Jahr/)
  // Mit Tag, in verschiedenen Monaten oder in verschiedenen Wohnungen kein Hinweis.
  for (const devices of [
    [{ unitId: 'a', quantity: 3, removedOn: '2025-07-14' }, { unitId: 'a', quantity: 3, installedOn: '2025-07-15' }],
    [{ unitId: 'a', quantity: 3, removedOn: '2025-06' }, { unitId: 'a', quantity: 3, installedOn: '2025-07' }],
    [{ unitId: 'a', quantity: 3, removedOn: '2025-07' }, { unitId: 'b', quantity: 3, installedOn: '2025-07' }],
  ]) {
    assert.ok(!codes(settle(haus({ devices: [...devices, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))).includes('devices.date-imprecise'), JSON.stringify(devices))
  }
})

test('Geräte: ohne Geräte der Art wird nicht verteilt, Fehler devices.none, der Betrag steht beim Vermieter', () => {
  const s = settle(haus({ items: [{ deviceKind: 'windows' }] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [0, 0, 0])
  const n = (s.notices ?? []).find((x) => x.code === 'devices.none') ?? assert.fail('kein Fehler')
  assert.equal(n.level, 'error')
  assert.match(n.text, /Tragen Sie die Geräte unter Ausstattung & Wartung ein\./)
  assert.deepEqual(parts(s), [{ reason: 'noBasis', cents: 6000 }])
})

test('Geräte: vom Mieter eingebaut, vom Mieter betreut und am Haus zählen nicht; am Haus mit Hinweis', () => {
  const s = settle(haus({ devices: [
    { unitId: 'a', quantity: 3 }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 },
    { unitId: 'a', quantity: 9, ownership: 'tenant' }, { unitId: 'b', quantity: 9, responsible: 'tenant' }, { unitId: null, quantity: 6 },
  ] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1500, 2000, 2500])
  const n = (s.notices ?? []).find((x) => x.code === 'devices.common') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'hint')
})

test('Geräte (Durchsicht K2): vom Mieter eingebaut und vom Vermieter erstattet zählt, außer der Mieter betreut es', () => {
  // A: 3 erstattete Melder des Mieters, B 4, C 5: wie 3/4/5 vom Vermieter.
  const paid = settle(haus({ devices: [{ unitId: 'a', quantity: 3, ownership: 'tenant', tenantReimbursed: true }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(paid, t)), [1500, 2000, 2500])
  // Ohne Erstattung und mit Erstattung, aber in der Zuständigkeit des Mieters, zählen sie nicht.
  for (const extra of [{ tenantReimbursed: false }, { tenantReimbursed: true, responsible: 'tenant' as const }]) {
    const s = settle(haus({ devices: [{ unitId: 'a', quantity: 3 }, { unitId: 'a', quantity: 9, ownership: 'tenant', ...extra }, { unitId: 'b', quantity: 4 }, { unitId: 'c', quantity: 5 }] }))
    assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1500, 2000, 2500], JSON.stringify(extra))
  }
})

test('Geräte: Teilnehmer grenzen die Basis ein', () => {
  const s = settle(haus({ items: [{ participantUnitIds: ['a', 'b'] }] }))
  // 3 von 7 und 4 von 7
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [2571, 3429, 0])
})

test('Geräte: Gutschrift spiegelbildlich', () => {
  const s = settle(haus({ items: [{ amountCents: -6000 }] }))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [-1500, -2000, -2500])
})

test('Geräte: Zimmer einer Wohnung bekommen die Geräte der Wohnung nach dem Verhältnis der Zimmerflächen', () => {
  const units = [U('a'), U('w', { areaM2: 80, participates: false }), U('z1', { areaM2: 20, parentUnitId: 'w' }), U('z2', { areaM2: 10, parentUnitId: 'w' })]
  // Wohnung w hat 3 Melder (z1 2/3, z2 1/3), dazu z2 einen eigenen; A hat 4: Basis 8.
  const s = settle(haus({ units, tenancies: [{ id: 'ta', unitId: 'a' }, { id: 't1', unitId: 'z1' }, { id: 't2', unitId: 'z2' }], devices: [{ unitId: 'a', quantity: 4 }, { unitId: 'w', quantity: 3 }, { unitId: 'z2', quantity: 1 }], items: [{ keyAgreedTenancyIds: ['ta', 't1', 't2'] }] }))
  assert.deepEqual(['ta', 't1', 't2'].map((t) => share(s, t)), [3000, 1500, 1500])
})

test('Geräte ohne Vereinbarung: Warnung mit dem Betrag, den der Mieter nach Fläche kürzen könnte', () => {
  // Fläche: a 50, b 50, c 50 → je 20 €. Nach Geräten trägt C 25 €, könnte 5 € kürzen; A trägt 15 € (weniger): ohne Betrag.
  const s = settle(haus({ items: [{ keyAgreedTenancyIds: ['tb'] }] }))
  const n = (s.notices ?? []).find((x) => x.code === 'devices.key-unconfirmed') ?? assert.fail('keine Warnung')
  assert.equal(n.level, 'warning')
  assert.match(n.text, /Ohne Vereinbarung im Mietvertrag gilt die Wohnfläche \(§ 556a Abs\. 1 Satz 1 BGB\)\./)
  // Erst wer, dann je Mieter mit höherem Anteil der Betrag; ein Name ohne Betrag steht nicht in der Liste der Beträge.
  assert.match(n.text, /ist nicht angegeben für TA \(A\) und TC \(C\)\. Nach Fläche trüge weniger: TC \(C\) 20,00 € statt 25,00 €, kürzbar 5,00 €\./)
  assert.doesNotMatch(n.text, /TB \(B\)/)
  assert.match(n.text, /Zusammen kürzbar: 5,00 €\./)
  // Verteilt wird trotzdem nach Geräten (Entwurf E6).
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => share(s, t)), [1500, 2000, 2500])
  // Vermietete Eigentumswohnung: der Maßstab der Gemeinschaft, ohne Betrag (§ 556a Abs. 3 BGB).
  const etw = settle(haus({ kind: 'etw', items: [{ keyAgreedTenancyIds: [] }] }))
  const e = (etw.notices ?? []).find((x) => x.code === 'devices.key-unconfirmed') ?? assert.fail('keine Warnung')
  assert.match(e.text, /§ 556a Abs\. 3 BGB/)
  assert.doesNotMatch(e.text, /kürzbar/)
  // Mit Vereinbarung aller: keine Warnung.
  assert.ok(!codes(settle(haus({}))).includes('devices.key-unconfirmed'))
})

test('Geräte: sind alle Melder gemietet, fragt der Hinweis zur Miete auch ohne Stichwort (Entwurf 7.4)', () => {
  const rented = settle(haus({ items: [{ description: 'Wartung' }], devices: [{ unitId: 'a', quantity: 3, ownership: 'rented' }, { unitId: 'b', quantity: 4, ownership: 'rented' }] }))
  assert.ok(codes(rented).includes('cost.smoke-detector-unclear'))
  const owned = settle(haus({ items: [{ description: 'Wartung' }], devices: [{ unitId: 'a', quantity: 3, ownership: 'rented' }, { unitId: 'b', quantity: 4 }] }))
  assert.ok(!codes(owned).some((c) => c.startsWith('cost.smoke-detector')))
})

test('Geräte: die Zerlegung des Vermieteranteils geht auf', () => {
  const s = settle(haus({ tenancies: [{ id: 'ta', unitId: 'a', end: '2025-03-15' }, { id: 'tc', unitId: 'c', costModel: 'inclusive' }] }))
  assertLandlordParts(s, 2, 'Leerstand und Inklusivmiete')
})

// ---------- Invarianten über zufällige Bestände (Entwurf 14.1) ----------
// Fester Startwert, damit ein Fehlschlag sich wiederholen lässt. Der Bestand mischt, was beim Schlüssel nach Geräten
// Geld bewegt: Leerstand, Eigennutzung, außerhalb, Nutzungswechsel im Jahr, Mieterwechsel, Pauschale und Inklusivmiete,
// nicht vereinbart, Teilnehmer, Gutschriften, Geräte mit Ein- und Ausbau (auch nur als Jahr), gemietet, vom Mieter
// eingebaut, am Haus, und Positionen nach Fläche und Einheiten daneben.
type Rng = () => number
function makeRng(seed: number): Rng {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    return x / 0x7fffffff
  }
}
const pickOf = (rnd: Rng) => <X>(arr: readonly X[]): X => {
  const i = Math.floor(rnd() * arr.length)
  return i < arr.length ? arr[i] as X : assert.fail('leere Auswahl')
}
const day = (rnd: Rng, year: number) => `${year}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`

function randomHouse(rnd: Rng): Source {
  const pick = pickOf(rnd)
  const units = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => {
    const usage = pick(['vermietet', 'vermietet', 'eigen', 'ausgenommen'] as const)
    const change = rnd() < 0.2 ? [{ from: day(rnd, 2025), usage: pick(['vermietet', 'eigen', 'ausgenommen'] as const) }] : []
    return U(`u${i}`, { areaM2: rnd() < 0.1 ? 0 : 20 + Math.floor(rnd() * 100), participates: usage === 'vermietet', selfUsed: usage === 'eigen', ...(usage === 'eigen' ? { selfPersons: 1 } : {}), usageChanges: change })
  })
  const tenancies: TenancyOver[] = []
  for (const u of units) {
    if (rnd() < 0.2) continue
    const end = rnd() < 0.35 ? day(rnd, 2025) : null
    tenancies.push({ id: `t${tenancies.length}`, unitId: u.id, start: rnd() < 0.3 ? day(rnd, 2025) : '2020-01-01', end, ...(rnd() < 0.15 ? { costModel: pick(['flatRate', 'inclusive'] as const) } : {}) })
    if (end !== null && end < '2025-12-01' && rnd() < 0.6) tenancies.push({ id: `t${tenancies.length}`, unitId: u.id, start: `2025-12-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}` })
  }
  const devices: Device[] = []
  for (const u of [...units, null]) {
    for (let k = 0; k < Math.floor(rnd() * 3); k++) {
      const r = rnd()
      devices.push({
        unitId: u?.id ?? null, quantity: 1 + Math.floor(rnd() * 5),
        installedOn: r < 0.2 ? pick(['2025', '2024', '2025-03']) : r < 0.4 ? day(rnd, 2025) : '2019',
        removedOn: rnd() < 0.2 ? (rnd() < 0.3 ? '2025' : day(rnd, 2025)) : null,
        ownership: pick([null, null, null, 'rented', 'tenant'] as const),
        responsible: rnd() < 0.1 ? 'tenant' : null,
      })
    }
  }
  const items: ItemOver[] = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) => {
    const key = pick(['devices', 'devices', 'area', 'units'] as const)
    const amount = 1 + Math.floor(rnd() * 200000)
    return {
      id: `c${i}`, key, description: `P${i}`, amountCents: rnd() < 0.15 ? -amount : amount,
      category: rnd() < 0.15 ? 'Nicht umlagefähig' : 'Sonstige Betriebskosten',
      keyAgreedTenancyIds: rnd() < 0.5 ? null : tenancies.filter(() => rnd() < 0.5).map((t) => t.id),
      ...(tenancies.length > 0 && rnd() < 0.2 ? { notAgreedTenancyIds: [pick(tenancies).id] } : {}),
      ...(rnd() < 0.25 ? { participantUnitIds: units.filter(() => rnd() < 0.6).map((u) => u.id) } : {}),
    }
  })
  return haus({ units, tenancies, devices, items })
}

test('Invariante (#801): Mieteranteile + Vermieteranteil = Betrag, Vorzeichen, Eigenanteil im Vermieteranteil, Kürzung ≥ 0', () => {
  const rnd = makeRng(801)
  let devicesItems = 0
  for (let i = 0; i < 400; i++) {
    const src = randomHouse(rnd)
    const s = settle(src)
    const fall = `Fall ${i}\n${JSON.stringify(src)}`
    const mieter = s.statements.reduce((a, st) => a + st.totalShareCents, 0)
    assert.equal(mieter + s.landlord.totalCents, s.totalCostsCents, fall)
    for (const c of src.costItems) {
      if (c.key === 'devices') devicesItems++
      const tenants = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === c.id))
      const landlord = s.landlord.rows.filter((r) => r.costItemId === c.id).reduce((a, r) => a + r.shareCents, 0)
      assert.equal(tenants.reduce((a, r) => a + r.shareCents, 0) + landlord, c.amountCents, `${fall}\n${c.id}`)
      for (const r of tenants) assert.ok(r.shareCents === 0 || Math.sign(r.shareCents) === Math.sign(c.amountCents), `${fall}\n${c.id}: Anteil gegen das Vorzeichen`)
      const one = settle({ ...src, costItems: [c] })
      const own = one.landlord.rows.reduce((a, r) => a + r.shareCents, 0)
      assert.ok(one.selfUsedShareCents === 0 || Math.sign(one.selfUsedShareCents) === Math.sign(own), `${fall}\n${c.id}: Eigenanteil gegen das Vorzeichen`)
      assert.ok(Math.abs(one.selfUsedShareCents) <= Math.abs(own), `${fall}\n${c.id}: Eigenanteil ${one.selfUsedShareCents} über dem Vermieteranteil ${own}`)
    }
    assertLandlordParts(s, src.tenancies.length, fall)
    for (const n of (s.notices ?? []).filter((x) => x.code === 'devices.key-unconfirmed')) {
      for (const m of n.text.matchAll(/kürzbar (-?[\d.]+,\d\d) €/g)) assert.ok(!(m[1] ?? '').startsWith('-') && m[1] !== '0,00', `${fall}\n${n.text}`)
    }
  }
  assert.ok(devicesItems > 300, `zu wenige Positionen nach Geräten: ${devicesItems}`)
})

test('Invariante (#801): gleiche Gerätezahl in jeder Einheit ergibt centgenau den Schlüssel „Einheiten“, auch Stellplätze', () => {
  const rnd = makeRng(8010)
  for (let i = 0; i < 300; i++) {
    const src = randomHouse(rnd)
    const n = 1 + Math.floor(rnd() * 4)
    const same: Source = { ...src, equipment: src.units.map((u, k) => ({ id: `g${k}`, propertyId: 'p', unitId: u.id, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity: n, installedOn: '2010', removedOn: null, ownership: null, responsible: null })) }
    const devices = settle({ ...same, costItems: same.costItems.map((c) => ({ ...c, key: 'devices' as const, deviceKind: 'smokeAlarm' as const })) })
    const units = settle({ ...same, costItems: same.costItems.map((c) => ({ ...c, key: 'units' as const })) })
    const cents = (s: ComputedSettlement) => s.statements.map((st) => st.rows.map((r) => [r.costItemId, r.shareCents]))
    const fall = `Fall ${i}\n${JSON.stringify(same)}`
    assert.deepEqual(cents(devices), cents(units), fall)
    assert.equal(devices.selfUsedShareCents, units.selfUsedShareCents, fall)
    assert.deepEqual(devices.landlord.rows.map((r) => r.landlordParts), units.landlord.rows.map((r) => r.landlordParts), fall)
  }
})

test('Invariante (#801): alle Anzahlen vervielfacht ändert keine Zahl', () => {
  const rnd = makeRng(8011)
  for (let i = 0; i < 300; i++) {
    const src = randomHouse(rnd)
    const k = 2 + Math.floor(rnd() * 5)
    const times: Source = { ...src, equipment: (src.equipment ?? []).map((e) => ({ ...e, quantity: e.quantity * k })) }
    const a = settle(src)
    const b = settle(times)
    const fall = `Fall ${i}\n${JSON.stringify(src)}`
    assert.deepEqual(b.statements.map((st) => st.rows.map((r) => r.shareCents)), a.statements.map((st) => st.rows.map((r) => r.shareCents)), fall)
    assert.deepEqual(b.landlord.rows.map((r) => r.landlordParts), a.landlord.rows.map((r) => r.landlordParts), fall)
  }
})

test('Invariante (#801): Geräte proportional zur Fläche ergeben keinen Kürzungsbetrag', () => {
  const rnd = makeRng(8012)
  for (let i = 0; i < 300; i++) {
    const src = randomHouse(rnd)
    const units = src.units.map((u) => ({ ...u, areaM2: 10 * (1 + Math.floor(rnd() * 9)), usageChanges: [] }))
    const prop: Source = {
      ...src, units,
      costItems: src.costItems.map((c) => ({ ...c, key: 'devices' as const, deviceKind: 'smokeAlarm' as const, keyAgreedTenancyIds: null, participantUnitIds: null })),
      equipment: units.map((u, k) => ({ id: `g${k}`, propertyId: 'p', unitId: u.id, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity: u.areaM2 / 10, installedOn: '2010', removedOn: null, ownership: null, responsible: null })),
    }
    for (const n of (settle(prop).notices ?? []).filter((x) => x.code === 'devices.key-unconfirmed')) {
      assert.doesNotMatch(n.text, /kürzbar/, `Fall ${i}\n${JSON.stringify(prop)}\n${n.text}`)
    }
  }
})

test('Invariante (#801): ohne Position nach Geräten ändert die Ausstattung keine Zahl und keinen Hinweis', () => {
  const rnd = makeRng(8013)
  for (let i = 0; i < 300; i++) {
    const src = randomHouse(rnd)
    const without: Source = { ...src, costItems: src.costItems.filter((c) => c.key !== 'devices') }
    assert.deepEqual(settle(without), settle({ ...without, equipment: [] }), `Fall ${i}`)
  }
})

// #1015 (Gegenprüfung): Vorwegabzug an einer Position nach Geräten mit Umbau im Zeitraum. Laden G ganzjährig Gewerbe, A bis
// 30.06. Wohnung und ab 01.07. Gewerbe, Wohnung W mit den Zimmern Z1 (20 m²) und Z2 (10 m²). 1.000 €, 30 % vorweg.
// Gewerbegruppe nach Flächentagen: G 50 × 365 = 18.250, A 50 × 184 = 9.200, zusammen 27.450; 300 € × 18.250 / 27.450 =
// 199,45355 → 199,45 €, A 100,54645 → 100,55 € (Restcent an den größten Rest). Rest 700 € nach Gerätetagen nur an Tagen
// ohne Gewerbe: A 4 Melder × 181 Tage (Januar bis Juni) = 724, W 3 Melder × 365 = 1.095, davon Z1 2/3 = 730, Z2 1/3 = 365;
// zusammen 1.819. A 700 × 724 / 1.819 = 278,61462, Z1 280,92358, Z2 140,46179; abgerundet 699,99 €, der Restcent an A.
// A trägt also 100,55 € + 278,62 € = 379,17 € in einer Zeile mit beiden Teilen.
// 365 €, 40 % vorweg: 146 € nach Fläche an das Gewerbe, 219 € (0,60 € je Tag) nach Geräten an die übrigen, je Einheit ein Melder.
test('Geräte mit Vorwegabzug und Umbau: Zeit ohne Gerät und Zeit außerhalb bleiben beim Vermieter, wie ohne Umbau (#1447)', () => {
  const run = (units: ReturnType<typeof U>[], tenancies: TenancyOver[], ids: string[]) => {
    const s = settle(haus({ units, tenancies, devices: ids.map((unitId) => ({ unitId, quantity: 1 })), items: [{ amountCents: 36500, commercialShare: { mode: 'percent', basisPoints: 4000 } }] }))
    return [Object.fromEntries(tenancies.map((t) => [t.id, share(s, t.id)])), Object.fromEntries(parts(s).map((p) => [p.reason, p.cents]))]
  }
  const gone = { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' as const }] }
  const flatThenShop = (from: string) => ({ kind: 'wohnung' as const, kindChanges: [{ from, kind: 'gewerbe' as const }] })
  const ta = { id: 'ta', unitId: 'a', end: '2025-06-30' }
  // Wohnung a ab 01.07. außerhalb, Laden g am 31.12. Wohnung. a 181 × 0,60 = 108,60 €, 183 Tage beim Vermieter = 109,80 €, tg 146 € +
  // 0,60 €. Bisher tg 256,40 €, Vermieter 0 €.
  assert.deepEqual(run([U('a', gone), U('g', { kind: 'gewerbe', kindChanges: [{ from: '2025-12-31', kind: 'wohnung' }] })], [ta, { id: 'tg', unitId: 'g' }], ['a', 'g']), [{ ta: 10860, tg: 14660 }, { vacancy: 10980 }])
  // Beide ab 01.07. außerhalb, g bis 31.01. Wohnung: wie bei Fläche, Einheiten und Personen (#1422).
  assert.deepEqual(run([U('a', gone), U('g', { ...gone, ...flatThenShop('2025-02-01') })], [ta, { id: 'tg', unitId: 'g', end: '2025-06-30' }], ['a', 'g']), [{ ta: 9272, tg: 8828 }, { vacancy: 18400 }])
  // a ist ab Februar Laden, Wohnung x hat kein Gerät: 334 Tage ohne Gerät, 200,40 €; a im Januar 18,60 €. Genauso, wenn a ab Februar
  // außerhalb liegt und g der Laden ist (ohne Umbau). Bisher ta 219 €.
  const early = { id: 'ta', unitId: 'a', end: '2025-01-31' }
  const same = [{ ta: 1860, tg: 14600, tx: 0 }, { noDevices: 20040 }]
  assert.deepEqual(run([U('a', flatThenShop('2025-02-01')), U('x')], [early, { id: 'tg', unitId: 'a', start: '2025-02-01' }, { id: 'tx', unitId: 'x' }], ['a']), same)
  assert.deepEqual(run([U('a', { usageChanges: [{ from: '2025-02-01', usage: 'ausgenommen' }] }), U('x'), U('g', { kind: 'gewerbe' })], [early, { id: 'tg', unitId: 'g' }, { id: 'tx', unitId: 'x' }], ['a']), same)
  // Nur Umbau, jede Zeit mit Gerät oder ohne jede Wohnung: unverändert der eine Topf (Entwurf 3.1).
  assert.deepEqual(run([U('a', flatThenShop('2025-02-01'))], [{ id: 'ta', unitId: 'a' }], ['a']), [{ ta: 36500 }, {}])
})

test('Geräte mit Vorwegabzug: Kommt ein Laden in die Abrechnung und ist am letzten Tag Wohnung, trägt dieser Tag nur seinen Teil (#1468)', () => {
  const run = (g: Partial<Unit>, removedOn: string | null = '2025-06-30') => {
    const s = settle(haus({
      units: [U('a'), U('g', { participates: false, kind: 'gewerbe', usageChanges: [{ from: '2025-07-01', usage: 'vermietet' as const }], ...g })],
      tenancies: [{ id: 'ta', unitId: 'a' }, { id: 'tg', unitId: 'g', start: '2025-07-01' }],
      devices: [{ unitId: 'a', quantity: 1, removedOn }, { unitId: 'g', quantity: 1 }],
      items: [{ amountCents: 36500, commercialShare: { mode: 'percent', basisPoints: 4000 } }],
    }))
    return [[share(s, 'ta'), share(s, 'tg')], Object.fromEntries(parts(s).map((p) => [p.reason, p.cents]))]
  }
  // Rest 219 €, vorweg 146 €. Ohne Umbau: Nur Wohnung a zählt beim Rest, 181 Gerätetage, ta 219 €; der Laden ist 184 Tage dabei, tg
  // 146 × 184/365 = 73,60 €, der Rest davon bleibt beim Vermieter.
  assert.deepEqual(run({}), [[21900, 7360], { vacancy: 7240 }])
  // g ist am 31.12. Wohnung: 181 Gerätetage von a und einer von g. ta 219 × 181/182 = 217,80 €. Vorweg fehlt der 31.12. durch den
  // Umbau, tg weiter 73,60 €, dazu 219/182 = 1,20 €: 74,80 €. Bisher ta 108,60 €, tg 184,00 €.
  const lastDay = { kindChanges: [{ from: '2025-12-31', kind: 'wohnung' as const }] }
  assert.deepEqual(run(lastDay), [[21780, 7480], { vacancy: 7240 }])
  // Ab Oktober Wohnung und ohne Ausbau in a: 365 Gerätetage von a, 92 von g. ta 219 × 365/457 = 174,91 €.
  assert.deepEqual((run({ kindChanges: [{ from: '2025-10-01', kind: 'wohnung' }] }, null)[0] as number[])[0], 17491)
})

test('Geräte mit Vorwegabzug und Umbau im Zeitraum (#1015): Rest nur nach Gerätetagen ohne Gewerbe, Zimmer nach Fläche', () => {
  const units = [
    U('g', { kind: 'gewerbe' }), U('a', { kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }),
    U('w', { areaM2: 80, participates: false, kind: 'wohnung' }), U('z1', { areaM2: 20, parentUnitId: 'w' }), U('z2', { areaM2: 10, parentUnitId: 'w' }),
  ]
  const tenancies = [{ id: 'tg', unitId: 'g' }, { id: 'ta', unitId: 'a' }, { id: 't1', unitId: 'z1' }, { id: 't2', unitId: 'z2' }]
  const s = settle(haus({
    units, tenancies,
    devices: [{ unitId: 'g', quantity: 2 }, { unitId: 'a', quantity: 4 }, { unitId: 'w', quantity: 3 }],
    items: [{ amountCents: 100000, keyAgreedTenancyIds: ['tg', 'ta', 't1', 't2'], namedTenancyIds: ['tg', 'ta', 't1', 't2'], commercialShare: { mode: 'percent', basisPoints: 3000 } }],
  }))
  assert.deepEqual(['tg', 'ta', 't1', 't2'].map((t) => share(s, t)), [19945, 37917, 28092, 14046])
  const row = (t: string) => s.statements.find((st) => st.tenancyId === t)?.rows.find((r) => r.costItemId === 'c0') ?? assert.fail(`keine Zeile ${t}`)
  assert.equal(row('ta').commercialShare?.side, 'both')
  assert.equal(row('tg').commercialShare?.side, 'commercial')
  assert.equal(row('t1').commercialShare?.side, 'rest')
  assert.equal(parts(s).reduce((a, p) => a + p.cents, 0), 0)
})
