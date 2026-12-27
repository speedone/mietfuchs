// Der Kontoauszug als CSV-Datei der Bank über die Routen (#1018): Rückfragen zur Datei, danach derselbe Weg wie camt, also dieselben
// Vorschläge und kein Umsatz doppelt, auch nicht gegen einen camt-Auszug. Alles erfunden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { BankAccountInfo, BankImportPreview, Tenancy, Unit } from '../../shared/types.ts'
import { restore, startServer, type Server } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const OWN = 'DE89370400440532013000'
const TENANT = 'DE02120300000000202051'
const JUNE = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'camt', 'kontoauszug-juni.xml'))
const HEAD = 'Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag;Waehrung;Info\n'
const row = (day: string, amount: string, purpose: string, iban = TENANT, own = OWN) => `${own};${day};${day};GUTSCHRIFT;${purpose};Erika Beispiel;${iban};${amount};EUR;Umsatz gebucht\n`
const PRIVATE = 'DE75512108001245126199'
const JUNE_ROWS = row('03.06.25', '850,00', 'Nachzahlung Miete Juni') + row('02.06.25', '-49,99', 'Einkauf privat', PRIVATE) + row('02.06.25', '850,00', 'Miete Juni Whg EG')
const ACCEPT = [{ type: 'account', iban: OWN, accept: true }]
const table = (day: string, more: Record<string, unknown> = {}) => ({ values: { [`complete:${day}`]: 'yes', allCredits: 'yes' }, answers: {}, ...more })

const send = (s: Server, route: string, file: string | Buffer, fields: Record<string, unknown>, name = 'umsaetze.csv') => {
  const fd = new FormData()
  fd.append('statement', new Blob([file]), name)
  for (const [k, v] of Object.entries(fields)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v))
  return fetch(`${s.base}/api/bank/import${route}`, { method: 'POST', body: fd })
}
async function plan(s: Server, file: string | Buffer, fields: Record<string, unknown>, name?: string): Promise<BankImportPreview> {
  const res = await send(s, '/plan', file, fields, name)
  assert.equal(res.status, 200, await res.clone().text())
  return res.json() as Promise<BankImportPreview>
}
async function read(s: Server, file: string | Buffer, fields: Record<string, unknown>, name?: string): Promise<BankImportPreview> {
  const p = await plan(s, file, fields, name)
  const res = await send(s, '', file, { ...fields, token: p.token }, name)
  assert.equal(res.status, 200, await res.clone().text())
  return p
}
type Tx = { bookingDate: string; amountCents: number; purpose: string; suggestion: { target: { type: string; tenancyId?: string } } | null }
type Account = { openDays?: { days: string[]; from: string; late?: true }; imports: { id: string }[] }
const openDays = async (s: Server) => (await s.api<Account[]>('/api/bank/accounts'))[0]?.openDays
const transactions = async (s: Server) => (await s.api<Tx[]>('/api/bank/transactions')).map((t) => [t.bookingDate, t.amountCents, t.purpose, t.suggestion?.target.type])

async function withServer(work: (s: Server) => Promise<void>): Promise<void> {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2025-01-01', end: null, iban: TENANT,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
    await work(s)
  } finally {
    s.child.kill()
    await new Promise((resolve) => s.child.once('exit', resolve))
    fs.rmSync(s.dataDir, { recursive: true, force: true })
  }
}

test('#1018 CSV: erst die Fragen zur Datei, dann Konto, Vorschlag und Bestand; zweimal ergibt nichts Neues', () => withServer(async (s) => {
  const open = await plan(s, HEAD + JUNE_ROWS, { decisions: ACCEPT })
  assert.deepEqual([open.ready, open.token, open.questions, open.table?.questions.map((q) => q.id)], [false, '', [], ['complete:2025-06-03']])
  const refused = await send(s, '', HEAD + JUNE_ROWS, { decisions: ACCEPT, token: '' })
  assert.notEqual(refused.status, 200)
  const account = await plan(s, HEAD + JUNE_ROWS, { decisions: [], table: table('2025-06-03') })
  assert.deepEqual(account.questions, [{ type: 'account', iban: OWN, otherId: null }])
  const p = await read(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-03') })
  assert.deepEqual(p.summary, { stored: 2, knownDays: 0, pending: 0 }, 'der private Ausgang zählt nur im Tag')
  assert.deepEqual((await transactions(s)).map((t) => t[3]), ['newPayment', 'newPayment'])
  const again = await plan(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-03') })
  assert.equal(again.summary.stored, 0)
  const [info] = await s.api<{ coverage: unknown; imports: { format: string }[] }[]>('/api/bank/accounts')
  assert.deepEqual([info?.coverage, info?.imports.map((i) => i.format)], [null, ['csv']])
}))

test('#1018 CSV: Tage aus camt sind bekannt, neue kommen dazu, und umgekehrt', () => withServer(async (s) => {
  await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
  const later = HEAD + row('02.07.25', '20,00', 'Schlüssel') + row('02.07.25', '20,00', 'Schlüssel') + row('01.07.25', '850,00', 'Miete Juli') + JUNE_ROWS
  const p = await read(s, later, { decisions: ACCEPT, table: table('2025-07-02') })
  assert.deepEqual([p.summary.stored, p.findings], [3, []], 'zwei gleiche am selben Tag sind zwei')
  assert.equal((await transactions(s)).length, 5)
}))
test('#1018 CSV: ein camt-Auszug danach legt nichts doppelt an', () => withServer(async (s) => {
  await read(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-03') })
  const p = await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
  assert.deepEqual([p.summary.stored, p.findings, (await transactions(s)).length], [0, [], 2])
}))

test('#1018 CSV: „Nein“ lässt den letzten Tag offen, die nächste Datei bringt ihn', () => withServer(async (s) => {
  const no = { values: { 'complete:2025-06-03': 'no' }, answers: {} }
  const p = await read(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: no })
  assert.deepEqual(p.summary, { stored: 1, knownDays: 0, pending: 1, openDays: { days: ['2025-06-03'], from: '2025-06-03' } })
  assert.match(p.sentence, /1 Umsatz kommt mit Ihrer nächsten Datei/)
  const next = await read(s, HEAD + row('05.06.25', '5,00', 'Rest') + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-05') })
  assert.deepEqual([next.summary.stored, next.summary.openDays, await openDays(s)], [2, undefined, undefined])
}))

test('#1018 ein Umsatz über 0 € auf dem Vermietungskonto zählt im Tag und wird nicht gespeichert (CSV und camt)', () => withServer(async (s) => {
  const rental = [{ type: 'account', iban: OWN, accept: true, rental: true }]
  const p = await read(s, HEAD + row('03.06.25', '0,00', 'Rechnungsabschluss') + row('02.06.25', '850,00', 'Miete'), { decisions: rental, table: table('2025-06-03') })
  assert.equal(p.summary.stored, 1)
  const zero = Buffer.from(JUNE.toString('utf8').replace('<Amt Ccy="EUR">850.00</Amt>', '<Amt Ccy="EUR">0.00</Amt>').replace('2650.01', '1800.01').replaceAll('2025-06', '2025-08').replaceAll('2025-07', '2025-09').replaceAll('08-30', '08-31'))
  assert.equal((await read(s, zero, { decisions: rental }, 'august.xml')).summary.stored, 2)
}))

test('#1018 kaputte Zuordnung und leere Datei werden abgelehnt', () => withServer(async (s) => {
  assert.equal((await send(s, '/plan', HEAD + JUNE_ROWS, { decisions: ACCEPT, table: '{kaputt' })).status, 400)
  assert.equal((await send(s, '/plan', '\n', { decisions: ACCEPT })).status, 400)
}))

// ---------- Ausgelassene Tage bleiben offen (#1018, Durchsicht M1) ----------
const booked = (day: string, amount: string, purpose = 'Miete') => row(day, amount, purpose)
const waiting = (day: string) => row(day, '-7,00', 'Gas').replace('Umsatz gebucht', 'Umsatz vorgemerkt')
const JUNE_5 = { days: ['2025-06-05'], from: '2025-06-05' }

test('#1018 ein Tag mit Vorgemerktem bleibt offen, bis ihn eine Datei bringt, auch wenn die nächste erst danach beginnt', () => withServer(async (s) => {
  const first = await read(s, HEAD + booked('07.06.25', '1,00') + waiting('05.06.25') + booked('05.06.25', '850,00') + booked('03.06.25', '2,00'), { decisions: ACCEPT, table: table('2025-06-07') })
  assert.deepEqual([first.summary.stored, first.summary.openDays, await openDays(s)], [2, JUNE_5, JUNE_5])
  const later = await read(s, HEAD + booked('10.06.25', '3,00'), { decisions: ACCEPT, table: table('2025-06-10') })
  assert.deepEqual([later.summary.openDays, await openDays(s)], [JUNE_5, { ...JUNE_5, late: true }])
  const filled = await read(s, HEAD + booked('10.06.25', '3,00') + booked('05.06.25', '-7,00', 'Gas') + booked('05.06.25', '850,00'), { decisions: ACCEPT, table: table('2025-06-10') })
  assert.deepEqual([filled.summary.stored, filled.summary.openDays, await openDays(s)], [2, undefined, undefined])
  // Zurückgenommen fehlt der Tag wieder
  const [account] = await s.api<Account[]>('/api/bank/accounts')
  await s.api(`/api/bank/imports/${account?.imports[1]?.id}`, { method: 'DELETE' })
  assert.deepEqual(await openDays(s), { ...JUNE_5, late: true })
}))

test('#1018 „Nein“ zum letzten Tag und ein unlesbarer Betrag: der Tag steht offen da, auch wenn sonst alles bekannt ist', () => withServer(async (s) => {
  const no = { values: { 'complete:2025-06-05': 'no', allCredits: 'yes' }, answers: {} }
  await read(s, HEAD + booked('05.06.25', '850,00') + booked('03.06.25', '2,00'), { decisions: ACCEPT, table: no })
  await read(s, HEAD + booked('06.06.25', '3,00'), { decisions: ACCEPT, table: table('2025-06-06') })
  assert.deepEqual(await openDays(s), { ...JUNE_5, late: true })
  // Nur Bekanntes und ein neuer ausgelassener Tag: Der muss trotzdem gemerkt werden
  const known = await read(s, HEAD + booked('08.06.25', 'acht') + booked('06.06.25', '3,00'), { decisions: ACCEPT, table: table('2025-06-06') })
  assert.deepEqual([known.summary.stored, known.summary.openDays], [0, { days: ['2025-06-05', '2025-06-08'], from: '2025-06-05' }])
  assert.deepEqual(await openDays(s), { ...known.summary.openDays, late: true })
}))

test('#1018 eine Datei, von der nur der letzte Tag da ist und ausbleibt, hinterlässt den offenen Tag', () => withServer(async (s) => {
  const p = await read(s, HEAD + booked('05.06.25', '850,00'), { decisions: ACCEPT, table: { values: { 'complete:2025-06-05': 'no', allCredits: 'yes' }, answers: {} } })
  assert.deepEqual([p.summary.stored, p.summary.openDays, await openDays(s)], [0, JUNE_5, JUNE_5])
}))

test('#1018 ein Tag nur mit Vorgemerktem: geladen wird ab dem Tag davor, und eine Datei über ihn hinweg genügt', () => withServer(async (s) => {
  await read(s, HEAD + booked('07.06.25', '1,00') + waiting('05.06.25') + booked('03.06.25', '2,00'), { decisions: ACCEPT, table: table('2025-06-07') })
  assert.deepEqual(await openDays(s), { days: ['2025-06-05'], from: '2025-06-03' })
  // Die Bank hat den Umsatz an einem anderen Tag gebucht
  await read(s, HEAD + booked('09.06.25', '-7,00', 'Gas') + booked('07.06.25', '1,00') + booked('03.06.25', '2,00'), { decisions: ACCEPT, table: table('2025-06-09') })
  assert.equal(await openDays(s), undefined)
}))

// Der Juni-Auszug als Tagesbericht vom 03.06.: Dessen Miete steht schon darin, der Tag läuft noch (#1321)
const JUNE_3_RUNNING = Buffer.from(JUNE.toString('utf8').replaceAll('camt.053', 'camt.052').replaceAll('BkToCstmrStmt', 'BkToCstmrAcctRpt').replaceAll('Stmt>', 'Rpt>')
  .replaceAll('2025-07-01T06', '2025-06-03T10').replace('2025-06-30T23:59:59', '2025-06-03T10:00:00'))
const JUNE_3 = { days: ['2025-06-03'], from: '2025-06-03' }

test('#1321 camt.052 vom laufenden Tag, dann camt.053, dann CSV: der Tag ist offen, bis der Auszug ihn bringt, nichts doppelt', () => withServer(async (s) => {
  const p = await read(s, JUNE_3_RUNNING, { decisions: ACCEPT }, 'heute.xml')
  assert.deepEqual([p.summary, await openDays(s)], [{ stored: 1, knownDays: 0, pending: 1, openDays: JUNE_3 }, JUNE_3])
  const full = await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
  assert.deepEqual([full.summary, full.findings, await openDays(s)], [{ stored: 1, knownDays: 1, pending: 0 }, [], undefined])
  const csv = await read(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-03') })
  assert.deepEqual([csv.summary, csv.findings, (await transactions(s)).length], [{ stored: 0, knownDays: 2, pending: 0 }, [], 2])
}))

test('#1321 umgekehrt: nach CSV und camt.053 öffnet ein camt.052 keinen bekannten Tag; eine CSV schließt einen offenen', () => withServer(async (s) => {
  await read(s, JUNE_3_RUNNING, { decisions: ACCEPT }, 'heute.xml')
  const csv = await read(s, HEAD + JUNE_ROWS, { decisions: ACCEPT, table: table('2025-06-03') })
  assert.deepEqual([csv.summary.stored, csv.findings, await openDays(s)], [1, [], undefined])
  await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
  const late = await read(s, Buffer.concat([JUNE_3_RUNNING, Buffer.from('\n')]), { decisions: ACCEPT }, 'heute-2.xml')
  assert.deepEqual([late.summary.stored, late.summary.openDays, await openDays(s), (await transactions(s)).length], [0, undefined, undefined, 2])
}))

test('#1018 Vorgemerktes als älteste Zeile: die Datei ab diesem Tag schließt ihn, auch wenn anders gebucht wurde', () => withServer(async (s) => {
  await read(s, HEAD + booked('07.06.25', '1,00') + waiting('05.06.25'), { decisions: ACCEPT, table: table('2025-06-07') })
  assert.deepEqual(await openDays(s), JUNE_5)
  await read(s, HEAD + booked('09.06.25', '-7,00', 'Gas') + booked('07.06.25', '1,00'), { decisions: ACCEPT, table: table('2025-06-09') })
  assert.equal(await openDays(s), undefined)
}))

// #1404: Der Juni-Auszug zeigt die Miete vom 03.06. einmal, die CSV-Datei zweimal, und die Rückfrage ist mit „zwei Zahlungen“
// beantwortet. Der Weg aus dem Satz der Karte behebt es, in beiden Reihenfolgen.
test('#1404 CSV: eine doppelt übernommene Miete nennt das Konto mit Datei, und der genannte Weg behebt es', async () => {
  // Die CSV-Datei zeigt nur den 03.06., damit der Auszug in jeder Reihenfolge einen Tag selbst bringt
  const csv = HEAD + row('03.06.25', '850,00', 'Miete Juni zweite Zeile') + row('03.06.25', '850,00', 'Nachzahlung Miete Juni')
  const fields = { table: table('2025-06-03') }
  const readCsvWith = async (s: Server, separate: boolean): Promise<void> => {
    const { questions } = await plan(s, csv, { ...fields, decisions: ACCEPT })
    const lines = questions.flatMap((q) => (q.type === 'line' ? [{ type: 'line', key: q.key, separate }] : []))
    await read(s, csv, { ...fields, decisions: [...ACCEPT, ...lines] })
  }
  const account = async (s: Server) => (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
  for (const first of ['Auszug', 'CSV'] as const) {
    await withServer(async (s) => {
      if (first === 'CSV') await readCsvWith(s, true)
      await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
      if (first === 'Auszug') await readCsvWith(s, true)
      const rents = async () => (await transactions(s)).filter((t) => t[0] === '2025-06-03').length
      assert.equal(await rents(), 2, first)
      const { coverage, imports } = await account(s)
      assert.ok(coverage && 'unbalanced' in coverage, `${first}: ${JSON.stringify(coverage)}`)
      assert.deepEqual([coverage.unbalanced.fileName, coverage.unbalanced.differenceCents, coverage.unbalanced.candidate], ['juni.xml', 85000, { bookingDate: '2025-06-03', count: 2, fileName: 'umsaetze.csv' }], first)
      const taken = imports.find((i) => i.fileName === 'umsaetze.csv') ?? assert.fail('CSV fehlt')
      await s.api(`/api/bank/imports/${taken.id}`, { method: 'DELETE' })
      await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
      await readCsvWith(s, false)
      assert.deepEqual([await rents(), 'from' in ((await account(s)).coverage ?? {})], [1, true], `${first}: ${JSON.stringify((await account(s)).coverage)}`)
    })
  }
})

// #1437: Bringt der Auszug nur Tage, die eine CSV-Datei schon gebracht hat, zählen trotzdem seine Salden. Beide Reihenfolgen sagen dasselbe.
test('#1437 CSV: ein Auszug ohne neue Umsätze zählt für „lückenlos“ und nennt die doppelte Zahlung, wie in der anderen Reihenfolge', async () => {
  const accountOf = async (s: Server) => (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
  const readCsv = async (s: Server, csv: string): Promise<void> => {
    const fields = { table: table('2025-06-03') }
    const { questions } = await plan(s, csv, { ...fields, decisions: ACCEPT })
    await read(s, csv, { ...fields, decisions: [...ACCEPT, ...questions.flatMap((q) => (q.type === 'line' ? [{ type: 'line', key: q.key, separate: true }] : []))] })
  }
  for (const [name, more] of [['gesund', ''], ['doppelt', row('03.06.25', '850,00', 'Miete Juni zweite Zeile')]] as const) {
    const said: BankAccountInfo['coverage'][] = []
    for (const first of ['Auszug', 'CSV'] as const) {
      await withServer(async (s) => {
        if (first === 'CSV') await readCsv(s, HEAD + more + JUNE_ROWS)
        const before = await transactions(s)
        const { summary } = await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
        if (first === 'Auszug') await readCsv(s, HEAD + more + JUNE_ROWS)
        else {
          assert.deepEqual([summary.stored, summary.balances, await transactions(s)], [0, true, before], name)
          // Dieselbe Datei und derselbe Auszug als neue Datei: nichts kommt dazu
          if (more === '') assert.notEqual((await plan(s, JUNE, { decisions: ACCEPT }, 'juni.xml')).summary.alreadyImportedOn, undefined)
          const again = await read(s, Buffer.concat([JUNE, Buffer.from('\n')]), { decisions: ACCEPT }, 'juni-2.xml')
          assert.deepEqual([again.summary.balances, (await accountOf(s)).imports.length], [undefined, 2])
        }
        const account = await accountOf(s)
        said.push(account.coverage)
        if (first === 'Auszug') return
        const importOf = (file: string) => account.imports.find((i) => i.fileName === file)?.id ?? assert.fail(file)
        const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
        // Zurückgenommen geht nur, was der Auszug brachte: seine Salden
        await s.api(`/api/bank/imports/${importOf('juni.xml')}`, { method: 'DELETE' })
        assert.deepEqual([await transactions(s), (await accountOf(s)).coverage], [before, null], name)
        // Rücksprung und Backup bringen die Salden zurück
        await revert(s, (await newest(s)).id)
        assert.deepEqual([await transactions(s), (await accountOf(s)).coverage], [before, account.coverage], name)
        await s.api(`/api/bank/imports/${importOf('juni.xml')}`, { method: 'DELETE' })
        assert.equal((await restore(s, backup)).status, 200)
        assert.deepEqual([await transactions(s), (await accountOf(s)).coverage], [before, account.coverage], name)
        await s.api(`/api/bank/imports/${importOf('juni.xml')}`, { method: 'DELETE' })
        // Ohne die CSV-Datei fehlen ihre Tage, und der Auszug bringt sie beim nächsten Einlesen
        await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')
        await s.api(`/api/bank/imports/${importOf('umsaetze.csv')}`, { method: 'DELETE' })
        assert.deepEqual((await accountOf(s)).coverage, { lost: { days: ['2025-06-02', '2025-06-03'], fileName: 'juni.xml' } })
        assert.equal((await read(s, JUNE, { decisions: ACCEPT }, 'juni.xml')).summary.stored, 2)
        assert.deepEqual((await accountOf(s)).coverage, { from: '2025-06-01', to: '2025-06-30' })
      })
    }
    assert.deepEqual(said[1], said[0], name)
    assert.ok(said[0] && (name === 'gesund' ? 'from' in said[0] : 'unbalanced' in said[0]), JSON.stringify(said))
  }
})
