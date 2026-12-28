// #1324: Überschneiden sich Auszüge in einem ZIP, zählt jeder Tag einmal. Die Auszüge sind erfunden und als Leseergebnis
// gebaut; den Weg über ein echtes ZIP prüft api-kontoauszug-zip.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverageOf, openDaysOf } from '../src/bank/coverage.ts'
import { planBankImport, type ImportDecision, type ImportPlan } from '../src/bank/importPlan.ts'
import type { BankAccount, BankStock } from '../src/bank/model.ts'
import AdmZip from 'adm-zip'
import { readBankFile } from '../src/bank/read.ts'
import { readBankTable } from '../src/bank/table.ts'
import { fingerprintOf, type BankEntry, type BankStatement } from '../src/bank/statement.ts'

const OWN = ['DE89370400440532013000', 'DE75512108001245126199']
const TENANT = 'DE02120300000000202051'

function entry(bookingDate: string, amountCents: number, purpose = 'Miete', over: Partial<BankEntry> = {}): BankEntry {
  const base = {
    bookingDate, valueDate: bookingDate, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: TENANT, ultimatePartyName: null,
    purpose, bankReference: null, endToEndId: null, reversal: false, bookingDateEstimated: false, batch: null, ...over,
  }
  return { ...base, fingerprint: fingerprintOf(base) }
}
const net = (entries: readonly BankEntry[]): number => entries.reduce((a, e) => a + e.amountCents, 0)

// Ein Tagesauszug über einen Zeitraum aus dem, was auf dem Konto steht, mit den Salden dazu
function statement(ledger: readonly BankEntry[], fromDate: string, toDate: string, over: Partial<BankStatement> = {}): BankStatement {
  const opening = net(ledger.filter((e) => e.bookingDate < fromDate))
  const entries = ledger.filter((e) => e.bookingDate >= fromDate && e.bookingDate <= toDate)
  return {
    format: 'camt.053', statementId: `${fromDate}/${toDate}`, accountIban: OWN[0] ?? null, accountOtherId: null, createdAt: null, fromWholeDay: true,
    fromDate, toDate, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), entries, ...over,
  }
}
// Ein Tagesbericht: ohne geltende Salden, erstellt am letzten Tag, der deshalb noch läuft
const report = (ledger: readonly BankEntry[], fromDate: string, toDate: string): BankStatement =>
  statement(ledger, fromDate, toDate, { format: 'camt.052', createdAt: `${toDate}T12:00:00+02:00`, openingBalanceCents: null, closingBalanceCents: null })

const account = (n: number): BankAccount => ({ id: `konto-${n}`, iban: OWN[n] ?? null, otherId: null, label: `Konto ${n}`, kind: 'rental', rentalConfirmedAt: '2025-01-01T00:00:00Z' })
const empty = (): BankStock => ({ accounts: [account(0), account(1)], imports: [], days: [], transactions: [], links: [], payers: [], tenancyIbans: [{ tenancyId: 't1', iban: TENANT }], ownIbans: [] })

let ids = 0
const plan = (statements: BankStatement[], stock: BankStock, sha = 'zip', decisions: ImportDecision[] = []): ImportPlan =>
  planBankImport({ statements, problems: [], pendingSkipped: 0 }, stock, decisions, { sha256: sha, name: 'auszuege.zip' }, () => `id-${++ids}`, '2025-08-01T08:00:00Z')
const apply = (s: BankStock, p: ImportPlan): BankStock =>
  ({ ...s, imports: [...s.imports, ...p.writes.imports], days: [...s.days, ...p.writes.days], transactions: [...s.transactions, ...p.writes.transactions],
    openLines: [...(s.openLines ?? []).filter((o) => !p.writes.openLines.removeIds.includes(o.id)), ...p.writes.openLines.add] })
const read = (...statements: BankStatement[]): BankStock => apply(empty(), plan(statements, empty()))
// Fragen, ob zwei Auszüge denselben Umsatz zeigen; ein Fall ist still, wenn es weder Frage noch Befund gibt
type LineQuestion = Extract<ImportPlan['questions'][number], { type: 'line' }>
const asked = (p: ImportPlan): LineQuestion[] => p.questions.filter((q) => q.type === 'line')
const trouble = (p: ImportPlan): number => p.findings.length + asked(p).length
const booked = (s: BankStock): string[] => s.transactions.map((t) => `${t.accountId} ${t.bookingDate} ${t.amountCents} ${t.purpose}`).sort()
const daysOf = (s: BankStock): string[] => s.days.map((d) => `${d.accountId} ${d.date} ${d.entryCount} ${d.creditCents} ${d.debitCents}`).sort()

const june = [entry('2025-06-02', 100), entry('2025-06-03', 85000), entry('2025-06-04', 700), entry('2025-06-05', 900)]
const bothWays = (statements: BankStatement[]): BankStatement[][] => [statements, [...statements].reverse()]

test('#1324 Tagesbericht bis zum 4. neben dem Tagesauszug bis zum 3.: jeder Tag einmal, die Salden bleiben', () => {
  for (const files of bothWays([report(june, '2025-06-01', '2025-06-04'), statement(june, '2025-06-01', '2025-06-03')])) {
    const s = read(...files)
    assert.deepEqual(s.transactions.map((t) => [t.bookingDate, t.amountCents]), [['2025-06-02', 100], ['2025-06-03', 85000]])
    // Der Tagesbericht hat einen eigenen Import nur für den laufenden Tag, der noch fehlt (#1321); die Tage davor brachte der Auszug (#1403)
    assert.deepEqual(s.imports.map((i) => [i.format, i.skippedDays]), [['camt.053', null], ['camt.052', [{ day: '2025-06-04' }, { day: '2025-06-02', known: true }, { day: '2025-06-03', known: true }]]])
    assert.deepEqual(openDaysOf(s.imports, new Set(s.days.map((d) => d.date)))?.days, ['2025-06-04'])
    const next = apply(s, plan([statement(june, '2025-06-04', '2025-06-05')], s, 'danach'))
    assert.deepEqual(coverageOf(next.imports), { from: '2025-06-01', to: '2025-06-05' })
  }
})

test('#1437 ein Auszug, der nur seine Salden brachte, redet beim Abgleich nicht mit: noch einmal eingelesen, fragt er nichts', () => {
  const rows = [entry('2025-06-03', 200), entry('2025-06-03', -100)]
  const known = read(report(rows, '2025-06-01', '2025-06-10'))
  // Eine Seite ohne Zeitraum: Als eigene Quelle sähe sie beim zweiten Mal wie eine andere Seite desselben Auszugs aus
  const page = [statement(rows, '2025-06-03', '2025-06-03', { statementId: 'M', fromDate: null, toDate: null })]
  const first = plan(page, known, 'seite')
  assert.deepEqual([trouble(first), first.writes.imports.length, first.writes.days], [0, 1, []])
  const again = plan(page, apply(known, first), 'seite')
  assert.deepEqual([trouble(again), again.writes.imports, again.writes.days], [1, [], []], again.findings.map((f) => f.message).join())
  assert.match(again.sentence, /schon eingelesen/)
})

test('#1449 gleiche Zahlungen eines Tages sind eine Frage, und was schon übernommen ist, zählt mit', () => {
  // Zwei Mieten vom 03.06.; eine hat die Bank erst am 09.06. gebucht, nur sie steht im ersten Auszug
  const rent = entry('2025-06-03', 850)
  const known = read(statement([rent], '2025-06-05', '2025-07-04', { entries: [rent], openingBalanceCents: 850, closingBalanceCents: 1700 }))
  const month = [statement([rent, rent], '2025-05-20', '2025-06-19')]
  // Der Vermieter sieht auf seinem Konto zwei
  const answer = (q: LineQuestion): ImportDecision => ({ type: 'line', key: q.key, separate: 2 - (q.counted ?? 0) > 0, extra: Math.max(0, 2 - (q.counted ?? 0)) })
  const asking = asked(plan(month, known, 'monat'))
  assert.equal(asking.length, 1)
  const answered = plan(month, known, 'monat', asking.map(answer))
  const after = apply(known, answered)
  assert.deepEqual([answered.questions, after.transactions.length], [[], 2])
  assert.deepEqual(plan(month, after, 'monat').questions, [])
  // Zeigen zwei Auszüge einer Datei sie, ist es auch dann eine Frage
  const both = plan([...month, statement([rent], '2025-05-10', '2025-06-08')], known, 'beide')
  assert.equal(asked(both).length, 1)
  assert.equal(apply(known, plan([...month, statement([rent], '2025-05-10', '2025-06-08')], known, 'beide', asked(both).map(answer))).transactions.length, 2)
})

// Zwei echte Mieten vom 03.06., eine davon erst am 09.06. gebucht; der Vermieter zählt auf seinem Konto zwei
const totalOf = (real: number) => (q: LineQuestion): ImportDecision => {
  const extra = real - (q.counted ?? 0)
  assert.ok(extra >= 0 && extra <= q.count, `${real} ist nicht einzugeben: ${q.counted} bis ${(q.counted ?? 0) + q.count}`)
  return { type: 'line', key: q.key, separate: extra > 0, extra }
}
const named = (name: string | null, purpose: string, over: Partial<BankEntry> = {}): BankEntry => entry('2025-06-03', 85000, purpose, { counterpartyName: name, ...over })

test('#1449 dieselbe Zahlung in anderer Schreibung zählt mit: Großbuchstaben, gekürzter Text, CSV ohne IBAN', () => {
  const rent = named('Erika Beispiel', 'Miete Juni Wohnung 2')
  const both = read(statement([rent, rent], '2025-06-01', '2025-06-10'))
  const late = (format: BankStatement['format'], e: BankEntry): BankStatement => statement([e], '2025-06-05', '2025-06-20', { format, entries: [e], openingBalanceCents: 85000, closingBalanceCents: 170000 })
  const same: [string, BankStatement][] = [
    ['groß', late('mt940', named('ERIKA BEISPIEL', 'MIETE JUNI WOHNUNG 2'))],
    ['gekürzt', late('mt940', named('Erika Beispiel', 'Miete Juni Woh'))],
    ['groß im selben Format', late('camt.053', named('ERIKA BEISPIEL', 'MIETE JUNI WOHNUNG 2'))],
    ['selbes Format ohne IBAN', late('camt.053', named('Erika Beispiel', 'Miete Juni Wohnung 2', { counterpartyIban: null }))],
  ]
  for (const [label, s] of same) {
    const asking = asked(plan([s], both, 'zwei'))
    assert.deepEqual(asking.map((q) => [q.count, q.counted]), [[1, 2]], label)
    assert.equal(apply(both, plan([s], both, 'zwei', asking.map(totalOf(2)))).transactions.length, 2, label)
  }
  // Umgekehrt: Erst steht die nachgebuchte da, dann kommen beide
  const one = read(late('mt940', named('ERIKA BEISPIEL', 'MIETE JUNI WOHNUNG 2')))
  const month = [statement([rent, rent], '2025-06-01', '2025-06-10')]
  const asking = asked(plan(month, one, 'monat'))
  assert.equal(apply(one, plan(month, one, 'monat', asking.map(totalOf(2)))).transactions.length, 2)
})

test('#1449 dieselbe Zahlung in zwei Schreibungen aus zwei Auszügen einer Datei ist eine Frage', () => {
  const [rent, loud] = [named('Erika Beispiel', 'Miete Juni'), named('ERIKA BEISPIEL', 'MIETE JUNI')]
  const known = read(statement([rent], '2025-06-05', '2025-07-04', { entries: [rent], openingBalanceCents: 85000, closingBalanceCents: 170000 }))
  const both = [statement([rent, rent], '2025-05-20', '2025-06-19'), statement([loud], '2025-05-10', '2025-06-08')]
  const asking = asked(plan(both, known, 'beide'))
  assert.equal(asking.length, 1)
  assert.equal(apply(known, plan(both, known, 'beide', asking.map(totalOf(2)))).transactions.length, 2)
})

test('#1449 zwei offene Zeilen in zwei Schreibungen: eine Frage, nicht zwei', () => {
  const [rent, loud] = [named('Erika Beispiel', 'Miete Juni'), named('ERIKA BEISPIEL', 'MIETE JUNI')]
  const known = read(statement([rent], '2025-06-01', '2025-06-04'))
  const late = (e: BankEntry, fromDate: string, toDate: string, over: Partial<BankStatement>): BankStatement => statement([e], fromDate, toDate, { entries: [e], openingBalanceCents: 90000, closingBalanceCents: 175000, ...over })
  const both = [late(rent, '2025-06-05', '2025-06-20', {}), late(loud, '2025-06-07', '2025-07-10', { format: 'mt940' })]
  assert.deepEqual(asked(plan(both, known, 'beide')).map((q) => [q.count, q.counted]), [[2, 1]])
})

test('#1449 Miete und Garage desselben Mieters am selben Tag zählen getrennt', () => {
  const [rent, garage] = [named('Erika Beispiel', 'Miete Juni'), named('Erika Beispiel', 'Garage')]
  const known = read(statement([rent, garage], '2025-06-01', '2025-06-10'))
  const late = [statement([rent], '2025-06-05', '2025-06-20', { format: 'mt940', entries: [rent], openingBalanceCents: 170000, closingBalanceCents: 255000 })]
  assert.deepEqual(asked(plan(late, known, 'nach')).map((q) => [q.purpose, q.counted, q.other?.purpose]), [['Miete Juni', 1, 'Miete Juni']])
  // Nur die Garage steht da, und die Miete ist neu: Die Frage nennt die Garage, zählt sie aber nicht mit
  const other = read(statement([garage], '2025-06-01', '2025-06-10'))
  assert.deepEqual(asked(plan(late, other, 'nach')).map((q) => [q.count, q.counted, q.other?.purpose]), [[1, undefined, 'Garage']])
  // Nennt der andere Auszug den Text wörtlich, ist der ähnliche dort eine andere Zahlung
  const [z1, z10] = [named('Erika Beispiel', 'Rate 1'), named('Erika Beispiel', 'Rate 10')]
  const rates = read(statement([z1, z10], '2025-06-01', '2025-06-10'))
  const rate = [statement([z10], '2025-06-05', '2025-06-20', { format: 'mt940', entries: [z10], openingBalanceCents: 170000, closingBalanceCents: 255000 })]
  assert.deepEqual(asked(plan(rate, rates, 'nach')).map((q) => q.counted), [1])
})

test('#1449 private Umsätze eines Mischkontos: Die Frage nennt keine Zahl', () => {
  const mixed = { ...empty(), accounts: [{ ...account(0), kind: 'mixed' as const, rentalConfirmedAt: null }] }
  const shop = entry('2025-06-03', -4200, 'Einkauf', { counterpartyIban: 'DE91100000000123456789', counterpartyName: 'Laden' })
  // Beide Auszüge in einer Datei: Die erste Zeile gilt, und zur zweiten kommt die Frage
  const both = [statement([shop], '2025-06-01', '2025-06-08'), statement([shop], '2025-06-05', '2025-06-20', { entries: [shop], openingBalanceCents: -9000, closingBalanceCents: -13200 })]
  assert.deepEqual(asked(plan(both, mixed, 'b')).map((q) => [q.count, q.other?.purpose, 'counted' in q]), [[1, 'Einkauf', false]])
})

test('#1459 Schließen die Salden zweier Formate aneinander an, ist eine gleiche Zahlung eine Frage und fehlt nicht still', () => {
  // Zwei Mieten: eine am 03.06. gebucht, die andere erst am 11.06. mit Buchungstag 03.06.
  const [first, late] = [named('Erika Beispiel', 'Miete'), named('Erika Beispiel', 'Miete')]
  const camt = statement([first], '2025-06-01', '2025-06-08', { entries: [first], openingBalanceCents: 0, closingBalanceCents: 85000 })
  const mt940 = statement([late], '2025-06-03', '2025-06-24', { format: 'mt940', entries: [late], openingBalanceCents: 85000, closingBalanceCents: 170000 })
  for (const [a, b] of [[camt, mt940], [mt940, camt]] as const) {
    const known = read(a)
    const asking = asked(plan([b], known, 'zweite'))
    assert.deepEqual(asking.map((q) => [q.count, q.counted]), [[1, 1]])
    assert.equal(apply(known, plan([b], known, 'zweite', asking.map((q) => ({ type: 'line', key: q.key, separate: true })))).transactions.length, 2)
  }
  // Derselbe Abschnitt in beiden Formaten bleibt still
  assert.equal(trouble(plan([{ ...camt, format: 'mt940' }], read(camt), 'kopie')), 0)
})

// Einen Import zurücknehmen, wie es die Datenbank tut
const without = (s: BankStock, importId: string | undefined): BankStock => ({
  ...s, imports: s.imports.filter((i) => i.id !== importId), days: s.days.filter((d) => d.importId !== importId), transactions: s.transactions.filter((t) => t.importId !== importId),
  openLines: (s.openLines ?? []).filter((o) => o.importId !== importId).map((o) => (o.sameAsImportId === importId ? { ...o, sameAsImportId: null } : o)),
})
const mixedStock = (): BankStock => ({ ...empty(), accounts: [{ ...account(0), kind: 'mixed' as const, rentalConfirmedAt: null }] })
// Ein Auszug mit Nachgebuchtem: Seine Umsätze stehen da, gleich an welchem Tag
const showing = (entries: BankEntry[], from: string, to: string, opening: number, over: Partial<BankStatement> = {}): BankStatement =>
  statement(entries, from, to, { entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), ...over })
const daily = (entries: BankEntry[], from: string, to: string, createdAt: string): BankStatement =>
  showing(entries, from, to, 0, { format: 'camt.052', createdAt, openingBalanceCents: null, closingBalanceCents: null })
const shopping = (cents: number): BankEntry => entry('2025-06-03', cents, 'Einkauf', { counterpartyIban: 'DE91100000000123456789', counterpartyName: 'Laden' })
const yes = (q: LineQuestion): ImportDecision => ({ type: 'line', key: q.key, separate: true, extra: q.count })

test('#1459 Mischkonto: Nach dem Zurücknehmen verschwindet die Zahlung eines Mieters nicht in der Summe des Privaten', () => {
  // Auch nicht bei genau gleichem Betrag: Die Summe füllt schon der private Umsatz derselben Datei
  for (const cents of [-31900, -30000]) {
    const files = [showing([entry('2025-06-03', -30000, 'Erstattung')], '2025-06-12', '2025-06-30', 0), daily([shopping(cents)], '2025-06-01', '2025-06-06', '2025-06-07T08:00:00+02:00')]
    const all = apply(mixedStock(), plan(files, mixedStock(), 'zip', asked(plan(files, mixedStock(), 'zip')).map(yes)))
    assert.equal(all.transactions.length, 1)
    const back = without(all, all.transactions[0]?.importId)
    const again = plan(files, back, 'zip')
    assert.deepEqual([again.writes.transactions.map((t) => t.amountCents), asked(again).length], [[-30000], 0], String(cents))
    const after = apply(back, again)
    assert.deepEqual(daysOf(after), daysOf(all))
    assert.equal(asked(plan(files, after, 'zip')).length, 0)
  }
})

test('#1459 Mischkonto: Passt die Zahlung eines Mieters in die Tagessumme des Privaten, fragt Mietfuchs, ob sie übernommen werden soll', () => {
  const rent = entry('2025-06-03', 85000)
  const late = [showing([rent], '2025-06-08', '2025-06-20', 175000)]
  const reported = (...sums: number[]): BankStock => apply(mixedStock(), plan([daily(sums.map(shopping), '2025-06-01', '2025-06-10', '2025-06-11T08:00:00+02:00')], mixedStock(), 'bericht'))
  // Ein privater Eingang mit anderem Betrag kann sie nicht sein: die gewöhnliche Frage nach einem Umsatz, den nur ein Auszug zeigt
  const income = (s: BankStock, cents: number): BankStock => ({ ...s, days: s.days.map((d) => ({ ...d, entryCount: d.entryCount + 1, creditCents: d.creditCents + cents })) })
  const other = income(reported(0), 90000)
  const single = { ...other, days: other.days.map((d) => ({ ...d, entryCount: 1 })) }
  assert.deepEqual(asked(plan(late, single, 'spaet')).map((q) => [q.other, q.privateSum]), [[null, undefined]])
  // Unter mehreren privaten weiß es niemand
  const several = asked(plan(late, other, 'spaet'))
  assert.deepEqual(several.map((q) => [q.count, q.privateSum, 'counted' in q]), [[1, true, false]])
  const taken = plan(late, other, 'spaet', several.map(yes))
  assert.deepEqual(taken.writes.transactions.map((t) => t.amountCents), [85000])
  assert.equal(plan(late, other, 'spaet', several.map((q) => ({ type: 'line', key: q.key, separate: false }))).writes.transactions.length, 0)
  // Privates bleibt ohne diese Frage und steht nie einzeln da
  const own = plan([showing([shopping(-4200)], '2025-06-08', '2025-06-20', 0)], reported(-4200, -1000), 'privat')
  assert.ok(asked(own).every((q) => q.privateSum === undefined))
  assert.equal(own.writes.transactions.length, 0)
})

test('#1459 Mischkonto: Auch die Miete eines noch unbekannten Zahlers verschwindet nicht ohne Frage in der Tagessumme', () => {
  const [refund, buy] = [entry('2025-06-03', 90000, 'Erstattung', { counterpartyIban: 'DE75512108001245126199', counterpartyName: 'Muster' }), shopping(-1000)]
  const rent = entry('2025-06-03', 85000, 'Miete Juni', { counterpartyIban: 'DE68210501700012345678', counterpartyName: 'Neue Mieterin' })
  const priv = (p: ImportPlan): ImportDecision[] => p.questions.flatMap((q) => (q.type === 'entry' ? [{ type: 'entry' as const, key: q.key, as: 'private' as const }] : []))
  const report = [daily([refund, buy], '2025-06-01', '2025-06-10', '2025-06-11T08:00:00+02:00')]
  const known = apply(mixedStock(), plan(report, mixedStock(), 'bericht', priv(plan(report, mixedStock(), 'bericht'))))
  const late = [showing([rent], '2025-06-12', '2025-06-20', 100000)]
  const first = plan(late, known, 'spaet')
  assert.deepEqual(asked(first).map((q) => [q.amountCents, q.privateSum]), [[85000, true]])
  // „Ja, übernehmen“: Dann fragt die Vorschau wie bei jedem unbekannten Eingang, wozu er gehört
  assert.deepEqual(plan(late, known, 'spaet', asked(first).map(yes)).questions.map((q) => q.type), ['entry'])
  // „Nein, sie ist privat“: gemerkt, ohne Betrag
  const no = apply(known, plan(late, known, 'spaet', asked(first).map((q) => ({ type: 'line', key: q.key, separate: false }))))
  assert.deepEqual([no.transactions.length, no.openLines?.map((o) => o.amountCents)], [0, [null]])
  assert.equal(plan(late, no, 'spaet').questions.length, 0)
  // Zeigt der nächste Auszug genau das Private dieses Tages, bleibt es ohne Frage
  assert.equal(plan([showing([refund, buy], '2025-06-01', '2025-06-30', 100000)], known, 'monat').questions.length, 0)
  // Ebenso eine Überweisung vom eigenen Konto
  const own = { ...known, ownIbans: ['DE68210501700012345678'] }
  assert.equal(plan(late, own, 'spaet').questions.length, 0)
})

const stranger = (day: string, cents: number, purpose = 'Miete Juni'): BankEntry => entry(day, cents, purpose, { counterpartyIban: 'DE68210501700012345678', counterpartyName: 'Neue Mieterin' })
// Der Vermieter ordnet jeden unbekannten Eingang ein, ohne sich den Zahler merken zu lassen: die neue Mieterin als Miete, den Rest als privat
const sorted = (p: ImportPlan): ImportDecision[] => p.questions.flatMap((q) => (q.type === 'entry' ? [{ type: 'entry' as const, key: q.key, as: q.counterpartyName === 'Neue Mieterin' ? 'rent' as const : 'private' as const }] : []))

test('#1459 Mischkonto: Ein zurückgenommener Auszug eines ZIPs bringt seine Miete wieder, auch wenn das Private eines anderen Auszugs an dem Tag steht', () => {
  // 01. bis 06.06. mit einem Einkauf am 03.06.; 07. bis 20.06. mit der nachgebuchten Miete einer noch unbekannten Mieterin vom 03.06.
  const files = [showing([shopping(-1000)], '2025-06-01', '2025-06-06', 100000), showing([stranger('2025-06-03', 85000)], '2025-06-07', '2025-06-20', 99000)]
  const all = apply(mixedStock(), plan(files, mixedStock(), 'zip', sorted(plan(files, mixedStock(), 'zip'))))
  assert.deepEqual([all.transactions.map((t) => t.amountCents), daysOf(all).length], [[85000], 2])
  const back = without(all, all.transactions[0]?.importId)
  const again = plan(files, back, 'zip')
  assert.deepEqual(again.questions.map((q) => q.type), ['entry'])
  const after = apply(back, plan(files, back, 'zip', sorted(again)))
  assert.deepEqual([after.transactions.map((t) => t.amountCents), daysOf(after)], [[85000], daysOf(all)])
  assert.equal(plan(files, after, 'zip').questions.length, 0)
})

test('#1459 Mischkonto: Passen zwei gleich hohe Eingänge verschiedener Zahler in die Tagessumme, wird nach beiden gefragt', () => {
  // Gespeichert ist ein privater Eingang von 850 €. Der Monatsauszug zeigt ihn und die Miete einer noch unbekannten Mieterin
  const refund = entry('2025-06-03', 85000, 'Erstattung', { counterpartyIban: 'DE91100000000123456789', counterpartyName: 'Laden' })
  const first = [showing([refund], '2025-06-12', '2025-06-18', 185000)]
  const known = apply(mixedStock(), plan(first, mixedStock(), 'woche', sorted(plan(first, mixedStock(), 'woche'))))
  assert.deepEqual([known.transactions.length, daysOf(known)], [0, ['konto-0 2025-06-03 1 85000 0']])
  for (const entries of [[refund, stranger('2025-06-03', 85000)], [stranger('2025-06-03', 85000), refund]]) for (const format of ['camt.053', 'mt940'] as const) {
    const month = [showing(entries, '2025-06-01', '2025-06-30', 100000, { format })]
    const asking = plan(month, known, 'monat')
    assert.deepEqual(asked(asking).map((q) => [q.counterpartyName, q.privateSum]).sort(), [['Laden', true], ['Neue Mieterin', true]], format)
    const lines = asked(asking).map((q): ImportDecision => (q.counterpartyName === 'Neue Mieterin' ? yes(q) : { type: 'line', key: q.key, separate: false }))
    const after = apply(known, plan(month, known, 'monat', [...lines, ...sorted(plan(month, known, 'monat', lines))]))
    assert.deepEqual(after.transactions.map((t) => [t.counterpartyName, t.amountCents]), [['Neue Mieterin', 85000]], format)
    assert.equal(plan(month, after, 'monat').questions.length, 0, format)
  }
})

test('#1449 Mischkonto: Eine als Miete einzeln übernommene Zahlung zählt mit, auch wenn der Zahler nicht gemerkt ist', () => {
  const rent = stranger('2025-06-13', 85000, 'Miete')
  const month = [showing([rent, rent], '2025-06-07', '2025-06-21', 100000)]
  const known = apply(mixedStock(), plan(month, mixedStock(), 'monat', sorted(plan(month, mixedStock(), 'monat'))))
  assert.deepEqual([known.transactions.length, known.payers.length], [2, 0])
  const csv = [showing([rent], '2025-06-13', '2025-06-15', 0, { format: 'csv', createdAt: '2025-06-16T08:00:00+02:00', openingBalanceCents: null, closingBalanceCents: null })]
  const asking = asked(plan(csv, known, 'csv'))
  assert.deepEqual(asking.map((q) => [q.count, q.counted]), [[1, 2]])
  assert.equal(apply(known, plan(csv, known, 'csv', asking.map(totalOf(2)))).transactions.length, 2)
})

test('#1459 Mischkonto: Geht die Summe des Privaten auf, sprechen die Salden aber für zwei Zahlungen, bleibt es eine Frage', () => {
  const known = apply(mixedStock(), plan([showing([shopping(-1234)], '2025-06-02', '2025-06-07', 100000)], mixedStock(), 'erste'))
  const late = (over: Partial<BankStatement>) => plan([showing([entry('2025-06-03', -1234, 'Erstattung')], '2025-06-07', '2025-06-13', 98766, over)], known, 'spaet')
  for (const format of ['mt940', 'camt.053'] as const) assert.deepEqual(asked(late({ format })).map((q) => q.privateSum), [true], format)
  // Ob ein privater Umsatz einzeln übernommen werden soll, fragt Mietfuchs nie
  const own = plan([showing([shopping(-1234)], '2025-06-07', '2025-06-13', 98766)], known, 'privat')
  assert.deepEqual([asked(own).map((q) => q.privateSum), own.writes.transactions.length], [[undefined], 0])
})

test('#1459 zeigen beide Auszüge den ganzen Tag und widersprechen sich ihre Salden davor, wird auch neben weiterem Nachgebuchtem gefragt', () => {
  const rent = entry('2025-06-03', 85000)
  // Zwischen beiden kamen 500 € dazu. Ohne die nachgebuchten -1.350 € passte der Tagesauszug rechnerisch in den späteren
  const known = read(showing([rent, entry('2025-06-03', -135000, 'Dach')], '2025-06-08', '2025-06-20', 235000))
  const day = plan([showing([rent], '2025-06-03', '2025-06-03', 100000)], known, 'tag')
  assert.deepEqual(asked(day).map((q) => [q.count, q.counted]), [[1, 1]])
})

test('#1459 zeigt ein Auszug eines anderen Formats bei gleichem Saldo vor dem Tag weniger, zählt der andere ohne Frage', () => {
  const rent = entry('2025-05-04', 5000)
  const zip = [showing([rent, rent], '2025-05-01', '2025-05-21', 100000), showing([rent], '2025-05-01', '2025-05-06', 100000, { format: 'mt940' })]
  const p = plan(zip, empty(), 'zip')
  assert.deepEqual([asked(p).length, p.writes.transactions.length], [0, 2])
})

test('#1459 ein anderer Text in einem anderen Format ist nur dann eine Frage, wenn kein gleicher Saldo vor dem Tag dagegen spricht', () => {
  const known = read(showing([entry('2025-06-02', 85000, 'Miete Juni')], '2025-06-02', '2025-06-02', 100000))
  const other = (opening: number) => plan([showing([entry('2025-06-02', 85000, 'Dauerauftrag 4711')], '2025-06-02', '2025-06-30', opening, { format: 'mt940' })], known, 'mt')
  assert.equal(trouble(other(100000)), 0)
  assert.equal(other(100000).writes.transactions.length, 0)
  assert.equal(asked(other(185000)).length, 1)
})

test('#1449 ein Auszug, der von einem Tag nur Nachgebuchtes zeigt, heißt nicht „sieht anders aus“', () => {
  const [a, b] = ['R1', 'R2'].map((bankReference) => entry('2025-06-02', 85000, 'Miete', { bankReference }))
  if (!a || !b) throw new Error('leer')
  const known = read(daily([a, b], '2025-06-01', '2025-06-15', '2025-06-16T08:00:00+02:00'), showing([a, b], '2025-06-01', '2025-06-15', 100000))
  assert.equal(trouble(plan([showing([b], '2025-06-08', '2025-06-20', 185000)], known, 'spaet')), 0)
})

test('#1462 zwei Auszüge zeigen vielleicht dieselbe Zahlung, und der Vermieter zählt zwei: Die dritte ist eine Frage', () => {
  const rent = entry('2025-06-02', 85000)
  const first = read(showing([rent], '2025-06-09', '2025-06-23', 185000))
  const second = [showing([rent], '2025-06-08', '2025-06-13', 185000)]
  const both = apply(first, plan(second, first, 'zweite', asked(plan(second, first, 'zweite')).map(totalOf(2))))
  assert.equal(rents(both), 2)
  const early = [showing([rent], '2025-06-01', '2025-06-06', 100000)]
  assert.deepEqual(asked(plan(early, both, 'dritte')).map((q) => [q.count, q.counted]), [[1, 2]])
  assert.equal(rents(apply(both, plan(early, both, 'dritte', asked(plan(early, both, 'dritte')).map(totalOf(2))))), 2)
  assert.equal(rents(apply(both, plan(early, both, 'dritte', asked(plan(early, both, 'dritte')).map(totalOf(3))))), 3)
})

test('#1462 trägt ein Auszug neben einer schon bekannten Zahlung noch eine zweite nach, ist die bekannte eine Frage', () => {
  // Zwei gleiche vom 04.05., gebucht am 16. und am 31.05.; die Salden schließen nicht aneinander an, denn beide Auszüge zeigen den 16.05.
  const [fee, rent] = [entry('2025-05-04', -5000, 'Rate'), entry('2025-05-04', 27838)]
  const known = read(showing([fee, rent, entry('2025-05-07', 1234)], '2025-04-29', '2025-05-16', 100000))
  const next = [showing([fee, fee], '2025-05-16', '2025-06-15', 129072)]
  const asking = asked(plan(next, known, 'mai'))
  assert.deepEqual(asking.map((q) => [q.count, q.counted]), [[1, 2]])
  assert.equal(apply(known, plan(next, known, 'mai', asking.map(totalOf(2)))).transactions.filter((t) => t.amountCents === -5000).length, 2)
  // Schließt der zweite an den ersten an, beweisen die Salden drei
  const chained = plan([showing([fee, fee], '2025-05-17', '2025-06-15', 124072)], known, 'mai')
  assert.deepEqual([trouble(chained), chained.writes.transactions.length], [0, 2])
})

test('#1462 ebenso, wenn die zwei aus einem Tagesbericht und einem Auszug kommen und ein Import zurückgenommen war', () => {
  const [a, b] = ['R1', 'R2'].map((bankReference) => entry('2025-05-14', 85000, 'Miete', { bankReference }))
  if (!a || !b) throw new Error('leer')
  const bare = { ...a, bankReference: null }
  const zip = [daily([bare, bare], '2025-05-06', '2025-05-20', '2025-05-30T08:00:00+02:00'), showing([b], '2025-05-17', '2025-05-31', 185000)]
  const month = [showing([b, a], '2025-05-05', '2025-05-25', 100000)]
  const two = (q: LineQuestion): ImportDecision => totalOf(Math.max(2, q.counted ?? 0))(q)
  let s = apply(empty(), plan(zip, empty(), 'zip', asked(plan(zip, empty(), 'zip')).map(two)))
  s = without(s, s.imports.find((i) => i.fromDate === '2025-05-17')?.id)
  s = apply(s, plan(month, s, 'monat', asked(plan(month, s, 'monat')).map(two)))
  assert.equal(rents(s), 2)
  assert.equal(rents(apply(s, plan(zip, s, 'zip', asked(plan(zip, s, 'zip')).map(two)))), 2)
})

test('#1462 schließen die Salden aller Auszüge aneinander an, sind auch drei gleiche nachgebuchte Zahlungen ohne Frage bewiesen', () => {
  const rent = entry('2025-06-02', 85000)
  let s = empty()
  for (const [from, to, opening] of [['2025-06-01', '2025-06-06', 100000], ['2025-06-07', '2025-06-13', 185000], ['2025-06-14', '2025-06-20', 270000]] as const) {
    const p = plan([showing([rent], from, to, opening)], s, from)
    assert.equal(trouble(p), 0, from)
    s = apply(s, p)
  }
  assert.equal(rents(s), 3)
})

test('#1463 nach dem Zurücknehmen kommt die Zahlung wieder zu dem Import, dessen Auszug sie zeigt', () => {
  const rent = entry('2025-06-02', 85000)
  const zip = [showing([rent], '2025-06-07', '2025-06-27', 95000), showing([rent], '2025-06-02', '2025-06-02', 100000)]
  const all = apply(empty(), plan(zip, empty(), 'zip', asked(plan(zip, empty(), 'zip')).map(totalOf(2))))
  const early = all.imports.find((i) => i.toDate === '2025-06-02')
  const back = without(all, early?.id)
  const again = plan(zip, back, 'zip')
  // Beide Zeilen sind bekannt, eine fehlt nur: keine Frage und kein Befund, sie kommt zum Import vom 02.06.
  assert.equal(trouble(again), 0, JSON.stringify([again.findings, again.questions]))
  const after = apply(back, again)
  assert.deepEqual(after.days.map((d) => after.imports.find((i) => i.id === d.importId)?.toDate).sort(), ['2025-06-02', '2025-06-27'])
  // Der nächste Auszug mit dem 02.06. bringt sie deshalb nicht noch einmal
  const next = plan([showing([rent, entry('2025-06-03', -90000, 'Reparatur')], '2025-06-01', '2025-06-06', 100000)], after, 'naechste')
  assert.deepEqual(next.writes.transactions.map((t) => t.amountCents), [-90000])
})

test('#1449 „dieselbe“ merkt sich das Gegenstück aus der anderen Datei: Nach deren Zurücknehmen kommt die Zahlung wieder', () => {
  const rent = entry('2025-05-04', 85000)
  const early = [showing([rent], '2025-05-12', '2025-05-12', 190000)]
  const zip = [daily([rent], '2025-05-03', '2025-05-08', '2025-05-09T08:00:00+02:00'), showing([rent], '2025-05-05', '2025-05-26', 105000, { format: 'mt940' })]
  const first = apply(empty(), plan(early, empty(), 'erste'))
  const all = apply(first, plan(zip, first, 'zip', asked(plan(zip, first, 'zip')).map(totalOf(2))))
  assert.equal(rents(all), 2)
  const back = without(all, all.imports.find((i) => i.toDate === '2025-05-12')?.id)
  assert.equal(rents(back), 1)
  const again = plan(zip, back, 'zip')
  assert.equal(rents(apply(back, again)), 2)
  assert.equal(trouble(again), 0, JSON.stringify(again.findings))
})

test('#1459 zeigt der Tagesbericht dieselbe Zahlung öfter als der Auszug, kann dessen eine nachgebucht sein: eine Frage', () => {
  const rent = entry('2025-06-07', 1234)
  const known = read(daily([rent, rent], '2025-06-07', '2025-06-12', '2025-06-13T08:00:00+02:00'))
  const late = [showing([rent], '2025-06-06', '2025-06-22', 125156)]
  assert.deepEqual(asked(plan(late, known, 'spaet')).map((q) => [q.count, q.counted]), [[1, 2]])
  // Zeigt er sie ebenso oft, bleibt es ohne Frage
  assert.equal(asked(plan([showing([rent, rent], '2025-06-06', '2025-06-22', 125156)], known, 'gleich')).length, 0)
})

test('#1449 eine Kennung der Bank gilt, auch wenn dieser Auszug und der gespeicherte zusammen nur eine nennen', () => {
  const [a, b] = ['R0', 'R1'].map((bankReference) => entry('2025-06-02', -5000, 'Miete', { bankReference }))
  if (!a || !b) throw new Error('leer')
  const refsOf = (x: BankStock) => x.transactions.map((t) => t.bankReference).sort()
  const files = [showing([b], '2025-06-03', '2025-06-08', 100000), showing([a], '2025-06-08', '2025-07-09', 95000)]
  const month = [showing([a, b], '2025-05-27', '2025-06-26', 100000)]
  const upTo = (x: BankStock, to: string) => without(x, x.imports.find((i) => i.toDate === to)?.id)
  let s = apply(empty(), plan(files, empty(), 'zip'))
  s = upTo(s, '2025-07-09')
  s = apply(s, plan(month, s, 'monat'))
  assert.deepEqual(refsOf(s), ['R0', 'R1'])
  // Jetzt steht nur R0 da: Aus der ersten Datei fehlt R1, und R0 kommt nicht noch einmal
  s = upTo(s, '2025-06-08')
  assert.equal(asked(plan(files, s, 'zip')).length, 0)
  s = apply(s, plan(files, s, 'zip'))
  assert.deepEqual(refsOf(s), ['R0', 'R1'])
  assert.equal(plan(month, s, 'monat').writes.transactions.length, 0)
})

test('#1449 zwei Formate desselben Zeitraums in einer Datei: Der Import nennt das Format, aus dem die Zeilen kommen', () => {
  const [long, short] = [named('Erika Beispiel', 'Miete Wohnung 2 OG links'), named('Erika Beispiel', 'Miete Wohnung')]
  const mt = showing([short, short], '2025-05-30', '2025-06-21', 0, { format: 'mt940' })
  const known = read(mt, showing([long, long], '2025-05-30', '2025-06-21', 0))
  assert.deepEqual(known.imports.map((i) => i.format), ['camt.053'])
  const next = [mt, showing([long], '2025-06-09', '2025-06-23', 85000)]
  assert.equal(asked(plan(next, known, 'naechste')).length, 1)
  assert.equal(rents(apply(known, plan(next, known, 'naechste', asked(plan(next, known, 'naechste')).map(totalOf(2))))), 2)
})

test('#1459 widersprechen sich die Salden zweier Auszüge, wird nach der gleichen Zahlung gefragt statt still verglichen', () => {
  const rent = (day: string, purpose = 'Miete'): BankEntry => entry(day, 85000, purpose)
  const of = (entries: BankEntry[], from: string, to: string, opening: number, over: Partial<BankStatement> = {}): BankStatement =>
    statement(entries, from, to, { entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), ...over })
  const cases: [string, BankStatement, BankStatement][] = [
    // Zwei Mieten vom 03.06., gebucht am 03. und 12.06.; der zweite Auszug beginnt nach der ersten
    ['verschiedene Salden vor dem Tag', of([rent('2025-06-03'), entry('2025-06-05', 700)], '2025-06-01', '2025-06-10', 0), of([rent('2025-06-03'), entry('2025-06-05', 700)], '2025-06-03', '2025-06-24', 85000)],
    ['verschiedene Salden, die nirgends aufeinandertreffen', of([rent('2025-06-03'), entry('2025-06-03', 5000, 'Garage')], '2025-06-01', '2025-06-10', 0), of([rent('2025-06-03')], '2025-06-02', '2025-06-24', 120000)],
    // Der erste zeigt Nachgebuchtes aus dem Mai, deshalb ist sein Saldo vor dem 03.06. unbekannt; der zweite beginnt mit seinem Endsaldo
    ['der eine beginnt mit dem Endsaldo des anderen', of([entry('2025-05-30', 5000, 'Garage'), rent('2025-06-03')], '2025-06-01', '2025-06-08', 0), of([rent('2025-06-03')], '2025-06-03', '2025-06-24', 90000)],
  ]
  for (const [label, first, second] of cases) {
    for (const format of ['camt.053', 'mt940'] as const) {
      const known = read(first)
      const asking = asked(plan([{ ...second, format }], known, 'zweite')).filter((q) => q.bookingDate === '2025-06-03')
      assert.deepEqual(asking.map((q) => [q.count, q.counted]), [[1, 1]], `${label}, ${format}`)
    }
  }
})

test('#1449 schließen zwei Auszüge nur scheinbar aneinander an, kommt eine schon bekannte Zahlung nicht still noch einmal dazu', () => {
  const of = (entries: BankEntry[], from: string, to: string, opening: number): BankStatement => statement(entries, from, to, { entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries) })
  // Der zweite Auszug zeigt eine nachgebuchte Zahlung vom 02.06.: Sein Saldo vor dem 06.06. ist nicht der errechnete
  const paid = entry('2025-06-06', -5000, 'Reparatur')
  const first = read(of([paid], '2025-06-01', '2025-06-06', 100000))
  const late = plan([of([entry('2025-06-02', 5000, 'Garage'), paid], '2025-06-06', '2025-07-05', 100000)], first, 'zweite')
  assert.equal(late.writes.transactions.filter((t) => t.bookingDate === '2025-06-06').length, 0)
  // Beide zeigen den ganzen 12.06.; der Saldo davor weicht ab, weil der erste Auszug Nachgebuchtes vom 07.06. enthält
  const start = [entry('2025-06-01', 85000), entry('2025-06-04', -5000, 'Reparatur'), entry('2025-06-04', 5000, 'Garage')]
  const twelfth = entry('2025-06-12', 5000, 'Stellplatz')
  let s = read(statement([...start, twelfth], '2025-06-01', '2025-06-15', { format: 'camt.052', createdAt: '2025-06-16T08:00:00+02:00', openingBalanceCents: null, closingBalanceCents: null }))
  const second = [of([...start.slice(1), entry('2025-06-07', 5000, 'Nachzahlung'), twelfth], '2025-06-05', '2025-07-04', 185000)]
  s = apply(s, plan(second, s, 'zweite', asked(plan(second, s, 'zweite')).map(totalOf(1))))
  const third = plan([of([...start, twelfth], '2025-06-01', '2025-06-15', 100000)], s, 'dritte')
  assert.equal(third.writes.transactions.length, 0)
})

test('#1459 Tagesbericht ohne Salden: Ein ganz anderer Text ist eine Frage, ein gekürzter nicht', () => {
  const known = read(statement([entry('2025-06-03', 85000, 'Miete Juni Wohnung 2')], '2025-06-01', '2025-06-10'))
  const day = (purpose: string): ImportPlan => plan([report([entry('2025-06-03', 85000, purpose)], '2025-06-01', '2025-06-08')], known, 'bericht')
  assert.equal(asked(day('MIETE JUNI WOH')).length, 0)
  assert.deepEqual(asked(day('Kaution')).map((q) => [q.count, q.counted, q.other?.purpose]), [[1, undefined, 'Miete Juni Wohnung 2']])
})

test('#1459 dieselbe Datei nach dem Zurücknehmen: Jede Zeile findet ihre eigene, die fehlende kommt wieder', () => {
  const [garage, rent] = [named('Erika Beispiel', 'Garage'), named('Erika Beispiel', 'Miete')]
  const files = [
    statement([rent], '2025-06-05', '2025-06-30', { entries: [rent], openingBalanceCents: 85000, closingBalanceCents: 170000 }),
    statement([garage, rent], '2025-06-01', '2025-06-28', { format: 'mt940', entries: [garage, rent], openingBalanceCents: 0, closingBalanceCents: 170000 }),
  ]
  // Auf dem Konto steht jede einmal; ist das Gegenstück eine mit anderem Text, sind es zwei
  const honest = (q: LineQuestion): ImportDecision => (q.counted === undefined ? { type: 'line', key: q.key, separate: true, extra: q.count } : totalOf(1)(q))
  const all = apply(empty(), plan(files, empty(), 'zip', asked(plan(files, empty(), 'zip')).map(honest)))
  assert.deepEqual(all.transactions.map((t) => t.purpose).sort(), ['Garage', 'Miete'])
  for (const gone of all.imports.map((i) => i.id)) {
    const back = { ...all, imports: all.imports.filter((i) => i.id !== gone), days: all.days.filter((d) => d.importId !== gone), transactions: all.transactions.filter((t) => t.importId !== gone), openLines: (all.openLines ?? []).filter((o) => o.importId !== gone && o.sameAsImportId !== gone) }
    const p = plan(files, back, 'zip')
    const after = apply(back, asked(p).length > 0 ? plan(files, back, 'zip', asked(p).map(honest)) : p)
    assert.deepEqual(after.transactions.map((t) => t.purpose).sort(), ['Garage', 'Miete'], gone)
  }
})

test('#1449 nennt die Bank Kennungen, kommt die Zeile dazu, deren Kennung noch nicht dasteht', () => {
  const [one, two] = ['R1', 'R2'].map((bankReference) => entry('2025-06-03', 85000, 'Miete Juni Wohnung 2', { bankReference }))
  if (!one || !two) assert.fail()
  const short = entry('2025-06-03', 85000, 'Miete Juni', { bankReference: 'R1' })
  const known = read(statement([short], '2025-06-02', '2025-06-03', { format: 'mt940' }))
  const month = [statement([one, two], '2025-06-03', '2025-06-08', { openingBalanceCents: 0, closingBalanceCents: 170000 })]
  const asking = asked(plan(month, known, 'monat'))
  const after = apply(known, plan(month, known, 'monat', asking.map(totalOf(2))))
  assert.deepEqual(after.transactions.map((t) => t.bankReference).sort(), ['R1', 'R2'])
  // Derselbe Auszug unter anderem Namen bringt nichts mehr
  assert.equal(plan(month, after, 'nochmal').writes.transactions.length, 0)
})

test('#1437 ein Auszug, der nur Salden brachte, reißt neben Nachgebuchtem keine Lücke auf', () => {
  const rent = entry('2025-06-03', 85000)
  const known = read(statement([rent], '2025-06-01', '2025-06-10', { entries: [rent], openingBalanceCents: 0, closingBalanceCents: 85000 }))
  const later = [statement([rent], '2025-06-05', '2025-06-20', { entries: [rent], openingBalanceCents: 0, closingBalanceCents: 85000 })]
  const s = apply(known, plan(later, known, 'spaeter', asked(plan(later, known, 'spaeter')).map((q) => ({ type: 'line', key: q.key, separate: false }))))
  assert.deepEqual([s.imports.length, s.transactions.length], [2, 1])
  assert.deepEqual(coverageOf(s.imports, s.days, new Set(), s.transactions), { from: '2025-06-01', to: '2025-06-10' })
})

test('#1324 Tagesauszug neben dem Monatsauszug: jeder Tag einmal, das Konto ist lückenlos', () => {
  for (const files of bothWays([statement(june, '2025-06-03', '2025-06-03'), statement(june, '2025-06-01', '2025-06-30')])) {
    const s = read(...files)
    assert.deepEqual(s.transactions.map((t) => t.amountCents), [100, 85000, 700, 900])
    assert.deepEqual(coverageOf(s.imports), { from: '2025-06-01', to: '2025-06-30' })
  }
})

test('#1324 zwei Tagesberichte mit gleitendem Zeitraum: jeder Tag einmal', () => {
  for (const files of bothWays([report(june, '2025-06-01', '2025-06-04'), report(june, '2025-06-01', '2025-06-05')])) {
    assert.deepEqual(read(...files).transactions.map((t) => t.amountCents), [100, 85000, 700])
  }
})

test('#1324 überlappende Auszüge: ein Import je Zeitraum, gleich in welcher Reihenfolge', () => {
  const ledger = [entry('2025-06-05', 85000), entry('2025-06-12', 700)]
  for (const files of bothWays([statement(ledger, '2025-06-05', '2025-06-20'), statement(ledger, '2025-06-01', '2025-06-10')])) {
    const s = read(...files)
    assert.equal(s.transactions.length, 2)
    assert.deepEqual(s.imports.map((i) => [i.fromDate, i.toDate]).sort(), [['2025-06-01', '2025-06-10'], ['2025-06-05', '2025-06-20']])
  }
})

test('#1324 dieselbe Datei noch einmal: schon eingelesen, auch für den Auszug ohne eigenen Import', () => {
  const files = [statement(june, '2025-06-03', '2025-06-03'), statement(june, '2025-06-01', '2025-06-30')]
  const s = read(...files)
  const again = plan(files, s)
  assert.equal(again.summary.alreadyImportedOn, '2025-08-01')
  assert.deepEqual([again.writes.imports, again.writes.days, again.writes.transactions], [[], [], []])
})

test('#1324 weichen zwei Auszüge derselben Datei für einen Tag ab: Der Umsatz, der nur in einem steht, ist eine Frage', () => {
  const files = [statement([entry('2025-06-03', 85000), entry('2025-06-03', 100, 'fehlt')], '2025-06-03', '2025-06-03'), statement(june, '2025-06-01', '2025-06-30')]
  const p = plan(files, empty())
  assert.deepEqual([p.writes.transactions.length, p.findings, p.ready], [4, [], true])
  assert.deepEqual(asked(p).map((q) => [q.bookingDate, q.amountCents, q.purpose, q.place, q.other]), [['2025-06-03', 100, 'fehlt', 'Auszug 2025-06-03/2025-06-03', null]])
  const key = asked(p)[0]?.key ?? ''
  assert.equal(plan(files, empty(), 'zip', [{ type: 'line', key, separate: true }]).writes.transactions.length, 5)
  const without = plan(files, empty(), 'zip', [{ type: 'line', key, separate: false }])
  assert.deepEqual([without.writes.transactions.length, asked(without).length], [4, 0])
})

test('#1324 nachgebuchte Umsätze stehen nicht in Datumsfolge: zwei gleiche Zeilen auf zwei Seiten gehen nicht still verloren', () => {
  const cash: Partial<BankEntry> = { counterpartyName: null, counterpartyIban: null }
  const late = [entry('2025-06-05', 85000, 'Miete', cash), entry('2025-06-05', 85000, 'Miete', cash), entry('2025-06-04', 700), entry('2025-06-06', 900)]
  const page = (entries: BankEntry[], opening: number | null, closing: number | null, over: Partial<BankStatement> = {}): BankStatement =>
    statement([], '2025-06-01', '2025-06-30', { entries, openingBalanceCents: opening, closingBalanceCents: closing, createdAt: '2025-07-01T08:00:00+02:00', ...over })
  const pages = [page(late.slice(0, 1), 0, 85000, { statementId: 'P-1' }), page(late.slice(1), 85000, 171600, { statementId: 'P-2' })]
  // In einer Datei fehlt keine Seite, die Salden beweisen sie
  const one = plan(pages, empty())
  assert.deepEqual([one.writes.transactions.length, asked(one).length], [4, 0])
  const named = pages.map((s, i) => ({ ...s, file: `${i}.xml` }))
  // Ohne Salden je Seite ebenso
  const bare = named.map((s, i) => ({ ...s, statementId: 'P', fromDate: i === 0 ? s.fromDate : null, toDate: i === 1 ? s.toDate : null, openingBalanceCents: null, closingBalanceCents: null, partial: { opening: i === 0 ? 0 : null, closing: i === 1 ? 171600 : null } }))
  for (const files of [...bothWays(named), ...bothWays(bare)]) {
    const p = plan(files, empty())
    assert.equal(p.writes.transactions.length + asked(p).length, 4)
    let [stock, open] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const q = plan([f], stock, `einzeln-${i}`)
      stock = apply(stock, q)
      open += asked(q).length
    }
    assert.equal(stock.transactions.length + open, 4)
  }
})

// Zwei Seiten, die denselben Tag zeigen, ohne dass Salden oder Kennungen sagen, ob die gleichen Zeilen dieselben sind
const unclear = (n: number, page: number, over: Partial<BankEntry> = {}): BankStatement =>
  statement(Array.from({ length: n }, () => entry('2025-06-03', 85000, 'Miete', over)), '2025-06-03', '2025-06-03', { statementId: `9/${page}`, format: 'camt.053', openingBalanceCents: null, closingBalanceCents: null })
const openOf = (s: BankStock) => (s.openLines ?? []).map((o) => [o.bookingDate, o.amountCents, o.lineCount, o.sameAsImportId === null ? 'offen' : 'dieselbe'])

test('#1324 zwei verschiedene Seiteneinteilungen überlappen sich teilweise: die gemeinsame Miete ist eine Frage, nicht zwei Zahlungen', () => {
  const rent = entry('2025-06-03', 85000)
  const page = (entries: BankEntry[], opening: number, id: string): BankStatement =>
    statement([], '2025-06-01', '2025-06-30', { entries, statementId: id, openingBalanceCents: opening, closingBalanceCents: opening + net(entries) })
  for (const files of bothWays([page([rent, rent], 100000, 'A-1'), page([rent, entry('2025-06-03', -12055, 'Rechnung')], 185000, 'B-2')])) {
    let [stock, open] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const p = plan([f], stock, `teil-${i}`)
      stock = apply(stock, p)
      open += asked(p).length
    }
    assert.ok(open > 0)
    assert.equal(stock.transactions.filter((t) => t.amountCents === 85000).length + open, 3)
  }
})

test('#1324 nachgebucht: Auszüge mit getrennten Zeiträumen, deren Salden aneinander schließen, sind keine Kopien', () => {
  const late = entry('2025-06-02', 85000)
  const days = [
    statement([entry('2025-06-02', 85000, 'Miete', { bankReference: 'R1' })], '2025-06-02', '2025-06-02', { statementId: 'T1', openingBalanceCents: 0, closingBalanceCents: 85000 }),
    statement([entry('2025-06-03', -85000)], '2025-06-03', '2025-06-03', { statementId: 'T2', openingBalanceCents: 85000, closingBalanceCents: 0 }),
    statement([], '2025-06-04', '2025-06-04', { statementId: 'T3', entries: [late], openingBalanceCents: 0, closingBalanceCents: 85000 }),
  ]
  const rents = (stock: BankStock): number => stock.transactions.filter((t) => t.amountCents === 85000).length
  const run = (files: BankStatement[][]): [number, number] => {
    let [stock, open] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const p = plan(f, stock, `nach-${i}`)
      stock = apply(stock, p)
      open += trouble(p)
    }
    return [rents(stock), open]
  }
  assert.deepEqual(run([days]), [2, 0])
  assert.deepEqual(run(days.map((d) => [d])), [2, 0])
  // Fehlt der Auszug dazwischen, ist es nicht bewiesen: Dann fragt es
  const [first, , last] = days
  assert.ok(first && last)
  for (const files of [[[first, last]], [[first], [last]], [[last], [first]]]) assert.deepEqual(run(files), [1, 1])
})

test('#1324 zwei Formate: Eine Zeile steht nie für zwei Auszüge, die keine Kopien voneinander sind', () => {
  const rent = entry('2025-06-02', 85000)
  const at = (from: string, to: string, opening: number, entries: BankEntry[], over: Partial<BankStatement>): BankStatement =>
    statement([], from, to, { entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), ...over })
  const own = [at('2025-06-02', '2025-06-02', 0, [rent, rent], { statementId: '1/1', format: 'mt940' }), at('2025-06-04', '2025-06-05', 170000, [rent], { statementId: '2/1', format: 'mt940' })]
  const other = at('2025-06-02', '2025-06-02', 0, [rent, rent], { statementId: 'T' })
  for (const files of [[[other, ...own]], [[other], own], [[report([rent], '2025-06-02', '2025-06-03')], own]]) {
    let [stock, open] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const p = plan(f, stock, `format-${i}`)
      stock = apply(stock, p)
      open += asked(p).reduce((sum, q) => sum + q.count, 0)
    }
    assert.equal(stock.transactions.length + open, 3)
  }
})

test('#1324 nachgebucht neben einem Auszug aus Seiten ohne eigenen Zeitraum: gilt als enthalten, nicht als weitere Zahlung', () => {
  const late = entry('2025-06-05', 85000, 'Miete')
  const day = (date: string, opening: number, entries: BankEntry[]): BankStatement =>
    statement([], date, date, { statementId: `T${date}`, entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), file: `${date}.xml` })
  const [first, second, last] = [entry('2025-06-01', 100), entry('2025-06-05', -200), entry('2025-06-09', 300)]
  const daily = [day('2025-05-31', 99000, [entry('2025-05-31', 1000)]), day('2025-06-01', 100000, [first]), day('2025-06-05', 100100, [second]), day('2025-06-07', 99900, [{ ...late, bankReference: 'R1' }])]
  // Zwischen den Tagen der beiden Seiten liegt der Tag, an dem nachgebucht wurde
  const pages = pagesOf([[first, second, late], [last]], (n) => ({ statementId: `P-${n}`, fromDate: null, toDate: null, file: `s${n}.xml` }), true)
  const p = plan([...pages, ...daily], empty())
  assert.equal(p.writes.transactions.filter((t) => t.amountCents === 85000).length, 1)
})

test('#1324 der Saldo kehrt zurück: Gleiche Salden allein beweisen keine Kopie, es wird gefragt', () => {
  const page = (opening: number, entries: BankEntry[], over: Partial<BankStatement> = {}): BankStatement =>
    statement([], '2025-06-01', '2025-06-30', { statementId: 'M', entries, openingBalanceCents: opening, closingBalanceCents: opening + net(entries), ...over })
  const loose = { fromDate: null, toDate: null }
  const [up, down] = [(day: string, cents = 100) => entry(day, cents), (day: string, cents = 100) => entry(day, -cents)]
  const cases: [string, BankStatement[], number][] = [
    // Eine 100 vom 2. steht auf der ersten und eine zweite auf der nächsten Seite
    ['ohne Zeitraum', [page(100000, [up('2025-06-01', 200), up('2025-06-02')], loose), page(100200, [up('2025-06-02'), up('2025-06-03', 200)], loose), page(100300, [down('2025-06-02')], loose)], 2],
    // Zwei Seiten zeigen dieselbe Zeile zwischen denselben Salden; dazwischen lag eine, die sie zurückführte
    ['mit Zeitraum', [page(100000, [up('2025-06-01', 400)]), page(100400, [up('2025-06-02')]), page(100400, [up('2025-06-02')])], 2],
  ]
  for (const [name, pages, wanted] of cases) {
    let [stock, open] = [empty(), 0]
    for (const [i, p] of pages.entries()) {
      const next = plan([p], stock, `${name}-${i}`)
      open += trouble(next)
      stock = apply(stock, next)
    }
    const got = stock.transactions.filter((t) => t.amountCents === 100).length
    assert.ok(open > 0 || got === wanted, `${name}: ${got} von ${wanted} ohne Frage`)
  }
})

test('#1324 ohne Antwort eingelesen: Der Umsatz steht als offen am Konto, bis die Frage beantwortet ist', () => {
  const [one, two] = [apply(empty(), plan([unclear(1, 1)], empty(), 'a')), [unclear(1, 2, MAX)]]
  const stock = { ...one, transactions: one.transactions.map((t) => ({ ...t, counterpartyIban: null, counterpartyName: null })) }
  const p = plan(two, stock, 'b')
  assert.equal(asked(p).length, 1)
  const later = apply(stock, p)
  assert.deepEqual(openOf(later), [['2025-06-03', 85000, 1, 'offen']])
  // Noch einmal ohne Antwort: Es bleibt bei einem Eintrag
  assert.deepEqual(openOf(apply(later, plan(two, later, 'b'))), openOf(later))
  const key = asked(plan(two, later, 'b'))[0]?.key ?? ''
  const yes = plan(two, later, 'b', [{ type: 'line', key, separate: true }])
  assert.deepEqual([yes.writes.transactions.length, openOf(apply(later, yes))], [1, []])
})

test('#1324 „eine Zahlung“ ist gemerkt: dieselbe Datei fragt nicht wieder, eine andere schon; ohne das Gegenstück ist sie wieder offen', () => {
  const first = apply(empty(), plan([unclear(1, 1)], empty(), 'a'))
  const stock = { ...first, transactions: first.transactions.map((t) => ({ ...t, counterpartyIban: null, counterpartyName: null })) }
  const two = [unclear(1, 2, MAX)]
  const key = asked(plan(two, stock, 'b'))[0]?.key ?? ''
  const same = plan(two, stock, 'b', [{ type: 'line', key, separate: false }])
  assert.deepEqual([same.ready, same.summary.settled, same.writes.transactions.length], [true, 1, 0])
  const kept = apply(stock, same)
  assert.deepEqual(openOf(kept), [['2025-06-03', 85000, 1, 'dieselbe']])
  const again = plan(two, kept, 'b')
  assert.deepEqual([asked(again).length, again.writes.openLines], [0, { removeIds: [], add: [] }])
  assert.equal(asked(plan(two, kept, 'c')).length, 1)
  // Der Import des Gegenstücks ist zurückgenommen (die Datenbank leert den Verweis): Die Zahlung kommt jetzt mit dieser Datei
  const gone = { ...kept, imports: [], days: [], transactions: [], openLines: (kept.openLines ?? []).map((o) => ({ ...o, sameAsImportId: null })) }
  const back = plan(two, gone, 'b')
  assert.deepEqual([back.writes.transactions.length, openOf(apply(gone, back))], [1, []])
})

test('#1324 viele gleiche Zeilen sind eine Frage mit Anzahl', () => {
  const first = apply(empty(), plan([unclear(300, 1)], empty(), 'a'))
  const stock = { ...first, transactions: first.transactions.map((t) => ({ ...t, counterpartyIban: null, counterpartyName: null })) }
  const two = [unclear(300, 2, MAX)]
  const [q, ...rest] = asked(plan(two, stock, 'b'))
  assert.deepEqual([q?.count, rest], [300, []])
  const p = plan(two, stock, 'b', [{ type: 'line', key: q?.key ?? '', separate: true, extra: 120 }])
  assert.deepEqual([p.writes.transactions.length, p.summary.settled, asked(p).length], [120, 180, 0])
  assert.deepEqual(openOf(apply(stock, p)), [['2025-06-03', 85000, 180, 'dieselbe']])
  // Eine Antwort ohne Anzahl oder über die Anzahl hinaus gilt nicht: Die Frage bleibt, und nichts ist übernommen (#1449)
  for (const wrong of [{}, { extra: 301 }]) {
    const none = plan(two, stock, 'b', [{ type: 'line', key: q?.key ?? '', separate: true, ...wrong }])
    assert.deepEqual([none.writes.transactions.length, asked(none).length], [0, 1])
  }
})

test('#1324 offene Frage auf dem Mischkonto: Privates steht ohne Betrag', () => {
  const mixed = { ...empty(), accounts: [{ ...account(0), kind: 'mixed' as const, rentalConfirmedAt: null }] }
  const priv = (page: number): BankStatement => ({ ...unclear(0, page), entries: [entry('2025-06-03', -4200, 'Einkauf', { counterpartyIban: 'DE91100000000123456789', counterpartyName: page === 1 ? null : 'Laden' })] })
  const one = apply(mixed, plan([priv(1)], mixed, 'a'))
  const p = plan([priv(2)], one, 'b')
  assert.deepEqual(p.writes.openLines.add.map((o) => [o.bookingDate, o.amountCents]), [['2025-06-03', null]])
})

test('#1324 Seiten: zwei gleiche Umsätze eines Tages auf zwei Seiten bleiben zwei', () => {
  const [a, b, c] = [entry('2025-06-03', 85000), entry('2025-06-03', 85000), entry('2025-06-03', 85000)]
  const page = (e: BankEntry, n: number, over: Partial<BankStatement> = {}) => statement([e], '2025-06-03', '2025-06-03', { statementId: `7/${n}`, openingBalanceCents: (n - 1) * 85000, closingBalanceCents: n * 85000, ...over })
  const pages = [page(a, 1), page(b, 2), page(c, 3)]
  for (const files of bothWays(pages)) {
    const s = read(...files, statement([a, b, c], '2025-06-01', '2025-06-30'))
    assert.equal(s.transactions.length, 3)
    assert.deepEqual(coverageOf(read(...files).imports), { from: '2025-06-03', to: '2025-06-03' })
    assert.deepEqual(read(...files).imports.map((i) => [i.openingBalanceCents, i.closingBalanceCents]), [[0, 255000]])
  }
  // Der Anfangssaldo nur auf der ersten, der Endsaldo nur auf der letzten Seite
  assert.equal(read(page(a, 1, { closingBalanceCents: null }), page(b, 2, { openingBalanceCents: null })).transactions.length, 2)
  // Tagesbericht ohne Salden: derselbe Zeitraum, am selben Tag erstellt, verschiedene Umsätze
  const reportPage = (entries: BankEntry[]) => ({ ...report([], '2025-06-01', '2025-06-05'), entries })
  assert.equal(read(reportPage([entry('2025-06-02', 1), entry('2025-06-03', 2)]), reportPage([entry('2025-06-03', 3), entry('2025-06-04', 4)])).transactions.length, 4)
})

test('#1324 Seiten in beliebiger Reihenfolge und jede doppelt unter anderer Nummer: jeder Umsatz einmal', () => {
  const pages = (id: string) => [
    statement([entry('2025-06-03', 85000)], '2025-06-03', '2025-06-03', { statementId: `${id}/1`, openingBalanceCents: 0, closingBalanceCents: 85000 }),
    statement([entry('2025-06-03', 700)], '2025-06-03', '2025-06-03', { statementId: `${id}/2`, openingBalanceCents: 85000, closingBalanceCents: 85700 }),
  ]
  for (const files of bothWays([...pages('A'), ...pages('B')])) assert.deepEqual(read(...files).transactions.map((t) => t.amountCents).sort(), [700, 85000])
})

test('#1324 ein Tag, an dem sich die Umsätze aufheben: Kopie und nächste Seite sehen gleich aus, also eine Frage', () => {
  const ledger = [entry('2025-06-03', 85000), entry('2025-06-03', -85000, 'Rücklastschrift')]
  const day = statement(ledger, '2025-06-03', '2025-06-03')
  for (const files of [[{ ...day, file: 'a.xml' }, { ...day, statementId: 'Kopie', file: 'b.xml' }], [day, { ...day, statementId: 'Seite 2' }]]) {
    const p = plan(files, empty())
    assert.deepEqual([p.writes.transactions.length, asked(p).length, p.findings], [2, 2, []])
  }
  assert.equal(read({ ...day, file: 'a.xml' }, statement(ledger, '2025-06-03', '2025-06-30', { file: 'b.xml' })).transactions.length, 2)
})

// Zwei Blätter eines Auszugs in zwei Dateien (Durchsicht H1): Auf dem ersten heben sich Rücklastschrift und Miete auf, das zweite
// beginnt deshalb mit demselben Saldo und trägt eine zweite, gleiche Miete.
const sheetMt940 = (id: string, day: string, lines: [day: string, mark: 'C' | 'D', amount: string, ref?: string][], to: string, closing: string): Buffer =>
  Buffer.from([':20:STARTUMSE', `:25:${OWN[0]}EUR`, `:28C:${id}`, `:60F:C${day}EUR1000,00`,
    ...lines.flatMap(([d, mark, amount, ref]) => [`:61:${d}${d.slice(2)}${mark}${amount}NTRFNONREF${ref ? `//${ref}` : ''}`, `:86:166?00GUTSCHRIFT?20Miete Juni?31${TENANT}?32Erika Beispiel`]),
    `:62F:C${to}EUR${closing}`, '-', ''].join('\r\n'))
const sheets = (ids: [string, string], refs: [string?, string?] = []): Buffer[] => [
  sheetMt940(ids[0], '250602', [['250602', 'D', '850,00'], ['250603', 'C', '850,00', refs[0]]], '250603', '1000,00'),
  sheetMt940(ids[1], '250603', [['250603', 'C', '850,00', refs[1]], ['250604', 'C', '5,00']], '250604', '1855,00'),
]
const parsed = (data: Buffer, file: string): BankStatement[] => readBankFile(data, file).statements.map((s) => ({ ...s, file }))
const rents = (s: BankStock): number => s.transactions.filter((t) => t.amountCents === 85000).length

test('#1324 H1: Blätter eines Auszugs in zwei Dateien: Blattnummer oder Kennungen der Bank zeigen, dass beide Mieten echt sind', () => {
  for (const [a, b] of [sheets(['6/1', '6/2']), sheets(['00006/001', '00006/002']), sheets(['A', 'B'], ['R1', 'R2'])]) {
    if (!a || !b) assert.fail()
    for (const files of bothWays([...parsed(a, 'a.sta'), ...parsed(b, 'b.sta')])) {
      const p = plan(files, empty())
      assert.equal(rents(apply(empty(), p)), 2)
      assert.deepEqual(p.findings, [])
    }
  }
})

test('#1324 dieselbe Datei zweimal im ZIP zählt einmal, ohne Befund', () => {
  const [a, b] = sheets(['A', 'B'])
  if (!a || !b) assert.fail()
  const zip = new AdmZip()
  for (const [name, data] of [['a.sta', a], ['kopie/a.sta', a]] as const) zip.addFile(name, data)
  const p = plan(readBankFile(zip.toBuffer(), 'auszuege.zip').statements, empty())
  assert.deepEqual([p.writes.transactions.length, p.findings], [2, []])
})

test('#1324 H1: camt.053 mit Seitenzahl', () => {
  const page = (n: number, entries: BankEntry[], from: string, to: string, closing: number) =>
    statement([], from, to, { statementId: 'AZ', page: n, entries, openingBalanceCents: 100000, closingBalanceCents: closing, file: `${n}.xml` })
  const files = [page(1, [entry('2025-06-02', -85000), entry('2025-06-03', 85000)], '2025-06-02', '2025-06-03', 100000), page(2, [entry('2025-06-03', 85000), entry('2025-06-04', 500)], '2025-06-03', '2025-06-04', 185500)]
  for (const order of bothWays(files)) assert.equal(rents(read(...order)), 2)
})

test('#1324 H1: auch ohne Blattnummer und mit gleicher Kennung beweist der Saldo die zweite Miete, zusammen und einzeln', () => {
  for (const pair of [sheets(['A', 'B']), sheets(['6/1', '6/2'], ['R1', 'R1']), sheets(['6/1', '6/2']), sheets(['A', 'B'], ['R1', 'R2']), sheets(['6/1', '6/2'], ['SEPA', 'SEPA'])]) {
    for (const [first, second] of [pair, [...pair].reverse()]) {
      if (!first || !second) assert.fail()
      const zip = plan([...parsed(first, 'a.sta'), ...parsed(second, 'b.sta')], empty())
      assert.deepEqual([rents(apply(empty(), zip)), trouble(zip)], [2, 0])
      const s = apply(empty(), plan(parsed(first, 'a.sta'), empty(), 'erste'))
      const p = plan(parsed(second, 'b.sta'), s, 'zweite')
      assert.deepEqual([rents(apply(s, p)), trouble(p)], [2, 0])
      // Dieselbe Datei unter anderem Namen ist kein zweites Blatt
      const again = plan(parsed(first, 'c.sta'), apply(s, p), 'dritte')
      assert.deepEqual([again.writes.transactions, again.findings], [[], []])
    }
  }
})

test('#1324 zwei camt-Seiten, auf denen sich dasselbe aufhebt, einzeln eingelesen: eine Frage', () => {
  const page = (over: Partial<BankStatement>) => statement([entry('2025-06-03', 170000), entry('2025-06-03', -170000)], '2025-06-01', '2025-06-30', over)
  for (const [one, two] of [[page({ statementId: 'B2' }), page({ statementId: 'B3' })], [page({ statementId: 'AZ', page: 2 }), page({ statementId: 'AZ', page: 3 })]]) {
    if (!one || !two) assert.fail()
    const s = apply(empty(), plan([one], empty(), 'erste'))
    const p = plan([two], s, 'zweite')
    assert.deepEqual([p.writes.transactions.length, asked(p).length], [0, 2])
  }
})

test('#1324 Monats- nach Tagesauszügen einzeln eingelesen: bekannte Tage ohne Befund, auch wenn MT940 den Vortag nennt', () => {
  const day = (d: string, before: string) => ({ ...statement(june, d, d, { format: 'mt940', statementId: d }), fromDate: before })
  let s = empty()
  for (const [d, before] of [['2025-06-02', '2025-06-01'], ['2025-06-03', '2025-06-02'], ['2025-06-04', '2025-06-03']] as const) s = apply(s, plan([day(d, before)], s, d))
  const p = plan([statement(june, '2025-06-01', '2025-06-30', { format: 'mt940', statementId: 'M' })], s, 'monat')
  assert.deepEqual(p.findings, [])
  assert.equal(apply(s, p).transactions.length, 4)
})

test('#1324 eine Kopie unter anderer Nummer, deren Umsätze sich aufheben: eine Frage je Umsatz', () => {
  const ledger = [entry('2025-06-02', 85000), entry('2025-06-03', 100), entry('2025-06-04', -85100)]
  const p = plan([statement(ledger, '2025-06-01', '2025-06-30', { statementId: 'A', file: 'a' }), statement(ledger, '2025-06-01', '2025-06-30', { statementId: 'B', file: 'b' })], empty())
  assert.equal(p.writes.transactions.length, 3)
  assert.ok(trouble(p) <= 3)
})

test('#1324 Tag für Tag dieselbe Blattnummer: kein Beweis für ein zweites Blatt', () => {
  const day = (d: string, over: Partial<BankStatement> = {}) => statement(june, d, d, { statementId: '1/1', format: 'mt940', ...over })
  const files = [day('2025-06-02'), day('2025-06-03'), statement(june, '2025-06-03', '2025-06-30', { statementId: '1/2', format: 'mt940' })]
  assert.equal(read(...files.map((f, i) => ({ ...f, file: `${i}` }))).transactions.length, 4)
})

function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Invariante #1324: ein ZIP ergibt dieselben Umsätze wie die Auszüge einzeln und wie das Konto', () => {
  const rnd = random(1324)
  const int = (n: number) => Math.floor(rnd() * n)
  const day = (n: number) => new Date(Date.UTC(2025, 5, 1 + n)).toISOString().slice(0, 10)
  const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => ({ v, k: rnd() })).sort((a, b) => a.k - b.k).map(({ v }) => v)
  for (let round = 0; round < 400; round++) {
    // Je Eintrag eine Datei: ein Auszug oder die Seiten eines Auszugs
    const files: BankStatement[][] = []
    const expected: string[] = []
    for (const [n, iban] of OWN.entries()) {
      // Wenige Beträge und Zwecke, damit gleiche Umsätze an einem Tag vorkommen
      const ledger = Array.from({ length: int(25) }, () => entry(day(int(12)), (rnd() < 0.7 ? 1 : -1) * (1 + int(3)) * 100, `Zweck ${int(2)}`))
        .sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : a.bookingDate > b.bookingDate ? 1 : 0))
      const covered = new Set<string>()
      for (let k = 0; k < 1 + int(4); k++) {
        const from = int(12)
        const to = from + int(12 - from)
        const kind = int(4)
        const cover = (last: number) => { for (let d = from; d <= last; d++) covered.add(day(d)) }
        if (kind === 0) {
          files.push([{ ...report(ledger, day(from), day(to)), accountIban: iban }])
          cover(to - 1)
        } else if (kind === 1) {
          const whole = statement(ledger, day(from), day(to), { accountIban: iban })
          const cut = int(whole.entries.length + 1)
          const middle = (whole.openingBalanceCents ?? 0) + net(whole.entries.slice(0, cut))
          files.push([
            { ...whole, statementId: `${k}/1`, entries: whole.entries.slice(0, cut), closingBalanceCents: middle },
            { ...whole, statementId: `${k}/2`, entries: whole.entries.slice(cut), openingBalanceCents: middle },
          ])
          cover(to)
        } else {
          files.push([statement(ledger, day(from), day(to), { accountIban: iban, format: kind === 2 ? 'mt940' : 'camt.053' })])
          cover(to)
        }
      }
      expected.push(...ledger.filter((e) => covered.has(e.bookingDate)).map((e) => `konto-${n} ${e.bookingDate} ${e.amountCents} ${e.purpose}`))
    }
    expected.sort()
    let single = empty()
    for (const [i, f] of shuffled(files).entries()) single = apply(single, plan(f, single, `einzeln-${i}`))
    assert.deepEqual(booked(single), expected, `einzeln, Runde ${round}`)
    for (let order = 0; order < 3; order++) {
      const zip = read(...shuffled(files.flatMap((f, i) => f.map((x) => ({ ...x, file: `${i}.xml` })))))
      assert.deepEqual(booked(zip), expected, `ZIP, Runde ${round}`)
      assert.deepEqual(daysOf(zip), daysOf(single), `Tage, Runde ${round}`)
      // Jeder Tag hängt an einem Import der Datei, dessen Zeitraum ihn enthält
      for (const d of zip.days) assert.ok(zip.imports.some((i) => i.id === d.importId && i.accountId === d.accountId && i.fromDate <= d.date && d.date <= i.toDate))
      assert.equal(new Set(zip.imports.map((i) => `${i.accountId}|${i.fromDate}|${i.toDate}`)).size, zip.imports.length)
    }
  }
})

test('Invariante #1324: Blätter auf Dateien verteilt: fehlt etwas oder ist etwas zu viel, sagt es ein Befund', () => {
  const rnd = random(13240)
  const int = (n: number) => Math.floor(rnd() * n)
  const day = (n: number) => new Date(Date.UTC(2025, 5, 1 + n)).toISOString().slice(0, 10)
  const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => ({ v, k: rnd() })).sort((a, b) => a.k - b.k).map(({ v }) => v)
  for (let round = 0; round < 800; round++) {
    // Wenige Beträge, die sich oft aufheben. Kennungen: keine, je Umsatz eine eigene, überall derselbe Text oder nur manchmal
    const refs = int(4)
    const format = int(2) === 0 ? 'mt940' : 'camt.053'
    // Nummern: keine, „6/1“ oder (camt) eine Seitenzahl
    const numbering = int(format === 'mt940' ? 2 : 3)
    const ledger = Array.from({ length: 1 + int(10) }, () => entry(day(int(4)), (rnd() < 0.5 ? 1 : -1) * (1 + int(2)) * 100, 'Miete'))
      .sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : a.bookingDate > b.bookingDate ? 1 : 0)).map((e, i) => ({ ...e, bankReference: refs === 1 ? `R${i}` : refs === 2 || (refs === 3 && int(2) === 0) ? 'SEPA' : null }))
    // Das Konto in Blätter zerlegt, jedes mit dem Zeitraum seiner Umsätze oder alle mit dem ganzen
    const whole = int(2) === 0
    const files: BankStatement[] = []
    let opening = 100000
    for (let at = 0, n = 1; at < ledger.length; n++) {
      const entries = ledger.slice(at, at + 1 + int(4))
      at += entries.length
      const closing = opening + net(entries)
      files.push(statement([], whole ? day(0) : entries[0]?.bookingDate ?? '', whole ? day(3) : entries.at(-1)?.bookingDate ?? '',
        { format, statementId: numbering === 1 ? `6/${n}` : numbering === 2 ? 'AZ' : `Blatt ${n}`, ...(numbering === 2 ? { page: n } : {}), entries, openingBalanceCents: opening, closingBalanceCents: closing, file: `${n}` }))
      opening = closing
    }
    const copies = int(3) === 0 ? [statement(ledger, day(int(2)), day(2 + int(2)), { format, statementId: '99', file: 'kopie' })].map((s) => {
      const before = 100000 + net(ledger.filter((e) => e.bookingDate < (s.fromDate ?? '')))
      return { ...s, openingBalanceCents: before, closingBalanceCents: before + net(s.entries) }
    }) : []
    const expected = ledger.map((e) => `konto-0 ${e.bookingDate} ${e.amountCents} Miete`).sort()
    const p = plan(shuffled([...files, ...copies]), empty())
    const got = booked(apply(empty(), p))
    if (trouble(p) === 0) assert.deepEqual(got, expected, `ZIP, Runde ${round}`)
    if (numbering > 0 && copies.length === 0 && refs === 1) assert.deepEqual(got, expected, `ZIP mit Nummern und Kennungen, Runde ${round}`)
    let single = empty()
    let findings = 0
    for (const [i, f] of shuffled([...files, ...copies]).entries()) {
      const one = plan([f], single, `einzeln-${i}`)
      findings += trouble(one)
      single = apply(single, one)
    }
    if (findings === 0) assert.deepEqual(booked(single), expected, `einzeln, Runde ${round}`)
  }
})

// Seiten eines Auszugs, wie Banken sie als camt.053 aufteilen: Anfangssaldo nur auf der ersten, Endsaldo nur auf der letzten,
// dazwischen Zwischensalden (`interim`) oder nichts Verwertbares. `net` trägt die Seiten weiter.
const MAX: Partial<BankEntry> = { counterpartyName: 'Max Muster', counterpartyIban: 'DE02300209000106531065' }
function pagesOf(entries: BankEntry[][], over: (n: number) => Partial<BankStatement>, interim: boolean): BankStatement[] {
  let balance = 100000
  return entries.map((list, i) => {
    const [opening, closing] = [balance, balance + net(list)]
    balance = closing
    const [first, last] = [i === 0, i === entries.length - 1]
    return statement([], '2025-06-01', '2025-06-30', {
      entries: list, openingBalanceCents: first ? opening : null, closingBalanceCents: last ? closing : null,
      ...(first && last ? {} : { partial: { opening: interim || first ? opening : null, closing: interim || last ? closing : null } }), ...over(i + 1),
    })
  })
}

test('#1324 drei Seiten mit eigener Nummer, Umbruch mitten im Tag: auch die Miete des zweiten Mieters', () => {
  const split = [[entry('2025-06-02', 100), entry('2025-06-03', 85000)], [entry('2025-06-03', 85000, 'Miete', MAX)], [entry('2025-06-04', 600)]]
  for (const interim of [true, false]) {
    for (const over of [(n: number) => ({ statementId: `M-${n}`, page: n }), (n: number) => ({ statementId: `M-${n}` }), () => ({ statementId: 'M' })]) {
      const pages = pagesOf(split, over, interim)
      for (const order of bothWays(pages)) {
        const p = plan(order.map((s, i) => ({ ...s, file: `${i}.xml` })), empty())
        assert.equal(p.writes.transactions.length, 4)
        assert.deepEqual(p.findings, [])
        assert.equal(plan(order, empty()).writes.transactions.length, 4, 'als eine Datei')
      }
      // Einzeln eingelesen geht die Miete nie still verloren
      const [first, second] = pages
      if (!first || !second) assert.fail()
      const p = plan([second], apply(empty(), plan([first], empty(), 'erste')), 'zweite')
      assert.equal(p.writes.transactions.length + asked(p).length, 1)
    }
  }
})

test('#1324 eine Datei mit Seiten ohne Zwischensalden: die gleiche Miete auf zwei Seiten bleibt zweimal, der Endsaldo beweist es', () => {
  const split = [[entry('2025-06-03', 85000)], [entry('2025-06-03', 85000)], [entry('2025-06-04', 600)]]
  const p = plan(pagesOf(split, () => ({ statementId: 'M' }), false), empty())
  assert.deepEqual(p.writes.transactions.map((t) => t.amountCents), [85000, 85000, 600])
  assert.deepEqual(p.findings, [])
  // Fehlt die mittlere Seite, geht die Summe nicht auf
  const [a, , c] = pagesOf(split, () => ({ statementId: 'M' }), false)
  if (!a || !c) assert.fail()
  assert.match(plan([a, c], empty()).findings.map((f) => f.message).join(), /^Die Seiten dieses Auszugs ergeben zusammen nicht seinen Endsaldo \(850,00 € zu wenig\)/)
})

test('#1324 Import zurückgenommen, Tag inzwischen aus anderer Datei: das ZIP bringt den fehlenden Umsatz', () => {
  const zip = [statement([entry('2025-06-03', 85000), entry('2025-06-03', 85000, 'Miete', MAX)], '2025-06-01', '2025-06-15', { file: 'a' }), statement([entry('2025-06-20', 100)], '2025-06-16', '2025-06-30', { file: 'b' })]
  const full = apply(empty(), plan(zip, empty(), 'z'))
  const gone = full.imports.find((i) => i.toDate === '2025-06-15')?.id
  const back = { ...full, imports: full.imports.filter((i) => i.id !== gone), days: full.days.filter((d) => d.importId !== gone), transactions: full.transactions.filter((t) => t.importId !== gone) }
  const other = apply(back, plan([statement([entry('2025-06-03', 85000)], '2025-06-03', '2025-06-03')], back, 'andere'))
  const p = plan(zip, other, 'z')
  assert.deepEqual(p.writes.transactions.map((t) => t.counterpartyName), ['Max Muster'])
  assert.deepEqual(daysOf(apply(other, p)), ['konto-0 2025-06-03 1 85000 0', 'konto-0 2025-06-03 1 85000 0', 'konto-0 2025-06-20 1 100 0'])
})

test('#1324 alte Doppelte beiseitegelegt: ein weiterer Auszug zeigt den Tag als bekannt', () => {
  const s = read(statement(june, '2025-06-01', '2025-06-30'))
  const rent = s.transactions.find((t) => t.amountCents === 85000)
  if (!rent) assert.fail()
  const old: BankStock = { ...s, imports: s.imports.map((i) => ({ ...i, fingerprintVersion: 1 })), transactions: [...s.transactions, { ...rent, id: 'doppelt', setAside: 'other' }],
    days: s.days.map((d) => (d.date === rent.bookingDate ? { ...d, entryCount: 2, creditCents: 170000 } : d)) }
  const p = plan([statement(june, '2025-06-03', '2025-06-04')], old, 'neu')
  assert.deepEqual([p.findings, p.summary.knownDays], [[], 2])
  // Zwei echte gleiche, eine davon beiseite: Ein Auszug mit beiden stimmt weiter
  const both = plan([statement([rent, rent].map((t) => entry(t.bookingDate, t.amountCents)), '2025-06-03', '2025-06-03')], old, 'neu2')
  assert.deepEqual(both.findings, [])
})

test('Invariante #1324: Seiten mit und ohne Zwischensalden, als ZIP, als eine Datei und einzeln: nie falsch ohne Befund', () => {
  const rnd = random(1325)
  const int = (n: number) => Math.floor(rnd() * n)
  const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => ({ v, k: rnd() })).sort((a, b) => a.k - b.k).map(({ v }) => v)
  for (let round = 0; round < 800; round++) {
    const refs = int(3)
    const ledger = Array.from({ length: 2 + int(7) }, () => entry(`2025-06-0${1 + int(3)}`, (rnd() < 0.7 ? 1 : -1) * (1 + int(2)) * 100, 'Miete', int(2) === 0 ? MAX : {}))
      .sort((a, b) => (a.bookingDate < b.bookingDate ? -1 : a.bookingDate > b.bookingDate ? 1 : 0)).map((e, i) => ({ ...e, bankReference: refs === 0 ? null : refs === 1 ? `R${i}` : 'SEPA' }))
    const split: BankEntry[][] = []
    for (let at = 0; at < ledger.length;) {
      split.push(ledger.slice(at, at + 1 + int(3)))
      at += split.at(-1)?.length ?? 1
    }
    const numbering = int(3)
    const pages = pagesOf(split, (n) => ({ statementId: numbering === 0 ? `M-${n}` : 'M', ...(numbering === 1 ? { page: n } : {}) }), int(2) === 0)
    const expected = ledger.map((e) => `${e.bookingDate} ${e.amountCents} ${e.counterpartyIban}`).sort()
    const check = (s: BankStock, findings: number, how: string) => {
      if (findings === 0) assert.deepEqual(s.transactions.map((t) => `${t.bookingDate} ${t.amountCents} ${t.counterpartyIban}`).sort(), expected, `${how}, Runde ${round}`)
    }
    const zip = plan(shuffled(pages.map((s, i) => ({ ...s, file: `${i}` }))), empty())
    check(apply(empty(), zip), trouble(zip), 'ZIP')
    const one = plan(pages, empty())
    check(apply(empty(), one), trouble(one), 'eine Datei')
    let single = empty()
    let findings = 0
    for (const [i, s] of shuffled(pages).entries()) {
      const p = plan([s], single, `einzeln-${i}`)
      findings += trouble(p)
      single = apply(single, p)
    }
    check(single, findings, 'einzeln')
  }
})

// Der Vermieter sieht auf seinem Konto nach und beantwortet jede Frage nach dem, was dort steht
// Eine Sammelbuchung aus zwei gleich hohen Posten, wie die Bank sie aufschlüsselt; auf dem Konto eine Zeile
const batchOf = (date: string, cents: number, reference: string | null): BankEntry[] => [{}, MAX].map((who, i) => entry(date, cents, 'Miete',
  { ...who, bankReference: reference === null ? null : `${reference}-${i + 1}`, batch: { reference, part: i + 1, parts: 2, totalCents: 2 * cents } }))

type Booked = { bookingDate: string; amountCents: number; counterpartyIban: string | null; counterpartyName: string | null }
const fullKey = (l: Booked): string => `${l.bookingDate}|${l.amountCents}|${l.counterpartyIban}|${l.counterpartyName}`
const batchFullKey = (date: string, cents: number): string => `${date}|${cents}|Sammelbuchung`
function planAnswered(statements: BankStatement[], stock: BankStock, sha: string, ledger: readonly BankEntry[], singleKey: (l: Booked) => string = fullKey, batchKey: (date: string, cents: number) => string = batchFullKey): ImportPlan {
  const decisions: ImportDecision[] = []
  let p = plan(statements, stock, sha)
  const held = new Map<string, number>()
  const hold = (key: string) => held.set(key, (held.get(key) ?? 0) + 1)
  for (const t of [...stock.transactions, ...p.writes.transactions]) if ((t.batchPart ?? 1) === 1) hold(t.batchTotalCents === null ? singleKey(t) : batchKey(t.bookingDate, t.batchTotalCents))
  const truth = ledger.filter((e) => (e.batch?.part ?? 1) === 1).map((e) => (e.batch ? batchKey(e.bookingDate, e.batch.totalCents) : singleKey(e)))
  while (asked(p).length > 0) {
    for (const q of asked(p)) {
      const key = q.parts > 0 ? batchKey(q.bookingDate, q.amountCents) : singleKey(q)
      const extra = Math.max(0, Math.min(q.count, truth.filter((k) => k === key).length - (held.get(key) ?? 0)))
      for (let n = 0; n < extra; n++) hold(key)
      decisions.push({ type: 'line', key: q.key, separate: extra > 0, extra })
    }
    p = plan(statements, stock, sha, decisions)
  }
  return p
}
const lineTexts = (list: readonly { bookingDate: string; amountCents: number; counterpartyIban: string | null; purpose: string }[]): string[] =>
  list.map((e) => `${e.bookingDate} ${e.amountCents} ${e.counterpartyIban} ${e.purpose}`).sort()
const NOBODY: Partial<BankEntry> = { counterpartyName: null, counterpartyIban: null }

test('#1324 vier Seiten-Dateien im ZIP, Mitte nur mit Zwischensalden: die Miete von Max neben einer gleich hohen ohne Zahler', () => {
  for (const max of ['Miete', 'Miete Juni']) {
    for (const first of [entry('2025-06-17', 85000, 'Miete', NOBODY), entry('2025-06-17', 85000, 'Miete', MAX)]) {
      const split = [[entry('2025-06-16', 100), first], [entry('2025-06-17', 85000, max, MAX), entry('2025-06-17', -200)], [entry('2025-06-18', 300)], [entry('2025-06-19', 400)]]
      for (const interim of [true, false]) {
        const pages = pagesOf(split, (n) => ({ statementId: `P-${n}`, fromDate: null, toDate: null, file: `s${n}.xml` }), interim)
        const p = plan(pages, empty())
        assert.deepEqual(lineTexts(p.writes.transactions), lineTexts(split.flat()))
        assert.equal(trouble(p), 0)
      }
    }
  }
})

test('#1324 zwei Mittelseiten ohne Salden mit derselben Zeile: im ZIP zwei Umsätze, auch wenn die Dateien gleich sind', () => {
  const twin = entry('2025-06-17', 85000)
  const split = [[entry('2025-06-16', 100)], [twin], [twin], [entry('2025-06-18', 300)]]
  const [a, b, c, d] = pagesOf(split, () => ({ statementId: 'P', fromDate: null, toDate: null }), false)
  if (!a || !b || !c || !d) assert.fail()
  for (const again of [undefined, true] as const) {
    const p = plan([{ ...a, file: '1' }, { ...b, file: '2' }, { ...c, file: '3', ...(again ? { again } : {}) }, { ...d, file: '4' }], empty())
    assert.deepEqual([p.writes.transactions.length, trouble(p)], [4, 0])
  }
  // Fehlt die letzte Seite mit dem Endsaldo, beweist nichts die zweite: eine Frage mit beiden Fundstellen
  const open = plan([{ ...a, file: '1.xml' }, { ...b, file: '2.xml' }, { ...c, file: '3.xml' }], empty())
  assert.equal(open.writes.transactions.length + asked(open).length, 3)
  assert.ok(asked(open).every((q) => q.place !== q.other?.place && /„[23]\.xml“/.test(q.place)))
})

test('#1324 eine Datei, vier Stmt als Seiten eines Auszugs, ein Tag über drei Seiten: alle Umsätze', () => {
  const [d10, d11] = ['2025-06-10', '2025-06-11']
  const split = [[entry('2025-06-09', 100), entry(d10, 85000)], [entry(d10, 85000), entry(d10, 85000, 'Miete', MAX), entry(d10, -300)], [entry(d10, 85000), entry(d11, 500)], [entry(d11, 600), entry(d11, 700), entry(d11, 600)]]
  for (const interim of [true, false]) {
    for (const id of [(n: number) => ({ statementId: `S-${n}` }), () => ({ statementId: 'S' })]) {
      const p = plan(pagesOf(split, id, interim), empty())
      assert.deepEqual([p.writes.transactions.length, trouble(p)], [10, 0])
    }
  }
})

test('#1324 der Anfangssaldo des ganzen Auszugs auf jeder Seite beweist keine Kopie', () => {
  const split = [[entry('2025-06-03', 85000)], [entry('2025-06-03', 85000, 'Miete', MAX)], [entry('2025-06-03', 600)]]
  const pages = pagesOf(split, (n) => ({ statementId: `M-${n}` }), false).map((s) => (s.closingBalanceCents === null ? { ...s, openingBalanceCents: 100000, partial: { opening: 100000, closing: null } } : s))
  let single = empty()
  for (const [i, s] of pages.entries()) single = apply(single, planAnswered([s], single, `s${i}`, split.flat()))
  assert.deepEqual(lineTexts(single.transactions), lineTexts(split.flat()))
  assert.deepEqual(lineTexts(apply(empty(), planAnswered(pages, empty(), 'zip', split.flat())).transactions), lineTexts(split.flat()))
})

test('#1324 ein Nachtrag gehört dem Import, der ihn brachte: jeder der beiden lässt sich für sich zurücknehmen', () => {
  const split = [[entry('2025-06-03', 85000)], [entry('2025-06-03', 85000, 'Miete', MAX)]]
  const [one, two] = pagesOf(split, (n) => ({ statementId: `6/${n}`, partial: undefined }), true)
  if (!one || !two) assert.fail()
  const pages = [{ ...one, closingBalanceCents: 185000 }, { ...two, openingBalanceCents: 185000 }]
  const without = (s: BankStock, sha: string): BankStock => {
    const gone = new Set(s.imports.filter((i) => i.fileSha256 === sha).map((i) => i.id))
    return { ...s, imports: s.imports.filter((i) => !gone.has(i.id)), days: s.days.filter((d) => !gone.has(d.importId)), transactions: s.transactions.filter((t) => !gone.has(t.importId)) }
  }
  const fromA = apply(empty(), plan(pages.slice(0, 1), empty(), 'A'))
  const both = apply(fromA, plan(pages.slice(1), fromA, 'B'))
  assert.deepEqual(daysOf(both), ['konto-0 2025-06-03 1 85000 0', 'konto-0 2025-06-03 1 85000 0'])
  assert.deepEqual(daysOf(without(both, 'B')), daysOf(fromA))
  const onlyB = without(both, 'A')
  assert.deepEqual(onlyB.transactions.map((t) => t.counterpartyName), ['Max Muster'])
  assert.deepEqual(daysOf(onlyB), ['konto-0 2025-06-03 1 85000 0'])
  // Wieder eingelesen steht alles einmal da, in beiden Richtungen
  for (const [rest, sha, page] of [[onlyB, 'A', pages[0]], [without(both, 'B'), 'B', pages[1]]] as const) {
    if (!page) assert.fail()
    const p = plan([page], rest, sha)
    assert.deepEqual([lineTexts(apply(rest, p).transactions), trouble(p)], [lineTexts(split.flat()), 0])
  }
  // Der Monatsauszug kennt danach jeden Umsatz
  const month = plan([statement(split.flat(), '2025-06-01', '2025-06-30', { openingBalanceCents: 100000, closingBalanceCents: 270000 })], both, 'M')
  assert.deepEqual([month.writes.transactions, trouble(month)], [[], 0])
})

test('#1324 zwei gleiche Sammelbuchungen mit eigener Kennung: Seite 3, dann der ganze Auszug, dann Seite 2: jede einmal', () => {
  const day = '2025-06-13'
  const [one, two] = [batchOf(day, 85000, 'R25'), batchOf(day, 85000, 'R27')]
  const split = [[entry('2025-06-12', 100)], one, [...two, entry('2025-06-16', 200)]]
  const [, second, third] = pagesOf(split, (n) => ({ statementId: 'A', page: n }), false)
  if (!second || !third) assert.fail()
  const month = statement(split.flat(), '2025-06-01', '2025-06-15', { statementId: 'M', openingBalanceCents: 100000, closingBalanceCents: 100000 + 100 + 340000 })
  let s = empty()
  for (const [i, f] of [third, month, second].entries()) s = apply(s, plan([f], s, `d${i}`))
  assert.deepEqual(s.transactions.filter((t) => t.bookingDate === day).map((t) => t.batchReference).sort(), ['R25', 'R25', 'R27', 'R27'])
})

// ---------- CSV-Datei der Bank (#1018) ----------
// Dieselben Umsätze, wie eine Bank sie als CSV nennt: ohne Salden und Kennungen, je nach Bank ohne IBAN oder Namen, mit anderem
// Text, neueste zuerst. Eine Sammelbuchung ist dort eine Zeile.
type CsvStyle = { iban?: boolean; name?: boolean; upper?: boolean }
function csvOf(ledger: readonly BankEntry[], fromDate: string, toDate: string, { iban = true, name = true, upper = false }: CsvStyle = {}): BankStatement {
  const rows = ledger.filter((e) => e.bookingDate >= fromDate && e.bookingDate <= toDate && (e.batch?.part ?? 1) === 1).map((e) => {
    const party = !name || e.batch || e.counterpartyName === null ? null : upper ? e.counterpartyName.toUpperCase() : e.counterpartyName
    return entry(e.bookingDate, e.batch?.totalCents ?? e.amountCents, `GUTSCHRIFT ${e.purpose}`, { counterpartyName: party, counterpartyIban: iban && !e.batch ? e.counterpartyIban : null })
  }).reverse()
  return { format: 'csv', statementId: null, accountIban: OWN[0] ?? null, accountOtherId: null, createdAt: '2025-07-20', fromWholeDay: true, fromDate: null, toDate: null, openingBalanceCents: null, closingBalanceCents: null, entries: rows }
}
const CSV_STYLES: CsvStyle[] = [{}, { iban: false }, { iban: false, upper: true }, { iban: false, name: false }]
const daysAndCents = (list: readonly { bookingDate: string; amountCents: number }[]): string[] => list.map((e) => `${e.bookingDate} ${e.amountCents}`).sort()
// Zwei gleiche Mieten eines Zahlers und eine gleich hohe eines anderen am selben Tag
const threeRents = [entry('2025-06-02', 100), entry('2025-06-03', 85000), entry('2025-06-03', 85000), entry('2025-06-03', 85000, 'Miete', MAX), entry('2025-06-03', -1234, 'Strom', NOBODY), entry('2025-06-05', 900)]

test('#1018 CSV und camt oder MT940 desselben Zeitraums, in beiden Reihenfolgen: jeder Umsatz einmal, ohne Frage und ohne Befund', () => {
  for (const style of CSV_STYLES) {
    const others = [statement(threeRents, '2025-06-01', '2025-06-30'), statement(threeRents, '2025-06-01', '2025-06-30', { format: 'mt940', statementId: '6/1' }), { ...report(threeRents, '2025-06-01', '2025-07-01') }]
    for (const other of others) {
      for (const files of bothWays([csvOf(threeRents, '2025-06-01', '2025-06-30', style), other])) {
        let s = empty()
        for (const [i, f] of files.entries()) {
          const p = plan([f], s, `f${i}`)
          assert.deepEqual([p.findings, asked(p)], [[], []], `${files.map((x) => x.format).join(' dann ')} ${JSON.stringify(style)}`)
          s = apply(s, p)
        }
        assert.deepEqual(daysAndCents(s.transactions), daysAndCents(threeRents))
      }
    }
  }
})

test('#1018 überlappende CSV-Dateien: gemeinsame Tage einmal, neue kommen dazu, ohne Frage', () => {
  const ledger = [...threeRents, entry('2025-06-09', 85000), entry('2025-06-09', 85000)]
  for (const style of CSV_STYLES) {
    for (const files of bothWays([csvOf(ledger, '2025-06-01', '2025-06-05', style), csvOf(ledger, '2025-06-03', '2025-06-30', style)])) {
      let [s, open] = [empty(), 0]
      for (const [i, f] of files.entries()) {
        const p = plan([f], s, `f${i}`)
        open += trouble(p)
        s = apply(s, p)
      }
      assert.deepEqual([daysAndCents(s.transactions), open], [daysAndCents(ledger), 0])
    }
  }
})

test('#1018 eine CSV-Datei, die mitten im Tag beginnt: was noch fehlte, kommt dazu oder ist eine Frage, nie still weg', () => {
  const cut = csvOf(threeRents, '2025-06-03', '2025-06-30')
  const without = (s: BankStatement): BankStatement => ({ ...s, entries: s.entries.filter((e, i) => i !== s.entries.findIndex((x) => x.amountCents === 85000)) })
  const [short, first] = [without(cut), read(without(cut))]
  // Aus der zweiten CSV-Datei kommt der Umsatz dazu, denn sie enthält alles aus der ersten
  const csv = plan([csvOf(threeRents, '2025-06-01', '2025-06-30')], first, 'csv')
  assert.deepEqual([daysAndCents(apply(first, csv).transactions), trouble(csv)], [daysAndCents(threeRents), 0])
  // Ein anderes Format kann den Zahler anders nennen: Dort ist es eine Frage
  const month = statement(threeRents, '2025-06-01', '2025-06-30')
  const q = asked(plan([month], first, 'camt'))
  assert.deepEqual(q.map((x) => [x.bookingDate, x.amountCents, x.count, x.other]), [['2025-06-03', 85000, 1, null]])
  assert.deepEqual(daysAndCents(apply(first, plan([month], first, 'camt', q.map((x) => ({ type: 'line', key: x.key, separate: true })))).transactions), daysAndCents(threeRents))
  for (const full of [month, csvOf(threeRents, '2025-06-01', '2025-06-30')]) {
    assert.deepEqual([plan([short], read(full), 'kurz').writes.transactions, trouble(plan([short], read(full), 'kurz'))], [[], 0])
    // Reicht die Datei weiter zurück, zeigt sie den Tag ganz, und das Weniger ist ein Befund
    const back = plan([without(csvOf(threeRents, '2025-06-01', '2025-06-30'))], read(full), 'kurz')
    assert.deepEqual([back.writes.transactions, asked(back).length, back.findings.length], [[], 0, 1])
  }
})

test('#1018 zwei CSV-Dateien, die mitten am Tag aneinander anschließen: Mit Saldo je Zeile zählt auch die zweite gleiche Miete', () => {
  const [a, b] = [[entry('2025-06-02', 100), entry('2025-06-03', 85000)], [entry('2025-06-03', 85000), entry('2025-06-05', 900)]]
  const file = (list: BankEntry[], opening: number): BankStatement => ({ ...csvOf(list, '2025-06-01', '2025-06-30'), openingBalanceCents: opening, closingBalanceCents: opening + net(list) })
  for (const files of bothWays([file(a, 1000), file(b, 1000 + net(a))])) {
    let s = empty()
    for (const [i, f] of files.entries()) {
      const p = plan([f], s, `f${i}`)
      assert.equal(trouble(p), 0)
      s = apply(s, p)
    }
    assert.deepEqual(daysAndCents(s.transactions), daysAndCents([...a, ...b]))
  }
  // Passen die Salden gar nicht zueinander, sind es andere Stellen des Kontos: Das wird gefragt
  const far = plan([file(b, 777777)], read(file(a, 1000)), 'fern')
  assert.equal(asked(far).length, 1)
  // Dieselben Umsätze in zwei Dateien mit Saldo bleiben einmal, auch wenn eine mitten am Tag beginnt
  const all = [...a, ...b]
  for (const files of bothWays([file(all, 1000), file(all.slice(2), 1000 + net(a))])) {
    const first = read(...files.slice(0, 1))
    const p = plan(files.slice(1), first, 'zwei')
    assert.deepEqual([daysAndCents(apply(first, p).transactions), trouble(p)], [daysAndCents(all), 0])
  }
})

test('#1018 Saldo und Zeilenfolge zeigen, ob eine CSV-Datei weitergeht oder dasselbe Stück zeigt', () => {
  const D = '2025-06-03'
  const [rent, back] = [entry(D, 85000, 'Miete', MAX), entry(D, -85000, 'Umbuchung', NOBODY)]
  // Dateien nennen die neueste Zeile zuerst
  const file = (list: BankEntry[], opening: number): BankStatement => ({ ...csvOf(list, D, '2025-06-30'), openingBalanceCents: opening, closingBalanceCents: opening + net(list) })
  const both = (files: BankStatement[]): { stock: BankStock; asks: number } => {
    let [s, asks] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const p = plan([f], s, `f${i}`)
      asks += trouble(p)
      s = apply(s, p)
    }
    return { stock: s, asks }
  }
  for (const files of bothWays([file([rent, back], -169900), file([rent, rent], -169900)])) {
    const { stock, asks } = both(files)
    assert.deepEqual([daysAndCents(stock.transactions), asks], [daysAndCents([rent, back, rent, rent]), 0])
  }
  // Je eine Zeile, die an die andere anschließt
  const single = both([file([rent], 0), file([rent], 85000)])
  assert.deepEqual([single.stock.transactions.length, single.asks], [2, 0])
  // Kehrt der Saldo zurück, ist beides möglich: gefragt, nicht still weggelassen
  assert.ok(both([file([rent, back], 0), file([rent, back], 0)]).asks > 0)
  // Dasselbe Stück mit gleichem Saldo bleibt einmal
  const same = both([file([rent, entry(D, 100)], 0), file([rent, entry(D, 100), entry('2025-06-05', 5)], 0)])
  assert.deepEqual([same.stock.transactions.length, same.asks], [3, 0])
  // Überschneiden sich beide nur in einem Stück, steht auf beiden Seiten eine Miete: Sie fällt nicht still weg
  const partly = both([file([rent, entry(D, 100)], 0), file([entry(D, 100), rent], 85000)])
  assert.ok(partly.asks > 0)
})

test('#1018 heben sich die einzigen Zeilen einer CSV-Datei auf, bleibt ihr Saldo offen: Die zweite Zahlung ist eine Frage', () => {
  const file = (rows: string): BankStatement => {
    const r = readBankTable(Buffer.from(`IBAN;${OWN[0]}\n\nBuchungstag;Name;Verwendungszweck;Betrag;Währung;Saldo nach Buchung\n${rows}`), { values: { 'complete:2025-06-03': 'yes', allCredits: 'yes' } }, { accounts: [], today: '2025-08-01' })
    return ('read' in r ? r.read?.statements[0] : undefined) ?? assert.fail(JSON.stringify(r))
  }
  const [out, rent] = ['03.06.2025;;Umbuchung;-850,00;EUR;', '03.06.2025;Erika Beispiel;Miete;850,00;EUR;']
  // Auf dem Konto: Umbuchung, Umbuchung, Miete; die zweite Datei zeigt die letzten beiden
  const [first, second] = [file(`${out}150,00\n`), file(`${out}-700,00\n${rent}150,00\n`)]
  for (const files of bothWays([first, second])) {
    let [s, asks] = [empty(), 0]
    for (const [i, f] of files.entries()) {
      const p = plan([f], s, `f${i}`)
      asks += asked(p).length
      s = apply(s, p)
    }
    assert.ok(asks > 0)
  }
})

test('#1018 Invariante: CSV-Dateien mit Saldo, die zusammen lückenlos sind, ergeben ohne Frage jeden Umsatz genau einmal', () => {
  const rnd = random(1019)
  const int = (n: number): number => Math.floor(rnd() * n)
  let quiet = 0
  for (let round = 0; round < 3000; round++) {
    const amounts = int(2) === 0 ? [100, -100, 200] : [85000, -85000, -1234, 700]
    const n = 2 + int(6)
    const days = Array.from({ length: n }, () => `2025-06-0${2 + int(3)}`).sort()
    const ledger = days.map((d) => entry(d, amounts[int(amounts.length)] ?? 100, 'Miete', int(2) === 0 ? MAX : NOBODY))
    const seen = new Set<number>()
    let [s, asks] = [empty(), 0]
    for (let k = 0; k < 3; k++) {
      // Jede Datei beginnt und endet irgendwo, auch mitten am Tag, und schließt an das Gelesene an oder überschneidet es
      let [from, to] = [0, 0]
      do {
        from = int(n)
        to = from + 1 + int(n - from)
      } while (seen.size > 0 && (to < Math.min(...seen) || from > Math.max(...seen) + 1))
      const list = ledger.slice(from, to)
      const opening = 1000 + net(ledger.slice(0, from))
      const p = plan([{ ...csvOf(list, '2025-06-01', '2025-06-30'), openingBalanceCents: opening, closingBalanceCents: opening + net(list) }], s, `stueck-${k}`)
      asks += trouble(p)
      s = apply(s, p)
      for (let i = from; i < to; i++) seen.add(i)
    }
    if (asks > 0) continue
    quiet++
    assert.deepEqual(daysAndCents(s.transactions), daysAndCents(ledger.filter((_, i) => seen.has(i))), `Runde ${round}`)
  }
  assert.ok(quiet > 2000, `nur ${quiet} ohne Frage`)
})

test('#1018 eine Datei ohne IBAN: Zwei gleich hohe Zahlungen finden über den Verwendungszweck zueinander', () => {
  const D = '2025-06-03'
  const [a, b] = [entry(D, 85000, 'Miete Garage'), entry(D, 85000, 'Miete Wohnung')]
  for (const other of [statement([a, b], D, D), csvOf([a, b], D, '2025-06-30')]) {
    const bare = { ...csvOf([a, b], D, '2025-06-30', { iban: false }), entries: [entry(D, 85000, b.purpose, { counterpartyIban: null })] }
    const p = plan([other], read({ ...bare, entries: bare.entries.map((e) => ({ ...e, counterpartyName: null })) }), 'voll')
    const missing = [...asked(p).filter((q) => q.other === null).map((q) => q.purpose), ...p.writes.transactions.map((t) => t.purpose)]
    assert.deepEqual(missing.map((t) => /Garage/.test(t)), [true], other.format)
  }
})

test('#1018 CSV zurückgenommen: camt bringt den Tag wieder, und umgekehrt; der andere Import bleibt', () => {
  const pair = [csvOf(threeRents, '2025-06-01', '2025-06-03'), statement(threeRents, '2025-06-01', '2025-06-30')]
  for (const [first, second] of [pair, [...pair].reverse()]) {
    if (!first || !second) assert.fail()
    const one = apply(empty(), plan([first], empty(), 'eins'))
    const two = apply(one, plan([second], one, 'zwei'))
    const gone = new Set(two.imports.filter((i) => i.fileSha256 === 'eins').map((i) => i.id))
    const left = { ...two, imports: two.imports.filter((i) => !gone.has(i.id)), days: two.days.filter((d) => !gone.has(d.importId)), transactions: two.transactions.filter((t) => !gone.has(t.importId)) }
    const again = plan([first.format === 'csv' ? second : first], left, first.format === 'csv' ? 'zwei' : 'eins')
    assert.equal(trouble(again), 0)
    assert.deepEqual(daysAndCents(apply(left, again).transactions), daysAndCents(threeRents))
  }
})

test('#1018 ein Umsatz über 0 € in nur einer der beiden Dateien ist keine Frage', () => {
  const zero = [...threeRents, entry('2025-06-05', 0, 'Rechnungsabschluss', NOBODY)]
  for (const [a, b] of [[zero, threeRents], [threeRents, zero]] as const) {
    for (const files of bothWays([csvOf(a, '2025-06-01', '2025-06-30'), statement(b, '2025-06-01', '2025-06-30')])) {
      const s = apply(empty(), plan(files.slice(0, 1), empty(), 'eins'))
      const p = plan(files.slice(1), s, 'zwei')
      assert.deepEqual([p.findings, asked(p), p.writes.transactions], [[], [], []])
    }
  }
})

test('Invariante #1324: ein Konto, in jeder Aufteilung eingelesen: nie still falsch, und mit Antworten stimmt es', () => {
  const rnd = random(13241)
  // Eigene Folge, damit die übrigen Fälle dieselben bleiben
  const csvRnd = random(1018)
  const csvInt = (n: number) => Math.floor(csvRnd() * n)
  const int = (n: number) => Math.floor(rnd() * n)
  const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => ({ v, k: rnd() })).sort((a, b) => a.k - b.k).map(({ v }) => v)
  let [csvQuiet, csvAnswered] = [0, 0]
  for (let round = 0; round < 1500; round++) {
    const who = [{}, MAX, NOBODY]
    // Je Buchung eine Zeile oder eine Sammelbuchung in Posten; Kennungen: keine, je Buchung eine eigene oder nur manchmal eine
    const [refs, batches] = [int(3), int(2) === 0]
    const bookings = Array.from({ length: 2 + int(8) }, () => `2025-06-0${1 + int(3)}`).sort().map((date, i): BankEntry[] => {
      const reference = refs === 1 || (refs === 2 && int(2) === 0) ? `R${i}` : null
      return batches && int(3) === 0 ? batchOf(date, 100, reference) : [entry(date, (rnd() < 0.65 ? 1 : -1) * (1 + int(2)) * 100, 'Miete', { ...who[int(3)], bankReference: reference })]
    })
    // Manchmal steht eine nachgebuchte Buchung außer der Reihe
    const late = int(4) === 0 && bookings.length > 4
    if (late) bookings.splice(int(bookings.length), 0, ...bookings.splice(int(bookings.length), 1))
    const ledger = bookings.flat()
    const split: BankEntry[][] = []
    for (let at = 0; at < bookings.length;) {
      const page = bookings.slice(at, at + 1 + int(3))
      split.push(page.flat())
      at += page.length
    }
    // Salden auf jeder Seite, nur Zwischensalden, nur Anfang und Ende, oder der Anfangssaldo auf jeder Seite wiederholt
    const [balances, numbering, mt940, ranged] = [int(4), int(4), int(4) === 0, int(3) > 0]
    let pages = pagesOf(split, (n) => ({
      statementId: mt940 || numbering === 0 ? `6/${n}` : numbering === 1 ? `M-${n}` : 'M', ...(numbering === 3 && !mt940 ? { page: n } : {}),
      ...(mt940 ? { format: 'mt940' as const } : {}), ...(ranged || mt940 ? {} : { fromDate: null, toDate: null }),
    }), balances !== 2 && balances !== 3)
    if (balances === 0 || mt940) pages = pages.map((s) => ({ ...s, openingBalanceCents: s.openingBalanceCents ?? s.partial?.opening ?? null, closingBalanceCents: s.closingBalanceCents ?? s.partial?.closing ?? null, partial: undefined }))
    if (mt940 && balances > 1) {
      let balance = 100000
      pages = pages.map((s) => ({ ...s, openingBalanceCents: balance, closingBalanceCents: (balance += net(s.entries)) }))
    }
    if (balances === 3 && !mt940) pages = pages.map((s) => (s.closingBalanceCents === null ? { ...s, openingBalanceCents: 100000, partial: { opening: 100000, closing: null } } : s))
    // Daneben manchmal derselbe Zeitraum als Monatsauszug, als Tagesauszug oder als Bericht
    // (ein Tagesauszug nennt dann andere Salden als seine Umsätze, siehe `from`)
    const beside = late ? 4 * int(2) : int(5)
    const day = `2025-06-0${1 + int(3)}`
    const from = (d: string): number => 100000 + net(ledger.filter((e) => e.bookingDate < d))
    const whole = (a: string, b: string, over: Partial<BankStatement>): BankStatement => {
      const s = statement(ledger, a, b, over)
      return { ...s, openingBalanceCents: from(a), closingBalanceCents: from(a) + net(s.entries) }
    }
    const extra = beside === 0 ? [whole('2025-06-01', '2025-06-15', { statementId: 'X' })] : beside === 1 ? [whole(day, day, { statementId: 'T' })] : beside === 2 ? [{ ...report(ledger, '2025-06-01', '2025-06-10') }] : []
    const all = [...pages, ...extra]
    const expected = lineTexts(ledger)
    const check = (stock: BankStock, open: number, how: string): void => {
      if (open === 0) assert.deepEqual(lineTexts(stock.transactions), expected, `${how}, Runde ${round}`)
    }
    const named = shuffled(all).map((s, i) => ({ ...s, file: `${i}.xml` }))
    // Je Weg die Dateien, die nacheinander eingelesen werden. Nachgebuchtes nur zusammen: Kehrt dazu der Saldo zurück, verrät eine
    // einzelne Seite nicht, dass sie außer der Reihe steht.
    const half = int(all.length + 1)
    const ways: [string, BankStatement[][]][] = [['ZIP', [named]], ['eine Datei', [all]], ...(late ? [] : [['einzeln', shuffled(all).map((s) => [s])] satisfies [string, BankStatement[][]]])]
    // Halbe Auszüge in einem ZIP: Dass eine Seite fehlt, zeigen die Zwischensalden oder die Summe. Heben sich ihre Umsätze auf oder
    // fehlen die Zwischensalden, sieht es niemand.
    if (!late && (balances === 0 || mt940) && pages.every((s) => net(s.entries) !== 0)) ways.push(['zwei ZIP', [named.slice(0, half), named.slice(half)].filter((l) => l.length > 0)])
    // Dazu CSV-Dateien der Bank (#1018), je einzeln eingelesen, mitunter erst mitten im ersten Tag beginnend
    if (!late) {
      const csvBalances = csvInt(2) === 0
      const lists = Array.from({ length: 1 + csvInt(2) }, () => {
        const csv = csvOf(ledger, `2025-06-0${1 + csvInt(3)}`, '2025-06-03', CSV_STYLES[csvInt(CSV_STYLES.length)])
        // Nicht neben einzelnen Seiten, die sich mit eigenen Salden als ganzer Auszug ausgeben: Fehlt beiden etwas anderes, sieht es niemand
        const cut = csvInt(4) === 0 && balances !== 0 && !mt940 ? { ...csv, entries: csv.entries.slice(0, -1) } : csv
        if (!csvBalances) return cut
        // Mit Saldo je Zeile auch mitten am Tag endend: Dann schließt die nächste Datei an oder zeigt dasselbe Stück
        const list = csvInt(3) === 0 && balances !== 0 && !mt940 ? cut.entries.slice(1) : cut.entries
        const older = csv.entries.slice(csv.entries.length - (csv.entries.length - cut.entries.length))
        const opening = 100000 + net(ledger.filter((e) => e.bookingDate < (csv.entries.at(-1)?.bookingDate ?? '') && (e.batch?.part ?? 1) >= 1)) + net(older)
        return { ...cut, entries: list, openingBalanceCents: opening, closingBalanceCents: opening + net(list) }
      }).filter((c) => c.entries.length > 0)
      const files = [...all, ...lists].map((s) => ({ s, k: csvRnd() })).sort((a, b) => a.k - b.k).map(({ s }) => [s])
      // CSV nennt den Zahler nicht immer: Verglichen wird, was auf dem Konto je Tag steht
      const payer = (l: Booked): string => (lists.every((c) => c.entries.every((e) => e.counterpartyName !== null)) ? (l.counterpartyName ?? '').toLowerCase() : '')
      const keyOf = (l: Booked): string => `${l.bookingDate}|${l.amountCents}|${payer(l)}`
      const keysOf = (list: readonly BankEntry[] | BankStock['transactions']): string[] => list.flatMap((t) => {
        const [part, total] = 'batch' in t ? [t.batch?.part ?? 1, t.batch?.totalCents ?? null] : [t.batchPart ?? 1, t.batchTotalCents]
        return part > 1 ? [] : [total === null ? `${t.bookingDate} ${t.amountCents}` : `${t.bookingDate} ${total}`]
      }).sort()
      let [quiet, open, answered, findings] = [empty(), 0, empty(), 0]
      for (const [i, f] of files.entries()) {
        const p = plan(f, quiet, `csv-${i}`)
        open += trouble(p)
        quiet = apply(quiet, p)
        const q = planAnswered(f, answered, `csv-${i}`, ledger, keyOf, (date, cents) => `${date}|${cents}|`)
        findings += q.findings.length
        answered = apply(answered, q)
      }
      if (open === 0) { assert.deepEqual(keysOf(quiet.transactions), keysOf(ledger), `mit CSV, Runde ${round}`); csvQuiet++ }
      if (findings === 0) { assert.deepEqual(keysOf(answered.transactions), keysOf(ledger), `mit CSV und Antworten, Runde ${round}`); csvAnswered++ }
    }
    for (const [how, files] of ways) {
      let [quiet, open] = [empty(), 0]
      let [answered, findings] = [empty(), 0]
      for (const [i, f] of files.entries()) {
        const p = plan(f, quiet, `${how}-${i}`)
        open += trouble(p)
        quiet = apply(quiet, p)
        const q = planAnswered(f, answered, `${how}-${i}`, ledger)
        findings += q.findings.length
        answered = apply(answered, q)
      }
      check(quiet, open, how)
      check(answered, findings, `${how} mit Antworten`)
      // Umsätze und Tagessummen passen immer zusammen
      assert.equal(quiet.days.reduce((sum, d) => sum + d.entryCount, 0), quiet.transactions.filter((t) => (t.batchPart ?? 1) === 1).length)
      // Noch einmal eingelesen ändert sich nichts, und „eine Zahlung“ bleibt es
      // Beantwortetes ist gemerkt: Dieselbe Datei fragt nicht wieder
      if (findings === 0) assert.equal(asked(plan(files.at(-1) ?? [], answered, `${how}-${files.length - 1}`)).length, 0, `${how} gemerkt, Runde ${round}`)
      const again = planAnswered(files.at(-1) ?? [], answered, `${how}-${files.length - 1}`, ledger)
      if (findings === 0) assert.deepEqual(again.writes.transactions, [], `${how} noch einmal, Runde ${round}`)
    }
  }
  // Beides kommt oft genug vor
  assert.ok(csvQuiet > 100 && csvAnswered > 100, `${csvQuiet} ohne Frage, ${csvAnswered} mit Antworten`)
})

test('Invariante #1324: Nachgebuchtes mit Zwillingen in Tagesauszügen: nie still falsch, in einer Datei ohne Frage', () => {
  const rnd = random(61075)
  const int = (n: number) => Math.floor(rnd() * n)
  for (let round = 0; round < 1500; round++) {
    // Gebucht wird an Tag 1 bis 5; manche Buchung trägt einen früheren Buchungstag. Wenige Beträge, damit Zwillinge entstehen
    const refs = int(3)
    const booked = Array.from({ length: 3 + int(6) }, (_, i) => {
      const day = 1 + int(5)
      const reference = refs === 1 || (refs === 2 && int(2) === 0) ? `R${i}` : null
      return { day, e: entry(`2025-06-0${int(3) === 0 ? 1 + int(day) : day}`, int(3) === 0 ? -85000 : 85000, 'Miete', { ...(int(4) === 0 ? NOBODY : MAX), bankReference: reference }) }
    }).sort((a, b) => a.day - b.day)
    const ledger = booked.map((b) => b.e)
    const spanning = (a: number, b: number): BankStatement => {
      const before = 100000 + net(booked.filter((x) => x.day < a).map((x) => x.e))
      const own = booked.filter((x) => x.day >= a && x.day <= b).map((x) => x.e)
      return statement([], `2025-06-0${a}`, `2025-06-0${b}`, { entries: own, statementId: `S${a}-${b}`, openingBalanceCents: before, closingBalanceCents: before + net(own) })
    }
    const daily = [1, 2, 3, 4, 5].filter((d) => booked.some((b) => b.day === d)).map((d) => spanning(d, d))
    // Manchmal daneben derselbe Zeitraum in einem Stück, ein Teil davon oder ein zweiter Abruf der Tage, auch ohne Kennungen
    const [from, bare] = [1 + int(4), int(2) === 0]
    const second = (): BankStatement[] => daily.map((s) => ({ ...s, statementId: `Z${s.statementId}`, entries: s.entries.map((e) => (bare ? { ...e, bankReference: null } : e)) }))
    const extra = [[], [], [spanning(1, 5)], [spanning(from, from + 1 + int(5 - from))], second(), [spanning(1, 5), ...second()]][int(6)] ?? []
    const all = [...daily, ...extra.filter((s) => s.entries.length > 0)]
    const mixed = all.map((s, i) => ({ s: { ...s, file: `${i}.xml` }, k: rnd() })).sort((a, b) => a.k - b.k).map(({ s }) => s)
    const ways: [string, BankStatement[][]][] = [['eine Datei', [daily]], ['ZIP', [mixed]], ['der Reihe nach', daily.map((s) => [s])], ['einzeln', mixed.map((s) => [s])]]
    for (const [how, files] of ways) {
      let [quiet, open, answered, findings] = [empty(), 0, empty(), 0]
      for (const [i, f] of files.entries()) {
        const p = plan(f, quiet, `${how}-${i}`)
        open += trouble(p)
        quiet = apply(quiet, p)
        const q = planAnswered(f, answered, `${how}-${i}`, ledger)
        findings += q.findings.length
        answered = apply(answered, q)
      }
      if (how === 'eine Datei') assert.equal(open, 0, `${how}, Runde ${round}`)
      if (open === 0) assert.deepEqual(lineTexts(quiet.transactions), lineTexts(ledger), `${how}, Runde ${round}`)
      // Bei einem zweiten Abruf weiß `planAnswered` nicht, ob nach der Kopie oder nach dem noch fehlenden Zwilling gefragt ist
      if (findings === 0 && all.length === daily.length) assert.deepEqual(lineTexts(answered.transactions), lineTexts(ledger), `${how} mit Antworten, Runde ${round}`)
    }
  }
})
