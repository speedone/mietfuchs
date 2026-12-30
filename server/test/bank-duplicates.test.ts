// #1324: schon doppelt gespeicherte Umsätze erkennen. Der Bestand ist so gebaut, wie ihn 0.29.0 aus einem ZIP mit zwei Auszügen
// über denselben Tag schrieb.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duplicatesOf } from '../src/bank/duplicates.ts'
import type { BankDay, BankImport, BankLink, BankTransaction } from '../src/bank/model.ts'

const imp = (id: string, over: Partial<BankImport> = {}): BankImport => ({
  id, accountId: 'a', fileSha256: 'zip', fileName: 'auszuege.zip', format: 'camt.053', statementId: null, fromDate: '2025-06-01', toDate: '2025-06-30',
  openingBalanceCents: null, closingBalanceCents: null, importedAt: '2025-07-01T00:00:00Z', fingerprintVersion: 1, skippedDays: null, ...over,
})
let n = 0
const tx = (bookingDate: string, amountCents: number, over: Partial<BankTransaction> = {}): BankTransaction => ({
  id: `t${++n}`, accountId: 'a', importId: 'i', bookingDate, valueDate: null, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: null, ultimatePartyName: null,
  purpose: 'Miete', bankReference: null, endToEndId: null, reversal: false, fingerprint: `${bookingDate}|${amountCents}`, batchReference: null, batchPart: null, batchParts: null,
  batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null, ...over,
})
const dayOf = (transactions: BankTransaction[], more: Partial<BankDay> = {}): BankDay => ({
  accountId: 'a', date: transactions[0]?.bookingDate ?? '', importId: 'i', entryCount: transactions.filter((t) => (t.batchPart ?? 1) === 1).length,
  creditCents: transactions.filter((t) => t.amountCents > 0).reduce((s, t) => s + t.amountCents, 0), debitCents: -transactions.filter((t) => t.amountCents < 0).reduce((s, t) => s + t.amountCents, 0), ...more,
})
const find = (imports: BankImport[], days: BankTransaction[][], links: string[] = [], dayOver: Partial<BankDay> = {}) =>
  duplicatesOf('a', { imports, days: days.map((d) => dayOf(d, dayOver)), transactions: days.flat(), links: links.map((transactionId) => ({ transactionId }) as BankLink) })
const twice = (date = '2025-06-03', over: Partial<BankTransaction> = {}) => [tx(date, 85000, over), tx(date, 85000, over)]
const shown = (d: ReturnType<typeof find>) => d.map((x) => [x.certain, x.booked, x.transactions.map((t) => [t.bookingDate, t.amountCents, t.times])])

test('#1324 die Salden zeigen das Doppel: sicher, mit den Umsätzen', () => {
  const month = imp('i', { openingBalanceCents: 0, closingBalanceCents: 85500 })
  assert.deepEqual(shown(find([month], [twice(), [tx('2025-06-09', 500)]])), [[true, 0, [['2025-06-03', 85000, 2]]]])
  // Auch wenn eine zweite Fassung dreimal im ZIP lag und zwei Tage betroffen sind
  assert.deepEqual(shown(find([month], [[...twice(), tx('2025-06-03', 85000)], [tx('2025-06-09', 500), tx('2025-06-09', 500)]])),
    [[true, 0, [['2025-06-03', 85000, 3], ['2025-06-09', 500, 2]]]])
})

test('#1324 gehen die Salden so auf, sind es zwei echte Umsätze: kein Hinweis', () => {
  assert.deepEqual(find([imp('i', { openingBalanceCents: 0, closingBalanceCents: 170000 })], [twice()]), [])
  // MT940 mit dem Anfangssaldo vom Vortag
  assert.deepEqual(find([imp('i', { format: 'mt940', fromDate: '2025-06-02', openingBalanceCents: 1, closingBalanceCents: 170001 })], [[tx('2025-06-02', 1)], twice()]), [])
})

test('#1324 ohne Salden ist es eine Frage, nur bei einer Datei mit mehreren Auszügen', () => {
  assert.deepEqual(shown(find([imp('i')], [twice()])), [[false, 0, [['2025-06-03', 85000, 2]]]])
  assert.deepEqual(find([imp('i', { fileName: 'juni.xml' })], [twice()]), [])
  assert.equal(find([imp('i', { fileName: 'juni.xml' }), imp('j', { fileName: 'juni.xml', toDate: '2025-06-03' })], [twice()]).length, 1)
  // Ist nicht der ganze Tag doppelt, war es nicht dieser Fehler
  assert.deepEqual(find([imp('i')], [[...twice(), tx('2025-06-03', 100)]]), [])
  // Auf dem Mischkonto zählt auch, was nur in der Tagessumme steht
  assert.deepEqual(find([imp('i')], [twice()], [], { entryCount: 3 }), [])
  // Zwei Mieten in gleicher Höhe von zwei Mietern
  assert.deepEqual(find([imp('i')], [[tx('2025-06-03', 85000, { fingerprint: 'x' }), tx('2025-06-03', 85000, { fingerprint: 'y' })]]), [])
  // Eigene Kennung der Bank je Umsatz
  assert.deepEqual(find([imp('i')], [[tx('2025-06-03', 85000, { bankReference: 'R1' }), tx('2025-06-03', 85000, { bankReference: 'R2' })]]), [])
  assert.equal(find([imp('i')], [twice('2025-06-03', { bankReference: 'R1' })]).length, 1)
})

test('#1324 Sammelbuchung einmal als Summe und einmal in Posten', () => {
  const batch = (part: number, cents: number) => tx('2025-06-03', cents, { batchReference: 'S', batchPart: part, batchParts: 2, batchTotalCents: 3000, fingerprint: `p${part}` })
  assert.deepEqual(shown(find([imp('i')], [[tx('2025-06-03', 3000), batch(1, 1000), batch(2, 2000)]])), [[false, 0, [['2025-06-03', 3000, 2]]]])
  // #1573: Auf dem Mischkonto fehlt der private erste Posten
  assert.deepEqual(shown(find([imp('i')], [[batch(2, 2000), batch(2, 2000)]], [], { entryCount: 2, creditCents: 6000 })), [[false, 0, [['2025-06-03', 3000, 2]]]])
})

test('#1324 gebuchte zählen mit; beiseitegelegte Doppelte und Importe ab der Korrektur sind erledigt', () => {
  const [a, b] = twice()
  if (!a || !b) assert.fail()
  assert.deepEqual(shown(find([imp('i')], [[a, b]], [a.id, b.id])), [[false, 2, [['2025-06-03', 85000, 2]]]])
  assert.deepEqual(find([imp('i')], [[a, { ...b, setAside: 'other' }]], [a.id]), [])
  assert.deepEqual(find([imp('i', { fingerprintVersion: 2 })], [twice()]), [])
})

test('#1324 H2: zwei gleiche Mieten an zwei Tagen, beide doppelt: die Rechnung ohne den ersten Tag beweist nichts', () => {
  const both = [twice('2025-06-01'), twice('2025-06-03')]
  const month = { openingBalanceCents: 0, closingBalanceCents: 170000 }
  assert.deepEqual(shown(find([imp('i', month)], both)), [[true, 0, [['2025-06-01', 85000, 2], ['2025-06-03', 85000, 2]]]])
  assert.deepEqual(shown(find([imp('i', { ...month, format: 'mt940' })], both)), [[true, 0, [['2025-06-01', 85000, 2], ['2025-06-03', 85000, 2]]]])
})

test('#1324 heben sich die doppelten Tage auf, zeigen die Salden nichts: Frage', () => {
  const back = () => tx('2025-06-05', -85000)
  assert.deepEqual(shown(find([imp('i', { openingBalanceCents: 0, closingBalanceCents: 0 })], [twice(), [back(), back()]])),
    [[false, 0, [['2025-06-03', 85000, 2], ['2025-06-05', -85000, 2]]]])
})

test('#1324 W2: zwei echte gleiche Umsätze mit eigener Kennung, der Tag doppelt: Frage', () => {
  const ref = (bankReference: string) => tx('2025-06-03', 85000, { bankReference })
  const day = [ref('R1'), ref('R2'), ref('R1'), ref('R2')]
  assert.deepEqual(shown(find([imp('i')], [day])), [[false, 0, [['2025-06-03', 85000, 2], ['2025-06-03', 85000, 2]]]])
  assert.deepEqual(find([imp('i')], [day.slice(0, 2)]), [])
})
