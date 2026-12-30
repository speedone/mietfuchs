// Durchlaufprobe P3 (#1341): Was die Bank gebucht hat, steht genau einmal da, und die Auszüge schließen aneinander an
// oder die Lücke ist genannt. Über die echten Routen: zufällige Buchungen eines Kontos, in zufällige Auszüge geschnitten
// (überlappend, doppelt, in beliebiger Reihenfolge, einzeln oder als ZIP, mit ausgelassenem Auszug), eingelesen wie vom
// Vermieter. Die Wahrheit kennt nur der Test; die Probe (testing/durchlauf/passThrough.ts) liest nur, was der Server zeigt.
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import { eq } from 'drizzle-orm'
import type { BankAccountInfo } from '../../shared/types.ts'
import { bankDays, bankImports, bankTransactions } from '../src/db/schema.ts'
import { besideServer, startServerIn, type Server } from '../testing/api.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { onceProbe, statementProbe, type Booked, type NamedGap, type StatementFile } from '../testing/durchlauf/passThrough.ts'

// Ein fester Tag (#1257): Die Daten nennen feste Jahre, und der Server soll sie an jedem Tag gleich lesen.
const fixedServer = (): Promise<Server> => startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-durchlauf-')), { NKA_TEST_TODAY: '2026-02-01' })

const OWN = 'DE89370400440532013000'
const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 5)
type Entry = { bookingDate: string; amountCents: number; purpose: string }
const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const amount = (cents: number): string => (Math.abs(cents) / 100).toFixed(2)
const side = (cents: number): string => (cents < 0 ? 'DBIT' : 'CRDT')

// Ein camt.053 über `from` bis `to` aus den wahren Buchungen, mit Anfangs- und Endsaldo.
function statement(truth: readonly Entry[], start: number, from: string, to: string): Buffer {
  const opening = start + truth.filter((e) => e.bookingDate < from).reduce((a, e) => a + e.amountCents, 0)
  const entries = truth.filter((e) => e.bookingDate >= from && e.bookingDate <= to)
  const balance = (code: string, cents: number, day: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${amount(cents)}</Amt><CdtDbtInd>${side(cents)}</CdtDbtInd><Dt><Dt>${day}</Dt></Dt></Bal>`
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Id>053-${from}-${to}</Id>
<CreDtTm>${to}T18:00:00+02:00</CreDtTm><FrToDt><FrDtTm>${from}T00:00:00+02:00</FrDtTm><ToDtTm>${to}T23:59:59+02:00</ToDtTm></FrToDt><Acct><Id><IBAN>${OWN}</IBAN></Id></Acct>
${balance('OPBD', opening, from)}${balance('CLBD', opening + entries.reduce((a, e) => a + e.amountCents, 0), to)}
${entries.map((e) => `<Ntry><Amt Ccy="EUR">${amount(e.amountCents)}</Amt><CdtDbtInd>${side(e.amountCents)}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${e.bookingDate}</Dt></BookgDt><NtryDtls><TxDtls><RmtInf><Ustrd>${e.purpose}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`).join('')}</Stmt></BkToCstmrStmt></Document>`)
}
const zip = (files: readonly Buffer[]): Buffer => {
  const archive = new AdmZip()
  files.forEach((f, i) => archive.addFile(`${i}.xml`, f))
  return archive.toBuffer()
}
async function read(s: Server, file: Buffer, name: string): Promise<number> {
  const send = (route: string, token?: string) => {
    const body = new FormData()
    body.append('statement', new Blob([file]), name)
    body.append('decisions', JSON.stringify([{ type: 'account', iban: OWN, accept: true, rental: true }]))
    if (token) body.append('token', token)
    return fetch(`${s.base}/api/bank/${route}`, { method: 'POST', body })
  }
  const planned = await send('import/plan')
  if (planned.status !== 200) return planned.status
  const { token } = await planned.json() as { token: string }
  return (await send('import', token)).status
}
type Shown = { files: StatementFile[]; booked: (Booked & { purpose: string })[]; said: { covered?: { from: string; to: string }; gap?: NamedGap } }
async function shown(s: Server): Promise<Shown> {
  const account = (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
  const booked = (await s.api<{ bookingDate: string; amountCents: number; purpose: string }[]>('/api/bank/transactions')).map((t) => ({ bookingDate: t.bookingDate, amountCents: t.amountCents, purpose: t.purpose }))
  // Die Salden je Auszug nennt die Route nicht; sie stehen am gespeicherten Import.
  const { db, close } = await besideServer(s.dataDir)
  let files: StatementFile[]
  try {
    files = (await db.select().from(bankImports)).map((i) => ({ id: i.id, fromDate: i.fromDate, toDate: i.toDate, openingBalanceCents: i.openingBalanceCents, closingBalanceCents: i.closingBalanceCents, format: i.format }))
  } finally { close() }
  assert.deepEqual(files.map((f) => f.id).sort(), account.imports.map((i) => i.id).sort(), 'die Route nennt jeden gespeicherten Auszug')
  const c = account.coverage
  // Geht ein Auszug nicht auf (#1384), ist das Konto weder lückenlos noch hat es eine Lücke; die Probe sieht es an den Salden
  return { files, booked, said: c === null || 'unbalanced' in c || 'lost' in c ? {} : 'from' in c ? { covered: c } : { gap: c } }
}

type World = { truth: Entry[]; start: number; slices: { from: string; to: string }[]; left: { from: string; to: string } | null }
function world(seed: number): World {
  const rnd = makeRng(seed * 7_919 + 3)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  // Sommerzeit: Die Auszüge nennen ihre Tage mit +02:00
  const first = `2025-0${int(4, 6)}-${String(int(1, 28)).padStart(2, '0')}`
  const days = int(40, 110)
  const truth: Entry[] = []
  for (let d = 0; d < days; d++) {
    // Tage ohne Umsatz, Tage mit mehreren, gleiche Beträge am selben Tag (zwei Mieter zahlen dasselbe)
    const n = rnd() < 0.45 ? 0 : int(1, 3)
    for (let k = 0; k < n; k++) truth.push({ bookingDate: addDays(first, d), amountCents: rnd() < 0.2 ? 85_000 : (rnd() < 0.35 ? -1 : 1) * int(1, 250_000), purpose: `Umsatz ${d}-${k}` })
  }
  // Auszüge, die zusammen jeden Tag decken; ein Schnitt je sieben bis dreißig Tage
  const slices: World['slices'] = []
  for (let at = 0; at < days;) { const len = int(7, 30); slices.push({ from: addDays(first, at), to: addDays(first, Math.min(days, at + len) - 1) }); at += len }
  // In jedem zweiten Bestand fehlt ein Auszug aus der Mitte
  const hole = seed % 2 === 0 && slices.length >= 3 ? int(1, slices.length - 2) : -1
  const left = hole < 0 ? null : slices.splice(hole, 1)[0] ?? null
  // Dazu Auszüge, die andere überlappen oder ganz enthalten (Monatsauszug neben Wochenauszügen), nie über die Lücke hinweg
  for (let k = int(1, 3); k > 0; k--) {
    const a = slices[int(0, slices.length - 1)]
    if (!a) continue
    const b = slices.find((x) => x.from === addDays(a.to, 1))
    slices.push({ from: addDays(a.from, int(0, 3)), to: b && rnd() < 0.6 ? addDays(b.from, int(0, 5) > 4 ? 0 : Math.min(int(0, 6), Math.round((Date.parse(b.to) - Date.parse(b.from)) / 86_400_000))) : a.to })
  }
  for (let k = slices.length - 1; k > 0; k--) { const j = int(0, k); const t = slices[k]; const u = slices[j]; if (t && u) { slices[k] = u; slices[j] = t } }
  return { truth, start: int(1_000_000, 5_000_000), slices, left }
}

test('P3: zufällige Auszüge eines Kontos, überlappend, doppelt, als ZIP, mit ausgelassenem Auszug', async () => {
  let gaps = 0
  let whole = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const w = world(seed)
    const at = `Startwert ${seed}`
    const s = await fixedServer()
    try {
      const files = w.slices.map((x) => statement(w.truth, w.start, x.from, x.to))
      // Die erste Hälfte einzeln (eine Datei zweimal), der Rest als ein ZIP
      const half = Math.ceil(files.length / 2)
      for (const [k, f] of files.slice(0, half).entries()) assert.equal(await read(s, f, `auszug-${k}.xml`), 200, `${at}: Auszug ${k}`)
      const again = files[0]
      if (again) await read(s, again, 'noch-einmal.xml')
      if (files.length > half) assert.equal(await read(s, zip(files.slice(half)), 'rest.zip'), 200, `${at}: ZIP`)
      const now = await shown(s)
      // Die Wahrheit: jeder Umsatz an einem Tag, den ein eingelesener Auszug deckt
      const covered = (day: string): boolean => w.slices.some((x) => x.from <= day && day <= x.to)
      assert.deepEqual(onceProbe(w.truth.filter((e) => covered(e.bookingDate)), now.booked), [], `${at}: jeder Umsatz genau einmal`)
      assert.deepEqual(statementProbe(now.files, now.booked, now.said), [], at)
      if (w.left) {
        gaps++
        // Die ausgelassenen Tage sind als Lücke genannt, und zwar genau dort
        assert.ok(now.said.gap, `${at}: Auszug ${w.left.from} bis ${w.left.to} fehlt, das Konto nennt keine Lücke (${JSON.stringify(now.said)})`)
        assert.ok(now.said.gap.gapAfter < w.left.from && now.said.gap.gapBefore > w.left.to, `${at}: Lücke ${JSON.stringify(now.said.gap)} liegt nicht um ${w.left.from} bis ${w.left.to}`)
      } else {
        whole++
        const all = w.slices.map((x) => x.from).sort()[0]
        const end = w.slices.map((x) => x.to).sort().at(-1)
        assert.deepEqual(now.said.covered, { from: all, to: end }, `${at}: lückenlos über alle Auszüge, ${JSON.stringify([now.said, w.slices])}`)
      }
    } finally { await s.stop() }
  }
  assert.ok(TO - FROM < 3 || (gaps > 0 && whole > 0), 'beide Arten kommen vor')
})

// Wie 0.29.0 es schrieb (#1324): Ein Tag, den zwei Auszüge eines ZIP nennen, stand mit den Umsätzen beider da. Jede Summe
// je Tag ging auf, deshalb fiel es keiner Prüfung auf; die Probe über den Saldo sieht es.
test('P3 schlägt an: der doppelte Umsatz aus #1324, ein fehlender Umsatz und eine verschwiegene Lücke', async () => {
  const truth: Entry[] = [['2025-06-02', 100], ['2025-06-03', 85_000], ['2025-06-04', 700], ['2025-06-20', 900]].map(([d, c], k) => ({ bookingDate: String(d), amountCents: Number(c), purpose: `Umsatz ${k}` }))
  const s = await fixedServer()
  try {
    assert.equal(await read(s, zip([statement(truth, 0, '2025-06-03', '2025-06-03'), statement(truth, 0, '2025-06-01', '2025-06-30')]), 'auszuege.zip'), 200)
    const clean = await shown(s)
    assert.deepEqual([statementProbe(clean.files, clean.booked, clean.said), onceProbe(truth, clean.booked)], [[], []])
    const { db, close } = await besideServer(s.dataDir)
    try {
      const [rent] = await db.select().from(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-03'))
      if (!rent) assert.fail('keine Miete')
      await db.insert(bankTransactions).values({ ...rent, id: 'doppelt' })
      await db.update(bankDays).set({ entryCount: 2, creditCents: 170_000 }).where(eq(bankDays.date, '2025-06-03'))
      await db.update(bankImports).set({ fingerprintVersion: 1 })
    } finally { close() }
    const doubled = await shown(s)
    assert.match(statementProbe(doubled.files, doubled.booked, doubled.said).join('\n'), /Auszug 2025-06-01 bis 2025-06-30: Anfangssaldo 0\.00 € plus Umsätze 1717\.00 € ist nicht der Endsaldo 867\.00 €/)
    assert.deepEqual(onceProbe(truth, doubled.booked), ['Umsatz 2025-06-03 85000 Umsatz 1: 1-mal gebucht, 2-mal gespeichert'])
    // Ein Umsatz fehlt, und zwei Auszüge schließen nicht an, ohne dass es jemand sagt
    const less = clean.booked.filter((b) => b.bookingDate !== '2025-06-20')
    assert.match(statementProbe(clean.files, less, clean.said).join('\n'), /ist nicht der Endsaldo/)
    const two: StatementFile[] = [
      { id: 'a', fromDate: '2025-06-01', toDate: '2025-06-10', openingBalanceCents: 0, closingBalanceCents: 85_800, format: 'camt.053' },
      { id: 'b', fromDate: '2025-06-18', toDate: '2025-06-30', openingBalanceCents: 85_800, closingBalanceCents: 86_700, format: 'camt.053' },
    ]
    assert.deepEqual(statementProbe(two, clean.booked, { covered: { from: '2025-06-01', to: '2025-06-30' } }), ['Zwischen 2025-06-10 und 2025-06-18 fehlt ein Auszug, und die Lücke ist nicht genannt'])
    assert.deepEqual(statementProbe(two, clean.booked, { gap: { gapAfter: '2025-06-10', gapBefore: '2025-06-18' } }), [])
    // Wie vor #1383: eine Lücke, deren Ende vor ihrem Anfang liegt
    assert.deepEqual(statementProbe([], [], { gap: { gapAfter: '2025-06-10', gapBefore: '2025-06-08' } }), ['Lücke „nach dem 2025-06-10, vor dem 2025-06-08“: Das Ende liegt vor dem Anfang'])
    // Anfangssaldo passt nicht zum Endsaldo des vorigen
    assert.match(statementProbe([two[0] ?? assert.fail(), { ...(two[1] ?? assert.fail()), fromDate: '2025-06-11', openingBalanceCents: 85_900, closingBalanceCents: 86_800 }], clean.booked).join('\n'), /Saldo am Morgen des 2025-06-11: 858\.00 € laut Auszug .*, 859\.00 € laut Auszug/)
  } finally { await s.stop() }
})

// Aus dieser Probe gefunden und behoben (#1383): Zwei Auszüge, die sich nur teilweise überlappen, decken zusammen jeden Tag,
// und ihre Salden passen. Vorher verglich `coverageOf` den Endsaldo des früheren mit dem Anfangssaldo des späteren, der
// einige Tage davor liegt, und meldete eine Lücke „nach dem 10.06., vor dem 08.06.“.
test('P3 (#1383): zwei teilweise überlappende Auszüge gelten als lückenlos; passen die Salden nicht zu den Umsätzen, nennt das Konto die Tage, und der genannte Weg behebt es', async () => {
  const truth: Entry[] = [['2025-06-02', 100], ['2025-06-09', 85_000], ['2025-06-15', 700]].map(([d, c], k) => ({ bookingDate: String(d), amountCents: Number(c), purpose: `Umsatz ${k}` }))
  const files = { 'a.xml': statement(truth, 0, '2025-06-01', '2025-06-10'), 'b.xml': statement(truth, 0, '2025-06-08', '2025-06-20') }
  const whole = { covered: { from: '2025-06-01', to: '2025-06-20' } }
  const gap = { gap: { gapAfter: '2025-06-08', gapBefore: '2025-06-10', overlapping: true as const } }
  for (const fault of ['Umsatz fehlt', 'Umsatz doppelt'] as const) {
    const s = await fixedServer()
    try {
      for (const [name, file] of Object.entries(files)) assert.equal(await read(s, file, name), 200)
      const now = await shown(s)
      assert.deepEqual([onceProbe(truth, now.booked), statementProbe(now.files, now.booked, now.said), now.said], [[], [], whole])
      const { db, close } = await besideServer(s.dataDir)
      try {
        if (fault === 'Umsatz fehlt') {
          await db.delete(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-09'))
          await db.delete(bankDays).where(eq(bankDays.date, '2025-06-09'))
        } else {
          // Wie 0.29.0 es schrieb (#1324)
          const [rent] = await db.select().from(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-09'))
          await db.insert(bankTransactions).values({ ...(rent ?? assert.fail('kein Umsatz')), id: 'doppelt' })
          await db.update(bankDays).set({ entryCount: 2, creditCents: 170_000 }).where(eq(bankDays.date, '2025-06-09'))
          await db.update(bankImports).set({ fingerprintVersion: 1 })
        }
      } finally { close() }
      // #1555: Fehlt der Umsatz eines Tages, den der zweite Auszug nur bestätigt hatte, nennt das Konto den Tag und die Datei,
      // keine Lücke zwischen den beiden Auszügen. So sieht der Bestand auch nach der Rücknahme des Imports aus, der ihn brachte.
      if (fault === 'Umsatz fehlt') assert.deepEqual((await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0]?.coverage, { lost: { days: ['2025-06-09'], fileName: 'b.xml' } })
      else assert.deepEqual((await shown(s)).said, gap, fault)
      if (fault === 'Umsatz fehlt') {
        // Der Weg aus dem Satz der Karte: ein Auszug, der die Tage ganz enthält
        assert.equal(await read(s, statement(truth, 0, '2025-06-01', '2025-06-20'), 'monat.xml'), 200)
      } else {
        // Einen doppelten Umsatz nennt das Konto eigens (#1324), mit dem Import, der zurückzunehmen und neu einzulesen ist
        const account = (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
        const named = account.duplicates?.[0] ?? assert.fail(`der doppelte Umsatz ist nicht genannt: ${JSON.stringify(account).slice(0, 400)}`)
        assert.equal((await fetch(`${s.base}/api/bank/imports/${named.importId}`, { method: 'DELETE' })).status, 200)
        assert.equal(await read(s, files[named.fileName === 'a.xml' ? 'a.xml' : 'b.xml'], named.fileName), 200)
      }
      const healed = await shown(s)
      assert.deepEqual(healed.said, whole, `${fault}: der Hinweis ist weg`)
      assert.deepEqual(onceProbe(truth, healed.booked), [], `${fault}: jeder Umsatz wieder genau einmal`)
      assert.deepEqual(statementProbe(healed.files, healed.booked, healed.said), [], fault)
    } finally { await s.stop() }
  }
})

// #1384: Ein Auszug, dessen Anfangssaldo und eingelesene Umsätze nicht den Endsaldo ergeben, macht das Konto nicht „lückenlos“.
// Über die Routen, mit dem Weg, den der Satz der Karte nennt: noch einmal einlesen, sonst zurücknehmen und neu einlesen. Hier ist
// nichts gebucht; dass der Weg mit gebuchten Zahlungen keine kostet, hält api-kontoauszug-zuordnung.test.ts fest.
test('P3 (#1384): fehlt in einem Auszug ein Umsatz oder steht einer doppelt da, nennt das Konto Zeitraum und Differenz, und der genannte Weg behebt es', async () => {
  const truth: Entry[] = [['2025-06-02', 100], ['2025-06-09', 85_000], ['2025-06-15', 700]].map(([d, c], k) => ({ bookingDate: String(d), amountCents: Number(c), purpose: `Umsatz ${k}` }))
  const month = statement(truth, 0, '2025-06-01', '2025-06-30')
  const whole = { covered: { from: '2025-06-01', to: '2025-06-30' } }
  const said = async (s: Server) => (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0]?.coverage ?? assert.fail('keine Aussage')
  for (const fault of ['Umsatz fehlt', 'Umsatz doppelt'] as const) {
    const s = await fixedServer()
    try {
      assert.equal(await read(s, month, 'juni.xml'), 200)
      assert.deepEqual((await shown(s)).said, whole)
      const { db, close } = await besideServer(s.dataDir)
      try {
        if (fault === 'Umsatz fehlt') {
          await db.delete(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-09'))
          await db.delete(bankDays).where(eq(bankDays.date, '2025-06-09'))
        } else {
          // Ein doppelter Umsatz in einem Bestand von heute; für die aus 0.29.0 gibt es die eigene Meldung (#1324)
          const [rent] = await db.select().from(bankTransactions).where(eq(bankTransactions.bookingDate, '2025-06-09'))
          await db.insert(bankTransactions).values({ ...(rent ?? assert.fail('kein Umsatz')), id: 'doppelt' })
          await db.update(bankDays).set({ entryCount: 2, creditCents: 170_000 }).where(eq(bankDays.date, '2025-06-09'))
        }
      } finally { close() }
      const difference = fault === 'Umsatz fehlt' ? -85_000 : 85_000
      // Anhaltspunkt nur beim doppelten: Der fehlende steht ja nicht da
      const candidate = fault === 'Umsatz fehlt' ? {} : { candidate: { bookingDate: '2025-06-09', count: 2 } }
      assert.deepEqual(await said(s), { unbalanced: { fromDate: '2025-06-01', toDate: '2025-06-30', fileName: 'juni.xml', differenceCents: difference, ...candidate }, chain: whole.covered }, fault)
      // Erster Schritt des Satzes: die Datei noch einmal einlesen
      await read(s, month, 'juni.xml')
      if (fault === 'Umsatz doppelt') {
        assert.ok('unbalanced' in await said(s), 'noch einmal einlesen nimmt keinen Umsatz weg')
        // Zweiter Schritt: zurücknehmen und neu einlesen
        const account = (await s.api<BankAccountInfo[]>('/api/bank/accounts'))[0] ?? assert.fail('kein Konto')
        for (const i of account.imports) assert.equal((await fetch(`${s.base}/api/bank/imports/${i.id}`, { method: 'DELETE' })).status, 200)
        assert.equal(await read(s, month, 'juni.xml'), 200)
      }
      const healed = await shown(s)
      assert.deepEqual(healed.said, whole, `${fault}: der Hinweis ist weg`)
      assert.deepEqual(onceProbe(truth, healed.booked), [], `${fault}: jeder Umsatz genau einmal`)
    } finally { await s.stop() }
  }
})

// Nachzug zu #1384: ein Konto in Euro mit einem Umsatz in fremder Währung. Nennt die Bank den Eurobetrag an der Buchung und
// den Dollarbetrag nur als Auftrag, zählt der Eurobetrag, und der Auszug geht auf. Steht die Buchung selbst in Dollar da, fehlt
// nur sie, und das Konto nennt ihren Tag (#1387) statt eines Fehlbetrags.
test('P3 (#1384): ein Umsatz in fremder Währung ergibt keinen Fehlbetrag', async () => {
  const truth: Entry[] = [['2025-06-02', 100], ['2025-06-09', -4_321], ['2025-06-15', 700]].map(([d, c], k) => ({ bookingDate: String(d), amountCents: Number(c), purpose: `Umsatz ${k}` }))
  const month = statement(truth, 50_000, '2025-06-01', '2025-06-30').toString('utf8')
  const euro = '<Ntry><Amt Ccy="EUR">43.21</Amt>'
  assert.ok(month.includes(euro))
  const ordered = month.replace('<NtryDtls><TxDtls><RmtInf><Ustrd>Umsatz 1', '<NtryDtls><TxDtls><AmtDtls><InstdAmt><Amt Ccy="USD">50.00</Amt></InstdAmt><TxAmt><Amt Ccy="EUR">43.21</Amt><CcyXchg><SrcCcy>USD</SrcCcy><TrgtCcy>EUR</TrgtCcy><XchgRate>0.8642</XchgRate></CcyXchg></TxAmt></AmtDtls><RmtInf><Ustrd>Umsatz 1')
  assert.notEqual(ordered, month)
  const s = await fixedServer()
  try {
    assert.equal(await read(s, Buffer.from(ordered), 'juni.xml'), 200)
    const got = await shown(s)
    assert.deepEqual(got.said, { covered: { from: '2025-06-01', to: '2025-06-30' } })
    assert.deepEqual(onceProbe(truth, got.booked), [], 'der Eurobetrag steht genau einmal da')
  } finally { await s.stop() }
  const t = await fixedServer()
  try {
    await read(t, Buffer.from(month.replace(euro, '<Ntry><Amt Ccy="USD">50.00</Amt>')), 'juni.xml')
    const [account] = await t.api<BankAccountInfo[]>('/api/bank/accounts')
    assert.deepEqual([account?.coverage, account?.foreignDays], [{ from: '2025-06-01', to: '2025-06-30' }, [{ day: '2025-06-09', count: 1, rest: { fromDate: '2025-06-01', toDate: '2025-06-30', cents: -4_321 } }]])
    assert.deepEqual(onceProbe(truth.filter((e) => e.amountCents !== -4_321), (await shown(t)).booked), [], 'die Umsätze in Euro stehen genau einmal da')
  } finally { await t.stop() }
})
