// Regeln der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 6, 7.1, 14.4):
// Arten, Voreinstellungen, Belegnummer, Geltung im Jahr. Rein, ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultPermanent, DOCUMENT_KINDS, formatSerial, inTaxZipByDefault, OFFERED_DOCUMENT_KINDS, validIn } from '../../shared/documents.ts'
import type { StoredDocument } from '../../shared/types.ts'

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

test('Belegnummer (Entwurf 7.1): vierstellig mit Nullen, darüber ungekürzt', () => {
  assert.deepEqual([1, 7, 142, 9999, 12345].map(formatSerial), ['0001', '0007', '0142', '9999', '12345'])
})

test('gilt dauerhaft, vorbelegt nach Art (Entwurf 6, 14.4): Verträge, Haus und Finanzierung, Versicherung', () => {
  const permanent = DOCUMENT_KINDS.filter(defaultPermanent)
  assert.deepEqual([...permanent].sort(), ['darlehen', 'energieausweis', 'grundbuch', 'kaufvertrag', 'kuendigung', 'mietvertrag', 'nachtrag', 'stellplatzvertrag', 'teilungserklaerung', 'versicherung'])
})

type Validity = Pick<StoredDocument, 'permanent' | 'validUntil' | 'date' | 'tenancyId' | 'kind'>
const years = (doc: Validity, tenancy?: { start: string, end: string | null }): number[] =>
  [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2030, 2033].filter((y) => validIn(doc, y, tenancy))

test('Geltung im Jahr: Vertragsarten gelten in jedem Jahr ihres Mietverhältnisses, Nachtrag und Kündigung erst ab ihrem Datum', () => {
  const t = { start: '2019-04-01', end: '2023-06-30' }
  // Durchsicht Steuer T3: Eine Kündigung von 2023 gehört nicht ins Steuer-ZIP von 2019; nur der Mietvertrag selbst gilt
  // ab Beginn des Mietverhältnisses, auch wenn er vorher unterschrieben ist.
  assert.deepEqual(years({ kind: 'kuendigung', permanent: true, validUntil: null, date: '2023-03-01', tenancyId: 't' }, t), [2023])
  assert.deepEqual(years({ kind: 'nachtrag', permanent: true, validUntil: null, date: '2021-06-01', tenancyId: 't' }, t), [2021, 2022, 2023])
  assert.deepEqual(years({ kind: 'mietvertrag', permanent: true, validUntil: null, date: '2019-03-01', tenancyId: 't' }, { start: '2019-04-01', end: null }), [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2030, 2033])
  // Ohne lesbares Mietverhältnis (gelöscht): nur das Jahr des Datums, wie bisher im Steuer-ZIP.
  assert.deepEqual(years({ kind: 'mietvertrag', permanent: true, validUntil: null, date: '2021-02-15', tenancyId: null }), [2021])
  // Abgewählt: nur das Jahr des Datums.
  assert.deepEqual(years({ kind: 'mietvertrag', permanent: false, validUntil: null, date: '2021-02-15', tenancyId: 't' }, t), [2021])
})

test('Geltung im Jahr: übrige dauerhafte ab dem Datum bis „gültig bis“, sonst nur im Jahr des Datums', () => {
  assert.deepEqual(years({ kind: 'energieausweis', permanent: true, validUntil: '2032-05-01', date: '2022-05-02', tenancyId: null }), [2022, 2023, 2024, 2025, 2030])
  assert.deepEqual(years({ kind: 'versicherung', permanent: true, validUntil: null, date: '2020-01-10', tenancyId: null }), [2020, 2021, 2022, 2023, 2024, 2025, 2030, 2033])
  assert.deepEqual(years({ kind: 'foto', permanent: false, validUntil: null, date: '2025-07-01', tenancyId: null }), [2025])
})
