// Kontoauszug einlesen, planen (#188): je Regel der Spec (docs/superpowers/specs/2026-11-12-kontoauszug-design.md,
// „Import“) ein Test mit ihrer Nummer im Namen, dazu die Invarianten. Die Auszüge sind erfunden und hier als
// Leseergebnis gebaut; den Weg durch den Leser prüft api-kontoauszug.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readMt940 } from '../src/bank/mt940.ts'
import { readCamt } from '../src/bank/camt.ts'
import { readBankTable } from '../src/bank/table.ts'
import { fingerprintOf, type BankEntry, type BankReadResult, type BankStatement } from '../src/bank/statement.ts'
import { addIsoDays, coverageOf, openPeriod, withBalancesOf } from '../src/bank/coverage.ts'
import { importToken, MISSING_DAY_STATEMENT, planBankImport, type ImportDecision, type ImportPlan } from '../src/bank/importPlan.ts'
import type { BankAccount, BankStock } from '../src/bank/model.ts'

const OWN = 'DE89370400440532013000'
const TENANT = 'DE02120300000000202051'
const PAYER = 'DE44500105175407324931'
const STRANGER = 'DE75512108001245126199'

function entry(bookingDate: string, amountCents: number, over: Partial<BankEntry> = {}): BankEntry {
  const base = {
    bookingDate, valueDate: bookingDate, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: TENANT,
    ultimatePartyName: null, purpose: `Miete ${bookingDate}`, bankReference: null, endToEndId: null, reversal: false,
    bookingDateEstimated: false, batch: null, ...over,
  }
  return { ...base, fingerprint: over.fingerprint ?? fingerprintOf(base) }
}

function statement(entries: BankEntry[], over: Partial<BankStatement> = {}): BankStatement {
  const sum = entries.reduce((a, e) => a + e.amountCents, 0)
  return {
    format: 'camt.053', statementId: null, accountIban: OWN, accountOtherId: null, createdAt: null, fromWholeDay: true,
    fromDate: entries[0]?.bookingDate ?? null, toDate: entries[entries.length - 1]?.bookingDate ?? null,
    openingBalanceCents: 100000, closingBalanceCents: 100000 + sum, entries, ...over,
  }
}

const read = (...statements: BankStatement[]): BankReadResult => ({ statements, problems: [], pendingSkipped: 0 })

const account = (kind: 'mixed' | 'rental' = 'mixed'): BankAccount =>
  ({ id: 'konto', iban: OWN, otherId: null, label: 'Girokonto', kind, rentalConfirmedAt: kind === 'rental' ? '2025-01-01T00:00:00Z' : null })

const stock = (over: Partial<BankStock> = {}): BankStock => ({
  accounts: [account()], imports: [], days: [], transactions: [], links: [], payers: [],
  tenancyIbans: [{ tenancyId: 't1', iban: TENANT }], ownIbans: [], ...over,
})

function counter(prefix = 'id'): () => string {
  let n = 0
  return () => `${prefix}-${++n}`
}

const plan = (r: BankReadResult, s: BankStock, decisions: ImportDecision[] = [], sha = 'sha-1'): ImportPlan =>
  planBankImport(r, s, decisions, { sha256: sha, name: 'auszug.xml' }, counter(sha), '2025-07-01T08:00:00Z')

// Den Plan in den Bestand übernehmen, wie db/bank.ts es tut.
function apply(s: BankStock, p: ImportPlan): BankStock {
  const removed = new Set(p.writes.replaced.map((r) => r.removeId))
  return {
    ...s,
    accounts: [...s.accounts, ...p.writes.accounts],
    imports: [...s.imports, ...p.writes.imports],
    days: [...s.days, ...p.writes.days],
    transactions: [...s.transactions.filter((t) => !removed.has(t.id)), ...p.writes.transactions, ...p.writes.replaced.flatMap((r) => r.parts)],
    payers: [...s.payers, ...p.writes.payers],
  }
}

test('1 Auszug mit gescheiterter Saldenprobe wird nicht übernommen, die übrigen der Datei schon', () => {
  const bad = statement([entry('2025-06-02', 85000)], { closingBalanceCents: 1, statementId: 'A' })
  const good = statement([entry('2025-06-03', 85000)], { statementId: 'B' })
  const p = plan(read(bad, good), stock())
  assert.deepEqual(p.writes.days.map((d) => d.date), ['2025-06-03'])
  assert.ok(p.findings.some((f) => f.where.includes('Auszug A') && /nicht übernommen/.test(f.message)))
})

test('2 schon eingelesen: gleiche Prüfsumme am Konto schreibt nichts und nennt das Datum', () => {
  const r = read(statement([entry('2025-06-02', 85000)]))
  const first = plan(r, stock())
  const second = plan(r, apply(stock(), first))
  assert.deepEqual(second.writes, { accounts: [], imports: [], days: [], transactions: [], replaced: [], payers: [], openLines: { removeIds: [], add: [] } })
  assert.equal(second.sentence, 'Dieser Auszug wurde am 01.07.2025 schon eingelesen.')
  // Die Oberfläche baut ihre Sätze aus den Zahlen (Durchsicht): Der Tag steht deshalb auch als Angabe da, nur in diesem Fall.
  assert.deepEqual(second.summary, { stored: 0, knownDays: 0, pending: 0, alreadyImportedOn: '2025-07-01' })
  assert.deepEqual(first.summary, { stored: 1, knownDays: 0, pending: 0 })
})

test('3 unbekanntes Konto ist eine Rückfrage; ja legt ein Mischkonto an, nein übernimmt nichts', () => {
  const r = read(statement([entry('2025-06-02', 85000)]))
  const open = plan(r, stock({ accounts: [] }))
  assert.equal(open.ready, false)
  assert.deepEqual(open.questions, [{ type: 'account', iban: OWN, otherId: null }])
  assert.equal(open.writes.days.length, 0)
  const yes = plan(r, stock({ accounts: [] }), [{ type: 'account', iban: OWN, accept: true }])
  assert.equal(yes.ready, true)
  assert.equal(yes.writes.accounts[0]?.kind, 'mixed')
  assert.equal(yes.writes.transactions.length, 1)
  const no = plan(r, stock({ accounts: [] }), [{ type: 'account', iban: OWN, accept: false }])
  assert.deepEqual(no.writes, { accounts: [], imports: [], days: [], transactions: [], replaced: [], payers: [], openLines: { removeIds: [], add: [] } })
})

test('3 Datei mit zwei Konten: das bekannte wird übernommen, vom abgelehnten nichts', () => {
  const other = 'DE12500105170648489890'
  const r = read(statement([entry('2025-06-02', 85000)]), statement([entry('2025-06-02', 85000)], { accountIban: other }))
  const p = plan(r, stock(), [{ type: 'account', iban: other, accept: false }])
  assert.equal(p.ready, true)
  assert.deepEqual(p.writes.days.map((d) => d.accountId), ['konto'])
})

test('4 camt.052: Umsätze ab dem Tag der Erstellung kommen mit dem Tagesauszug; ohne Erstellung alle', () => {
  const entries = [entry('2025-06-02', 85000), entry('2025-06-03', 70000, { counterpartyIban: PAYER })]
  const r = read(statement(entries, { format: 'camt.052', createdAt: '2025-06-03T10:00:00+02:00' }))
  const p = plan(r, stock({ payers: [{ id: 'z', tenancyId: 't1', iban: PAYER, name: null }] }))
  assert.equal(p.summary.pending, 1)
  assert.deepEqual(p.writes.days.map((d) => d.date), ['2025-06-02'])
  assert.equal(p.writes.imports[0]?.toDate, '2025-06-02')
  assert.equal(p.writes.imports[0]?.openingBalanceCents, null)
  const none = plan(read(statement(entries, { format: 'camt.052', createdAt: null })), stock())
  assert.equal(none.summary.pending, 2)
  assert.equal(none.writes.days.length, 0)
  assert.deepEqual(none.writes.imports.map((i) => i.skippedDays), [[{ day: '2025-06-02' }, { day: '2025-06-03' }]])
})

const today = (entries: BankEntry[], over: Partial<BankStatement> = {}) => statement(entries, { format: 'camt.052', createdAt: '2025-06-03T10:00:00+02:00', ...over })

test('#1321 camt.052: der ausgelassene Tag bleibt offen, auch über eine Datei danach, bis ein Tagesauszug ihn bringt', () => {
  const rent = entry('2025-06-03', 85000)
  const first = plan(read(today([entry('2025-06-02', 1000), rent])), stock())
  const openDays = { days: ['2025-06-03'], from: '2025-06-03' }
  assert.deepEqual(first.summary, { stored: 1, knownDays: 0, pending: 1, openDays })
  const base = apply(stock(), first)
  const later = plan(read(statement([entry('2025-06-04', 500)])), base, [], 'sha-2')
  assert.deepEqual(later.summary.openDays, openDays)
  const filled = plan(read(statement([rent])), apply(base, later), [], 'sha-3')
  assert.deepEqual([filled.summary.stored, filled.summary.openDays], [1, undefined])
  // Danach noch einmal ein Tagesbericht über den bekannten Tag: nichts Neues, nichts offen
  const again = plan(read(today([rent])), apply(apply(base, later), filled), [], 'sha-4')
  assert.deepEqual([again.summary.openDays, again.writes.imports.length], [undefined, 0])
})

test('#1321 camt.052, der mitten am Tag beginnt, merkt auch seinen ersten Tag', () => {
  const p = plan(read(today([entry('2025-06-01', 1), entry('2025-06-02', 2), entry('2025-06-03', 3)], { fromWholeDay: false, fromDate: '2025-06-01' })), stock())
  assert.deepEqual(p.summary.openDays, { days: ['2025-06-01', '2025-06-03'], from: '2025-06-01' })
})

test('#1321 ein früher eingelesener Tagesbericht meldet nichts rückwirkend, auch nicht beim zweiten Einlesen', () => {
  const r = read(today([entry('2025-06-02', 1000), entry('2025-06-03', 85000)]))
  const first = apply(stock(), plan(r, stock()))
  const old = { ...first, imports: first.imports.map((i) => ({ ...i, skippedDays: null })) }
  assert.equal(plan(r, old).summary.openDays, undefined)
  assert.equal(plan(read(statement([entry('2025-06-04', 500)])), old, [], 'sha-2').summary.openDays, undefined)
})

test('#1321 Tagesbericht und Tagesauszug über denselben Tag in einem ZIP: der Auszug behält seine Salden, offen bleibt nichts', () => {
  const rent = entry('2025-06-03', 85000)
  for (const both of [[today([rent]), statement([rent])], [statement([rent]), today([rent])]]) {
    const p = plan(read(...both), stock())
    assert.deepEqual([p.writes.imports.map((i) => [i.format, i.openingBalanceCents, i.closingBalanceCents]), p.summary.stored, p.summary.openDays], [[['camt.053', 100000, 185000]], 1, undefined])
  }
})

test('5 camt.054 zerlegt eine gespeicherte Sammelbuchung; zugeordnet bleibt sie, ohne Tagesauszug ein Befund; nie ein Tag', () => {
  const sum = entry('2025-06-02', 240000, { counterpartyIban: null, counterpartyName: null, purpose: '', bankReference: 'SAMMEL-1' })
  const day = plan(read(statement([sum])), stock({ accounts: [account('rental')] }))
  const base = apply(stock({ accounts: [account('rental')] }), day)
  const stored = base.transactions[0]
  assert.ok(stored)
  const batch = { reference: 'SAMMEL-1', totalCents: 240000, parts: 3 }
  const parts = [85000, 85000, 70000].map((c, i) => entry('2025-06-02', c, { batch: { ...batch, part: i + 1 }, purpose: `Miete ${i}` }))
  const breakdown = read(statement(parts, { format: 'camt.054', openingBalanceCents: null, closingBalanceCents: null }))
  const p = plan(breakdown, base)
  assert.equal(p.writes.replaced.length, 1)
  assert.equal(p.writes.replaced[0]?.removeId, stored.id)
  assert.equal(p.writes.replaced[0]?.parts.reduce((a, t) => a + t.amountCents, 0), 240000)
  assert.equal(p.writes.replaced[0]?.parts[0]?.importId, stored.importId)
  assert.equal(p.writes.days.length, 0)
  assert.equal(p.writes.imports.length, 0)
  const linked = plan(breakdown, { ...base, links: [{ id: 'l', transactionId: stored.id, paymentId: 'p', depositEntryId: null, created: true }] })
  assert.equal(linked.writes.replaced.length, 0)
  assert.ok(linked.findings.some((f) => /schon zugeordnet/.test(f.message)))
  const missing = plan(breakdown, stock())
  assert.equal(missing.writes.replaced.length, 0)
  assert.ok(missing.findings.some((f) => f.message === MISSING_DAY_STATEMENT))
  const twice = plan(breakdown, apply(base, p))
  assert.equal(twice.writes.replaced.length, 0)
})

test('6 Tagesabgleich: bekannt und gleich wird übersprungen, bekannt mit weiterem Umsatz bringt nur ihn, bekannt mit weniger ist ein Befund ohne Schreiben', () => {
  const june = [entry('2025-06-02', 85000), entry('2025-06-03', 85000)]
  const base = apply(stock(), plan(read(statement(june)), stock()))
  const same = plan(read(statement(june)), base, [], 'sha-2')
  assert.equal(same.summary.knownDays, 2)
  assert.equal(same.writes.days.length, 0)
  assert.equal(same.writes.imports.length, 0)
  const more = plan(read(statement([...june, entry('2025-06-03', 100)])), base, [], 'sha-3')
  assert.deepEqual([more.writes.transactions.map((t) => t.amountCents), more.writes.days.map((d) => [d.date, d.entryCount, d.creditCents]), more.findings], [[100], [['2025-06-03', 1, 100]], []])
  const wide = apply(stock(), plan(read(statement([...june, entry('2025-06-03', 100), entry('2025-06-04', 200)])), stock()))
  const less = plan(read(statement([entry('2025-06-03', 85000)], { openingBalanceCents: 185000, closingBalanceCents: 270000 })), wide, [], 'sha-4')
  assert.deepEqual([less.writes.transactions, less.writes.days], [[], []])
  assert.deepEqual(less.findings.map((f) => f.message), ['Der 03.06.2025 sieht in dieser Datei anders aus (1 Umsatz statt 2). Übernommen ist der frühere Stand; nehmen Sie den früheren Import unter „Konten“ zurück, wenn dieser Auszug gelten soll.'])
})

test('7 Mischkonto: Mieter und Zahler gespeichert, Privates nur in der Tagessumme, Unbekanntes ist eine Rückfrage', () => {
  const entries = [
    entry('2025-06-02', 85000),
    entry('2025-06-02', 30000, { counterpartyIban: PAYER }),
    entry('2025-06-02', -85000, { reversal: true }),
    entry('2025-06-02', -12000), // Guthaben an den Mieter
    entry('2025-06-02', -4999, { counterpartyIban: STRANGER, counterpartyName: 'Supermarkt', purpose: 'Einkauf' }),
    entry('2025-06-02', 50000, { counterpartyIban: STRANGER, counterpartyName: 'Neues Konto', purpose: 'Miete Juni' }),
  ]
  const s = stock({ payers: [{ id: 'z', tenancyId: 't1', iban: PAYER, name: 'Jobcenter' }] })
  const open = plan(read(statement(entries)), s)
  assert.equal(open.ready, false)
  assert.deepEqual(open.questions, [{ type: 'entry', key: '0:2025-06-02:6', bookingDate: '2025-06-02', amountCents: 50000, counterpartyName: 'Neues Konto', counterpartyIban: STRANGER, purpose: 'Miete Juni' }])
  assert.equal(open.writes.days.length, 0, 'ein Tag mit offener Rückfrage wird nicht geschrieben')
  const rent = plan(read(statement(entries)), s, [{ type: 'entry', key: '0:2025-06-02:6', as: 'rent', tenancyId: 't1', rememberPayer: true }])
  assert.deepEqual(rent.writes.transactions.map((t) => t.amountCents), [85000, 30000, -85000, -12000, 50000])
  assert.deepEqual(rent.writes.payers.map((p) => [p.tenancyId, p.iban, p.name]), [['t1', STRANGER, 'Neues Konto']])
  assert.deepEqual(rent.writes.days, [{ accountId: 'konto', date: '2025-06-02', importId: rent.writes.imports[0]?.id, entryCount: 6, creditCents: 165000, debitCents: 101999 }])
  // #763: Die Antwort bleibt am Umsatz (Vorschlag unter „Offene Umsätze“), nur an dem, zu dem gefragt wurde.
  assert.deepEqual(rent.writes.transactions.map((t) => [t.amountCents, t.answerTenancyId, t.answerAs]), [[85000, null, null], [30000, null, null], [-85000, null, null], [-12000, null, null], [50000, 't1', 'rent']])
  const deposit = plan(read(statement(entries)), s, [{ type: 'entry', key: '0:2025-06-02:6', as: 'deposit', tenancyId: 't1' }])
  assert.deepEqual(deposit.writes.transactions.at(-1)?.answerAs, 'deposit')
  const priv = plan(read(statement(entries)), s, [{ type: 'entry', key: '0:2025-06-02:6', as: 'private' }])
  assert.deepEqual(priv.writes.transactions.map((t) => t.amountCents), [85000, 30000, -85000, -12000])
  assert.equal(priv.writes.payers.length, 0)
  assert.equal(priv.writes.days[0]?.creditCents, 165000)
  assert.ok(!JSON.stringify(priv.writes).includes('Supermarkt'))
  assert.ok(!JSON.stringify(priv.writes).includes(STRANGER))
})

test('7 Mischkonto: eine Umbuchung vom eigenen Konto ist privat und keine Rückfrage', () => {
  const p = plan(read(statement([entry('2025-06-02', 100000, { counterpartyIban: 'DE12500105170648489890' })])), stock({ ownIbans: ['DE12500105170648489890'] }))
  assert.equal(p.ready, true)
  assert.equal(p.writes.transactions.length, 0)
  assert.equal(p.writes.days[0]?.creditCents, 100000)
})

test('7 Mietkonto speichert jeden Umsatz, eine Umbuchung vom eigenen Konto beiseitegelegt', () => {
  const entries = [entry('2025-06-02', 85000), entry('2025-06-02', -4999, { counterpartyIban: STRANGER }), entry('2025-06-02', 50000, { counterpartyIban: 'DE12500105170648489890' })]
  const p = plan(read(statement(entries)), stock({ accounts: [account('rental')], ownIbans: ['DE12500105170648489890'] }))
  assert.equal(p.ready, true)
  assert.deepEqual(p.writes.transactions.map((t) => [t.amountCents, t.setAside]), [[85000, null], [-4999, null], [50000, 'transfer']])
})

test('zwei gleiche Überweisungen am selben Tag bleiben zwei, ein zweites Einlesen legt keine dritte an', () => {
  const twin = entry('2025-06-02', 85000)
  const r = read(statement([twin, twin]))
  const first = plan(r, stock())
  assert.equal(first.writes.transactions.length, 2)
  const again = plan(r, apply(stock(), first), [], 'sha-anders')
  assert.equal(again.writes.transactions.length, 0)
  assert.equal(again.summary.knownDays, 1)
})

test('Satz zum Ergebnis, Einzahl richtig', () => {
  const entries = [entry('2025-06-02', 85000), entry('2025-06-03', 85000)]
  const base = apply(stock(), plan(read(statement([entries[0] as BankEntry])), stock()))
  const p = plan(read(statement(entries, { format: 'camt.052', createdAt: '2025-06-03T09:00:00Z', fromDate: null, toDate: null })), base, [], 'sha-2')
  assert.equal(p.sentence, '0 Umsätze übernommen, 1 Tag schon eingelesen, 1 Umsatz kommt mit dem Tagesauszug.')
  const many = Array.from({ length: 12 }, (_, i) => entry(`2025-06-${String(i + 10).padStart(2, '0')}`, 85000))
  const known = [entry('2025-05-02', 1), entry('2025-05-03', 1), entry('2025-05-05', 1)]
  const withKnown = apply(stock(), plan(read(statement(known)), stock(), [], 'sha-mai'))
  const later = [entry('2025-06-30', 1), entry('2025-06-30', 2)]
  const all = plan(read(statement([...known, ...many]), statement(later, { format: 'camt.052', createdAt: '2025-06-30T09:00:00Z' })), withKnown, [], 'sha-juni')
  assert.equal(all.sentence, '12 Umsätze übernommen, 3 Tage schon eingelesen, 2 Umsätze kommen mit dem Tagesauszug.')
})

test('Marke: gleich bei gleichem Bestand und gleichen Antworten trotz anderer Kennungen, anders nach geänderter Mieter-IBAN', () => {
  const r = read(statement([entry('2025-06-02', 85000), entry('2025-06-03', 50000, { counterpartyIban: STRANGER })]))
  const d: ImportDecision[] = [{ type: 'entry', key: '0:2025-06-03:1', as: 'rent', tenancyId: 't1' }]
  const a = planBankImport(r, stock(), d, { sha256: 's', name: 'a.xml' }, counter('a'), '2025-07-01T08:00:00Z')
  const b = planBankImport(r, stock(), d, { sha256: 's', name: 'a.xml' }, counter('b'), '2025-07-02T09:00:00Z')
  assert.equal(importToken(a, d), importToken(b, d))
  const changed = planBankImport(r, stock({ tenancyIbans: [{ tenancyId: 't1', iban: STRANGER }] }), d, { sha256: 's', name: 'a.xml' }, counter('a'), '2025-07-01T08:00:00Z')
  assert.notEqual(importToken(changed, d), importToken(a, d))
})

// Fester Zufall (mulberry32), damit ein Fehlschlag sich wiederholen lässt.
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Invariante: Einlesen in jeder Reihenfolge, auch doppelt und überlappend, ergibt denselben Bestand', () => {
  const rnd = random(188)
  const ibans = [TENANT, PAYER, STRANGER]
  // Sechs Monatsauszüge, jeder überlappt den nächsten um eine Woche.
  const all: BankEntry[] = []
  for (let day = 0; day < 200; day++) {
    const date = new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10)
    const n = Math.floor(rnd() * 3)
    for (let k = 0; k < n; k++) {
      const amount = (rnd() < 0.7 ? 1 : -1) * (1 + Math.floor(rnd() * 100000))
      // Eingänge von Unbekannt wären Rückfragen; private Ausgänge gehen nur in die Tagessumme.
      const from = amount > 0 ? ibans.slice(0, 2) : ibans
      all.push(entry(date, amount, { counterpartyIban: from[Math.floor(rnd() * from.length)] ?? null, purpose: `Zweck ${Math.floor(rnd() * 3)}` }))
    }
  }
  // Ein doppelter Umsatz am selben Tag gehört dazu.
  all.push(all[3] as BankEntry)
  all.sort((x, y) => (x.bookingDate < y.bookingDate ? -1 : x.bookingDate > y.bookingDate ? 1 : 0))
  const statements = Array.from({ length: 6 }, (_, m) => {
    const from = new Date(Date.UTC(2025, m, 1)).toISOString().slice(0, 10)
    const to = new Date(Date.UTC(2025, m + 1, 7)).toISOString().slice(0, 10)
    return statement(all.filter((e) => e.bookingDate >= from && e.bookingDate <= to), { fromDate: from, toDate: to, openingBalanceCents: null, closingBalanceCents: null })
  })
  const payers = [{ id: 'z', tenancyId: 't1', iban: PAYER, name: null }]
  const shape = (s: BankStock): string => JSON.stringify({
    days: s.days.map((d) => [d.date, d.entryCount, d.creditCents, d.debitCents]).sort(),
    transactions: s.transactions.map((t) => [t.bookingDate, t.amountCents, t.counterpartyIban, t.purpose]).sort(),
  })
  let expected: string | null = null
  for (let round = 0; round < 50; round++) {
    const order = statements.map((s, i) => ({ s, i, k: rnd() })).sort((a, b) => a.k - b.k)
    if (round % 5 === 0) order.push(...order.slice(0, 2))
    let s = stock({ payers })
    for (const { s: st, i } of order) {
      const p = plan(read(st), s, [], `sha-${i}`)
      assert.equal(p.ready, true)
      // Invariante (c): auf dem Mischkonto steht nichts, dessen Gegenseite weder Mieter noch Zahler ist.
      for (const t of p.writes.transactions) assert.ok(t.counterpartyIban === TENANT || t.counterpartyIban === PAYER, `privat gespeichert: ${t.counterpartyIban}`)
      s = apply(s, p)
    }
    const got = shape(s)
    if (expected === null) expected = got
    assert.equal(got, expected, `Runde ${round}`)
  }
})

// ---------- Befunde der Durchsicht (PR 1) ----------

test('Durchsicht W1: März, dann Februar bis März ergibt dieselbe Lückenlosigkeit wie umgekehrt', () => {
  const feb = entry('2025-02-10', 85000)
  const mar = entry('2025-03-10', 85000)
  const febMar = statement([feb, mar], { fromDate: '2025-02-01', toDate: '2025-03-31', openingBalanceCents: 100000, closingBalanceCents: 270000 })
  const marOnly = statement([mar], { fromDate: '2025-03-01', toDate: '2025-03-31', openingBalanceCents: 185000, closingBalanceCents: 270000 })
  const inOrder = apply(apply(stock(), plan(read(febMar), stock(), [], 'a')), plan(read(marOnly), apply(stock(), plan(read(febMar), stock(), [], 'a')), [], 'b'))
  const first = apply(stock(), plan(read(marOnly), stock(), [], 'b'))
  const reverse = apply(first, plan(read(febMar), first, [], 'a'))
  assert.deepEqual(coverageOf(reverse.imports), { from: '2025-02-01', to: '2025-03-31' })
  assert.deepEqual(coverageOf(reverse.imports), coverageOf(inOrder.imports))
})

test('Durchsicht W2: derselbe Tag auf zwei Seiten einer Datei wird ein Tag mit allen Umsätzen; ein exaktes Doppel zählt einmal', () => {
  const a = entry('2025-03-10', 1000)
  const b = entry('2025-03-10', 500, { purpose: 'Rest' })
  const page1 = statement([a], { statementId: 'S/1', fromDate: '2025-03-10', toDate: '2025-03-10', openingBalanceCents: 0, closingBalanceCents: 1000 })
  const page2 = statement([b], { statementId: 'S/2', fromDate: '2025-03-10', toDate: '2025-03-10', openingBalanceCents: 1000, closingBalanceCents: 1500 })
  const p = plan(read(page1, page2), stock())
  assert.deepEqual(p.writes.days.map((d) => [d.date, d.entryCount, d.creditCents]), [['2025-03-10', 2, 1500]])
  assert.deepEqual(p.writes.transactions.map((t) => t.amountCents).sort(), [1000, 500].sort())
  assert.ok(!p.findings.some((f) => /anders aus/.test(f.message)))
  const twice = plan(read(page1, page1), stock())
  assert.deepEqual(twice.writes.days.map((d) => [d.entryCount, d.creditCents]), [[1, 1000]])
  assert.equal(twice.writes.transactions.length, 1)
})

test('Durchsicht W3: zwei Aufschlüsselungen mit gleicher Referenz und gleichem Betrag ersetzen nur die des Buchungstags', () => {
  const s0 = stock({ accounts: [account('rental')] })
  const sum = entry('2025-03-10', 3000, { counterpartyIban: null, counterpartyName: null, purpose: '', bankReference: 'R' })
  const base = apply(s0, plan(read(statement([sum])), s0))
  const parts = (date: string) => [1000, 2000].map((c, i) => entry(date, c, { batch: { reference: 'R', totalCents: 3000, part: i + 1, parts: 2 }, purpose: `P${i}` }))
  const p = plan(read(statement([...parts('2025-03-10'), ...parts('2025-04-10')], { format: 'camt.054', openingBalanceCents: null, closingBalanceCents: null })), base)
  assert.equal(p.writes.replaced.length, 1)
  assert.deepEqual(p.writes.replaced[0]?.parts.map((t) => [t.bookingDate, t.amountCents]), [['2025-03-10', 1000], ['2025-03-10', 2000]])
  assert.ok(p.findings.some((f) => f.message === MISSING_DAY_STATEMENT))
  // Unvollständig (ein Posten fehlt): nicht ersetzt.
  const partial = plan(read(statement([parts('2025-03-10')[0] as BankEntry], { format: 'camt.054', openingBalanceCents: null, closingBalanceCents: null })), base)
  assert.equal(partial.writes.replaced.length, 0)
})

test('Durchsicht W4: auf dem Mischkonto zerlegt eine Aufschlüsselung mit privatem Posten nichts', () => {
  const sum = entry('2025-03-10', 3000, { counterpartyIban: null, counterpartyName: null, purpose: '', bankReference: 'R' })
  const first = plan(read(statement([sum])), stock(), [{ type: 'entry', key: '0:2025-03-10:1', as: 'rent', tenancyId: 't1' }])
  const base = apply(stock(), first)
  assert.equal(base.transactions.length, 1)
  const batch = { reference: 'R', totalCents: 3000, parts: 2 }
  const mixedParts = [entry('2025-03-10', 1000, { batch: { ...batch, part: 1 } }), entry('2025-03-10', 2000, { batch: { ...batch, part: 2 }, counterpartyIban: STRANGER, counterpartyName: 'Privat Person' })]
  const p = plan(read(statement(mixedParts, { format: 'camt.054', openingBalanceCents: null, closingBalanceCents: null })), base)
  assert.equal(p.writes.replaced.length, 0)
  assert.ok(!JSON.stringify(p.writes).includes('Privat Person'))
  assert.ok(p.findings.some((f) => /nicht zur Vermietung/.test(f.message)))
  const tenantParts = [entry('2025-03-10', 1000, { batch: { ...batch, part: 1 } }), entry('2025-03-10', 2000, { batch: { ...batch, part: 2 }, counterpartyIban: PAYER })]
  const ok = plan(read(statement(tenantParts, { format: 'camt.054', openingBalanceCents: null, closingBalanceCents: null })), { ...base, payers: [{ id: 'z', tenancyId: 't1', iban: PAYER, name: null }] })
  assert.equal(ok.writes.replaced.length, 1)
})

test('Durchsicht W5: camt.052, der mitten am Tag beginnt, schreibt seinen ersten Tag nicht fest', () => {
  const entries = [entry('2025-06-02', 85000), entry('2025-06-03', 70000), entry('2025-06-04', 1000)]
  const r = read(statement(entries, { format: 'camt.052', createdAt: '2025-06-04T08:00:00+02:00', fromWholeDay: false, fromDate: '2025-06-02' }))
  const p = plan(r, stock())
  assert.deepEqual(p.writes.days.map((d) => d.date), ['2025-06-03'])
  assert.equal(p.summary.pending, 2)
  assert.equal(p.writes.imports[0]?.fromDate, '2025-06-03')
})

// ---------- Integrationsdurchsicht ----------

test('Integration D1: zwei Seiten desselben Auszugs mit gleichem Zeitraum werden ein Import', () => {
  const page1 = statement([entry('2025-06-02', 85000)], { statementId: 'S/1', fromDate: '2025-06-01', toDate: '2025-06-30', openingBalanceCents: 0, closingBalanceCents: 85000 })
  const page2 = statement([entry('2025-06-20', 50000)], { statementId: 'S/2', fromDate: '2025-06-01', toDate: '2025-06-30', openingBalanceCents: 85000, closingBalanceCents: 135000 })
  const p = plan(read(page1, page2), stock())
  assert.equal(p.writes.imports.length, 1)
  assert.deepEqual([p.writes.imports[0]?.openingBalanceCents, p.writes.imports[0]?.closingBalanceCents], [0, 135000])
  assert.deepEqual(p.writes.days.map((d) => [d.date, d.importId]), [['2025-06-02', p.writes.imports[0]?.id], ['2025-06-20', p.writes.imports[0]?.id]])
})

test('Integration D2: nach dem Zurücknehmen eines älteren Imports trägt ein schon eingelesener Auszug die fehlenden Tage nach', () => {
  const a = statement([entry('2025-06-20', 85000)], { fromDate: '2025-06-01', toDate: '2025-06-30', openingBalanceCents: null, closingBalanceCents: null })
  const b = statement([entry('2025-06-20', 85000), entry('2025-07-03', 70000)], { fromDate: '2025-06-15', toDate: '2025-07-15', openingBalanceCents: null, closingBalanceCents: null })
  const withA = apply(stock(), plan(read(a), stock(), [], 'sha-a'))
  const withB = apply(withA, plan(read(b), withA, [], 'sha-b'))
  const importA = withB.imports.find((i) => i.fileSha256 === 'sha-a') ?? assert.fail('kein Import A')
  // Import A zurücknehmen: seine Tage und Umsätze fallen mit ihm.
  const withoutA: BankStock = { ...withB, imports: withB.imports.filter((i) => i.id !== importA.id), days: withB.days.filter((d) => d.importId !== importA.id), transactions: withB.transactions.filter((t) => t.importId !== importA.id) }
  const again = plan(read(b), withoutA, [], 'sha-b')
  assert.deepEqual(again.writes.days.map((d) => d.date), ['2025-06-20'])
  assert.equal(again.writes.imports.length, 0, 'kein zweiter Import, der Tag hängt am vorhandenen')
  const importB = withoutA.imports.find((i) => i.fileSha256 === 'sha-b')
  assert.equal(again.writes.days[0]?.importId, importB?.id)
  assert.equal(again.writes.transactions.length, 1)
})

test('3 Nachtrag 13.11.: „Ja, ein Konto nur für die Vermietung“ legt das Konto als bestätigtes Vermieterkonto an und fragt nach keinem Eingang', () => {
  const r = read(statement([entry('2025-06-02', 85000, { counterpartyIban: STRANGER }), entry('2025-06-02', -4999, { counterpartyIban: STRANGER })]))
  const d: ImportDecision[] = [{ type: 'account', iban: OWN, accept: true, rental: true }]
  const p = plan(r, stock({ accounts: [] }), d)
  assert.equal(p.ready, true)
  assert.deepEqual(p.questions, [])
  assert.equal(p.writes.accounts[0]?.kind, 'rental')
  assert.equal(p.writes.accounts[0]?.rentalConfirmedAt, '2025-07-01T08:00:00Z')
  assert.equal(p.writes.transactions.length, 2)
  // Die Zeit der Bestätigung steht nicht in der Prüfmarke: Vorschau und Einlesen laufen zu verschiedenen Zeiten
  const later = planBankImport(r, stock({ accounts: [] }), d, { sha256: 'sha-1', name: 'auszug.xml' }, counter('sha-1'), '2025-07-01T08:05:00Z')
  assert.equal(importToken(later, d), importToken(p, d))
})

// #769 (Sackgasse im Einlesefenster): Das Mietverhältnis braucht der Server für „Mieteingang“ nicht; es dient nur dem
// Merken des Zahlers. Ohne Mietverhältnis wird der Umsatz gespeichert und steht danach unter „Offene Umsätze“.
test('7 Mischkonto: „als Miete“ ohne Mietverhältnis speichert den Umsatz, auch mit rememberPayer, und merkt keinen Zahler', () => {
  const unknown = entry('2025-06-02', 50000, { counterpartyIban: STRANGER, counterpartyName: 'Neues Konto', purpose: 'Miete Juni' })
  const key = '0:2025-06-02:1'
  for (const decision of [{ type: 'entry', key, as: 'rent' }, { type: 'entry', key, as: 'rent', rememberPayer: true }, { type: 'entry', key, as: 'deposit', rememberPayer: true }] as ImportDecision[]) {
    const p = plan(read(statement([unknown])), stock({ tenancyIbans: [] }), [decision])
    assert.equal(p.ready, true)
    assert.deepEqual(p.writes.transactions.map((t) => [t.amountCents, t.counterpartyIban]), [[50000, STRANGER]])
    assert.deepEqual(p.writes.payers, [], 'ohne Mietverhältnis gibt es nichts zu merken')
  }
})

// #769: Liest der MT940-Leser die IBAN künftig aus „IBAN+“, ändert sich der Fingerabdruck. Ein schon gespeicherter Tag
// wird nach Anzahl und Summen verglichen, nie nach Fingerabdrücken: Eine zweite Datei desselben Tages mit IBAN doppelt
// nichts und meldet keinen anderen Stand.
test('2 ein Tag, den ein früherer Stand ohne IBAN gespeichert hat, gilt mit IBAN als bekannt: nichts doppelt, kein Befund', () => {
  const without = read(statement([entry('2025-06-02', 85000, { counterpartyIban: null })]))
  const withIban = read(statement([entry('2025-06-02', 85000, { counterpartyIban: TENANT })]))
  const first = plan(without, stock({ accounts: [account('rental')] }), [], 'sha-ohne')
  assert.equal(first.writes.transactions.length, 1)
  const second = plan(withIban, apply(stock({ accounts: [account('rental')] }), first), [], 'sha-mit')
  assert.deepEqual(second.writes.transactions, [])
  assert.equal(second.summary.knownDays, 1)
  assert.deepEqual(second.findings, [])
})

// Folge von „IBAN+“ in MT940 (#769): Ein Lastschrifteinzug des Vermieters trägt als Auftraggeber das eigene Konto. Gälte das als
// IBAN der Gegenseite, wäre der Eingang auf dem Mischkonto privat (nur in der Tagessumme, für immer weg) und auf dem
// Mietkonto eine Umbuchung. Er bleibt eine Rückfrage bzw. ein offener Umsatz, wie ohne die Kennung.
test('7 MT940: Lastschrifteinzug mit „IBAN+“ der eigenen IBAN bleibt Rückfrage (Mischkonto) bzw. offener Umsatz (Mietkonto)', () => {
  const text = `:20:X\n:25:${OWN}\n:28C:1/1\n:60F:C250601EUR1000,00\n:61:2506020602CR120,00NDDTNONREF\n:86:166?00LASTSCHRIFT?20SVWZ+Einzug?21IBAN+${OWN}?32Erika Beispiel\n:62F:C250602EUR1120,00\n-\n`
  const r = readMt940(text)
  assert.deepEqual(r.problems, [])
  const mixed = planBankImport(r, stock(), [], { sha256: 'm', name: 'a.sta' }, counter('m'), '2025-07-01T08:00:00Z')
  assert.equal(mixed.questions.length, 1)
  assert.equal(mixed.writes.transactions.length, 0)
  const rental = planBankImport(r, stock({ accounts: [account('rental')], ownIbans: [OWN] }), [], { sha256: 'r', name: 'a.sta' }, counter('r'), '2025-07-01T08:00:00Z')
  assert.deepEqual(rental.writes.transactions.map((t) => [t.amountCents, t.setAside]), [[12000, null]])
})

// Bekannte Grenze: Eine IBAN+ eines anderen eigenen Kontos (nicht des eingelesenen) bei einem Eingang gilt als Zahler und damit
// als Umbuchung; das ist bei einem Eingang von dort richtig. Zu prüfen wäre nur ein Lastschrifteinzug über ein drittes eigenes Konto.
test('7 MT940: „IBAN+“ eines anderen eigenen Kontos bei einem Eingang ist eine Umbuchung (bekannte Grenze)', () => {
  const OTHER = 'DE12500105170648489890'
  const text = `:20:X\n:25:${OWN}\n:28C:1/1\n:60F:C250601EUR1000,00\n:61:2506020602CR120,00NTRFNONREF\n:86:166?00GUTSCHR?20SVWZ+Umbuchung?21IBAN+${OTHER}?32Ich\n:62F:C250602EUR1120,00\n-\n`
  const p = planBankImport(readMt940(text), stock({ ownIbans: [OTHER] }), [], { sha256: 'o', name: 'a.sta' }, counter('o'), '2025-07-01T08:00:00Z')
  assert.equal(p.questions.length, 0)
  assert.equal(p.writes.days[0]?.creditCents, 12000)
})

test('#1437 Nachgebuchtes, das ein Tagesbericht schon zeigte: der Auszug, der es bestätigt, meldet keine Abweichung', () => {
  const rent = [entry('2025-06-03', 85000)]
  const report = statement(rent, { format: 'camt.052', createdAt: '2025-06-11', fromDate: '2025-06-01', toDate: '2025-06-10', openingBalanceCents: null, closingBalanceCents: null })
  // Gebucht hat die Bank die Miete am 05.06., mit Buchungstag 03.06.
  const daily = statement(rent, { fromDate: '2025-06-05', toDate: '2025-06-05' })
  for (const files of [[report, daily], [daily, report]]) {
    let s = stock({ accounts: [account('rental')] })
    for (const [n, one] of files.entries()) s = apply(s, plan(read(one), s, [], `datei-${n}`))
    assert.deepEqual([s.transactions.length, coverageOf(s.imports, s.days, new Set(), s.transactions)], [1, { from: '2025-06-05', to: '2025-06-05' }])
  }
})

test('#1437 ein kürzerer Auszug, dessen Umsätze schon da sind, meldet nicht, was die Bank erst nach seinem Ende gebucht hat', () => {
  const [cost, rent] = [entry('2025-06-03', -6000), entry('2025-06-03', 85000)]
  // Die Miete mit Buchungstag 03.06. ist erst am 05.06. gebucht: Sie steht im Monatsauszug, nicht im Auszug bis zum 04.06. Beide
  // Umsätze stecken in derselben Tagessumme. Der kürzere beginnt am Vortag, deshalb wird er gemerkt
  const month = (fromDate: string) => read(statement([cost, rent], { fromDate, toDate: '2025-06-30' }))
  let s = stock({ accounts: [account('rental')] })
  s = apply(s, plan(month('2025-06-01'), s, [], 'monat'))
  s = apply(s, plan(read(statement([cost], { fromDate: '2025-05-31', toDate: '2025-06-04' })), s, [], 'kurz'))
  const said = () => [s.imports.length, s.transactions.length, coverageOf(s.imports, s.days, new Set(), s.transactions)]
  assert.deepEqual(said(), [2, 2, { from: '2025-06-01', to: '2025-06-30' }])
  // Den Monatsauszug zurückgenommen und ab dem Vortag neu heruntergeladen
  const kept = (of: { importId: string }): boolean => of.importId !== s.imports[0]?.id
  s = { ...s, imports: s.imports.slice(1), days: s.days.filter(kept), transactions: s.transactions.filter(kept) }
  s = apply(s, plan(month('2025-05-31'), s, [], 'monat-2'))
  assert.deepEqual(said(), [2, 2, { from: '2025-05-31', to: '2025-06-30' }])
})

test('#1437 Tages- und Monatsauszug in einer Datei, alle Tage schon bekannt: gemerkt wird nur der längste', () => {
  const rows = [entry('2025-06-03', 85000), entry('2025-06-12', -6000)]
  const csv = statement(rows, { format: 'csv', createdAt: '2025-07-01', fromDate: null, toDate: null, openingBalanceCents: null, closingBalanceCents: null })
  const known = apply(stock({ accounts: [account('rental')] }), plan(read(csv), stock({ accounts: [account('rental')] }), [], 'csv'))
  const [day, month] = [statement(rows.slice(0, 1), { fromDate: '2025-06-03', toDate: '2025-06-03' }), statement(rows, { fromDate: '2025-06-01', toDate: '2025-06-30' })]
  for (const files of [[day, month], [month, day]]) assert.deepEqual(plan(read(...files), known, [], 'zip').writes.imports.map((i) => [i.fromDate, i.toDate]), [['2025-06-01', '2025-06-30']])
})

test('#1437 eine Datei mit schon eingelesenem Juni und leerem Juli oder abgelehntem Juli: die Meldung widerspricht sich nicht', () => {
  const june = statement([entry('2025-06-03', 85000)], { fromDate: '2025-06-01', toDate: '2025-06-30' })
  const july = statement([], { fromDate: '2025-07-01', toDate: '2025-07-31', openingBalanceCents: 185000, closingBalanceCents: 185000 })
  const known = apply(stock(), plan(read(june), stock(), [], 'zip'))
  assert.deepEqual(plan(read(june, july), known, [], 'zip').summary, { stored: 0, knownDays: 0, pending: 0, balances: true })
  const failing = { ...july, closingBalanceCents: 1 }
  const p = plan(read(june, failing), known, [], 'zip')
  assert.deepEqual([p.summary, p.sentence], [{ stored: 0, knownDays: 0, pending: 0, refused: 1 }, '0 Umsätze übernommen.'])
})

// #1437: Ob zuerst die CSV-Dateien oder zuerst die Auszüge eingelesen sind, ändert weder die Umsätze noch die Aussage am Konto, auch nicht mit
// einer Zeile, die eine CSV-Datei doppelt zeigt (#1404) oder nach einem abgelehnten Auszug (#1409). Zurücknehmen lässt sich der Auszug,
// der nur Salden brachte, ohne dass ein Umsatz fehlt. Mit Nachgebuchtem (gebucht wird Tage nach dem Buchungstag) sagt jede Reihenfolge
// dieselben Umsätze, und keine meldet an einem gesunden Konto eine Abweichung.
test('#1437 Invariante: jede Reihenfolge von CSV-Dateien und Auszügen ergibt dieselbe Aussage und dieselben Umsätze', () => {
  let state = 1437
  const rnd = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const MONTHS = [['2025-05-01', '2025-05-31'], ['2025-06-01', '2025-06-30'], ['2025-07-01', '2025-07-31']] as const
  const seen = { gapless: 0, named: 0, silent: 0, balancesOnly: 0, refused: 0, late: 0 }
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 600); round++) {
    const truth = MONTHS.flatMap(([from]) => [entry(addIsoDays(from, int(0, 6)), 85000), ...Array.from({ length: int(0, 6) }, (_, k) => entry(addIsoDays(from, int(0, 29)), (rnd() < 0.6 ? -1 : 1) * int(1, 90000), { purpose: `Umsatz ${from} ${k}` }))])
      .sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : a.bookingDate > b.bookingDate ? 1 : 0))
    // Der Tag, an dem die Bank bucht: Danach richten sich Auszüge und Salden, der Buchungstag liegt davor
    const bookedOn = new Map(truth.map((e) => [e, e.bookingDate]))
    const late = rnd() < 0.4
    if (late) for (const e of truth) if (rnd() < 0.2) bookedOn.set(e, addIsoDays(e.bookingDate, int(1, 10)))
    const onBooks = (e: BankEntry): string => bookedOn.get(e) ?? e.bookingDate
    const within = (from: string, to: string): BankEntry[] => truth.filter((e) => from <= e.bookingDate && e.bookingDate <= to)
    const balance = (before: string): number => truth.reduce((sum, e) => (onBooks(e) < before ? sum + e.amountCents : sum), 500000)
    const booked = (from: string, to: string): BankStatement => statement(truth.filter((e) => from <= onBooks(e) && onBooks(e) <= to), { fromDate: from, toDate: to, openingBalanceCents: balance(from), closingBalanceCents: balance(addIsoDays(to, 1)) })
    type File = { sha: string; statement: BankStatement }
    const statements: File[] = MONTHS.slice(0, int(1, 3)).map(([from, to]) => ({ sha: `auszug-${from}`, statement: booked(from, to) }))
    if (rnd() < 0.2) statements.push({ sha: 'tag', statement: booked('2025-05-12', '2025-05-12') })
    // Der Tagesauszug zu etwas Nachgebuchtem
    const [behind] = truth.filter((e) => onBooks(e) !== e.bookingDate)
    if (behind && rnd() < 0.7) statements.push({ sha: 'tag-spaeter', statement: booked(onBooks(behind), onBooks(behind)) })
    // Ein Auszug, der über den Juni nicht aufgeht
    const refusal = rnd() < 0.3
    if (refusal) statements.push({ sha: 'kaputt', statement: { ...booked('2025-06-01', '2025-06-30'), closingBalanceCents: -1 } })
    const lists: File[] = [['2025-05-01', addIsoDays('2025-06-10', int(0, 50))] as const].map(([from, to]) => ({ sha: 'csv', statement: statement(within(from, to).filter((e) => onBooks(e) <= to), { format: rnd() < 0.7 ? 'csv' : 'camt.052', createdAt: '2025-08-01', fromDate: null, toDate: null, openingBalanceCents: null, closingBalanceCents: null }) }))
    const double = !late && rnd() < 0.5
    const [list = assert.fail()] = lists.map((f) => f.statement.entries)
    const twice = double ? list[int(0, list.length - 1)] : undefined
    if (twice) list.splice(list.indexOf(twice), 0, { ...twice })
    const shuffled = [...statements, ...lists].map((f) => ({ f, at: rnd() })).sort((a, b) => a.at - b.at).map((x) => x.f)
    const results = [[...statements, ...lists], [...lists, ...statements], shuffled].map((files) => {
      let s = stock({ accounts: [account('rental')], refused: [] })
      for (const { sha, statement: one } of files) {
        const file = (decisions: ImportDecision[]): ImportPlan => planBankImport(read(one), s, decisions, { sha256: sha, name: sha }, counter(sha), '2025-08-01T08:00:00Z')
        // Beantwortet wird, wie oft die Zahlung noch fehlt; die doppelte Zeile der CSV-Datei gilt dem Vermieter als zweite Zahlung
        const open = file([])
        const p = file(open.questions.flatMap((q) => {
          if (q.type !== 'line') return []
          const same = (t: { bookingDate: string; amountCents: number; purpose: string }): boolean => t.bookingDate === q.bookingDate && t.amountCents === q.amountCents && t.purpose === q.purpose
          const extra = Math.max(0, [...truth, ...(twice ? [twice] : [])].filter(same).length - [...s.transactions, ...open.writes.transactions].filter(same).length)
          return [{ type: 'line' as const, key: q.key, separate: extra > 0, extra }]
        }))
        if (p.summary.balances) {
          seen.balancesOnly++
          assert.deepEqual([p.writes.days, p.writes.transactions, p.writes.imports.length], [[], [], 1], `Runde ${round}`)
        }
        const { removeIds = [], add = [] } = p.writes.refused ?? {}
        s = { ...apply(s, p), refused: [...(s.refused ?? []).filter((r) => !removeIds.includes(r.id)), ...add] }
      }
      return {
        order: files.map((f) => f.sha),
        said: { coverage: coverageOf(s.imports, s.days, new Set(), s.transactions), refused: (s.refused ?? []).flatMap((r) => openPeriod(r, withBalancesOf(s.imports)) ?? []), rows: s.transactions.map((t) => `${t.bookingDate} ${t.amountCents} ${t.purpose}`).sort() },
      }
    })
    const [first = assert.fail()] = results
    if (late) {
      seen.late++
      for (const r of results) {
        assert.deepEqual([r.said.rows, r.said.refused], [first.said.rows, first.said.refused], `Runde ${round}: ${r.order.join(', ')}`)
        assert.ok(!r.said.coverage || !('unbalanced' in r.said.coverage), `Runde ${round}: ${r.order.join(', ')}: ${JSON.stringify(r.said.coverage)}`)
      }
      continue
    }
    for (const r of results) assert.deepEqual(r.said, first.said, `Runde ${round}: ${r.order.join(', ')} gegen ${first.order.join(', ')}`)
    const { coverage, refused } = first.said
    if (refused.length > 0) seen.refused++
    if (!double) assert.ok(coverage && 'from' in coverage, `Runde ${round}: ${JSON.stringify(coverage)}`)
    if (coverage && 'from' in coverage) seen[double ? 'silent' : 'gapless']++
    else seen.named++
  }
  if (process.env.INV_ROUNDS) console.log(seen)
  assert.ok(Object.values(seen).every((n) => n > 20), JSON.stringify(seen))
})

// ---------- Bestand aus 0.29.0 (#1512) ----------
// 0.29.0 las eine Rückgabe ohne `RvslInd` nicht als solche und nahm in camt die Seite ohne IBAN. So steht sie im Bestand.
const RETURN_PARTIES = `<RltdPties><Dbtr><Nm>Erika Beispiel</Nm></Dbtr><DbtrAcct><Id><IBAN>${TENANT}</IBAN></Id></DbtrAcct><Cdtr><Nm>Vermieter</Nm></Cdtr></RltdPties>`
const RETURN_CODE = '<BkTxCd><Prtry><Cd>NRTI+109++901</Cd></Prtry></BkTxCd>'
const xmlOf = (kind: '052' | '053' | '054', to: string, entries: string, closing: string): BankReadResult => {
  const [root, item] = kind === '053' ? ['BkToCstmrStmt', 'Stmt'] : kind === '052' ? ['BkToCstmrAcctRpt', 'Rpt'] : ['BkToCstmrDbtCdtNtfctn', 'Ntfctn']
  const bal = (code: string, amount: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2025-06-01</Dt></Dt></Bal>`
  return readCamt(`<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.${kind}.001.02"><${root}><${item}><Id>S</Id>${kind === '052' ? '<CreDtTm>2025-06-30T23:00:00</CreDtTm>' : ''}<FrToDt><FrDtTm>2025-06-01T00:00:00</FrDtTm><ToDtTm>${to}T00:00:00</ToDtTm></FrToDt>
    <Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>${kind === '053' ? bal('OPBD', '5000.00') + bal('CLBD', closing) : ''}${entries}</${item}></${root}></Document>`)
}
const camtEntry = (day: string, amount: string, ind: string, details: string, ref: string | null, code = '') => `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${ind}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${day}</Dt></BookgDt>
  ${ref === null ? '' : `<AcctSvcrRef>${ref}</AcctSvcrRef>`}${code}<NtryDtls>${details}</NtryDtls></Ntry>`
const camtRent = (day: string) => camtEntry(day, '850.00', 'CRDT', `<TxDtls>${RETURN_PARTIES}<RmtInf><Ustrd>Miete</Ustrd></RmtInf></TxDtls>`, null)
const camtReturn = (ref: string | null) => camtEntry('2025-06-04', '850.00', 'DBIT', `<TxDtls>${RETURN_PARTIES}<RmtInf><Ustrd>Miete Juni</Ustrd></RmtInf></TxDtls>`, ref, RETURN_CODE)
const by029 = (s: BankStock): BankStock => ({ ...s, imports: s.imports.map((i) => ({ ...i, fingerprintVersion: 1 })) })
const from029 = (s: BankStock): BankStock => ({ ...by029(s), transactions: s.transactions.map((t) => {
  if (t.amountCents > 0) return t
  const old = { ...t, reversal: false, ...(t.counterpartyName === 'Erika Beispiel' && t.answerAs === null ? { counterpartyName: 'Vermieter', counterpartyIban: null } : {}) }
  return { ...old, fingerprint: fingerprintOf(old) }
}) })
const nothingNew = (p: ImportPlan, at: string) => assert.deepEqual([p.writes.transactions, p.writes.days, p.writes.replaced, p.questions, p.findings.filter((f) => f.level !== 'warning' || /anders/.test(f.message))], [[], [], [], [], []], at)

test('#1512 camt.053: eine in 0.29.0 gespeicherte Rückgabe ist bekannt, in derselben und in einer überlappenden Datei', () => {
  for (const ref of ['RET1', null]) for (const kind of ['rental', 'mixed'] as const) {
    const at = `${ref}, ${kind}`
    const june = xmlOf('053', '2025-06-10', camtRent('2025-06-02') + camtReturn(ref), '5000.00')
    const longer = xmlOf('053', '2025-06-30', camtRent('2025-06-02') + camtReturn(ref) + camtRent('2025-06-20'), '5850.00')
    const empty = stock({ accounts: [account(kind)] })
    const fresh = apply(empty, plan(june, empty))
    // Auf dem Mischkonto galt sie ohne IBAN als privat und stand nur in der Tagessumme
    const old = kind === 'rental' ? from029(fresh) : { ...fresh, transactions: fresh.transactions.filter((t) => t.amountCents > 0) }
    assert.equal(old.transactions.length, kind === 'rental' ? 2 : 1, at)
    for (const [name, s] of [['0.29.0', old], ['heute', fresh]] as const) {
      nothingNew(plan(june, s), `${at}, ${name}, dieselbe Datei`)
      nothingNew(plan(june, s, [], 'neu geladen'), `${at}, ${name}, neu geladen`)
      const next = plan(longer, s, [], 'länger')
      assert.deepEqual([next.writes.transactions.map((t) => [t.bookingDate, t.amountCents]), next.questions], [[['2025-06-20', 85000]], []], `${at}, ${name}, überlappend`)
      // Steht sie nur in der Tagessumme, gilt die Miete weiter als bezahlt; das sagt die Vorschau (#1570)
      assert.deepEqual(next.findings.map((f) => /nur in der Tagessumme/.test(f.message)), kind === 'mixed' && name === '0.29.0' ? [true] : [], `${at}, ${name}, Hinweis`)
    }
  }
})

test('#1512 camt.053: zwei gleiche Rückgaben, eine davon aus 0.29.0: genau die andere kommt dazu', () => {
  const both = xmlOf('053', '2025-06-10', camtReturn('RET1') + camtReturn('RET2'), '3300.00')
  const empty = stock({ accounts: [account('rental')] })
  const fresh = apply(empty, plan(both, empty))
  const [first] = from029(fresh).transactions
  assert.ok(first)
  const half: BankStock = { ...fresh, transactions: [first], days: fresh.days.map((d) => ({ ...d, entryCount: 1, debitCents: 85000 })), imports: by029(fresh).imports.map((i) => ({ ...i, closingBalanceCents: 415000 })) }
  const p = plan(both, half, [], 'zweite')
  assert.deepEqual([p.writes.transactions.map((t) => [t.bankReference, t.counterpartyIban, t.reversal]), p.questions], [[['RET2', TENANT, true]], []])
})

test('#1512 camt.054: eine in 0.29.0 aufgeschlüsselte Sammelrückgabe ist bekannt, auch wenn der Tagesauszug danach die Posten nennt', () => {
  const part = (cents: string, purpose: string) => `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${cents}</Amt></TxAmt></AmtDtls>${RETURN_CODE}${RETURN_PARTIES}<RmtInf><Ustrd>${purpose}</Ustrd></RmtInf></TxDtls>`
  const parts = `<Btch><NbOfTxs>2</NbOfTxs></Btch>${part('850.00', 'Miete Juni')}${part('90.00', 'Garage Juni')}`
  const batch = (details: string) => camtEntry('2025-06-04', '940.00', 'DBIT', details, 'SAMMEL', RETURN_CODE)
  const empty = stock({ accounts: [account('rental')] })
  const sum = apply(empty, plan(xmlOf('053', '2025-06-10', batch('<Btch><NbOfTxs>2</NbOfTxs></Btch>'), '4060.00'), empty))
  const detail = xmlOf('054', '2025-06-10', batch(parts), '')
  const fresh = apply(sum, plan(detail, sum, [], 'detail'))
  assert.equal(fresh.transactions.length, 2)
  for (const s of [fresh, from029(fresh)]) {
    nothingNew(plan(detail, s, [], 'detail'), '054 erneut')
    nothingNew(plan(xmlOf('053', '2025-06-10', batch(parts), '4060.00'), s, [], 'mit Posten'), '053 mit Posten')
  }
})

test('#1512 camt.052 und zerlegte Sammler: Bestand aus 0.29.0 bleibt bekannt, auch über Formate hinweg', () => {
  const part = (cents: string, purpose: string) => `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${cents}</Amt></TxAmt></AmtDtls>${RETURN_CODE}${RETURN_PARTIES}<RmtInf><Ustrd>${purpose}</Ustrd></RmtInf></TxDtls>`
  const batch = camtEntry('2025-06-04', '940.00', 'DBIT', `<Btch><NbOfTxs>2</NbOfTxs></Btch>${part('850.00', 'Miete Juni')}${part('90.00', 'Garage Juni')}`, 'SAMMEL', RETURN_CODE)
  for (const [name, entries, closing, longer] of [['einzeln', camtRent('2025-06-02') + camtReturn('R'), '5000.00', '5850.00'], ['Sammler', camtRent('2025-06-02') + batch, '4910.00', '5760.00']] as const) {
    const day = xmlOf('052', '2025-06-10', entries, ''), month = xmlOf('053', '2025-06-10', entries, closing)
    for (const [first, second] of [[day, month], [month, day], [day, day], [month, month]] as const) for (const kind of ['rental', 'mixed'] as const) {
      const at = `${name}, ${first === day ? '052' : '053'} dann ${second === day ? '052' : '053'}, ${kind}`
      const empty = stock({ accounts: [account(kind)] })
      const fresh = apply(empty, plan(first, empty))
      const old = kind === 'rental' ? from029(fresh) : by029({ ...fresh, transactions: fresh.transactions.filter((t) => t.amountCents > 0) })
      assert.ok(old.transactions.length >= 1, at)
      nothingNew(plan(second, old, [], 'zweite'), at)
      const next = plan(xmlOf('053', '2025-06-30', entries + camtRent('2025-06-20'), longer), old, [], 'länger')
      assert.deepEqual([next.writes.transactions.map((t) => [t.bookingDate, t.amountCents]), next.questions, next.findings.filter((f) => /anders/.test(f.message))], [[['2025-06-20', 85000]], [], []], at)
    }
  }
})

test('#1512 MT940 und CSV: eine in 0.29.0 ohne Kennzeichen gespeicherte Rückgabe ist bekannt', () => {
  const mt = readMt940([':20:X', `:25:${OWN}`, ':28C:1/1', ':60F:C250601EUR5000,00', ':61:2506040604D850,00NRTINONREF', `:86:109?00RUECKLASTSCHRIFT?20SVWZ+Miete Juni?31${TENANT}?32Erika Beispiel`, ':62F:C250610EUR4150,00'].join('\n'))
  const table = readBankTable(Buffer.from(`Buchungstag;Valuta;Buchungstext;Verwendungszweck;Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Betrag;Währung;Auftragskonto\n04.06.2025;04.06.2025;RÜCKLASTSCHRIFT;Miete Juni;Erika Beispiel;${TENANT};-850,00;EUR;${OWN}\n`),
    { values: { 'complete:2025-06-04': 'yes', allCredits: 'yes' } }, { accounts: [], today: '2025-07-01' })
  assert.ok('read' in table && table.read)
  for (const [name, r] of [['MT940', mt], ['CSV', table.read]] as const) {
    assert.equal(r.statements[0]?.entries[0]?.reversal, true, name)
    const empty = stock({ accounts: [account('rental')] })
    const fresh = apply(empty, plan(r, empty))
    const old = { ...fresh, transactions: fresh.transactions.map((t) => ({ ...t, reversal: false })) }
    assert.equal(old.transactions.length, 1, name)
    nothingNew(plan(r, old), `${name}, dieselbe Datei`)
    nothingNew(plan(r, old, [], 'neu geladen'), `${name}, neu geladen`)
  }
})

test('#1512 Mischkonto: eine Rückgabe ohne bekannte IBAN nennt die Vorschau mit Tag, Betrag und Weg; gespeichert wird sie nicht', () => {
  const day = (over: Partial<BankEntry>) => plan(read(statement([entry('2025-06-04', -85000, { counterpartyIban: null, ...over })])), stock())
  for (const over of [{ reversal: true }, { purpose: 'Ruecklastschrift Miete Juni' }, { reversal: true, counterpartyIban: STRANGER }]) {
    const p = day(over)
    assert.deepEqual(p.writes.transactions, [])
    assert.deepEqual(p.findings.map((f) => [f.level, /^Am 04\.06\.2025 ging eine Zahlung über 850,00 € zurück \(Erika Beispiel\)\. .*als Zahlung der Art „Miete“ mit Minus\.$/.test(f.message)]), [['warning', true]])
  }
  // #1558: Der Satz nennt die Gegenseite und sagt, ob die IBAN fehlt oder nur bei keinem Mietverhältnis steht
  const text = (over: Partial<BankEntry>) => day({ reversal: true, ...over }).findings.map((f) => f.message).join()
  assert.match(text({}), /zurück \(Erika Beispiel\)\. Die Datei nennt dazu keine IBAN\. Auf diesem Konto/)
  assert.match(text({ counterpartyIban: STRANGER }), /zurück \(Erika Beispiel\)\. Ihre IBAN steht bei keinem Mietverhältnis, und von ihr ist auf diesem Konto kein Eingang in dieser Höhe gespeichert\. Auf diesem Konto/)
  assert.match(text({ counterpartyName: null }), /über 850,00 € zurück\. Die Datei nennt dazu keine IBAN\./)
  assert.deepEqual(day({ purpose: 'Einkauf' }).findings, [])
  const own = plan(read(statement([entry('2025-06-04', -85000, { reversal: true, counterpartyIban: STRANGER })])), stock({ ownIbans: [STRANGER] }))
  assert.deepEqual(own.findings, [], 'eigenes Konto')
  assert.deepEqual(day({ reversal: true, counterpartyIban: TENANT }).findings, [])
})

// ---------- Rückgabe und Auszahlung an eine IBAN, die bei keinem Mietverhältnis steht (#1558) ----------
// Der Eingang kam über die Rückfrage herein; „Dieses Konto als Zahler merken“ blieb aus, die IBAN steht also nirgends.
function withRentFrom(iban: string, cents = 85000, date = '2025-06-02'): BankStock {
  const empty = stock()
  const r = read(statement([entry(date, cents, { counterpartyIban: iban, counterpartyName: 'Paul Meier' })]))
  const asked = plan(r, empty)
  const [q] = asked.questions
  if (q?.type !== 'entry') assert.fail('Rückfrage zum Eingang erwartet')
  const stored = apply(empty, plan(r, empty, [{ type: 'entry', key: q.key, as: 'rent', tenancyId: 't1' }]))
  assert.deepEqual([stored.transactions.map((t) => t.amountCents), stored.payers], [[cents], []])
  return stored
}
const back = (cents: number, over: Partial<BankEntry> = {}, date = '2025-06-12') =>
  read(statement([entry(date, -cents, { counterpartyIban: STRANGER, counterpartyName: 'Paul Meier', reversal: true, purpose: 'Miete Juni', ...over })]))

test('#1558 Mischkonto: Eine Rückgabe an die IBAN eines gespeicherten Eingangs gleicher Höhe wird gespeichert, auch mit dem Wort nur im Zweck', () => {
  const stored = withRentFrom(STRANGER)
  for (const over of [{}, { reversal: false, purpose: 'Rücklastschrift Miete Juni mangels Deckung' }]) {
    const p = plan(back(85000, over), stored, [], 'zwei')
    assert.deepEqual([p.writes.transactions.map((t) => [t.amountCents, t.counterpartyIban]), p.questions, p.findings], [[[-85000, STRANGER]], [], []])
  }
  // Mit dem Entgelt der Bank, bis 20 €
  assert.deepEqual(plan(back(85450), stored, [], 'zwei').writes.transactions.map((t) => t.amountCents), [-85450])
  assert.deepEqual(plan(back(87001), stored, [], 'zwei').writes.transactions, [])
})

test('#1558 Mischkonto: Ohne passenden gespeicherten Eingang bleibt die Rückgabe privat und der Hinweis stehen', () => {
  const stored = withRentFrom(STRANGER)
  const unsaved = (r: BankReadResult, s: BankStock, name: string) => {
    const p = plan(r, s, [], 'zwei')
    assert.deepEqual([p.writes.transactions, p.findings.length], [[], 1], name)
  }
  unsaved(back(60000), stored, 'anderer Betrag')
  unsaved(back(84000), stored, 'weniger als der Eingang')
  unsaved(back(85000, { counterpartyIban: PAYER }), stored, 'andere IBAN')
  unsaved(back(85000, { counterpartyIban: null }), stored, 'ohne IBAN')
  unsaved(back(85000, {}, '2025-06-01'), stored, 'vor dem Eingang')
  unsaved(back(85000, {}, '2026-07-10'), stored, 'nach mehr als 13 Monaten')
  unsaved(back(85000), { ...stored, transactions: stored.transactions.map((t) => ({ ...t, setAside: 'notRental' as const })) }, 'Eingang beiseitegelegt')
  // Ein gewöhnlicher Ausgang an dieselbe IBAN bleibt privat und ohne Hinweis: Das Wort allein deutet nichts um, aber ohne Wort geschieht nichts
  const shop = plan(back(85000, { reversal: false, purpose: 'Rechnung 4711' }), stored, [], 'zwei')
  assert.deepEqual([shop.writes.transactions, shop.findings], [[], []])
})

test('#1558 Mischkonto: Miete und Rückgabe in derselben Datei, die Rückgabe folgt dem beantworteten Eingang', () => {
  const empty = stock()
  const r = read(statement([
    entry('2025-06-02', 85000, { counterpartyIban: STRANGER, counterpartyName: 'Paul Meier' }),
    entry('2025-06-05', -85000, { counterpartyIban: STRANGER, counterpartyName: 'Paul Meier', reversal: true }),
  ]))
  const asked = plan(r, empty)
  const [q] = asked.questions
  if (q?.type !== 'entry') assert.fail('Rückfrage zum Eingang erwartet')
  assert.deepEqual(asked.writes.transactions, [])
  const rent = plan(r, empty, [{ type: 'entry', key: q.key, as: 'rent', tenancyId: 't1' }])
  assert.deepEqual([rent.writes.transactions.map((t) => t.amountCents), rent.findings], [[85000, -85000], []])
  const privat = plan(r, empty, [{ type: 'entry', key: q.key, as: 'private' }])
  assert.deepEqual([privat.writes.transactions, privat.findings.length], [[], 1])
})

// Der Tag gibt keine Reihenfolge vor: Die Bank nennt die Rückgabe auch vor der Miete
test('#1558 Mischkonto: Miete und Rückgabe am selben Tag, in beiden Reihenfolgen und mit offener Frage', () => {
  const credit = entry('2025-06-02', 85000, { counterpartyIban: STRANGER, counterpartyName: 'Paul Meier' })
  const debit = entry('2025-06-02', -85000, { counterpartyIban: STRANGER, counterpartyName: 'Paul Meier', reversal: true })
  for (const entries of [[credit, debit], [debit, credit]]) {
    const r = read(statement(entries))
    const asked = plan(r, stock())
    const [q] = asked.questions
    if (q?.type !== 'entry') assert.fail('Rückfrage zum Eingang erwartet')
    // Solange die Frage offen ist, hängt die Rückgabe an ihr: kein Satz, der einen Eingang bestreitet
    assert.deepEqual([asked.writes.transactions, asked.findings], [[], []])
    const rent = plan(r, stock(), [{ type: 'entry', key: q.key, as: 'rent', tenancyId: 't1' }])
    assert.deepEqual([rent.writes.transactions.map((t) => t.amountCents), rent.findings], [entries.map((e) => e.amountCents), []])
    const privat = plan(r, stock(), [{ type: 'entry', key: q.key, as: 'private' }])
    assert.deepEqual([privat.writes.transactions, privat.findings.length], [[], 1])
  }
})

test('#1558 Mischkonto: Ein Eingang geht nur einmal zurück; jede Rückgabe braucht einen eigenen', () => {
  const stored = withRentFrom(STRANGER)
  const once = apply(stored, plan(back(85000), stored, [], 'zwei'))
  const twice = plan(back(85000, {}, '2025-06-20'), once, [], 'drei')
  assert.deepEqual([twice.writes.transactions, twice.findings.length], [[], 1])
  assert.match(twice.findings[0]?.message ?? '', /von ihr ist auf diesem Konto kein weiterer Eingang in dieser Höhe gespeichert/)
  // Zwei Rückgaben am selben Tag zu einem Eingang: nur eine
  const both = read(statement([1, 2].map((n) => entry('2025-06-12', -85000, { counterpartyIban: STRANGER, reversal: true, bankReference: `R${n}` }))))
  const p = plan(both, stored, [], 'zwei')
  assert.deepEqual([p.writes.transactions.length, p.findings.length], [1, 1])
  // Nach einer neuen Zahlung wieder eine; die mit Entgelt nimmt nicht den Eingang der anderen weg
  const other = withRentFrom(STRANGER, 86000)
  const pair: BankStock = { ...stored, transactions: [...stored.transactions, ...other.transactions.map((t) => ({ ...t, id: 'zweiter' }))] }
  const fee = apply(pair, plan(back(86000), pair, [], 'zwei'))
  assert.equal(plan(back(85000, {}, '2025-06-20'), fee, [], 'drei').writes.transactions.length, 1)
  // Eine gewöhnliche Auszahlung an dieselbe IBAN verbraucht keinen Eingang
  const paid: BankStock = { ...once, transactions: once.transactions.map((t) => (t.amountCents < 0 ? { ...t, reversal: false, purpose: 'Auslage' } : t)) }
  assert.equal(plan(back(85000, {}, '2025-06-20'), paid, [], 'drei').writes.transactions.length, 1)
})

test('#1558 Mischkonto: Eine Auszahlung mit „Kaution“ oder dem Guthaben einer Abrechnung im Zweck an eine unbekannte IBAN nennt die Vorschau; gespeichert wird sie nicht', () => {
  const out = (purpose: string, over: Partial<BankEntry> = {}) => plan(read(statement([entry('2025-06-13', -50000, { counterpartyIban: STRANGER, counterpartyName: 'Familie Braun', purpose, ...over })])), stock())
  for (const purpose of ['Rückzahlung Kaution', 'Kautionsrueckzahlung Whg 3', 'Guthaben Nebenkostenabrechnung 2024', 'Betriebskostenabrechnung 2024 Guthaben', 'Nebenkosten 2024\nGuthaben', 'Kaution abzüglich Kautionsversicherung']) {
    const p = out(purpose)
    assert.deepEqual(p.writes.transactions, [], purpose)
    assert.deepEqual(p.findings.map((f) => f.level), ['warning'], purpose)
    assert.match(p.findings[0]?.message ?? '', /^Am 13\.06\.2025 gingen 500,00 € an Familie Braun hinaus, im Zweck steht „.+“\. Die IBAN steht bei keinem Mietverhältnis\. Auf diesem Konto gilt der Ausgang deshalb als privat und wird nicht einzeln gespeichert\. /, purpose)
    assert.match(p.findings[0]?.message ?? '', /unter „Kautionen“.*„Nachzahlung oder Guthaben aus der Abrechnung“ mit Minus\.$/, purpose)
  }
  assert.match(out('Rückzahlung Kaution', { counterpartyIban: null, counterpartyName: null }).findings[0]?.message ?? '', /^Am 13\.06\.2025 gingen 500,00 € hinaus, im Zweck steht „Rückzahlung Kaution“\. Die Datei nennt dazu keine IBAN\. /)
  // Kein Hinweis: gewöhnlicher Ausgang, Guthaben ohne Abrechnung, eigenes Konto, bekannte IBAN (wird gespeichert), Vermietungskonto
  assert.deepEqual(out('Einkauf').findings, [])
  assert.deepEqual(out('Guthaben aufladen Mobilfunk').findings, [])
  for (const purpose of ['Kautionsversicherung Beitrag', 'Mietkautions-Versicherung 2025', 'Guthaben Kreditkarte Abrechnung 05', 'Kreditkartenabrechnung Mai Guthaben']) assert.deepEqual(out(purpose).findings, [], purpose)
  assert.deepEqual(out('Rückzahlung Kaution', { counterpartyIban: TENANT }).findings, [])
  assert.deepEqual(plan(read(statement([entry('2025-06-13', -50000, { counterpartyIban: STRANGER, purpose: 'Rückzahlung Kaution' })])), stock({ ownIbans: [STRANGER] })).findings, [])
  assert.deepEqual(plan(read(statement([entry('2025-06-13', -50000, { counterpartyIban: STRANGER, purpose: 'Rückzahlung Kaution' })])), stock({ accounts: [account('rental')] })).findings, [])
})

// ---------- Rückgabe neben gleich hohem Privaten (#1512) ----------
// Mit `Math.imul`: Ein Produkt über 2^53 verlöre Stellen, und die Folge wiederholte sich nach wenigen hundert Runden
const randomOf = (seed: number) => (n: number): number => {
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
type Event = { kind: 'rent' | 'return' | 'shop'; day: string; cents: number; who?: 1 | 2; ref?: string | null; purpose?: string; card?: boolean } // `card`: Kartenzahlung, der Laden steht ohne IBAN da
const SECOND_TENANT = 'DE44500105175407324931'
const eventXml = (own: 'full' | 'name' | 'none') => (e: Event): string => {
  const party = (role: 'Dbtr' | 'Cdtr', name: string | null, iban: string | null) => `<${role}>${name ? `<Nm>${name}</Nm>` : ''}</${role}>${iban ? `<${role}Acct><Id><IBAN>${iban}</IBAN></Id></${role}Acct>` : ''}`
  const [name, iban] = e.kind === 'shop' ? ['Laden', e.card ? null : STRANGER] : e.who === 2 ? ['Max Muster', SECOND_TENANT] : ['Erika Beispiel', TENANT]
  const me = [own === 'none' ? null : 'Vermieter', own === 'full' ? OWN : null] as const
  const parties = e.kind === 'shop' ? party('Dbtr', ...me) + party('Cdtr', name, iban) : party('Dbtr', name, iban) + party('Cdtr', ...me)
  return camtEntry(e.day, (e.cents / 100).toFixed(2), e.kind === 'rent' ? 'CRDT' : 'DBIT', `<TxDtls><RltdPties>${parties}</RltdPties><RmtInf><Ustrd>${e.purpose ?? (e.kind === 'shop' ? 'Einkauf' : 'Miete')}</Ustrd></RmtInf></TxDtls>`, e.ref ?? null, e.kind === 'return' ? RETURN_CODE : '')
}
const eventFile = (kind: '052' | '053', to: string, own: 'full' | 'name' | 'none', events: readonly Event[]) =>
  xmlOf(kind, to, events.map(eventXml(own)).join(''), ((500000 + events.reduce((a, e) => a + (e.kind === 'rent' ? e.cents : -e.cents), 0)) / 100).toFixed(2))
const bothTenants = (kind: 'mixed' | 'rental') => stock({ accounts: [account(kind)], tenancyIbans: [{ tenancyId: 't1', iban: TENANT }, { tenancyId: 't2', iban: SECOND_TENANT }] })
const RENT: Event = { kind: 'rent', day: '2025-06-02', cents: 85000, ref: 'M' }
const SHOP: Event = { kind: 'shop', day: '2025-06-04', cents: 85000, ref: 'A' }
const BACK: Event = { kind: 'return', day: '2025-06-04', cents: 85000, ref: 'B' }

test('#1512 Mischkonto: Die Rückgabe neben einem gleich hohen Einkauf wird gespeichert, gleich in welcher Reihenfolge', () => {
  for (const own of ['full', 'name', 'none'] as const) for (const later of [[RENT, BACK, SHOP], [RENT, SHOP, BACK]]) {
    const at = `${own}, ${later.map((e) => e.kind).join()}`
    const empty = bothTenants('mixed')
    const first = apply(empty, plan(eventFile('053', '2025-06-04', own, [RENT, SHOP]), empty))
    const p = plan(eventFile('053', '2025-06-30', own, later), first, [], 'zwei')
    assert.deepEqual([p.writes.transactions.map((t) => [t.amountCents, t.counterpartyIban, t.reversal]), p.questions], [[[-85000, TENANT, true]], []], at)
    // Nach dem Tagesbericht wird gefragt; die Rückfrage nennt den Mieter, und „kommt dazu“ speichert
    const report = apply(empty, plan(eventFile('052', '2025-06-04', own, [RENT, SHOP]), empty))
    const month = eventFile('053', '2025-06-30', own, later)
    const asks = plan(month, report, [], 'zwei')
    const lines = asks.questions.flatMap((q) => (q.type === 'line' ? [q] : []))
    for (const q of lines) assert.deepEqual([q.counterpartyName, q.counterpartyIban], ['Erika Beispiel', TENANT], at)
    const done = plan(month, report, lines.map((q) => ({ type: 'line', key: q.key, separate: true })), 'zwei')
    assert.deepEqual([done.writes.transactions.map((t) => [t.amountCents, t.counterpartyIban]), done.questions], [[[-85000, TENANT]], []], at)
  }
})

test('#1512: Neben einer anderen Zahlung des Mieters oder einem gleich hohen Ausgang bleibt die Rückgabe aus 0.29.0 bekannt', () => {
  const others: Record<string, Event> = { miete: { ...RENT, day: BACK.day, cents: 120000 }, betrag: { ...BACK, cents: 9000, ref: 'C' }, einkauf: SHOP }
  for (const [name, other] of Object.entries(others)) for (const ref of ['B', null]) for (const kind of ['mixed', 'rental'] as const) {
    const events = [{ ...other, ref: ref && other.ref }, { ...BACK, ref }]
    const empty = bothTenants(kind)
    const fresh = apply(empty, plan(eventFile('053', '2025-06-10', 'name', events), empty))
    // Die andere Zahlung des Mieters steht schon mit der heutigen Gegenseite da
    const old = { ...by029(fresh), transactions: fresh.transactions.flatMap((t) => (t.amountCents !== -85000 || t.counterpartyIban === STRANGER ? [t] : kind === 'mixed' ? [] : from029({ ...fresh, transactions: [t] }).transactions)) }
    for (const format of ['053', '052'] as const) nothingNew(plan(eventFile(format, '2025-06-10', 'name', events), old, [], 'zwei'), `${name}, ${ref}, ${kind}, ${format}`)
  }
})

test('#1512: An einem neuen Tag gilt gleich die heutige Gegenseite, auch neben einem MT940-Auszug in derselben Datei', () => {
  const mt = readMt940([':20:X', `:25:${OWN}`, ':28C:1/1', ':60F:C250601EUR5000,00', ':61:2506040604D850,00NRTINONREF', `:86:109?00RUECKLASTSCHRIFT?20SVWZ+Miete?31${TENANT}?32Erika Beispiel`, ':62F:C250610EUR4150,00'].join('\n'))
  const camt = eventFile('053', '2025-06-10', 'name', [{ ...BACK, ref: null }])
  for (const kind of ['mixed', 'rental'] as const) {
    const p = plan({ ...camt, statements: [...camt.statements, ...mt.statements] }, bothTenants(kind))
    assert.deepEqual([p.writes.transactions.map((t) => [t.amountCents, t.counterpartyIban]), p.questions], [[[-85000, TENANT]], []], kind)
  }
})

// Die Datei so gelesen wie in 0.29.0: Gegenseite, Kennzeichen und Fingerabdruck von damals
const readBy029 = (r: BankReadResult): BankReadResult => ({ ...r, statements: r.statements.map((s) => ({ ...s, entries: s.entries.map((e) => {
  if (!e.formerParty) return e
  const { formerParty, ...rest } = e
  const old = { ...rest, reversal: false, counterpartyName: formerParty.name, counterpartyIban: formerParty.iban }
  return { ...old, fingerprint: fingerprintOf(old) }
}) })) })

test('#1512: Kommt zu Rückgaben aus 0.29.0 eine gleiche dazu, fragt die Vorschau nur nach denen, die offen sind', () => {
  const asked = (kind: 'mixed' | 'rental', first: BankReadResult, second: BankReadResult) => {
    const empty = bothTenants(kind)
    const p = plan(second, by029(apply(empty, plan(readBy029(first), empty))), [], 'zwei')
    return [p.writes.transactions.map((t) => t.amountCents), p.questions.map((q) => (q.type === 'line' ? [q.purpose, q.count] : q.type))]
  }
  // Mischkonto: Die alte steht nur in der Tagessumme. Welche von beiden sie ist, weiß niemand, gefragt wird nach beiden
  assert.deepEqual(asked('mixed', eventFile('052', '2025-06-04', 'name', [BACK]), eventFile('052', '2025-06-10', 'name', [BACK, { ...BACK, ref: 'C' }])), [[], [['Miete', 2]]])
  // Ohne Namen und Kennung der Bank trennt nur der Fingerabdruck die Miete von der Garage
  const [flat, garage] = [{ ...BACK, cents: 9000, ref: null }, { ...BACK, cents: 9000, ref: null, purpose: 'Garage' }]
  const short = eventFile('053', '2025-06-10', 'none', [garage, flat])
  const unbalanced = { ...short, statements: short.statements.map((s) => ({ ...s, openingBalanceCents: null, closingBalanceCents: null })) }
  assert.deepEqual(asked('rental', unbalanced, eventFile('053', '2025-06-10', 'none', [garage, garage, flat])), [[-9000], [['Garage', 1], ['Miete', 1]]])
})

test('#1512: Zu einer Rückgabe aus 0.29.0 kommt eine gleiche dazu: Auch beim dritten Einlesen stehen genau zwei da', () => {
  for (const own of ['name', 'none'] as const) for (const refs of [['B', 'C'], [null, null]] as const) for (const purposes of [['Miete', 'Miete'], ['Miete Mai', 'Miete Juni']] as const) {
    const [first, second] = [{ ...BACK, ref: refs[0], purpose: purposes[0] }, { ...BACK, ref: refs[1], purpose: purposes[1] }]
    const empty = bothTenants('rental')
    let s = by029(apply(empty, plan(readBy029(eventFile('053', '2025-06-04', own, [first])), empty)))
    for (const [sha, to, events] of [['zwei', '2025-06-10', [first, second]], ['drei', '2025-06-10', [second, first]], ['vier', '2025-06-30', [first, second, { ...RENT, day: '2025-06-20' }]]] as const) {
      const p = plan(eventFile('053', to, own, events), s, [], sha)
      s = apply(s, p)
      assert.deepEqual([s.transactions.filter((t) => t.amountCents < 0).length, p.questions], [2, []], `${own}, ${refs.join()}, ${purposes.join()}, ${sha}`)
    }
  }
})

test('#1512: Eine Rückgabe neben der eines anderen Mieters oder einem gleich hohen Einkauf fällt im Tagesbericht nicht still weg', () => {
  for (const other of [{ ...BACK, who: 2 as const, ref: 'A' }, SHOP]) for (const ref of ['B', null]) for (const first of ['053', '052'] as const) {
    const empty = bothTenants('rental')
    const s = apply(empty, plan(eventFile(first, '2025-06-04', 'none', [{ ...other, ref: ref && 'A' }]), empty))
    const p = plan(eventFile('052', '2025-06-10', 'none', [{ ...BACK, ref }]), s, [], 'zwei')
    assert.deepEqual([p.writes.transactions, p.questions.map((q) => (q.type === 'line' ? [q.counterpartyName, q.count] : q.type))], [[], [['Erika Beispiel', 1]]], `${other.kind}, ${ref}, ${first}`)
  }
  // Aus 0.29.0 fehlt der Mieter: Sprechen Kennung oder Zweck gegen dieselbe Rückgabe, wird gefragt
  const empty = bothTenants('rental')
  for (const first of ['053', '052'] as const) {
    const old = by029(apply(empty, plan(readBy029(eventFile(first, '2025-06-04', 'name', [{ ...BACK, who: 2, ref: 'A' }])), empty)))
    for (const next of [BACK, { ...BACK, ref: null, purpose: 'Garage' }]) assert.equal(plan(eventFile('052', '2025-06-10', 'name', [next]), old, [], 'zwei').questions.length, 1, `${first}, ${next.purpose}`)
    // Belegt der Saldo den Tag, ist sie es, auch mit einer neu vergebenen Kennung
    nothingNew(plan(eventFile('053', '2025-06-10', 'name', [{ ...BACK, who: 2 }]), old, [], 'zwei'), first)
  }
})

test('#1512: Der Umsatz aus 0.29.0 bekommt den Mieter der Zeile, die am besten passt, und keine, die schon mit dem Mieter dasteht', () => {
  const [erika, max] = [{ ...BACK, ref: 'B' }, { ...BACK, who: 2 as const, ref: 'C' }]
  const empty = bothTenants('rental')
  const oldThen = (old: Event, now: Event): BankStock => {
    const s = by029(apply(empty, plan(readBy029(eventFile('052', '2025-06-04', 'name', [old])), empty)))
    const p = plan(eventFile('052', '2025-06-04', 'name', [now]), empty, [], 'neu')
    return { ...s, imports: [...s.imports, ...p.writes.imports], days: [...s.days, ...p.writes.days], transactions: [...s.transactions, ...p.writes.transactions] }
  }
  // Ohne Kennung: Erika steht schon da, also ist die alte die von Max
  for (const [old, now] of [[max, erika], [erika, max]] as const) for (const list of [[erika, max], [max, erika]]) {
    const bare = (e: Event) => ({ ...e, ref: null })
    const p = plan(eventFile('053', '2025-06-10', 'name', list.map(bare)), oldThen(bare(old), bare(now)), [], 'zwei')
    assert.deepEqual([p.writes.transactions, p.questions], [[], []], `${old.who}, ${list[0]?.who}`)
  }
  // Dieselbe Kennung geht dem Umsatz vor, der den Mieter schon nennt
  const again = plan(eventFile('052', '2025-06-04', 'name', [erika]), oldThen(erika, { ...erika, ref: 'D' }), [], 'zwei')
  assert.deepEqual([again.writes.transactions, again.questions], [[], []])
  // Zwei Auszüge in einer Datei: Der mit derselben Kennung sagt, wessen Rückgabe es ist
  const s = by029(apply(empty, plan(readBy029(eventFile('053', '2025-06-04', 'name', [erika])), empty)))
  const [one, two] = [eventFile('053', '2025-06-10', 'name', [erika]), eventFile('052', '2025-06-04', 'name', [max])]
  for (const statements of [[...one.statements, ...two.statements], [...two.statements, ...one.statements]]) {
    const p = plan({ ...one, statements }, s, [], 'zwei')
    assert.deepEqual([...p.writes.transactions, ...p.questions].map((x) => ('counterpartyName' in x ? x.counterpartyName : null)), ['Max Muster'])
  }
})

// Auf dem Mischkonto stehen ein Einkauf und eine Rückgabe aus 0.29.0 nur in der Tagessumme. Eine gleich hohe Rückgabe am selben
// Tag gilt in einem Auszug ohne belegten Saldo deshalb als darin enthalten; ob es dieselbe ist, sagt der Bestand nicht. Nennt die Bank gar niemanden, gilt das
// auch auf dem Mietkonto für jeden gleich hohen Ausgang, bis der Kontoauszug beide zeigt.
const twinOfHidden = (all: readonly Item[], early: readonly Item[]): boolean => all.some((x) => {
  const wasEarly = early.some((h) => h === x || (h.kind === 'batch' && x.kind === 'batch' && h.parts === x.parts))
  return x.kind !== 'rent' && !wasEarly && early.some((h) => h.kind !== 'rent' && h.day === x.day && totalOf(h) === totalOf(x))
})

test('#1512 Invariante: Nennt die Bank die Seite des Vermieters nicht ganz, steht nie mehr da und fehlt nie still mehr als bei einer, die beide nennt', () => {
  const rnd = randomOf(Number(process.env.INV_SEED ?? 11))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const countOf = (list: readonly (readonly [string, number])[]) => { const out = new Map<string, number>(); for (const [d, c] of list) out.set(`${d}|${c}`, (out.get(`${d}|${c}`) ?? 0) + 1); return out }
  const over = (a: Map<string, number>, b: Map<string, number>) => [...a].some(([k, n]) => n > (b.get(k) ?? 0))
  const seen = { old: 0, rest: 0, asked: 0 }
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 500); round++) {
    const [refs, before029, kind, rest] = [rnd(2) === 0, rnd(2) === 0, pick(['mixed', 'rental'] as const), rnd(3) === 0]
    const all = Array.from({ length: 1 + rnd(5) }, (_, n): Event => ({ kind: pick(['rent', 'return', 'return', 'shop'] as const), day: pick(['2025-06-03', '2025-06-04']), cents: pick([85000, 85000, 9000]), who: pick([1, 1, 2] as const), ref: refs ? `R${n}` : null, purpose: pick(['Miete', 'Miete Juni']) }))
      .map((e) => (e.kind === 'shop' ? { ...e, purpose: 'Einkauf' } : e)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    const cut = pick(['2025-06-03', '2025-06-04'])
    const kept = all.filter((e) => e.day < cut || (e.day === cut && rnd(2) === 0))
    if (kept.length === 0) continue
    const [format, later] = [pick(['053', '052'] as const), rest ? '052' : pick(['053', '052'] as const)]
    const shown = (list: readonly Event[]) => list.filter((e) => kind === 'rental' || e.kind !== 'shop').map((e) => [e.day, e.kind === 'rent' ? e.cents : -e.cents] as const)
    const run = (own: 'full' | 'name' | 'none') => {
      const empty = bothTenants(kind)
      const first = eventFile(format, cut, own, kept)
      let s = apply(empty, plan(before029 ? readBy029(first) : first, empty))
      if (before029) s = by029(s)
      let silent = false
      const second = rest ? all.filter((e) => !kept.includes(e)) : all
      for (const [sha, r] of [['zwei', eventFile(later, '2025-06-10', own, second)], ['drei', eventFile(later, '2025-06-10', own, second)], ['vier', eventFile('053', '2025-06-30', own, all)]] as const) {
        const p = plan(r, s, [], sha)
        s = apply(s, p)
        if (p.questions.length > 0) seen.asked++
        // Auf dem Mischkonto stand eine Rückgabe aus 0.29.0 nie einzeln da
        const expected = shown(all.filter((e) => !(before029 && kind === 'mixed' && e.kind === 'return' && kept.includes(e))))
        silent ||= p.questions.length === 0 && p.findings.length === 0 && over(countOf(expected), countOf(s.transactions.map((t) => [t.bookingDate, t.amountCents])))
      }
      return { silent, tooMany: over(countOf(s.transactions.map((t) => [t.bookingDate, t.amountCents])), countOf(shown(all))) }
    }
    const own = pick(['name', 'none'] as const)
    const [bare, full] = [run(own), run('full')]
    if (before029) seen.old++
    if (rest) seen.rest++
    const at = JSON.stringify({ round, before029, kind, rest, format, later, cut, kept: kept.map((e) => all.indexOf(e)), all })
    assert.ok(!bare.tooMany || full.tooMany, `zu viel: ${at}`)
    // In 0.29.0 fehlte der Mieter: Dieselbe Rückgabe zweier Mieter ist dort nicht zu unterscheiden
    if (!(before029 && (kind === 'mixed' || own === 'none') && twinOfHidden(all, kept)) && !(before029 && new Set(all.filter((e) => e.kind === 'return').map((e) => e.who)).size > 1)) assert.ok(!bare.silent || full.silent, `still weniger: ${at}`)
  }
  assert.ok(Object.values(seen).every((n) => n > 50), JSON.stringify(seen))
})

// Sammler, MT940 und CSV zu denselben Umsätzen. `sumOnly`: Die Bank nennt vom Sammler nur die Summe, wie MT940 und CSV immer.
type Part = { cents: number; who: 1 | 2; purpose?: string }
type Item = Event | { kind: 'batch'; day: string; ref?: string | null; parts: readonly Part[]; sumOnly?: boolean }
type Source = '052' | '053' | 'MT940' | 'CSV'
const isCamt = (source: Source | undefined): boolean => source === '052' || source === '053'
const totalOf = (x: Item): number => (x.kind === 'batch' ? -x.parts.reduce((a, q) => a + q.cents, 0) : x.kind === 'rent' ? x.cents : -x.cents)
const PEOPLE = { 1: ['Erika Beispiel', TENANT], 2: ['Max Muster', SECOND_TENANT] } as const
const itemXml = (own: 'full' | 'name' | 'none') => (x: Item): string => {
  if (x.kind !== 'batch') return eventXml(own)(x)
  const inside = x.parts.map((q) => {
    const xml = eventXml(own)({ kind: 'return', day: x.day, ...q })
    return (/<TxDtls>.*<\/TxDtls>/s.exec(xml)?.[0] ?? assert.fail()).replace('<TxDtls>', `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${(q.cents / 100).toFixed(2)}</Amt></TxAmt></AmtDtls>${RETURN_CODE}`)
  })
  return camtEntry(x.day, (-totalOf(x) / 100).toFixed(2), 'DBIT', `<Btch><NbOfTxs>${x.parts.length}</NbOfTxs></Btch>${x.sumOnly ? '' : inside.join('')}`, x.ref ?? null, RETURN_CODE)
}
const itemFile = (source: Source, to: string, own: 'full' | 'name' | 'none', items: readonly Item[]): BankReadResult => {
  const closing = 500000 + items.reduce((a, x) => a + totalOf(x), 0)
  if (source === '052' || source === '053') return xmlOf(source, to, items.map(itemXml(own)).join(''), (closing / 100).toFixed(2))
  const comma = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
  const partyOf = (x: Item) => (x.kind === 'batch' ? ['', ''] as const : x.kind === 'shop' ? ['Laden', x.card ? '' : STRANGER] as const : PEOPLE[x.who ?? 1])
  const purposeOf = (x: Item) => (x.kind === 'batch' ? '' : x.purpose ?? (x.kind === 'shop' ? 'Einkauf' : 'Miete'))
  if (source === 'MT940') return readMt940([':20:X', `:25:${OWN}`, ':28C:1/1', ':60F:C250601EUR5000,00', ...items.flatMap((x) => {
    const [name, iban] = partyOf(x), day = x.day.slice(2).replaceAll('-', '')
    const [key, text] = x.kind === 'rent' ? ['NTRF', '166?00GUTSCHRIFT'] : x.kind === 'shop' ? ['NTRF', '116?00UEBERWEISUNG'] : ['NRTI', '109?00RUECKLASTSCHRIFT']
    return [`:61:${day}${day.slice(2)}${totalOf(x) > 0 ? 'C' : 'D'}${comma(Math.abs(totalOf(x)))}${key}${x.ref ?? 'NONREF'}`, `:86:${text}?20SVWZ+${purposeOf(x)}${iban ? `?31${iban}` : ''}${name ? `?32${name}` : ''}`]
  }), `:62F:C${to.slice(2).replaceAll('-', '')}EUR${comma(closing)}`].join('\n'))
  const german = (d: string) => d.split('-').reverse().join('.')
  const table = readBankTable(Buffer.from(`Buchungstag;Valuta;Buchungstext;Verwendungszweck;Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Betrag;Währung;Auftragskonto\n${items.map((x) =>
    [german(x.day), german(x.day), x.kind === 'rent' ? 'GUTSCHRIFT' : x.kind === 'shop' ? 'UEBERWEISUNG' : 'RÜCKLASTSCHRIFT', purposeOf(x), ...partyOf(x), comma(totalOf(x)), 'EUR', OWN].join(';')).join('\n')}\n`),
  { values: { allCredits: 'yes', ...Object.fromEntries(items.map((x) => [`complete:${x.day}`, 'yes'])) } }, { accounts: [], today: '2025-07-01' })
  assert.ok('read' in table && table.read)
  return table.read
}
const BATCH: Item = { kind: 'batch', day: '2025-06-04', parts: [{ cents: 85000, who: 1 }, { cents: 9000, who: 2 }] }
const amountsOf = (s: BankStock) => s.transactions.map((t) => t.amountCents).sort((a, b) => a - b)

test('#1512: Ein Sammler aus 0.29.0 und eine gleich hohe einzelne Rückgabe bleiben auseinander, beim erneuten Einlesen kommt nichts dazu', () => {
  const single = { kind: 'return', day: '2025-06-04', cents: 85000, who: 2 } as const
  for (const own of ['name', 'none', 'full'] as const) for (const source of ['053', '052'] as const) for (const items of [[BATCH, single], [single, BATCH], [BATCH, { ...single, who: 1 }]] satisfies Item[][]) {
    const empty = bothTenants('rental')
    const file = itemFile(source, '2025-06-10', own, items)
    const s = by029(apply(empty, plan(readBy029(file), empty)))
    assert.equal(s.transactions.length, 3)
    const p = plan(file, s, [], 'neu geladen')
    assert.deepEqual([p.writes.transactions, p.questions], [[], []], `${own}, ${source}, ${items[0]?.kind}`)
  }
})

test('#1512: Steht vom Sammler nur die Summe da, wird eine einzelne Rückgabe daneben nicht aus seinen Posten noch einmal gespeichert', () => {
  for (const own of ['name', 'none', 'full'] as const) for (const cents of [9000, 85000]) for (const first of ['052', '053'] as const) for (const source of ['052', '053'] as const) {
    const items: Item[] = [BATCH, { kind: 'return', day: '2025-06-04', cents, who: 1 }]
    const empty = bothTenants('rental')
    const s = by029(apply(empty, plan(readBy029(itemFile(first, '2025-06-10', own, items.map((x) => ({ ...x, sumOnly: true })))), empty)))
    const p = plan(itemFile(source, '2025-06-10', own, items), s, [], 'mit Posten')
    const total = (list: BankStock) => amountsOf(list).reduce((a, c) => a + c, 0)
    assert.equal(total(apply(s, p)), total(s), `${own}, ${cents}, ${first} dann ${source}`)
  }
})

test('#1512: Eine Rückgabe aus 0.29.0 ist auch in MT940 und CSV bekannt, beim zweiten wie beim dritten Einlesen', () => {
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1 }
  const shop: Item = { kind: 'shop', day: '2025-06-04', cents: 9000 }
  for (const own of ['name', 'none', 'full'] as const) for (const source of ['MT940', 'CSV'] as const) {
    const empty = bothTenants('rental')
    let s = by029(apply(empty, plan(readBy029(itemFile('052', '2025-06-04', own, [back])), empty)))
    const file = itemFile(source, '2025-06-10', own, [back, shop])
    const first = plan(file, s, [], 'zwei')
    s = apply(s, plan(file, s, first.questions.flatMap((q): ImportDecision[] => (q.type === 'line' ? [{ type: 'line', key: q.key, separate: q.counterpartyName === 'Laden' }] : [])), 'zwei'))
    assert.deepEqual(amountsOf(s), [-85000, -9000], `${own}, ${source}, zweites`)
    const again = plan(file, s, [], 'drei')
    assert.deepEqual([again.writes.transactions, again.questions], [[], []], `${own}, ${source}, drittes`)
  }
})

test('#1512: Die Rückfrage nennt den gespeicherten Umsatz, wie er im Bestand steht', () => {
  const empty = bothTenants('rental')
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1 }
  const s = by029(apply(empty, plan(readBy029(itemFile('052', '2025-06-04', 'name', [back])), empty)))
  const p = plan(itemFile('052', '2025-06-10', 'name', [{ ...back, purpose: 'Miete Juni' }]), s, [], 'zwei')
  assert.deepEqual(p.questions.map((q) => (q.type === 'line' ? [q.counterpartyName, q.other?.counterpartyName, q.other?.counterpartyIban] : q.type)), [['Erika Beispiel', 'Vermieter', null]])
})

test('#1512: Eine Kartenzahlung ohne IBAN und eine gleich hohe Rückgabe werden nicht verwechselt', () => {
  const card: Item = { kind: 'shop', day: '2025-06-04', cents: 85000, card: true }
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1 }
  const empty = bothTenants('rental')
  const olds: readonly Item[] = [card, back]
  const orders: readonly (readonly Item[])[] = [[card, back], [back, card]]
  const missing = (own: 'full' | 'name' | 'none', source: Source, to: string, old: Item, items: readonly Item[]): (string | null)[] => {
    const s = by029(apply(empty, plan(readBy029(itemFile('053', to, own, [old])), empty)))
    const p = plan(itemFile(source, '2025-06-10', own, items), s, [], 'zwei')
    return [...p.writes.transactions, ...p.questions.flatMap((q) => (q.type === 'line' ? [q] : []))].map((x) => x.counterpartyName).sort()
  }
  for (const own of ['name', 'none', 'full'] as const) for (const source of ['053', 'MT940', 'CSV'] as const) for (const old of olds) for (const items of orders) {
    const at = `${own}, ${source}, ${old.kind}, ${items[0]?.kind}`
    assert.deepEqual(missing(own, source, '2025-06-04', old, items), [old === card ? 'Erika Beispiel' : 'Laden'], at)
    // Zeigte schon der frühere Auszug den ganzen Tag, gilt, was bei einer Bank gilt, die beide Seiten nennt
    assert.deepEqual(missing(own, source, '2025-06-10', old, items), missing('full', source, '2025-06-10', old, items), `ganzer Tag, ${at}`)
  }
  // Nennt die Bank niemanden, gehört die gespeicherte Zeile zur Rückgabe: Gefragt wird nach ihr, der Einkauf ist neu
  const s = by029(apply(empty, plan(readBy029(itemFile('053', '2025-06-10', 'none', [back])), empty)))
  for (const items of orders) {
    const p = plan(itemFile('053', '2025-06-10', 'none', items), s, [], 'zwei')
    assert.deepEqual(p.writes.transactions.map((t) => t.counterpartyName), ['Laden'])
  }
})

test('#1512: Eine Rückgabe ohne Mieter, die schon als Rückgabe gelesen wurde, ist keine aus 0.29.0: keine Rückfrage beim nächsten Tagesbericht', () => {
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1 }
  const empty = bothTenants('rental')
  const file = itemFile('052', '2025-06-04', 'full', [back])
  const nameless = { ...file, statements: file.statements.map((x) => ({ ...x, entries: x.entries.map((e) => { const y = { ...e, counterpartyName: null, counterpartyIban: null }; return { ...y, fingerprint: fingerprintOf(y) } }) })) }
  const s = apply(empty, plan(nameless, empty))
  assert.deepEqual(s.transactions.map((t) => [t.reversal, t.counterpartyIban]), [[true, null]])
  for (const source of ['052', 'CSV'] as const) {
    const p = plan(itemFile(source, '2025-06-10', 'full', [{ ...back, purpose: 'Miete Juni' }]), s, [], 'zwei')
    assert.deepEqual([p.writes.transactions, p.questions], [[], []], source)
  }
})

test('#1512: Rückgabe und gleich hohe Auszahlung an denselben Mieter aus 0.29.0: Neu geladen kommt nichts dazu', () => {
  // Die Auszahlung als Ausgang an den Mieter, dazu die Rückgabe, die 0.29.0 beim Vermieter führte
  const both: Item[] = [{ kind: 'return', day: '2025-06-04', cents: 85000, who: 1, purpose: 'Miete Juni' }, { kind: 'shop', day: '2025-06-04', cents: 85000, purpose: 'Guthaben' }]
  const toTenant = (r: BankReadResult): BankReadResult => ({ ...r, statements: r.statements.map((x) => ({ ...x, entries: x.entries.map((e) => {
    if (e.purpose !== 'Guthaben') return e
    const paid = { ...e, counterpartyName: 'Erika Beispiel', counterpartyIban: TENANT }
    return { ...paid, fingerprint: fingerprintOf(paid) }
  }) })) })
  const empty = bothTenants('rental')
  for (const own of ['name', 'none'] as const) for (const items of [both, both.toReversed()]) for (const later of [items, items.toReversed()]) {
    const s = by029(apply(empty, plan(readBy029(toTenant(itemFile('053', '2025-06-10', own, items))), empty)))
    nothingNew(plan(toTenant(itemFile('053', '2025-06-10', own, later)), s, [], 'neu geladen'), `${own}, ${items[0]?.kind}, ${later[0]?.kind}`)
  }
})

// Eine Abhebung: Die Bank nennt niemanden
const nameless = (r: BankReadResult): BankReadResult => ({ ...r, statements: r.statements.map((x) => ({ ...x, entries: x.entries.map((e) => {
  if (e.purpose !== 'Abhebung') return e
  const bare = { ...e, counterpartyName: null, counterpartyIban: null }
  return { ...bare, fingerprint: fingerprintOf(bare) }
}) })) })
const CASH: Item = { kind: 'shop', day: '2025-06-04', cents: 85000, purpose: 'Abhebung' }

test('#1512: Zu einer Rückgabe aus 0.29.0 kommt eine gleich hohe Abhebung ohne Namen: Genau sie kommt dazu, auch beim nächsten Mal', () => {
  const empty = bothTenants('rental')
  for (const own of ['name', 'none'] as const) for (const refs of [true, false]) for (const order of [0, 1]) {
    const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1, purpose: 'Miete', ref: refs ? 'B' : null }
    const cash = { ...CASH, ref: refs ? 'C' : null }
    let s = by029(apply(empty, plan(readBy029(itemFile('053', '2025-06-04', own, [back])), empty)))
    for (const sha of ['zwei', 'drei']) {
      const p = plan(nameless(itemFile('053', '2025-06-10', own, order === 0 ? [back, cash] : [cash, back])), s, [], sha)
      s = apply(s, p)
      assert.deepEqual([s.transactions.map((t) => t.purpose).sort(), p.questions], [['Abhebung', 'Miete'], []], `${own}, ${refs}, ${order}, ${sha}`)
    }
  }
})

test('#1512: Ohne Bestand aus 0.29.0 gilt eine Abhebung ohne Namen nicht als die gleich hohe Rückgabe der nächsten CSV-Datei', () => {
  const empty = bothTenants('rental')
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1, purpose: 'Miete' }
  const s = apply(empty, plan(nameless(itemFile('CSV', '2025-06-04', 'full', [CASH])), empty))
  for (const items of [[CASH, back], [back, CASH]]) {
    const p = plan(nameless(itemFile('CSV', '2025-06-04', 'full', items)), s, [], 'zwei')
    assert.deepEqual([p.writes.transactions.map((t) => t.purpose), p.questions], [['Miete'], []])
  }
})

test('#1512: Kommt an einem abweichenden Tag etwas dazu, sagt die Vorschau nicht, der frühere Stand sei übernommen', () => {
  const empty = bothTenants('mixed')
  const back: Item = { kind: 'return', day: '2025-06-04', cents: 85000, who: 1, purpose: 'Miete Juni', ref: 'R1' }
  const s = by029(apply(empty, plan(readBy029(itemFile('053', '2025-06-04', 'name', [back])), empty)))
  const p = plan(itemFile('053', '2025-06-04', 'name', [back, { ...back, who: 2, purpose: 'Miete', ref: 'R2' }]), s, [], 'zwei')
  const said = p.findings.filter((f) => /sieht in dieser Datei anders aus/.test(f.message)).map((f) => f.message)
  assert.ok(p.writes.transactions.length > 0)
  assert.equal(said.length, 1)
  assert.match(said[0] ?? '', /Was schon eingelesen ist, bleibt; dazu kommt nur, was Mietfuchs noch nicht kannte;/)
})

// Mehrere Auszüge nacheinander, wie sie über die Monate zusammenkommen; jede Rückfrage wird nach dem beantwortet, was dasteht.
// Maßstab ist dieselbe Folge bei einer Bank, die beide Seiten nennt.
test('#1512 Invariante: Auch nach drei bis fünf Einlesungen mit Sammlern, Teilen, MT940, CSV und Rücknahme steht nie mehr da und fehlt nie still mehr', () => {
  const rnd = randomOf(Number(process.env.INV_SEED ?? 23))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  // Je Tag und Richtung die Summe: Ein Sammler steht mal als Summe da, mal in Posten
  const sums = (list: readonly { bookingDate: string; amountCents: number }[]) => { const out = new Map<string, number>(); for (const { bookingDate, amountCents } of list) { const k = `${bookingDate}|${amountCents > 0}`; out.set(k, (out.get(k) ?? 0) + Math.abs(amountCents)) } return out }
  const over = (a: Map<string, number>, b: Map<string, number>) => [...a].some(([k, n]) => n > (b.get(k) ?? 0))
  const rowOf = (x: Item) => ({ bookingDate: x.day, amountCents: totalOf(x) })
  const lookOf = (x: Item) => `${x.day}|${totalOf(x)}|${x.kind === 'batch' ? '' : `${x.kind === 'shop' ? 'Laden' : PEOPLE[x.who ?? 1][0]}|${x.purpose ?? 'Einkauf'}`}`
  const seen = { old: 0, batch: 0, table: 0, undone: 0, asked: 0 }
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 1000); round++) {
    const [refs, before029, kind] = [rnd(2) === 0, rnd(4) > 0, pick(['mixed', 'rental', 'rental'] as const)]
    const all = Array.from({ length: 2 + rnd(4) }, (_, n): Item => {
      const base = { day: pick(['2025-06-03', '2025-06-04']), ref: refs ? `R${n}` : null }
      if (rnd(3) === 0) return { kind: 'batch', ...base, parts: [{ cents: 85000, who: 1, purpose: 'Miete' }, { cents: pick([85000, 9000]), who: 2, purpose: 'Miete' }] }
      const what = pick(['rent', 'return', 'return', 'return', 'shop'] as const)
      return { kind: what, ...base, cents: pick([85000, 85000, 9000]), who: pick([1, 2] as const), purpose: what === 'shop' ? 'Einkauf' : pick(['Miete', 'Miete Juni']), ...(what === 'shop' && rnd(2) === 0 ? { card: true } : {}) }
    }).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    const count = 3 + rnd(3)
    const steps = Array.from({ length: count }, (_, n) => {
      const last = n === count - 1
      const shape = last ? 'all' : pick(['all', 'until', 'some', 'some'] as const)
      const cut = shape === 'until' ? pick(['2025-06-03', '2025-06-04']) : '2025-06-10'
      const items = shape === 'all' ? all : all.filter((x) => (shape === 'some' ? rnd(2) === 0 : x.day < cut || (x.day === cut && rnd(2) === 0)))
      const source: Source = last ? '053' : shape === 'some' ? '052' : n === 0 ? pick(['052', '053'] as const) : pick(['052', '053', 'MT940', 'CSV'] as const)
      const sumOnly = source === 'MT940' || source === 'CSV' || rnd(4) === 0
      return { source, cut, items: items.map((x): Item => (x.kind === 'batch' && sumOnly ? { ...x, sumOnly } : x)) }
    }).filter((x) => x.items.length > 0)
    const undoAt = rnd(4) === 0 ? 1 + rnd(count - 1) : -1
    // Auf dem Mischkonto gilt als privat, was keinen Mieter nennt: ein Einkauf, ein Sammler nur als Summe
    const shows = (x: Item) => kind === 'rental' || (x.kind !== 'shop' && !(x.kind === 'batch' && x.sumOnly))
    const run = (own: 'full' | 'name' | 'none') => {
      let s = bothTenants(kind)
      let [silent, tooMany] = [false, false]
      let early: readonly Item[] = [] // was 0.29.0 las
      const summed = new Set<readonly Part[]>() // Sammler, von denen ein Auszug nur die Summe nannte
      const log: string[] = []
      steps.forEach((step, n) => {
        const undone = n === undoAt ? s.imports.at(-1) : undefined
        if (undone) {
          s = { ...s, imports: s.imports.filter((i) => i !== undone), days: s.days.filter((d) => d.importId !== undone.id), transactions: s.transactions.filter((t) => t.importId !== undone.id) }
          if (s.imports.length === 0) early = []
        }
        const early029 = n === 0 && before029
        const file = itemFile(step.source, step.cut, own, step.items)
        const read = early029 ? readBy029(file) : file
        let p = plan(read, s, [], `s${n}`)
        // Auf dem Mischkonto steht eine Rückgabe ohne IBAN nur in der Tagessumme, die Vorschau hat darauf hingewiesen: bekannt
        const hidden = kind === 'mixed' ? all.filter((x) => (x.kind === 'batch' && summed.has(x.parts))
          || (own !== 'full' && isCamt(steps[0]?.source) && x.kind !== 'rent' && x.kind !== 'shop' && early.some((h) => h === x || (h.kind === 'batch' && x.kind === 'batch' && h.parts === x.parts)))) : []
        const known = [...hidden]
        const expected = step.items.filter((x) => {
          const at = known.findIndex((h) => lookOf(h) === lookOf(x) && h.ref === x.ref)
          if (at >= 0) known.splice(at, 1)
          return shows(x) && at < 0
        })
        const missing = over(sums(expected.map(rowOf)), sums(apply(s, p).transactions))
        silent ||= !early029 && missing && p.questions.length === 0 && p.findings.length === 0
        if (p.questions.length > 0) seen.asked++
        // Ehrliche Antwort: So viele fehlen von genau diesem Umsatz. Einer Zeile ohne den Mieter sieht niemand an, wessen sie ist:
        // Sie zählt für den, nach dem gefragt wird.
        const there = hidden.map(lookOf)
        const unnamed: string[] = []
        const batches = new Map<string, number>()
        for (const t of apply(s, p).transactions) {
          const bare = `${t.bookingDate}|${t.amountCents}|`
          if (t.batchTotalCents !== null) { const k = `${t.bookingDate}|${t.batchTotalCents}|`; batches.set(k, (batches.get(k) ?? 0) + 1 / (t.batchParts ?? 1)) }
          else if (t.purpose.startsWith('Miete') && (t.counterpartyName === null || t.counterpartyName === 'Vermieter')) unnamed.push(`${bare}${t.purpose}`)
          else there.push(t.counterpartyName === null ? bare : `${bare}${t.counterpartyName}|${t.purpose}`)
        }
        const answers = p.questions.map((q): ImportDecision => {
          if (q.type !== 'line') return assert.fail(q.type)
          const bare = `${q.bookingDate}|${q.amountCents}|`
          const look = q.counterpartyName === null ? bare : `${bare}${q.counterpartyName}|${q.purpose}`
          let extra = Math.min(q.count, step.items.filter((x) => lookOf(x) === look).length - there.filter((x) => x === look).length - Math.round(batches.get(look) ?? 0))
          for (; extra > 0 && unnamed.includes(`${bare}${q.purpose}`); extra--) unnamed.splice(unnamed.indexOf(`${bare}${q.purpose}`), 1)
          return extra > 0 ? { type: 'line', key: q.key, separate: true, extra } : { type: 'line', key: q.key, separate: false }
        })
        if (answers.length > 0) p = plan(read, s, answers, `s${n}`)
        s = apply(s, p)
        if (early029) {
          s = by029(s)
          early = step.items
        }
        for (const x of step.items) if (x.kind === 'batch' && x.sumOnly) summed.add(x.parts)
        tooMany ||= over(sums(s.transactions), sums(all.filter(shows).map(rowOf)))
        log.push(`${n} ${early029 ? '0.29.0 ' : ''}${step.source}${undone ? ' nach Rücknahme' : ''}: ${step.items.map((x) => `${all.findIndex((y) => y.ref === x.ref && lookOf(y) === lookOf(x))}${x.kind === 'batch' && x.sumOnly ? 's' : ''}`).join(' ')} | ${answers.map((a, i) => { const q = p.questions[i]; return `${q?.type === 'line' ? `${q.amountCents} ${q.counterpartyName}` : ''}=${'extra' in a ? a.extra : 0}` }).join(', ')} | ${s.transactions.map((t) => `${t.bookingDate.slice(8)}:${t.amountCents}${t.counterpartyName?.[0] ?? '?'}${t.batchTotalCents ? 'S' : ''}`).join(' ')}`)
      })
      return { silent, tooMany, log }
    }
    const own = pick(['name', 'none'] as const)
    const [bare, full] = [run(own), run('full')]
    if (before029) seen.old++
    if (all.some((x) => x.kind === 'batch')) seen.batch++
    if (steps.some((x) => x.source === 'MT940' || x.source === 'CSV')) seen.table++
    if (undoAt > 0) seen.undone++
    const at = () => `${round}, ${own}, ${kind}\n${all.map((x, n) => `${n}: ${x.kind} ${lookOf(x)} ${x.ref}`).join('\n')}\n${bare.log.join('\n')}\n-- beide Seiten\n${full.log.join('\n')}`
    assert.ok(!bare.tooMany || full.tooMany, `zu viel: ${at()}`)
    if (!(before029 && (kind === 'mixed' || own === 'none') && twinOfHidden(all, steps[0]?.items ?? []))) assert.ok(!bare.silent || full.silent, `still weniger: ${at()}`)
  }
  assert.ok(Object.values(seen).every((n) => n > 50), JSON.stringify(seen))
})

test('#1512 Invariante: Was gespeichert und was gefragt wird, hängt nicht an der Reihenfolge der Umsätze im Auszug', () => {
  const rnd = randomOf(Number(process.env.INV_SEED ?? 7))
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)] ?? assert.fail()
  const shuffled = <T>(list: readonly T[]): T[] => list.map((x) => [rnd(1e6), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x)
  let stored = 0
  for (let round = 0; round < 250; round++) {
    const own = pick(['full', 'name', 'none'] as const)
    const refs = rnd(2) === 0
    const all = Array.from({ length: 3 + rnd(4) }, (_, n): Event => ({ kind: pick(['rent', 'return', 'shop'] as const), day: pick(['2025-06-04', '2025-06-05']), cents: pick([85000, 85000, 9000]), who: pick([1, 2] as const), ref: refs ? `R${n}` : null }))
    const early = all.filter((e) => e.day === '2025-06-04').filter(() => rnd(2) === 0)
    for (const kind of ['mixed', 'rental'] as const) for (const format of ['053', '052'] as const) {
      const empty = bothTenants(kind)
      const base = apply(empty, plan(eventFile(format, '2025-06-04', own, early), empty))
      const old = kind === 'rental' ? base : { ...base, transactions: base.transactions.filter((t) => own === 'full' || t.amountCents > 0) }
      const results = [all, shuffled(all), shuffled(all)].map((list) => {
        list = [...list].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)) // nur innerhalb eines Tages vertauscht
        const p = plan(eventFile('053', '2025-06-30', own, list), old, [], 'zwei')
        stored += p.writes.transactions.length
        return JSON.stringify([p.writes.transactions.map((t) => [t.bookingDate, t.amountCents]).sort(), p.questions.map((q) => (q.type === 'line' ? [q.amountCents, q.count] : q.type)).sort()])
      })
      assert.deepEqual(new Set(results).size, 1, `${round}, ${kind}, ${format}, ${own}: ${results.join(' / ')}\n${JSON.stringify({ early, all })}`)
    }
  }
  assert.ok(stored > 1000)
})
