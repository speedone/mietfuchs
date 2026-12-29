// Invariante zum Einlesen (#1512): zufällige Folgen von Auszügen in allen Formaten, mit Teildateien, Sammlern und Rücknahme, verglichen
// nach einzelnen Zahlungen. Mehr Runden: INV_ROUNDS, anderer Startwert: INV_SEED.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ImportDecision } from '../src/bank/importPlan.ts'
import type { BankReadResult } from '../src/bank/statement.ts'
import {
  applyPlan, centsOf, countOf, emptyStock, lookOf, paymentsIn, planFile, readBy029, readFile, undoImport, withoutReturns, type Booking, type OwnSide, type Source, type StatementFile,
} from '../testing/bankSequences.ts'

// sfc32: Der Zustand hat 128 Bit, die Folge wiederholt sich frühestens nach 2^32 Zahlen. Ein kürzerer Generator prüfte immer dieselben Fälle.
function randomOf(seed: number): (n: number) => number {
  let [a, b, c, d] = [0x9e3779b9 | 0, 0x243f6a88, 0xb7e15162 | 0, seed | 0]
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = ((c << 21) | (c >>> 11)) + t | 0
    return t >>> 0
  }
  for (let i = 0; i < 20; i++) next()
  return (n) => Math.floor((next() / 4294967296) * n)
}

const DAYS = ['2025-06-03', '2025-06-04']
const rounds = (n: number): number => Number(process.env.INV_ROUNDS ?? n)
type Round = { kind: 'mixed' | 'rental'; all: Booking[]; files: StatementFile[]; undoAt: number; undoFirst: boolean }

function randomRound(rnd: (n: number) => number): Round {
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const refs = rnd(2) === 0
  const all = Array.from({ length: 2 + rnd(4) }, (_, id): Booking => {
    const base = { id, day: pick(DAYS), ref: refs ? `B${id}` : null }
    if (rnd(6) === 0) return { ...base, kind: 'batch', parts: [{ cents: 85000, who: 1, purpose: 'Miete' }, { cents: pick([85000, 9000]), who: 2, purpose: pick(['Miete', 'Garage']) }] }
    const kind = pick(['rent', 'return', 'return', 'return', 'payout', 'shop', 'card', 'bare'] as const)
    const purpose = { rent: 'Miete', return: pick(['Miete', 'Miete Juni', 'Ruecklastschrift Miete']), payout: 'Guthaben', shop: 'Einkauf', card: 'Karte 4711', bare: 'Abhebung' }[kind]
    return { ...base, kind, cents: pick([85000, 85000, 9000]), who: pick([1, 1, 2] as const), purpose }
  }).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const count = 3 + rnd(4)
  const files = Array.from({ length: count }, (_, k): StatementFile => {
    const last = k === count - 1
    const source: Source = last ? 'camt.053' : pick(k === 0 ? ['camt.052', 'camt.053', 'camt.053', 'MT940'] : ['camt.052', 'camt.053', 'MT940', 'CSV'])
    const start = !last && rnd(6) === 0 ? rnd(all.length) : 0
    const end = !last && rnd(2) === 0 ? start + 1 + rnd(all.length - start) : all.length
    let items = all.slice(start, end)
    if (source === 'camt.052' && rnd(2) === 0) items = items.filter(() => rnd(2) === 0)
    // Manche Bank ordnet die Umsätze eines Tages bei jedem Abruf anders
    if (rnd(3) === 0) items = items.map((x) => [`${x.day}${rnd(1e6)}`, x] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, x]) => x)
    const whole = start === 0 && end === all.length
    return {
      source, items, opening: 500000 + all.slice(0, start).reduce((sum, x) => sum + centsOf(x), 0), sumOnly: rnd(4) === 0, sha: `Datei ${k}`,
      from: whole && source !== 'CSV' ? '2025-06-02' : items[0]?.day ?? '', to: whole ? '2025-06-10' : items.at(-1)?.day ?? '',
    }
  }).filter((f) => f.items.length > 0)
  return { kind: pick(['rental', 'rental', 'mixed'] as const), all, files, undoAt: rnd(4) === 0 ? 1 + rnd(count - 1) : -1, undoFirst: rnd(2) === 0 }
}

// Liest die Folge ein und beantwortet jede Rückfrage nach dem, was auf dem Konto steht. `wrong`: was danach zu viel dasteht oder fehlt,
// ohne dass gefragt oder gewarnt wurde
function run({ kind, all, files, undoAt, undoFirst }: Round, own: OwnSide, early: number, readAs: (r: BankReadResult) => BankReadResult = (r) => r) {
  let s = emptyStock(kind)
  let hiddenEarly: readonly Booking[] = []
  let asked = 0
  const wrong = new Set<string>()
  const said: unknown[] = []
  const log: string[] = []
  const seenIn = new Map<string, readonly number[]>()
  files.forEach((f, n) => {
    const undone = n === undoAt ? (undoFirst ? s.imports[0] : s.imports.at(-1)) : undefined
    if (undone) {
      s = undoImport(s, undone.id)
      seenIn.delete(undone.id)
    }
    const by029 = n < early && f.source !== 'CSV'
    const read = by029 ? readBy029(readFile(f, own)) : readAs(readFile(f, own))
    const seen = new Set([...seenIn.values()].flat())
    // Auf dem Mischkonto steht nur einzeln, was einen Mieter nennt
    const isPrivate = (x: Booking): boolean => kind === 'mixed' && (x.kind === 'shop' || x.kind === 'card' || x.kind === 'bare'
      || (x.kind === 'batch' && (f.sumOnly || f.source === 'MT940' || f.source === 'CSV')) || (by029 && own !== 'full' && f.source !== 'MT940' && (x.kind === 'return' || x.kind === 'batch')))
    let p = planFile(read, s, [], f.sha, n)
    said.push(p.questions, p.sentence)
    const quiet = p.questions.length === 0 && !p.findings.some((x) => /sieht in dieser Datei anders aus/.test(x.message))
    if (p.questions.length > 0) {
      asked++
      const have = paymentsIn(applyPlan(s, p))
      const given = new Map<string, number>()
      p = planFile(read, s, p.questions.map((q): ImportDecision => {
        if (q.type === 'entry') return { type: 'entry', key: q.key, as: 'private' }
        if (q.type !== 'line') return assert.fail(q.type)
        const look = `${q.bookingDate}|${q.amountCents}|${q.parts > 0 || q.purpose === 'RUECKLASTSCHRIFT' ? '' : q.purpose}`
        const mine = f.items.filter((x) => lookOf(x) === look)
        const there = Math.max(have.get(look) ?? 0, kind === 'mixed' ? mine.filter((x) => seen.has(x.id)).length : 0)
        const extra = Math.max(0, Math.min(q.count, mine.length - there - (given.get(look) ?? 0)))
        given.set(look, (given.get(look) ?? 0) + extra)
        return { type: 'line', key: q.key, separate: extra > 0, extra }
      }), f.sha, n)
    }
    s = applyPlan(s, p, by029 ? 1 : undefined)
    const importId = p.writes.imports.at(-1)?.id
    if (importId) seenIn.set(importId, f.items.map((x) => x.id))
    if (by029) hiddenEarly = [...hiddenEarly, ...f.items.filter(isPrivate)]
    const have = paymentsIn(s)
    log.push(`${n}${by029 ? ' 0.29.0' : ''} ${f.source}${undone ? ' nach Rücknahme' : ''} [${f.items.map((x) => x.id).join(' ')}]: ${[...have].map(([k, c]) => `${k} x${c}`).join('; ')}`)
    if (by029) return
    const truth = countOf(all.map(lookOf))
    for (const [k, c] of have) if (c > (truth.get(k) ?? 0)) wrong.add(`zu viel ${k}`)
    // Was auf dem Mischkonto schon in der Tagessumme steht, holt ein Einlesen nicht hervor; und eine gleich hohe Zahlung desselben
    // Tages kann darin stecken (bekannte Grenze)
    const maybeHidden = (x: Booking): boolean => kind === 'mixed' && (seen.has(x.id) || hiddenEarly.some((h) => h.day === x.day && centsOf(h) === centsOf(x)))
    if (quiet) for (const [k, c] of countOf(f.items.filter((x) => !isPrivate(x) && !maybeHidden(x)).map(lookOf))) if ((have.get(k) ?? 0) < c) wrong.add(`fehlt ${k}`)
  })
  return { wrong, asked, log, said, stored: s.transactions.map(({ reversal: _, ...t }) => t), days: s.days }
}
const tell = (round: number, r: Round, ...logs: readonly string[][]): string => `Runde ${round}, ${r.kind}\n${r.all.map((x) => `${x.id}: ${x.kind} ${lookOf(x)} ${x.ref}`).join('\n')}\n${logs.map((l) => l.join('\n')).join('\n-- Vergleich\n')}`

test('#1512: Mit Bestand aus 0.29.0 steht keine Zahlung öfter da und fehlt keine still, die bei einer Bank mit beiden IBANs richtig dasteht', () => {
  const rnd = randomOf(Number(process.env.INV_SEED ?? 12))
  let asked = 0
  for (let n = 0; n < rounds(900); n++) {
    const r = randomRound(rnd)
    const [own, early] = [rnd(2) === 0 ? 'name' as const : 'none' as const, 1 + rnd(2)]
    const [bare, full] = [run(r, own, early), run(r, 'full', early)]
    asked += bare.asked
    assert.deepEqual([...bare.wrong].filter((w) => !full.wrong.has(w)), [], tell(n, r, bare.log, full.log))
  }
  assert.ok(asked > rounds(900) / 5, String(asked))
})

test('#1512: Ohne Bestand aus 0.29.0 wird mit und ohne Kennzeichen der Rückgabe dasselbe gespeichert und gefragt', () => {
  const rnd = randomOf(Number(process.env.INV_SEED ?? 13))
  for (let n = 0; n < rounds(500); n++) {
    const r = randomRound(rnd)
    const own = (['full', 'full', 'name', 'none'] as const)[rnd(4)] ?? assert.fail()
    const [now, plain] = [run(r, own, 0), run(r, own, 0, withoutReturns)]
    assert.deepEqual([now.stored, now.days, now.said], [plain.stored, plain.days, plain.said], tell(n, r, now.log, plain.log))
  }
})
