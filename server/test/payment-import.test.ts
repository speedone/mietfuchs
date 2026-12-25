// Zahlungen aus einer Tabelle einlesen (#1024): Lesen, Rückfragen und Plan ohne Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import { depositProblem } from '../../shared/deposit.ts'
import type { PaymentImportDecisions } from '../../shared/paymentImport.ts'
import type { DepositEntry } from '../../shared/types.ts'
import { readMonth } from '../src/tableImport/cellValues.ts'
import { csvTemplate, readCsv } from '../src/tableImport/csv.ts'
import { PAYMENT_TABLE, PAYMENT_TEMPLATE, paymentImportSentence, paymentImportToken, planPaymentImport, type PaymentImportPlan, type PaymentImportStock, type RecordedMoney } from '../src/tableImport/paymentImport.ts'

const tenancy = (id: string, tenantName: string, unitId: string, start = '2020-01-01', end: string | null = null) => ({ id, tenantName, unitId, start, end })
const stockOf = (more: Partial<PaymentImportStock> = {}): PaymentImportStock => ({
  property: { id: 'p1', name: 'Haus A' }, properties: [{ id: 'p1', name: 'Haus A' }], units: [{ id: 'u1', name: 'EG links' }, { id: 'u2', name: 'OG' }],
  tenancies: [tenancy('t1', 'Erika Muster', 'u1'), tenancy('t2', 'Hans Alt', 'u2', '2020-01-01', '2024-06-30'), tenancy('t3', 'Lena Neu', 'u2', '2024-07-01')],
  elsewhere: [], recorded: [], deposits: [], openBank: [], ledgerStart: '2019-01', rentEnds: null, today: '2026-02-01', ...more,
})
const plan = (csv: string, decisions: Partial<PaymentImportDecisions> = {}, more: Partial<PaymentImportStock> = {}, refusal: string | null = null) => {
  const read = readCsv(Buffer.from(csv), PAYMENT_TABLE)
  assert.ok('table' in read, JSON.stringify(read))
  return planPaymentImport(read.table, stockOf(more), { values: {}, answers: {}, ...decisions }, async () => refusal)
}
const HEAD = 'Datum;Mieter;Wohnung;Betrag;Zahlungsart;Für Monat;Verwendungszweck\n'
const kinds = (p: PaymentImportPlan) => p.rows.map((r) => r.kind)
const recordedOf = (p: PaymentImportPlan): RecordedMoney[] => [
  ...p.payments.map((x) => ({ tenancyId: x.tenancyId, date: x.date, amountCents: x.amountCents, type: x.kind, month: x.designatedMonth ?? null, note: x.note ?? '', fromBank: false })),
  ...p.deposits.map((x) => ({ tenancyId: x.tenancyId, date: x.date, amountCents: x.kind === 'refunded' ? -x.amountCents : x.amountCents, type: 'deposit' as const, month: null, note: x.note ?? '', fromBank: false })),
]

test('#1024 Zahlungen: die eigene Vorlage geht glatt durch', async () => {
  const p = await plan(csvTemplate(PAYMENT_TEMPLATE))
  assert.deepEqual([p.problem, p.notices, p.questions, p.ready, kinds(p)], [null, [], [], true, ['new', 'new', 'new']])
  assert.deepEqual(p.payments, [{ tenancyId: 't1', date: '2026-01-03', note: 'Miete Januar', amountCents: 85000, kind: 'rent', designatedMonth: '2026-01' }, { tenancyId: 't1', date: '2026-01-15', note: 'Guthaben 2024 ausgezahlt', amountCents: -4230, kind: 'settlement' }])
  assert.deepEqual(p.deposits, [{ tenancyId: 't1', date: '2026-01-20', amountCents: 150000, kind: 'received' }])
  assert.equal(paymentImportSentence(p).replace(/\u00a0/g, ' '), '3 Zahlungen aus einer Tabelle eingelesen: eine Miete, eine Kautionsbuchung und eine Zahlung aus einer Abrechnung, zusammen 2.307,70 €.')
})

test('#1024 Mieter: nur ein voller, eindeutiger Name ohne Widerspruch ist sicher, alles andere eine Rückfrage', async () => {
  const one = async (name: string, unit: string, more: Partial<PaymentImportStock> = {}) => {
    const p = await plan(`${HEAD}03.01.2025;${name};${unit};100;Miete;;\n`, {}, more)
    const [q] = p.questions
    return q ? ['?', q.suggestion, q.hint] : [p.rows[0]?.kind, p.payments[0]?.tenancyId]
  }
  assert.deepEqual(await one('Erika Muster', ''), ['new', 't1'])
  assert.deepEqual(await one('Muster, Erika', 'EG-links'), ['new', 't1'])
  assert.deepEqual(await one('Frau Muster', ''), ['?', 't1', null], 'ein Teil des Namens')
  assert.deepEqual(await one('Erika Muster', 'OG'), ['?', null, 'Name und Wohnung passen nicht zusammen.'])
  assert.deepEqual(await one('', 'EG links'), ['new', 't1'], 'die Wohnung hatte nur einen Mieter')
  assert.match(String((await one('', 'OG'))[2]), /nacheinander/)
  assert.deepEqual(await one('Unbekannt', ''), ['?', null, null])
  const couple = { tenancies: [tenancy('t1', 'Erika und Max Muster', 'u1'), tenancy('t4', 'Max Muster', 'u2')] }
  assert.deepEqual(await one('Max Muster', '', couple), ['?', null, 'Dazu passen mehrere Mietverhältnisse.'])
  assert.deepEqual(await one('Max Muster', 'OG', couple), ['new', 't4'])
  assert.deepEqual(await one('Erika Muster', '', couple), ['?', 't1', null], 'eine von zweien im Vertrag')
  const twoHouses = { properties: [{ id: 'p1', name: 'Haus A' }, { id: 'p2', name: 'Haus B' }], elsewhere: [{ tenantName: 'Erika Muster', property: 'Haus B' }] }
  assert.match(String((await one('Erika Muster', '', twoHouses))[2]), /auch im Objekt „Haus B“/)
  assert.deepEqual(await one('Erika Muster', 'EG links', twoHouses), ['new', 't1'])
})

test('#1024 gleicher Name nacheinander: „nach dem Datum“ gilt nur auf Wahl; an einem Tag ohne Mietverhältnis wird einzeln gefragt', async () => {
  const more = { tenancies: [tenancy('a', 'Karl Muster', 'u1', '2020-01-01', '2022-12-31'), tenancy('b', 'Karl Muster', 'u2', '2023-02-01')] }
  const csv = `${HEAD}03.05.2021;Karl Muster;;100;Miete;;\n03.05.2024;Karl Muster;;100;Miete;;\n10.01.2023;Karl Muster;;100;Miete;;\n`
  const open = await plan(csv, {}, more)
  assert.deepEqual([kinds(open), open.questions.map((q) => [q.rows, q.suggestion, q.options[0]?.value])], [['open', 'open', 'open'], [[3, null, 'byDate']]])
  const p = await plan(csv, { values: { [open.questions[0]!.id]: 'byDate' } }, more)
  assert.deepEqual([p.payments.map((x) => x.tenancyId), kinds(p), p.questions[1]?.text], [['a', 'b'], ['new', 'new', 'open'], 'Karl Muster am 10.01.2023'])
  assert.equal((await plan(csv, { values: { [open.questions[0]!.id]: 'fremd' } }, more)).payments.length, 0)
})

test('#1024 Mieter als Überschrift oder nur in der ersten Zeile des Blocks', async () => {
  const p = await plan('Datum;Betrag;Zahlungsart\nErika Muster;;\n03.01.2025;100;Miete\nSumme;100;\nLena Neu;;\n03.01.2025;200;Miete\nJanuar 2025;;\n')
  assert.deepEqual([kinds(p), p.payments.map((x) => x.tenancyId)], [['heading', 'new', 'heading', 'heading', 'new', 'heading'], ['t1', 't3']])
  const blank = `${HEAD}03.01.2025;Erika Muster;;100;Miete;;\n03.02.2025;;;101;Miete;;\n03.01.2025;Lena Neu;;200;Miete;;\n03.02.2025;;;201;Miete;;\n`
  const open = await plan(blank)
  assert.deepEqual([kinds(open), open.questions.map((q) => q.id)], [['new', 'open', 'new', 'open'], ['tenancy:above']])
  assert.deepEqual((await plan(blank, { values: { 'tenancy:above': 'above' } })).payments.map((x) => x.tenancyId), ['t1', 't1', 't3', 't3'])
})

test('#1024 Objekte: Spalte und Überschrift halten Zahlungen anderer Häuser heraus', async () => {
  const more = { properties: [{ id: 'p1', name: 'Haus A' }, { id: 'p2', name: 'Haus B' }] }
  const p = await plan(`${HEAD}Haus A;;;;;;\n03.01.2025;Erika Muster;;100;Miete;;\nHaus B;;;;;;\n03.01.2025;Erika Muster;;100;Miete;;\nHaus C;;;;;;\n03.01.2025;Erika Muster;;100;Miete;;\n`, {}, more)
  assert.deepEqual([kinds(p), p.questions.map((q) => [q.field, q.text])], [['heading', 'new', 'heading', 'other', 'heading', 'open'], [['property', 'Haus C']]])
})

test('#1024 Zahlungsart: ohne Angabe gefragt, der Verwendungszweck fragt eigens; Kaution wird nie Miete', async () => {
  const csv = `${HEAD}03.01.2025;Erika Muster;;800;;;Danke\n04.01.2025;Erika Muster;;1500;;;Kaution\n05.01.2025;Erika Muster;;1600;;;Miete und Kaution\n06.01.2025;Erika Muster;;50;Schlüssel;;\n07.01.2025;Erika Muster;;60;Miete;;Kaution\n`
  const p = await plan(csv)
  assert.deepEqual(p.questions.map((q) => [q.field, q.text, q.suggestion]), [['purposeKind', '', null], ['purposeKind', 'Kaution', 'deposit'], ['purposeKind', 'Miete und Kaution', null], ['kind', 'Schlüssel', null]])
  assert.match(p.questions[3]?.hint ?? '', /Forderung/)
  assert.deepEqual([p.rows[4]?.kind, p.payments], ['doubt', []])
})

test('#1024 Monat: aus der Spalte gilt er, aus dem Verwendungszweck nur auf Wahl', async () => {
  for (const [raw, want] of [['03/2025', '2025-03'], ['2025-03', '2025-03'], ['März 2025', '2025-03'], ['Mrz 25', '2025-03'], ['01.03.2025', '2025-03'], ['Dezember', '2024-12'], ['1', '2025-01']] as const) {
    const r = readMonth(raw, '2025-01-04')
    assert.equal('month' in r ? r.month : null, want, raw)
  }
  for (const raw of ['August', '01/2025 - 03/2025', 'Q1', '15.03.2025', '13/2025']) assert.ok('problem' in readMonth(raw, '2025-01-04'), raw)
  const col = await plan(`${HEAD}04.01.2025;Erika Muster;;800;Miete;Dezember;\n`)
  assert.deepEqual([col.payments[0]?.designatedMonth, col.rows[0]?.notes], ['2024-12', ['„Dezember“ ohne Jahr ist gelesen als Dezember 2024.']])
  const csv = `${HEAD}04.01.2025;Erika Muster;;800;Miete;;Miete Dezember 2024\n`
  const open = await plan(csv)
  assert.deepEqual([open.questions.map((q) => q.id), kinds(open)], [['purposeMonth'], ['open']])
  assert.equal((await plan(csv, { values: { purposeMonth: 'named' } })).payments[0]?.designatedMonth, '2024-12')
  assert.ok(!('designatedMonth' in (await plan(csv, { values: { purposeMonth: 'none' } })).payments[0]!))
  assert.deepEqual(kinds(await plan(`${HEAD}04.01.2025;Erika Muster;;800;Miete;12/2019;\n`, {}, {}, 'Der Monat liegt außerhalb.')), ['rejected'])
})

test('#1024 Minus: ohne Wort bestätigen, ein Wort ohne Minus fragt zurück; überwiegend Minus ist eine Rückfrage', async () => {
  const p = await plan(`${HEAD}03.01.2025;Erika Muster;;800;Miete;;\n05.01.2025;Erika Muster;;-800;Miete;;\n06.01.2025;Erika Muster;;-790;Miete;;Rücklastschrift\n07.01.2025;Erika Muster;;80;Guthaben;;\n`)
  assert.deepEqual([kinds(p), p.rows[3]?.credit], [['new', 'doubt', 'new', 'doubt'], true])
  assert.deepEqual((await plan(`${HEAD}07.01.2025;Erika Muster;;80;Guthaben;;\n`, { answers: { 2: 'credit' } })).payments.map((x) => x.amountCents), [-8000])
  const minus = `${HEAD}03.01.2025;Erika Muster;;-800;Miete;;\n`
  assert.deepEqual((await plan(minus)).questions.map((q) => q.id), ['sign'])
  assert.deepEqual((await plan(minus, { values: { sign: 'in' } })).payments.map((x) => x.amountCents), [80000])
})

test('#1024 Kaution: Rückzahlung nur aus dem Eingegangenen, gleich in welcher Reihenfolge die Zeilen stehen', async () => {
  const back = '01.08.2024;Hans Alt;;-1500;Kaution;;Rückzahlung\n'
  const alone = await plan(`${HEAD}${back}03.01.2024;Hans Alt;;800;Miete;;\n03.02.2024;Hans Alt;;800;Miete;;\n`)
  assert.deepEqual([kinds(alone), alone.deposits, alone.ready], [['rejected', 'new', 'new'], [], true])
  assert.match(alone.rows[0]!.notes[0]!, /nicht eingegangen/)
  const both = await plan(`${HEAD}${back}01.01.2020;Hans Alt;;1500;Kaution;;\n`)
  assert.deepEqual([kinds(both), both.deposits.map((d) => d.kind)], [['new', 'new'], ['received', 'refunded']])
})

test('#1024 Auszug, Einzug, Zukunft, anderes Programm und Sparbuch bestätigt der Vermieter', async () => {
  const doubt = async (row: string, more: Partial<PaymentImportStock> = {}) => { const p = await plan(`${HEAD}${row}\n`, {}, more); return [p.rows[0]?.kind, p.rows[0]?.notes.join(' ')] }
  for (const [row, text] of [['05.08.2024;Hans Alt;;800;Miete;;', /nach dem Auszug am 30\.06\.2024/], ['01.03.2019;Erika Muster;;800;Miete;;', /vor dem Einzug/], ['01.03.2026;Erika Muster;;800;Miete;;', /Zukunft/]] as const) {
    const [kind, notes] = await doubt(row)
    assert.equal(kind, 'doubt', row)
    assert.match(notes!, text)
  }
  assert.deepEqual((await doubt('05.08.2024;Hans Alt;;80;Nachzahlung;;'))[0], 'new', 'eine Nachzahlung kommt nach dem Auszug')
  assert.deepEqual((await doubt('05.07.2024;Hans Alt;;800;Miete;06/2024;'))[0], 'new', 'mit genanntem Monat ist es klar')
  assert.match((await doubt('03.05.2025;Erika Muster;;800;Miete;;', { rentEnds: { from: '2025-04', why: 'elsewhere' } }))[1]!, /anderen Programm/)
  assert.equal((await doubt('03.05.2025;Erika Muster;;800;Miete;03/2025;', { rentEnds: { from: '2025-04', why: 'elsewhere' } }))[0], 'new')
  assert.match((await doubt('03.05.2025;Erika Muster;;800;Kaution;;', { tenancies: [{ ...tenancy('t1', 'Erika Muster', 'u1'), depositForm: 'guarantee' }] }))[1]!, /Bürgschaft/)
})

test('#1024 Dubletten: genau gleich, abweichend, nahe im Kontoauszug, noch nicht gebucht, doppelt in der Datei', async () => {
  const rec = (more: Partial<RecordedMoney> = {}): RecordedMoney => ({ tenancyId: 't1', date: '2025-01-03', amountCents: 80000, type: 'rent', month: null, note: '', fromBank: false, ...more })
  const row = '03.01.2025;Erika Muster;;800;Miete;;Miete\n'
  const one = async (recorded: RecordedMoney[], line = row) => (await plan(`${HEAD}${line}`, {}, { recorded })).rows[0]!
  assert.equal((await one([rec({ note: 'miete' })])).kind, 'known')
  assert.equal((await one([rec({ note: 'x', month: '2025-01' })], '03.01.2025;Erika Muster;;800;Miete;;\n')).kind, 'known', 'was die Tabelle nicht nennt, weicht nicht ab')
  const differs = await one([rec({ note: 'Januar', fromBank: true })])
  assert.equal(differs.kind, 'similar')
  assert.match(differs.notes[0]!, /^Schon erfasst \(aus dem Kontoauszug\), anders als dort: Notiz „Miete“ \(dort „Januar“\)/)
  const near = await one([rec({ date: '2025-01-06', fromBank: true })])
  assert.deepEqual([near.kind, near.action], ['similar', null])
  assert.match(near.notes[0]!, /06\.01\.2025 aus dem Kontoauszug/)
  assert.equal((await one([rec({ type: 'deposit' })])).kind, 'similar', 'auch als Kaution gebucht')
  assert.equal((await one([rec({ date: '2025-02-03' })])).kind, 'new', 'die Miete des nächsten Monats')
  assert.equal((await one([rec({ date: '2025-01-30', month: '2025-01' })], '03.01.2025;Erika Muster;;800;Miete;01/2025;\n')).kind, 'similar')
  const file = await plan(`${HEAD}${row}${row}`)
  assert.deepEqual(kinds(file), ['new', 'repeated'])
  assert.match((await plan(`${HEAD}${row}`, {}, { openBank: [{ tenancyId: 't1', date: '2025-01-04', amountCents: 80000 }] })).rows[0]!.notes.join(), /wartet im Kontoauszug/)
})

test('#1024 der frühere Beginn des Mietkontos steht in der Vorschau', async () => {
  const csv = `${HEAD}03.03.2023;Erika Muster;;800;Miete;;\n`
  assert.match((await plan(csv, {}, { ledgerStart: '2025-01' })).remark ?? '', /im März 2023 statt im Januar 2025/)
  assert.match((await plan(csv, {}, { ledgerStart: null })).remark ?? '', /also im März 2023\./)
  assert.equal((await plan(csv, {}, { ledgerStart: '2023-03' })).remark, null)
})

test('#1024 unlesbare Zeilen fragen nichts und sperren nichts; je Monat eine Spalte wird erklärt', async () => {
  const p = await plan(`${HEAD}03/04/2025;Wer;;kaputt;Was;;\n;Erika Muster;;800;Miete;;\n03.01.2025;Erika Muster;;0;Miete;;\n03.01.2025;Erika Muster;;800;Miete;;\n`)
  assert.deepEqual([p.questions, kinds(p), p.ready], [[], ['rejected', 'rejected', 'rejected', 'new'], true])
  const months = await plan('Mieter;Januar;Februar;März\nErika Muster;800;800;800\n')
  assert.match(months.problem ?? '', /je Monat eine Spalte.*je Zahlung eine Zeile.*Monate als bezahlt erfassen/)
  assert.deepEqual(months.notices, [], 'kein Rat, eine Spalte zuzuordnen, die es nicht gibt')
  assert.match((await plan(`${HEAD}x;;;;;;\n`, {}, { tenancies: [] })).problem ?? '', /noch kein Mietverhältnis/)
})

test('#1024 Invariante: keine Zahlung verschwindet, die Summe stimmt, die Kaution wird nie negativ, zweimal ergibt nichts Neues', async () => {
  let seed = 4711
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  const pick = <T,>(list: readonly T[]): T => list[next(list.length)]!
  for (let run = 0; run < 150; run++) {
    const lines = Array.from({ length: 1 + next(14) }, () => [pick(['03.01.2024', '15.08.2024', '03/04/2025', '2025-02-03', 'kaputt', '']), pick(['Erika Muster', 'Hans Alt', 'Neu', 'Fremd', '']), pick(['', 'EG links', 'OG', 'DG']),
      pick(['800,00', '-800', '1.500', '99.5', '-1500', '', '0']), pick(['Miete', 'Kaution', 'Abrechnung', 'Schaden', '']), pick(['', '01/2025', 'Juli', 'Quatsch']), pick(['', 'Miete Januar 2025', 'Kaution', 'Rückzahlung'])].join(';'))
    const csv = `${HEAD}${lines.join('\n')}\n`
    // Antworten, bis nichts mehr offen ist: Eine Antwort kann eine weitere Rückfrage ergeben
    let values: Record<string, string> = {}
    for (let i = 0; i < 6; i++) values = { ...Object.fromEntries((await plan(csv, { values })).questions.map((q) => [q.id, pick(q.options).value])), ...values }
    const answers = Object.fromEntries(lines.map((_, i) => [i + 2, pick(['create', 'skip', 'create'] as const)]))
    const p = await plan(csv, { values, answers })
    assert.deepEqual(p.rows.map((r) => r.line), lines.map((l, i) => ({ l, line: i + 2 })).filter((x) => /[^;]/.test(x.l)).map((x) => x.line))
    assert.equal(p.payments.length + p.deposits.length, p.rows.filter((r) => r.action === 'create').length)
    const sum = p.payments.reduce((a, x) => a + x.amountCents, 0) + p.deposits.reduce((a, x) => a + (x.kind === 'refunded' ? -1 : 1) * x.amountCents, 0)
    assert.equal(p.summary.amountCents, sum)
    assert.equal(p.rows.filter((r) => r.kind === 'open').length, 0, csv)
    for (const r of p.rows) if (r.kind === 'rejected') assert.ok(r.notes.length > 0 && r.action === null)
    const deposits: DepositEntry[] = p.deposits.map((d, i) => ({ ...d, id: `d${i}` }))
    for (const id of ['t1', 't2', 't3']) assert.equal(depositProblem(deposits.filter((d) => d.tenancyId === id)), null)
    assert.equal(paymentImportToken(p), paymentImportToken(await plan(csv, { values, answers })))
    const skipped = Object.fromEntries(Object.entries(answers).filter(([, a]) => a === 'skip'))
    const again = await plan(csv, { values, answers: skipped }, { recorded: recordedOf(p), deposits })
    // Was wegen fehlender Kaution abgelehnt war, bleibt es; alles andere ist erfasst
    assert.deepEqual([...again.payments, ...again.deposits], [], csv)
  }
})

test('#1024 Lexikon „Zahlungen einlesen“: das Beispiel stimmt', async () => {
  const { GLOSSARY } = await import('../../shared/glossary.ts')
  const example = GLOSSARY.paymentImport.example ?? ''
  const p = await plan(`${HEAD}03.05.2024;;OG;800;Miete;;\n03.08.2024;;OG;800;Miete;;\n`, { values: { 'tenancy:|og': 'byDate' } })
  assert.deepEqual(p.payments.map((x) => x.tenancyId), ['t2', 't3'])
  for (const part of ['30.06.2024', '03.05.2024 gehört dann Hans Alt', '03.08.2024 Lena Neu']) assert.ok(example.includes(part), part)
})

const rec = (more: Partial<RecordedMoney> = {}): RecordedMoney => ({ tenancyId: 't1', date: '2025-06-02', amountCents: 85000, type: 'rent', month: null, note: '', fromBank: true, ...more })

test('#1024 geteilt gebucht: Summe je Mieter und Tag in beide Richtungen, über Miete, Abrechnung und Kaution', async () => {
  const one = `${HEAD}02.06.2025;Erika Muster;;850;Miete;;\n`
  for (const type of ['settlement', 'deposit', 'tenantClaim'] as const) {
    const parts = [rec({ amountCents: 70000 }), rec({ amountCents: 15000, type })]
    // Ein anderer Umsatz über denselben Betrag wartet noch: Der Hinweis darauf führte hier in die Irre
    const p = await plan(one, {}, { recorded: parts, openBank: [{ tenancyId: 't1', date: '2025-06-10', amountCents: 85000 }] })
    assert.deepEqual([kinds(p), p.payments, p.ready], [['similar'], [], false], type)
    assert.match(p.rows[0]!.notes.join(' ').replace(/\u00a0/g, ' '), /^Vielleicht schon erfasst: 700,00 € .* und 150,00 € .* vom 02\.06\.2025 aus dem Kontoauszug/)
    assert.doesNotMatch(p.rows[0]!.notes.join(' '), /wartet/)
    assert.equal((await plan(one, { answers: { 2: 'create' } }, { recorded: parts })).payments.length, 1)
  }
  const split = `${HEAD}02.06.2025;Erika Muster;;700;Miete;;\n02.06.2025;Erika Muster;;150;Abrechnung;;\n03.07.2025;Erika Muster;;700;Miete;;\n`
  const p = await plan(split, {}, { recorded: [rec({ fromBank: false })] })
  assert.deepEqual([kinds(p), p.payments.length], [['similar', 'similar', 'new'], 1])
  assert.match(p.rows[0]!.notes[0]!, /mit Zeile 3/)
  assert.deepEqual(kinds(await plan(split, {}, { recorded: [rec({ amountCents: 80000 }), rec({ amountCents: 5000, type: 'deposit' })] })), ['similar', 'similar', 'new'], 'anders aufgeteilt')
  assert.deepEqual(kinds(await plan(split, {}, { recorded: [rec({ amountCents: 70000 }), rec({ amountCents: 15000, type: 'settlement' })] })), ['known', 'known', 'new'])
  assert.deepEqual(kinds(await plan(split, {}, { recorded: [rec({ tenancyId: 't3' }), rec({ date: '2025-05-02' })] })), ['new', 'new', 'new'], 'anderer Mieter, anderer Monat')
  // Eine bestätigte Kaution, die auslässt, was sie nicht darf: Rückzahlung ohne gebuchten Eingang
  const refund = await plan(`${HEAD}02.06.2025;Erika Muster;;-850;Kaution;;Rückzahlung\n`, { values: { sign: 'out' } }, { recorded: [rec({ amountCents: -70000 }), rec({ amountCents: -15000, type: 'settlement' })] })
  assert.deepEqual([kinds(refund), refund.deposits], [['similar'], []])
})

test('#1024 Zahlungsart aus dem Verwendungszweck: Miete wird nur vorgeschlagen, wenn nichts dagegen spricht', async () => {
  const ask = async (purpose: string) => (await plan(`${HEAD}03.03.2025;Erika Muster;;80;;;${purpose}\n`)).questions.map((q) => [q.field, q.text, q.suggestion])[0]
  assert.deepEqual(await ask(''), ['kind', '', 'rent'])
  assert.deepEqual(await ask('Miete EG'), ['kind', '', 'rent'])
  assert.deepEqual(await ask('Nebenkosten 2023'), ['purposeKind', 'Nebenkosten', 'settlement'])
  assert.deepEqual(await ask('Betriebskosten 2024'), ['purposeKind', 'Betriebskosten', 'settlement'])
  assert.deepEqual(await ask('Nebenkosten März 2025'), ['kind', '', 'rent'])
  // „NK“ ist „Nebenkosten“
  assert.deepEqual(await ask('NK Vorauszahlung'), await ask('Nebenkosten Vorauszahlung'))
  assert.deepEqual(await ask('NK Vorauszahlung'), ['kind', '', 'rent'])
  assert.deepEqual(await ask('NK 2023'), ['purposeKind', 'Nebenkosten', 'settlement'])
  assert.deepEqual(await ask('NK-Vorauszahlung 2025'), ['kind', '', 'rent'])
  assert.deepEqual(await ask('nk März 2025'), ['kind', '', 'rent'])
  assert.deepEqual(await ask('Danke'), ['purposeKind', '', null])
  for (const [kind, type] of [['NK-Vorauszahlung', 'rent'], ['Miete und NK', 'rent'], ['NK Abrechnung', 'settlement'], ['NK-Nachzahlung', 'settlement']] as const) {
    const p = await plan(`${HEAD}03.03.2025;Erika Muster;;80;${kind};;\n`)
    assert.deepEqual([p.questions.length, p.rows[0]?.type], [0, type], kind)
  }
  assert.equal((await plan('Datum;Mieter;Betrag;NK\n03.03.2025;Erika Muster;80;20\n')).columns[3]?.target ?? null, null)
  assert.deepEqual(await ask('Mahnkosten'), ['purposeKind', 'Mahnkosten', null])
  assert.deepEqual(await ask('Schaden Tür'), ['purposeKind', 'Schaden', null])
  assert.deepEqual(await ask('Miete und Schaden'), ['purposeKind', 'Miete und Schaden', null])
})

test('#1024 offener Umsatz ohne Vorschlag des Kontoauszugs: Hinweis bei gleichem Tag und Betrag', async () => {
  const open = (date: string) => plan(`${HEAD}02.06.2025;Erika Muster;;850;Miete;;\n`, {}, { openBank: [{ tenancyId: null, date, amountCents: 85000 }] })
  assert.match((await open('2025-06-02')).rows[0]!.notes.join(' '), /wartet im Kontoauszug/)
  assert.deepEqual((await open('2025-06-03')).rows[0]!.notes, [])
})

test('#1024 „Nach dem Datum“ kurz vor dem Mieterwechsel ist ein Zweifel an der Zeile', async () => {
  const p = await plan(`${HEAD}03.06.2024;;OG;800;Miete;;\n28.06.2024;;OG;800;Miete;;\n01.07.2024;;OG;800;Miete;;\n`, { values: { 'tenancy:|og': 'byDate' } })
  assert.deepEqual([kinds(p), p.payments.map((x) => x.tenancyId)], [['new', 'doubt', 'new'], ['t2', 't3']])
  assert.match(p.rows[1]!.notes[0]!, /Lena Neu.*01\.07\.2024/)
})

test('#1024 ein Vermerk wie „bar bezahlt“ ist keine Überschrift mit einem Mieter', async () => {
  const p = await plan('Datum;Betrag;Zahlungsart;Notiz\nErika Muster;;;\n03.01.2025;100;Miete;\nbar bezahlt;;;\n03.02.2025;100;Miete;\n;;;siehe Beleg\nÜberweisung;;;\n03.03.2025;100;Miete;\n')
  assert.deepEqual([kinds(p), p.questions, p.payments.map((x) => x.tenancyId)], [['heading', 'new', 'heading', 'new', 'heading', 'heading', 'new'], [], ['t1', 't1', 't1']])
  assert.match(p.rows[2]!.notes[0]!, /Vermerk/)
})

test('#1018 die Umsatzliste der Bank gehört in den Kontoauszug, auch mit Vorspann; eine eigene Liste mit IBAN bekommt nur den Hinweis', async () => {
  const bank = 'Buchungstag;Valuta;Name;Verwendungszweck;IBAN;Betrag;Währung\n03.01.2025;03.01.2025;Erika Muster;Miete;DE02120300000000202051;800,00;EUR\n'
  const text = async (csv: string) => (await plan(csv)).notices.map((n) => `${n.level}: ${n.text}`).join('\n')
  for (const csv of [bank, `Konto;Girokonto;;;;;\nZeitraum;Januar;;;;;\n${bank}`]) assert.match(await text(csv), /warning: Das ist die Umsatzliste Ihrer Bank\. Lesen Sie sie im Reiter „Kontoauszug“/)
  assert.match(await text('Datum;Mieter;Betrag;IBAN\n03.01.2025;Erika Muster;800;DE02120300000000202051\n'), /hint: Stammt die Tabelle aus Ihrem Onlinebanking\?/)
  assert.doesNotMatch(await text(`${HEAD}03.01.2025;Erika Muster;EG links;800;Miete;;\n`), /Bank|Onlinebanking/)
})

test('#1018 jeder Betrag mit drei Stellen: gefragt, ob Tausender oder Cent', async () => {
  const csv = 'Datum;Mieter;Betrag;Art\n03.02.2025;Erika Beispiel;850.000;Miete\n'
  const open = await plan(csv)
  assert.deepEqual([open.ready, open.questions.filter((q) => q.field === 'amountStyle').length, open.rows.map((r) => [r.kind, r.amountCents])], [false, 1, [['open', null]]])
  assert.equal((await plan(csv, { values: { amountStyle: 'cents' } })).rows[0]?.amountCents, 85000)
})
