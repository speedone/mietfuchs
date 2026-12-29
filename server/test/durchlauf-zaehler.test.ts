// Durchlaufprobe P2 (#1341): Eine Ablesung löschen, ändern, verschieben oder nachtragen ändert nichts an einem abgeschlossenen
// Zeitraum. Über die echten Routen: ein Haus mit Wasserzählern, 2024 abgeschlossen, danach zufällige Eingriffe an den
// Ablesungen (auch an der Jahresgrenze und am Zählerwechsel). Nach jedem angenommenen Eingriff steht überall, wo der
// abgeschlossene Zeitraum gelesen wird, dasselbe wie vorher: Abrechnung, offene Posten, Steuer des Jahres, Kaution, Berichte.
// Dass die heutige Rechnung dann abweicht, ist gewollt und steht als Abweichung da; mehr darf nicht geschehen.
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import type { DepositStatementInfo, HeatingPlant, Meter, Reading, Settlement, SettlementClaims, Tenancy, Unit } from '../../shared/types.ts'
import { jsonOf, startServerIn, type Server } from '../testing/api.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { closedProbe, type ClosedFacts } from '../testing/durchlauf/passThrough.ts'

// Ein fester Tag (#1257): Die Daten nennen feste Jahre, und der Server soll sie an jedem Tag gleich lesen.
const fixedServer = (): Promise<Server> => startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-durchlauf-')), { NKA_TEST_TODAY: '2026-02-01' })

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 2)
const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const made = async <T>(res: Promise<Response>): Promise<T> => {
  const r = await res
  assert.ok(r.ok, `${r.status} ${await r.clone().text()}`)
  return jsonOf<T>(r)
}
const text = async (s: Server, route: string): Promise<string> => (await fetch(`${s.base}${route}`)).text()

type House = { s: Server; meters: Meter[]; tenancies: Tenancy[] }
async function house(s: Server, rnd: () => number): Promise<House> {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const meters: Meter[] = []
  const tenancies: Tenancy[] = []
  for (const [name, usage] of [['EG', 'vermietet'], ['OG', 'vermietet'], ['DG', 'eigen']] as const) {
    const unit = await made<Unit>(send(s, 'POST', '/api/units', { name, areaM2: int(40, 90), ...(usage === 'eigen' ? { participates: false, selfUsed: true } : { participates: true }) }))
    const meter = await made<Meter>(send(s, 'POST', '/api/meters', { name: `Wasser ${name}`, unitId: unit.id, type: 'kaltwasser', unit: 'm³' }))
    meters.push(meter)
    if (usage === 'vermietet') {
      tenancies.push(await made<Tenancy>(send(s, 'POST', '/api/tenancies', {
        unitId: unit.id, tenantName: `Mieter ${name}`, persons: 2, start: '2023-01-01', end: name === 'OG' ? '2025-03-31' : null,
        prepayments: [{ from: '2023-01', monthlyCents: 4000 }], prepaymentOverrides: {}, baseRents: [{ from: '2023-01', monthlyCents: 60000 }],
      })))
    }
    // Stände Ende 2023, Mitte 2024 (in einem Haus ein Zählerwechsel), Ende 2024, Mitte 2025
    let value = int(100, 900)
    await made(send(s, 'POST', '/api/readings', { meterId: meter.id, date: '2023-12-31', value }))
    value += int(10, 60)
    if (name === 'OG') await made(send(s, 'POST', '/api/readings', { meterId: meter.id, date: '2024-06-30', value: 0, replacement: true, oldEndValue: value }))
    else await made(send(s, 'POST', '/api/readings', { meterId: meter.id, date: '2024-06-30', value }))
    const second = (name === 'OG' ? 0 : value) + int(10, 60)
    await made(send(s, 'POST', '/api/readings', { meterId: meter.id, date: '2024-12-31', value: second }))
    await made(send(s, 'POST', '/api/readings', { meterId: meter.id, date: '2025-06-30', value: second + int(5, 40) }))
  }
  for (const year of [2024, 2025]) {
    await made(send(s, 'POST', '/api/costItems', { period: `${year}-01`, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: int(60_000, 200_000), key: 'meter', meterType: 'kaltwasser' }))
    await made(send(s, 'POST', '/api/costItems', { period: `${year}-01`, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: int(30_000, 90_000), key: 'area' }))
  }
  return { s, meters, tenancies }
}

// Alles, was den abgeschlossenen Zeitraum 2024 liest. Die Abweichung zur heutigen Rechnung gehört bewusst nicht dazu.
async function closedFacts(s: Server): Promise<ClosedFacts> {
  const settlement = await s.api<Settlement>('/api/settlement/2024')
  const facts: Record<string, string> = {}
  for (const st of settlement.statements) {
    facts[`Abrechnung ${st.tenantName}`] = JSON.stringify([st.balanceCents, st.totalShareCents, st.prepaymentCents, st.rows.map((r) => [r.costItemId, r.shareCents, r.basisText ?? ''])])
  }
  facts['Abrechnung Vermieter'] = JSON.stringify(settlement.landlord.rows.map((r) => [r.costItemId, r.shareCents]))
  for (const c of (await s.api<SettlementClaims>('/api/settlement-claims')).claims.filter((x) => x.label.includes('2024'))) facts[`Offener Posten ${c.tenantName} ${c.label}`] = JSON.stringify([c.dueCents, c.openCents])
  const tax = JSON.parse(await text(s, '/api/taxreport/2024')) as { expenses: { totalCents: number; privateCents: number; deductibleCents: number; items: { costItemId: string; amountCents: number; privateCents: number; deductibleCents: number }[] } }
  facts['Steuer 2024 Summen'] = JSON.stringify([tax.expenses.totalCents, tax.expenses.privateCents, tax.expenses.deductibleCents])
  for (const i of tax.expenses.items) facts[`Steuer 2024 ${i.costItemId}`] = JSON.stringify([i.amountCents, i.privateCents, i.deductibleCents])
  for (const d of await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')) if (d.last?.label.startsWith('2024')) facts[`Kaution ${d.tenancyId}`] = JSON.stringify(d.last)
  const history = JSON.parse(await text(s, '/api/result-history')) as { periods: { key: string; sums?: unknown }[] }
  facts['Ergebnisse über die Jahre 2024'] = JSON.stringify(history.periods.find((p) => p.key === '2024-01')?.sums ?? null)
  return facts
}
// Wie es ohne Einfrieren wäre: die heutige Rechnung des Zeitraums. Daran muss die Probe anschlagen.
async function liveFacts(s: Server): Promise<ClosedFacts> {
  const settlement = await s.api<Settlement>('/api/settlement/2024')
  const moved = new Map((settlement.deviation?.deviations ?? []).map((d) => [d.tenantName, d.currentBalanceCents]))
  return Object.fromEntries(settlement.statements.map((st) => [`Saldo ${st.tenantName}`, String(moved.get(st.tenantName) ?? st.balanceCents)]))
}

test('P2: zufällige Eingriffe an den Ablesungen nach dem Abschluss ändern nichts am abgeschlossenen Zeitraum', async () => {
  let accepted = 0
  let refused = 0
  let deviating = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const rnd = makeRng(seed * 4_099 + 1)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const s = await fixedServer()
    try {
      const h = await house(s, rnd)
      const closed = await send(s, 'POST', '/api/settlement/2024/close', { sentAt: '2025-03-01' })
      assert.equal(closed.status, 201, await closed.clone().text())
      await made(send(s, 'POST', '/api/payments', { tenancyId: h.tenancies[0]?.id, date: '2025-03-20', amountCents: 5000, kind: 'settlement' }))
      const before = await closedFacts(s)
      assert.ok(Object.keys(before).length >= 10 && before['Steuer 2024 Summen'] !== undefined && !/^\[\d+,0,/.test(before['Steuer 2024 Summen']), `Startwert ${seed}: zu wenig gelesen (${Object.keys(before).join(', ')})`)
      for (let step = 0; step < 14; step++) {
        const readings = (await s.api<Reading[]>('/api/readings')).filter((r) => h.meters.some((m) => m.id === r.meterId))
        const r = readings[int(0, readings.length - 1)] ?? assert.fail('keine Ablesung')
        const kind = int(0, 4)
        const what = `Startwert ${seed}, Schritt ${step}: ${['gelöscht', 'Stand geändert', 'Datum verschoben', 'nachgetragen', 'als gleiches Gerät gelöscht'][kind]} (${r.date}, ${r.value})`
        const day = `2024-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`
        const res = await (kind === 0 ? send(s, 'DELETE', `/api/readings/${r.id}`)
          : kind === 1 ? send(s, 'PUT', `/api/readings/${r.id}`, { ...r, value: Math.max(0, r.value + int(-30, 60)) })
            : kind === 2 ? send(s, 'PUT', `/api/readings/${r.id}`, { ...r, date: day })
              : kind === 3 ? send(s, 'POST', '/api/readings', { meterId: r.meterId, date: day, value: Math.max(0, r.value + int(-5, 5)) })
                : send(s, 'DELETE', `/api/readings/${r.id}?sameDevice=1`))
        if (!res.ok) { refused++; assert.ok(res.status === 400 || res.status === 409, `${what}: ${res.status} ${await res.text()}`); continue }
        accepted++
        assert.deepEqual(closedProbe(before, await closedFacts(s), what), [])
      }
      if (((await s.api<Settlement>('/api/settlement/2024')).deviation?.deviations.length ?? 0) > 0) deviating++
    } finally { await s.stop() }
  }
  // Die Eingriffe sind nicht harmlos: Die heutige Rechnung weicht danach ab, nur der Abschluss nicht.
  assert.ok(accepted >= 8 * (TO - FROM + 1) && deviating > 0, `${accepted} angenommen, ${refused} abgelehnt, ${deviating} mit Abweichung`)
})

// Früher (vor #56) galt für ein abgerechnetes Jahr die heutige Rechnung: Eine gelöschte Ablesung änderte den Saldo, den der
// Mieter schon bekommen hatte. Liest man statt des Abschlusses die heutige Rechnung, schlägt die Probe an.
test('P2 schlägt an: gilt die heutige Rechnung statt des Abschlusses, ändert eine gelöschte Ablesung den Saldo', async () => {
  const s = await fixedServer()
  try {
    const h = await house(s, makeRng(7))
    assert.equal((await send(s, 'POST', '/api/settlement/2024/close', {})).status, 201)
    const [frozen, live] = [await closedFacts(s), await liveFacts(s)]
    const meter = h.meters[0] ?? assert.fail()
    const end = (await s.api<Reading[]>('/api/readings')).find((r) => r.meterId === meter.id && r.date === '2024-12-31') ?? assert.fail()
    await made(send(s, 'PUT', `/api/readings/${end.id}`, { ...end, value: end.value + 500 }))
    assert.deepEqual(closedProbe(frozen, await closedFacts(s), 'Stand geändert'), [])
    const moved = closedProbe(live, await liveFacts(s), 'Stand geändert')
    assert.ok(moved.length >= 2 && moved.every((v) => /Saldo Mieter (EG|OG)“ des abgeschlossenen Zeitraums ist anders/.test(v)), moved.join('\n'))
  } finally { await s.stop() }
})

// ---------- Heizzähler ----------

// Eigene Heizkostenabrechnung mit Wärmezählern je Wohnung, in der Abrechnung des Objekts. Manche Eingriffe lehnt das Repository
// für eine abgeschlossene Heizperiode ab; was es annimmt, darf am Abschluss nichts ändern.
async function heatedHouse(s: Server, rnd: () => number): Promise<{ meters: Meter[] }> {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  for (const name of ['EG', 'OG', 'DG']) {
    const unit = await made<Unit>(send(s, 'POST', '/api/units', { name, areaM2: int(40, 90), participates: true }))
    await made(send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: `Mieter ${name}`, persons: 1, start: '2023-01-01', end: null, prepayments: [{ from: '2023-01', monthlyCents: 9000 }], prepaymentOverrides: {}, baseRents: [{ from: '2023-01', monthlyCents: 60000 }] }))
  }
  const { plant } = await made<{ plant: HeatingPlant }>(send(s, 'POST', '/api/heating-plants', { energy: 'gas', method: 'manual' }))
  await made(send(s, 'PUT', `/api/heating-plants/${plant.id}/self`, { period: '2024-01', heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'none', capture: 'heatMeter', dhwHeatMeter: false, totalHeatMeter: false, items: [] }))
  const meters = (await s.api<Meter[]>('/api/meters')).filter((m) => m.type === 'waerme' && m.unitId !== null)
  assert.equal(meters.length, 3, 'je Wohnung ein Wärmezähler')
  for (const m of meters) {
    let value = int(1000, 9000)
    for (const date of ['2023-12-31', '2024-06-30', '2024-12-31', '2025-06-30']) { await made(send(s, 'POST', '/api/readings', { meterId: m.id, date, value })); value += int(500, 4000) }
  }
  for (const year of [2024, 2025]) await made(send(s, 'POST', '/api/costItems', { period: `${year}-01`, category: 'Heizung und Warmwasser', description: 'Gas', amountCents: int(200_000, 600_000), key: 'heatingSystem', heatingPlantId: plant.id, heatingPart: 'fuel', heatingTarget: 'heating' }))
  return { meters }
}
// Abschließen, auch wenn die Abrechnung noch Hinweise mit Rückfrage trägt (etwa fehlende CO₂-Angaben)
async function close2024(s: Server): Promise<void> {
  const body = { sentAt: '2025-03-01' }
  const asked = await send(s, 'POST', '/api/settlement/2024/close', body)
  if (asked.status === 201) return
  const again = await send(s, 'POST', '/api/settlement/2024/close', { ...body, despiteErrors: (await asked.json() as { errorToken?: string }).errorToken })
  assert.equal(again.status, 201, await again.clone().text())
}

test('P2 mit Heizzählern: Eingriffe an den Ablesungen der Wärmezähler ändern nichts am abgeschlossenen Zeitraum', async () => {
  let accepted = 0
  let refused = 0
  let deviating = 0
  for (let seed = FROM; seed <= Math.min(TO, FROM + 1); seed++) {
    const rnd = makeRng(seed * 5_003 + 9)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const s = await fixedServer()
    try {
      const h = await heatedHouse(s, rnd)
      await close2024(s)
      const before = await closedFacts(s)
      const heat = Object.entries(before).filter(([k, v]) => k.startsWith('Abrechnung Mieter') && /nach Heizkostenverordnung/.test(v))
      assert.ok(heat.length === 3, `Startwert ${seed}: Die Abrechnung verteilt die Heizkosten nicht nach den Wärmezählern (${JSON.stringify(before).slice(0, 600)})`)
      for (let step = 0; step < 12; step++) {
        const readings = (await s.api<Reading[]>('/api/readings')).filter((r) => h.meters.some((m) => m.id === r.meterId))
        const r = readings[int(0, readings.length - 1)] ?? assert.fail('keine Ablesung')
        const kind = int(0, 3)
        const what = `Startwert ${seed}, Schritt ${step}: Wärmezähler, ${['gelöscht', 'Stand geändert', 'Datum verschoben', 'nachgetragen'][kind]} (${r.date}, ${r.value})`
        const day = `2024-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`
        const res = await (kind === 0 ? send(s, 'DELETE', `/api/readings/${r.id}`)
          : kind === 1 ? send(s, 'PUT', `/api/readings/${r.id}`, { ...r, value: Math.max(0, r.value + int(-300, 900)) })
            : kind === 2 ? send(s, 'PUT', `/api/readings/${r.id}`, { ...r, date: day })
              : send(s, 'POST', '/api/readings', { meterId: r.meterId, date: day, value: Math.max(0, r.value + int(-50, 50)) }))
        if (!res.ok) { refused++; assert.ok(res.status === 400 || res.status === 409, `${what}: ${res.status} ${await res.text()}`); continue }
        accepted++
        assert.deepEqual(closedProbe(before, await closedFacts(s), what), [])
      }
      if (((await s.api<Settlement>('/api/settlement/2024')).deviation?.deviations.length ?? 0) > 0) deviating++
    } finally { await s.stop() }
  }
  assert.ok(accepted + refused >= 12 && (accepted === 0 || deviating > 0 || refused > 0), `${accepted} angenommen, ${refused} abgelehnt, ${deviating} mit Abweichung`)
  if (process.env.DURCHLAUF_ZEIGEN) console.log({ accepted, refused, deviating })
})
