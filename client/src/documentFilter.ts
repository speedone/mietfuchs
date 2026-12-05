// Suche und Filter der Ablage (Praxisrunde B zu #802) als reine Regel, ohne Seitenaufbau (documentFilter.test.ts): Der
// Aufbau der Seite „Unterlagen“ wird neu besprochen, die Regel passt in jeden. Gesucht wird über Titel, Art in Worten, Bezug
// in Worten, Dateinamen und den Text einer Notiz; jedes Wort der Suche muss vorkommen. Die Wohnung umfasst die Dokumente
// ihrer Mietverhältnisse (wie `GET /api/documents?unit=`).
import type { DocumentKind, StoredDocument } from '../../shared/types.ts'
import { documentKindLabel } from './documentForm'
import { searchQuery, searchText } from './searchText'

export type DocumentFilter = { query: string; kind: DocumentKind | ''; tenancyId: string; unitId: string; year: string }
export const EMPTY_DOCUMENT_FILTER: DocumentFilter = { query: '', kind: '', tenancyId: '', unitId: '', year: '' }

const haystack = (d: StoredDocument): string =>
  searchText([d.title, documentKindLabel(d.kind), d.subjectLabel, d.originalName ?? '', d.file ?? '', d.text ?? ''].join(' '))

export function filterDocuments<T extends StoredDocument>(docs: readonly T[], filter: DocumentFilter, tenancyUnit: ReadonlyMap<string, string>): T[] {
  const words = searchQuery(filter.query).split(/\s+/).filter((w) => w !== '')
  return docs.filter((d) => {
    if (filter.kind !== '' && d.kind !== filter.kind) return false
    if (filter.tenancyId !== '' && d.tenancyId !== filter.tenancyId) return false
    if (filter.unitId !== '' && d.unitId !== filter.unitId && !(d.tenancyId !== null && tenancyUnit.get(d.tenancyId) === filter.unitId)) return false
    if (filter.year !== '' && !d.date.startsWith(filter.year)) return false
    if (words.length === 0) return true
    const text = haystack(d)
    return words.every((w) => text.includes(w))
  })
}

// Die Jahre der Dokumente für eine Auswahl, das jüngste zuerst.
export const documentYears = (docs: readonly Pick<StoredDocument, 'date'>[]): string[] =>
  [...new Set(docs.map((d) => d.date.slice(0, 4)))].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
