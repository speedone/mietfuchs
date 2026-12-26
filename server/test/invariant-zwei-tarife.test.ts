// Zwei Tarife (#1023): Zufällige Folgen von Eingaben an einem Zähler (nachtragen, ändern, löschen, umstellen, NT nachtragen,
// wechseln) ergeben den wahren Verbrauch oder eine Ablehnung. Vor der Umstellung ist „wahr“, was der Vermieter abgelesen hat
// (nur HT); dass NT dort fehlt, muss die Abrechnung sagen. Einen echten Zählerwechsel
// zurückzunehmen prüft api-zaehlerwechsel-loeschen.test.ts (#1334).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { calendarPeriod } from '../../shared/period.ts'
import { isTariffSwitch, standKind, switchAfter, tariffStart, tariffSum } from '../../shared/tariffs.ts'
import type { Meter } from '../../shared/types.ts'
import { computeSettlement } from '../src/calc.ts'
import { meterSegments } from '../src/kernel/readings.ts'
import { readReadings, readStock } from '../src/db/read.ts'
import { createEntity, createReading, HeatingError, removeEntity, updateEntity } from '../src/db/repository.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const DAYS = ['2023-12-31', '2024-03-31', '2024-06-30', '2024-12-31', '2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30']

test('Invariante: Jede Folge von Eingaben ergibt den wahren Verbrauch oder eine Ablehnung, fehlendes NT steht als Warnung da', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-invariant-tarife-'))
  const opened = await openFreshDatabase(dir)
  const seen: Record<string, number> = {}
  const count = (what: string) => { seen[what] = (seen[what] ?? 0) + 1 }
  try {
    const propertyId = (await opened.read((db) => readStock(db))).properties[0]?.id ?? assert.fail('kein Objekt')
    for (let seed = Number(process.env.INV_FROM ?? 1); seed <= Number(process.env.INV_TO ?? 80); seed++) {
      const r = rng(seed)
      const int = (from: number, to: number) => from + Math.floor(r() * (to - from + 1))
      const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] ?? assert.fail('leere Liste')
      // Die Wahrheit: `sums` heißt, der Vermieter hat vor dem Umstellen die Summe abgelesen, sonst nur HT
      const sums = r() < 0.4
      const truth = new Map<string, { high: number; low: number }>()
      let [high, low] = [int(1000, 9000), int(1000, 9000)]
      for (const day of DAYS) { high += int(100, 900); low += int(100, 900); truth.set(day, { high, low }) }
      const real = (day: string) => truth.get(day) ?? assert.fail(day)
      // Getauschte Zähler: Ab dem Tag des Wechsels zeigt das neue Gerät, was seither durchlief, dazu seinen Anfangsstand
      const swaps: string[] = []
      const shown = (day: string, since: readonly string[]) => {
        const last = [...since].sort().filter((d) => d <= day).at(-1)
        if (last === undefined) return real(day)
        return { high: real(day).high - real(last).high + 7, low: real(day).low - real(last).low + 3 }
      }
      const at = (day: string) => shown(day, swaps)
      const oneOf = (x: { high: number; low: number }) => (sums ? tariffSum(x.high, x.low) : x.high)
      const oneValue = (day: string) => oneOf(at(day))
      const bothValues = (day: string) => ({ value: tariffSum(at(day).high, at(day).low), lowValue: at(day).low })
      const id = `m${seed}`
      await opened.write((db) => createEntity(db, 'meters', id, { propertyId, name: 'Strom', type: 'strom', unit: 'kWh', unitId: null }))
      let n = 0
      const log: string[] = []
      const attempt = async (what: string, run: () => Promise<unknown>): Promise<boolean> => {
        try {
          await run()
          log.push(what)
          count(what)
          return true
        } catch (e) {
          if (!(e instanceof HeatingError)) throw e
          log.push(`${what} abgelehnt`)
          count(`${what} abgelehnt`)
          return false
        }
      }
      const add = (body: object) => opened.write((db) => createReading(db, `${id}-r${n++}`, { meterId: id, ...body }))
      for (let step = 0; step < 14; step++) {
        const stock = await opened.read((db) => readStock(db))
        const meter: Pick<Meter, 'twoTariffs'> = stock.meters.find((m) => m.id === id) ?? assert.fail('Zähler fehlt')
        const own = (await opened.read((db) => readReadings(db))).filter((x) => x.meterId === id)
        const free = DAYS.filter((d) => !own.some((o) => o.date === d))
        // Zuerst zwei, drei Ablesungen und die Umstellung, dann alles durcheinander
        const op = step < 2 ? 0 : step === 3 ? 0.8 : r()
        const next = DAYS.find((d) => own.every((o) => o.date < d))
        if ((step > 3 ? op < 0.07 : step === 3 && r() < 0.3) && next !== undefined && own.length > 0) {
          const old = shown(next, swaps)
          const two = meter.twoTariffs === true
          swaps.push(next)
          assert.ok(await attempt(two ? 'Zähler getauscht' : 'gegen zwei Tarife getauscht', () => add({ date: next, ...bothValues(next), replacement: true,
            ...(two ? { oldEndValue: tariffSum(old.high, old.low), oldEndLowValue: old.low } : { oldEndValue: oneOf(old), newTwoTariffs: true }) })), log.join(', '))
        } else if (op < 0.4 && free.length > 0) {
          const day = pick(free)
          const kind = standKind(meter, day, own).kind
          const typed = r()
          // Meist, was das Feld verlangt; sonst ein Stand zu viel oder zu wenig, oder ein Zählerwechsel, den es nicht gab
          if (typed < 0.7) assert.ok(await attempt('eintragen', () => add({ date: day, ...(kind === 'both' ? bothValues(day) : { value: oneValue(day) }) })), log.join(', '))
          else if (typed < 0.8) await attempt('ein Stand', () => add({ date: day, value: kind === 'both' && r() < 0.5 ? at(day).high : oneValue(day) }))
          else if (typed < 0.9) await attempt('zwei Stände', () => add({ date: day, ...bothValues(day) }))
          else await attempt('Wechsel mit einem Endstand', () => add({ date: day, ...bothValues(day), replacement: true, oldEndValue: oneValue(day), newTwoTariffs: true }))
        } else if (op < 0.55 && own.length > 0) {
          const target = (r() < 0.4 ? tariffStart(own) : null) ?? pick(own)
          // Ein echter Wechsel ist nur am Rand löschbar (#1334); dann verlöre die Folge hier ihre Wahrheit
          if (swaps.includes(target.date)) {
            if (own.some((o) => o.date < target.date) && own.some((o) => o.date > target.date)) assert.equal(await attempt('Wechsel löschen', () => opened.write((db) => removeEntity(db, 'readings', target.id))), false, log.join(', '))
            continue
          }
          await attempt('löschen', () => opened.write((db) => removeEntity(db, 'readings', target.id)))
        } else if (op < 0.75 && own.length > 0) {
          const target = (r() < 0.4 ? tariffStart(own) : null) ?? pick(own)
          if (swaps.includes(target.date)) continue
          const change = r()
          if (change < 0.25) await attempt('Hinweis ändern', () => opened.write((db) => updateEntity(db, 'readings', target.id, { note: 'x' })))
          else if (change < 0.45) await attempt('Wechsel abhaken', () => opened.write((db) => updateEntity(db, 'readings', target.id, { replacement: null, oldEndValue: null, sameDevice: true })))
          else if (change < 0.6 && target.lowValue !== undefined) await attempt('NT leeren', () => opened.write((db) => updateEntity(db, 'readings', target.id, { value: at(target.date).high, lowValue: null })))
          else if (free.length > 0) {
            const day = pick(free)
            const stand = target.lowValue !== undefined ? bothValues(day) : { value: oneValue(day) }
            await attempt('Datum ändern', () => opened.write((db) => updateEntity(db, 'readings', target.id, { date: day, ...stand, ...(target.lowValue === undefined ? { valueIsSum: true } : {}), ...(target.replacement ? { oldEndValue: oneValue(day) } : {}) })))
          }
        } else if (op < 0.85 && meter.twoTariffs !== true) {
          const last = own.map((o) => o.date).sort().at(-1)
          const body = last === undefined ? {} : sums ? { readingsAreSum: true } : { lastLowValue: at(last).low }
          assert.ok(await attempt('umstellen', () => opened.write((db) => updateEntity(db, 'meters', id, { twoTariffs: true, ...body }))), log.join(', '))
        } else if (own.length > 0) {
          // NT nachtragen: an der letzten Ablesung vor der Umstellung geht es, an jeder früheren nicht
          const single = own.filter((o) => o.lowValue === undefined)
          if (single.length === 0) continue
          const target = pick(single)
          const possible = switchAfter(target, own.filter((o) => o.id !== target.id)) !== null
          const done = await attempt('NT nachtragen', () => opened.write((db) => updateEntity(db, 'readings', target.id, bothValues(target.date))))
          if (possible) { count('Umstellung vorgerückt'); assert.ok(done, log.join(', ')) }
        }

        // Der Bestand nach dem Schritt
        const now = await opened.read((db) => readStock(db))
        const list = now.readings.filter((x) => x.meterId === id).sort((a, b) => (a.date < b.date ? -1 : 1))
        const trace = `Startwert ${seed}: ${log.join(', ')}`
        const start = tariffStart(list)
        const highUntil = !sums && start !== null ? start.date : ''
        const reverted = !sums && now.meters.find((m) => m.id === id)?.twoTariffs !== true
        for (const s of meterSegments(list).segments) {
          const [from, to] = [real(s.from), real(s.to)]
          const expected = reverted || s.to <= highUntil ? to.high - from.high : to.high + to.low - from.high - from.low
          assert.ok(Math.abs(s.delta - expected) < 1e-6, `${trace}; ${s.from} bis ${s.to}: ${s.delta} statt ${expected}; ${JSON.stringify(list.map((x) => [x.date, x.value, x.lowValue, x.oldEndValue, x.oldEndLowValue]))}`)
        }
        const settled = computeSettlement(snapshotOf({
          units: [{ id: 'a', name: 'a', areaM2: 50, participates: true }], tenancies: [{ id: 't', unitId: 'a', tenantName: 't', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }],
          costItems: [{ id: 's', period: calendarPeriod(2025), category: 'Allgemeinstrom', description: 'Strom', amountCents: 10000, key: 'meter', meterType: 'strom' }],
          meters: [{ id, unitId: 'a', type: 'strom', name: 'Strom', twoTariffs: true }], readings: list, payments: [], closedSettlements: [],
        }, 2025), { asOf: '2026-12-31' })
        const missing = start !== null && isTariffSwitch(start) && highUntil >= '2025-01-01' && list.some((x) => x.date < highUntil && x.date < '2025-12-31')
        assert.equal(settled.notices.some((x) => x.code === 'meter.tariffs-mixed'), missing, trace)
        if (missing) count('Warnung')
      }
      await opened.write((db) => removeEntity(db, 'meters', id))
    }
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  for (const what of ['eintragen', 'ein Stand abgelehnt', 'zwei Stände abgelehnt', 'löschen', 'löschen abgelehnt', 'Wechsel löschen abgelehnt', 'umstellen', 'Zähler getauscht', 'gegen zwei Tarife getauscht', 'Umstellung vorgerückt', 'NT nachtragen abgelehnt', 'Wechsel abhaken abgelehnt', 'Datum ändern', 'Datum ändern abgelehnt', 'Warnung']) {
    assert.ok((seen[what] ?? 0) > 1 || process.env.INV_TO, `${what} kam nur ${seen[what] ?? 0}-mal vor: ${JSON.stringify(seen)}`)
  }
})
