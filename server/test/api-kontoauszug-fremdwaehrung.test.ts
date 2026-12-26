// #1387 über die Routen: Eine Buchung in fremder Währung hält die übrigen Umsätze des Auszugs nicht auf, zählt nie als Euro und
// fehlt nie still. Alle Daten sind erfunden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import type { BankAccountInfo, BankImportDecision, BankImportPreview } from '../../shared/types.ts'
import { startServer, type Server } from '../testing/api.ts'
import { newest, revert } from '../testing/revert.ts'

const OWN = 'DE89370400440532013000'
type Row = { day: string; cents: number; ccy?: string; amount?: string; details?: string; unreadable?: true }
const RENT: Row = { day: '2025-06-03', cents: 85_000 }
const DOLLAR: Row = { day: '2025-06-09', cents: -4_321, ccy: 'USD', amount: '50.00' }
const GAS: Row = { day: '2025-06-15', cents: -7_000 }
const JUNE = { fromDate: '2025-06-01', toDate: '2025-06-30', cents: -4_321 }
const euro = (cents: number): string => (Math.abs(cents) / 100).toFixed(2)
const side = (cents: number): string => (cents < 0 ? 'DBIT' : 'CRDT')

// `cents`: was die Bank wirklich in Euro bucht; nur daraus entstehen die Salden
function camt(rows: readonly Row[], { from = '2025-06-01', to = '2025-06-30', opening = 100_000, ccy = 'EUR', kind = '053', extra = 0 } = {}): Buffer {
  const [root, item] = kind === '052' ? ['BkToCstmrAcctRpt', 'Rpt'] : ['BkToCstmrStmt', 'Stmt']
  const balance = (code: string, cents: number, day: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="${ccy}">${euro(cents)}</Amt><CdtDbtInd>${side(cents)}</CdtDbtInd><Dt><Dt>${day}</Dt></Dt></Bal>`
  const closing = opening + extra + rows.reduce((a, r) => a + r.cents, 0)
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.${kind}.001.08"><${root}><${item}><Id>${from}</Id>
<CreDtTm>${kind === '052' ? '2025-07-01' : to}T18:00:00+02:00</CreDtTm><FrToDt><FrDtTm>${from}T00:00:00+02:00</FrDtTm><ToDtTm>${to}T23:59:59+02:00</ToDtTm></FrToDt><Acct><Id><IBAN>${OWN}</IBAN></Id><Ccy>${ccy}</Ccy></Acct>
${kind === '053' ? balance('OPBD', opening, from) + balance('CLBD', closing, to) : ''}
${rows.map((r) => `<Ntry><Amt Ccy="${r.ccy ?? ccy}">${r.unreadable ? 'zehn' : r.amount ?? euro(r.cents)}</Amt><CdtDbtInd>${side(r.cents)}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${r.day}</Dt></BookgDt><NtryDtls><TxDtls>${r.details ?? ''}<RmtInf><Ustrd>Umsatz vom ${r.day}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`).join('')}</${item}></${root}></Document>`)
}
const mt940 = (lines: readonly string[], closing: string, ccy = 'EUR'): Buffer =>
  Buffer.from([':20:X', `:25:${OWN}`, ':28C:6/1', `:60F:C250601${ccy}1000,00`, ...lines, `:62F:C250630${ccy}${closing}`].join('\r\n'))
const zip = (files: Record<string, Buffer>): Buffer => {
  const archive = new AdmZip()
  for (const [name, data] of Object.entries(files)) archive.addFile(name, data)
  return archive.toBuffer()
}

function send(s: Server, route: string, file: Buffer, name: string, rental = true, token?: string, answers: BankImportDecision[] = []): Promise<Response> {
  const body = new FormData()
  body.append('statement', new Blob([file]), name)
  body.append('decisions', JSON.stringify([{ type: 'account', iban: OWN, accept: true, rental }, ...answers]))
  if (name.endsWith('.csv')) body.append('table', JSON.stringify({ values: { 'complete:2025-06-15': 'yes' }, answers: {} }))
  if (token) body.append('token', token)
  return fetch(`${s.base}/api/bank/${route}`, { method: 'POST', body })
}
async function read(s: Server, file: Buffer, name = 'juni.xml', kind: 'rental' | 'mixed' = 'rental', answers: BankImportDecision[] = []): Promise<BankImportPreview> {
  const planned = await send(s, 'import/plan', file, name, kind === 'rental', undefined, answers)
  assert.equal(planned.status, 200, await planned.clone().text())
  const preview = await planned.json() as BankImportPreview
  assert.notEqual(preview.token, '', JSON.stringify(preview.table))
  const res = await send(s, 'import', file, name, kind === 'rental', preview.token, answers)
  assert.equal(res.status, 200, await res.text())
  return preview
}
const booked = async (s: Server): Promise<[string, number][]> =>
  (await s.api<{ bookingDate: string; amountCents: number }[]>('/api/bank/transactions')).map((t): [string, number] => [t.bookingDate, t.amountCents]).sort()
const accounts = (s: Server) => s.api<BankAccountInfo[]>('/api/bank/accounts')
const said = (p: BankImportPreview): string => p.findings.map((f) => `${f.level}: ${f.message}`).join('\n').replace(/\u00a0/g, ' ')
const inEuro: [string, number][] = [['2025-06-03', 85_000], ['2025-06-15', -7_000]]
async function withServer(run: (s: Server) => Promise<void>): Promise<void> {
  const s = await startServer()
  try { await run(s) } finally { await s.stop() }
}

test('#1387 camt.053: Euro wird übernommen, der Dollar mit Tag, Betrag, Währung und seinem Anteil an den Salden genannt', () => withServer(async (s) => {
  const p = await read(s, camt([RENT, DOLLAR, GAS]))
  assert.deepEqual(await booked(s), inEuro)
  assert.match(said(p), /^warning: Die übrigen Umsätze werden eingelesen\. Nicht eingelesen wird eine Buchung in fremder Währung, denn Mietfuchs führt nur Euro: Ausgang über 50,00 USD am 09\.06\.2025\. .*Laut den Salden des Auszugs ist das ein Ausgang von 43,21 €\. .*in der Karte „Konten“\.$/)
  const [a] = await accounts(s)
  assert.deepEqual([a?.foreignDays, a?.coverage, a?.openDays], [[{ day: '2025-06-09', count: 1, rest: JUNE }], { from: '2025-06-01', to: '2025-06-30' }, undefined])
  // Noch einmal eingelesen ändert nichts
  const again = await read(s, camt([RENT, DOLLAR, GAS]))
  assert.ok(again.summary.alreadyImportedOn)
  assert.match(said(again), /50,00 USD/)
  assert.doesNotMatch(said(again), /übrigen Umsätze/)
  assert.deepEqual(await booked(s), inEuro)
  assert.equal((await accounts(s))[0]?.imports.length, 1)
}))

test('#1387 die Auszüge davor und danach schließen weiter an; dieselben Umsätze aus einem längeren Auszug zählen einmal', () => withServer(async (s) => {
  const may: Row = { day: '2025-05-05', cents: 85_000 }
  const july: Row = { day: '2025-07-03', cents: 85_000 }
  await read(s, camt([may], { from: '2025-05-01', to: '2025-05-31', opening: 15_000 }), 'mai.xml')
  await read(s, camt([RENT, DOLLAR, GAS]))
  await read(s, camt([july], { from: '2025-07-01', to: '2025-07-31', opening: 173_679 }), 'juli.xml')
  assert.deepEqual((await accounts(s))[0]?.coverage, { from: '2025-05-01', to: '2025-07-31' })
  const p = await read(s, camt([may, RENT, DOLLAR, GAS, july], { from: '2025-05-01', to: '2025-07-31', opening: 15_000 }), 'quartal.xml')
  assert.deepEqual(p.questions, [])
  assert.equal((await booked(s)).length, 4)
  // Der Rest gehört zum Auszug mit dem kürzesten Zeitraum, auch wenn der längere ihn ebenso zeigt
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1, rest: JUNE }])
}))

test('#1387 der Schutz bleibt: fehlt außer dem Dollar sicher noch etwas, wird der Auszug nicht übernommen', async () => {
  // Die Salden zeigen einen Eingang, der Dollar ist ein Ausgang; oder ein Umsatz ist unlesbar; oder kein Dollar, nur ein Fehlbetrag
  const files = [camt([RENT, DOLLAR, GAS], { extra: 90_000 }), camt([RENT, DOLLAR, { ...GAS, unreadable: true }]), camt([RENT, GAS], { extra: -4_321 }),
    // Ein- und Ausgang in fremder Währung: Die fehlende Miete fiele an den Salden nicht auf
    camt([DOLLAR, { ...DOLLAR, cents: 900 }, GAS], { extra: 85_000 })]
  for (const [i, file] of files.entries()) await withServer(async (s) => {
    const text = said(await read(s, file))
    assert.match(text, /error: Dieser Auszug wird nicht übernommen/, `Fall ${i}`)
    // Ein Grund, ein Satz
    if (i === 3) assert.deepEqual([text.split('\n').length, /Ein- und Ausgänge in fremder Währung/.test(text)], [1, true])
    assert.deepEqual(await booked(s), [], `Fall ${i}`)
  })
})

test('#1387 nennt die Bank den Eurobetrag selbst, zählt er; widersprechen ihm die Salden, nicht', () => withServer(async (s) => {
  const details = (value: string) => `<AmtDtls><InstdAmt><Amt Ccy="USD">50.00</Amt></InstdAmt><TxAmt><Amt Ccy="EUR">${value}</Amt></TxAmt></AmtDtls>`
  const wrong = await read(s, camt([RENT, { ...DOLLAR, details: details('40.00') }, GAS]))
  assert.match(said(wrong), /50,00 USD/)
  assert.deepEqual(await booked(s), inEuro)
  // Derselbe Zeitraum mit dem richtigen Betrag: Er kommt dazu. Dass er dasteht, sieht der Vermieter nach
  const p = await read(s, camt([RENT, { ...DOLLAR, details: details('43.21') }, GAS]), 'neu.xml')
  assert.equal(said(p), '')
  assert.deepEqual(await booked(s), [inEuro[0], ['2025-06-09', -4_321], inEuro[1]])
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1, rest: JUNE }])
}))

test('#1387 camt.052 und nur eine Buchung in fremder Währung', () => withServer(async (s) => {
  assert.match(said(await read(s, camt([RENT, DOLLAR, GAS], { kind: '052' }))), /50,00 USD.*camt\.053\) kann sie noch in Euro bringen/)
  assert.deepEqual(await booked(s), inEuro)
  const p = await read(s, camt([{ ...DOLLAR, day: '2025-07-02' }], { from: '2025-07-02', to: '2025-07-02' }), 'tag.xml')
  assert.match(said(p), /50,00 USD am 02\.07\.2025/)
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1 }, { day: '2025-07-02', count: 1, rest: { fromDate: '2025-07-02', toDate: '2025-07-02', cents: -4_321 } }])
}))

test('#1387 Mischkonto: Am Konto stehen nur Tag und Anzahl', () => withServer(async (s) => {
  await read(s, camt([DOLLAR, DOLLAR, GAS]), 'juni.xml', 'mixed')
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 2, rest: { ...JUNE, cents: -8_642 } }])
  assert.doesNotMatch(JSON.stringify((await accounts(s))[0]?.imports), /USD|50[.,]00/)
}))

test('#1387 MT940: Der Betrag steht immer in Kontowährung, ein anderer Kennbuchstabe ist keine fremde Buchung', async () => {
  const rows = [':61:2506030603C850,00NTRFNONREF', ':86:166?20SVWZ+Miete', ':61:2506090609DD50,00NTRFNONREF', ':86:177?20SVWZ+Hotel', ':61:2506150615DR70,00NTRFNONREF', ':86:177?20SVWZ+Gas']
  await withServer(async (s) => {
    const refused = said(await read(s, mt940(rows, '1736,79'), 'juni.sta'))
    assert.match(refused, /Dieser Auszug wird nicht übernommen/)
    assert.doesNotMatch(refused, /fremde/)
    assert.deepEqual(await booked(s), [])
    assert.equal(said(await read(s, mt940(rows, '1730,00'), 'juni2.sta')), '')
    assert.equal((await booked(s)).length, 3)
  })
})

// Durchsicht: Die Frage zum Eurobetrag aus dem MT940 verschwand mit dem erneuten Einlesen der camt-Datei, und das Konto hieß lückenlos
test('#1387 eine offene Frage zur Buchung in fremder Währung bleibt offen, bis sie beantwortet ist; der Hinweis steht bis zum Erledigen', async () => {
  for (const kind of ['rental', 'mixed'] as const) await withServer(async (s) => {
    const abroad: Row = { day: '2025-06-09', cents: -70_000, ccy: 'USD', amount: '770.00' }
    const power: Row = { day: '2025-06-09', cents: -4_321 }
    const first = camt([RENT, power, abroad], { to: '2025-06-12' })
    const second = mt940([':61:2506030603C850,00NTRFNONREF', ':86:166?20SVWZ+Umsatz vom 2025-06-03', ':61:2506090609D43,21NTRFNONREF', ':86:177?20SVWZ+Umsatz vom 2025-06-09', ':61:2506090609D700,00NTRFNONREF', ':86:177?20SVWZ+Handwerker', ':61:2506150615D70,00NTRFNONREF', ':86:177?20SVWZ+Gas'], '1036,79')
    const answers: { type: 'entry'; key: string; as: 'private' }[] = []
    const take = async (file: Buffer, name: string) => {
      const plan = await (await send(s, 'import/plan', file, name, kind === 'rental')).json() as BankImportPreview
      answers.splice(0, Infinity, ...plan.questions.flatMap((q) => (q.type === 'entry' ? [{ type: 'entry' as const, key: q.key, as: 'private' as const }] : [])))
      return read(s, file, name, kind, answers)
    }
    await take(first, 'anfang.xml')
    const rest = { fromDate: '2025-06-01', toDate: '2025-06-12', cents: -70_000 }
    const p = await take(second, 'juni.sta')
    const line = p.questions.find((q) => q.type === 'line' && q.amountCents === -70_000)
    if (line?.type !== 'line') assert.fail(`keine Frage: ${JSON.stringify(p.questions)}`)
    for (const again of [false, true]) {
      if (again) await take(first, 'anfang.xml')
      const [a] = await accounts(s)
      assert.equal(a?.openLines?.length, 1, `${kind}, ${String(again)}`)
      assert.deepEqual(a?.foreignDays, [{ day: '2025-06-09', count: 1, rest }], `${kind}, ${String(again)}`)
    }
    await read(s, second, 'juni.sta', kind, [...p.questions.flatMap((q) => (q.type === 'entry' ? [{ type: 'entry' as const, key: q.key, as: 'private' as const }] : [])), { type: 'line', key: line.key, separate: true }])
    const [done] = await accounts(s)
    assert.deepEqual([done?.openLines, done?.foreignDays], [undefined, [{ day: '2025-06-09', count: 1, rest }]], kind)
  })
})

test('#1387 der Eurobetrag eines Tagesberichts zählt erst, wenn Salden ihn bestätigen, in beiden Reihenfolgen', async () => {
  // Die Bank nennt den Betrag vor dem Entgelt, gebucht sind 44,71 €
  const rows = [RENT, { ...DOLLAR, cents: -4_471, details: '<AmtDtls><CntrValAmt><Amt Ccy="EUR">43.21</Amt></CntrValAmt></AmtDtls>' }, GAS]
  const files: [Buffer, string][] = [[camt(rows, { kind: '052' }), 'bericht.xml'], [camt(rows), 'juni.xml']]
  for (const order of [files, [...files].reverse()]) await withServer(async (s) => {
    for (const [file, name] of order) await read(s, file, name)
    assert.deepEqual(await booked(s), inEuro)
    assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1, rest: { ...JUNE, cents: -4_471 } }])
  })
})

test('#1387 ein ganzes Konto in fremder Währung bleibt draußen, mit verständlichem Satz; im ZIP stört es das Eurokonto nicht', async () => {
  const usd = camt([{ day: '2025-06-03', cents: 100 }], { ccy: 'USD' })
  const usdMt = mt940([':61:2506030603C1,00NTRFNONREF'], '1001,00', 'USD')
  await withServer(async (s) => {
    for (const [file, name] of [[usd, 'usd.xml'], [usdMt, 'usd.sta'], [zip({ 'a.xml': usd, 'b.sta': usdMt }), 'usd.zip']] as const) {
      const res = await send(s, 'import/plan', file, name)
      const { error } = await res.json() as { error: string }
      assert.equal(res.status, 400, name)
      assert.match(error, /^Das Konto wird in USD geführt\. Mietfuchs führt nur Euro und liest es nicht ein\. /, name)
      assert.equal(error.match(/Das Konto wird/g)?.length, 1, name)
    }
    assert.deepEqual(await accounts(s), [])
  })
  await withServer(async (s) => {
    const june = camt([RENT, DOLLAR, GAS])
    const p = await read(s, zip({ 'a.xml': june, 'b.xml': june, 'c.sta': usdMt }), 'alles.zip')
    assert.deepEqual(p.questions, [])
    assert.match(said(p), /Das Konto wird in USD geführt/)
    assert.equal(said(p).match(/50,00 USD/g)?.length, 1)
    assert.deepEqual(await booked(s), inEuro)
  })
})

// Derselbe Auszug auf zwei Seiten: Der Rest laut Salden gehört dann zu keiner Seite und bleibt unbekannt
const twoPages = (): Buffer => {
  const whole = camt([RENT, DOLLAR, GAS]).toString()
  const page = (n: number, drop: string, rows: RegExp) => Buffer.from(whole.replace('</Id>', `</Id><StmtPgntn><PgNb>${n}</PgNb><LastPgInd>${n === 2}</LastPgInd></StmtPgntn>`)
    .replace(new RegExp(`<Bal><Tp><CdOrPrtry><Cd>${drop}.*?</Bal>`), '').replace(/<Ntry>.*?<\/Ntry>/g, (m) => (rows.test(m) ? m : '')))
  return zip({ '1.xml': page(1, 'CLBD', /-0[39]</), '2.xml': page(2, 'OPBD', /-15</) })
}
test('#1387 zwei Seiten eines Auszugs, eine mit Dollar: beide Seiten werden gelesen', () => withServer(async (s) => {
  const p = await read(s, twoPages(), 'seiten.zip')
  assert.match(said(p), /Die übrigen Umsätze werden eingelesen\. .*50,00 USD/)
  // Ob außer dem Dollar eine Seite fehlt, zeigt nur der Betrag: Die Warnung bleibt und nennt ihn
  assert.match(said(p), /ergeben zusammen nicht seinen Endsaldo \(43,21 € zu viel\).*fremder Währung/)
  assert.deepEqual(await booked(s), inEuro)
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1 }])
}))

test('#1387 CSV: die Zeile mit Tag, Betrag und Währung genannt, am Konto gemerkt; nur Fremdwährung abgelehnt', () => withServer(async (s) => {
  const csv = (rows: readonly string[]) => Buffer.from(`Buchungstag;Wertstellung;Name;Verwendungszweck;Betrag;Währung;Auftragskonto\n${rows.map((r) => `${r};${OWN}`).join('\n')}\n`)
  const usd = '09.06.2025;09.06.2025;Hotel Beispiel;Reise;-50,00;USD'
  const p = await read(s, csv(['15.06.2025;15.06.2025;Gas Beispiel;Gas;-70,00;EUR', usd, '03.06.2025;03.06.2025;Erika Beispiel;Miete;850,00;EUR']), 'umsaetze.csv')
  assert.match(p.table?.notices.map((n) => n.text).join('\n') ?? '', /Zeile 3: Die übrigen Umsätze werden eingelesen\. Nicht eingelesen wird eine Buchung in fremder Währung, denn Mietfuchs führt nur Euro: Ausgang über 50,00 USD am 09\.06\.2025/)
  assert.deepEqual(await booked(s), inEuro)
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1 }])
  const again = await read(s, csv(['15.06.2025;15.06.2025;Gas Beispiel;Gas;-70,00;EUR', usd, '03.06.2025;03.06.2025;Erika Beispiel;Miete;850,00;EUR']), 'umsaetze.csv')
  assert.doesNotMatch(again.table?.notices.map((n) => n.text).join('\n') ?? '', /übrigen Umsätze/)
  const only = await (await send(s, 'import/plan', csv([usd]), 'usd.csv')).json() as BankImportPreview
  assert.match(only.table?.problem ?? '', /^Alle Umsätze der Datei sind in USD\. Mietfuchs führt nur Euro/)
}))

test('#1387 der Rest bleibt genannt, wenn der nächste Auszug am gemeinsamen Randtag bucht', () => withServer(async (s) => {
  await read(s, camt([RENT, DOLLAR], { to: '2025-06-15' }))
  await read(s, camt([{ ...GAS, cents: -4_321 }], { from: '2025-06-15', to: '2025-06-30', opening: 180_679 }), 'zweiter.xml')
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-09', count: 1, rest: { ...JUNE, toDate: '2025-06-15' } }])
}))

test('#1387 „Erledigt“: ein Hinweis je Tag über alle Dateien, bleibt beim erneuten Einlesen, lässt sich wieder öffnen und fällt mit dem Import', () => withServer(async (s) => {
  const done = (value: unknown, day = '2025-06-09', id = '') => accounts(s).then(([a]) => fetch(`${s.base}/api/bank/accounts/${id || a?.id}/foreign-days/${day}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: value }) }))
  const days = async () => (await accounts(s))[0]?.foreignDays
  const [report, june] = [camt([RENT, DOLLAR, GAS], { kind: '052' }), camt([RENT, DOLLAR, GAS])]
  await read(s, report, 'bericht.xml')
  assert.equal((await done(true)).status, 200)
  assert.deepEqual(await days(), [{ day: '2025-06-09', count: 1, done: true }])
  // Derselbe Tag aus dem Tagesauszug: ein Hinweis, jetzt mit Betrag, und erledigt bleibt erledigt
  for (const name of ['juni.xml', 'juni.xml', 'bericht.xml']) await read(s, name === 'juni.xml' ? june : report, name)
  assert.deepEqual(await days(), [{ day: '2025-06-09', count: 1, rest: JUNE, done: true }])
  assert.equal((await done(false)).status, 200)
  assert.deepEqual(await days(), [{ day: '2025-06-09', count: 1, rest: JUNE }])
  await done(true)
  // Eine Datei mit einer weiteren fremden Buchung an dem Tag meldet sich wieder
  await read(s, camt([RENT, DOLLAR, DOLLAR, GAS], { kind: '052', to: '2025-06-29' }), 'mehr.xml')
  assert.deepEqual((await days())?.map((d) => [d.count, d.done]), [[2, undefined]])
  const journal = await s.api<{ groups: { title: string }[] }>('/api/journal')
  assert.match(JSON.stringify(journal), /Hinweis zu fremder Währung erledigt/)
  assert.match(JSON.stringify(journal), /Hinweis zu fremder Währung wieder geöffnet/)
  assert.equal((await done('ja')).status, 400)
  assert.equal((await done(true, '2025-06-10')).status, 404)
  assert.equal((await done(true, '2025-06-09', 'gibt-es-nicht')).status, 404)
  for (const i of (await accounts(s))[0]?.imports ?? []) await s.api(`/api/bank/imports/${i.id}`, { method: 'DELETE' })
  assert.equal(await days(), undefined)
  await read(s, june)
  assert.deepEqual(await days(), [{ day: '2025-06-09', count: 1, rest: JUNE }])
}))

test('#1387 die fremde Buchung ist die einzige ihres Tages, am Ende der CSV-Datei oder am Tag des Berichts: Der Hinweis steht am Konto', () => withServer(async (s) => {
  const csv = (rows: readonly string[]) => Buffer.from(`Buchungstag;Wertstellung;Name;Verwendungszweck;Betrag;Währung;Auftragskonto\n${rows.map((r) => `${r};${OWN}`).join('\n')}\n`)
  await read(s, csv(['20.06.2025;20.06.2025;Hotel Beispiel;Reise;-50,00;USD', '15.06.2025;15.06.2025;Gas Beispiel;Gas;-70,00;EUR', '03.06.2025;03.06.2025;Erika Beispiel;Miete;850,00;EUR']), 'umsaetze.csv')
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-20', count: 1 }])
  await read(s, camt([RENT, GAS, { ...DOLLAR, day: '2025-07-01' }], { kind: '052', to: '2025-07-01' }), 'bericht.xml')
  assert.deepEqual((await accounts(s))[0]?.foreignDays, [{ day: '2025-06-20', count: 1 }, { day: '2025-07-01', count: 1 }])
}))

test('#1387 ein weiterer Auszug überlappt den mit der fremden Buchung: nach „Erledigt“ ist das Konto lückenlos', async () => {
  const july: Row = { day: '2025-07-02', cents: 85_000 }
  const [first, second] = [camt([RENT, DOLLAR, GAS]), camt([GAS, july], { from: '2025-06-12', to: '2025-07-05', opening: 180_679 })]
  for (const files of [[first, second], [second, first]]) await withServer(async (s) => {
    const previews = [await read(s, files[0] ?? first, 'a.xml'), await read(s, files[1] ?? second, 'b.xml')]
    // Die Meldung nach dem Einlesen nennt die Buchung nur bei der Datei, die sie gebracht hat
    assert.deepEqual(previews.map((p) => p.summary.foreign), files[0] === first ? [1, undefined] : [undefined, 1])
    const [a] = await accounts(s)
    const whole = { from: '2025-06-01', to: '2025-07-05' }
    assert.deepEqual([a?.coverage, a?.foreignDays], [whole, [{ day: '2025-06-09', count: 1, rest: JUNE }]])
    await s.api(`/api/bank/accounts/${a?.id}/foreign-days/2025-06-09`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
    const [b] = await accounts(s)
    assert.deepEqual([b?.coverage, b?.foreignDays?.[0]?.done], [whole, true])
  })
})

test('#1387 der Import, der die Umsätze brachte, wird zurückgenommen: der erledigte Hinweis ist wieder offen', () => withServer(async (s) => {
  const lines = [':61:2506030603C850,00NTRFNONREF', ':86:166?00GUTSCHRIFT?20Miete', ':61:2506090609D43,21NMSCNONREF', ':86:005?00LASTSCHRIFT?20Hotel', ':61:2506150615D70,00NDDTNONREF', ':86:005?00LASTSCHRIFT?20Gas']
  await read(s, mt940(lines, '1736,79'), 'juni.sta')
  assert.equal((await booked(s)).length, 3)
  const june = camt([RENT, DOLLAR, GAS])
  // Hat der Auszug schon alle Umsätze, bringt er nur den Hinweis; je nach Text fragt er nach, ob es dieselben sind
  const { questions } = await (await send(s, 'import/plan', june, 'juni.xml')).json() as BankImportPreview
  await read(s, june, 'juni.xml', 'rental', questions.flatMap((q): BankImportDecision[] => (q.type === 'line' ? [{ type: 'line', key: q.key, separate: false }] : [])))
  assert.equal((await booked(s)).length, 3)
  const [a] = await accounts(s)
  const put = await fetch(`${s.base}/api/bank/accounts/${a?.id}/foreign-days/2025-06-09`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
  assert.equal(put.status, 200)
  assert.deepEqual((await accounts(s))[0]?.coverage, { from: '2025-06-01', to: '2025-06-30' })
  await s.api(`/api/bank/imports/${a?.imports.find((i) => i.fileName === 'juni.sta')?.id}`, { method: 'DELETE' })
  const [b] = await accounts(s)
  assert.equal((await booked(s)).length, 0)
  assert.deepEqual(b?.foreignDays, [{ day: '2025-06-09', count: 1, rest: JUNE }])
  // Rückgängig im Verlauf bringt Umsätze und „Erledigt“ zusammen zurück
  await revert(s, (await newest(s)).id)
  const [back] = await accounts(s)
  assert.deepEqual([(await booked(s)).length, back?.foreignDays?.[0]?.done, back?.coverage], [3, true, { from: '2025-06-01', to: '2025-06-30' }])
  await revert(s, (await newest(s)).id)
  assert.equal((await booked(s)).length, 0)
  // Noch einmal eingelesen, bringt der andere Auszug die Umsätze
  await read(s, june, 'juni.xml')
  const [c] = await accounts(s)
  assert.deepEqual([await booked(s), c?.coverage], [inEuro, { from: '2025-06-01', to: '2025-06-30' }])
}))

// Ein Auszug merkt sich, welche Tage er ausließ, weil ein anderer Import sie schon gebracht hatte. Geht der, fehlen sie
const byName = async (s: Server, fileName: string): Promise<string> => (await accounts(s))[0]?.imports.find((i) => i.fileName === fileName)?.id ?? assert.fail(fileName)
const remove = async (s: Server, fileName: string): Promise<void> => { await s.api(`/api/bank/imports/${await byName(s, fileName)}`, { method: 'DELETE' }) }
const lostOf = async (s: Server): Promise<unknown> => { const c = (await accounts(s))[0]?.coverage; return c && 'lost' in c ? c.lost : c }

test('#1387 Rücknahme: Tage, die nur der zurückgenommene Import brachte, fehlen am Konto; erneut eingelesen oder rückgängig sind sie wieder da', async () => {
  for (const kind of ['rental', 'mixed'] as const) await withServer(async (s) => {
    // Auf dem Mischkonto fragt die Vorschau nach jedem Eingang; als privat bleibt nur die Tagessumme
    const take = async (file: Buffer, name: string): Promise<void> => {
      const { questions } = await (await send(s, 'import/plan', file, name, kind === 'rental')).json() as BankImportPreview
      await read(s, file, name, kind, questions.flatMap((q): BankImportDecision[] => (q.type === 'entry' ? [{ type: 'entry', key: q.key, as: 'private' }] : [])))
    }
    const whole = { from: '2025-06-01', to: '2025-07-31' }
    const june = camt([RENT, GAS, { day: '2025-06-20', cents: -900 }])
    await take(camt([RENT, GAS], { to: '2025-06-15' }), 'halb.xml')
    await take(june, 'juni.xml')
    await take(camt([{ day: '2025-07-02', cents: -500 }], { from: '2025-07-01', to: '2025-07-31', opening: 177_100 }), 'juli.xml')
    assert.deepEqual(await lostOf(s), whole)
    await remove(s, 'halb.xml')
    const lost = { days: ['2025-06-03', '2025-06-15'], fileName: 'juni.xml' }
    assert.deepEqual(await lostOf(s), lost, kind)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await lostOf(s), whole)
    await revert(s, (await newest(s)).id)
    assert.deepEqual(await lostOf(s), lost)
    await take(june, 'juni.xml')
    assert.deepEqual(await lostOf(s), whole)
    // Ein unbeteiligter Import ändert nichts
    await remove(s, 'juli.xml')
    assert.deepEqual(await lostOf(s), { from: '2025-06-01', to: '2025-06-30' })
  })
})

test('#1403 Rücknahme neben Nachgebuchtem', () => withServer(async (s) => {
  await read(s, camt([RENT, GAS], { to: '2025-06-15' }), 'halb.xml')
  await read(s, camt([{ day: '2025-05-30', cents: -900 }, RENT, GAS]), 'juni.xml')
  await remove(s, 'halb.xml')
  assert.deepEqual(await lostOf(s), { days: ['2025-06-03', '2025-06-15'], fileName: 'juni.xml' })
}))

test('#1403 Rücknahme neben einer fremden Buchung ohne bekannten Betrag, der Hinweis ist erledigt', () => withServer(async (s) => {
  await read(s, camt([RENT], { to: '2025-06-05' }), 'anfang.xml')
  // Zwei Auszüge über denselben Zeitraum werden ein Import; der Rest gehört dann zu keinem von beiden
  await read(s, zip({ '1.xml': camt([RENT, DOLLAR]), '2.xml': camt([GAS], { opening: 180_679 }) }), 'juni.zip')
  const [a] = await accounts(s)
  assert.deepEqual(a?.foreignDays, [{ day: '2025-06-09', count: 1 }])
  await fetch(`${s.base}/api/bank/accounts/${a?.id}/foreign-days/2025-06-09`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
  assert.deepEqual(await lostOf(s), { from: '2025-06-01', to: '2025-06-30' })
  await remove(s, 'anfang.xml')
  assert.deepEqual(await lostOf(s), { days: ['2025-06-03'], fileName: 'juni.zip' })
}))
