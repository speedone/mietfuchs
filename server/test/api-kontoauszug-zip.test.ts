// #1324 über die Routen: ein echtes ZIP mit sich überschneidenden Auszügen, und der Weg, einen alten doppelten Bestand zu
// berichtigen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import { eq } from 'drizzle-orm'
import type { BankAccountInfo } from '../../shared/types.ts'
import { bankDays, bankImports, bankTransactions } from '../src/db/schema.ts'
import { besideServer, restore, startServer, type Server } from '../testing/api.ts'
import { dumpStock, newest, revert } from '../testing/revert.ts'

const OWN = 'DE89370400440532013000'
type Booking = [day: string, euro: number]
const BOOKINGS: Booking[] = [['2025-06-02', 1], ['2025-06-03', 850], ['2025-06-04', 7], ['2025-06-20', 9]]

// Ein Auszug über einen Zeitraum aus denselben Buchungen; camt.052 ist am letzten Tag erstellt, der noch läuft
function statement(kind: '052' | '053', from: string, to: string): Buffer {
  const [root, item] = kind === '052' ? ['BkToCstmrAcctRpt', 'Rpt'] : ['BkToCstmrStmt', 'Stmt']
  const opening = BOOKINGS.filter(([d]) => d < from).reduce((a, [, e]) => a + e, 0)
  const entries = BOOKINGS.filter(([d]) => d >= from && d <= to)
  const balance = (code: string, euro: number, day: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${euro.toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${day}</Dt></Dt></Bal>`
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.${kind}.001.08"><${root}><${item}><Id>${kind}-${from}-${to}</Id>
<CreDtTm>${to}T18:00:00+02:00</CreDtTm><FrToDt><FrDtTm>${from}T00:00:00+02:00</FrDtTm><ToDtTm>${to}T23:59:59+02:00</ToDtTm></FrToDt><Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>
${kind === '053' ? balance('OPBD', opening, from) + balance('CLBD', opening + entries.reduce((a, [, e]) => a + e, 0), to) : ''}
${entries.map(([d, e]) => `<Ntry><Amt Ccy="EUR">${e.toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${d}</Dt></BookgDt><NtryDtls><TxDtls><RmtInf><Ustrd>Miete</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`).join('')}</${item}></${root}></Document>`)
}
const zip = (...files: Buffer[]): Buffer => {
  const archive = new AdmZip()
  files.forEach((f, i) => archive.addFile(`${i}.xml`, f))
  return archive.toBuffer()
}

async function read(s: Server, file: Buffer, name = 'auszuege.zip'): Promise<void> {
  const send = (path: string, token?: string) => {
    const body = new FormData()
    body.append('statement', new Blob([file]), name)
    body.append('decisions', JSON.stringify([{ type: 'account', iban: OWN, accept: true, rental: true }]))
    if (token) body.append('token', token)
    return fetch(`${s.base}/api/bank/${path}`, { method: 'POST', body })
  }
  const { token } = await (await send('import/plan')).json() as { token: string }
  const res = await send('import', token)
  assert.equal(res.status, 200, await res.text())
}
const stored = async (s: Server): Promise<Booking[]> =>
  (await s.api<{ bookingDate: string; amountCents: number }[]>('/api/bank/transactions')).map((t): Booking => [t.bookingDate, t.amountCents / 100]).sort()
const account = async (s: Server): Promise<BankAccountInfo> => (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')

// Wie 0.29.0 es schrieb: der 3. Juni mit den Umsätzen beider Auszüge
async function double(s: Server): Promise<void> {
  const { db, close } = await besideServer(s.dataDir)
  try {
    const [rent] = await db.select().from(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-03'))
    if (!rent) assert.fail('keine Miete')
    await db.insert(bankTransactions).values({ ...rent, id: 'doppelt' })
    await db.update(bankDays).set({ entryCount: 2, creditCents: 170000 }).where(eq(bankDays.date, '2025-06-03'))
    await db.update(bankImports).set({ fingerprintVersion: 1 })
  } finally {
    close()
  }
}

test('#1324 ZIP mit überlappenden Auszügen: jeder Umsatz einmal, das Konto ist lückenlos', async () => {
  const month = statement('053', '2025-06-01', '2025-06-30')
  for (const files of [
    [statement('052', '2025-06-01', '2025-06-04'), month],
    [statement('053', '2025-06-03', '2025-06-03'), month],
    [statement('052', '2025-06-01', '2025-06-04'), statement('052', '2025-06-01', '2025-06-20'), month],
  ]) {
    const s = await startServer()
    try {
      await read(s, zip(...files))
      assert.deepEqual(await stored(s), BOOKINGS)
      const a = await account(s)
      assert.deepEqual(a.coverage, { from: '2025-06-01', to: '2025-06-30' })
      assert.equal(a.duplicates, undefined)
    } finally {
      s.stop()
    }
  }
})

test('#1324 alter doppelter Bestand: Hinweis am Konto, nach Zurücknehmen und neu Einlesen stimmt er', async () => {
  const s = await startServer()
  try {
    const file = zip(statement('053', '2025-06-03', '2025-06-03'), statement('053', '2025-06-01', '2025-06-30'))
    await read(s, file)
    await double(s)
    const [found, ...more] = (await account(s)).duplicates ?? []
    if (!found) assert.fail('kein Hinweis')
    assert.equal(more.length, 0)
    assert.deepEqual([found.certain, found.booked, found.fileName, found.transactions.map((t) => [t.bookingDate, t.amountCents, t.times])],
      [true, 0, 'auszuege.zip', [['2025-06-03', 85000, 2]]])
    await s.api(`/api/bank/imports/${found.importId}`, { method: 'DELETE' })
    await read(s, file)
    assert.deepEqual(await stored(s), BOOKINGS)
    assert.equal((await account(s)).duplicates, undefined)
  } finally {
    s.stop()
  }
})

test('#1324 W1: ein doppelter Umsatz ist nie grün, sonst buchte ihn „Alle grünen übernehmen“ mit', async () => {
  const s = await startServer()
  try {
    const iban = 'DE02120300000000202051'
    const unit = await s.api<{ id: string }>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2025-01-01', end: null, iban,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] }) })
    await read(s, zip(statement('053', '2025-06-03', '2025-06-03'), statement('053', '2025-06-01', '2025-06-30')))
    type View = { id: string; bookingDate: string; suggestion: { light: string; reason: string } | null }
    const rents = async () => (await s.api<View[]>('/api/bank/transactions')).filter((t) => t.bookingDate === '2025-06-03')
    const { db, close } = await besideServer(s.dataDir)
    await db.update(bankTransactions).set({ counterpartyIban: iban }).where(eq(bankTransactions.bookingDate, '2025-06-03'))
    close()
    assert.deepEqual((await rents()).map((t) => t.suggestion?.light), ['green'])
    await double(s)
    const both = await rents()
    assert.deepEqual(both.map((t) => t.suggestion?.light), ['yellow', 'yellow'])
    assert.match(both[0]?.suggestion?.reason ?? '', /^Steht vielleicht doppelt da, siehe Hinweis unter „Konten“; /)
  } finally {
    s.stop()
  }
})

// Zwei Blätter eines Auszugs, umgebrochen mitten am 3. Juni
const sheet = (page: number, opening: string, lines: [day: string, amount: string, name: string][], closing: string): Buffer =>
  Buffer.from([':20:STARTUMSE', `:25:${OWN}EUR`, `:28C:6/${page}`, `:60F:C250602EUR${opening}`,
    ...lines.flatMap(([d, amount, name]) => [`:61:${d}${d.slice(2)}C${amount}NTRFNONREF`, `:86:166?00GUTSCHRIFT?20Miete Juni?32${name}`]), `:62F:C250604EUR${closing}`, '-', ''].join('\r\n'))

test('#1324 Nachtrag zu einem Tag: gehört seinem Import, auch nach Zurücknehmen, Rückgängig und Backup', async () => {
  const s = await startServer()
  try {
    const [first, second] = [sheet(1, '1000,00', [['250602', '1,00', 'Erika Beispiel'], ['250603', '850,00', 'Erika Beispiel']], '1851,00'), sheet(2, '1851,00', [['250603', '850,00', 'Max Muster'], ['250604', '7,00', 'Max Muster']], '2708,00')]
    const bank = async () => Object.fromEntries(Object.entries(await dumpStock(s.dataDir)).filter(([t]) => t.startsWith('bank_')))
    const sums = async (): Promise<unknown[]> => {
      const c = await besideServer(s.dataDir)
      try {
        return c.rows('SELECT date, sum(entry_count), sum(credit_cents) FROM bank_days GROUP BY date ORDER BY date').map((r) => [...r])
      } finally {
        c.close()
      }
    }
    await read(s, first, 'blatt1.sta')
    const [alone, aloneSums] = [await bank(), await sums()]
    await read(s, second, 'blatt2.sta')
    const [both, bothSums] = [await bank(), await sums()]
    assert.deepEqual(bothSums, [['2025-06-02', 1, 100], ['2025-06-03', 2, 170000], ['2025-06-04', 1, 700]])
    // Rückgängig im Verlauf nimmt genau den zweiten Import zurück; Rückgängig davon stellt ihn wieder her
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await bank(), alone)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await bank(), both)
    const importOf = async (name: string): Promise<string> => (await account(s)).imports.find((i) => i.fileName === name)?.id ?? assert.fail(name)
    // Den zweiten zurücknehmen: der Tag steht wieder wie vorher
    await s.api(`/api/bank/imports/${await importOf('blatt2.sta')}`, { method: 'DELETE' })
    assert.deepEqual(await sums(), aloneSums)
    await read(s, second, 'blatt2.sta')
    assert.deepEqual(await sums(), bothSums)
    // Den ersten zurücknehmen: Der Nachtrag bleibt mit seiner Summe stehen, und der erste lässt sich wieder einlesen
    await s.api(`/api/bank/imports/${await importOf('blatt1.sta')}`, { method: 'DELETE' })
    assert.deepEqual(await sums(), [['2025-06-03', 1, 85000], ['2025-06-04', 1, 700]])
    await read(s, first, 'blatt1.sta')
    assert.deepEqual(await sums(), bothSums)
    const now = await bank()
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await s.api(`/api/bank/imports/${await importOf('blatt1.sta')}`, { method: 'DELETE' })
    await restore(s, backup)
    assert.deepEqual(await bank(), now)
  } finally {
    s.stop()
  }
})

// Zweimal dieselbe Miete auf zwei Blättern ohne Salden: Ob es eine Zahlung ist, sagt nur der Vermieter
const unclear = (id: string, name: string): Buffer => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Id>${id}</Id>
<CreDtTm>2025-07-01T18:00:00+02:00</CreDtTm><Acct><Id><IBAN>${OWN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">850.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2025-06-03</Dt></BookgDt>
<NtryDtls><TxDtls>${name ? `<RltdPties><Dbtr><Pty><Nm>${name}</Nm></Pty></Dbtr></RltdPties>` : ''}<RmtInf><Ustrd>Miete</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry></Stmt></BkToCstmrStmt></Document>`)
type Preview = { token: string; questions: { type: string; key: string }[]; summary: { open?: number; settled?: number } }

test('#1324 offene Frage: steht am Konto, die Antwort ist gemerkt und fällt mit dem Import des Gegenstücks weg; Verlauf und Backup tragen sie', async () => {
  const s = await startServer()
  try {
    const send = async (path: string, decisions: unknown[], token?: string): Promise<Preview> => {
      const body = new FormData()
      body.append('statement', new Blob([unclear('B', 'Erika Beispiel')]), 'blatt2.xml')
      body.append('decisions', JSON.stringify(decisions))
      if (token) body.append('token', token)
      const res = await fetch(`${s.base}/api/bank/${path}`, { method: 'POST', body })
      assert.equal(res.status, 200, await res.clone().text())
      return await res.json() as Preview
    }
    const bank = async () => Object.fromEntries(Object.entries(await dumpStock(s.dataDir)).filter(([t]) => t.startsWith('bank_')))
    const lines = async () => (await account(s)).openLines?.map((o) => [o.bookingDate, o.amountCents, o.count, o.fileName]) ?? []
    await read(s, unclear('A', ''), 'blatt1.xml')
    const before = await bank()
    // Ohne Antwort eingelesen: Der Umsatz steht als offen am Konto
    const first = await send('import/plan', [])
    assert.equal(first.questions.length, 1)
    await send('import', [], first.token)
    assert.deepEqual([await lines(), (await stored(s)).length], [[['2025-06-03', 85000, 1, 'blatt2.xml']], 1])
    const open = await bank()
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await bank(), before)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await bank(), open)
    // „Eine Zahlung“: nichts mehr offen, und dieselbe Datei fragt nicht wieder
    const answer = [{ type: 'line', key: first.questions[0]?.key, separate: false }]
    const same = await send('import/plan', answer)
    assert.equal(same.summary.settled, 1)
    await send('import', answer, same.token)
    assert.deepEqual([await lines(), (await stored(s)).length], [[], 1])
    assert.equal((await send('import/plan', [])).questions.length, 0)
    const settled = await bank()
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    // Das Gegenstück zurückgenommen: Die Zahlung stünde nirgends mehr, also ist sie wieder offen
    const importId = (await account(s)).imports.find((i) => i.fileName === 'blatt1.xml')?.id ?? assert.fail('kein Import')
    await s.api(`/api/bank/imports/${importId}`, { method: 'DELETE' })
    assert.deepEqual(await lines(), [['2025-06-03', 85000, 1, 'blatt2.xml']])
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await bank(), settled)
    await s.api(`/api/bank/imports/${importId}`, { method: 'DELETE' })
    // Jetzt bringt die zweite Datei die Zahlung
    const now = await send('import/plan', [])
    assert.equal(now.questions.length, 0)
    await send('import', [], now.token)
    assert.deepEqual([await lines(), (await stored(s)).length], [[], 1])
    await restore(s, backup)
    assert.deepEqual(await bank(), settled)
  } finally {
    s.stop()
  }
})

// #1409: Ein Auszug, dessen Salden nicht aufgehen, wird abgelehnt. Fehlen können Umsätze nur, wo kein anderer Auszug mit Salden seine
// Tage deckt: Dessen Salden gehen mit allen Umsätzen auf, also steht dort jeder. Deshalb erinnert das Konto genau so lange.
test('#1409 abgelehnter Auszug: das Konto nennt Datei und Zeitraum, bis Auszüge mit Salden seine Tage decken', async () => {
  const s = await startServer()
  const broken = (from: string, to: string): Buffer => Buffer.from(statement('053', from, to).toString('utf8').replace(/(<Cd>CLBD<\/Cd><\/CdOrPrtry><\/Tp><Amt Ccy="EUR">)/, '$19'))
  const refused = async () => (await account(s)).refused?.map((r) => [...(r.innerName ? [r.innerName] : []), r.fileName, r.fromDate, r.toDate])
  try {
    // Der Monatsauszug scheitert, daneben gilt nur ein Tagesauszug: Umsätze vom 02., 04. und 20. fehlen
    await read(s, zip(broken('2025-06-01', '2025-06-30'), statement('053', '2025-06-03', '2025-06-03')), 'juni.zip')
    assert.deepEqual(await stored(s), [['2025-06-03', 850]])
    assert.deepEqual(await refused(), [['0.xml', 'juni.zip', '2025-06-01', '2025-06-30']])
    // Noch einmal dieselbe Datei: weiter ein Hinweis, nicht zwei
    await read(s, zip(broken('2025-06-01', '2025-06-30'), statement('053', '2025-06-03', '2025-06-03')), 'juni.zip')
    assert.equal((await refused())?.length, 1)
    // Ein Tagesbericht hat keine Salden und belegt nichts; ein Auszug über einen Teil genügt nicht
    await read(s, statement('052', '2025-06-01', '2025-06-30'), 'bericht.xml')
    assert.deepEqual(await refused(), [['0.xml', 'juni.zip', '2025-06-01', '2025-06-30']])
    await read(s, statement('053', '2025-06-01', '2025-06-10'), 'anfang.xml')
    // Der Anfang ist damit belegt, offen bleibt der Rest
    assert.deepEqual(await refused(), [['0.xml', 'juni.zip', '2025-06-11', '2025-06-30']])
    // Der Rest deckt den Zeitraum. Er bringt nur seine Salden (#1437)
    await read(s, statement('053', '2025-06-11', '2025-06-30'), 'ende.xml')
    assert.deepEqual([await refused(), await stored(s)], [undefined, BOOKINGS])
    // Zurückgenommen, sind seine Tage wieder offen
    const { imports } = await account(s)
    assert.equal((await fetch(`${s.base}/api/bank/imports/${imports.find((i) => i.fileName === 'ende.xml')?.id}`, { method: 'DELETE' })).status, 200)
    assert.deepEqual(await refused(), [['0.xml', 'juni.zip', '2025-06-11', '2025-06-30']])
  } finally { await s.stop() }
})

test('#1409 abgelehnter Auszug neben einem gültigen über dieselben Tage: kein Umsatz fehlt, kein Hinweis; ohne den gültigen lässt er sich erledigen', async () => {
  const s = await startServer()
  const good = statement('053', '2025-06-01', '2025-06-30')
  const broken = Buffer.from(good.toString('utf8').replace(/<Ntry>.*?<\/Ntry>/, ''))
  try {
    await read(s, zip(broken, good))
    const a = await account(s)
    assert.deepEqual([await stored(s), a.coverage, a.refused], [BOOKINGS, { from: '2025-06-01', to: '2025-06-30' }, undefined])
    // Allein eingelesen, wenn das Konto schon bekannt ist
    for (const i of a.imports) assert.equal((await fetch(`${s.base}/api/bank/imports/${i.id}`, { method: 'DELETE' })).status, 200)
    // Ohne den gültigen fehlen die Tage: Der Hinweis kommt wieder. Der neue Versuch über denselben Zeitraum tritt an seine Stelle
    assert.deepEqual((await account(s)).refused?.map((r) => r.innerName), ['0.xml'])
    await read(s, broken, 'juni.xml')
    const [note, ...more] = (await account(s)).refused ?? []
    assert.ok(note && note.fileName === 'juni.xml' && more.length === 0)
    const done = () => fetch(`${s.base}/api/bank/refused-statements/${note.id}`, { method: 'DELETE' })
    assert.deepEqual([(await done()).status, (await done()).status, (await account(s)).refused], [200, 404, undefined])
    // Der Hinweis hält das Konto nicht fest
    await read(s, broken, 'juni.xml')
    assert.equal((await fetch(`${s.base}/api/bank/accounts/${a.id}`, { method: 'DELETE' })).status, 200)
    assert.deepEqual(await s.api('/api/bank/accounts'), [])
  } finally { await s.stop() }
})
