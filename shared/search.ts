// Die eine Schreibweise, in der Mietfuchs sucht, und die Antwort der globalen Suche (#1060, Entwurf
// docs/superpowers/specs/2026-12-19-globale-suche-design.md). Beide Seiten brauchen sie: die Tabellen (#1051) und die
// Hilfe im Client, die Route `GET /api/search` im Server. Vorher standen `searchText`/`searchQuery` in
// client/src/searchText.ts und `foldSearch`/`centsSearchText` in client/src/tableView.ts; beide reichen sie weiter.

// Klein geschrieben (deutsch) und tiefgestellte Ziffern als Ziffern, „CO2“ findet also „CO₂“ (Durchsicht von #488, S4).
// Erhält die Länge, damit die Hilfe Fundstellen im Original markieren kann.
const SUBSCRIPT = /[₀-₉]/g

export function searchText(text: string): string {
  const out = text.toLocaleLowerCase('de').replace(SUBSCRIPT, (d) => String(d.charCodeAt(0) - 0x2080))
  return out.length === text.length ? out : text.replace(SUBSCRIPT, (d) => String(d.charCodeAt(0) - 0x2080))
}

// Die Anfrage dazu: getrimmt, und ein Paragraf ohne Leerzeichen („§556“) wie im Text („§ 556“).
export function searchQuery(query: string): string {
  return searchText(query.trim()).replace(/§(?=[^\s§])/g, '§ ')
}

// Wie `searchText`, dazu ohne Akzente, ß als ss und ae, oe, ue wie a, o, u, damit „muller“ und „mueller“ „Müller“ finden
// und „strasse“ „Straße“. Beide Seiten gehen hier durch, deshalb stört es nicht, dass dabei auch „Steuer“ zu „steur“
// wird. Das Eurozeichen trennt nur (#1051, Durchsicht K4: „800 €“).
export function foldSearch(text: string): string {
  return searchText(text).replace(/€/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/([aou])e/g, '$1')
}

// Ein Betrag im Suchtext in deutscher und technischer Schreibweise, damit „1234“, „1.234,56“ und „1234.56“ ihn finden.
export function centsSearchText(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}${grouped},${frac} ${sign}${whole},${frac} ${sign}${whole}.${frac}`
}

// Ein Tag (JJJJ-MM-TT) im Suchtext: deutsch, Monat mit Punkt und Schrägstrich, ISO. „03.2025“, „03/2025“, „14.03.2025“ und
// „2025-03“ finden ihn. Ein Monat (JJJJ-MM) ohne Tag ebenso.
export function dateSearchText(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso)
  if (!m) return ''
  const [, y, mo, d] = m
  return [d ? `${d}.${mo}.${y}` : '', `${mo}.${y}`, `${mo}/${y}`, iso].filter(Boolean).join(' ')
}

// Eine bloße Zahl meint einen Betrag, eine Nummer oder einen Namen („Wohnung 12“), keinen Tag: Sonst träfe „12“ jede Zeile
// aus dem Dezember. Ein Datum trifft nur, was danach aussieht (Punkt, Schrägstrich oder JJJJ-MM) oder ein Jahr ist („2025“).
const DATES = /(?<![\d.,/-])(?:(?:0[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])\.(?:19|20)\d\d|(?:0[1-9]|1[0-2])[./](?:19|20)\d\d|(?:19|20)\d\d-(?:0[1-9]|1[0-2])(?:-\d\d)?)(?![\d/-]|[.,]\d)/g
export const withoutDates = (text: string): string => text.replace(DATES, ' ')
export const isBareNumber = (word: string): boolean => /^\d+$/.test(word) && !/^(?:19|20)\d\d$/.test(word)

// Die Wörter einer Anfrage in der Schreibweise der Suche.
export function searchWords(query: string): string[] {
  return foldSearch(searchQuery(query)).split(/\s+/).filter((w) => w !== '')
}

// Stufe eines Treffers, kleiner ist besser (Entwurf, Abschnitt 2): 0 Titel gleich der Anfrage, 1 Titel beginnt mit ihr,
// 2 jedes Wort beginnt ein Wort des Titels, 3 jedes Wort steht im Titel, 4 nur im übrigen Text. `null`: kein Treffer,
// denn jedes Wort muss im Text stehen (wie die Tabellen). Titel und Text kommen schon gefaltet (`foldSearch`); der Text
// enthält den Titel.
export type SearchTier = 0 | 1 | 2 | 3 | 4
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
// Ein Wort aus Ziffern (mit Punkt, Komma, Schrägstrich) zählt nur am Anfang einer Zahl (Durchsicht des Entwurfs, S4):
// „800“ findet „800,00“, nicht „1.800,00“ oder „2800“.
const NUMERIC = /^[\d.,/-]+$/
function numberIn(w: string, text: string): boolean {
  for (let i = text.indexOf(w); i !== -1; i = text.indexOf(w, i + 1)) {
    if (i === 0 || !/[\d.,]/.test(text.charAt(i - 1))) return true
  }
  return false
}
export function matchTier(words: readonly string[], title: string, text: string): SearchTier | null {
  if (words.length === 0 || !words.every((w) => (NUMERIC.test(w) ? numberIn(w, text) : text.includes(w)))) return null
  const joined = words.join(' ')
  const plainTitle = title.trim().replace(/\s+/g, ' ')
  if (plainTitle === joined) return 0
  if (plainTitle.startsWith(joined)) return 1
  const startsWord = (w: string): boolean => {
    for (let i = title.indexOf(w); i !== -1; i = title.indexOf(w, i + 1)) {
      if (i === 0 || !LETTER_OR_DIGIT.test(title.charAt(i - 1))) return true
    }
    return false
  }
  if (words.every(startsWord)) return 2
  if (words.every((w) => title.includes(w))) return 3
  return 4
}

// Ab so vielen Zeichen wird gesucht (ein Buchstabe träfe fast alles), höchstens so viele nimmt die Route.
export const SEARCH_MIN_LENGTH = 2
export const SEARCH_MAX_LENGTH = 200
// Je Art schickt der Server höchstens so viele Treffer, die besten zuerst, und die Gesamtzahl dazu.
export const SEARCH_LIMIT = 50

// Arten in der festen Reihenfolge der Gruppen (Entwurf, Abschnitt 1, wie im freigegebenen Entwurf des Fensters); Seiten,
// Einstellungen, Anleitungen und Begriffe sucht der Client selbst, sie stehen zuletzt.
export const SEARCH_DATA_KINDS = ['tenancy', 'unit', 'property', 'costItem', 'payment', 'claim', 'meter', 'receipt', 'damage', 'equipment', 'contractor', 'loan', 'document'] as const
export type SearchDataKind = (typeof SEARCH_DATA_KINDS)[number]

export type SearchHit = {
  kind: SearchDataKind
  // Kennung; bei einem Beleg der Dateiname, bei einer Forderung `Mietverhältnis|Bestimmung`
  id: string
  propertyId: string | null
  propertyName: string | null
  // Das Objekt ist archiviert
  archived?: true
  title: string
  // Kontext ohne das Objekt („Wohnung 3 · seit 04/2024“); das Objekt nennt die Oberfläche ab zwei Objekten
  detail: string
  amountCents?: number
  // JJJJ-MM-TT
  date?: string
  tier: SearchTier
  // Position und Zahlung: Schlüssel des Abrechnungszeitraums, in dem sie steht
  period?: string
  // Zahlung und Forderung: das Kalenderjahr des Mietkontos (bei abweichendem Abrechnungszeitraum wählt es die Seite eigens)
  calendarYear?: number
  // Beleg: steht im Eingang (an keiner Position); sonst in den Unterlagen
  inInbox?: true
  // Beleg an einem Darlehen (#1148), ohne Kostenposition: führt nach „Unterlagen“
  atLoan?: true
}
export type SearchGroup = { kind: SearchDataKind; total: number; hits: SearchHit[] }
export type SearchResponse = { query: string; groups: SearchGroup[] }
// Ob ein gefalteter Text alle Wörter enthält; die Regel der Listen (eine bloße Zahl trifft kein Datum)
export const matchesWords = (text: string, words: readonly string[]): boolean =>
  words.every((w) => (isBareNumber(w) ? withoutDates(text) : text).includes(w))
