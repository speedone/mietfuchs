// Nummer einer sonstigen Forderung (#1250): Vorschlag, Prüfung, Vergleich und was davon in den Verwendungszweck darf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLAIM_NUMBER_MAX, claimNumberOf, claimNumberProblem, isOwnClaimNumber, purposeNumber, sameClaimNumber, suggestedClaimNumber } from '../../shared/claimNumber.ts'

test('Vorschlag: eigenes Kürzel, Tag und Uhrzeit; vergeben heißt nächste Sekunde', () => {
  const now = new Date(2026, 11, 24, 9, 30, 59)
  assert.equal(suggestedClaimNumber(now, []), 'F-20261224-093059')
  assert.equal(suggestedClaimNumber(now, ['f-20261224-093059 ', 'F-20261224-093100']), 'F-20261224-093101')
  assert.ok(isOwnClaimNumber(suggestedClaimNumber(now, [])))
  for (const other of ['F-1', '2026-12', 'HS4K-B-2026-M7K3-20270115093012', 'F-20261224-0930599']) assert.equal(isOwnClaimNumber(other), false, other)
})

test('Prüfung: frei, einzeilig, höchstens 40 Zeichen, nichts Unsichtbares; leer heißt keine', () => {
  assert.equal(claimNumberOf('  RE  12 '), 'RE 12')
  for (const good of ['', '12', '2026/0017', 'Büro-3', 'x'.repeat(CLAIM_NUMBER_MAX)]) assert.equal(claimNumberProblem(good), null, good)
  assert.match(claimNumberProblem('x'.repeat(CLAIM_NUMBER_MAX + 1)) ?? '', /höchstens 40 Zeichen/)
  assert.match(claimNumberProblem('12\u200b3') ?? '', /nicht zu sehen/)
  assert.match(claimNumberProblem('---') ?? '', /Buchstaben oder eine Ziffer/)
  assert.ok(sameClaimNumber('re 12', 'RE  12 '))
  assert.equal(sameClaimNumber('', ''), false)
})

test('Verwendungszweck: nur, was eine Überweisung unverändert überträgt und keine Miete oder Kaution nennt', () => {
  assert.equal(purposeNumber('F-20261224-093012'), 'F-20261224-093012')
  assert.equal(purposeNumber('2026/0017'), '2026/0017')
  for (const no of ['', 'A#12', 'Kaution 3', 'Miete-12', 'Pacht 1', undefined]) assert.equal(purposeNumber(no), null, String(no))
})
