// Einen Zählerwechsel zurücknehmen (#1334, shared/meterReplacement.ts): Löschen, Haken entfernen und Datum verschieben
// rechnen den Stand des neuen Zählers nie still gegen den des alten. Je Weg ein Test, dazu Zufallsfolgen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { errorFrom, jsonOf, startServer, type Server } from '../testing/api.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { meterSegments } from '../src/kernel/readings.ts'
import { readReadings, readStock } from '../src/db/read.ts'
import { createEntity, HeatingError, removeEntity, updateEntity } from '../src/db/repository.ts'
import type { Meter, Reading, Unit } from '../../shared/types.ts'

const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const ok = async <T>(res: Promise<Response>): Promise<T> => {
  const r = await res
  assert.ok(r.ok, `${r.status} ${await r.clone().text()}`)
  return jsonOf<T>(r)
}
const refused = async (res: Promise<Response>, text: RegExp): Promise<void> => {
  const r = await res
  assert.equal(r.status, 409, await r.clone().text())
  assert.match(await errorFrom(r), text)
}
type Row = { date: string; value: number; replacement?: true; oldEndValue?: number }
type Stage = { s: Server; id: (date: string) => string; add: (r: Row) => Promise<Reading>; used: () => Promise<number | undefined> }
const withMeter = (rows: Row[], run: (x: Stage) => Promise<void>, more: object = {}) => async () => {
  const s = await startServer()
  try {
    const flat = await ok<Unit>(send(s, 'POST', '/api/units?property=objekt-1', { name: 'EG', areaM2: 50, participates: true }))
    const m = await ok<Meter>(send(s, 'POST', '/api/meters?property=objekt-1', { name: 'Wasser', unitId: flat.id, type: 'kaltwasser', unit: 'm³', ...more }))
    const ids = new Map<string, string>()
    const add = async (r: Row) => {
      const made = await ok<Reading>(send(s, 'POST', '/api/readings', { meterId: m.id, ...r }))
      ids.set(r.date, made.id)
      return made
    }
    for (const r of rows) await add(r)
    const used = async () => (await s.api<{ meterId: string; consumption: number }[]>('/api/consumption/2024?property=objekt-1')).find((x) => x.meterId === m.id)?.consumption
    await run({ s, add, id: (d) => ids.get(d) ?? assert.fail(d), used })
  } finally { await s.stop() }
}
// Das Beispiel aus dem Issue: 2024 sind 300 + 250 = 550 verbraucht
const SWAP: Row = { date: '2024-06-30', value: 0, replacement: true, oldEndValue: 1300 }
const ISSUE: Row[] = [{ date: '2023-12-31', value: 1000 }, SWAP, { date: '2024-12-31', value: 250 }]
// Das neue Gerät hat den alten Stand überholt: Ohne Sperre fiele es niemandem auf
const SILENT: Row[] = [{ date: '2023-12-31', value: 1000 }, SWAP, { date: '2024-12-31', value: 1200 }]
const url = (x: Stage, date: string) => `/api/readings/${x.id(date)}`

test('Löschen: abgelehnt mit Ausweg, solange es davor und danach Ablesungen gibt; vom Ende her geht es', withMeter(ISSUE, async (x) => {
  assert.equal(await x.used(), 550)
  await refused(send(x.s, 'DELETE', url(x, '2024-06-30')), /30\.06\.2024 wurde der Zähler getauscht.*„Bearbeiten“/)
  // Die Stände laufen rückwärts, also wurde getauscht: Auch die ausdrückliche Angabe hilft nicht
  await refused(send(x.s, 'DELETE', `${url(x, '2024-06-30')}?sameDevice=1`), /liefe der Zähler rückwärts/)
  assert.equal(await x.used(), 550)
  await ok(send(x.s, 'DELETE', url(x, '2024-12-31')))
  await ok(send(x.s, 'DELETE', url(x, '2024-06-30')))
}))

test('Löschen eines irrtümlichen Wechsels: geht mit der ausdrücklichen Angabe, dass nicht getauscht wurde', withMeter(SILENT, async (x) => {
  assert.equal(await x.used(), 1500)
  await refused(send(x.s, 'DELETE', url(x, '2024-06-30')), /War der Eintrag ein Versehen/)
  await ok(send(x.s, 'DELETE', `${url(x, '2024-06-30')}?sameDevice=1`))
  assert.equal(await x.used(), 200)
}))

test('Haken entfernen: nur mit der ausdrücklichen Angabe und einem Stand, der zu den Nachbarn passt', withMeter(SILENT, async (x) => {
  const off = { replacement: null, oldEndValue: null }
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { ...off, value: 1100 }), /Ohne den Haken „Zählerwechsel“.*War der Eintrag ein Versehen/)
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { ...off, sameDevice: true }), /liefe rückwärts/)
  assert.equal(await x.used(), 1500)
  const r = await ok<Reading>(send(x.s, 'PUT', url(x, '2024-06-30'), { ...off, value: 1100, sameDevice: true }))
  assert.deepEqual([r.value, r.replacement, 'sameDevice' in r], [1100, undefined, false])
  assert.equal(await x.used(), 200)
}))

test('Haken entfernen ohne spätere Ablesung: Auch der Stand des neuen Geräts selbst zählte sonst gegen den alten', withMeter([{ date: '2023-12-31', value: 1000 }, { ...SWAP, value: 1100 }], async (x) => {
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { replacement: null, oldEndValue: null }), /War der Eintrag ein Versehen/)
}))

test('Haken entfernen, wo der Stand nahtlos weiterlief: ohne Frage, der Verbrauch bleibt', withMeter([{ date: '2023-12-31', value: 1000 }, { date: '2024-06-30', value: 1100, replacement: true, oldEndValue: 1100 }, { date: '2024-12-31', value: 1200 }], async (x) => {
  assert.equal(await x.used(), 200)
  await ok(send(x.s, 'PUT', url(x, '2024-06-30'), { replacement: null, oldEndValue: null }))
  assert.equal(await x.used(), 200)
}))

test('Datum verschieben: nicht über andere Ablesungen hinweg, dazwischen frei; Stände berichtigen geht immer', withMeter(SILENT, async (x) => {
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { date: '2025-01-15' }), /Zwischen dem 30\.06\.2024 und dem 15\.01\.2025 gibt es eine Ablesung \(31\.12\.2024\).*löschen Sie diese Ablesung zuerst/)
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { date: '2023-11-30' }), /31\.12\.2023/)
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { date: '2024-12-31' }), /31\.12\.2024/)
  await ok(send(x.s, 'PUT', url(x, '2024-06-30'), { date: '2024-07-15', oldEndValue: 1310, value: 5 }))
  assert.equal(await x.used(), 310 + 1195)
  // Der genannte Weg: löschen, verschieben, neu eintragen
  await ok(send(x.s, 'DELETE', url(x, '2024-12-31')))
  await ok(send(x.s, 'PUT', url(x, '2024-06-30'), { date: '2025-01-15' }))
}))

test('Stichtagswert am Heizkostenverteiler: falschen Wert ersetzen (neu eintragen, dann löschen), sonst nur mit Angabe', withMeter([], async (x) => {
  for (const [date, end] of [['2022-12-31', 90], ['2023-12-31', 100], ['2024-12-31', 120]] as const) await x.add({ date, value: 0, replacement: true, oldEndValue: end })
  const wrong = url(x, '2023-12-31')
  await refused(send(x.s, 'DELETE', wrong), /auf null gesetzt.*richtigen Stichtagswert für diesen Tag/)
  await x.add({ date: '2023-12-31', value: 0, replacement: true, oldEndValue: 105 })
  await ok(send(x.s, 'DELETE', wrong))
  await refused(send(x.s, 'DELETE', url(x, '2023-12-31')), /auf null gesetzt/)
  await ok(send(x.s, 'DELETE', `${url(x, '2023-12-31')}?sameDevice=1`))
}, { type: 'hkv', unit: 'Einheiten', hcaScale: 'product' }))

// 2024 im neuen Gerät: 0 bis 1.200. Die Ablesung vom 31.03. gehört zum alten.
const ACROSS: Row[] = [{ date: '2023-12-31', value: 1000 }, { date: '2024-03-31', value: 1150 }, SWAP, { date: '2024-12-31', value: 1200 }]
test('Gewöhnliche Ablesung über einen Zählerwechsel geschoben: nur mit der Bestätigung, dass der Stand dort stimmt', withMeter(ACROSS, async (x) => {
  assert.equal(await x.used(), 1500)
  const early = url(x, '2024-03-31')
  // Ohne Frage zählten 1.150 am neuen Gerät; der Verbrauch 2024 bliebe gleich, verteilte sich aber anders auf die Mieter
  await refused(send(x.s, 'PUT', early, { date: '2024-09-30' }), /Zwischen dem 31\.03\.2024 und dem 30\.09\.2024 steht ein Zählerwechsel \(30\.06\.2024\).*zählt danach zum neuen Zähler/)
  // Auch wenn der Wert zugleich geändert wird, am Tag des Wechsels selbst und mit falscher Bestätigung
  await refused(send(x.s, 'PUT', early, { date: '2024-09-30', value: 600 }), /zählt danach zum neuen Zähler/)
  await refused(send(x.s, 'PUT', early, { date: '2024-06-30' }), /30\.06\.2024/)
  await refused(send(x.s, 'PUT', early, { date: '2024-09-30', sameDevice: true }), /zählt danach zum neuen Zähler/)
  // Auf derselben Seite fragt niemand
  await ok(send(x.s, 'PUT', early, { date: '2024-04-15' }))
  const moved = await ok<Reading>(send(x.s, 'PUT', early, { date: '2024-09-30', value: 600, otherDevice: true }))
  assert.deepEqual([moved.date, moved.value, 'otherDevice' in moved], ['2024-09-30', 600, false])
  assert.equal(await x.used(), 1500)
  await refused(send(x.s, 'PUT', early, { date: '2024-03-31' }), /zählt danach zum alten Zähler/)
}))

test('Heizkostenverteiler: Über einen Stichtag geschoben fragt Mietfuchs nach dem Zeitraum, nicht nach einem anderen Zähler', withMeter([{ date: '2024-03-31', value: 40 }, { date: '2024-06-30', value: 0, replacement: true, oldEndValue: 90 }], async (x) => {
  await refused(send(x.s, 'PUT', url(x, '2024-03-31'), { date: '2024-09-30' }), /ein Stichtag, an dem das Gerät auf null gesetzt hat \(30\.06\.2024\)\. Der Stand 40 Einheiten gilt danach für einen anderen Zeitraum/)
  await ok(send(x.s, 'PUT', url(x, '2024-03-31'), { date: '2024-09-30', otherDevice: true }))
}, { type: 'hkv', unit: 'Einheiten', hcaScale: 'product' }))

test('Über die Umstellung auf zwei Tarife geschoben: dasselbe Gerät, also keine Frage nach dem anderen Zähler', withMeter([{ date: '2023-12-31', value: 1000 }, { date: '2024-06-30', value: 1300 }], async (x) => {
  const [m] = await x.s.api<Meter[]>('/api/meters?property=objekt-1')
  await ok(send(x.s, 'PUT', `/api/meters/${m?.id}`, { twoTariffs: true, lastLowValue: 400 }))
  await ok(send(x.s, 'POST', '/api/readings', { meterId: m?.id, date: '2024-12-31', value: 1000, lowValue: 500 }))
  const r = await send(x.s, 'PUT', url(x, '2023-12-31'), { date: '2024-09-30', value: 950, lowValue: 450 })
  assert.doesNotMatch(await r.text(), /anderen Zähler|neuen Zähler/)
}, { type: 'strom', unit: 'kWh' }))

test('Über mehrere Wechsel und zwei am selben Tag: eine Frage, jeder Tag einmal genannt', withMeter(ACROSS, async (x) => {
  await x.add({ date: '2024-06-30', value: 0, replacement: true, oldEndValue: 0 })
  await x.add({ date: '2024-10-31', value: 5, replacement: true, oldEndValue: 800 })
  await refused(send(x.s, 'PUT', url(x, '2024-03-31'), { date: '2024-11-30' }), /stehen Zählerwechsel \(30\.06\.2024, 31\.10\.2024\).*zu einem anderen Zähler/)
}))

test('Zwei echte Wechsel am selben Tag: Einer hält die Grenze nicht für den anderen', withMeter([{ date: '2023-12-31', value: 1000 }, { date: '2024-06-30', value: 2000, replacement: true, oldEndValue: 1300 }, { date: '2024-12-31', value: 250 }], async (x) => {
  const first = url(x, '2024-06-30')
  // Das zweite Gerät hing keinen Tag: 2.000 eingebaut, 2.000 ausgebaut, dann ein drittes ab 0
  await x.add({ date: '2024-06-30', value: 0, replacement: true, oldEndValue: 2000 })
  await refused(send(x.s, 'DELETE', first), /30\.06\.2024 wurde der Zähler getauscht/)
  await refused(send(x.s, 'DELETE', url(x, '2024-06-30')), /30\.06\.2024 wurde der Zähler getauscht/)
}))

test('Ablesung auf einen anderen Zähler umgehängt: Ein Wechsel hinterlässt am alten Zähler dieselbe Lücke wie gelöscht', withMeter(SILENT, async (x) => {
  const other = await ok<Meter>(send(x.s, 'POST', '/api/meters?property=objekt-1', { name: 'Garten', unitId: null, type: 'kaltwasser', unit: 'm³' }))
  await refused(send(x.s, 'PUT', url(x, '2024-06-30'), { meterId: other.id }), /Ohne diese Ablesung/)
  assert.equal(await x.used(), 1500)
  await ok(send(x.s, 'PUT', url(x, '2024-06-30'), { meterId: other.id, sameDevice: true }))
  assert.equal(await x.used(), 200)
}))

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Echte und irrtümliche Wechsel, gelöscht, abgehakt, verschoben. „Nicht getauscht“ sagt der Vermieter nur, wenn es stimmt.
test('Invariante: Solange die Angaben stimmen, ergibt jede Folge den wahren Verbrauch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-invariant-wechsel-'))
  const opened = await openFreshDatabase(dir)
  const seen: Record<string, number> = {}
  try {
    const propertyId = (await opened.read((db) => readStock(db))).properties[0]?.id ?? assert.fail('kein Objekt')
    for (let seed = Number(process.env.INV_FROM ?? 1); seed <= Number(process.env.INV_TO ?? 100); seed++) {
      const r = rng(seed)
      const int = (from: number, to: number) => from + Math.floor(r() * (to - from + 1))
      const days = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2023, 3 * (i + 1), 0)).toISOString().slice(0, 10))
      let total = int(500, 3000)
      const truth = new Map(days.map((d) => [d, total += int(50, 400)]))
      const real = (d: string) => truth.get(d) ?? assert.fail(d)
      // Je Gerät: ab wann es hängt und mit welchem Stand es begann, auch gebraucht mit hohem Stand
      const devices = [{ from: '', start: 0, begin: 0 }]
      const deviceAt = (d: string, before = false) => devices.filter((x) => (before ? x.from < d : x.from <= d)).at(-1) ?? assert.fail(d)
      const shown = (d: string, before = false) => { const x = deviceAt(d, before); return x.begin + real(d) - x.start }
      for (const day of days.slice(1, -1)) if (r() < 0.25) { const now = real(day); devices.push({ from: day, start: now, begin: r() < 0.5 ? 0 : int(0, 4000) }) }
      const swapped = new Set(devices.map((x) => x.from))
      const id = `w${seed}`
      await opened.write((db) => createEntity(db, 'meters', id, { propertyId, name: id, type: 'kaltwasser', unit: 'm³', unitId: null }))
      const log: string[] = []
      const attempt = async (what: string, run: () => Promise<unknown>) => {
        let done = what
        try { await run() } catch (e) {
          if (!(e instanceof HeatingError)) throw e
          done = `${what} abgelehnt`
        }
        log.push(done)
        seen[done] = (seen[done] ?? 0) + 1
        return done === what
      }
      let n = 0
      const enter = (d: string, wrong = false) => opened.write((db) => createEntity(db, 'readings', `${id}-${n++}`, { meterId: id, date: d, value: shown(d),
        ...(swapped.has(d) ? { replacement: true, oldEndValue: shown(d, true) } : wrong ? { replacement: true, oldEndValue: r() < 0.5 ? null : shown(d) } : {}) }))
      // Erst alle echten Wechsel und ein paar Stände, damit jedes Gerät seinen Anfang hat
      for (const d of days) if (swapped.has(d) || r() < 0.5) await enter(d, r() < 0.3)
      for (let step = 0; step < 14; step++) {
        const own = (await opened.read((db) => readReadings(db))).filter((x) => x.meterId === id)
        const free = days.filter((d) => !own.some((o) => o.date === d))
        // Fehlt ein echter Wechsel am Rand, trägt der Vermieter zuerst ihn wieder ein
        const missing = free.find((d) => swapped.has(d))
        const target = own[int(0, own.length - 1)]
        const op = r()
        if (missing !== undefined) await enter(missing)
        else if (target === undefined || (op < 0.25 && free.length > 0)) await enter(free[int(0, free.length - 1)] ?? assert.fail('kein Tag'), r() < 0.3)
        else {
          const isReal = swapped.has(target.date)
          const kind = isReal ? 'echten Wechsel' : target.replacement ? 'irrtümlichen Wechsel' : 'Ablesung'
          const honest = target.replacement && !isReal && r() < 0.6
          if (op < 0.55) await attempt(`${kind} ${honest ? 'mit Angabe ' : ''}löschen`, () => opened.write((db) => removeEntity(db, 'readings', target.id, undefined, honest ? { sameDevice: true } : {})))
          else if (op < 0.8 && target.replacement && own.length > 1) await attempt(`${kind} ${honest ? 'mit Angabe ' : ''}abhaken`, () => opened.write((db) => updateEntity(db, 'readings', target.id, { replacement: null, oldEndValue: null, ...(honest ? { sameDevice: true } : {}) })))
          else if (target.replacement) {
            // Verschoben und, wo es ging, wieder zurück: Geprüft ist nur, dass es nicht über Ablesungen hinweg geht
            const day = days[int(0, days.length - 1)] ?? assert.fail('kein Tag')
            const passed = own.some((o) => o.id !== target.id && o.date >= (day < target.date ? day : target.date) && o.date <= (day > target.date ? day : target.date))
            const moved = await attempt('verschieben', () => opened.write((db) => updateEntity(db, 'readings', target.id, { date: day })))
            assert.equal(moved, !passed || day === target.date, `Startwert ${seed}: ${log.join(', ')}`)
            if (moved) await opened.write((db) => updateEntity(db, 'readings', target.id, { date: target.date }))
          } else if (free.length > 0) {
            // Eine gewöhnliche Ablesung bekommt einen anderen Tag, mit dem Stand von dort; bestätigt oder nicht
            const day = free[int(0, free.length - 1)] ?? assert.fail('kein Tag')
            const [from, to] = day < target.date ? [day, target.date] : [target.date, day]
            const across = own.some((o) => o.replacement === true && o.date >= from && o.date <= to)
            const said = r() < 0.4
            const wrongValue = !said && r() < 0.5
            const moved = await attempt(`Ablesung ${across ? 'über einen Wechsel' : 'davor oder danach'} schieben${said ? ' mit Bestätigung' : ''}`, () => opened.write((db) => updateEntity(db, 'readings', target.id, { date: day, ...(wrongValue ? {} : { value: shown(day) }), ...(said ? { otherDevice: true } : {}) })))
            assert.equal(moved, !across || said, `Startwert ${seed}: ${log.join(', ')}`)
            if (moved && wrongValue) await opened.write((db) => updateEntity(db, 'readings', target.id, { date: target.date }))
          }
        }
        const list = (await opened.read((db) => readReadings(db))).filter((x) => x.meterId === id)
        for (const s of meterSegments(list).segments) {
          assert.ok(Math.abs(s.delta - (real(s.to) - real(s.from))) < 1e-6, `Startwert ${seed}: ${log.join(', ')}; ${s.from} bis ${s.to}: ${s.delta} statt ${real(s.to) - real(s.from)}; ${JSON.stringify(list.map((x) => [x.date, x.value, x.replacement, x.oldEndValue]))}`)
        }
      }
      await opened.write((db) => removeEntity(db, 'meters', id))
    }
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  for (const what of ['echten Wechsel löschen abgelehnt', 'echten Wechsel abhaken abgelehnt', 'irrtümlichen Wechsel mit Angabe löschen', 'irrtümlichen Wechsel mit Angabe abhaken', 'verschieben', 'verschieben abgelehnt', 'Ablesung über einen Wechsel schieben abgelehnt', 'Ablesung über einen Wechsel schieben mit Bestätigung', 'Ablesung davor oder danach schieben']) {
    assert.ok((seen[what] ?? 0) > 5 || process.env.INV_TO, `${what} kam nur ${seen[what] ?? 0}-mal vor: ${JSON.stringify(seen)}`)
  }
})
