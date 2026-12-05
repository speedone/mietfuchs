// Regeln der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 6, 7.1, 14.4):
// Arten, Voreinstellungen, Belegnummer, Geltung im Jahr. Rein, ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOCUMENT_KINDS, inTaxZipByDefault, OFFERED_DOCUMENT_KINDS } from '../../shared/documents.ts'

test('Arten: die neuen Arten von Haus und Finanzierung, „Abrechnung“ legt nur Mietfuchs an', () => {
  for (const kind of ['kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'energieausweis', 'bescheid'] as const) {
    assert.ok(OFFERED_DOCUMENT_KINDS.includes(kind), kind)
  }
  assert.ok(DOCUMENT_KINDS.includes('abrechnung'))
  assert.ok(!OFFERED_DOCUMENT_KINDS.includes('abrechnung'))
})

test('Steuer-ZIP vorbelegt (Entwurf 14.4): Kaufvertrag, Darlehen, Bescheid ja; Grundbuch, Teilungserklärung, Energieausweis nein', () => {
  assert.deepEqual(
    (['kaufvertrag', 'darlehen', 'bescheid', 'grundbuch', 'teilungserklaerung', 'energieausweis', 'versicherung', 'mietvertrag'] as const).map(inTaxZipByDefault),
    [true, true, true, false, false, false, false, true],
  )
})
