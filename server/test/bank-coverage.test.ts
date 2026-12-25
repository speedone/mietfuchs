// „Konto lückenlos eingelesen“ (#188): coverageOf über die Importe eines Kontos, dazu die Erkennung eines Auszugs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { coverageOf, openDaysOf } from '../src/bank/coverage.ts'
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
