// Frei formulierbare Texte eines Schreibens: Bausteine, Platzhalter, Vorgaben und Ebenen, für jede Art gleich (Mieterhöhung
// #793, Zahlungserinnerung und Schreiben zur Forderung #1225). Eine Stelle für Server und Oberfläche.
//
// Ebenen: Vorgabe von Mietfuchs, Vorlage für alle Objekte, Vorlage des Objekts, eigene Texte des Schreibens; je Baustein
// gilt die oberste, die ihn führt. **Leer**: Bei `required` heißt ein leerer Text „die Ebene darüber“ (ein Brief ohne
// Betreff oder Gruß wäre keiner), bei den übrigen „weglassen“, auch über einer Vorlage, die einen Text hat.
// `note`: ein Satz zum Feld, immer sichtbar
export type LetterTextBlock<B extends string> = { id: B; label: string; when: string; multiline: boolean; max: number; note?: string }
// `example` füllt die Vorschau der Vorlage; `only`: der Platzhalter gilt nur in diesen Bausteinen.
export type LetterTextField<F extends string, B extends string = string> = { id: F; label: string; example: string; only?: readonly B[] }
export type LetterTextSet<B extends string, F extends string> = {
  blocks: readonly LetterTextBlock<B>[]
  fields: readonly LetterTextField<F, B>[]
  required: readonly B[]
  defaults: Record<B, string>
  // Wie der eingesetzte Text gedruckt wird, wenn nicht unverändert (Verwendungszweck: nur Zeichen einer Überweisung)
  shown?: (block: B, text: string) => string
  // Weitere Regeln eines Bausteins, je Problem ein ganzer Satz
  check?: (block: B, text: string) => string[]
}
export type LetterTexts<B extends string> = Partial<Record<B, string>>
export type LetterTextTemplates<B extends string> = { defaults: Record<B, string>; installation: LetterTexts<B>; property: LetterTexts<B> | null }

export const LETTER_LINE_MAX = 300
export const LETTER_PARAGRAPH_MAX = 1500

export const blockLabel = <B extends string>(set: Pick<LetterTextSet<B, string>, 'blocks'>, b: string): string => set.blocks.find((x) => x.id === b)?.label ?? b
export const fieldsFor = <B extends string, F extends string>(set: LetterTextSet<B, F>, block: B): LetterTextField<F, B>[] =>
  set.fields.filter((f) => f.only === undefined || f.only.includes(block))
export const sampleValues = <B extends string, F extends string>(set: LetterTextSet<B, F>): Record<F, string> =>
  Object.fromEntries(set.fields.map((f) => [f.id, f.example])) as Record<F, string>
export const normalizeText = (x: string): string => x.replace(/\r\n?/g, '\n').trim()

// Was an einem Text nicht stimmt, als ganze Sätze: zu lang, unbekannte Platzhalter, einzelne geschweifte Klammern. Ein
// unbekannter Platzhalter wird nie still leer gedruckt; er ist eine Meldung am Feld und beim Speichern eine 400.
export function textProblems<B extends string, F extends string>(set: LetterTextSet<B, F>, block: B, text: string): string[] {
  const out: string[] = []
  const max = set.blocks.find((b) => b.id === block)?.max ?? LETTER_LINE_MAX
  if (text.length > max) out.push(`Bitte fassen Sie den Text kürzer (höchstens ${max.toLocaleString('de-DE')} Zeichen).`)
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
    const name = m[1] ?? ''
    const field = set.fields.find((f) => f.id === name)
    if (!field) out.push(`Den Platzhalter {${name}} gibt es nicht. Wählen Sie einen aus der Liste unter dem Feld.`)
    else if (field.only && !field.only.includes(block)) out.push(`Der Platzhalter {${name}} gilt nur für ${field.only.map((b) => `„${blockLabel(set, b)}“`).join(' und ')}. Wählen Sie einen aus der Liste unter dem Feld.`)
  }
  if (/[{}]/.test(text.replace(/\{[^{}]*\}/g, ''))) out.push(`Geschweifte Klammern stehen nur um einen Platzhalter, etwa {${fieldsFor(set, block)[0]?.id ?? 'Mieter'}}.`)
  if (set.check) out.push(...set.check(block, text))
  return [...new Set(out)]
}

// Setzt die Werte ein, in einem Durchgang (ein Wert wird nie noch einmal gelesen). Ein Platzhalter ohne Wert bleibt
// stehen; ein leerer Wert nimmt das Leerzeichen davor mit, wie im Anschreiben.
export function resolveText<F extends string>(text: string, values: Partial<Record<F, string>>): string {
  return text
    .replace(/( ?)\{([^{}]*)\}/g, (whole, space: string, name: string) => {
      const value = Object.hasOwn(values, name) ? values[name as F] : undefined
      if (value === undefined) return whole
      return value === '' ? '' : `${space}${value}`
    })
    .trim()
}

export function mergeTexts<B extends string>(set: LetterTextSet<B, string>, ...layers: (LetterTexts<B> | null | undefined)[]): Record<B, string> {
  const out = { ...set.defaults }
  for (const layer of layers) {
    if (!layer) continue
    for (const { id } of set.blocks) {
      const t = layer[id]
      if (typeof t === 'string') out[id] = t
    }
  }
  return out
}

// Eine Vorlage aus einem Rumpf, geprüft. `null` heißt „die Ebene darüber gilt“ (die Zeile fällt weg), bei `required` auch
// ein leerer Text. Mit Meldung, wenn etwas nicht stimmt; der Server antwortet damit 400.
export function parseTexts<B extends string>(set: LetterTextSet<B, string>, input: unknown): { texts: Partial<Record<B, string | null>> } | { error: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Die Texte des Schreibens fehlen.' }
  const texts: Partial<Record<B, string | null>> = {}
  for (const [key, value] of Object.entries(input)) {
    const block = set.blocks.find((b) => b.id === key)
    if (!block) return { error: `Einen Text „${key}“ gibt es im Schreiben nicht.` }
    if (value === null) { texts[block.id] = null; continue }
    if (typeof value !== 'string') return { error: `${block.label}: Das ist kein Text.` }
    const text = normalizeText(value)
    if (text === '' && set.required.includes(block.id)) { texts[block.id] = null; continue }
    const problems = textProblems(set, block.id, text)
    if (problems.length > 0) return { error: `${block.label}: ${problems.join(' ')}` }
    texts[block.id] = text
  }
  return { texts }
}
