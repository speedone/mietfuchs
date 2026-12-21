// Miete im Verlauf über die Route (#1107): Jede Zelle gleicht dem Soll der Kaltmiete im Mietkonto für volle Monate
// (`rateAtMonth`) im Januar des Jahres (`GET /api/rentledger/:year`), centgenau; heute dem Soll des laufenden Monats. Die
// Stichtage dieses Bestands fallen in ganz vermietete Monate; in einem Monat mit Ein- oder Auszug rechnet das Mietkonto
// anteilig, die Auswertung nicht (Satz unter der Tabelle). Ein Bestand mit Staffel, Index, Erhöhung
// nach § 558, Mieterwechsel, Leerstand und Zimmern. Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn setzt
// CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, RentEntry, RentLedgerRow, Tenancy, Unit } from '../../shared/types.ts'
import { RENT_HISTORY_CSV_HEADER, type RentHistoryReport } from '../../shared/rentHistory.ts'
import { errorFrom, startServerIn } from '../testing/api.ts'

const TODAY = '2026-12-21'
const post = <T>(s: { api: <R>(url: string, init?: RequestInit) => Promise<R> }, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const BASE = { personHistory: [], prepayments: [{ from: '2019-01', monthlyCents: 15000 }], prepaymentOverrides: {}, persons: 1, rentIncreaseExcluded: false }
const INDEXED: RentEntry[] = [
  { from: '2022-01', monthlyCents: 68500, reason: 'agreement', index: { month: '2021-10', value: 94.2, base: 2020 } },
  { from: '2025-03', monthlyCents: 77153, reason: 'index', index: { month: '2024-12', value: 106.1, base: 2020 } },
]

test('#1107 Miete im Verlauf: jede Zelle gleicht dem Soll der Kaltmiete im Mietkonto für volle Monate, Lücken sind kein Soll, CSV', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: TODAY })
  try {
    const p = await post<Property>(s, '/api/properties', { name: 'Haus Verlauf', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', state: 'BY' })
    const q = `?property=${p.id}`
    const unit = (name: string, areaM2: number, more: Record<string, unknown> = {}) => post<Unit>(s, `/api/units${q}`, { name, areaM2, participates: true, ...more })
    const created: Tenancy[] = []
    const tenancy = async (u: Unit, tenantName: string, start: string, end: string | null, more: Record<string, unknown>) => {
      created.push(await post<Tenancy>(s, `/api/tenancies${q}`, { ...BASE, unitId: u.id, tenantName, start, end, ...more }))
    }
    const staffel = await unit('EG links', 62.5)
    const index = await unit('EG rechts', 70)
    const wechsel = await unit('OG', 81.3)
    const wg = await unit('DG', 90)
    const z1 = await unit('Zimmer 1', 14, { parentUnitId: wg.id })
    const z2 = await unit('Zimmer 2', 18.5, { parentUnitId: wg.id })
    await tenancy(staffel, 'Staffel', '2021-07-01', null, {
      rentKind: 'staggered',
      baseRents: [{ from: '2021-07', monthlyCents: 55000, reason: 'agreement' }, { from: '2023-07', monthlyCents: 57500, reason: 'staggered' }, { from: '2025-07', monthlyCents: 60000, reason: 'staggered' }],
    })
    await tenancy(index, 'Index', '2022-01-01', null, { rentKind: 'index', baseRents: INDEXED })
    // Mieterwechsel mit Leerstand dazwischen (01.01.2024 leer), der Nachmieter mit Erhöhung nach § 558
    await tenancy(wechsel, 'Vormieter', '2020-04-01', '2023-10-31', { rentKind: 'free', baseRents: [{ from: '2020-04', monthlyCents: 61000, reason: 'agreement' }] })
    await tenancy(wechsel, 'Nachmieter', '2024-03-15', null, {
      rentKind: 'free', baseRents: [{ from: '2024-03', monthlyCents: 74000, reason: 'agreement' }, { from: '2026-05', monthlyCents: 79500, reason: 'comparison' }],
    })
    await tenancy(z1, 'Zimmer eins', '2023-01-01', null, { rentKind: 'free', baseRents: [{ from: '2023-01', monthlyCents: 32000 }] })
    await tenancy(z2, 'Zimmer zwei', '2025-01-01', '2026-02-28', { rentKind: 'free', baseRents: [{ from: '2025-01', monthlyCents: 39000 }] })

    const report = await s.api<RentHistoryReport>(`/api/rent-history${q}`)
    assert.deepEqual(report.columns.map((c) => c.day), ['2021-01-01', '2022-01-01', '2023-01-01', '2024-01-01', '2025-01-01', '2026-01-01', TODAY])
    assert.deepEqual(report.units.map((u) => u.unitName), ['DG', 'Zimmer 1', 'Zimmer 2', 'EG links', 'EG rechts', 'OG'])

    // Das Mietkonto je Jahr: Soll der Kaltmiete je Mieter im Januar, heute im laufenden Monat
    const ledgers = new Map<number, RentLedgerRow[]>()
    const ledger = async (year: number): Promise<RentLedgerRow[]> => {
      const hit = ledgers.get(year)
      if (hit) return hit
      const rows = (await s.api<{ rows: RentLedgerRow[] }>(`/api/rentledger/${year}${q}`)).rows
      ledgers.set(year, rows)
      return rows
    }
    let compared = 0
    let gaps = 0
    for (const u of report.units) {
      for (const [i, cell] of u.cells.entries()) {
        const column = report.columns[i] ?? assert.fail('Stichtag fehlt')
        const year = Number(column.day.slice(0, 4))
        const month = Number(column.day.slice(5, 7))
        const at = `${u.unitName} am ${column.day}`
        // Die Zeilen des Mietkontos der Mietverhältnisse dieser Wohnung (der Name der Zeile nennt bei Zimmern die Wohnung mit)
        const own = new Set(created.filter((t) => t.unitId === u.unitId).map((t) => t.id))
        const rows = (await ledger(year)).filter((r) => own.has(r.tenancyId))
        const soll = rows.flatMap((r) => r.months.filter((m) => m.month === month && m.baseRentCents !== 0).map((m) => ({ tenancyId: r.tenancyId, cents: m.baseRentCents })))
        if (cell === null) {
          assert.deepEqual(soll, [], `${at}: Lücke, im Mietkonto kein Soll`)
          gaps++
          continue
        }
        assert.deepEqual(soll, [{ tenancyId: cell.tenancyId, cents: cell.rentCents }], at)
        assert.equal(cell.perM2Cents, cell.rentCents === null ? null : Math.floor((cell.rentCents * 100) / Math.round(u.areaM2 * 100)), at)
        compared++
      }
    }
    assert.equal(compared, 25)
    assert.equal(gaps, 17)

    const byName = (name: string) => report.units.find((u) => u.unitName === name) ?? assert.fail(`${name} fehlt`)
    assert.deepEqual(byName('EG links').lastChange, { on: '2025-07-01', kind: 'staggered' })
    assert.deepEqual(byName('EG rechts').lastChange, { on: '2025-03-01', kind: 'index' })
    assert.deepEqual(byName('OG').lastChange, { on: '2026-05-01', kind: 'comparison' })
    assert.deepEqual(byName('OG').cells.map((c) => c?.tenantName ?? null), ['Vormieter', 'Vormieter', 'Vormieter', null, 'Nachmieter', 'Nachmieter', 'Nachmieter'])
    assert.deepEqual(byName('Zimmer 1').lastChange, { on: '2023-01-01', kind: 'newTenancy' })
    assert.equal(byName('Zimmer 2').lastChange, null, 'ausgezogen: keine Änderung heute')
    assert.deepEqual(report.spreads.map((sp) => sp.group), ['flats', 'rooms'])
    const flatsToday = report.spreads[0]?.cells.at(-1) ?? assert.fail('Abstand heute fehlt')
    assert.deepEqual(flatsToday, { minCents: 960, maxCents: 1102, spreadCents: 142, count: 3 })

    const res = await fetch(`${s.base}/api/rent-history${q}&format=csv`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition') ?? '', /miete-im-verlauf-Haus-Verlauf\.csv/)
    const csv = await res.text()
    const lines = csv.replace(/^\ufeff/, '').trimEnd().split('\r\n')
    assert.equal(lines[0], RENT_HISTORY_CSV_HEADER)
    assert.equal(lines.length, 1 + 25, 'je Zelle mit Mietverhältnis eine Zeile')
    assert.ok(lines.includes('OG;nein;81,3;21.12.2026;Nachmieter;795,00;9,77;nein;01.05.2026;Erhöhung nach § 558 BGB'), lines.join('\n'))

    const bad = await fetch(`${s.base}/api/rent-history${q}&format=xls`)
    assert.equal(bad.status, 400)
    assert.ok((await errorFrom(bad)).length > 0)
  } finally {
    s.stop()
  }
})
