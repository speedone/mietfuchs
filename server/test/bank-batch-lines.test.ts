// #1570: Eine Bank zeigt denselben Vorgang im einen Format als Sammelbuchung mit Posten, im anderen als einzelne Zeilen. Beides ist
// dasselbe Geld. Die Auszüge sind erfunden und als Leseergebnis gebaut.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planBankImport, type ImportDecision, type ImportPlan } from '../src/bank/importPlan.ts'
import { coverageOf } from '../src/bank/coverage.ts'
import type { BankAccount, BankStock } from '../src/bank/model.ts'
import { fingerprintOf, type BankEntry, type BankStatement } from '../src/bank/statement.ts'
import { makeDice } from '../../shared/testing/random.ts'

const OWN = 'DE89370400440532013000'
const [ERIKA, OTTO, SHOP] = ['DE02120300000000202051', 'DE02500105170137075030', 'DE75512108001245126199']
const DAY = '2025-06-05'
type Format = BankStatement['format']

function entry(amountCents: number, iban: string | null, name: string | null, over: Partial<BankEntry> = {}): BankEntry {
  const base = {
    bookingDate: DAY, valueDate: DAY, amountCents, counterpartyName: name, counterpartyIban: iban, ultimatePartyName: null,
    purpose: `Miete Juni ${name ?? ''}`, bankReference: null, endToEndId: null, reversal: amountCents < 0, bookingDateEstimated: false, batch: null, ...over,
  }
  return { ...base, fingerprint: fingerprintOf(base) }
}
const net = (entries: readonly BankEntry[]): number => entries.reduce((a, e) => a + e.amountCents, 0)
const asBatch = (entries: readonly BankEntry[]): BankEntry[] => entries.map((e, i) => ({ ...e, batch: { reference: 'SAMMEL', part: i + 1, parts: entries.length, totalCents: net(entries) } }))
// Ein Auszug vom 01. bis 15.06.; `whole: false`: ein Tagesbericht ohne Salden, der den Tag vielleicht nur zum Teil zeigt
function statement(format: Format, entries: BankEntry[], over: Partial<BankStatement> = {}): BankStatement {
  const balances = format === 'csv' || format === 'camt.052' ? { openingBalanceCents: null, closingBalanceCents: null } : { openingBalanceCents: 100000, closingBalanceCents: 100000 + net(entries) }
  return { format, statementId: format, accountIban: OWN, accountOtherId: null, createdAt: null, fromWholeDay: true, fromDate: '2025-06-01', toDate: '2025-06-15', entries, ...balances,
    ...(format === 'csv' ? { createdAt: '2025-07-20', fromDate: null, toDate: null } : {}), ...over }
}
const account = (kind: BankAccount['kind']): BankAccount => ({ id: 'konto', iban: OWN, otherId: null, label: 'Konto', kind, rentalConfirmedAt: kind === 'rental' ? '2025-01-01T00:00:00Z' : null })
const empty = (kind: BankAccount['kind'] = 'rental'): BankStock => ({ accounts: [account(kind)], imports: [], days: [], transactions: [], links: [], payers: [], tenancyIbans: [{ tenancyId: 't1', iban: ERIKA }, { tenancyId: 't2', iban: OTTO }], ownIbans: [] })
let ids = 0
const plan = (stock: BankStock, sha: string, statements: BankStatement[], decisions: ImportDecision[] = []): ImportPlan =>
  planBankImport({ statements, problems: [], pendingSkipped: 0 }, stock, decisions, { sha256: sha, name: `${sha}.xml` }, () => `id-${++ids}`, '2025-08-01T08:00:00Z')
const apply = (s: BankStock, p: ImportPlan): BankStock => ({
  ...s, imports: [...s.imports, ...p.writes.imports], days: [...s.days, ...p.writes.days], transactions: [...s.transactions, ...p.writes.transactions],
  openLines: [...(s.openLines ?? []).filter((o) => !p.writes.openLines.removeIds.includes(o.id)), ...p.writes.openLines.add],
})
type LineQuestion = Extract<ImportPlan['questions'][number], { type: 'line' }>
const asked = (p: ImportPlan): LineQuestion[] => p.questions.filter((q) => q.type === 'line')
const amounts = (s: BankStock): number[] => s.transactions.map((t) => t.amountCents).sort((a, b) => a - b)
// Der Vermieter sieht auf seinem Konto zwei über `cents` und sonst jede einmal
const twoOf = (p: ImportPlan, cents: number): ImportDecision[] => asked(p).map((q) => ({ type: 'line', key: q.key, separate: q.amountCents === cents, extra: q.amountCents === cents ? 1 : 0 }))

const [a, b] = [entry(85300, ERIKA, 'Erika Beispiel'), entry(85000, OTTO, 'Otto Muster')]
const credits = [a, b], returns = [entry(-85300, ERIKA, 'Erika Beispiel'), entry(-85000, OTTO, 'Otto Muster')]
const KINDS = ['rental', 'mixed'] as const
const TABLES = ['mt940', 'csv'] as const

test('#1570 Sammelbuchung mit Posten und dieselben Posten einzeln: bekannt, in beiden Reihenfolgen, Eingang und Rückgabe', () => {
  for (const kind of KINDS) for (const table of TABLES) for (const list of [credits, returns]) for (const first of ['batch', 'single'] as const) {
    const files = [statement('camt.053', asBatch(list)), statement(table, list)]
    const [one, two] = first === 'batch' ? files : files.reverse()
    assert.ok(one && two)
    const label = `${kind} ${table} ${first} ${list[0]?.amountCents}`
    const s = apply(empty(kind), plan(empty(kind), 'eins', [one]))
    const p = plan(s, 'zwei', [two])
    assert.deepEqual([p.questions, p.writes.days, p.writes.transactions, p.findings], [[], [], [], []], label)
    assert.deepEqual(amounts(apply(s, p)), list.map((e) => e.amountCents).sort((x, y) => x - y), label)
    // Auch in einer Datei, und noch einmal eingelesen
    const both = plan(empty(kind), 'beide', [one, two])
    assert.deepEqual([both.questions, both.writes.transactions.length], [[], 2], label)
    assert.deepEqual(plan(apply(empty(kind), both), 'beide', [one, two]).writes.transactions, [], label)
  }
})

test('#1570 eine wirklich zweite, gleich hohe Zahlung neben dem Sammler ist eine Frage und nennt die gespeicherte', () => {
  for (const kind of KINDS) for (const table of TABLES) for (const list of [credits, returns]) {
    const [e] = list
    assert.ok(e)
    const s = apply(empty(kind), plan(empty(kind), 'eins', [statement('camt.053', asBatch(list))]))
    const file = [statement(table, [...list, e])]
    const p = plan(s, 'zwei', file)
    // Genau wie neben zwei einzelnen Umsätzen
    const single = apply(empty(kind), plan(empty(kind), 'eins', [statement('camt.053', list)]))
    const looks = (x: ImportPlan) => asked(x).map((q) => [q.amountCents, q.count, q.counted])
    assert.deepEqual(looks(p), looks(plan(single, 'zwei', file)), `${kind} ${table}`)
    assert.ok(looks(p).some(([cents]) => cents === e.amountCents))
    assert.match(asked(p)[0]?.other?.place ?? '', /eins\.xml.*Posten der Sammelbuchung über -?1\.703,00 €/)
    const after = apply(s, plan(s, 'zwei', file, twoOf(p, e.amountCents)))
    assert.equal(after.transactions.length, 3)
    assert.deepEqual(plan(after, 'zwei', file).writes.transactions, [])
    // Umgekehrt: der Sammler neben einer weiteren Zeile
    const t = apply(empty(kind), plan(empty(kind), 'eins', [statement(table, list)]))
    const q = plan(t, 'zwei', [statement('camt.053', [...asBatch(list), e])])
    assert.ok(asked(q).some((x) => x.amountCents === e.amountCents && x.counted === 1), `${kind} ${table} umgekehrt`)
    assert.equal(apply(t, plan(t, 'zwei', [statement('camt.053', [...asBatch(list), e])], twoOf(q, e.amountCents))).transactions.length, 3)
  }
})

test('#1570 ergeben die Zeilen den Sammler nicht genau, wird gefragt, auch nach dem Posten, der passt', () => {
  for (const table of TABLES) {
    const s = apply(empty(), plan(empty(), 'eins', [statement('camt.053', asBatch(credits))]))
    const other = entry(70000, OTTO, 'Otto Muster')
    const p = plan(s, 'zwei', [statement(table, [a, other])])
    assert.deepEqual(asked(p).map((q) => q.amountCents).sort(), [70000, 85300], table)
    assert.ok(asked(p).find((q) => q.amountCents === 85300)?.other?.place.includes('Sammelbuchung'))
    // Umgekehrt: Einer der Posten steht schon da, nur der andere kann dazukommen
    const t = apply(empty(), plan(empty(), 'eins', [statement(table, [a])]))
    const file = [statement('camt.053', asBatch(credits))]
    const q = plan(t, 'zwei', file)
    assert.deepEqual(asked(q).map((x) => [x.amountCents, x.counted]).sort(), [[85000, 0], [85300, 1]], table)
    const after = apply(t, plan(t, 'zwei', file, asked(q).map((x) => ({ type: 'line', key: x.key, separate: x.amountCents === 85000 }))))
    assert.deepEqual(amounts(after), [85000, 85300])
    // Der einzeln übernommene Posten gehört zu keinem Sammler mehr, sonst stimmte die Tagessumme nicht
    assert.deepEqual(after.transactions.map((x) => x.batchTotalCents), [null, null])
    const again = plan(after, 'zwei', file)
    assert.deepEqual([again.questions, again.writes.transactions], [[], []], table)
  }
})

test('#1570 zeigt keine der beiden Dateien sicher den ganzen Tag, ist jeder Posten eine Frage mit der gespeicherten Zahlung', () => {
  const page = (format: Format, list: BankEntry[]) => statement(format, list, { fromDate: null, toDate: null, openingBalanceCents: null, closingBalanceCents: null })
  const s = apply(empty(), plan(empty(), 'eins', [page('camt.053', asBatch(credits))]))
  const p = plan(s, 'zwei', [page('mt940', credits)])
  assert.deepEqual(asked(p).map((q) => [q.amountCents, q.counted, q.other?.counterpartyName]), [[85300, 1, 'Erika Beispiel'], [85000, 1, 'Otto Muster']])
})

test('#1570 Mischkonto: Ein privater Posten des Sammlers steht nur in der Tagessumme und ist ebenso bekannt', () => {
  const list = [a, entry(-4000, SHOP, 'Laden', { reversal: false, purpose: 'Einkauf' })]
  const back = [entry(-85300, ERIKA, 'Erika Beispiel'), entry(-4000, SHOP, 'Laden', { reversal: false, purpose: 'Einkauf' })]
  for (const table of TABLES) for (const swap of [false, true]) {
    const files = [statement('camt.053', asBatch(back)), statement(table, back)]
    const [one, two] = swap ? files.reverse() : files
    assert.ok(one && two && list.length === 2)
    const s = apply(empty('mixed'), plan(empty('mixed'), 'eins', [one]))
    const p = plan(s, 'zwei', [two])
    assert.deepEqual([p.questions, p.writes.transactions, p.findings], [[], [], []], `${table} ${swap}`)
  }
  // Ein ganz privater Sammler
  const shop = [-4000, -3000].map((c) => entry(c, SHOP, 'Laden', { reversal: false, purpose: `Einkauf ${c}` }))
  for (const files of [[statement('camt.053', asBatch(shop)), statement('mt940', shop)], [statement('mt940', shop), statement('camt.053', asBatch(shop))]]) {
    const [one, two] = files
    assert.ok(one && two)
    const s = apply(empty('mixed'), plan(empty('mixed'), 'eins', [one]))
    assert.deepEqual([plan(s, 'zwei', [two]).questions, plan(s, 'zwei', [two]).findings], [[], []])
  }
})

test('#1570 nennt eine Datei vom Sammler nur die Summe: bei gleichen Salden bekannt, sonst nennt die Frage sie', () => {
  const total = (c: number) => entry(c, null, null, { purpose: 'Sammler 2 Posten' })
  for (const list of [credits, returns]) for (const swap of [false, true]) {
    const sum = total(net(list))
    const files = [statement('mt940', [sum]), statement('camt.053', list)]
    const [one, two] = swap ? files.reverse() : files
    assert.ok(one && two)
    const s = apply(empty(), plan(empty(), 'eins', [one]))
    const p = plan(s, 'zwei', [two])
    assert.deepEqual([p.questions, p.writes.transactions, p.findings], [[], [], []])
    // Eine CSV-Datei nennt keine Salden
    const csv = [statement('mt940', [sum]), statement('csv', list)]
    const [x, y] = swap ? csv.reverse() : csv
    assert.ok(x && y)
    const t = apply(empty(), plan(empty(), 'eins', [x]))
    const q = asked(plan(t, 'zwei', [y]))
    assert.equal(q.length, swap ? 1 : 2)
    for (const one of q) assert.deepEqual(one.others?.map((o) => o.amountCents), swap ? list.map((e) => e.amountCents) : [net(list)])
  }
})

test('#1570 wer trotzdem „Ja“ sagt, sieht am Konto, dass die Salden dem widersprechen', () => {
  const s = apply(empty(), plan(empty(), 'eins', [statement('camt.053', asBatch(credits))]))
  assert.deepEqual(coverageOf(s.imports, s.days, new Set(), s.transactions), { from: '2025-06-01', to: '2025-06-15' })
  // Wie nach einem „Ja“: Der zweite Auszug desselben Zeitraums mit denselben Salden hat dieselben Umsätze noch einmal gebracht
  const other = apply(empty(), plan(empty(), 'zwei', [statement('mt940', credits)]))
  const said = coverageOf([...s.imports, ...other.imports], [...s.days, ...other.days], new Set(), [...s.transactions, ...other.transactions])
  assert.ok(said && 'unbalanced' in said, JSON.stringify(said))
  assert.equal(said.unbalanced.differenceCents, 170300)
})

test('#1570 dasselbe mit einer CSV-Datei, sobald ein späterer Auszug da ist', () => {
  const s = apply(empty(), plan(empty(), 'eins', [statement('camt.053', asBatch(credits))]))
  const later = statement('camt.053', [entry(1000, SHOP, 'x', { bookingDate: '2025-06-25' })], { fromDate: '2025-06-16', toDate: '2025-06-30', openingBalanceCents: 270300, closingBalanceCents: 271300 })
  const next = apply(s, plan(s, 'später', [later]))
  const csv = apply(empty(), plan(empty(), 'umsaetze', [statement('csv', credits)]))
  const withThe = (t: BankStock) => coverageOf([...next.imports, ...t.imports], [...next.days, ...t.days], new Set(), [...next.transactions, ...t.transactions])
  assert.deepEqual(withThe(empty()), { from: '2025-06-01', to: '2025-06-30' })
  const said = withThe(csv)
  assert.ok(said && 'unbalanced' in said, JSON.stringify(said))
  assert.equal(said.unbalanced.differenceCents, 170300)
})

test('#1570 Mischkonto: Nennt erst eine spätere Datei die IBAN des Mieters, sagt sie, dass seine Rückgabe fehlt', () => {
  for (const batch of [false, true]) {
    const bare = [entry(-85300, null, null), ...(batch ? [entry(-85000, null, null)] : [])]
    const full = returns.slice(0, bare.length)
    const s = apply(empty('mixed'), plan(empty('mixed'), 'eins', [statement('mt940', bare)]))
    assert.equal(s.transactions.length, 0)
    const p = plan(s, 'zwei', [statement('camt.053', batch ? asBatch(full) : full)])
    assert.deepEqual([p.questions, p.writes.transactions], [[], []])
    assert.deepEqual(p.findings.map((f) => /853,00 €|850,00 €/.exec(f.message)?.[0]), ['853,00 €', '850,00 €'].slice(0, bare.length))
    assert.match(p.findings[0]?.message ?? '', /Erika Beispiel.*nur in der Tagessumme.*Mietkonto/)
  }
})

// Ein Konto mit einzelnen Umsätzen und Sammelbuchungen, in zwei bis vier Dateien nacheinander: Jede nennt einen Sammler in Posten,
// einzeln oder nur als Summe; manches bucht die Bank erst später nach. Der Vermieter antwortet nach seinem Konto. Maßstab für das
// Nachgebuchte ist dieselbe Folge bei einer Bank, die alles einzeln nennt.
type Mode = 'parts' | 'single' | 'sum'
type Party = readonly [iban: string | null, name: string | null]
test('#1570 Invariante: Posten, Einzelzeilen und Summen gemischt eingelesen: nie zu viel, nie still zu wenig', () => {
  const rnd = makeDice(Number(process.env.INV_SEED ?? 1570))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const [seen, WHO] = [{ asked: 0, quiet: 0, batch: 0, late: 0 }, [[ERIKA, 'Erika Beispiel'], [OTTO, 'Otto Muster']] as const]
  const sums = (list: readonly { amountCents: number }[]) => [list.reduce((n, e) => n + Math.max(0, e.amountCents), 0), list.reduce((n, e) => n + Math.max(0, -e.amountCents), 0)] as const
  type Same = { amountCents: number; counterpartyIban: string | null; purpose: string }
  const same = (t: Same, q: Same): boolean => t.amountCents === q.amountCents && t.counterpartyIban === q.counterpartyIban && t.purpose === q.purpose
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 1500); round++) {
    const payment = (sign: number): BankEntry => { const who = pick(WHO); return entry(sign * pick([85300, 85000, 85000, 9000]), who[0], who[1], rnd(4) === 0 ? { purpose: 'Garage' } : {}) }
    const someLate = rnd(3) === 0
    const items = Array.from({ length: 1 + rnd(3) }, () => { const sign = pick([1, 1, -1]); return { late: someLate && rnd(3) === 0, list: Array.from({ length: pick([1, 2, 2, 3]) }, () => payment(sign)) } })
    const count = 2 + rnd(3)
    // Wie ein Format eine Sammelbuchung nennt, bleibt bei einer Bank meist gleich; mancher Abruf nennt statt der Posten nur die Summe
    const varies = rnd(4) === 0
    const modeOf: Record<'camt.053' | 'camt.052' | 'mt940' | 'csv', Mode> = { 'camt.053': pick(['parts', 'parts', 'single', 'sum']), 'camt.052': pick(['parts', 'parts', 'single', 'sum']), mt940: pick(['single', 'single', 'sum']), csv: pick(['single', 'single', 'sum']) }
    // Ebenso, wen sie zur Summe nennt: niemanden, das eigene Konto oder einen Sammelzahler
    const [none, own, collector]: [Party, Party, Party] = [[null, null], [OWN, 'Vermieter'], [SHOP, 'Zahlungsdienst']]
    const sumBy = { 'camt.053': pick([none, own, collector]), 'camt.052': pick([none, own, collector]), mt940: pick([none, own, collector]), csv: pick([none, own, collector]) }
    const steps = Array.from({ length: count }, (_, n) => {
      const format = pick(['camt.053', 'camt.053', 'camt.052', 'mt940', 'csv'] as const)
      return { format, mode: varies && modeOf[format] !== 'single' ? pick(['parts', 'sum'] as const) : modeOf[format], all: !someLate || n === count - 1 }
    })
    const run = (forced?: Mode) => {
      let s = empty('rental')
      let [over, silent, broken] = [false, false, false]
      const log: string[] = []
      for (const [n, step] of steps.entries()) {
        const mode = forced ?? step.mode
        const shown = items.filter((x) => step.all || !x.late).map((x) => x.list)
        const truth = shown.flat()
        const [credit, debit] = sums(truth)
        const entries = shown.flatMap((list, k): BankEntry[] => list.length === 1 || mode === 'single' ? list
          : mode === 'parts' ? asBatch(list).map((e) => ({ ...e, batch: e.batch && { ...e.batch, reference: `S${k}` } })) : [entry(net(list), ...sumBy[step.format], { purpose: 'Sammler' })])
        const until = someLate && !step.all ? '2025-06-08' : '2025-06-15'
        const file = [statement(step.format, entries, step.format === 'camt.052' || step.format === 'csv' ? { createdAt: step.all ? '2025-07-20' : '2025-06-09' } : { toDate: until })]
        let p = plan(s, `datei${n}`, file)
        const now = apply(s, p)
        const left: [number, number] = [credit - sums(now.transactions)[0], debit - sums(now.transactions)[1]]
        const answers = asked(p).map((q): ImportDecision => {
          const side = q.amountCents > 0 ? 0 : 1
          const real = q.counterpartyIban === null || q.purpose === 'Sammler' ? q.count : truth.filter((e) => same(e, q)).length - now.transactions.filter((e) => same(e, q)).length
          const extra = Math.max(0, Math.min(q.count, real, Math.floor(left[side] / Math.abs(q.amountCents))))
          left[side] -= extra * Math.abs(q.amountCents)
          return { type: 'line', key: q.key, separate: extra > 0, extra }
        })
        log.push(`${step.format} ${mode} ${step.all}: ${entries.map((e) => `${e.amountCents}${e.counterpartyName?.[0] ?? ''}${e.batch ? e.batch.reference : ''}`).join(' ')} | ${asked(p).map((q, k) => `${q.amountCents}x${q.count}/${q.counted}=${JSON.stringify(answers[k])}`).join(' ')}`)
        if (answers.length > 0) p = plan(s, `datei${n}`, file, answers)
        if (forced === undefined) seen[answers.length > 0 ? 'asked' : 'quiet']++
        s = apply(s, p)
        const [c, d] = sums(s.transactions)
        log.push(`   ${s.transactions.map((t) => `${t.amountCents}${t.counterpartyName?.[0] ?? ''}${t.batchTotalCents === null ? '' : 'S'}`).join(' ')}`)
        over ||= c > credit || d > debit
        silent ||= answers.length === 0 && p.findings.length === 0 && (c < credit || d < debit)
        // Tagessummen und Umsätze gehen auf: Kein einzelner Posten behält die Summe seiner Sammelbuchung
        broken ||= s.days.reduce((x, y) => x + y.creditCents, 0) !== c || s.days.reduce((x, y) => x + y.debitCents, 0) !== d
        const again = plan(s, `datei${n}`, file)
        broken ||= again.writes.transactions.length > 0 || (!someLate && again.questions.length > 0)
        if (forced === undefined && s.transactions.some((t) => t.batchTotalCents !== null)) seen.batch++
      }
      return { over, silent, broken, log }
    }
    if (someLate) seen.late++
    const mixed = run()
    const single = someLate ? run('single') : null
    const at = () => `${round}\n${items.map((x) => `${x.late ? 'spät ' : ''}${x.list.map((e) => `${e.amountCents}${e.counterpartyName?.[0]}${e.purpose === 'Garage' ? 'g' : ''}`).join('+')}`).join(' | ')}\n${mixed.log.join('\n')}\n-- einzeln\n${single?.log.join('\n')}`
    assert.ok(!mixed.over || single?.over, `zu viel: ${at()}`)
    assert.ok(!mixed.silent || single?.silent, `still zu wenig: ${at()}`)
    assert.ok(!mixed.broken || single?.broken, `geht nicht auf oder kommt noch einmal: ${at()}`)
  }
  assert.ok(Object.values(seen).every((n) => n > 100), JSON.stringify(seen))
})

const purchase = (cents: number, over: Partial<BankEntry> = {}): BankEntry => entry(cents, SHOP, 'Laden', { reversal: false, purpose: 'Einkauf', ...over })
// Wer den Laden nicht als Mieter kennt, antwortet auf die Frage zu seinem Eingang „privat“
const readMixed = (s: BankStock, sha: string, file: BankStatement[]): ImportPlan => {
  const entries = plan(s, sha, file).questions.flatMap((q): ImportDecision[] => (q.type === 'entry' ? [{ type: 'entry', key: q.key, as: 'private' }] : []))
  return plan(s, sha, file, entries)
}
const mixedLists = [[a, purchase(4000)], [entry(-85300, ERIKA, 'Erika Beispiel'), purchase(-4000)], [purchase(4000), a, purchase(1500), b]]

test('#1573 Mischkonto: Eine Sammelbuchung mit privatem Posten ist beim nächsten Einlesen bekannt, auch überlappend und aus 0.29.0', () => {
  for (const list of mixedLists) for (const early of [false, true]) {
    const file = [statement('camt.053', asBatch(list))]
    const first = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', file))
    // Bis 0.29.0 gespeichert: mit der damaligen Fassung des Fingerabdrucks
    const s = early ? { ...first, imports: first.imports.map((i) => ({ ...i, fingerprintVersion: 1 })) } : first
    const label = `${list.map((e) => e.amountCents)} ${early}`
    assert.equal(s.transactions.length, list.filter((e) => e.counterpartyIban !== SHOP).length, label)
    const longer = [statement('camt.053', [...asBatch(list), entry(9000, OTTO, 'Otto Muster', { bookingDate: '2025-06-20' })], { toDate: '2025-06-30' })]
    for (const [sha, next, added] of [['eins', file, 0], ['zwei', file, 0], ['drei', longer, 1], ['vier', [statement('mt940', list)], 0], ['fünf', [statement('csv', list)], 0]] as const) {
      const p = readMixed(s, sha, [...next])
      assert.deepEqual([p.questions, p.writes.transactions.length], [[], added], `${label} ${sha}`)
    }
  }
})

test('#1573 eine zweite Sammelbuchung mit derselben Miete verschwindet nicht', () => {
  const batch = (list: BankEntry[], reference: string) => asBatch(list).map((e) => ({ ...e, batch: e.batch && { ...e.batch, reference } }))
  for (const list of mixedLists.slice(0, 2)) for (const [r1, r2] of [['S1', 'S2'], ['', '']] as const) {
    const [one, two] = [batch(list, r1), batch(list, r2)].map((l) => l.map((e) => ({ ...e, batch: e.batch && { ...e.batch, reference: e.batch.reference || null } })))
    assert.ok(one && two)
    // Beide an einem Tag gespeichert: Es bleiben zwei, und beide sind bekannt
    const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [statement('camt.053', [...one, ...two])]))
    assert.equal(s.transactions.length, 2)
    const again = readMixed(s, 'zwei', [statement('camt.053', [...one, ...two])])
    assert.deepEqual([again.questions, again.writes.transactions, again.findings], [[], [], []])
    // Erst eine, dann beide: Die zweite kommt dazu oder ist eine Frage
    const t = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [statement('camt.053', one)]))
    const p = readMixed(t, 'zwei', [statement('camt.053', [...one, ...two])])
    const looks = (x: ImportPlan) => [x.writes.days.map((d) => d.creditCents - d.debitCents), asked(x).map((q) => [q.amountCents, q.count, q.counted])]
    assert.ok(p.writes.transactions.length + asked(p).length > 0, `${r1} ${list[0]?.amountCents}`)
    // Genau wie auf einem Mietkonto, das alle Posten speichert
    const u = apply(empty(), plan(empty(), 'eins', [statement('camt.053', one)]))
    assert.deepEqual(looks(p), looks(plan(u, 'zwei', [statement('camt.053', [...one, ...two])])))
  }
  // Dieselbe Summe und Miete, aber nach der Bank mit einem Posten mehr: nicht dieselbe
  const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [statement('camt.053', asBatch([a, purchase(4000)]))]))
  const p = readMixed(s, 'zwei', [statement('camt.053', asBatch([a, purchase(3000), purchase(1000)]))])
  assert.ok(p.writes.transactions.length + asked(p).length > 0)
})

test('#1570 Tagesbericht mit Einzelzeilen, dann der Auszug mit dem Sammler, auch zweimal: bekannt', () => {
  for (const list of [credits, returns]) {
    const report = statement('camt.052', list, { createdAt: '2025-07-20', fromDate: '2025-06-04', toDate: '2025-06-15' })
    const file = [statement('camt.053', [entry(70000, OTTO, 'Otto Muster', { bookingDate: '2025-06-03' }), ...asBatch(list)], { toDate: '2025-06-06' })]
    let s = apply(empty(), plan(empty(), 'bericht', [report]))
    s = apply(s, plan(s, 'auszug', file))
    assert.equal(s.transactions.length, 3)
    for (const sha of ['auszug', 'neu geladen']) assert.deepEqual([plan(s, sha, file).questions, plan(s, sha, file).writes.transactions], [[], []], sha)
  }
})

test('#1570 eine nachgebuchte Zahlung in Höhe des Tages lässt denselben Zeitraum nicht wie die nächste Seite aussehen', () => {
  const s = apply(empty(), plan(empty(), 'eins', [statement('camt.053', [a])]))
  // Dazwischen kam auf dem Konto etwas in derselben Höhe dazu: Der zweite Auszug beginnt, wo der erste endet
  const p = plan(s, 'zwei', [statement('camt.053', [a, b], { openingBalanceCents: 185300, closingBalanceCents: 355600 })])
  assert.ok(!p.writes.transactions.some((t) => t.amountCents === 85300))
  assert.ok(asked(p).some((q) => q.amountCents === 85300 && q.counted === 1))
})

test('#1573 Invariante: private Posten in Sammelbuchungen, dieselben und überlappende Dateien: nie still zu viel oder zu wenig', () => {
  const rnd = makeDice(Number(process.env.INV_SEED ?? 1573))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const DAYS = ['2025-06-03', '2025-06-05', '2025-06-08']
  const seen = { quiet: 0, asked: 0, lacking: 0 }
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 400); round++) {
    let n = 0
    const account = DAYS.slice(0, 1 + rnd(3)).flatMap((bookingDate) => Array.from({ length: 1 + rnd(3) }, (): BankEntry[] => {
      const sign = pick([1, 1, -1])
      const list = Array.from({ length: pick([1, 2, 2, 3]) }, () => (rnd(3) === 0 ? purchase(sign * pick([4000, 85000]), { bookingDate })
        : rnd(2) === 0 ? entry(sign * pick([85300, 85000]), ERIKA, 'Erika Beispiel', { bookingDate }) : entry(sign * 85000, OTTO, 'Otto Muster', { bookingDate })))
      const reference = `S${n++}`
      return list.length === 1 ? list : asBatch(list).map((e) => ({ ...e, batch: e.batch && { ...e.batch, reference } }))
    }))
    const single = (e: BankEntry): BankEntry => ({ ...e, batch: null })
    const formats = Array.from({ length: 2 + rnd(3) }, () => [pick(['camt.053', 'camt.053', 'camt.053', 'mt940', 'csv'] as const), pick([['2025-06-01', '2025-06-15'], ['2025-06-01', '2025-06-06'], ['2025-06-04', '2025-06-15']] as const)] as const)
    let s = empty('mixed')
    const covered = new Set<string>()
    let open = false
    for (const [k, [format, [fromDate, toDate]]] of formats.entries()) {
      const flat = account.flat()
      const list = flat.filter((e) => e.bookingDate >= fromDate && e.bookingDate <= toDate).map(format === 'camt.053' ? (e) => e : single)
      if (list.length === 0) continue
      const opening = 100000 + net(flat.filter((e) => e.bookingDate < fromDate))
      const file = [statement(format, list, format === 'csv' ? {} : { fromDate, toDate, openingBalanceCents: opening, closingBalanceCents: opening + net(list) })]
      const p = readMixed(s, `datei${k}`, file)
      open ||= asked(p).length > 0
      seen[asked(p).length > 0 ? 'asked' : 'quiet']++
      s = apply(s, p)
      for (const e of list) covered.add(e.bookingDate)
      if (s.transactions.some((t) => t.batchParts !== null && s.transactions.filter((o) => o.importId === t.importId && o.batchReference === t.batchReference).length < t.batchParts)) seen.lacking++
      const at = () => `${round} Schritt ${k}: ${JSON.stringify(formats)}\n${account.map((l) => l.map((e) => `${e.bookingDate.slice(8)}:${e.amountCents}${e.counterpartyName?.[0]}`).join('+')).join(' | ')}`
      for (const day of DAYS) {
        const all = flat.filter((e) => e.bookingDate === day)
        const [credit, debit] = [s.days.filter((d) => d.date === day).reduce((x, d) => x + d.creditCents, 0), s.days.filter((d) => d.date === day).reduce((x, d) => x + d.debitCents, 0)]
        const want = [all.reduce((x, e) => x + Math.max(0, e.amountCents), 0), all.reduce((x, e) => x + Math.max(0, -e.amountCents), 0)] as const
        assert.ok(credit <= want[0] && debit <= want[1], `zu viel: ${at()}`)
        if (covered.has(day) && !open) assert.deepEqual([credit, debit], want, `still zu wenig: ${at()}`)
      }
      for (const sha of [`datei${k}`, 'umbenannt']) assert.deepEqual([readMixed(s, sha, file).writes.days, readMixed(s, sha, file).writes.transactions], [[], []], `kommt noch einmal: ${at()}`)
    }
  }
  assert.ok(seen.quiet > 500 && seen.lacking > 200, JSON.stringify(seen))
})

const report = (list: BankEntry[]): BankStatement => statement('camt.052', list, { createdAt: '2025-07-20' })
const batchOf = (list: readonly BankEntry[], reference: string | null): BankEntry[] => asBatch(list).map((e) => ({ ...e, batch: e.batch && { ...e.batch, reference } }))
const garage = (cents: number): BankEntry => entry(cents, OTTO, 'Otto Muster', { purpose: 'Garage' })

test('#1573 zeigt die zweite Datei eine andere Sammelbuchung über dieselbe Summe und Miete, wird gefragt', () => {
  for (const sign of [1, -1]) for (const [r1, r2] of [[null, null], ['S1', 'S2']] as const) for (const first of ['camt.052', 'camt.053'] as const) {
    const one = batchOf([entry(sign * 85000, ERIKA, 'Erika Beispiel'), purchase(sign * 4000)], r1)
    const two = [report(batchOf([entry(sign * 85000, ERIKA, 'Erika Beispiel'), garage(sign * 4000)], r2))]
    const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [first === 'camt.052' ? report(one) : statement(first, one)]))
    const p = readMixed(s, 'zwei', two)
    const label = `${sign} ${r1} ${first}`
    assert.deepEqual([asked(p).map((q) => [q.amountCents, q.count, q.counted]), p.writes.transactions], [[[sign * 89000, 1, 1]], []], label)
    assert.match(asked(p)[0]?.other?.place ?? '', /eins\.xml/)
    // „Ja, noch eine“: Miete und Garage kommen dazu, und dieselbe Datei bringt danach nichts mehr
    const after = apply(s, plan(s, 'zwei', two, asked(p).map((q) => ({ type: 'line', key: q.key, separate: true, extra: 1 }))))
    assert.deepEqual(amounts(after), [sign * 85000, sign * 85000, sign * 4000].sort((x, y) => x - y), label)
    assert.deepEqual([readMixed(after, 'zwei', two).questions, readMixed(after, 'zwei', two).writes.transactions], [[], []], label)
  }
})

test('#1573 gleiche Sammelbuchungen mit verschiedenen Kennungen der Bank sind eine Frage, solange kein Saldo sie gleichsetzt', () => {
  for (const kind of KINDS) for (const list of [[a, purchase(4000)], [entry(-85300, ERIKA, 'Erika Beispiel'), purchase(-4000)]]) {
    const s = apply(empty(kind), readMixed(empty(kind), 'eins', [report(batchOf(list, 'S1'))]))
    assert.deepEqual(asked(readMixed(s, 'zwei', [report(batchOf(list, 'S2'))])).map((q) => [q.amountCents, q.counted]), [[net(list), 1]], kind)
    for (const sha of ['eins', 'zwei']) assert.deepEqual([readMixed(s, sha, [report(batchOf(list, 'S1'))]).questions, readMixed(s, sha, [report(batchOf(list, 'S1'))]).writes.days], [[], []], kind)
  }
})

test('#1573 zwei Sammelbuchungen ohne Kennung über dieselbe Summe bleiben auch ohne ihre privaten Posten zwei', () => {
  const [erika, otto] = [entry(85000, ERIKA, 'Erika Beispiel'), entry(85000, OTTO, 'Otto Muster')]
  for (const [one, two] of [[[erika, purchase(4000)], [purchase(4000), otto]], [[garage(4000), purchase(85000)], [purchase(85000), garage(4000)]], [[garage(4000), purchase(80000), purchase(5000)], [purchase(80000), garage(4000), purchase(5000)]]] as const) {
    const file = [statement('camt.053', [...batchOf(one, null), ...batchOf(two, null)])]
    const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', file))
    assert.equal(s.transactions.length, 2)
    for (const sha of ['eins', 'zwei']) assert.deepEqual([readMixed(s, sha, file).questions, readMixed(s, sha, file).writes.days, readMixed(s, sha, file).findings.length], [[], [], sha === 'eins' ? 1 : 0], `${one.map((e) => e.amountCents)} ${sha}`)
  }
})

test('#1573 eine ganze Sammelbuchung mit zwei Mietern wird nicht aufgeteilt, weil die Datei zwei andere zeigt', () => {
  const [erika, otto] = [entry(85000, ERIKA, 'Erika Beispiel'), garage(4000)]
  const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [report(batchOf([erika, otto], null))]))
  const p = readMixed(s, 'zwei', [report([...batchOf([erika, purchase(4000)], null), ...batchOf([purchase(85000), otto], null)])])
  assert.deepEqual([asked(p).reduce((n, q) => n + q.count, 0), p.writes.transactions], [2, []])
})

test('#1573 ein privater Umsatz so hoch wie die Sammelbuchung nimmt ihr die gespeicherte nicht weg', () => {
  for (const list of mixedLists.slice(0, 2)) for (const reference of [null, 'S1']) for (const swap of [false, true]) {
    const lines = [[purchase(net(list))], batchOf(list, reference)]
    const file = [statement('camt.053', (swap ? lines.reverse() : lines).flat())]
    const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', file))
    for (const sha of ['eins', 'zwei']) assert.deepEqual([readMixed(s, sha, file).questions, readMixed(s, sha, file).writes.days], [[], []], `${reference} ${swap} ${sha}`)
  }
})

test('#1573 ein Umsatz eines anderen über dieselbe Summe ist nicht die Sammelbuchung mit der Miete', () => {
  // Im selben Format, ohne Salden: Auf dem Mietkonto steht er einzeln da, auf dem Mischkonto nur in der Tagessumme
  for (const kind of KINDS) for (const list of mixedLists.slice(0, 2)) {
    const s = apply(empty(kind), readMixed(empty(kind), 'eins', [report([purchase(net(list))])]))
    const p = readMixed(s, 'zwei', [report(batchOf(list, null))])
    assert.deepEqual([asked(p).map((q) => q.amountCents), p.writes.transactions], [[net(list)], []], kind)
  }
})

test('#1570 die nächste Seite desselben Auszugs mit derselben Miete: Der Saldo kann auch durch Nachgebuchtes passen, also eine Frage', () => {
  const page = (no: number, opening: number) => [statement('camt.053', [a], { statementId: '7', page: no, openingBalanceCents: opening, closingBalanceCents: opening + 85300 })]
  const s = apply(empty(), plan(empty(), 'seite1', page(1, 100000)))
  const p = plan(s, 'seite2', page(2, 185300))
  assert.deepEqual([asked(p).map((q) => [q.amountCents, q.count, q.counted]), p.writes.transactions], [[[85300, 1, 1]], []])
  const after = apply(s, plan(s, 'seite2', page(2, 185300), twoOf(p, 85300)))
  assert.equal(after.transactions.length, 2)
  for (const [sha, file] of [['seite1', page(1, 100000)], ['seite2', page(2, 185300)]] as const) assert.deepEqual([plan(after, sha, file).questions, plan(after, sha, file).writes.days], [[], []], sha)
})

test('#1570 nennt die Bank zur Summe das eigene Konto oder einen Sammelzahler, ist sie dieselbe Sammelbuchung oder eine Frage danach', () => {
  const noIban = credits.map((e) => ({ ...e, counterpartyIban: null }))
  const parties: Party[] = [[OWN, 'Vermieter'], [SHOP, 'Zahlungsdienst'], [null, 'Zahlungsdienst'], [null, null]]
  const bare = (format: Format, list: BankEntry[]) => (format === 'camt.052' ? report(list) : statement(format, list))
  for (const kind of KINDS) for (const list of [credits, returns, noIban]) for (const party of parties) for (const [parts, total] of [['camt.053', 'camt.053'], ['camt.052', 'camt.052'], ['camt.053', 'mt940'], ['camt.053', 'csv'], ['camt.052', 'csv']] as const) for (const swap of [false, true]) {
    if (kind === 'mixed' && list === noIban) continue
    const files = [bare(parts, batchOf(list, 'S1')), bare(total, [entry(net(list), ...party, { purpose: 'Sammler' })])]
    const [one, two] = swap ? files.reverse() : files
    assert.ok(one && two)
    const s = apply(empty(kind), readMixed(empty(kind), 'eins', [one]))
    const p = readMixed(s, 'zwei', [two])
    const label = `${kind} ${net(list)} ${party} ${parts} ${total} ${swap}`
    assert.deepEqual([p.writes.transactions, p.writes.days], [[], []], label)
    // Gleiche Salden in zwei Formaten beweisen es; sonst nennt die Frage die gespeicherte Seite
    if (total === 'mt940') assert.deepEqual(p.questions, [], label)
    for (const q of asked(p)) assert.match(q.other?.place ?? '', kind === 'mixed' ? /eins\.xml|Tagessumme/ : /eins\.xml/, label)
  }
})

test('#1573 Mischkonto aus 0.29.0: Nur eine Rückgabe gilt als dort anders gelesen, eine Auszahlung an den Mieter ist eine Frage', () => {
  const csv = (list: BankEntry[]) => [statement('csv', list)]
  const old = apply(empty('mixed'), plan(empty('mixed'), 'eins', csv([purchase(-40000)])))
  const s = { ...old, imports: old.imports.map((i) => ({ ...i, fingerprintVersion: 1 })) }
  const p = plan(s, 'zwei', csv([entry(-40000, ERIKA, 'Erika Beispiel', { reversal: false, purpose: 'Guthaben' })]))
  assert.deepEqual([asked(p).map((q) => q.amountCents), p.writes.transactions], [[-40000], []])
  const back = plan(s, 'drei', csv([entry(-40000, ERIKA, 'Erika Beispiel', { purpose: 'Rückgabe' })]))
  assert.deepEqual([back.questions, back.writes.transactions], [[], []])
})

// Sammelbuchungen über dieselbe Summe aus wechselnden Posten; jeder Tagesbericht zeigt nur einen Teil des Tages. Was eine Datei zeigt,
// steht danach da, oder es ist gefragt: ohne Kennung mindestens so oft, wie die Datei mit den meisten es zeigt, mit Kennung jede einmal.
test('#1573 Invariante: verschiedene Sammelbuchungen über dieselbe Summe in Teilberichten: nichts fällt still weg oder kommt doppelt', () => {
  const rnd = makeDice(Number(process.env.INV_SEED ?? 15731))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const seen = { asked: 0, quiet: 0, together: 0 }
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 600); round++) {
    const sign = pick([1, 1, -1])
    const erika = (cents: number) => entry(sign * cents, ERIKA, 'Erika Beispiel')
    const otto = (cents: number) => entry(sign * cents, OTTO, 'Otto Muster')
    const shop = (cents: number) => purchase(sign * cents)
    const named = rnd(2) === 0
    const contents = [() => [erika(85000), shop(4000)], () => [erika(85000), otto(4000)], () => [shop(4000), otto(85000)], () => [shop(4000), erika(85000)], () => [otto(4000), shop(85000)], () => [erika(85000), shop(2000), shop(2000)], () => [shop(85000), shop(4000)], () => [shop(89000)]]
    const items = Array.from({ length: 1 + rnd(3) }, (_, k) => { const list = pick(contents)(); return list.length === 1 ? list : batchOf(list, named ? `S${k}` : null) })
    const kind = pick(['mixed', 'mixed', 'rental'] as const)
    let s = empty(kind)
    const shownItems = new Set<BankEntry[]>()
    const most = new Map<string, number>()
    const keyOf = (e: { amountCents: number; counterpartyIban: string | null }) => `${e.counterpartyIban}|${e.amountCents}`
    const countOf = (list: readonly { amountCents: number; counterpartyIban: string | null }[]) => list.reduce((m, e) => (e.counterpartyIban === SHOP ? m : m.set(keyOf(e), (m.get(keyOf(e)) ?? 0) + 1)), new Map<string, number>())
    const log: string[] = []
    for (let k = 0; k < 2 + rnd(2); k++) {
      const full = rnd(4) === 0
      const part = full ? items : items.filter(() => rnd(2) === 0)
      if (part.length === 0) continue
      const file = [full ? statement('camt.053', part.flat()) : report(part.flat())]
      const p = readMixed(s, `datei${k}`, file)
      log.push(`${full ? '053' : '052'} ${part.map((l) => `${l.map((e) => `${e.amountCents}${e.counterpartyName?.[0]}`).join('+')}${l[0]?.batch?.reference ?? ''}`).join(' | ')}: ${asked(p).length} Fragen, neu ${p.writes.transactions.map((t) => t.amountCents).join(' ')}`)
      const at = () => `${round} ${kind}\n${log.join('\n')}`
      s = apply(s, p)
      if (part.length > 1) seen.together++
      seen[asked(p).length > 0 ? 'asked' : 'quiet']++
      if (asked(p).length > 0) break
      for (const l of part) shownItems.add(l)
      for (const [key, n] of countOf(part.flat())) most.set(key, Math.max(n, most.get(key) ?? 0))
      const [got, all, distinct] = [countOf(s.transactions), countOf([...shownItems].flat()), countOf([...shownItems].filter((l) => named && l.length > 1).flat())]
      for (const [key, n] of got) assert.ok(n <= (all.get(key) ?? 0), `zu viel ${key}: ${at()}`)
      for (const [key, n] of most) if ((got.get(key) ?? 0) < Math.max(n, distinct.get(key) ?? 0) && p.findings.length === 0) assert.fail(`still weg ${key}: ${at()}`)
      for (const sha of [`datei${k}`, 'umbenannt']) { const again = readMixed(s, sha, file); assert.deepEqual([again.questions, again.writes.days], [[], []], `kommt noch einmal: ${at()}`) }
    }
  }
  assert.ok(Object.values(seen).every((x) => x > 100), JSON.stringify(seen))
})

test('#1570 eine Sammelbuchung und ihr erster Posten sind zwei Fragen: „Ja“ zu einer bucht nicht auch die andere', () => {
  const [e, o] = [entry(85000, ERIKA, 'Erika Beispiel'), entry(85000, OTTO, 'Otto Muster')]
  const first = apply(empty(), plan(empty(), 'eins', [statement('mt940', [e, o])]))
  const s = apply(first, plan(first, 'zwei', [report(batchOf([e, o], 'S0'))]))
  const file = [statement('camt.053', [...batchOf([e, o], 'S0'), ...batchOf([o, e], 'S1')])]
  const questions = asked(plan(s, 'drei', file))
  assert.deepEqual(questions.map((q) => q.amountCents), [85000, 85000, 170000])
  assert.equal(new Set(questions.map((q) => q.key)).size, 3)
  const after = apply(s, plan(s, 'drei', file, questions.map((q) => ({ type: 'line', key: q.key, separate: q.amountCents === 170000 }))))
  assert.deepEqual(amounts(after), [85000, 85000, 85000, 85000])
  const again = plan(after, 'drei', file)
  assert.deepEqual([again.questions, again.writes.days], [[], []])
})

test('#1570 ein schon gemerktes „Nein“ zu einer Sammelbuchung gilt weiter unter seinem bisherigen Namen', () => {
  const list = [a, purchase(4000)]
  for (const kind of KINDS) {
    const s = apply(empty(kind), readMixed(empty(kind), 'eins', [report(batchOf(list, 'S1'))]))
    const file = [report(batchOf(list, 'S2'))]
    const [q] = asked(readMixed(s, 'zwei', file))
    assert.equal(q?.key, `0:${DAY}:1`)
    const after = apply(s, plan(s, 'zwei', file, [{ type: 'line', key: q.key, separate: false }]))
    assert.deepEqual([asked(readMixed(after, 'zwei', file)), after.openLines?.map((o) => o.lineKey)], [[], [`0:${DAY}:1`]])
  }
})

test('#1578 ein mit „Nein“ beantworteter Umsatz wird beim erneuten Einlesen derselben Datei nicht ohne Frage gebucht', () => {
  const on = (day: number, cents: number, who: 'E' | 'O' | 'L'): BankEntry => {
    const [iban, name, purpose] = { E: [ERIKA, 'Erika Beispiel', 'Miete Juni'], O: [OTTO, 'Otto Muster', 'Miete Juni'], L: [SHOP, 'Laden', 'Einkauf'] }[who] as [string, string, string]
    return entry(cents, iban, name, { bookingDate: `2025-06-0${day}`, purpose, reversal: cents < 0 && who !== 'L' })
  }
  const third = [on(3, 85300, 'L'), on(3, 85300, 'L')]
  const eighth = [on(8, 85000, 'O'), on(8, 85300, 'E'), on(8, 300, 'E'), on(8, 300, 'E'), on(8, 85000, 'O'), on(8, -85000, 'O'), on(8, -85000, 'L'), on(8, -85300, 'L')]
  const fifth = [on(5, 85300, 'L'), on(5, 170300, 'O')]
  const late = [on(5, 170300, 'O'), on(5, 85000, 'L'), on(5, 85300, 'L'), on(5, 85000, 'O'), on(5, 170300, 'E')]
  const s = apply(empty('mixed'), readMixed(empty('mixed'), 'eins', [statement('mt940', [...third, ...fifth, ...eighth])]))
  const file = [statement('mt940', [...third, ...fifth, ...late], { toDate: '2025-06-06' })]
  // Widersprüchlich: 853 € zählt der Vermieter einmal zu viel, zur Miete von Erika sagt er dafür „Nein“
  const answers: ImportDecision[] = asked(readMixed(s, 'zwei', file)).map((q) => {
    const extra = q.counterpartyName === 'Erika Beispiel' ? 0 : q.count
    return { type: 'line', key: q.key, separate: extra > 0, extra }
  })
  assert.equal(answers.length, 5)
  const shop = (p: ImportPlan): ImportDecision[] => p.questions.filter((q) => q.type === 'entry').map((q) => ({ type: 'entry', key: q.key, as: 'private' }))
  const after = apply(s, plan(s, 'zwei', file, [...answers, ...shop(plan(s, 'zwei', file, answers))]))
  assert.equal(after.transactions.filter((t) => t.counterpartyName === 'Erika Beispiel' && t.amountCents === 170300).length, 0)
  const again = readMixed(after, 'zwei', file)
  assert.deepEqual([again.writes.days, again.writes.transactions], [[], []])
  assert.deepEqual(asked(again).map((q) => [q.amountCents, q.counterpartyName]), [[170300, 'Erika Beispiel']])
})

test('#1578 Invariante: wie auch immer geantwortet wird, dieselbe Datei bucht danach nichts ohne Frage, und jede Frage hat ihren Namen', () => {
  const rnd = makeDice(Number(process.env.INV_SEED ?? 1578))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const DAYS = ['2025-06-03', '2025-06-05', '2025-06-08']
  let denied = 0
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 800); round++) {
    const batches = rnd(2) === 0
    const kind = pick(KINDS)
    const account = DAYS.slice(0, 1 + rnd(3)).flatMap((bookingDate) => Array.from({ length: 1 + rnd(3) }, (_, n) => {
      const sign = pick([1, 1, 1, -1])
      const list = Array.from({ length: 1 + rnd(3) }, () => {
        const [iban, name] = pick([[ERIKA, 'Erika Beispiel'], [OTTO, 'Otto Muster'], [SHOP, 'Laden']] as const)
        return entry(sign * pick([85300, 85000, 85000, 170300, 300]), iban, name, { bookingDate, reversal: sign < 0 && iban !== SHOP })
      })
      // Manches bucht die Bank erst nach, es steht nur in der letzten Datei
      return { late: rnd(4) === 0, list: batches && list.length > 1 ? batchOf(list, `S${bookingDate}${n}`) : list }
    }))
    let s = empty(kind)
    const steps = 2 + rnd(3)
    for (let k = 1; k <= steps; k++) {
      const format = pick(['camt.053', 'camt.053', 'camt.052', 'mt940', 'csv'] as const)
      const [fromDate, toDate] = pick([['2025-06-01', '2025-06-15'], ['2025-06-01', '2025-06-06'], ['2025-06-04', '2025-06-15']] as const)
      const flat = account.flatMap((x) => (x.late && k < steps ? [] : x.list))
      const list = flat.filter((e) => e.bookingDate >= fromDate && e.bookingDate <= toDate).map((e) => (format.startsWith('camt') ? e : { ...e, batch: null }))
      if (list.length === 0) continue
      const opening = 100000 + net(flat.filter((e) => e.bookingDate < fromDate))
      const file = [format === 'csv' ? statement(format, list) : format === 'camt.052' ? { ...report(list), fromDate, toDate }
        : statement(format, list, { fromDate, toDate, openingBalanceCents: opening, closingBalanceCents: opening + net(list) })]
      const questions = asked(readMixed(s, `datei${k}`, file))
      assert.equal(new Set(questions.map((q) => q.key)).size, questions.length, `${round}: zwei Fragen mit einem Namen`)
      const answers = questions.map((q): ImportDecision => {
        const extra = rnd(q.count + 1)
        if (extra < q.count) denied++
        return { type: 'line', key: q.key, separate: extra > 0, extra }
      })
      const entries = plan(s, `datei${k}`, file, answers).questions.flatMap((q): ImportDecision[] => (q.type === 'entry' ? [{ type: 'entry', key: q.key, as: 'private' }] : []))
      s = apply(s, plan(s, `datei${k}`, file, [...answers, ...entries]))
      const again = readMixed(s, `datei${k}`, file)
      assert.deepEqual([again.writes.days, again.writes.transactions], [[], []], `${round} Schritt ${k}: gebucht ohne Frage`)
    }
  }
  assert.ok(denied > 200, String(denied))
})

test('#1578 ist die zweite von zwei gleichen Sammelbuchungen übernommen, ist dieselbe Datei danach ganz bekannt', () => {
  for (const kind of KINDS) for (const reference of [null, 'SEPA']) for (const singles of ['mt940', 'camt.052', 'csv'] as const) for (const list of [credits, returns, [a, entry(85300, OTTO, 'Otto Muster')]]) {
    const s = apply(empty(kind), plan(empty(kind), 'eins', [singles === 'camt.052' ? report([...list]) : statement(singles, [...list])]))
    const file = [statement('camt.053', [...batchOf(list, reference), ...batchOf(list, reference)])]
    const total = net(list)
    const after = apply(s, plan(s, 'zwei', file, asked(plan(s, 'zwei', file)).map((q) => ({ type: 'line', key: q.key, separate: q.amountCents === total }))))
    const label = `${kind} ${reference} ${singles} ${total}`
    assert.equal(amounts(after).reduce((x, y) => x + y, 0), 2 * total, label)
    const again = plan(after, 'zwei', file)
    assert.deepEqual([again.questions, again.writes.days], [[], []], label)
  }
})
