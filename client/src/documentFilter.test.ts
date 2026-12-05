// Suche und Filter der Ablage (Praxisrunde B zu #802), ohne Seitenaufbau: Der Aufbau der Seite wird neu besprochen, die
// Regel passt in jeden.
import { describe, expect, test } from 'vitest'
import type { StoredDocument } from '../../shared/types.ts'
import { EMPTY_DOCUMENT_FILTER, documentYears, filterDocuments } from './documentFilter'

const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Objekt', kind: 'sonstiges',
  date: '2026-01-01', title: 'Titel', file: null, originalName: null, mimeType: null, sizeBytes: null, sha256: null,
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: false, createdAt: '2026-01-01T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const docs = [
  doc({ id: 'a', kind: 'mietvertrag', tenancyId: 't1', title: 'Vertrag Schulz', date: '2020-01-01', subjectLabel: 'Mietverhältnis Wohnung 1. OG links' }),
  doc({ id: 'b', kind: 'foto', unitId: 'u1', title: 'Decke', originalName: 'IMG_4711.jpg', file: 'x-IMG_4711.jpg', date: '2026-06-10', subjectLabel: 'Schaden: Wasserfleck' }),
  doc({ id: 'c', kind: 'notiz', title: 'Notiz', text: 'Wasserhahn tropft', date: '2026-08-15' }),
  doc({ id: 'd', kind: 'pruefnachweis', unitId: 'u2', title: 'Bericht', date: '2025-03-15' }),
]
const tenancyUnit = new Map([['t1', 'u1']])

describe('Suche', () => {
  test('über Titel, Art, Bezug, Dateiname und Text einer Notiz, ohne Groß- und Kleinschreibung', () => {
    const find = (query: string) => filterDocuments(docs, { ...EMPTY_DOCUMENT_FILTER, query }, tenancyUnit).map((d) => d.id)
    expect(find('schulz')).toEqual(['a'])
    expect(find('Prüfnachweis')).toEqual(['d'])
    expect(find('wasserfleck')).toEqual(['b'])
    expect(find('img_4711')).toEqual(['b'])
    expect(find('tropft')).toEqual(['c'])
    expect(find('  ')).toEqual(['a', 'b', 'c', 'd'])
    // Mehrere Wörter: jedes muss vorkommen
    expect(find('foto decke')).toEqual(['b'])
    expect(find('foto vertrag')).toEqual([])
  })
})

describe('Filter', () => {
  test('nach Art, Mietverhältnis, Wohnung (samt ihrer Mietverhältnisse) und Jahr', () => {
    const only = (patch: Partial<typeof EMPTY_DOCUMENT_FILTER>) => filterDocuments(docs, { ...EMPTY_DOCUMENT_FILTER, ...patch }, tenancyUnit).map((d) => d.id)
    expect(only({ kind: 'foto' })).toEqual(['b'])
    expect(only({ tenancyId: 't1' })).toEqual(['a'])
    expect(only({ unitId: 'u1' })).toEqual(['a', 'b'])
    expect(only({ year: '2026' })).toEqual(['b', 'c'])
    expect(only({ unitId: 'u1', year: '2026' })).toEqual(['b'])
  })

  test('Jahre zur Auswahl, das jüngste zuerst', () => {
    expect(documentYears(docs)).toEqual(['2026', '2025', '2020'])
  })
})
