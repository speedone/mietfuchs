// Die Ansicht einer Runde der Mieterhöhung (#1154), rein: Zeilen, Zusammenfassung, Tabelle, Druck und Datei. Alles aus den Schreiben
// von `GET /api/rent-increase-rounds`; gerechnet wird nur die Summe dessen, was vereinbart ist. „Vereinbart“ ist allein, was
// der Mieter zugestimmt hat (Schweigen ist keine Zustimmung). Eine Indexmiete wirkt ohne Zustimmung und zählt deshalb für sich.
import { isArchived } from '../../shared/archive.ts'
import { foldSearch } from '../../shared/search.ts'
import { fmtDate, fmtEuro } from './api'
import { monthLabel } from './monthText'
import { RENT_INCREASE_STATUS_LABELS } from './rentIncreaseLetterForm'
import { compareLabel, type TableFilter, type TableSpec } from './tableView'
import type { RentIncreaseRound, RentIncreaseRoundLetter, RentIncreaseRounds } from '../../shared/types.ts'

// Der Weg zur ersten Runde (#1154), im Überblick und im Fenster der Runden: ab zwei Schreiben, denn eines allein ist keine.
export const FORM_ROUND_LABEL = 'Schreiben zu einer Runde zusammenfassen …'
export const canFormRound = (data: Pick<RentIncreaseRounds, 'rounds' | 'letters'>): boolean => data.rounds.length === 0 && data.letters.length >= 2

export type RoundRow = RentIncreaseRoundLetter & {
  statusLabel: string
  // Die Miete, der zugestimmt ist, und was sie mehr bringt; sonst `null`
  agreedRentCents: number | null
  moreCents: number | null
  // Der Mehrbetrag einer versandten Indexanpassung
  indexCents: number | null
  // Monat der neuen Miete; ohne nach Ablehnung und Rücknahme
  from: string | null
  // Mietverhältnis beendet oder Objekt archiviert: Der Mehrbetrag kommt nicht mehr
  over: boolean
  notes: string[]
}

const isIndexSent = (l: Pick<RentIncreaseRoundLetter, 'kind' | 'status'>): boolean => l.kind === 'index' && l.status === 'sent'
const isAgreed = (l: Pick<RentIncreaseRoundLetter, 'status'>): boolean => l.status === 'agreed' || l.status === 'partial'
const isOpen = (l: Pick<RentIncreaseRoundLetter, 'kind' | 'status'>): boolean => l.status === 'draft' || (l.status === 'sent' && l.kind !== 'index')

// Dieselben drei Abschnitte wie „Demnächst fällig“ (upcomingDeadlines.ts, `stage`)
function deadline(l: RentIncreaseRoundLetter, today: string): string[] {
  const c = l.consent
  if (!c) return []
  if (today <= c.consentEndOnWorkday) return [`Zustimmungsfrist bis ${fmtDate(c.consentEndOnWorkday)}`]
  if (today <= c.suitEnd) return [`Zustimmungsfrist am ${fmtDate(c.consentEndOnWorkday)} abgelaufen, Klage möglich bis ${fmtDate(c.suitEnd)}`]
  return [`Klagefrist am ${fmtDate(c.suitEnd)} abgelaufen`]
}

export function roundRows(letters: readonly RentIncreaseRoundLetter[], roundId: string, today: string): RoundRow[] {
  return letters.filter((l) => l.roundId === roundId).map((l) => {
    const agreedRentCents = l.status === 'agreed' ? l.toCents : l.status === 'partial' ? l.agreedCents : null
    const indexCents = isIndexSent(l) ? l.toCents - l.fromCents : null
    const ended = l.tenancyEnd !== null && l.tenancyEnd < today
    return {
      ...l,
      statusLabel: RENT_INCREASE_STATUS_LABELS[l.status],
      agreedRentCents,
      moreCents: agreedRentCents !== null ? agreedRentCents - l.fromCents : null,
      indexCents,
      from: l.status === 'refused' || l.status === 'withdrawn' ? null : l.effectiveFrom,
      over: ended || isArchived(l),
      notes: [
        ...deadline(l, today),
        ...(indexCents !== null ? [`Indexmiete: wirkt ohne Zustimmung, ${fmtEuro(indexCents)} mehr im Monat`] : l.kind === 'index' ? ['Indexmiete'] : []),
        ...(l.tenancyEnd !== null ? [`${ended ? 'Ausgezogen' : 'Auszug'} zum ${fmtDate(l.tenancyEnd)}`] : []),
        ...(isArchived(l) ? [`Objekt archiviert zum ${fmtDate(l.archivedOn ?? '')}`] : []),
      ],
    }
  })
}

const sum = (list: readonly (number | null)[]): number => list.reduce<number>((a, c) => a + (c ?? 0), 0)

// „wie viele haben zugestimmt, wie viele sind offen, vereinbarter Mehrbetrag im Monat“, als Sätze über der Tabelle.
export function roundSummary(rows: readonly RoundRow[]): string[] {
  const n = (test: (r: RoundRow) => boolean): number => rows.filter(test).length
  const [agreed, partial, open, draft, refused, withdrawn, index] = [n(isAgreed), n((r) => r.status === 'partial'), n(isOpen), n((r) => r.status === 'draft'), n((r) => r.status === 'refused'), n((r) => r.status === 'withdrawn'), n(isIndexSent)]
  const part = (some: number, all: number, word: string): string => (some === 0 ? '' : some === all ? ` (${word})` : ` (davon ${some} ${word})`)
  const counts = [
    `${agreed} zugestimmt${part(partial, agreed, 'teilweise')}`, `${open} offen${part(draft, open, 'noch als Entwurf')}`,
    ...(refused > 0 ? [`${refused} abgelehnt`] : []), ...(withdrawn > 0 ? [`${withdrawn} zurückgezogen`] : []),
    ...(index > 0 ? [`${index} Indexmiete${index === 1 ? '' : 'n'} ohne Zustimmung wirksam`] : []),
  ]
  const over = rows.filter((r) => r.over && r.moreCents !== null)
  return [
    `${rows.length} Schreiben: ${counts.join(', ')}.`,
    agreed === 0 ? 'Vereinbart ist noch nichts.' : `Vereinbarter Mehrbetrag: ${fmtEuro(sum(rows.map((r) => r.moreCents)))} im Monat${over.length > 0 ? `, davon ${fmtEuro(sum(over.map((r) => r.moreCents)))} aus beendeten Mietverhältnissen oder archivierten Objekten` : ''}.`,
    ...(index > 0 ? [`Dazu aus der Indexmiete: ${fmtEuro(sum(rows.map((r) => r.indexCents)))} im Monat.`] : []),
  ]
}

const FILTERS: TableFilter<RoundRow>[] = [
  { id: 'agreed', label: 'Zugestimmt', group: 'Stand', test: isAgreed },
  { id: 'open', label: 'Offen', group: 'Stand', test: isOpen },
  { id: 'not', label: 'Abgelehnt oder zurückgezogen', group: 'Stand', test: (r) => r.status === 'refused' || r.status === 'withdrawn' },
  { id: 'index', label: 'Indexmiete, ohne Zustimmung wirksam', group: 'Stand', test: isIndexSent },
]
// Was zu erledigen ist zuerst
const STATUS_ORDER = { draft: 0, sent: 1, partial: 2, agreed: 3, refused: 4, withdrawn: 5 } as const
export const severalProperties = (rows: readonly Pick<RoundRow, 'propertyId'>[]): boolean => new Set(rows.map((r) => r.propertyId)).size > 1

export function roundSpec(rows: readonly RoundRow[]): TableSpec<RoundRow> {
  const several = severalProperties(rows)
  return {
    key: (r) => r.id,
    text: (r) => [r.tenantName, r.unitName, r.propertyName].join(' '),
    columns: [
      ...(several ? [{ id: 'property', label: 'Objekt', value: (r: RoundRow) => r.propertyName, then: (r: RoundRow) => r.unitName }] : []),
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'status', label: 'Stand', value: (r) => STATUS_ORDER[r.status], then: (r) => r.tenantName, show: (r) => r.statusLabel },
      { id: 'before', label: 'Bisherige Miete', value: (r) => r.fromCents, format: 'cents' },
      { id: 'wanted', label: 'Verlangte Miete', value: (r) => r.toCents, format: 'cents' },
      { id: 'agreed', label: 'Vereinbarte Miete', value: (r) => r.agreedRentCents, format: 'cents' },
      { id: 'more', label: 'Mehrbetrag', value: (r) => r.moreCents, format: 'cents', in: ['print', 'csv'] },
      { id: 'received', label: 'Zugang', value: (r) => r.receivedOn, format: 'date' },
      { id: 'from', label: 'Neue Miete ab', value: (r) => r.from, show: (r) => (r.from ? monthLabel(r.from) : null) },
      { id: 'hint', label: 'Hinweis', value: (r) => r.notes.join('; ') || null, in: ['print', 'csv'] },
    ],
    filters: FILTERS,
    groupings: [
      ...(several ? [{ id: 'property', label: 'Objekt', of: (r: RoundRow) => ({ key: r.propertyId, label: r.propertyName }) }] : []),
      { id: 'status', label: 'Stand', of: (r) => { const order = FILTERS.findIndex((f) => f.test(r)); const f = FILTERS[order]; return f ? { key: f.id, label: f.label, order } : null } },
    ],
    sums: [{ label: 'Vereinbarter Mehrbetrag', format: 'cents', of: (list) => (list.some((r) => r.moreCents !== null) ? sum(list.map((r) => r.moreCents)) : null) }],
  }
}

const inRound = (letters: readonly RentIncreaseRoundLetter[], id: string): number => letters.filter((l) => l.roundId === id).length
export const roundOptions = (rounds: readonly RentIncreaseRound[], letters: readonly RentIncreaseRoundLetter[]): { id: string; label: string }[] =>
  rounds.map((r) => ({ id: r.id, label: `${r.name} (${inRound(letters, r.id)} Schreiben)` }))

// Welche Schreiben sich zuordnen lassen: alle außer denen dieser Runde (`null`: eine neue Runde, also alle). Wer schon in
// einer anderen steht, wechselt; das sagt die Zeile.
export type AssignOption = { id: string; label: string; note: string; search: string }
export function assignable(letters: readonly RentIncreaseRoundLetter[], rounds: readonly RentIncreaseRound[], roundId: string | null): AssignOption[] {
  const names = new Map(rounds.map((r) => [r.id, r.name]))
  return letters.filter((l) => roundId === null || l.roundId !== roundId)
    .sort((a, b) => (a.createdOn === b.createdOn ? compareLabel(a.tenantName, b.tenantName) : a.createdOn < b.createdOn ? 1 : -1))
    .map((l) => {
      const now = l.roundId !== null ? names.get(l.roundId) : undefined
      const label = `${l.tenantName}, ${l.propertyName}, ${l.unitName}`
      return {
        id: l.id, label, search: foldSearch(label),
        note: `${RENT_INCREASE_STATUS_LABELS[l.status]}, ab ${monthLabel(l.effectiveFrom)}, ${fmtEuro(l.fromCents)} auf ${fmtEuro(l.toCents)}${now !== undefined ? `, bisher in „${now}“` : ''}`,
      }
    })
}
