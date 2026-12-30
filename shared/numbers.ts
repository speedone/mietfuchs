// Eine Zahl, wie sie Menschen in Deutschland eintippen (#105): Komma für Nachkommastellen, ein
// Punkt vor genau drei Ziffern trennt Tausender, ein Punkt vor einer oder zwei Ziffern ist ein
// Dezimalpunkt in technischer Schreibweise. Vorher las das Wohnungsformular „78.43“ Miteigentumsanteile als
// 7843 und „1.200“ m² als 1,2; beides verschiebt eine Verteilung.
// In shared/, seit das Einlesen aus einer Tabelle (#695) auf dem Server dieselbe Schreibweise liest wie die Formulare.
export function parseNumberDe(raw: string): number | null {
  // Das typografische Minus (U+2212) kommt aus kopierten Texten und von manchen Tastaturen und
  // meint dasselbe wie „-“ (#139). Wo ein negativer Wert fachlich falsch ist, lehnt ihn der
  // Aufrufer oder die Prüfbedingung der Datenbank ab, gleich mit welchem Zeichen er kam.
  const t = raw.trim().replace(/\s/g, '').replace(/−/g, '-')
  if (!t) return null
  let normalized: string
  // Mit Komma dürfen Punkte nur als Tausendertrenner stehen; „78.43,5“ oder „1,234.56“ sind
  // keine Zahl, sondern ein Vertippen, und still falsch gelesen wären sie schlimmer als abgelehnt.
  if (t.includes(',')) {
    if (!/^-?\d{1,3}(\.\d{3})*,\d+$/.test(t) && !/^-?\d+,\d+$/.test(t)) return null
    normalized = t.replace(/\./g, '').replace(',', '.')
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) normalized = t.replace(/\./g, '')
  else normalized = t
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null
  const n = Number(normalized)
  return Number.isFinite(n) ? n : null
}

// „11.325“ ohne Komma: Tausenderpunkt oder Nachkommastellen? Bei Mengen meint man fast immer Tausender, beim
// Heizwert (kWh je Liter) und beim Volumen des Warmwassers kommen drei Nachkommastellen ebenso vor
// (Nachprüfung von #240, W1). Dort fragt das Formular nach, statt zu raten; das Einlesen aus einer Tabelle (#695)
// fragt bei jedem Zählerstand dieser Gestalt, denn Wasserzähler zeigen drei Nachkommastellen.
export const ambiguousThousands = (raw: string): boolean => /^-?\d{1,3}\.\d{3}$/.test(raw.trim())
// Dasselbe mit Komma („1,234“): in deutscher Schreibweise 1,234, in technischer 1234. Die Formulare lesen deutsch
// (#105); eine Tabelle aus einem anderen Programm kann technisch schreiben.
export const ambiguousComma = (raw: string): boolean => /^-?\d{1,3},\d{3}$/.test(raw.trim())

// Wie eine Tabelle Zahlen schreibt: deutsch (Komma für Nachkommastellen, Punkt für Tausender) oder technisch (umgekehrt).
export type NumberStyle = 'german' | 'technical'

// Ohne Leerraum, das typografische Minus als „-“. Das Vorzeichen bleibt: „-1.234“ ist -1234 oder -1,234, nie 1234
// (Durchsicht #695). Wer einen negativen Wert nicht annimmt, lehnt ihn selbst ab.
const compact = (raw: string): string => raw.trim().replace(/\s/g, '').replace(/−/g, '-')

// Ist die Zahl ohne Kenntnis der Schreibweise auf zwei Arten lesbar? Genau ein Punkt oder genau ein Komma vor genau
// drei Ziffern, davor ein bis drei Ziffern ohne führende Null („0,456“ kann kein Tausender sein).
export function ambiguousNumber(raw: string): boolean {
  const t = compact(raw)
  return !t.replace(/^-/, '').startsWith('0') && (ambiguousThousands(t) || ambiguousComma(t))
}

// Was eine Zahl über die Schreibweise ihrer Tabelle beweist; `null`, wenn nichts (ganze Zahl, mehrdeutig, unlesbar,
// negativ: ein Wert, der ohnehin abgelehnt wird, entscheidet nicht über die übrigen).
// „98.5“ und „0.456“ beweisen den Dezimalpunkt, „98,5“, „1.234,5“ und „1.234.567“ die deutsche Schreibweise.
export function numberStyleEvidence(raw: string): NumberStyle | null {
  const t = compact(raw)
  if (!/^[\d.,]+$/.test(t) || ambiguousNumber(t)) return null
  const dots = (t.match(/\./g) ?? []).length
  const commas = (t.match(/,/g) ?? []).length
  if (dots > 0 && commas > 0) return t.lastIndexOf(',') > t.lastIndexOf('.') ? 'german' : 'technical'
  if (dots > 1) return /^\d{1,3}(\.\d{3})+$/.test(t) ? 'german' : null
  if (commas > 1) return /^\d{1,3}(,\d{3})+$/.test(t) ? 'technical' : null
  if (dots === 1) return /^\d+\.\d+$/.test(t) ? 'technical' : null
  if (commas === 1) return /^\d+,\d+$/.test(t) ? 'german' : null
  return null
}

// Eine mehrdeutige Zahl (`ambiguousNumber`) in der genannten Schreibweise.
export function parseAmbiguousNumber(raw: string, style: NumberStyle): number {
  const t = compact(raw)
  const decimal = (style === 'technical') === t.includes('.')
  return Number(decimal ? t.replace(',', '.') : t.replace(/[.,]/g, ''))
}

// Ein gerechneter Anteil in ganzen Cent, kaufmännisch und für Gutschriften spiegelbildlich (#1432). **Für jeden Betrag, der mit
// einem schon geteilten Bruch gerechnet ist** (Tage durch Tage, Quote, Gradtage durch Gradtage): 467,65 € × (21 / 30) ist als
// Gleitkommazahl 32735,499999999996 statt genau 32735,5 und fiele auf den Cent darunter. Was näher als ein paar Rechenfehler
// am halben Cent liegt, gilt als genau der halbe. Die Schwelle wächst mit dem Betrag; ein echter Bruch, der knapp unter dem
// halben Cent liegt, bleibt darunter. Wo ein ganzer Zähler da ist, trotzdem erst multiplizieren, dann teilen.
export const roundShare = (x: number): number => Math.sign(x) * Math.round(Math.abs(x) * (1 + 16 * Number.EPSILON)) || 0
