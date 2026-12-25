// Eine Aktion der Schnittstelle (#1244): **einmal beschrieben**, daraus Route, Prüfung der Antwort und OpenAPI. Kein Import
// aus dem Server, nur zod und Typen aus shared/.
import * as z from 'zod'
import type { KeyPermission } from '../../../shared/accessKeys.ts'
import type { PeriodKey } from '../../../shared/types.ts'

// Ohne diese Zeile übersetzt zod Schemas zur Laufzeit mit `new Function`; erzeugter Code in einer Programmdatei ist ein
// Muster, auf das Virenscanner anschlagen.
z.config({ jitless: true })

export type ActionSpec<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject> = {
  name: string
  // Ein kurzer Titel und ein Satz, der auch ohne den Quelltext verständlich ist
  title: string
  description: string
  path: string
  // Das Recht für die Aktion selbst; Felder, die mehr verlangen, stehen mit `only` im Schema
  // `null`: fester Text von Mietfuchs ohne eine Angabe des Vermieters, jeder gültige Schlüssel genügt
  permission: KeyPermission | null
  input: I
  output: O
  // Schreibt (#1247): Angaben im Rumpf statt in der Adresse, als JSON oder als Formular mit einer Datei `file`
  writes?: 'json' | 'form'
}
export const describeAction = <I extends z.ZodObject, O extends z.ZodObject>(spec: ActionSpec<I, O>): ActionSpec<I, O> => spec

// ---------- Felder, die ein weiteres Recht verlangen ----------

export const PERMISSION_LABELS: Record<KeyPermission, string> = { read: 'Lesen', bank: 'Kontakt- und Bankdaten', writeReadings: 'Ablesungen schreiben', addReceipts: 'Belege ablegen' }
// Der Satz zum Recht in der Beschreibung
export const permissionText = (permission: KeyPermission | null): string => (permission === null ? 'Kein besonderes Recht nötig, ein gültiger Schlüssel genügt.' : `Nötiges Recht: „${PERMISSION_LABELS[permission]}“.`)
const needed = new WeakMap<z.core.$ZodType, KeyPermission>()
export const neededFor = (schema: z.core.$ZodType): KeyPermission | undefined => needed.get(schema)

// Ein Feld, das nur mit diesem Recht in der Antwort steht. Wer es füllt, muss nicht daran denken: `restrict` nimmt es weg.
export function only<T extends z.ZodType>(permission: KeyPermission, schema: T, description: string) {
  const field = schema.optional().describe(`${description} (nur mit dem Recht „${PERMISSION_LABELS[permission]}“)`)
  needed.set(field, permission)
  return field
}

// Die Antwort ohne die Felder, für die das Recht fehlt. Unbeschriebenes entfernt danach `z.parse`.
export function restrict(schema: z.core.$ZodType, value: unknown, granted: ReadonlySet<KeyPermission>): unknown {
  if (value === null || value === undefined) return value
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return restrict(schema.unwrap(), value, granted)
  if (schema instanceof z.ZodArray) return Array.isArray(value) ? value.map((x) => restrict(schema.element, x, granted)) : value
  if (!(schema instanceof z.ZodObject) || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(schema.shape)) {
    const need = needed.get(field)
    if (Object.hasOwn(value, key) && (need === undefined || granted.has(need))) out[key] = restrict(field, Reflect.get(value, key), granted)
  }
  return out
}

// ---------- Eingabe ----------

// Jede Angabe trägt ihren deutschen Satz, falls sie nicht passt; der Satz wiederholt nie, was geschickt wurde.
export const text = (pattern: RegExp, problem: string) => z.string({ error: problem }).regex(pattern, { error: problem })
export const inputOf = <S extends z.ZodRawShape>(shape: S) =>
  z.strictObject(shape, { error: (issue) => (issue.code === 'unrecognized_keys' ? 'Die Adresse enthält eine Angabe, die diese Aktion nicht kennt.' : 'Die Angaben passen nicht zu dieser Aktion.') })

// Dasselbe für den Rumpf einer Sendung
export const bodyOf = <S extends z.ZodRawShape>(shape: S) =>
  z.strictObject(shape, { error: (issue) => (issue.code === 'unrecognized_keys' ? 'Die Sendung enthält eine Angabe, die diese Aktion nicht kennt.' : 'Die Sendung enthält keine Angaben. JSON braucht die Kopfzeile Content-Type: application/json.') })

// ---------- Prüfung zur Übersetzungszeit ----------

// Schema und Typ in beide Richtungen gleich, samt optionaler Felder
export type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
export type Assert<T extends true> = T
// `Pick<…>` und der von zod abgeleitete Typ sind verschieden geschrieben; das gleicht sie an. `PeriodKey` ist eine markierte
// Zeichenkette, über die Leitung eine gewöhnliche.
export type Flat<T> = T extends PeriodKey ? string : T extends readonly (infer E)[] ? Flat<E>[] : T extends object ? { [K in keyof T]: Flat<T[K]> } : T
