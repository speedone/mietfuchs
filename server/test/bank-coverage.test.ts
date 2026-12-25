// „Konto lückenlos eingelesen“ (#188): coverageOf über die Importe eines Kontos, dazu die Erkennung eines Auszugs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { coverageOf, openDaysOf } from '../src/bank/coverage.ts'
import { looksLikeBankFile } from '../src/bank/read.ts'
import { readMt940 } from '../src/bank/mt940.ts'
import type { BankImport } from '../src/bank/model.ts'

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
