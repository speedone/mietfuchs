// „Konto lückenlos eingelesen“ (#188): coverageOf über die Importe eines Kontos, dazu die Erkennung eines Auszugs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { addIsoDays, candidateOf, coverageOf, foreignDaysOf, openDaysOf, openPeriod } from '../src/bank/coverage.ts'
import { looksLikeBankFile } from '../src/bank/read.ts'
import { readMt940 } from '../src/bank/mt940.ts'
import type { BankDay, BankImport } from '../src/bank/model.ts'
import { makeDice } from '../../shared/testing/random.ts'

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

// #1404: Eine CSV-Datei oder ein Tagesbericht bringt eine Zahlung ein zweites Mal, die der Auszug mit Salden nur einmal enthält.
// Von Hand: Mai 1.000,00 € + 850,00 € - 60,00 € = 1.790,00 €; gespeichert ist die Miete zweimal, also 850,00 € zu viel.
type Row = Parameters<typeof coverageOf>[3] extends readonly (infer T)[] | undefined ? T : never
const MAY = imp('2025-05-01', '2025-05-31', 100_000, 179_000)
const sheet = (format: 'csv' | 'camt.052', from = '2025-05-01', to = '2025-05-31'): BankImport => ({ ...imp(from, to, null, null), id: format, format, fileName: `umsaetze-${format}` })
const paid = (bookingDate: string, amountCents: number, importId: string, counterpartyName = 'Erika Beispiel'): Row => ({ bookingDate, amountCents, importId, purpose: 'Miete', counterpartyName, counterpartyIban: null })
const daysFrom = (rows: readonly Row[]): BankDay[] => rows.map((r) => day(r.bookingDate, r.amountCents, r.importId))
const doubled = (rows: readonly Row[], of = MAY, ...others: BankImport[]) => coverageOf([of, ...others], daysFrom(rows), new Set(), rows)
const extra = (format: string, bookingDate: string, differenceCents = 85_000, of = MAY, count = 2) =>
  ({ unbalanced: { fromDate: of.fromDate, toDate: of.toDate, fileName: of.fileName, differenceCents, candidate: { bookingDate, count, fileName: `umsaetze-${format}` } }, chain: { from: '2025-05-01', to: '2025-05-31' } })

test('#1404: eine Zahlung, die aus einer CSV-Datei oder einem Tagesbericht ein zweites Mal kam, wird mit ihrer Datei genannt', () => {
  const cost = paid('2025-05-12', -6_000, MAY.id, 'Werke')
  for (const format of ['csv', 'camt.052'] as const) {
    assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost], MAY, sheet(format)), { from: '2025-05-01', to: '2025-05-31' }, format)
    assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost, paid('2025-05-05', 85_000, format)], MAY, sheet(format)), extra(format, '2025-05-05'), format)
    // Zuerst die CSV-Datei: Beide Zeilen stammen aus ihr
    assert.deepEqual(doubled([paid('2025-05-05', 85_000, format), paid('2025-05-05', 85_000, format), { ...cost, importId: format }], MAY, sheet(format)), extra(format, '2025-05-05'), format)
    // Am Ersten, dem üblichen Tag der Miete
    assert.deepEqual(doubled([paid('2025-05-01', 85_000, MAY.id), cost, paid('2025-05-01', 85_000, format)], MAY, sheet(format)), extra(format, '2025-05-01'), format)
  }
  // Ein doppelter Ausgang
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost, { ...cost, importId: 'csv' }], MAY, sheet('csv')), extra('csv', '2025-05-12', -6_000))
  // Andere Zahlungen über denselben Betrag, etwa die gleiche Miete eines zweiten Mieters, verdecken sie nicht
  const two = { ...MAY, closingBalanceCents: 264_000 }
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), paid('2025-05-06', 85_000, MAY.id, 'Max Muster'), cost, paid('2025-05-05', 85_000, 'csv')], two, sheet('csv')), extra('csv', '2025-05-05', 85_000, two))
  // Am selben Tag zwei Mieter mit gleicher Miete: Doppelt ist nur die eine, und zwei verschiedene sind nie eine doppelte
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), paid('2025-05-05', 85_000, MAY.id, 'Max Muster'), cost, paid('2025-05-05', 85_000, 'csv')], two, sheet('csv')), extra('csv', '2025-05-05', 85_000, two))
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost, paid('2025-05-05', 85_000, 'csv', 'Max Muster')], MAY, sheet('csv')), { from: '2025-05-01', to: '2025-05-31' })
  // Der Anfangssaldo steht auf dem Vortag: Der Umsatz des ersten Tages gehört nicht dazu
  assert.deepEqual(doubled([paid('2025-05-01', 1_234, 'csv', 'Bank'), paid('2025-05-05', 85_000, MAY.id), cost, paid('2025-05-05', 85_000, 'csv')], MAY, sheet('csv')), extra('csv', '2025-05-05'))
})

test('#1404: kein Fehlalarm bei zwei echten gleichen Zahlungen, Nachgebuchtem und Vorgemerktem neben einer CSV-Datei', () => {
  const chainMay = { from: '2025-05-01', to: '2025-05-31' }
  const cost = paid('2025-05-20', -6_000, MAY.id, 'Werke')
  const pair = [paid('2025-05-05', 85_000, 'csv'), paid('2025-05-05', 85_000, 'csv'), cost]
  // Zwei echte: Die Salden enthalten beide
  assert.deepEqual(doubled(pair, { ...MAY, closingBalanceCents: 264_000 }, sheet('csv')), chainMay)
  // Nachgebucht über einen anderen Betrag; die Differenz passt zu keiner doppelten Zeile
  assert.deepEqual(doubled([...pair, paid('2025-05-10', 777, 'csv', 'Bank')], { ...MAY, closingBalanceCents: 264_000 }, sheet('csv')), chainMay)
  // Zweimal gezahlt, die zweite hat die Bank erst im Juni gebucht: Im Juni fehlt genau dieser Betrag
  const june = imp('2025-06-01', '2025-06-30', 179_000, 260_000)
  assert.deepEqual(doubled([...pair, paid('2025-06-20', -4_000, 'csv', 'Werke')], MAY, june, sheet('csv', '2025-05-01', '2025-06-30')), { from: '2025-05-01', to: '2025-06-30' })
  // In den letzten zwei Wochen kann die zweite erst im nächsten Auszug stehen; erst mit ihm lässt es sich sagen
  const last = [paid('2025-05-28', 85_000, MAY.id), cost, paid('2025-05-28', 85_000, 'csv')]
  assert.deepEqual(doubled(last, MAY, sheet('csv')), chainMay)
  assert.deepEqual(doubled(last, MAY, imp('2025-06-01', '2025-06-30', 179_000, 179_000), sheet('csv')), { ...extra('csv', '2025-05-28'), chain: { from: '2025-05-01', to: '2025-06-30' } })
  // Vorgemerktes lässt die CSV-Datei aus. Was die Bank davon gebucht hat, bringt der Auszug selbst: Zwei echte bleiben zwei echte,
  // und die doppelte wird trotzdem genannt
  const waiting: BankImport = { ...sheet('csv'), skippedDays: [{ day: '2025-05-30', pendingOnly: true }] }
  assert.deepEqual(doubled(pair, { ...MAY, closingBalanceCents: 264_000 }, waiting), chainMay)
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost, paid('2025-05-05', 85_000, 'csv')], MAY, waiting), extra('csv', '2025-05-05'))
  // Hat ein Auszug mit Salden selbst etwas ausgelassen (fremde Währung), bleibt es ungesagt
  assert.deepEqual(doubled([paid('2025-05-05', 85_000, MAY.id), cost, paid('2025-05-05', 85_000, 'csv')], { ...MAY, skippedDays: [{ day: '2025-05-30', foreign: 1 }] }, sheet('csv')), chainMay)
})

// #1404, Zufallslauf gegen den bisherigen Stand: Ohne die einzelnen Umsätze sagt `coverageOf` dasselbe wie davor. Bei gesunden Konten
// (Monatsauszüge, dazu Tagesauszüge, CSV-Dateien und Tagesberichte in beliebiger Folge, mit Nachgebuchtem, Vorgemerktem und echten
// gleichen Zahlungen) muss es dabei bleiben. Kommt eine Zeile ein zweites Mal dazu, wird sie fast immer genannt, und nie eine andere.
test('Invariante #1404: gesunde Konten behalten ihre Aussage, eine doppelte Zahlung aus einer CSV-Datei wird genannt', () => {
  let state = 1404
  const rnd = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const MONTHS = [['2025-05-01', '2025-05-31'], ['2025-06-01', '2025-06-30'], ['2025-07-01', '2025-07-31']] as const
  const seen = { healthy: 0, pairs: 0, late: 0, lateTwin: 0, faulty: 0, named: 0 }
  const missed: string[] = []
  for (let round = 0; round < Number(process.env.INV_ROUNDS ?? 4000); round++) {
    // `booked`: der Tag, an dem die Bank bucht; Nachgebuchtes trägt einen früheren Buchungstag
    type Entry = { day: string; booked: string; cents: number; name: string }
    const truth: Entry[] = []
    const add = (day: string, cents: number, name: string, late = 0): void => { truth.push({ day, booked: addIsoDays(day, late), cents, name }) }
    for (const [from] of MONTHS) {
      for (const name of ['Erika Beispiel', 'Max Muster']) add(addIsoDays(from, int(0, 6)), 85_000, name)
      for (let k = int(0, 8); k > 0; k--) add(addIsoDays(from, int(0, 29)), (rnd() < 0.6 ? -1 : 1) * int(1, 90_000), `Umsatz ${k}`)
    }
    if (rnd() < 0.3) { seen.pairs++; const t = truth[int(0, truth.length - 1)]; if (t) truth.push({ ...t }) }
    if (rnd() < 0.4) { seen.late++; const t = truth[int(0, truth.length - 1)]; if (t) t.booked = addIsoDays(t.day, int(1, 12)) }
    if (rnd() < 0.1) { seen.lateTwin++; const t = truth[int(0, truth.length - 1)]; if (t) truth.push({ ...t, booked: addIsoDays(t.day, int(1, 12)) }) }
    const balance = (until: string): number => truth.filter((t) => t.booked <= until).reduce((sum, t) => sum + t.cents, 500_000)
    // Manche Banken nennen als Beginn den Tag des Anfangssaldos, also den Vortag
    const dayBefore = rnd() < 0.3
    type File = { i: BankImport; rows: Entry[] }
    const statement = (from: string, to: string): File => ({
      i: { ...imp(dayBefore ? addIsoDays(from, -1) : from, to, balance(addIsoDays(from, -1)), balance(to)), id: `auszug-${from}-${to}` },
      rows: truth.filter((t) => from <= t.booked && t.booked <= to),
    })
    const last = int(0, 2)
    const files: File[] = MONTHS.slice(0, last + 1).map(([from, to]) => statement(from, to))
    if (rnd() < 0.3) { const start = addIsoDays('2025-05-01', int(0, 20)); for (let k = 0; k < 15; k++) files.push(statement(addIsoDays(start, k), addIsoDays(start, k))) }
    for (let k = int(1, 2); k > 0; k--) {
      const format = rnd() < 0.5 ? 'csv' : 'camt.052'
      const from = addIsoDays('2025-05-01', int(0, 40))
      const to = addIsoDays(from, int(5, 50))
      // Heute gilt für die Bank als `to`; was sie erst später bucht, ist dort vorgemerkt und bleibt draußen
      const rows = truth.filter((t) => from <= t.day && t.day <= to && t.booked <= to)
      const waiting = truth.filter((t) => from <= t.day && t.day <= to && t.booked > to && !rows.some((r) => r.day === t.day))
      files.push({ i: { ...imp(from, to, null, null), id: `${format}-${k}`, format, fileName: `${format}-${k}`, skippedDays: waiting.length > 0 ? waiting.map((t) => ({ day: t.day, pendingOnly: true as const })) : null }, rows })
    }
    for (let k = files.length - 1; k > 0; k--) { const j = int(0, k); const [a, b] = [files[k], files[j]]; if (a && b) { files[k] = b; files[j] = a } }
    // Jeder Umsatz ist über die Datei gespeichert, die ihn zuerst zeigt
    const stored = files.flatMap((f, n) => f.rows.filter((t) => !files.slice(0, n).some((o) => o.rows.includes(t))).map((t) => paid(t.day, t.cents, f.i.id, t.name)))
    const all = files.map((f) => f.i)
    const at = `Runde ${round}`
    const before = coverageOf(all, daysFrom(stored))
    assert.deepEqual(coverageOf(all, daysFrom(stored), new Set(), stored), before, at)
    seen.healthy++
    // Die Zeile einer CSV-Datei oder eines Berichts kommt noch einmal dazu. Neben einer echten zweiten, die später gebucht ist,
    // verdeckt der doppelte Betrag deren Gegenprobe; beides zugleich bleibt hier außen vor
    if (truth.some((t) => truth.some((o) => o.day === t.day && o.cents === t.cents && o.name === t.name && o.booked !== t.booked))) continue
    const open = files.filter((f) => f.i.format !== 'camt.053' && f.rows.length > 0)
    const file = open[int(0, open.length - 1)]
    const twice = file?.rows[int(0, file.rows.length - 1)]
    if (!file || !twice || !before || !('from' in before) || !(before.from < twice.day && twice.day < before.to)) continue
    const rows = [...stored, paid(twice.day, twice.cents, file.i.id, twice.name)]
    const said = coverageOf(all, daysFrom(rows), new Set(), rows)
    seen.faulty++
    if (said && 'unbalanced' in said && said.unbalanced.candidate) {
      seen.named++
      assert.deepEqual([said.unbalanced.candidate.bookingDate, said.unbalanced.differenceCents, said.unbalanced.candidate.fileName], [twice.day, twice.cents, file.i.fileName], at)
    } else if (!said || !('unbalanced' in said)) missed.push(`${at}: ${twice.day}, gebucht ${twice.booked}`)
  }
  if (process.env.INV_ROUNDS) console.log(seen, missed.length, missed.slice(0, 12))
  assert.ok(seen.pairs > 500 && seen.late > 500 && seen.lateTwin > 100 && seen.faulty > 500, JSON.stringify(seen))
  assert.ok(missed.length < seen.faulty * 0.3, `${missed.length} von ${seen.faulty} nicht genannt: ${missed.slice(0, 5).join('; ')}`)
})

test('#1409: von einem abgelehnten Auszug bleibt offen, was Auszüge mit Salden nicht enthalten', () => {
  const p = (fromDate: string, toDate: string) => ({ fromDate, toDate })
  const june = p('2025-06-01', '2025-06-30')
  assert.deepEqual(openPeriod(june, []), june)
  assert.equal(openPeriod(june, [june]), null)
  assert.equal(openPeriod(june, [p('2025-06-16', '2025-07-02'), p('2025-05-20', '2025-06-10'), p('2025-06-11', '2025-06-15')]), null)
  assert.deepEqual(openPeriod(june, [p('2025-06-12', '2025-06-30'), p('2025-06-01', '2025-06-10')]), p('2025-06-11', '2025-06-11'))
  // Nur die Mitte: Es bleibt beim ganzen Zeitraum
  assert.deepEqual(openPeriod(june, [p('2025-06-10', '2025-06-20')]), june)
  assert.deepEqual(openPeriod(june, [p('2025-05-01', '2025-05-31'), p('2025-07-01', '2025-07-31')]), june)
})

test('#1437 bestätigt ein Auszug nur Nachgebuchtes aus der Zeit vor seinem Beginn, sagt eine Differenz daneben nichts', () => {
  const month = imp('2025-06-01', '2025-06-30', 0, 85000)
  const day = (date: string, creditCents: number): BankDay => ({ accountId: 'a', date, importId: month.id, entryCount: 1, creditCents, debitCents: 0 })
  const days = [day('2025-06-02', 85000), day('2025-06-20', 5000), day('2025-06-28', 0)]
  // Der zweite brachte nichts Neues; sein Umsatz stand schon da, am 20.06. oder, nachgebucht, am 03.06.
  const second = (known: string): BankImport => ({ ...imp('2025-06-05', '2025-06-25', 0, 5000), skippedDays: [{ day: known, known: true }] })
  const of = (known: string) => coverageOf([month, second(known)], [...days, day('2025-06-03', 0)])
  assert.deepEqual(of('2025-06-03'), { from: '2025-06-01', to: '2025-06-30' })
  const inside = of('2025-06-20')
  assert.ok(inside && 'unbalanced' in inside && inside.unbalanced?.differenceCents === 5000, JSON.stringify(inside))
})

test('#1437 neben Nachgebuchtem und an einem Auszug ohne neue Umsätze: Eine Differenz, die kein Nachbuchen erklärt, bleibt sichtbar', () => {
  // Zwei Mieten vom 02.06. stehen dreimal da; der Monatsauszug zeigt zwei und brachte nur seine Salden
  const [late, later, early] = [imp('2025-06-09', '2025-06-23', 185000, 270000), imp('2025-06-08', '2025-06-13', 185000, 270000), imp('2025-06-01', '2025-06-06', 100000, 185000)]
  const month = (closing: number): BankImport => ({ ...imp('2025-06-01', '2025-06-30', 100000, closing), id: 'monat', skippedDays: [{ day: '2025-06-02', known: true }] })
  const day = (importId: string, date = '2025-06-02', entryCount = 1): BankDay => ({ accountId: 'a', date, importId, entryCount, creditCents: 85000 * entryCount, debitCents: 0 })
  const days = [day(late.id), day(later.id), day(early.id)]
  const of = (closing: number, list = days) => coverageOf([late, later, early, month(closing)], list)
  const said = of(270000)
  assert.ok(said && 'unbalanced' in said && said.unbalanced?.differenceCents === 85000, JSON.stringify(said))
  // Ohne die dritte geht er auf
  assert.deepEqual(of(270000, [day(late.id), day(early.id)]), { from: '2025-06-01', to: '2025-06-30' })
  // In den letzten zwei Wochen kann die Bank eine erst nach seinem Ende gebucht haben, und bei einer Summe aus mehreren weiß es niemand
  const near = (n: number): BankDay[] => days.map((d) => ({ ...d, date: '2025-06-20', entryCount: n }))
  assert.ok(!('unbalanced' in (of(270000, near(1)) ?? {})))
  assert.ok(!('unbalanced' in (of(270000, near(2)) ?? {})))
  // Von zwei privaten am 20.06. kann einer schon gebucht sein: Ihre Summe allein sagt das nicht
  const base = [day(late.id), day(early.id)]
  const mixed = (n: number): BankDay => ({ accountId: 'a', date: '2025-06-20', importId: late.id, entryCount: n, creditCents: 5000, debitCents: 20000 })
  assert.ok(!('unbalanced' in (of(275000, [...base, mixed(2)]) ?? {})))
  assert.ok('unbalanced' in (of(275000, [...base, mixed(1)]) ?? {}))
  // Stehen beide einzeln da, zählt jeder für sich
  const row = (amountCents: number) => ({ bookingDate: '2025-06-20', amountCents, purpose: 'Miete', counterpartyName: null, counterpartyIban: null, importId: late.id })
  const single = (closing: number) => coverageOf([late, later, early, month(closing)], [...base, mixed(2)], new Set(), [row(5000), row(-20000)])
  assert.ok(!('unbalanced' in (single(275000) ?? {})))
  assert.ok('unbalanced' in (single(276000) ?? {}))
  // Mehr als zwei Wochen vor dem Beginn datiert, aber der Auszug zeigt es nachweislich
  const old: BankImport = { ...imp('2025-05-01', '2025-05-31', 70000, 100000), id: 'mai' }
  const shows: BankImport = { ...month(300000), skippedDays: [{ day: '2025-05-10', known: true }, { day: '2025-06-02', known: true }] }
  const may: BankDay = { accountId: 'a', date: '2025-05-10', importId: old.id, entryCount: 1, creditCents: 30000, debitCents: 0 }
  assert.deepEqual(coverageOf([old, late, later, early, shows], [may, ...base]), { from: '2025-05-01', to: '2025-06-30' })
  // Bei mehr als zwölf unsicheren Umsätzen bleibt es ungesagt
  const small = (n: number): BankDay[] => Array.from({ length: n }, (_, k) => ({ accountId: 'a', date: `2025-06-${17 + (k % 7)}`, importId: late.id, entryCount: 1, creditCents: 100, debitCents: 0 }))
  assert.ok('unbalanced' in (of(280000, [...base, ...small(12)]) ?? {}))
  assert.ok(!('unbalanced' in (of(280000, [...base, ...small(13)]) ?? {})))
  // Neben einer CSV-Datei spricht nur die Prüfung auf doppelte Zahlungen (#1404)
  const csv: BankImport = { ...imp('2025-06-01', '2025-06-06', 0, 0), id: 'csv', format: 'csv', openingBalanceCents: null, closingBalanceCents: null }
  const beside = coverageOf([late, later, early, csv, month(270000)], [...base, { ...day(csv.id, '2025-06-04'), creditCents: 700 }])
  assert.ok(!('unbalanced' in (beside ?? {})), JSON.stringify(beside))
})

test('#1437 ein Auszug ohne neue Umsätze nennt eine Differenz auch dann, wenn nichts nachgebucht ist', () => {
  // Zwei Auszüge brachten dieselbe Zahlung, jeder geht für sich auf; der Monatsauszug kennt sie nur einmal
  const [first, second] = [imp('2025-06-01', '2025-06-10', 100000, 185000), imp('2025-06-04', '2025-06-12', 100000, 185000)]
  const month: BankImport = { ...imp('2025-06-01', '2025-06-30', 100000, 185000), id: 'monat', skippedDays: [{ day: '2025-06-05', known: true }] }
  const day = (importId: string): BankDay => ({ accountId: 'a', date: '2025-06-05', importId, entryCount: 1, creditCents: 85000, debitCents: 0 })
  const said = coverageOf([first, second, month], [day(first.id), day(second.id)])
  assert.ok(said && 'unbalanced' in said && said.unbalanced?.differenceCents === 85000, JSON.stringify(said))
  assert.deepEqual(coverageOf([first, second, month], [day(first.id)]), { from: '2025-06-01', to: '2025-06-30' })
})

test('#1462 was ein Auszug selbst zeigt, zählt zu seinen Salden, auch weit vor seinem Beginn oder nach seinem Ende', () => {
  const day = (importId: string, date: string, cents: number): BankDay => ({ accountId: 'a', date, entryCount: 1, creditCents: Math.max(cents, 0), debitCents: Math.max(-cents, 0), importId })
  const [juni, juli] = [imp('2025-06-01', '2025-06-30', 100000, 182000), imp('2025-07-01', '2025-07-31', 182000, 182000)]
  // -30 € mit Buchungstag 12.05. und 850 € vom 05.06.
  const own = [day(juni.id, '2025-05-12', -3000), day(juni.id, '2025-06-05', 85000)]
  assert.deepEqual(coverageOf([juni, juli], own), { from: '2025-06-01', to: '2025-07-31' })
  assert.deepEqual(coverageOf([juni, juli], [day(juni.id, '2025-07-02', -3000), day(juni.id, '2025-06-05', 85000)]), { from: '2025-06-01', to: '2025-07-31' })
  // Fehlt daneben wirklich etwas, steht es da
  const less = imp('2025-06-01', '2025-06-30', 100000, 180000)
  assert.deepEqual(coverageOf([less], own), { unbalanced: { fromDate: '2025-06-01', toDate: '2025-06-30', fileName: 'x.xml', differenceCents: 5000 }, chain: { from: '2025-06-01', to: '2025-06-30' } })
})

test('#1462 eine vor langer Zeit fällige Zeile, die ein anderer Auszug nachtrug, zählt nach dessen Zeitraum', () => {
  const day = (importId: string, date: string, cents: number): BankDay => ({ accountId: 'a', date, entryCount: 1, creditCents: Math.max(cents, 0), debitCents: Math.max(-cents, 0), importId })
  // 10.06., gebucht am 27.06.: im ersten Auszug fehlt sie zu Recht, der zweite brachte sie
  const [a, b] = [imp('2025-06-01', '2025-06-26', 100000, 185000), imp('2025-06-27', '2025-06-30', 185000, 182000)]
  assert.deepEqual(coverageOf([a, b], [day(a.id, '2025-06-05', 85000), day(b.id, '2025-06-10', -3000)]), { from: '2025-06-01', to: '2025-06-30' })
  // Brachte sie ein längerer Auszug, der daneben eine Zeile von vor seinem Beginn zeigt, meldet der kürzere sie nicht als Differenz
  const [little, big] = [imp('2025-05-04', '2025-05-24', 100000, 100000), { ...imp('2025-05-04', '2025-06-04', 100000, 182044), id: 'lang' }]
  assert.deepEqual(coverageOf([little, big], [day(big.id, '2025-05-01', 5000), day(big.id, '2025-05-06', 77044)]), { from: '2025-05-04', to: '2025-06-04' })
  // Beginnt ein längerer Auszug am selben Tag wie der, der sie nachtrug, kann sein Anfangssaldo sie schon enthalten: keine Meldung über 0,00 €
  const [short, long] = [imp('2025-05-14', '2025-05-28', 100000, 72344), { ...imp('2025-05-14', '2025-05-29', 72344, 72344), id: 'lang' }]
  assert.deepEqual(coverageOf([short, long], [day(short.id, '2025-05-07', -27656)]), { from: '2025-05-14', to: '2025-05-29' })
})

const daySum = (importId: string, date: string, cents: number): BankDay => ({ accountId: 'a', date, entryCount: 1, creditCents: Math.max(cents, 0), debitCents: Math.max(-cents, 0), importId })
test('#1546 ein Auszug ohne neue Umsätze zählt mit, wenn nur er einen Tag enthält', () => {
  const known = (i: BankImport, id: string, day: string): BankImport => ({ ...i, id, skippedDays: [{ day, known: true }] })
  // Nur der dritte enthält den 13.07.; sein Umsatz vom 20.07. war schon da
  const [a, c] = [imp('2025-07-01', '2025-07-12', 500, 500), imp('2025-07-14', '2025-08-02', 500, 600)]
  const b = known(imp('2025-07-13', '2025-08-01', 500, 600), 'b', '2025-07-20')
  assert.deepEqual(coverageOf([a, c, b], [daySum(c.id, '2025-07-20', 100)]), { from: '2025-07-01', to: '2025-08-02' })
  // Nur der zweite enthält den ersten Tag des Kontos
  const first = imp('2025-06-22', '2025-07-11', 500, 600)
  const earlier = known(imp('2025-06-21', '2025-07-07', 500, 600), 'frueher', '2025-06-25')
  for (const list of [[first, earlier], [earlier, first]]) assert.deepEqual(coverageOf(list, [daySum(first.id, '2025-06-25', 100)]), { from: '2025-06-21', to: '2025-07-11' })
})

test('#1546 passt ein Auszug ohne neue Umsätze mit seinem ersten Tag nicht zu den anderen, reißt er weiter keine Lücke auf (#1437)', () => {
  const [a, b] = [imp('2025-06-02', '2025-06-04', 1000, 800), imp('2025-06-06', '2025-06-09', 800, 500)]
  // Der eine nennt andere Salden (Nachgebuchtes), der andere passt, sein Anfangssaldo ist aber der vom Abend des 03.06.
  const late: BankImport = { ...imp('2025-06-02', '2025-06-08', 1100, 600), id: 'spaet', skippedDays: [{ day: '2025-06-03', known: true }, { day: '2025-06-07', known: true }] }
  const good: BankImport = { ...imp('2025-06-03', '2025-06-09', 800, 500), id: 'gut', skippedDays: [{ day: '2025-06-07', known: true }] }
  const said = coverageOf([a, b, late, good], [daySum(a.id, '2025-06-03', -200), daySum(b.id, '2025-06-07', -300)])
  assert.ok(said && !('gapAfter' in said), JSON.stringify(said))
})

// Orakel: die Menge der Tage, die ein Auszug enthält. Die Salden kommen alle aus denselben Umsätzen, die Saldenkette geht also immer
// auf, und eine Lücke ist genau ein Tag, den kein Auszug enthält; genannt wird die jüngste.
test('#1546 Invariante: „lückenlos“ und die Lücke stimmen mit den Tagen der Auszüge überein, in jeder Reihenfolge des Einlesens', () => {
  const seen = { whole: 0, gap: 0, onlyBalances: 0, needed: 0 }
  for (let seed = Number(process.env.INV_FROM ?? 1); seed <= Number(process.env.INV_TO ?? 4000); seed++) {
    const dice = makeDice(seed * 7919 + 5)
    const day = (n: number): string => addIsoDays('2025-06-01', n)
    const length = 8 + dice(30)
    const amounts = Array.from({ length }, () => (dice(3) === 0 ? (dice(3) - 1 || 1) * (1 + dice(3)) * 100 : 0))
    const before = (n: number): number => 1000 + amounts.slice(0, n).reduce((x, y) => x + y, 0)
    const owner = new Map<number, string>()
    const spans = Array.from({ length: 2 + dice(6) }, (_, k) => {
      const from = dice(length)
      return { id: `i${k}`, from, to: Math.min(length - 1, from + dice(12)) }
    })
    // In der Reihenfolge des Einlesens: Einen Umsatz bringt der erste Auszug, der ihn zeigt, jeder spätere bestätigt ihn nur
    const imports = spans.map(({ id, from, to }): BankImport => {
      const known: { day: string; known: true }[] = []
      for (let n = from; n <= to; n++) {
        if (amounts[n] === 0) continue
        if (owner.has(n)) known.push({ day: day(n), known: true })
        else owner.set(n, id)
      }
      return { ...imp(day(from), day(to), before(from), before(to + 1)), id, skippedDays: known.length > 0 ? known : null }
    })
    const days = [...owner].map(([n, id]) => daySum(id, day(n), amounts[n] ?? 0))
    const covers = (list: typeof spans, n: number): boolean => list.some((s) => s.from <= n && n <= s.to)
    const expected = (list: typeof spans): unknown => {
      const to = Math.max(...list.map((s) => s.to))
      let from = to
      while (covers(list, from - 1)) from--
      const earlier = Math.max(...list.filter((s) => s.to < from).map((s) => s.to))
      return earlier === -Infinity ? { from: day(from), to: day(to) } : { gapAfter: day(earlier), gapBefore: day(from) }
    }
    const want = expected(spans)
    assert.deepEqual(coverageOf(imports, days), want, `Startwert ${seed}: ${JSON.stringify(imports.map((i) => [i.id, i.fromDate, i.toDate, i.openingBalanceCents, i.closingBalanceCents, i.skippedDays?.map((s) => s.day)]))}, ${JSON.stringify(days.map((d) => [d.date, d.importId, d.creditCents - d.debitCents]))}`)
    if (typeof want === 'object' && want !== null && 'gapAfter' in want) seen.gap++
    else seen.whole++
    const silent = spans.filter((s, k) => imports[k]?.skippedDays && !days.some((d) => d.importId === s.id))
    if (silent.length > 0) seen.onlyBalances++
    if (silent.some((s) => spans.length > 1 && JSON.stringify(expected(spans.filter((x) => x !== s))) !== JSON.stringify(want))) seen.needed++
  }
  assert.ok(Object.values(seen).every((n) => n > 100) || process.env.INV_TO !== undefined, JSON.stringify(seen))
})

// #1555: Nach der Rücknahme eines Auszugs fehlen die Umsätze, die nur er gebracht hatte. Wo die übrigen Auszüge sich überlappen,
// ging deren Saldo dann nicht mehr auf, und gemeldet wurde eine Lücke zwischen Auszügen, die jeden Tag abdecken. Von Hand:
// A 01.06. bis 11.06. (zuerst eingelesen, bringt −3,00 € am 10.06.), B 08.06. bis 13.06. (16,00 € − 3,00 € + 1,00 € am 12.06. =
// 14,00 €), C 11.06. bis 16.06. (13,00 € + 1,00 € − 3,00 € am 14.06. = 11,00 €). A wird zurückgenommen.
test('#1555 nach der Rücknahme eines Auszugs: fehlende Tage werden genannt, keine Lücke zwischen Auszügen, die alle Tage abdecken', () => {
  const a = { ...imp('2025-06-01', '2025-06-11', 1600, 1300), id: 'a' }
  const b = { ...imp('2025-06-08', '2025-06-13', 1600, 1400), id: 'b', fileName: 'b.xml', skippedDays: [{ day: '2025-06-10', known: true as const }] }
  const c = { ...imp('2025-06-11', '2025-06-16', 1300, 1100), id: 'c', skippedDays: [{ day: '2025-06-12', known: true as const }] }
  const [fromA, fromB, fromC] = [daySum('a', '2025-06-10', -300), daySum('b', '2025-06-12', 100), daySum('c', '2025-06-14', -300)]
  assert.deepEqual(coverageOf([a, b, c], [fromA, fromB, fromC]), { from: '2025-06-01', to: '2025-06-16' })
  assert.deepEqual(coverageOf([b, c], [fromB, fromC]), { lost: { days: ['2025-06-10'], fileName: 'b.xml' } })
  // Eine wirkliche Lücke davor geht vor: Sie sagt, welcher Auszug fehlt
  const early = { ...imp('2025-05-20', '2025-06-05', 1600, 1600), id: 'früh' }
  assert.deepEqual(coverageOf([early, b, c], [fromB, fromC]), { gapAfter: '2025-06-05', gapBefore: '2025-06-08' })
  // Ein Auszug, der nach der Rücknahme nichts Eigenes mehr hat, zählt mit seinen Tagen: 02.06. bis 12.06. neben 07.06. bis 13.06.
  const silent = { ...imp('2025-06-02', '2025-06-12', 1000, 1500), id: 'still', fileName: 'still.xml', skippedDays: [{ day: '2025-06-02', known: true as const }, { day: '2025-06-10', known: true as const }] }
  const later = { ...imp('2025-06-07', '2025-06-13', 1300, 1500), id: 'später' }
  assert.deepEqual(coverageOf([later, silent], [daySum('später', '2025-06-10', 200)]), { lost: { days: ['2025-06-02'], fileName: 'still.xml' } })
})

test('#1555 Invariante: nach der Rücknahme eines Auszugs lückenlos, die wirkliche Lücke oder die fehlenden Tage, nie eine andere Lücke', () => {
  const seen = { whole: 0, gap: 0, lost: 0, lostBesideGap: 0 }
  for (let seed = Number(process.env.INV_FROM ?? 1); seed <= Number(process.env.INV_TO ?? 4000); seed++) {
    const dice = makeDice(seed * 7919 + 5)
    const day = (n: number): string => addIsoDays('2025-06-01', n)
    const length = 8 + dice(30)
    const amounts = Array.from({ length }, () => (dice(3) === 0 ? (dice(3) - 1 || 1) * (1 + dice(3)) * 100 : 0))
    const before = (n: number): number => 1000 + amounts.slice(0, n).reduce((x, y) => x + y, 0)
    const owner = new Map<number, string>()
    const spans = Array.from({ length: 2 + dice(6) }, (_, k) => {
      const from = dice(length)
      return { id: `i${k}`, from, to: Math.min(length - 1, from + dice(12)) }
    })
    const imports = spans.map(({ id, from, to }): BankImport => {
      const known: { day: string; known: true }[] = []
      for (let n = from; n <= to; n++) {
        if (amounts[n] === 0) continue
        if (owner.has(n)) known.push({ day: day(n), known: true })
        else owner.set(n, id)
      }
      return { ...imp(day(from), day(to), before(from), before(to + 1)), id, skippedDays: known.length > 0 ? known : null }
    })
    // Einer wird zurückgenommen: Seine Umsätze sind fort, die anderen kennen deren Tage nur noch aus `skippedDays`
    const undone = spans[dice(spans.length)] ?? assert.fail('kein Auszug')
    const rest = spans.filter((s) => s !== undone)
    const days = [...owner].filter(([, id]) => id !== undone.id).map(([n, id]) => daySum(id, day(n), amounts[n] ?? 0))
    const covers = (n: number): boolean => rest.some((s) => s.from <= n && n <= s.to)
    const to = Math.max(...rest.map((s) => s.to))
    let from = to
    while (covers(from - 1)) from--
    const earlier = Math.max(...rest.filter((s) => s.to < from).map((s) => s.to))
    // Tage in der lückenlosen Strecke, deren Umsatz nur der zurückgenommene gespeichert hatte
    const lost = [...owner].filter(([n, id]) => id === undone.id && n >= from && n <= to).map(([n]) => day(n)).sort()
    const got = coverageOf(imports.filter((i) => i.id !== undone.id), days)
    const where = `Startwert ${seed}, ohne ${undone.id}: ${JSON.stringify(imports.map((i) => [i.id, i.fromDate, i.toDate, i.openingBalanceCents, i.closingBalanceCents, i.skippedDays?.map((s) => s.day)]))}, ${JSON.stringify(days.map((d) => [d.date, d.importId, d.creditCents - d.debitCents]))}`
    if (earlier !== -Infinity) {
      assert.deepEqual(got, { gapAfter: day(earlier), gapBefore: day(from) }, where)
      seen.gap++
      if (lost.length > 0) seen.lostBesideGap++
    } else if (lost.length === 0) {
      assert.deepEqual(got, { from: day(from), to: day(to) }, where)
      seen.whole++
    } else {
      // Genannt werden die fehlenden Tage einer Datei, die sie enthält; alle sind wirklich fort
      if (got === null || !('lost' in got)) assert.fail(`${where}: ${JSON.stringify(got)} statt fehlender Tage ${lost.join(', ')}`)
      assert.ok(got.lost.days.length > 0 && got.lost.days.every((d) => lost.includes(d)), `${where}: ${JSON.stringify(got)}`)
      seen.lost++
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 100) || process.env.INV_TO !== undefined, JSON.stringify(seen))
})
