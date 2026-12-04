// Gemeinsame Bausteine des Einlesens aus einer Tabelle (#695): Spaltennamen und Namen aus dem Bestand vergleichen und
// einen Kalendertag lesen. Rein, für Zählerstände (readingImport.ts) und Mietverhältnisse (tenancyImport.ts).

export const fold = (s: string): string => s.toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
// Zum Vergleichen von Spaltennamen: klein, Umlaute umschrieben, nur Buchstaben und Ziffern. „Zähler-Nr.“ ist „zaehlernr“.
export const plain = (s: string): string => fold(s).replace(/[^a-z0-9]/g, '')
// Namen von Zählern und Wohnungen: wie `plain`, aber die Wortgrenzen bleiben („Zähler 1.2“ ist nicht „Zähler 12“,
// „EG-links“ ist „EG links“).
export const loose = (s: string): string => fold(s).replace(/[^a-z0-9]+/g, ' ').trim()
const DAY_YEAR_MIN = 1900
const DAY_YEAR_MAX = 2100

// Ein Kalendertag in deutscher (31.12.2025, 1.3.2025) oder technischer Schreibweise (2025-12-31); eine angehängte
// Uhrzeit Mitternacht, wie sie Tabellenprogramme an ein Datum setzen, zählt nicht, jede andere Uhrzeit wird
// abgelehnt. Ein zweistelliges Jahr wird nicht gedeutet. Ergibt den Tag als JJJJ-MM-TT oder den Grund.
export function parseDay(raw: string): { day: string } | { problem: string } {
  const text = raw.trim().replace(/[ T]0?0:00(:00)?$/, '')
  if (text === '') return { problem: 'Das Datum fehlt.' }
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const parts = german ? [german[3], german[2], german[1]] : iso ? [iso[1], iso[2], iso[3]] : null
  if (!parts) {
    return { problem: /^\d{1,2}\.\d{1,2}\.\d{2}$/.test(text)
      ? `Das Datum „${raw.trim()}“ hat ein zweistelliges Jahr. Bitte schreiben Sie das Jahr vierstellig, zum Beispiel 31.12.2025.`
      : `„${raw.trim()}“ ist kein Datum. Bitte schreiben Sie es als 31.12.2025 oder 2025-12-31.` }
  }
  const day = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`
  const d = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return { problem: `Das Datum „${raw.trim()}“ gibt es nicht.` }
  const year = Number(parts[0])
  if (year < DAY_YEAR_MIN || year > DAY_YEAR_MAX) return { problem: `Das Datum „${raw.trim()}“ liegt außerhalb der Jahre ${DAY_YEAR_MIN} bis ${DAY_YEAR_MAX}.` }
  return { day }
}


// Die Spalten einer Tabelle nach ihren Namen: erkannt ohne Groß und Klein, Umlaute auch umschrieben; eine Einheit in
// Klammern dahinter zählt nicht („Stand (m³)“, „Kaltmiete (€)“). Passen zwei Spalten auf dieselbe Angabe, stehen beide in
// `twice`, und der Aufrufer lehnt die Datei ab, statt eine davon zu wählen.
export type ColumnsOf<C extends string> = { found: Partial<Record<C, number>>; twice: { column: C; first: string; second: string }[] }
export function columnsOf<C extends string>(header: readonly string[], names: Readonly<Record<C, readonly string[]>>): ColumnsOf<C> {
  const found: Partial<Record<C, number>> = {}
  const twice: ColumnsOf<C>['twice'] = []
  header.forEach((cell, i) => {
    const key = plain(cell.replace(/\s*[([][^)\]]*[)\]]\s*$/, ''))
    for (const column of Object.keys(names) as C[]) {
      if (!names[column].includes(key)) continue
      const first = found[column]
      if (first === undefined) found[column] = i
      else twice.push({ column, first: header[first] ?? '', second: cell })
    }
  })
  return { found, twice }
}
