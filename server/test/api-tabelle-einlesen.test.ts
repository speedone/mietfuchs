// Zählerstände aus einer Tabelle einlesen (#695) über die Routen: Vorschau schreibt nichts, Einlesen nur mit der
// Marke der Vorschau, ein Eintrag im Verlauf mit Rückgängig, das Objekt aus der Auswahl, abgeschlossene Zeiträume
// unberührt, und als Zufallstest: Einlesen gefolgt von Rückgängig lässt den Bestand zeilengleich.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postJson, EXTERNAL, chatRequests, errorFrom, jsonOf, ollamaSlot, putAi, startServer, withEnv, withOllama, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, newest, revert } from '../testing/revert.ts'
import type { Meter, Property, Reading, ReadingImportDecisions, ReadingImportPreview, ReadingListResult, Unit } from '../../shared/types.ts'

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
const formOf = (csv: string | Buffer, fields: Record<string, string> = {}): FormData => {
  const fd = new FormData()
  fd.append('table', new Blob([csv], { type: 'text/csv' }), 'staende.csv')
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return fd
}
const planRaw = (s: Server, csv: string | Buffer, decisions?: ReadingImportDecisions, query = '') =>
  fetch(`${s.base}/api/import/readings/plan${query}`, { method: 'POST', body: formOf(csv, decisions ? { decisions: JSON.stringify(decisions) } : {}) })
const planOf = async (s: Server, csv: string | Buffer, decisions?: ReadingImportDecisions, query = ''): Promise<ReadingImportPreview> => {
  const res = await planRaw(s, csv, decisions, query)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<ReadingImportPreview>(res)
}
const importRaw = (s: Server, csv: string | Buffer, token: string, decisions?: ReadingImportDecisions, query = '') =>
  fetch(`${s.base}/api/import/readings${query}`, { method: 'POST', body: formOf(csv, { token, ...(decisions ? { decisions: JSON.stringify(decisions) } : {}) }) })

const HEAD = 'Zählernummer;Zähler;Wohnung;Datum;Stand\r\n'
async function house(s: Server): Promise<{ unit: Unit, cold: Meter, main: Meter }> {
  const unit = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
  const cold = await s.api<Meter>('/api/meters', jsonPost({ name: 'Kaltwasser', unitId: unit.id, type: 'kaltwasser', unit: 'm³', meterNumber: 'KW-100' }))
  const main = await s.api<Meter>('/api/meters', jsonPost({ name: 'Hauptzähler', unitId: null, type: 'kaltwasser', unit: 'm³' }))
  await s.api('/api/readings', jsonPost({ meterId: cold.id, date: '2024-12-31', value: 100 }))
  return { unit, cold, main }
}
const readingsOf = (s: Server, query = '') => s.api<Reading[]>(`/api/readings${query}`)

test('Vorlage: CSV zum Herunterladen mit Kopfzeile und Beispiel, und sie lässt sich so wieder einlesen', async () => {
  const s = await startServer()
  try {
    const res = await fetch(`${s.base}/api/import/readings/template`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/)
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="zaehlerstaende-vorlage\.csv"/)
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'mit Byte-Order-Mark, damit das Tabellenprogramm die Umlaute liest')
    assert.equal(bytes.toString('utf8').split('\r\n')[0], '﻿Zählernummer;Zähler;Wohnung;Datum;Stand')
    // Ohne passenden Zähler ist die Beispielzeile eine Rückfrage, kein Fehler der Datei.
    const preview = await planOf(s, bytes)
    assert.deepEqual(preview.rows.map((r) => r.status), ['choose'])
  } finally { s.stop() }
})

test('Vorschau schreibt nichts; Einlesen schreibt, was sie zeigt, als einen Schritt im Verlauf mit Rückgängig', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    const csv = `${HEAD}KW-100;;;31.12.2025;1.120,5\r\n;Hauptzähler;;2025-12-31;4567.25\r\nKW-100;;;31.12.2024;100\r\n;Hauptzähler;;31.02.2025;5\r\n`
    const before = await dumpStock(s.dataDir)
    const journalBefore = (await journalOf(s)).length
    const preview = await planOf(s, csv)
    assert.deepEqual(preview.rows.map((r) => r.status), ['new', 'new', 'duplicate', 'rejected'])
    assert.match(preview.rows[3]?.message ?? '', /^Zeile 5: Das Datum „31\.02\.2025“ gibt es nicht\.$/)
    assert.deepEqual(preview.summary, { total: 4, write: 2, unconfirmed: 0, open: 0, ambiguous: 0, skipped: 0, duplicates: 1, rejected: 1 })
    assert.equal(preview.ready, true)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'die Vorschau schreibt nichts')
    assert.equal((await journalOf(s)).length, journalBefore, 'und steht nicht im Verlauf')

    // Ohne Marke und mit fremder Marke wird nichts geschrieben.
    const without = await fetch(`${s.base}/api/import/readings`, { method: 'POST', body: formOf(csv) })
    assert.equal(without.status, 400)
    assert.match(await errorFrom(without), /Vorschau/)
    const foreign = await importRaw(s, csv, 'x'.repeat(64))
    assert.equal(foreign.status, 409)
    assert.equal((await jsonOf<{ preview: ReadingImportPreview }>(foreign)).preview.token, preview.token, 'die Ablehnung trägt die neue Vorschau')
    assert.deepEqual(await dumpStock(s.dataDir), before)

    const done = await importRaw(s, csv, preview.token)
    assert.equal(done.status, 200, await done.clone().text())
    assert.deepEqual(await jsonOf(done), { ok: true, sentence: '2 Zählerstände aus einer Tabelle eingelesen.', written: 2 })
    const stored = await readingsOf(s)
    assert.deepEqual(stored.map((r) => [r.meterId, r.date, r.value]).sort(), [[cold.id, '2024-12-31', 100], [cold.id, '2025-12-31', 1120.5], [main.id, '2025-12-31', 4567.25]].sort())
    // Eine eingelesene Ablesung ist eine gewöhnliche: kein Zählerwechsel, keine Schätzung, kein Hinweis.
    const fresh = stored.find((r) => r.meterId === main.id)
    assert.deepEqual([fresh?.replacement, fresh?.oldEndValue, fresh?.estimated, fresh?.note], [undefined, undefined, undefined, undefined])

    const top = await newest(s)
    assert.equal(top.description, '2 Zählerstände aus einer Tabelle eingelesen')
    assert.equal((await journalOf(s)).length, journalBefore + 1, 'ein Eintrag für alle Zeilen')

    // Dieselbe Datei noch einmal: alles schon da, nichts einzulesen.
    const again = await planOf(s, csv)
    assert.deepEqual(again.rows.map((r) => r.status), ['duplicate', 'duplicate', 'duplicate', 'rejected'])
    assert.equal(again.ready, false)
    const refused = await importRaw(s, csv, again.token)
    assert.equal(refused.status, 400)

    await revert(s, top.id)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'Rückgängig nimmt genau die eingelesenen Ablesungen heraus')
  } finally { s.stop() }
})

test('Der Stand ändert sich zwischen Vorschau und Einlesen: 409 mit neuer Vorschau, nichts geschrieben', async () => {
  const s = await startServer()
  try {
    const { cold } = await house(s)
    const csv = `${HEAD}KW-100;;;31.12.2025;120\r\n`
    const preview = await planOf(s, csv)
    assert.deepEqual(preview.rows.map((r) => r.status), ['new'])
    // Ein anderes Fenster erfasst inzwischen einen höheren Stand davor: Die Zeile wäre jetzt eine Rückfrage.
    await s.api('/api/readings', jsonPost({ meterId: cold.id, date: '2025-06-30', value: 130 }))
    const res = await importRaw(s, csv, preview.token)
    assert.equal(res.status, 409)
    const body = await jsonOf<{ error: string, preview: ReadingImportPreview }>(res)
    assert.match(body.error, /Stand hat sich geändert/)
    assert.deepEqual(body.preview.rows.map((r) => r.status), ['question'])
    assert.equal((await readingsOf(s)).length, 2)
  } finally { s.stop() }
})

test('Rückfragen: Zählerwahl und Bestätigung kommen als Antworten, ohne sie wird die Zeile nicht eingelesen', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    const csv = `${HEAD};Wasseruhr Keller;;31.12.2025;900\r\nKW-100;;;30.06.2025;90\r\nKW-100;;;31.12.2025;120\r\n`
    const first = await planOf(s, csv)
    assert.deepEqual(first.rows.map((r) => r.status), ['choose', 'question', 'new'])
    assert.equal(first.ready, false, 'erst die Zählerwahl')
    const refused = await importRaw(s, csv, first.token)
    assert.equal(refused.status, 400)
    assert.equal((await readingsOf(s)).length, 1)
    const [choice] = first.choices
    assert.ok(choice)
    assert.deepEqual(choice.candidates.sort(), [cold.id, main.id].sort())
    assert.deepEqual(first.meters.map((m) => m.label).sort(), ['Hauptzähler (Haus)', 'Kaltwasser (EG links, Nr. KW-100)'])

    // Zähler gewählt, Rückfrage nicht bestätigt: Die gelbe Zeile bleibt draußen.
    const chosen: ReadingImportDecisions = { meters: { [choice.key]: main.id }, confirmed: [] }
    const second = await planOf(s, csv, chosen)
    assert.deepEqual(second.rows.map((r) => [r.status, r.confirmed]), [['new', undefined], ['question', false], ['new', undefined]])
    assert.deepEqual([second.ready, second.summary.write, second.summary.unconfirmed], [true, 2, 1])
    // Die Marke gilt nur mit denselben Antworten.
    assert.equal((await importRaw(s, csv, second.token)).status, 409)
    assert.equal((await importRaw(s, csv, second.token, { ...chosen, confirmed: [3] })).status, 409)
    const done = await importRaw(s, csv, second.token, chosen)
    assert.equal(done.status, 200, await done.clone().text())
    assert.deepEqual((await readingsOf(s)).map((r) => [r.meterId, r.date, r.value]).sort(), [[cold.id, '2024-12-31', 100], [cold.id, '2025-12-31', 120], [main.id, '2025-12-31', 900]].sort())
  } finally { s.stop() }
})

test('Durchsicht: „123.456“ wird nie still gelesen, eine überzählige Zelle abgelehnt, ein widersprechender Name gefragt', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    // Bestand 100 m³; „123.456“ kann 123,456 oder 123456 sein, und nichts in der Spalte entscheidet es.
    const csv = `${HEAD}KW-100;;;31.07.2025;123.456\r\nKW-100;Hauptzähler;;31.08.2025;130\r\nKW-100;;;30.09.2025;12;34\r\n`
    const first = await planOf(s, csv)
    assert.deepEqual(first.rows.map((r) => [r.status, r.value]), [['ambiguous', undefined], ['question', 130], ['rejected', undefined]])
    assert.deepEqual(first.numberQuestion, { example: '123.456', german: 123456, technical: 123.456, lines: [2], conflict: false })
    assert.match(first.rows[1]?.message ?? '', /Die Zählernummer KW-100 gehört zu „Kaltwasser \(EG links, Nr\. KW-100\)“, die Datei nennt „Hauptzähler“\./)
    assert.match(first.rows[2]?.message ?? '', /^Zeile 4 hat mehr Spalten als die Kopfzeile/)
    assert.equal(first.ready, false)
    assert.equal((await importRaw(s, csv, first.token)).status, 400, 'ohne Antwort zur Schreibweise wird nichts eingelesen')
    assert.equal((await readingsOf(s)).length, 1)

    const decisions: ReadingImportDecisions = { meters: {}, confirmed: [3], numbers: 'technical' }
    const second = await planOf(s, csv, decisions)
    assert.deepEqual(second.rows.map((r) => [r.status, r.value]), [['new', 123.456], ['question', 130], ['rejected', undefined]])
    assert.equal((await importRaw(s, csv, second.token, { ...decisions, numbers: 'german' })).status, 409, 'die Marke gilt nur für die gezeigte Lesart')
    const done = await importRaw(s, csv, second.token, decisions)
    assert.equal(done.status, 200, await done.clone().text())
    assert.deepEqual((await readingsOf(s)).map((r) => [r.meterId, r.date, r.value]).sort(), [[cold.id, '2024-12-31', 100], [cold.id, '2025-07-31', 123.456], [cold.id, '2025-08-31', 130]].sort())
    assert.ok(main.id)
  } finally { s.stop() }
})

test('Objekt aus der Auswahl: Zähler des anderen Objekts kennt die Vorschau nicht, bei mehreren Objekten ist die Angabe Pflicht', async () => {
  const s = await startServer()
  try {
    const { cold } = await house(s)
    const [first] = await s.api<Property[]>('/api/properties')
    assert.ok(first)
    const second = await s.api<Property>('/api/properties', jsonPost({ name: 'Zweites Haus' }))
    const other = await s.api<Meter>(`/api/meters?property=${second.id}`, jsonPost({ name: 'Kaltwasser', unitId: null, type: 'kaltwasser', unit: 'm³', meterNumber: 'KW-100' }))
    const csv = `${HEAD}KW-100;;;31.12.2025;120\r\n`
    const missing = await planRaw(s, csv)
    assert.equal(missing.status, 400)
    assert.match(await errorFrom(missing), /Welches Objekt/)
    assert.deepEqual((await planOf(s, csv, undefined, `?property=${first.id}`)).rows.map((r) => r.meterId), [cold.id])
    const there = await planOf(s, csv, undefined, `?property=${second.id}`)
    assert.deepEqual(there.rows.map((r) => r.meterId), [other.id])
    assert.deepEqual(there.meters.map((m) => m.id), [other.id])
    // Eine Antwort mit dem Zähler des anderen Objekts gilt nicht.
    const named = `${HEAD};Unbekannt;;31.12.2025;5\r\n`
    const key = (await planOf(s, named, undefined, `?property=${second.id}`)).choices[0]?.key ?? assert.fail('keine Wahl')
    const crossed = await planOf(s, named, { meters: { [key]: cold.id }, confirmed: [] }, `?property=${second.id}`)
    assert.deepEqual(crossed.rows.map((r) => r.status), ['choose'])
    const done = await importRaw(s, csv, there.token, undefined, `?property=${second.id}`)
    assert.equal(done.status, 200, await done.clone().text())
    assert.deepEqual((await readingsOf(s, `?property=${second.id}`)).map((r) => r.meterId), [other.id])
    assert.equal((await readingsOf(s, `?property=${first.id}`)).length, 1)
  } finally { s.stop() }
})

test('Abgeschlossener Zeitraum bleibt unberührt: Zeilen darin werden abgelehnt, die übrigen eingelesen', async () => {
  const s = await startServer()
  try {
    const { cold } = await house(s)
    const send = (body: unknown) => fetch(`${s.base}/api/settlement/2025/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    let closed = await send({})
    if (closed.status === 409) closed = await send({ despiteErrors: (await jsonOf<{ errorToken?: string }>(closed)).errorToken })
    assert.equal(closed.status, 201, await closed.clone().text())
    const frozen = JSON.stringify(await s.api('/api/settlement/2025'))
    const csv = `${HEAD}KW-100;;;30.06.2025;110\r\nKW-100;;;31.12.2025;120\r\nKW-100;;;01.01.2026;120\r\n`
    const preview = await planOf(s, csv)
    assert.deepEqual(preview.rows.map((r) => r.status), ['rejected', 'rejected', 'new'])
    assert.match(preview.rows[0]?.message ?? '', /^Zeile 2: Der 30\.06\.2025 liegt im abgeschlossenen Zeitraum 2025; daran ändert das Einlesen nichts\./)
    assert.equal((await importRaw(s, csv, preview.token)).status, 200)
    assert.deepEqual((await readingsOf(s)).map((r) => [r.meterId, r.date]), [[cold.id, '2024-12-31'], [cold.id, '2026-01-01']])
    assert.equal(JSON.stringify(await s.api('/api/settlement/2025')), frozen, 'die abgeschlossene Abrechnung ist unverändert')
  } finally { s.stop() }
})

test('Datei: keine Datei, keine Tabelle, fehlende Spalte, unlesbare Antworten, zu groß: je ein Satz, nie Technik', async () => {
  const s = await startServer()
  try {
    await house(s)
    const sentence = async (res: Response, status: number, pattern: RegExp) => {
      assert.equal(res.status, status, await res.clone().text())
      const text = await errorFrom(res)
      assert.match(text, pattern)
      assert.match(text, /[.!?]$/)
    }
    await sentence(await fetch(`${s.base}/api/import/readings/plan`, { method: 'POST', body: new FormData() }), 400, /Bitte wählen Sie eine CSV-Datei/)
    await sentence(await planRaw(s, Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0])), 400, /keine CSV-Datei/)
    await sentence(await planRaw(s, 'Name;Wert\r\nx;1\r\n'), 400, /fehlt die Spalte „Datum“/)
    await sentence(await fetch(`${s.base}/api/import/readings/plan`, { method: 'POST', body: formOf(`${HEAD}KW-100;;;31.12.2025;1\r\n`, { decisions: '{' }) }), 400, /nicht lesbar/)
    await sentence(await planRaw(s, Buffer.alloc(2 * 1024 * 1024 + 10, 0x61)), 413, /zu groß für eine Tabelle/)
  } finally { s.stop() }
})

// Zufallstest mit festem Startwert: Bestände und Tabellen in vielen Lagen (bekannte und unbekannte Zähler, Doppelte,
// Rückläufe, Zukunft, Unlesbares, Windows-1252, Komma als Trennzeichen), Antworten zufällig. Nach dem Einlesen stehen
// genau die angekündigten Stände im Bestand, und Rückgängig stellt jede Tabelle des Bestands Zeile für Zeile wieder
// her, samt `rowid`.
test('Zufallstest: Einlesen gefolgt von Rückgängig lässt den Bestand zeilengleich', async () => {
  let seed = 695
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const int = (n: number): number => Math.floor(rnd() * n)
  const pick = <T>(list: readonly T[]): T => list[int(list.length)] ?? assert.fail('leere Liste')
  const s = await startServer()
  try {
    const units = [
      await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true })),
      await s.api<Unit>('/api/units', jsonPost({ name: 'OG "Süd"', areaM2: 70, participates: true })),
    ]
    const meters: Meter[] = []
    for (const [i, unit] of [units[0], units[1], undefined, units[0]].entries()) {
      meters.push(await s.api<Meter>('/api/meters', jsonPost({
        name: i === 3 ? 'Strom; Keller' : 'Wasser', unitId: unit?.id ?? null, type: i === 3 ? 'strom' : 'kaltwasser', unit: i === 3 ? 'kWh' : 'm³',
        ...(i % 2 === 0 ? { meterNumber: `N-${i}` } : {}),
      })))
    }
    const unitName = (m: Meter): string => units.find((u) => u.id === m.unitId)?.name ?? ''
    let written = 0
    for (let round = 0; round < 8; round++) {
      // Zwischen den Runden wächst der Bestand, damit Doppelte und Rückläufe gegen ihn vorkommen.
      const m0 = pick(meters)
      await s.api('/api/readings', jsonPost({ meterId: m0.id, date: `20${10 + round}-0${1 + int(9)}-1${int(9)}`, value: int(500) }))
      const comma = round % 3 === 2
      const q = (v: string): string => (/[";,\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
      const lines = ['Zählernummer;Zähler;Wohnung;Datum;Stand']
      for (let i = 0, n = 3 + int(12); i < n; i++) {
        const m = pick(meters)
        const kind = int(10)
        const year = 2010 + int(20)
        const day = kind === 0 ? '31.02.2020' : rnd() < 0.5 ? `${1 + int(28)}.${1 + int(12)}.${year}` : `${year}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
        const value = kind === 1 ? 'viel' : rnd() < 0.5 ? `${int(900)},${int(10)}` : String(int(900))
        const byNumber = m.meterNumber !== undefined && rnd() < 0.6
        const name = kind === 2 ? 'Unbekannt' : m.name
        lines.push([byNumber ? m.meterNumber ?? '' : '', byNumber && rnd() < 0.5 ? '' : name, rnd() < 0.7 ? unitName(m) : '', day, value].map(q).join(';'))
        if (kind === 3) lines.push(lines[lines.length - 1] ?? '')
      }
      const text = (comma ? lines.map((l) => l.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/g, ',').replace(/(\d+),(\d)$/, '"$1,$2"')) : lines).join('\r\n')
      const csv = round % 2 === 1 ? Buffer.from(text, 'latin1') : Buffer.from(`﻿${text}`, 'utf8')

      const before = await dumpStock(s.dataDir)
      const first = await planOf(s, csv)
      const decisions: ReadingImportDecisions = {
        meters: Object.fromEntries(first.choices.map((c) => [c.key, rnd() < 0.3 ? '' : pick(c.candidates)])),
        confirmed: [],
      }
      const second = await planOf(s, csv, decisions)
      decisions.confirmed = second.rows.filter((r) => r.status === 'question' && rnd() < 0.6).map((r) => r.line)
      const last = await planOf(s, csv, decisions)
      assert.equal(last.summary.open, 0, `Runde ${round}: jede Wahl ist beantwortet`)
      assert.deepEqual(await dumpStock(s.dataDir), before, `Runde ${round}: die Vorschau schreibt nichts`)
      const expected = last.rows.filter((r) => r.status === 'new' || (r.status === 'question' && r.confirmed === true))
      assert.equal(last.summary.write, expected.length)
      const countBefore = (await readingsOf(s)).length
      const res = await importRaw(s, csv, last.token, decisions)
      if (!last.ready) {
        assert.equal(res.status, 400, `Runde ${round}`)
        assert.deepEqual(await dumpStock(s.dataDir), before)
        continue
      }
      assert.equal(res.status, 200, `Runde ${round}: ${await res.clone().text()}`)
      const after = await readingsOf(s)
      assert.equal(after.length, countBefore + expected.length, `Runde ${round}`)
      for (const row of expected) {
        assert.ok(after.some((r) => r.meterId === row.meterId && r.date === row.date && r.value === row.value), `Runde ${round}, Zeile ${row.line} fehlt im Bestand`)
      }
      written += expected.length
      await revert(s, (await newest(s)).id)
      assert.deepEqual(await dumpStock(s.dataDir), before, `Runde ${round}: Rückgängig stellt den Bestand zeilengleich wieder her`)
    }
    assert.ok(written > 20, `der Zufallstest hat zu wenig geschrieben (${written})`)
  } finally { s.stop() }
})

// ---------- Ableseliste aus PDF oder Bild per KI (#896) ----------
// Die KI liest nur; die Route schreibt nichts und gibt eine CSV-Datei zurück, die danach denselben Weg geht wie eine
// eigene Tabelle (Vorschau, Einlesen mit Marke, Rückgängig). Der KI-Dienst ist nachgebaut (testing/api.ts).
const listForm = (layout: (string | null)[] | null, images: Blob[] = []): FormData => {
  const fd = new FormData()
  if (layout) fd.append('layout', JSON.stringify(layout))
  images.forEach((b, i) => fd.append('pages', b, `seite-${i + 1}.jpg`))
  return fd
}
const readList = (s: Server, fd: FormData) => fetch(`${s.base}/api/import/readings/read`, { method: 'POST', body: fd })

test('Ableseliste per KI: zwei Seiten, je eine Anfrage; Erfundenes verworfen; danach Vorschau, Einlesen und Rückgängig wie eine Tabelle', async () => {
  await withOllama(async (s, ollama) => {
    const { cold, main } = await house(s)
    const before = await dumpStock(s.dataDir)
    const res = await readList(s, listForm(['Ableseliste Haus A\nKW-100 EG links 31.12.2025 1.120,5', null], [new Blob([Buffer.from('JPEG')], { type: 'image/jpeg' })]))
    assert.equal(res.status, 200, await res.clone().text())
    const list = await jsonOf<ReadingListResult>(res)
    assert.deepEqual([list.pages, list.rows], [2, 2])
    assert.deepEqual(list.dropped, [{ page: 1, text: 'KW-200 31.12.2025 12', reason: 'Der gelesene Stand 999 steht nicht in der gelesenen Zeile.' }])
    const chats = chatRequests(ollama)
    assert.equal(chats.length, 2, 'je Seite eine Anfrage')
    assert.match(JSON.stringify(chats[0]?.body.messages), /TEXT DER LISTE/)
    assert.equal(chats[1]?.body.messages?.at(-1)?.images?.length, 1, 'die zweite Seite geht als Bild')
    assert.deepEqual(await dumpStock(s.dataDir), before, 'das Lesen schreibt nichts')

    const preview = await planOf(s, list.csv)
    assert.deepEqual(preview.rows.map((r) => [r.status, r.meterId, r.value]), [['new', cold.id, 1120.5], ['new', main.id, 4567.25]])
    assert.deepEqual(preview.rows.map((r) => r.sourceText), ['Seite 1: Haus A | KW-100 | EG links | 31.12.2025 | 1.120,5', 'Seite 2: Hauptzähler Haus 31.12.2025 4.567,25'])
    const done = await importRaw(s, list.csv, preview.token)
    assert.equal(done.status, 200, await done.clone().text())
    assert.equal((await readingsOf(s)).length, 3)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'Rückgängig nimmt das Einlesen zurück')
  })
})

test('Ableseliste per KI: Nach dem Stand NT gefragt wird nur mit einem Zähler mit zwei Tarifen (#1023)', async () => {
  await withOllama(async (s, ollama) => {
    await house(s)
    const asked = async () => {
      assert.equal((await readList(s, listForm(['KW-100 31.12.2025 5']))).status, 200)
      return JSON.stringify(chatRequests(ollama).at(-1)?.body)
    }
    assert.ok(!(await asked()).includes('lowValue'))
    assert.equal((await postJson(s, '/api/meters', { propertyId: 'objekt-1', name: 'Strom', unitId: null, type: 'strom', unit: 'kWh', twoTariffs: true })).status, 201)
    assert.ok((await asked()).includes('lowValue'))
  })
})

test('Ableseliste per KI: ungültige Seiten sind ein Satz, ohne die KI zu fragen', async () => {
  await withOllama(async (s, ollama) => {
    const keine = await readList(s, listForm(null))
    assert.equal(keine.status, 400)
    assert.match(await errorFrom(keine), /keine Seite/)
    const svg = await readList(s, listForm(null, [new Blob(['<svg/>'], { type: 'image/svg+xml' })]))
    assert.equal(svg.status, 400)
    assert.equal(chatRequests(ollama).length, 0)
  })
})

// Befund 8 der Durchsicht: Jedes Bild durfte 20 MB haben, 30 Bilder lagen dann mit 600 MB im Arbeitsspeicher.
test('Ableseliste per KI: zusammen zu große Bilder sind ein Satz, bevor etwas gelesen wird', async () => {
  await withOllama(async (s, ollama) => {
    const big = () => new Blob([Buffer.alloc(16 * 1024 * 1024)], { type: 'image/jpeg' })
    const res = await readList(s, listForm(null, [big(), big(), big(), big()]))
    assert.equal(res.status, 413)
    assert.match(await errorFrom(res), /zusammen größer als 60 MB/)
    assert.equal(chatRequests(ollama).length, 0)
  })
})

// Nachprüfung C: Ohne angekündigte Länge (stückweise gesendet) ließ sich die Summe erst nach dem Lesen prüfen.
test('Ableseliste per KI: eine Anfrage ohne Länge wird abgelehnt, bevor etwas gelesen wird', async () => {
  await withOllama(async (s, ollama) => {
    const http = await import('node:http')
    const { status, body } = await new Promise<{ status: number, body: string }>((ok, fail) => {
      const req = http.request(`${s.base}/api/import/readings/read`, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'transfer-encoding': 'chunked' } }, (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => { text += c })
        res.on('end', () => ok({ status: res.statusCode ?? 0, body: text }))
      })
      req.on('error', fail)
      req.write('--x\r\nContent-Disposition: form-data; name="pages"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\nJPEG\r\n--x--\r\n')
      req.end()
    })
    assert.equal(status, 411)
    assert.match(body, /Länge/)
    assert.equal(chatRequests(ollama).length, 0)
  })
})

test('Ableseliste per KI: ohne Bestätigung geht keine Liste an einen externen Dienst', async () => {
  await withEnv({ NKA_AI_TIMEOUT: '2' }, async (s) => {
    await putAi(s, { text: ollamaSlot(EXTERNAL) })
    const started = Date.now()
    const res = await readList(s, listForm(['KW-100 31.12.2025 5']))
    assert.equal(res.status, 502)
    const body = await jsonOf<{ error?: string, reason?: string, service?: string }>(res)
    assert.deepEqual([body.reason, body.service], ['consent', '192.0.2.1:11434'])
    assert.match(body.error ?? '', /bestätigt/)
    assert.ok(Date.now() - started < 1500, 'ohne Bestätigung keine Verbindung')
  })
})
