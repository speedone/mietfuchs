// Die Dokumentenablage (#802, #192, Entwurf Abschnitt 11): Arten, Grenzen und Regeln, die Server und Oberfläche teilen.
// Die Beschriftungen stehen im Client (client/src/documentForm.ts), die Datei- und Sperrregeln im Server
// (server/src/documents.ts, server/src/retention.ts).
import type { DocumentKind, StoredDocument } from './types.ts'

// Alle Arten, in der Reihenfolge der Auswahl. Die letzten drei legt erst die Umsatzsteuer an (#316); die Oberfläche
// bietet sie nicht an (`OFFERED_DOCUMENT_KINDS`), der Server nimmt sie in 0.22 nicht an.
export const DOCUMENT_KINDS = [
  'mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'uebergabeprotokoll', 'schreiben', 'zustellnachweis',
  'kautionsnachweis', 'pruefnachweis', 'angebot', 'versicherung', 'foto', 'notiz', 'sonstiges',
  'rechnung', 'e-rechnung', 'dauerrechnung',
  // Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 6): Haus und Finanzierung. `abrechnung` legt nur Mietfuchs an
  // (Einträge „von Mietfuchs“), sie wird nicht angeboten.
  'kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'energieausweis', 'bescheid', 'abrechnung',
] as const satisfies readonly DocumentKind[]

// Arten, die nur Mietfuchs selbst oder erst die Umsatzsteuer (#316) anlegt.
const NOT_OFFERED: readonly DocumentKind[] = ['rechnung', 'e-rechnung', 'dauerrechnung', 'abrechnung']

// Was ein Vermieter selbst ablegen kann.
// „Sonstiges“ steht zuletzt, auch hinter den Arten von Haus und Finanzierung (#802).
export const OFFERED_DOCUMENT_KINDS: readonly DocumentKind[] = [
  ...DOCUMENT_KINDS.filter((k) => !NOT_OFFERED.includes(k) && k !== 'sonstiges'),
  'sonstiges',
]

// Verträge: Sie kommen ins Steuer-ZIP jedes Jahres, in dem das Mietverhältnis besteht, unabhängig vom Datum (11.5).
export const CONTRACT_KINDS: readonly DocumentKind[] = ['mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag']

export const isDocumentKind = (value: unknown): value is DocumentKind =>
  typeof value === 'string' && (DOCUMENT_KINDS as readonly string[]).includes(value)

// Ob ein Dokument dieser Art ohne eigene Wahl ins Steuer-ZIP kommt (11.1): Verträge, Nachträge, Kündigungen und
// Rechnungen ja; ein Kautionsnachweis nicht, er betrifft die Zinsen des Mieters; das Übrige nicht.
export function inTaxZipByDefault(kind: DocumentKind): boolean {
  // Kaufvertrag, Darlehen und Bescheid gehören zur Steuer (#802, Entwurf 14.4); Grundbuch, Teilungserklärung und
  // Energieausweis wie die Versicherung nicht.
  return CONTRACT_KINDS.includes(kind) || kind === 'rechnung' || kind === 'e-rechnung' || kind === 'dauerrechnung'
    || kind === 'kaufvertrag' || kind === 'darlehen' || kind === 'bescheid'
}

// Belegnummer (#802, Entwurf 7.1): vierstellig mit führenden Nullen, ab 10.000 ungekürzt.
export const formatSerial = (n: number): string => String(n).padStart(4, '0')

// „Gilt dauerhaft“, vorbelegt nach Art (Entwurf 6, 14.4); umstellbar je Dokument. Die Kündigung gilt wie der Mietvertrag
// bis zum Ende des Mietverhältnisses, sonst fiele sie aus dem heutigen Steuer-ZIP heraus.
const PERMANENT_KINDS: readonly DocumentKind[] = [
  'mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'versicherung', 'energieausweis',
]
export const defaultPermanent = (kind: DocumentKind): boolean => PERMANENT_KINDS.includes(kind)

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// Gilt das Dokument im Kalenderjahr `year` (Entwurf 6, 14.4)? Nicht dauerhaft: nur im Jahr seines Datums. Dauerhaft:
// - Vertragsarten (`CONTRACT_KINDS`) eines bekannten Mietverhältnisses in jedem Jahr, in dem es besteht, mit „gültig
//   bis“ höchstens bis dahin; der Mietvertrag ab Beginn, die übrigen (Nachtrag, Kündigung …) erst ab ihrem Datum. Ohne Mietverhältnis
//   oder ohne lesbaren Beginn (gelöscht, Durchsicht K5) nur im Jahr des Datums bzw. bis „gültig bis“.
// - jede andere Art ab dem Jahr des Datums bis „gültig bis“, ohne Ende in jedem späteren Jahr.
export function validIn(doc: Pick<StoredDocument, 'permanent' | 'validUntil' | 'date' | 'tenancyId' | 'kind'>, year: number, tenancy: { start: string, end: string | null } | undefined): boolean {
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  if (!doc.permanent) return doc.date >= from && doc.date <= to
  if (CONTRACT_KINDS.includes(doc.kind)) {
    const t = doc.tenancyId !== null && tenancy && ISO_DAY.test(tenancy.start) ? tenancy : undefined
    if (t) {
      const end = doc.validUntil !== null && (t.end === null || doc.validUntil < t.end) ? doc.validUntil : t.end
      // Nachtrag, Kündigung und die übrigen erst ab dem Jahr ihres Datums (Durchsicht Steuer T3); nur der Mietvertrag
      // gilt ab Beginn, auch wenn er vorher unterschrieben ist.
      const since = doc.kind === 'mietvertrag' || doc.date <= to
      return since && t.start <= to && (end === null || end >= from)
    }
    return doc.date <= to && (doc.validUntil ?? doc.date) >= from
  }
  return doc.date <= to && (doc.validUntil === null || doc.validUntil >= from)
}

export const DOCUMENT_TITLE_MAX = 200
export const DOCUMENT_NOTE_MAX = 4000

// Ist das Dokument heute gesperrt (11.3)? Gesperrt bis einschließlich `lockedUntil`. `today` als JJJJ-MM-TT.
export const isLocked = (doc: Pick<StoredDocument, 'lockedUntil'>, today: string): boolean =>
  doc.lockedUntil !== null && today <= doc.lockedUntil

// Liegt das Dokument noch in seiner weichen Aufbewahrung (Löschen fragt nach)?
export const isRetained = (doc: Pick<StoredDocument, 'retainUntil'>, today: string): boolean =>
  doc.retainUntil !== null && today <= doc.retainUntil

// Heißt eine Datei wie eine Rechnung? Dann sagt das Ablagefenster bei Art „Sonstiges“, dass Rechnungen zu Kosten in den
// Belegeingang gehören (#765 Punkt 5, Entwurf 10.5).
export const looksLikeInvoice = (name: string): boolean => /rechnung|invoice|\brg[\s_-]?\d|quittung|beleg/i.test(name.normalize('NFC'))

// Die Arten in Worten (Entwurf 11.1). Hier und nicht im Client, weil auch die Liste im Steuer-ZIP (`Dokumente.csv`) sie
// druckt.
export const DOCUMENT_KIND_LABELS: Readonly<Record<DocumentKind, string>> = {
  mietvertrag: 'Mietvertrag',
  nachtrag: 'Nachtrag (auch Mieterhöhung)',
  kuendigung: 'Kündigung',
  stellplatzvertrag: 'Stellplatzvertrag',
  uebergabeprotokoll: 'Übergabeprotokoll',
  schreiben: 'Schreiben',
  zustellnachweis: 'Zustellnachweis',
  kautionsnachweis: 'Kautionsnachweis (Bankbescheinigung)',
  pruefnachweis: 'Prüfnachweis oder Protokoll',
  angebot: 'Angebot',
  versicherung: 'Versicherung',
  foto: 'Foto',
  notiz: 'Notiz',
  sonstiges: 'Sonstiges',
  rechnung: 'Rechnung',
  'e-rechnung': 'E-Rechnung',
  dauerrechnung: 'Dauerrechnung',
  kaufvertrag: 'Kaufvertrag',
  grundbuch: 'Grundbuchauszug',
  teilungserklaerung: 'Teilungserklärung',
  darlehen: 'Darlehensvertrag',
  energieausweis: 'Energieausweis',
  bescheid: 'Bescheid',
  abrechnung: 'Abrechnung',
}
