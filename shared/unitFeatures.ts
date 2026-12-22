// Merkmale der Wohnung (#1156): freie Begriffe an der Einheit („Balkon“, „Einbauküche“), nach denen der Vermieter seinen
// Bestand durchsucht. Eine Zeichenkette ohne eigene Bedeutung: Keine Rechnung, keine Mieterhöhung liest sie. Hier, weil
// Formular, Filter und Server denselben Begriff als denselben erkennen müssen.

// So lang darf ein Begriff sein, so viele stehen an einer Einheit: Marken und Ausdruck bleiben lesbar.
export const FEATURE_MAX_LENGTH = 40
export const FEATURES_PER_UNIT = 30

// Leerzeichen am Rand weg, mehrfache zu einem; NFC, damit ein „ü“ aus der Zwischenablage eines Macs dasselbe ist. Format- und
// Steuerzeichen (weiches Trennzeichen, U+200B) sieht niemand, sie ergäben zwei gleich aussehende Begriffe. Tab und
// Zeilenumbruch sind auch Steuerzeichen und werden vorher zu Leerzeichen.
export const cleanFeature = (text: string): string => text.replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').replace(/\p{Cc}/gu, '').normalize('NFC').replace(/ +/g, ' ').trim()
// Steht etwas da, das keinen Begriff ergibt (nur unsichtbare Zeichen)? Leer oder nur Leerzeichen zählt nicht.
export const isInvisible = (text: string): boolean => text.trim() !== '' && cleanFeature(text) === ''
// Woran zwei Begriffe derselbe sind; gezeigt und gespeichert wird die Schreibweise der ersten Verwendung.
export const featureKey = (text: string): string => cleanFeature(text).toLowerCase()

// Was an einem Begriff nicht geht, als Satz; `null`, wenn er geht. Das Komma trennt Begriffe im Feld und in der CSV-Datei.
export function featureProblem(text: string): string | null {
  const name = cleanFeature(text)
  if (name === '') return 'Ein Merkmal braucht einen Namen.'
  if (name.includes(',')) return `Ein Merkmal hat kein Komma: „${name}“. Tragen Sie zwei Merkmale einzeln ein.`
  if (name.length > FEATURE_MAX_LENGTH) return `Ein Merkmal hat höchstens ${FEATURE_MAX_LENGTH} Zeichen; „${name.slice(0, FEATURE_MAX_LENGTH)} …“ ist länger. Längeres gehört in die Notiz.`
  return null
}
export const TOO_MANY_FEATURES = `Eine Einheit hat höchstens ${FEATURES_PER_UNIT} Merkmale. Weiteres gehört in die Notiz.`

// Jeder Begriff einmal, in der Schreibweise aus `known` (die schon benutzten, die erste gewinnt), sonst in der ersten hier.
// Leere fallen weg.
export function uniqueFeatures(names: readonly string[], known: Iterable<string> = []): string[] {
  const spelling = new Map<string, string>()
  for (const k of known) if (!spelling.has(featureKey(k))) spelling.set(featureKey(k), k)
  const out = new Map<string, string>()
  for (const n of names) {
    const key = featureKey(n)
    if (key !== '' && !out.has(key)) out.set(key, spelling.get(key) ?? cleanFeature(n))
  }
  return [...out.values()]
}
