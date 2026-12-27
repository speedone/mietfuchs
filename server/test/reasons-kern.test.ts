// Vom Halter zum Träger (#1345, kernel/reasons.ts): **wer trägt bei welchem Schlüssel**, je Halter der Belegung und je
// Schlüssel ein Fall durch die ganze Abrechnung. Zwei Wohnungen a und b mit je 50 m², in a wohnt A das ganze Jahr 2025 mit
// zwei Personen; die Lage von b wechselt je Zeile. Eine Position über 1.200,00 €, bei jedem Schlüssel so gewählt, dass a und
// b ohne Besonderheit je die Hälfte tragen (Zähler: je 100 m³, gleichmäßig über das Jahr; vereinbarte Anteile 50 zu 50;
// Direktzuordnung an b; Einzelbeträge A 400,00 €, B 300,00 €, Rest 500,00 €).
//
// Jede Zelle nennt die Anteile der Mieter und die Gründe beim Vermieter in Cent; zusammen ergeben sie immer 120.000. Die
// krummen Zahlen sind Tagesanteile: 181 von 365 Tagen bis 30.06. (600,00 € × 181/365 = 297,53 €), 184 danach (302,47 €);
// 90 Tage bis 31.03., 91 im zweiten Quartal.
//
// **Nicht in der Tabelle: `heatingSystem`.** Die eigene Heizkostenabrechnung verteilt nach dem Heizplan, und wer dort eine
// Einheit an welchem Tag nutzt, entscheidet der Plan selbst (`usersOf` in heating.ts), nicht die Belegung; sie braucht eine
// Anlage mit Erfassung und Geräten. Wer dort trägt, prüfen calc-heizkostenabrechnung.test.ts und die Tests zum Nutzerwechsel.
// **Die Zeile „Mietverhältnis ohne Abrechnung“ und ihr Vorrang vor „nicht vereinbart“** zeigen sich in einem Betrag nur
// dort: Nur der Heizplan gibt einem Nutzer ohne Kostentage einen eigenen Teil. Bei der Direktzuordnung an eine Einheit
// außerhalb fragt die Verteilung die Tabelle zwar auch, der Teil des Mietverhältnisses ist dann aber 0 (Lagen
// `ausserhalbMitMieter`, `ausserhalbMitPauschale`). Den Vorrang prüft deshalb der letzte Test an der Tabelle selbst.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarPeriod } from '../../shared/period.ts'
import { computeSettlement } from '../src/calc.ts'
import { carrierOfTenancy, restReason, USAGE_REASON } from '../src/kernel/reasons.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotEquipment, type SnapshotReading, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const used = (meterId: string): SnapshotReading[] => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-06-30', value: 50 }, { meterId, date: '2025-12-31', value: 100 }]

// Die Lage von b: wer sie hält.
const HOLDERS = {
  // Mieter B mit Abrechnung
  mieter: { b: unit('b'), tenancies: [tenancy('B', 'b')] },
  pauschale: { b: unit('b'), tenancies: [tenancy('B', 'b', { costModel: 'flatRate' })] },
  inklusiv: { b: unit('b'), tenancies: [tenancy('B', 'b', { costModel: 'inclusive' })] },
  // Pauschale für die kalten Kosten und für die Heizung: B bekommt am Ende keine Abrechnung, sein Teil steht trotzdem als Pauschale da
  ganzPauschal: { b: unit('b'), tenancies: [tenancy('B', 'b', { costModel: 'flatRate', heatingModel: 'flatRate' })] },
  // B pflegt den Garten selbst, das ganze Jahr bzw. bis Juni (181 von 365 Tagen): zählt nur bei der Position, die der Hauswart erledigt
  hauswart: { b: unit('b'), tenancies: [tenancy('B', 'b', { caretakerTasks: [{ task: 'Gartenpflege', from: '2025-01' }] })] },
  hauswartHalb: { b: unit('b'), tenancies: [tenancy('B', 'b', { caretakerTasks: [{ task: 'Gartenpflege', from: '2025-01', until: '2025-06' }] })] },
  // selbstgenutzt mit zwei Personen
  eigen: { b: unit('b', { participates: false, selfUsed: true, selfPersons: 2 }), tenancies: [] },
  // vermietet, aber das ganze Jahr leer
  leer: { b: unit('b'), tenancies: [] },
  // das ganze Jahr außerhalb der Abrechnungseinheit
  ausserhalb: { b: unit('b', { participates: false }), tenancies: [] },
  // außerhalb, und dort läuft ein Mietverhältnis: Es hat keine Kostentage und bekommt keine Abrechnung. Bei jedem Schlüssel
  // steht der Teil der Einheit, wo er ohne das Mietverhältnis stünde: gar nicht (Fläche, Einheiten, Personen, Geräte) oder
  // unter „außerhalb“, gleich mit welchem Modell und ob die Position vereinbart ist.
  ausserhalbMitMieter: { b: unit('b', { participates: false }), tenancies: [tenancy('B', 'b')] },
  ausserhalbMitPauschale: { b: unit('b', { participates: false }), tenancies: [tenancy('B', 'b', { costModel: 'flatRate' })] },
  // leer, ab 01.07. außerhalb
  gehtHinaus: { b: unit('b', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }), tenancies: [] },
  // ab 01.07. selbstgenutzt, das Mietverhältnis läuft weiter: B hält bis 30.06., danach steht es daneben
  wirdEigen: { b: unit('b', { selfPersons: 2, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }), tenancies: [tenancy('B', 'b')] },
  // im zweiten Quartal selbstgenutzt, danach wieder vermietet: B hält nur das erste Quartal, das zweite Halbjahr ist Leerstand
  zweiterAbschnitt: { b: unit('b', { selfPersons: 2, usageChanges: [{ from: '2025-04-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] }), tenancies: [tenancy('B', 'b')] },
  // B bis 31.07., C ab 01.07.: im Juli halten beide
  ueberschneidung: { b: unit('b'), tenancies: [tenancy('B', 'b', { end: '2025-07-31' }), tenancy('C', 'b', { start: '2025-07-01' })] },
} satisfies Record<string, { b: SnapshotUnit, tenancies: SnapshotTenancy[] }>

const ITEMS = {
  area: { key: 'area' },
  units: { key: 'units' },
  persons: { key: 'persons' },
  meter: { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser' },
  custom: { key: 'custom', customShares: { a: 50, b: 50 } },
  direct: { key: 'direct', directUnitId: 'b' },
  // Gemeinschaft: Anteil nach Fläche an 100 m² der Anlage (a und b zusammen)
  external: { key: 'external', externalBasis: { measure: 'area', total: 100, totalCents: 120000 } },
  // je Wohnung zwei Rauchwarnmelder
  devices: { key: 'devices', deviceKind: 'smokeAlarm' },
  // Fläche, und die Position erledigt der Hauswart
  caretaker: { key: 'area', doneByCaretaker: true },
  // Direktzuordnung an b, und der Mietvertrag von B legt die Position nicht um
  directNotAgreed: { key: 'direct', directUnitId: 'b', notAgreedTenancyIds: ['B'] },
  amounts: { key: 'amounts', tenancyAmounts: { A: 40000, B: 30000 } },
  // Fläche, aber der Mietvertrag von B legt die Position nicht um
  notAgreed: { key: 'area', notAgreedTenancyIds: ['B'] },
} satisfies Record<string, Pick<SnapshotCostItem, 'key'> & Partial<SnapshotCostItem>>

type Cell = [tenants: string, landlord: string]
const EXPECTED: Record<keyof typeof HOLDERS, Record<keyof typeof ITEMS, Cell>> = {
  mieter: {
    area: ['A=60000 B=60000', ''],
    units: ['A=60000 B=60000', ''],
    persons: ['A=60000 B=60000', ''],
    meter: ['A=60000 B=60000', ''],
    custom: ['A=60000 B=60000', ''],
    direct: ['A=0 B=120000', ''],
    external: ['A=60000 B=60000', ''],
    devices: ['A=60000 B=60000', ''],
    caretaker: ['A=60000 B=60000', ''],
    directNotAgreed: ['A=0 B=0', 'notAgreed=120000'],
    amounts: ['A=40000 B=30000', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0', 'notAgreed=60000'],
  },
  pauschale: {
    area: ['A=60000', 'flatRate=60000'],
    units: ['A=60000', 'flatRate=60000'],
    persons: ['A=60000', 'flatRate=60000'],
    meter: ['A=60000', 'flatRate=60000'],
    custom: ['A=60000', 'flatRate=60000'],
    direct: ['A=0', 'flatRate=120000'],
    external: ['A=60000', 'flatRate=60000'],
    devices: ['A=60000', 'flatRate=60000'],
    caretaker: ['A=60000', 'flatRate=60000'],
    directNotAgreed: ['A=0', 'notAgreed=120000'],
    amounts: ['A=40000', 'flatRate=30000 amountsRest=50000'],
    notAgreed: ['A=60000', 'notAgreed=60000'],
  },
  inklusiv: {
    area: ['A=60000', 'inclusive=60000'],
    units: ['A=60000', 'inclusive=60000'],
    persons: ['A=60000', 'inclusive=60000'],
    meter: ['A=60000', 'inclusive=60000'],
    custom: ['A=60000', 'inclusive=60000'],
    direct: ['A=0', 'inclusive=120000'],
    external: ['A=60000', 'inclusive=60000'],
    devices: ['A=60000', 'inclusive=60000'],
    caretaker: ['A=60000', 'inclusive=60000'],
    directNotAgreed: ['A=0', 'notAgreed=120000'],
    amounts: ['A=40000', 'inclusive=30000 amountsRest=50000'],
    notAgreed: ['A=60000', 'notAgreed=60000'],
  },
  ganzPauschal: {
    area: ['A=60000', 'flatRate=60000'],
    units: ['A=60000', 'flatRate=60000'],
    persons: ['A=60000', 'flatRate=60000'],
    meter: ['A=60000', 'flatRate=60000'],
    custom: ['A=60000', 'flatRate=60000'],
    direct: ['A=0', 'flatRate=120000'],
    external: ['A=60000', 'flatRate=60000'],
    devices: ['A=60000', 'flatRate=60000'],
    caretaker: ['A=60000', 'flatRate=60000'],
    directNotAgreed: ['A=0', 'notAgreed=120000'],
    amounts: ['A=40000', 'flatRate=30000 amountsRest=50000'],
    notAgreed: ['A=60000', 'notAgreed=60000'],
  },
  hauswart: {
    area: ['A=60000 B=60000', ''],
    units: ['A=60000 B=60000', ''],
    persons: ['A=60000 B=60000', ''],
    meter: ['A=60000 B=60000', ''],
    custom: ['A=60000 B=60000', ''],
    direct: ['A=0 B=120000', ''],
    external: ['A=60000 B=60000', ''],
    devices: ['A=60000 B=60000', ''],
    caretaker: ['A=60000 B=0', 'notAgreed=60000'],
    directNotAgreed: ['A=0 B=0', 'notAgreed=120000'],
    amounts: ['A=40000 B=30000', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0', 'notAgreed=60000'],
  },
  hauswartHalb: {
    area: ['A=60000 B=60000', ''],
    units: ['A=60000 B=60000', ''],
    persons: ['A=60000 B=60000', ''],
    meter: ['A=60000 B=60000', ''],
    custom: ['A=60000 B=60000', ''],
    direct: ['A=0 B=120000', ''],
    external: ['A=60000 B=60000', ''],
    devices: ['A=60000 B=60000', ''],
    caretaker: ['A=60000 B=30247', 'notAgreed=29753'],
    directNotAgreed: ['A=0 B=0', 'notAgreed=120000'],
    amounts: ['A=40000 B=30000', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0', 'notAgreed=60000'],
  },
  eigen: {
    area: ['A=60000', 'selfUse=60000'],
    units: ['A=60000', 'selfUse=60000'],
    persons: ['A=60000', 'selfUse=60000'],
    meter: ['A=60000', 'selfUse=60000'],
    custom: ['A=60000', 'selfUse=60000'],
    direct: ['A=0', 'selfUse=120000'],
    external: ['A=60000', 'selfUse=60000'],
    devices: ['A=60000', 'selfUse=60000'],
    caretaker: ['A=60000', 'selfUse=60000'],
    directNotAgreed: ['A=0', 'selfUse=120000'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=60000', 'selfUse=60000'],
  },
  leer: {
    area: ['A=60000', 'vacancy=60000'],
    units: ['A=60000', 'vacancy=60000'],
    persons: ['A=80000', 'vacancy=40000'],
    meter: ['A=60000', 'vacancy=60000'],
    custom: ['A=60000', 'vacancy=60000'],
    direct: ['A=0', 'vacancy=120000'],
    external: ['A=60000', 'vacancy=60000'],
    devices: ['A=60000', 'vacancy=60000'],
    caretaker: ['A=60000', 'vacancy=60000'],
    directNotAgreed: ['A=0', 'vacancy=120000'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=60000', 'vacancy=60000'],
  },
  ausserhalb: {
    area: ['A=120000', ''],
    units: ['A=120000', ''],
    persons: ['A=120000', ''],
    meter: ['A=60000', 'outsideUnit=60000'],
    custom: ['A=60000', 'outsideUnit=60000'],
    direct: ['A=0', 'outsideUnit=120000'],
    external: ['A=120000', ''],
    devices: ['A=120000', ''],
    caretaker: ['A=120000', ''],
    directNotAgreed: ['A=0', 'outsideUnit=120000'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=120000', ''],
  },
  ausserhalbMitMieter: {
    area: ['A=120000', ''],
    units: ['A=120000', ''],
    persons: ['A=120000', ''],
    meter: ['A=60000', 'outsideUnit=60000'],
    custom: ['A=60000', 'outsideUnit=60000'],
    direct: ['A=0', 'outsideUnit=120000'],
    external: ['A=120000', ''],
    devices: ['A=120000', ''],
    caretaker: ['A=120000', ''],
    directNotAgreed: ['A=0', 'outsideUnit=120000'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=120000', ''],
  },
  ausserhalbMitPauschale: {
    area: ['A=120000', ''],
    units: ['A=120000', ''],
    persons: ['A=120000', ''],
    meter: ['A=60000', 'outsideUnit=60000'],
    custom: ['A=60000', 'outsideUnit=60000'],
    direct: ['A=0', 'outsideUnit=120000'],
    external: ['A=120000', ''],
    devices: ['A=120000', ''],
    caretaker: ['A=120000', ''],
    directNotAgreed: ['A=0', 'outsideUnit=120000'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=120000', ''],
  },
  gehtHinaus: {
    area: ['A=90247', 'vacancy=29753'],
    units: ['A=90247', 'vacancy=29753'],
    persons: ['A=96158', 'vacancy=23842'],
    meter: ['A=60000', 'outsideUnit=30000 vacancy=30000'],
    custom: ['A=60000', 'outsideUnit=30247 vacancy=29753'],
    direct: ['A=0', 'outsideUnit=60493 vacancy=59507'],
    external: ['A=90247', 'vacancy=29753'],
    devices: ['A=90247', 'vacancy=29753'],
    caretaker: ['A=90247', 'vacancy=29753'],
    directNotAgreed: ['A=0', 'outsideUnit=60493 vacancy=59507'],
    amounts: ['A=40000', 'amountsRest=80000'],
    notAgreed: ['A=90247', 'vacancy=29753'],
  },
  wirdEigen: {
    area: ['A=60000 B=29753', 'selfUse=30247'],
    units: ['A=60000 B=29753', 'selfUse=30247'],
    persons: ['A=60000 B=29753', 'selfUse=30247'],
    meter: ['A=60000 B=30000', 'selfUse=30000'],
    custom: ['A=60000 B=29753', 'selfUse=30247'],
    direct: ['A=0 B=59507', 'selfUse=60493'],
    external: ['A=60000 B=29753', 'selfUse=30247'],
    devices: ['A=60000 B=29753', 'selfUse=30247'],
    caretaker: ['A=60000 B=29753', 'selfUse=30247'],
    directNotAgreed: ['A=0 B=0', 'selfUse=60493 notAgreed=59507'],
    amounts: ['A=40000 B=30000', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0', 'selfUse=30247 notAgreed=29753'],
  },
  zweiterAbschnitt: {
    area: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    units: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    persons: ['A=68652 B=16928', 'selfUse=17116 vacancy=17304'],
    meter: ['A=60000 B=14917', 'selfUse=15083 vacancy=30000'],
    custom: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    direct: ['A=0 B=29589', 'selfUse=29918 vacancy=60493'],
    external: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    devices: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    caretaker: ['A=60000 B=14794', 'selfUse=14959 vacancy=30247'],
    directNotAgreed: ['A=0 B=0', 'selfUse=29918 notAgreed=29589 vacancy=60493'],
    amounts: ['A=40000 B=30000', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0', 'selfUse=14959 notAgreed=14794 vacancy=30247'],
  },
  ueberschneidung: {
    area: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    units: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    persons: ['A=57556 B=33430 C=29014', ''],
    meter: ['A=60000 B=35054 C=30000', 'vacancy=-5054'],
    custom: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    direct: ['A=0 B=69699 C=60493', 'vacancy=-10192'],
    external: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    devices: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    caretaker: ['A=60000 B=34849 C=30247', 'vacancy=-5096'],
    directNotAgreed: ['A=0 B=0 C=60493', 'notAgreed=69699 vacancy=-10192'],
    amounts: ['A=40000 B=30000 C=0', 'amountsRest=50000'],
    notAgreed: ['A=60000 B=0 C=30247', 'notAgreed=34849 vacancy=-5096'],
  },
}

function cell(holder: keyof typeof HOLDERS, key: keyof typeof ITEMS): Cell {
  const { b, tenancies } = HOLDERS[holder]
  const item: SnapshotCostItem = { id: 'x', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'x', amountCents: 120000, ...ITEMS[key] }
  const snapshot = snapshotOf({
    units: [unit('a'), b], tenancies: [tenancy('A', 'a'), ...tenancies], costItems: [item],
    meters: [{ id: 'za', unitId: 'a', type: 'kaltwasser' }, { id: 'zb', unitId: 'b', type: 'kaltwasser' }], readings: [...used('za'), ...used('zb')], payments: [], closedSettlements: [],
  }, 2025)
  const equipment: SnapshotEquipment[] = ['a', 'b'].map((unitId) => ({ id: `g${unitId}`, unitId, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 2, installedOn: '2010', removedOn: null, ownership: null, responsible: null }))
  const s = computeSettlement({ ...snapshot, equipment })
  const sum = s.statements.reduce((a, st) => a + st.totalShareCents, 0) + s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).reduce((x, p) => x + p.cents, 0), 0)
  assert.equal(sum, 120000, `${holder}, ${key}: Mieter und Vermieter ergeben zusammen den Betrag`)
  return [s.statements.map((st) => `${st.tenancyId}=${st.totalShareCents}`).join(' '), s.landlord.rows.flatMap((r) => (r.landlordParts ?? []).map((p) => `${p.reason}=${p.cents}`)).join(' ')]
}

for (const holder of Object.keys(HOLDERS) as (keyof typeof HOLDERS)[]) {
  test(`Wer trägt, wenn b so gehalten ist: ${holder}`, () => {
    for (const key of Object.keys(ITEMS) as (keyof typeof ITEMS)[]) assert.deepEqual(cell(holder, key), EXPECTED[holder][key], `${holder}, ${key}`)
  })
}

test('Die Tabelle selbst: Mietverhältnis ohne Abrechnung vor „nicht vereinbart“ vor dem Modell; Eigennutzung, außerhalb, Rest', () => {
  const at = (settled: boolean, agreed: boolean, model: 'settlement' | 'flatRate' | 'inclusive') => { const c = carrierOfTenancy({ settled, agreed, model }); return c.by === 'tenant' ? 'tenant' : c.reason }
  assert.equal(at(true, true, 'settlement'), 'tenant')
  assert.equal(at(true, true, 'flatRate'), 'flatRate')
  assert.equal(at(true, true, 'inclusive'), 'inclusive')
  assert.deepEqual([at(true, false, 'settlement'), at(true, false, 'flatRate'), at(true, false, 'inclusive')], ['notAgreed', 'notAgreed', 'notAgreed'])
  assert.deepEqual([at(false, true, 'settlement'), at(false, false, 'settlement'), at(false, true, 'flatRate'), at(false, false, 'inclusive')], ['outsideUnit', 'outsideUnit', 'outsideUnit', 'outsideUnit'])
  assert.deepEqual(USAGE_REASON, { self: 'selfUse', outside: 'outsideUnit' })
  assert.deepEqual([restReason('amounts'), restReason('area'), restReason('persons'), restReason('meter'), restReason('heatingSystem')], ['amountsRest', 'vacancy', 'vacancy', 'vacancy', 'vacancy'])
})
