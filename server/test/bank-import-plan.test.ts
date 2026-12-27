// Kontoauszug einlesen, planen (#188): je Regel der Spec (docs/superpowers/specs/2026-11-12-kontoauszug-design.md,
// „Import“) ein Test mit ihrer Nummer im Namen, dazu die Invarianten. Die Auszüge sind erfunden und hier als
// Leseergebnis gebaut; den Weg durch den Leser prüft api-kontoauszug.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readMt940 } from '../src/bank/mt940.ts'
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
