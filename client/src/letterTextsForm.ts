// Eigene Texte eines Schreibens: Formularlogik ohne DOM, für jede Art gleich (Mieterhöhung #793, Zahlungserinnerung und
// Forderung #1225). Regeln, Platzhalter und Vorgaben stehen im `LetterTextSet` der Art (shared/letterTextSet.ts). Im Fenster
// eines Schreibens gilt je Baustein, was die Vorlagen ergeben (`base`), darüber die eigenen Texte nur für dieses Schreiben
// (`own`, `null` heißt „keiner“). In der Vorlage (Einstellungen) ist `own` die eigene Zeile, `base` die Ebenen darunter.
import { normalizeText, textProblems, type LetterTextSet, type LetterTexts, type LetterTextTemplates } from '../../shared/letterTextSet.ts'
import type { Problem } from './formProblems'

export type OwnTexts<B extends string> = Record<B, string | null>
export type TextLevel = 'own' | 'property' | 'installation' | 'default'
export type TextLayers<B extends string> = { installation: LetterTexts<B>; property: LetterTexts<B> | null }
type Blocks<B extends string> = Pick<LetterTextSet<B, string>, 'blocks' | 'required'>

export const TEXT_LEVEL_LABELS: Record<TextLevel, string> = {
  own: 'Nur für dieses Schreiben',
  property: 'Vorlage für dieses Objekt',
  installation: 'Vorlage für alle Objekte',
  default: 'Vorgabe von Mietfuchs',
}

export const emptyTexts = <B extends string>(set: Blocks<B>): OwnTexts<B> => Object.fromEntries(set.blocks.map((b) => [b.id, null])) as OwnTexts<B>
// Aus einer gespeicherten Vorlage (fehlender Baustein: keiner) der Stand des Formulars.
export const ownTextsOf = <B extends string>(set: Blocks<B>, saved: LetterTexts<B> | null | undefined): OwnTexts<B> => {
  const out = emptyTexts(set)
  for (const { id } of set.blocks) out[id] = saved?.[id] ?? null
  return out
}

// Ein eigener Text zählt, außer leer bei einem Pflichtbaustein (dann gilt die Ebene darüber).
const counts = <B extends string>(set: Blocks<B>, b: B, t: string | null): t is string => t !== null && !(t.trim() === '' && set.required.includes(b))

// Welche Ebene den Baustein liefert.
export function textLevel<B extends string>(set: Blocks<B>, own: OwnTexts<B>, layers: TextLayers<B>, b: B): TextLevel {
  if (counts(set, b, own[b])) return 'own'
  if (typeof layers.property?.[b] === 'string') return 'property'
  if (typeof layers.installation[b] === 'string') return 'installation'
  return 'default'
}

// Angezeigt wird der eigene Text, sonst der geltende. Ein geleerter Betreff bleibt im Feld leer.
export const shownText = <B extends string>(own: OwnTexts<B>, base: Record<B, string>, b: B): string => own[b] ?? base[b]
// Ein Text gleich dem geltenden ist keine eigene Angabe.
export const setText = <B extends string>(own: OwnTexts<B>, base: Record<B, string>, b: B, text: string): OwnTexts<B> => ({ ...own, [b]: text === base[b] ? null : text })

// Was an den Server und in das Schreiben geht: nur, was eigen ist und zählt.
export function ownTextsBody<B extends string>(set: Blocks<B>, own: OwnTexts<B>): LetterTexts<B> {
  const out: LetterTexts<B> = {}
  for (const { id } of set.blocks) {
    const t = own[id]
    if (counts(set, id, t)) out[id] = t
  }
  return out
}

// Je Baustein eine Meldung am Feld `texts.<Baustein>`, dieselbe Prüfung wie der Server.
export function ownTextProblems<B extends string>(set: LetterTextSet<B, string>, own: OwnTexts<B>): Problem<string>[] {
  const out: Problem<string>[] = []
  for (const { id, label } of set.blocks) {
    const t = own[id]
    if (!counts(set, id, t)) continue
    const found = textProblems(set, id, normalizeText(t))
    if (found.length > 0) out.push({ field: `texts.${id}`, short: found[0], text: `${label}: ${found.join(' ')}` })
  }
  return out
}

// Für eine Vorlage: nur die geänderten Bausteine, `null` nimmt die eigene Zeile weg.
export function textChanges<B extends string>(set: Blocks<B>, saved: OwnTexts<B>, draft: OwnTexts<B>): Partial<Record<B, string | null>> {
  const out: Partial<Record<B, string | null>> = {}
  for (const { id } of set.blocks) if (saved[id] !== draft[id]) out[id] = draft[id]
  return out
}

// Nur eine Antwort in der erwarteten Gestalt gilt (ein älterer Server kennt die Route nicht).
export const asTextTemplates = <B extends string>(x: unknown): LetterTextTemplates<B> | null =>
  x !== null && typeof x === 'object' && 'installation' in x && x.installation !== null && typeof x.installation === 'object' ? (x as LetterTextTemplates<B>) : null

// Fügt einen Platzhalter an der Einfügemarke ein (wie `insertField` des Anschreibens).
export function insertToken(text: string, start: number, end: number, token: string): { text: string, caret: number } {
  const a = Math.max(0, Math.min(start, text.length))
  const z = Math.max(a, Math.min(end, text.length))
  return { text: text.slice(0, a) + token + text.slice(z), caret: a + token.length }
}

// Welche benutzten Platzhalter bei diesem Schreiben leer sind, als Satz vor dem Druck; `null`, wenn keiner.
export function emptyFieldsText(texts: readonly string[], values: Readonly<Partial<Record<string, string>>>, where: string): string | null {
  const used = new Set(texts.flatMap((t) => [...t.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] ?? '')))
  const empty = Object.entries(values).filter(([k, v]) => (v ?? '').trim() === '' && used.has(k)).map(([k]) => `{${k}}`)
  return empty.length > 0 ? `Für ${empty.join(' und ')} ist nichts eingetragen; an dieser Stelle steht ${where} nichts.` : null
}
