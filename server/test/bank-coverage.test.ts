// „Konto lückenlos eingelesen“ (#188): coverageOf über die Importe eines Kontos, dazu die Erkennung eines Auszugs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { addIsoDays, candidateOf, coverageOf, foreignDaysOf, openDaysOf } from '../src/bank/coverage.ts'
import { looksLikeBankFile } from '../src/bank/read.ts'
import { readMt940 } from '../src/bank/mt940.ts'
import type { BankDay, BankImport } from '../src/bank/model.ts'

const imp = (fromDate: string, toDate: string, opening: number | null, closing: number | null): BankImport => ({
  id: `${fromDate}`, accountId: 'a', fileSha256: fromDate, fileName: 'x.xml', format: 'camt.053', statementId: null,
  fromDate, toDate, openingBalanceCents: opening, closingBalanceCents: closing, importedAt: '2025-07-01T00:00:00Z', skippedDays: null, fingerprintVersion: 1,
})

test('coverageOf: anschließende Auszüge ergeben einen Zeitraum', () => {
  assert.deepEqual(coverageOf([imp('2025-02-01', '2025-02-28', 500, 700), imp('2025-01-01', '2025-01-31', 100, 500), imp('2025-03-01', '2025-03-31', 700, 900)]), { from: '2025-01-01', to: '2025-03-31' })
  assert.deepEqual(coverageOf([imp('2025-01-01', '2025-01-31', 100, 500)]), { from: '2025-01-01', to: '2025-01-31' })
})

test('coverageOf: ein fehlender Tag ist eine Lücke, die jüngste zählt', () => {
  assert.deepEqual(coverageOf([imp('2025-01-01', '2025-01-31', 100, 500), imp('2025-02-02', '2025-02-28', 500, 700)]), { gapAfter: '2025-01-31', gapBefore: '2025-02-02' })
})

test('coverageOf: Salden, die nicht anschließen, sind eine Lücke', () => {
  assert.deepEqual(coverageOf([imp('2025-01-01', '2025-01-31', 100, 500), imp('2025-02-01', '2025-02-28', 501, 700)]), { gapAfter: '2025-01-31', gapBefore: '2025-02-01' })
})

test('coverageOf: MT940 schließt an, gleich ob die Bank :60F: auf den Vortag oder den ersten Tag datiert (#644, Durchsicht)', () => {
  const chain = (...statements: string[][]) => coverageOf(readMt940(statements.flatMap((s) => [':20:STARTUMSE', ':25:DE00123456789012345678', ...s, '-']).join('\n')).statements.map((s) => {
    if (!s.fromDate || !s.toDate) assert.fail('Zeitraum erwartet')
    return imp(s.fromDate, s.toDate, s.openingBalanceCents, s.closingBalanceCents)
  }))
  // :60F: auf den Vortag (28.02.)
  assert.deepEqual(chain([':60F:C250131EUR0,00', ':61:2502030203C1,00NTRFNONREF', ':62F:C250228EUR1,00'], [':60F:C250228EUR1,00', ':61:2503030303C1,00NTRFNONREF', ':62F:C250310EUR2,00']),
    { from: '2025-01-31', to: '2025-03-10' })
  // :60F: auf den ersten Tag des Auszugs (01.03.), an dem nichts gebucht ist
  assert.deepEqual(chain([':60F:C250201EUR0,00', ':61:2502030203C1,00NTRFNONREF', ':62F:C250228EUR1,00'], [':60F:C250301EUR1,00', ':61:2503030303C1,00NTRFNONREF', ':62F:C250310EUR2,00']),
    { from: '2025-02-01', to: '2025-03-10' })
})

test('coverageOf: ohne Salden ist nichts zu sagen', () => {
  assert.equal(coverageOf([imp('2025-01-01', '2025-01-31', null, null)]), null)
  assert.equal(coverageOf([]), null)
})

const fixtures = path.join(import.meta.dirname, 'fixtures')
const filesIn = (dir: string): string[] => fs.readdirSync(path.join(fixtures, dir)).map((f) => path.join(fixtures, dir, f))

test('looksLikeBankFile: erkennt camt, MT940 und ein ZIP damit, nicht PDF, XRechnung oder ein ZIP mit PDFs', () => {
  for (const file of [...filesIn('camt'), ...filesIn('mt940')]) assert.equal(looksLikeBankFile(fs.readFileSync(file), path.basename(file)), true, file)
  const zip = new AdmZip()
  zip.addFile('2025/auszug.xml', fs.readFileSync(filesIn('camt')[0] ?? ''))
  assert.equal(looksLikeBankFile(zip.toBuffer(), 'auszuege.zip'), true)
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n')
  assert.equal(looksLikeBankFile(pdf, 'beleg.pdf'), false)
  const pdfZip = new AdmZip()
  pdfZip.addFile('beleg.pdf', pdf)
  assert.equal(looksLikeBankFile(pdfZip.toBuffer(), 'belege.zip'), false)
  for (const file of filesIn('e-invoice').filter((f) => f.endsWith('.xml'))) assert.equal(looksLikeBankFile(fs.readFileSync(file), path.basename(file)), false, file)
})

// ---------- Offene Tage (#1018, #1321, Nachprüfung) ----------
const without = (day: string, i: BankImport, pendingOnly = false): BankImport => ({ ...i, skippedDays: [pendingOnly ? { day, pendingOnly: true } : { day }] })
const known = (...days: string[]) => new Set(days)

test('openDaysOf: erst ein Import, der nach dem offenen Tag beginnt, macht aus dem Hinweis eine Warnung', () => {
  const daily = without('2025-06-05', imp('2025-06-03', '2025-06-04', null, null))
  assert.deepEqual(openDaysOf([daily], known('2025-06-03', '2025-06-04')), { days: ['2025-06-05'], from: '2025-06-05' })
  // Lücke mitten in der eigenen Datei: noch kein späterer Import
  const inside = without('2025-06-05', imp('2025-06-03', '2025-06-07', null, null))
  assert.equal(openDaysOf([inside], known('2025-06-03', '2025-06-07'))?.late, undefined)
  assert.deepEqual(openDaysOf([daily, imp('2025-06-06', '2025-06-06', null, null)], known('2025-06-04', '2025-06-06')), { days: ['2025-06-05'], from: '2025-06-05', late: true })
  // Täglicher Abruf: Der nächste Bericht bringt den Tag und lässt nur den neuen aus
  const next = without('2025-06-06', imp('2025-06-04', '2025-06-05', null, null))
  assert.deepEqual(openDaysOf([daily, next], known('2025-06-04', '2025-06-05')), { days: ['2025-06-06'], from: '2025-06-06' })
})

test('openDaysOf: ein Auszug mit Salden über den Tag erledigt ihn, auch wenn der Umsatz an einem anderen Tag gebucht ist', () => {
  const daily = without('2025-06-07', imp('2025-06-03', '2025-06-06', null, null))
  const days = known('2025-06-03', '2025-06-09')
  assert.equal(openDaysOf([daily, imp('2025-06-01', '2025-06-30', 100, 500)], days), undefined)
  assert.equal(openDaysOf([daily, imp('2025-06-07', '2025-06-07', 100, 100)], days), undefined, 'der Tagesauszug selbst')
  assert.ok(openDaysOf([daily, imp('2025-06-01', '2025-06-30', null, null)], days), 'ohne Salden nicht')
  // Ein Ende um 00:00 Uhr nennt schon den Folgetag, ohne ihn zu enthalten
  const ends = imp('2025-06-06', '2025-06-07', 100, 200)
  assert.ok(openDaysOf([daily, ends], days))
  assert.ok(openDaysOf([daily, ends, imp('2025-06-08', '2025-06-30', 250, 500)], days), 'die Salden schließen nicht an')
  assert.equal(openDaysOf([daily, ends, imp('2025-06-08', '2025-06-30', 200, 500)], days), undefined)
})

test('openDaysOf: Vorgemerktes als älteste Zeile: die nächste Datei ab diesem Tag schließt ihn, eine spätere nicht', () => {
  const first = without('2025-06-05', imp('2025-06-07', '2025-06-08', null, null), true)
  const days = known('2025-06-07', '2025-06-08', '2025-06-09')
  const later = (from: string): BankImport => ({ ...imp(from, '2025-06-09', null, null), id: `später-${from}`, importedAt: '2025-07-02T00:00:00Z' })
  assert.deepEqual(openDaysOf([first], known('2025-06-07', '2025-06-08')), { days: ['2025-06-05'], from: '2025-06-05' })
  assert.equal(openDaysOf([first, later('2025-06-07')], days), undefined)
  assert.equal(openDaysOf([first, later('2025-06-08')], days)?.late, true)
  // Mit einem bekannten Tag davor beginnt die verlangte Datei dort; eine ab dem 07. genügt nicht
  const may = imp('2025-05-02', '2025-05-31', null, null)
  assert.deepEqual(openDaysOf([may, first, later('2025-06-07')], new Set([...days, '2025-05-31'])), { days: ['2025-06-05'], from: '2025-05-31', late: true })
})

// ---------- #1383: teilweise überlappende Auszüge ----------

const day = (date: string, cents: number, importId = 'x'): BankDay => ({ accountId: 'a', date, importId, entryCount: 1, creditCents: Math.max(0, cents), debitCents: Math.max(0, -cents) })
// Wie im Issue: 01.06. bis 10.06. und 08.06. bis 20.06., Umsätze am 02., 09. und 15.
const FIRST = imp('2025-06-01', '2025-06-10', 0, 85_100)
const SECOND = imp('2025-06-08', '2025-06-20', 100, 85_800)
const DAYS = [day('2025-06-02', 100, FIRST.id), day('2025-06-09', 85_000, FIRST.id), day('2025-06-15', 700, SECOND.id)]

test('#1383: teilweise Überlappung mit stimmigen Salden ist lückenlos, gleich welcher Auszug zuerst eingelesen wurde', () => {
  assert.deepEqual(coverageOf([FIRST, SECOND], DAYS), { from: '2025-06-01', to: '2025-06-20' })
  assert.deepEqual(coverageOf([SECOND, FIRST], DAYS.map((d) => ({ ...d, importId: d.date === '2025-06-09' ? SECOND.id : d.importId }))), { from: '2025-06-01', to: '2025-06-20' })
  // Ein Umsatz am ersten Tag des späteren Auszugs gehört zu ihm, nicht zum Saldo davor
  const edge = [day('2025-06-02', 100), day('2025-06-08', 85_000), day('2025-06-15', 700)]
  assert.deepEqual(coverageOf([FIRST, SECOND], edge), { from: '2025-06-01', to: '2025-06-20' })
  // Drei Auszüge, zwei Überlappungen, dazwischen Tage ohne Umsatz
  assert.deepEqual(coverageOf([FIRST, SECOND, imp('2025-06-18', '2025-06-30', 85_800, 86_000)], [...DAYS, day('2025-06-25', 200)]), { from: '2025-06-01', to: '2025-06-30' })
})

test('#1383: im Zweifel bleibt es eine Lücke, und „vor dem“ liegt nie vor „nach dem“', () => {
  const gap = { gapAfter: '2025-06-08', gapBefore: '2025-06-10', overlapping: true }
  // Ohne die Umsätze lässt sich der Saldo am Tag davor nicht sagen
  assert.deepEqual(coverageOf([FIRST, SECOND]), gap)
  assert.deepEqual(coverageOf([FIRST, SECOND], []), gap)
  // Ein Umsatz der Überlappung fehlt (weder der eine noch der andere Auszug hat ihn gebracht)
  assert.deepEqual(coverageOf([FIRST, SECOND], DAYS.filter((d) => d.date !== '2025-06-02')), gap)
  // Ein Umsatz steht doppelt da (Bestand vor #1324)
  assert.deepEqual(coverageOf([FIRST, SECOND], [...DAYS, day('2025-06-09', 85_000, SECOND.id)]), gap)
  // Ein Umsatz, den nur der spätere Auszug nennt: Die Salden des früheren gehen mit ihm nicht auf
  assert.deepEqual(coverageOf([FIRST, SECOND], [...DAYS, day('2025-06-09', 500, SECOND.id)]), gap)
  // Der Anfangssaldo des späteren passt nicht
  assert.deepEqual(coverageOf([FIRST, { ...SECOND, openingBalanceCents: 101 }], DAYS), gap)
  // Nachgebuchtes (ein Tag vor dem Beginn seines Imports): Der Saldo vor einem Tag ist dann unbekannt
  assert.deepEqual(coverageOf([FIRST, SECOND], [...DAYS.slice(1), day('2025-06-02', 100, SECOND.id)]), gap)
  // Eine echte Lücke bleibt, wie sie war
  assert.deepEqual(coverageOf([FIRST, imp('2025-06-12', '2025-06-20', 85_100, 85_800)], DAYS), { gapAfter: '2025-06-10', gapBefore: '2025-06-12' })
  // CSV und Tagesbericht zählen weiter nicht mit, auch wenn sie die Überlappung füllten
  for (const format of ['csv', 'camt.052'] as const) {
    assert.deepEqual(coverageOf([FIRST, { ...imp('2025-06-08', '2025-06-20', format === 'csv' ? 100 : null, format === 'csv' ? 85_800 : null), format }], DAYS), { from: '2025-06-01', to: '2025-06-10' }, format)
  }
})

test('#1383: MT940 mit Anfangssaldo auf den Vortag schließt in der Überlappung ebenso an', () => {
  // Der frühere beginnt laut :60F: am 31.05. (Vortag), der spätere am 07.06. (Vortag des 08.06.)
  const first = { ...imp('2025-05-31', '2025-06-10', 0, 85_100), format: 'mt940' as const }
  const second = { ...imp('2025-06-07', '2025-06-20', 100, 85_800), format: 'mt940' as const }
  assert.deepEqual(coverageOf([first, second], DAYS), { from: '2025-05-31', to: '2025-06-20' })
  // Ein Umsatz am 07.06. selbst: Beim Vortag gehört er zum Saldo davor
  const withSeventh = [...DAYS, day('2025-06-07', 50)]
  assert.deepEqual(coverageOf([{ ...first, closingBalanceCents: 85_150 }, { ...second, openingBalanceCents: 150, closingBalanceCents: 85_850 }], withSeventh), { from: '2025-05-31', to: '2025-06-20' })
})

// Nachzug zu #1383: Kein Konto bekommt durch die neue Regel eine Lücke, die es vorher nicht hatte. Gleichen sich die Salden an
// den Enden, bleibt es bei „lückenlos“ wie bisher, auch in einer Überlappung; die Umsätze können nur zusätzlich anschließen.
test('#1383 Nachzug: gleiche Salden an den Enden gelten weiter, auch wenn der Auszug seinen Beginn auf den Vortag datiert (camt.053 mit PRCD)', () => {
  // 16.12. bis 22.12. mit Endsaldo 8.401,02; der nächste nennt als Beginn den 20.12. (PRCD), dazwischen ist am 21.12. gebucht
  const first = imp('2025-12-16', '2025-12-22', 800_000, 840_102)
  const second = imp('2025-12-20', '2025-12-27', 840_102, 850_000)
  const days = [day('2025-12-17', 30_000, first.id), day('2025-12-21', 10_102, first.id), day('2025-12-23', 9_898, second.id)]
  assert.deepEqual(coverageOf([first, second], days), { from: '2025-12-16', to: '2025-12-27' })
  assert.deepEqual(coverageOf([first, second]), { from: '2025-12-16', to: '2025-12-27' }, 'auch ohne die Umsätze, wie bisher')
  // Nachgebuchtes (ein Tag vor dem Beginn seines Imports) macht aus gleichen Salden keine Lücke
  assert.deepEqual(coverageOf([first, second], [...days, day('2025-12-18', 0, second.id)]), { from: '2025-12-16', to: '2025-12-27' })
})

test('#1383 Nachzug: der Vortag zählt in der Überlappung auch bei camt.053', () => {
  // Der spätere nennt den 07.06. als Beginn, sein Anfangssaldo ist aber der vom Abend des 07.06. (nach dem Umsatz dieses Tages)
  const first = imp('2025-06-01', '2025-06-10', 0, 85_150)
  const second = imp('2025-06-07', '2025-06-20', 150, 85_850)
  const days = [day('2025-06-02', 100), day('2025-06-07', 50), day('2025-06-09', 85_000), day('2025-06-15', 700)]
  assert.deepEqual(coverageOf([first, second], days), { from: '2025-06-01', to: '2025-06-20' })
  // Passt keiner der beiden Tage, bleibt es die Überlappung
  assert.deepEqual(coverageOf([first, { ...second, openingBalanceCents: 149 }], days), { gapAfter: '2025-06-07', gapBefore: '2025-06-10', overlapping: true })
})

// ---------- #1384: Anfangssaldo plus eingelesene Umsätze gegen den Endsaldo ----------

const JUNE = imp('2025-06-01', '2025-06-30', 10_000, 96_500)
const JUNE_DAYS = [day('2025-06-02', 1_500, JUNE.id), day('2025-06-03', 85_000, JUNE.id), day('2025-06-20', -9_000, JUNE.id), day('2025-06-30', 9_000, JUNE.id)]
const chain = { from: '2025-06-01', to: '2025-06-30' }
const off = (differenceCents: number, of: BankImport = JUNE) => ({ unbalanced: { fromDate: of.fromDate, toDate: of.toDate, fileName: of.fileName, differenceCents }, chain })

test('#1384: fehlt in einem Auszug ein Umsatz oder steht einer doppelt da, ist das Konto nicht lückenlos, mit Zeitraum und Differenz', () => {
  assert.deepEqual(coverageOf([JUNE], JUNE_DAYS), chain)
  assert.deepEqual(coverageOf([JUNE], JUNE_DAYS.filter((d) => d.date !== '2025-06-03')), off(-85_000))
  assert.deepEqual(coverageOf([JUNE], JUNE_DAYS.map((d) => (d.date === '2025-06-03' ? { ...d, entryCount: 2, creditCents: 170_000 } : d))), off(85_000))
  // Kein einziger Umsatz eingelesen, obwohl die Salden sich unterscheiden
  assert.deepEqual(coverageOf([JUNE], []), off(-86_500))
  // In einer Kette nennt die Aussage den Auszug, in dem es nicht aufgeht
  const july = imp('2025-07-01', '2025-07-31', 96_500, 100_000)
  assert.deepEqual(coverageOf([JUNE, july], [...JUNE_DAYS, day('2025-07-10', 3_500, july.id)]), { from: '2025-06-01', to: '2025-07-31' })
  assert.deepEqual(coverageOf([JUNE, july], JUNE_DAYS), { unbalanced: { fromDate: july.fromDate, toDate: july.toDate, fileName: july.fileName, differenceCents: -3_500 }, chain: { from: '2025-06-01', to: '2025-07-31' } })
  // Ohne die Umsätze (Aufrufer, die sie nicht haben) bleibt es bei der Aussage über die Salden
  assert.deepEqual(coverageOf([JUNE]), chain)
})

test('#1384: kein Fehlalarm, wo es sich nicht sicher sagen lässt', () => {
  // Anfangssaldo auf dem Vortag: Der Umsatz des ersten Tages gehört nicht dazu
  assert.deepEqual(coverageOf([JUNE], [...JUNE_DAYS, day('2025-06-01', 777, 'frueher')]), chain)
  // Ende um 00:00 Uhr: Der letzte Tag steht da, ohne enthalten zu sein
  assert.deepEqual(coverageOf([imp('2025-06-01', '2025-07-01', 10_000, 96_500)], [...JUNE_DAYS, day('2025-07-01', 4_000, 'spaeter')]), { from: '2025-06-01', to: '2025-07-01' })
  // Nachgebuchtes: ein Tag vor dem Beginn seines Imports
  const late = imp('2025-07-01', '2025-07-31', 96_500, 100_000)
  assert.deepEqual(coverageOf([JUNE, late], [...JUNE_DAYS, day('2025-06-28', 500, late.id), day('2025-07-10', 3_000, late.id)]), { from: '2025-06-01', to: '2025-07-31' })
  // Umsätze aus einer CSV-Datei oder einem Tagesbericht im Zeitraum (dort kann Vorgemerktes stehen)
  for (const format of ['csv', 'camt.052'] as const) {
    const other = { ...imp('2025-06-10', '2025-06-12', null, null), id: format, format }
    assert.deepEqual(coverageOf([JUNE, other], [...JUNE_DAYS, day('2025-06-11', 123, other.id)]), chain, format)
  }
  // Ein Tag, den ein Import ausgelassen hat (nur Vorgemerktes)
  assert.deepEqual(coverageOf([{ ...JUNE, skippedDays: [{ day: '2025-06-15', pendingOnly: true }] }], JUNE_DAYS.slice(1)), chain)
  // Zu diesem Import nennt schon die Meldung zu doppelten Umsätzen (#1324), was los ist
  assert.deepEqual(coverageOf([JUNE], JUNE_DAYS.map((d) => (d.date === '2025-06-03' ? { ...d, entryCount: 2, creditCents: 170_000 } : d)), new Set([JUNE.id])), chain)
})

// Nachzug zu #1384: Ein Umsatz mit Buchungstag 28.05., von der Bank am 31.05. gebucht, steht in zwei Auszügen. Gespeichert ist
// er über den zuerst eingelesenen, mit einem Tag vor dem Zeitraum des zweiten; dessen Salden enthalten ihn trotzdem.
test('#1384: Nachgebuchtes, das ein überlappender Auszug gebracht hat, ist kein Fehlbetrag des anderen', () => {
  const daily = imp('2025-05-31', '2025-05-31', 865_000, 1_120_000)
  const sheets = imp('2025-05-31', '2025-06-14', 865_000, 1_130_000)
  const days = [day('2025-05-28', 170_000, daily.id), day('2025-05-29', 85_000, daily.id), day('2025-06-05', 10_000, sheets.id)]
  assert.deepEqual(coverageOf([daily, sheets], days), { from: '2025-05-31', to: '2025-06-14' })
  // Ohne Nachgebuchtes bleibt der Fehlbetrag genannt, am frühesten Auszug
  assert.deepEqual(coverageOf([daily, sheets], days.slice(2)), { unbalanced: { fromDate: daily.fromDate, toDate: daily.toDate, fileName: daily.fileName, differenceCents: -255_000 }, chain: { from: '2025-05-31', to: '2025-06-14' } })
})

// Der Betrag der Differenz als Anhaltspunkt: Steht im Zeitraum des Auszugs genau ein Umsatz über diesen Betrag (oder derselbe
// mehrfach, gleicher Tag und Text), nennt die Aussage ihn. Die Richtung gehört dazu: Ein Ausgang zu viel macht die Differenz negativ.
test('#1384: der Betrag der Differenz nennt den einen eingelesenen Umsatz, zu dem er passt', () => {
  const u = { fromDate: '2025-06-01', toDate: '2025-06-30', fileName: 'juni.xml', differenceCents: -5_000 }
  const tx = (bookingDate: string, amountCents: number, purpose = 'Strom') => ({ bookingDate, amountCents, purpose, counterpartyName: 'Werke' })
  assert.deepEqual(candidateOf(u, [tx('2025-06-09', -5_000), tx('2025-06-09', -5_000), tx('2025-06-10', 5_000), tx('2025-06-11', -4_000)]), { bookingDate: '2025-06-09', count: 2 })
  // Ein einzeln gespeicherter Umsatz kann nie der doppelte sein: Fehlt ein Ausgang, zeigte er sonst auf einen richtigen Eingang
  assert.equal(candidateOf({ ...u, differenceCents: 5_000 }, [tx('2025-06-10', 5_000)]), undefined)
  assert.equal(candidateOf(u, [tx('2025-06-09', -5_000)]), undefined)
  // Zwei verschiedene Umsätze über den Betrag, einer außerhalb des Zeitraums, keiner: kein Anhaltspunkt
  assert.equal(candidateOf(u, [tx('2025-06-09', -5_000), tx('2025-06-12', -5_000)]), undefined)
  assert.equal(candidateOf(u, [tx('2025-06-09', -5_000), tx('2025-06-09', -5_000, 'Gas')]), undefined)
  assert.equal(candidateOf(u, [tx('2025-07-01', -5_000), tx('2025-06-10', 5_000)]), undefined)
})

test('#1387: foreignDaysOf nennt je Tag einen Eintrag, den Betrag aus dem kürzesten Auszug und „erledigt“ nur für so viele Buchungen', () => {
  const noting = (from: string, to: string, ...skippedDays: NonNullable<BankImport['skippedDays']>): BankImport => ({ ...imp(from, to, 0, 0), skippedDays })
  const long = noting('2025-06-01', '2025-06-30', { day: '2025-06-09', foreign: 1, rest: -9_000 }, { day: '2025-06-20', foreign: 1, rest: -9_000 })
  const short = noting('2025-06-05', '2025-06-12', { day: '2025-06-09', foreign: 1, rest: -7_000 })
  assert.deepEqual(foreignDaysOf([long, short]), [
    { day: '2025-06-09', count: 1, rest: { fromDate: '2025-06-05', toDate: '2025-06-12', cents: -7_000 } },
    { day: '2025-06-20', count: 1, rest: { fromDate: '2025-06-01', toDate: '2025-06-30', cents: -9_000, shared: true } },
  ])
  const two = { day: '2025-06-09', foreign: 2 }
  assert.deepEqual(foreignDaysOf([noting('2025-06-01', '2025-06-10', { ...two, foreign: 1, done: true }), noting('2025-06-01', '2025-06-11', two)]), [{ day: '2025-06-09', count: 2 }])
  assert.deepEqual(foreignDaysOf([noting('2025-06-01', '2025-06-10', { ...two, done: true }), noting('2025-06-01', '2025-06-11', { ...two, foreign: 1 })]), [{ day: '2025-06-09', count: 2, done: true }])
  assert.deepEqual([foreignDaysOf([{ ...long, skippedDays: [{ day: '2025-06-09' }] }]), openDaysOf([short], new Set())], [[], undefined])
})

test('#1387: Auszüge mit fremder Buchung schließen in der Überlappung an, wenn ihr Rest die Salden erklärt', () => {
  const [after, whole] = [imp('2025-06-08', '2025-06-20', 60, 760), { from: '2025-06-01', to: '2025-06-20' }]
  const days = (first: BankImport) => [day('2025-06-02', 100, first.id), day('2025-06-09', 500, first.id), day('2025-06-15', 200, after.id)]
  const first = (rest: number | undefined, ...on: string[]): BankImport => ({ ...imp('2025-06-01', '2025-06-10', 0, 560), skippedDays: on.map((d) => ({ day: d, foreign: 1, ...(rest ? { rest } : {}) })) })
  const joined = (i: BankImport, later = after) => coverageOf([i, later], days(i))
  assert.deepEqual(joined(first(-40, '2025-06-05')), whole)
  // Ein anderer Rest oder keiner erklärt die Salden nicht
  const gap = { gapAfter: '2025-06-08', gapBefore: '2025-06-10', overlapping: true }
  assert.deepEqual([joined(first(-41, '2025-06-05')), joined(first(undefined, '2025-06-05'))], [gap, gap])
  // Die fremde Buchung liegt erst in der Überlappung: Davor darf nichts fehlen
  assert.deepEqual(joined(first(-40, '2025-06-09')), gap)
  const later = (openingBalanceCents: number): BankImport => ({ ...after, openingBalanceCents, skippedDays: [{ day: '2025-06-09', foreign: 1, rest: 60 - openingBalanceCents }] })
  assert.deepEqual(joined(first(-40, '2025-06-09'), later(100)), whole)
  // Je eine davor und danach: Der Anteil davor liegt zwischen nichts und dem ganzen Rest
  const both = first(-40, '2025-06-05', '2025-06-09')
  assert.deepEqual([90, 60, 100, 110].map((openingBalanceCents) => joined(both, later(openingBalanceCents))), [whole, gap, gap, gap])
  // Steht die Buchung inzwischen in Euro da, gehen die Umsätze ohne den Rest auf
  const euro = first(-40, '2025-06-05')
  assert.deepEqual(coverageOf([euro, after], [...days(euro), day('2025-06-05', -40, after.id)]), gap)
  assert.deepEqual(coverageOf([euro, after], [...days(euro), day('2025-06-05', -40, euro.id)]), whole)
})

test('#1387: liegt der Tag der fremden Buchung außerhalb des Auszugs, ist genau ihr Rest keine Abweichung', () => {
  const june = (rest: number): BankImport => ({ ...JUNE, closingBalanceCents: 92_500, skippedDays: [{ day: '2025-05-31', foreign: 1, rest }] })
  assert.deepEqual(coverageOf([june(-4_000)], JUNE_DAYS), chain)
  assert.deepEqual(coverageOf([june(-3_000)], JUNE_DAYS), off(4_000))
})

test('#1387: ein gesundes Eurokonto bleibt lückenlos, auch mit Nachgebuchtem aus dem Folgemonat und vielen Tagesauszügen', () => {
  // Der Umsatz vom 20.05. steht erst im Juni-Auszug: Mai geht ohne ihn auf, an seinem Tag steht er trotzdem
  const daily = Array.from({ length: 20 }, (_, k) => imp(addIsoDays('2025-05-02', k), addIsoDays('2025-05-02', k), 100 * k, 100 * (k + 1)))
  const [may, june] = [imp('2025-05-01', '2025-05-31', 0, 2_500), imp('2025-06-01', '2025-06-30', 2_500, 84_167)]
  const days = [...daily.map((i) => day(i.fromDate, 100, i.id)), day('2025-05-25', 500, may.id), day('2025-05-20', -3_333, june.id), day('2025-06-03', 85_000, june.id)]
  assert.deepEqual(coverageOf([may, ...daily, june], days), { from: '2025-05-01', to: '2025-06-30' })
  // Ein Tagesbericht zeigt Nachgebuchtes an seinem Buchungstag
  const report: BankImport = { ...imp('2025-05-10', '2025-06-10', null, null), id: 'bericht', format: 'camt.052' }
  assert.deepEqual(coverageOf([may, report], [day('2025-05-10', 2_500, may.id), day('2025-05-20', -3_333, report.id)]), { from: '2025-05-01', to: '2025-05-31' })
})

test('#1403: Tage aus einem zurückgenommenen Import fehlen, solange kein anderer sie bringt', () => {
  const [half, june] = [imp('2025-06-01', '2025-06-15', 0, 100), { ...imp('2025-06-01', '2025-06-30', 0, 150), skippedDays: [{ day: '2025-06-09', foreign: 1, done: true as const }, { day: '2025-05-30', known: true as const }, { day: '2025-06-09', known: true as const }] }]
  const own = day('2025-06-20', 50, june.id)
  assert.deepEqual(coverageOf([half, june], [day('2025-05-30', 40, half.id), day('2025-06-09', 60, half.id), own]), { from: '2025-06-01', to: '2025-06-30' })
  // Auch Nachgebuchtes vor dem Beginn gehört zum Auszug
  assert.deepEqual(coverageOf([june], [own]), { lost: { days: ['2025-05-30', '2025-06-09'], fileName: june.fileName } })
  // Irgendein Import mit dem Tag genügt; die Saldenprobe prüft trotz `known` weiter
  const csv: BankImport = { ...imp('2025-05-30', '2025-06-09', null, null), id: 'csv', format: 'csv' }
  assert.deepEqual(coverageOf([june, csv], [day('2025-05-30', 40, csv.id), day('2025-06-09', 60, csv.id), own]), { from: '2025-06-01', to: '2025-06-30' })
  const known = { ...imp('2025-07-01', '2025-07-31', 0, 150), skippedDays: [{ day: '2025-07-09', known: true as const }] }
  const said = coverageOf([known], [day('2025-07-09', 60, known.id)])
  assert.ok(said && 'unbalanced' in said)
  // Vor der Kette Liegendes sagt über den genannten Zeitraum nichts, und offen wie ein ausgelassener Tag ist es nie
  assert.deepEqual(coverageOf([{ ...csv, skippedDays: [{ day: '2025-05-30', known: true as const }] }, imp('2025-06-01', '2025-06-30', 0, 0)], []), { from: '2025-06-01', to: '2025-06-30' })
  assert.equal(openDaysOf([june, csv], new Set()), undefined)
})
