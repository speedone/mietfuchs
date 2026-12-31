// Was das Einlesen einer Tabelle mit Rückfragen (#1024) für Kosten und Zahlungen gemeinsam hat: Antworten, Rückfragen, Zeilen und Vorschau.
// `credit`: Der Betrag steht mit Plus da, gemeint ist Minus (Gutschrift, Auszahlung)
// `fill`: Leeres an Vorhandenem ergänzen
export type ImportAnswer = 'create' | 'credit' | 'skip' | 'fill'
export type ImportDecisions<C extends string> = {
  // Ob die Datei eine Zeile mit Spaltennamen hat; ohne Angabe entscheidet es der Server
  header?: boolean
  // Je Spalte das Ziel, `null`: nicht einlesen; ohne Angabe der Vorschlag
  columns?: (C | null)[]
  // Antworten auf die Rückfragen zur ganzen Tabelle, je Kennung der Wert einer Auswahl
  values: Record<string, string>
  answers: Record<string, ImportAnswer>
}
export const SKIP_VALUE = 'skip'
// Eine Rückfrage, die für alle Zeilen mit derselben Angabe gilt
export type ImportQuestion<F extends string> = {
  id: string
  field: F
  text: string
  rows: number
  firstLine: number
  options: { value: string; label: string }[]
  // Ein Vorschlag wird nur genannt, nie von selbst genommen
  suggestion: string | null
  hint: string | null
  answer: string | null
}
// new: neu · open: wartet auf eine Rückfrage zur Tabelle · doubt: nur nach Bestätigung · similar: vielleicht schon erfasst ·
// existing: vorhanden, Leeres lässt sich auf Wahl ergänzen (#1019) · repeated: gleicht einer Zeile weiter oben · known: genau so schon erfasst · other: gehört zu einem anderen Objekt ·
// left: mit einer Rückfrage ausgelassen · heading: Spaltennamen oder Summe · rejected: nicht lesbar
export type ImportKind = 'new' | 'open' | 'doubt' | 'similar' | 'existing' | 'repeated' | 'known' | 'other' | 'left' | 'heading' | 'rejected'
export type ImportRow = {
  line: number
  kind: ImportKind
  // Was „Einlesen“ mit der Zeile täte; `null`: nichts
  action: 'create' | 'fill' | null
  description: string
  amountCents: number | null
  details: { label: string; value: string }[]
  notes: string[]
  // Der Betrag kann auch mit Minus gemeint sein
  credit?: true
  // Wartet allein, weil 0 m² dastehen (#1615); solche Zeilen lassen sich gesammelt bestätigen
  noArea?: true
}
export type ImportSummary = { total: number; create: number; fill: number; amountCents: number; undecided: number; left: number; rejected: number }
export type ImportPreview<C extends string, F extends string, R extends ImportRow> = {
  header: boolean
  headerLine: number | null
  notices: { level: 'hint' | 'warning'; text: string }[]
  columns: { name: string; sample: string | null; target: C | null }[]
  problem: string | null
  questions: ImportQuestion<F>[]
  rows: R[]
  summary: ImportSummary
  ready: boolean
  token: string
}
// `rejected`: Zahl und Gründe der Zeilen, die sich nicht einlesen ließen
export type ImportResult = { ok: true; created: number; sentence: string; rejected: string | null }

// Wie viele Zeilen sich nicht einlesen lassen und warum, für Vorschau und Meldung danach
const REJECTED_LISTED = 5
export function rejectedText(rows: readonly Pick<ImportRow, 'line' | 'kind' | 'notes'>[]): string | null {
  const lines = rows.filter((r) => r.kind === 'rejected')
  if (lines.length === 0) return null
  const more = lines.length - REJECTED_LISTED
  return [
    `${lines.length === 1 ? 'Eine Zeile lässt' : `${lines.length.toLocaleString('de-DE')} Zeilen lassen`} sich nicht einlesen.`,
    ...lines.slice(0, REJECTED_LISTED).map((r) => `Zeile ${r.line.toLocaleString('de-DE')}: ${r.notes[0] ?? ''}`),
    ...(more > 0 ? [`Dazu ${more === 1 ? 'eine weitere Zeile' : `${more.toLocaleString('de-DE')} weitere Zeilen`}.`] : []),
    'Berichtigen Sie sie in Ihrer Tabelle und lesen Sie die Datei noch einmal ein; was schon erfasst ist, bleibt dann aus.',
  ].join(' ')
}
